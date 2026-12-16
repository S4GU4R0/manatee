/**
 * Manatee DSL parser.
 *
 *   type:id "Label"                 define a node
 *   type:id "Label" -> other        define a node and connect it
 *   a -> b -> c                     connect nodes (a chain)
 *   a -> b [label: "Yes"]           label the arrow into b
 *   sub:id "Label" {  ...  }        subprocess with its own nodes and arrows
 *   } -> next                       close a subprocess and connect it
 *   // comment
 *
 * parseDSL never throws. Problems come back in `errors`, each with a line number,
 * and everything that could be understood is still returned.
 */

export const NODE_TYPES = ['start', 'end', 'task', 'gateway', 'event', 'data', 'annotation', 'subprocess'];
const TYPE_ALIASES = { sub: 'subprocess' };

// Ids: letters, digits, underscore, and hyphens inside (my-task). A hyphen may not
// start or end an id, so `a->b` and `a -> b` both read as an arrow.
const ID = '[\\p{L}\\p{N}_](?:[\\p{L}\\p{N}_-]*[\\p{L}\\p{N}_])?';
const ID_RE = new RegExp(`^${ID}$`, 'u');
const NODE_RE = new RegExp(`^([A-Za-z]+):(${ID})(?:\\s+"([^"]*)")?\\s*(.*)$`, 'u');
const TARGET_RE = new RegExp(`^(${ID})\\s*(?:\\[\\s*label\\s*:\\s*"([^"]*)"\\s*\\])?$`, 'u');

export const DEFAULT_DIAGRAM = `// Order handling
start:start "Order received"
task:check "Check stock"
gateway:inStock "In stock?"
task:pack "Pack the order"
task:reorder "Reorder from supplier"
sub:ship "Ship it" {
  start:s "Packed"
  task:label "Print label"
  task:pickup "Hand to carrier"
  end:e "Shipped"
  s -> label -> pickup -> e
}
end:done "Order complete"

start -> check -> inStock
inStock -> pack [label: "Yes"]
inStock -> reorder [label: "No"]
reorder -> check
pack -> ship -> done`;

/** Remove a trailing // comment that is not inside quotes. */
function stripComment(line) {
  let inQuotes = false;
  for (let i = 0; i < line.length - 1; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === '/' && line[i + 1] === '/') return line.slice(0, i);
  }
  return line;
}

/** Split on -> that is outside quotes and brackets. */
function splitArrows(text) {
  const parts = [];
  let current = '';
  let inQuotes = false;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === '[') depth++;
    else if (!inQuotes && ch === ']') depth = Math.max(0, depth - 1);
    if (!inQuotes && depth === 0 && ch === '-' && text[i + 1] === '>') {
      parts.push(current.trim());
      current = '';
      i++;
      continue;
    }
    current += ch;
  }
  parts.push(current.trim());
  return parts;
}

/** True when the line has an arrow outside quotes. */
function hasArrow(text) {
  return splitArrows(text).length > 1;
}

function newScope(owner) {
  return { owner, nodes: [], edges: [] };
}

/**
 * @param {string} text
 * @returns {{flow: {nodes: object[], edges: object[]}, errors: {line: number, message: string, severity: 'error'|'warning'}[]}}
 */
export function parseDSL(text) {
  const errors = [];
  const err = (line, message, severity = 'error') => errors.push({ line, message, severity });

  const root = newScope(null);
  const stack = [root];
  const allNodes = new Map(); // id -> { node, scope }
  let lastSubprocess = null; // subprocess defined on the previous statement, waiting for "{"
  let edgeSeq = 0;

  const scope = () => stack[stack.length - 1];

  const addChain = (fromId, segments, lineNo) => {
    let from = fromId;
    for (const seg of segments) {
      if (!seg) {
        err(lineNo, 'An arrow "->" needs a node id after it.');
        return;
      }
      const m = seg.match(TARGET_RE);
      if (!m) {
        if (seg.includes('[')) err(lineNo, `Can't read "${seg}". An arrow label looks like: b [label: "Yes"]`);
        else err(lineNo, `"${seg}" is not a node id. Ids use letters, digits, _ and -.`);
        return;
      }
      const [, to, label] = m;
      const edge = { id: `e${++edgeSeq}`, from, to, line: lineNo };
      if (label) edge.label = label;
      scope().edges.push(edge);
      from = to;
    }
  };

  const lines = text.split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const line = stripComment(raw).trim();
    if (!line) return;

    const pendingSub = lastSubprocess;
    lastSubprocess = null;

    // "{" on its own line opens the subprocess defined just before it.
    if (line === '{') {
      if (pendingSub) stack.push(pendingSub);
      else err(lineNo, '"{" must come right after a subprocess line, like: sub:pay "Pay" {');
      return;
    }

    // "}" closes a subprocess, optionally followed by "-> chain".
    if (line.startsWith('}')) {
      const rest = line.slice(1).trim();
      if (stack.length === 1) {
        err(lineNo, 'This "}" has no subprocess to close.');
        return;
      }
      const closed = stack.pop();
      if (rest) {
        if (!rest.startsWith('->')) {
          err(lineNo, `Unexpected text after "}": ${rest}`);
          return;
        }
        addChain(closed.owner.id, splitArrows(rest).slice(1), lineNo);
      }
      return;
    }

    // Node definition: type:id "Label" [-> chain] [{]
    const nodeMatch = line.match(NODE_RE);
    if (nodeMatch) {
      const [, typeRaw, id, labelRaw, restRaw] = nodeMatch;
      const type = TYPE_ALIASES[typeRaw] || typeRaw;
      if (!NODE_TYPES.includes(type)) {
        err(lineNo, `Unknown node type "${typeRaw}". Use one of: start, end, task, gateway, event, data, annotation, sub.`);
        return;
      }
      let rest = restRaw.trim();
      let opens = false;
      if (rest.endsWith('{')) {
        opens = true;
        rest = rest.slice(0, -1).trim();
      }
      if (rest && !rest.startsWith('->')) {
        err(lineNo, `Unexpected text after the label: ${rest}`);
        return;
      }
      let label = labelRaw;
      if (label === undefined) {
        err(lineNo, `Node "${id}" has no label. Write it like: ${type === 'subprocess' ? 'sub' : type}:${id} "Label"`, 'warning');
        label = id;
      }

      let node;
      const existing = allNodes.get(id);
      if (existing) {
        if (existing.node.type !== type) {
          err(lineNo, `"${id}" is already a ${existing.node.type} (line ${existing.node.line}). Each id can be defined once.`);
        } else {
          err(lineNo, `"${id}" is already defined on line ${existing.node.line}.`, 'warning');
        }
        node = existing.node;
      } else {
        node = { id, type, label, line: lineNo };
        if (type === 'subprocess') node.children = newScope(node);
        scope().nodes.push(node);
        allNodes.set(id, { node, scope: scope() });
      }

      if (rest) addChain(id, splitArrows(rest).slice(1), lineNo);

      if (type === 'subprocess' && !existing) {
        if (opens) stack.push(node.children);
        else lastSubprocess = node.children;
      } else if (opens) {
        err(lineNo, `Only a subprocess can hold other nodes in { }. "${id}" is a ${existing ? 'node defined earlier' : type}.`);
      }
      return;
    }

    // Connection chain: a -> b [label: "x"] -> c
    if (hasArrow(line)) {
      const parts = splitArrows(line);
      const first = parts[0];
      if (!ID_RE.test(first)) {
        err(lineNo, `"${first}" is not a node id. A connection looks like: a -> b`);
        return;
      }
      addChain(first, parts.slice(1), lineNo);
      return;
    }

    err(lineNo, 'Can\'t read this line. Define a node (task:id "Label") or connect nodes (a -> b).');
  });

  for (let i = stack.length - 1; i >= 1; i--) {
    const owner = stack[i].owner;
    err(owner.line, `Subprocess "${owner.id}" is missing its closing "}".`);
  }

  // Resolve arrows. An arrow stays inside one level: it can't reach into or out
  // of a subprocess.
  const resolveScope = (sc) => {
    sc.edges = sc.edges.filter((edge) => {
      for (const end of [edge.from, edge.to]) {
        const found = allNodes.get(end);
        if (!found) {
          err(edge.line, `There is no node named "${end}".`);
          return false;
        }
        if (found.scope !== sc) {
          const there = found.scope.owner ? `inside subprocess "${found.scope.owner.id}"` : 'outside the subprocess';
          const here = sc.owner ? `inside subprocess "${sc.owner.id}"` : 'at the top level';
          err(edge.line, `"${edge.from} -> ${edge.to}" is ${here}, but "${end}" is ${there}. Arrows can't cross a subprocess edge.`);
          return false;
        }
      }
      return true;
    });
    sc.nodes.forEach((n) => n.children && resolveScope(n.children));
  };
  resolveScope(root);

  const toFlow = (sc) => ({
    nodes: sc.nodes.map((n) => {
      const out = { id: n.id, type: n.type, label: n.label, line: n.line };
      if (n.children) out.children = toFlow(n.children);
      return out;
    }),
    edges: sc.edges.map((e) => ({ ...e })),
  });

  errors.sort((a, b) => a.line - b.line);
  return { flow: toFlow(root), errors };
}
