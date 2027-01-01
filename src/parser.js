/**
 * Manatee DSL parser.
 *
 *   a -> b -> c                     steps, connected in a chain
 *   a "Label" -> b "Label"          the same, with words to show
 *   a -> b [Yes]                    label the arrow into b
 *   a "Label" { ... }               subprocess with its own steps and arrows
 *   } -> next                       close a subprocess and connect it
 *   type:a "Label"                  set the type instead of having it worked out
 *   // comment
 *
 * A step needs no type: inferType() reads it from the arrows. A step needs no line
 * of its own either: naming it in an arrow is enough.
 *
 * parseDSL never throws. Problems come back in `errors`, each with a line number,
 * and everything that could be understood is still returned.
 */

export const NODE_TYPES = ['start', 'end', 'task', 'gateway', 'event', 'data', 'annotation', 'subprocess'];
const TYPE_ALIASES = { sub: 'subprocess' };

// Ids: letters, digits, underscore, and hyphens inside (my-task). A hyphen may not
// start or end an id, so `a->b` and `a -> b` both read as an arrow.
const ID = '[\\p{L}\\p{N}_](?:[\\p{L}\\p{N}_-]*[\\p{L}\\p{N}_])?';
// [type:]id ["Label"], then whatever is left on that part of the line
const STEP_RE = new RegExp(`^(?:([A-Za-z]+):)?(${ID})(?:\\s+"([^"]*)")?\\s*(.*)$`, 'u');
// [Yes], ["Yes"] or the longer [label: "Yes"]
const ARROW_LABEL_RE = /^\[\s*(?:label\s*:\s*)?(?:"([^"]*)"|([^"\]]*?))\s*\]$/;

export const DEFAULT_DIAGRAM = `// Order handling
order "Order received" -> check "Check stock"
check -> inStock "In stock?"
inStock -> pack "Pack the order" [Yes]
inStock -> reorder "Reorder from supplier" [No]
reorder -> check

pack -> ship "Ship it" {
  packed -> printLabel -> handToCarrier -> shipped
} -> done "Order complete"`;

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

/** Words for a step that was given none: packOrder and pack_order read "Pack order". */
function labelFromId(id) {
  const words = id
    .replace(/[_-]+/g, ' ')
    .replace(/(\p{Ll}|\p{N})(\p{Lu})(?=\p{Ll})/gu, (_, before, capital) => `${before} ${capital.toLowerCase()}`)
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu})(?=\p{Ll})/gu, (_, before, capital) => `${before} ${capital.toLowerCase()}`)
    .trim();
  return words ? words[0].toUpperCase() + words.slice(1) : id;
}

/** True when two ids look like one id with a typo: one letter added, missing, changed or swapped. */
function looksLikeTypo(a, b) {
  if (a.toLowerCase() === b.toLowerCase()) return true;
  if (Math.min(a.length, b.length) < 4) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const x = a.slice(i, a.length - j);
  const y = b.slice(i, b.length - j);
  if (/\p{N}/u.test(x + y)) return false; // step1 and step2 are two steps
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && x === y[1] + y[0]);
}

const isFlowNode = (n) => n.type !== 'data' && n.type !== 'annotation';

/**
 * Work out the type of a step that was written without one.
 *   holds steps in { }                                 -> subprocess
 *   several ways out, and asks a question or labels them -> gateway
 *   nothing leads to it                                -> start
 *   nothing follows it                                 -> end
 *   several ways out                                   -> gateway
 *   anything else, or not connected                    -> task
 * Arrows to notes and data, and from a step to itself, don't make it a beginning or an end.
 */
function inferType(node, flowEdges) {
  if (node.children) return 'subprocess';
  const out = flowEdges.filter((e) => e.from === node.id);
  const before = flowEdges.some((e) => e.to === node.id && e.from !== node.id);
  const after = out.some((e) => e.to !== node.id);
  if (!before && !after) return 'task';
  const splits = new Set(out.map((e) => e.to)).size > 1;
  if (splits && (/\?\s*$/.test(node.label) || out.some((e) => e.label))) return 'gateway';
  if (!before) return 'start';
  if (!after) return 'end';
  return splits ? 'gateway' : 'task';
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
  let braceOwner = null; // step at the end of the previous line, which a "{" line would open
  const firstSeen = new Map(); // id -> how many names came before it in the text
  let edgeSeq = 0;

  const scope = () => stack[stack.length - 1];

  const addNode = (sc, id, type, label, line) => {
    // type stays null until the arrows are known, see inferType
    const node = { id, type, label: label || labelFromId(id), line };
    if (type === 'subprocess') node.children = newScope(node);
    sc.nodes.push(node);
    allNodes.set(id, { node, scope: sc });
    return node;
  };

  /** Read `[type:]id ["Label"] [arrow label]`. Returns null after reporting what is wrong. */
  const readStep = (part, lineNo, { afterArrow }) => {
    if (!part) {
      err(lineNo, afterArrow ? 'An arrow "->" needs a step after it.' : 'An arrow "->" needs a step before it.');
      return null;
    }
    const m = part.match(STEP_RE);
    if (!m) {
      err(lineNo, `"${part}" is not a step. A step looks like: pack "Pack the order". Names use letters, digits, _ and -.`);
      return null;
    }
    const [, typeRaw, id, label, rest] = m;
    const type = typeRaw ? TYPE_ALIASES[typeRaw] || typeRaw : null;
    if (type && !NODE_TYPES.includes(type)) {
      err(lineNo, `Unknown step type "${typeRaw}". Use one of: start, end, task, gateway, event, data, annotation, sub. Or leave it out.`);
      return null;
    }
    const step = { id, type, label };
    if (!firstSeen.has(id)) firstSeen.set(id, firstSeen.size);
    if (!rest) return step;
    const arrowLabel = rest.match(ARROW_LABEL_RE);
    if (arrowLabel && afterArrow) {
      step.arrowLabel = arrowLabel[1] ?? arrowLabel[2];
      return step;
    }
    if (arrowLabel) err(lineNo, `${rest} labels an arrow, so it goes after the step the arrow points to: a -> b ${rest}`);
    else if (rest.startsWith('[')) err(lineNo, `Can't read ${rest}. An arrow label looks like: a -> b [Yes]`);
    else err(lineNo, `Can't read "${rest}" after "${id}". Words to show go in quotes: ${id} "Label"`);
    return null;
  };

  /** Add the step if this is where it is described (it has a type or words). */
  const define = ({ id, type, label }, lineNo) => {
    if (!type && label === undefined) return;
    const existing = allNodes.get(id)?.node;
    if (!existing) addNode(scope(), id, type, label, lineNo);
    else if (type && existing.type && existing.type !== type) {
      err(lineNo, `"${id}" is already a ${existing.type} (line ${existing.line}). Each step can be described once.`);
    } else {
      err(lineNo, `"${id}" is already described on line ${existing.line}.`, 'warning');
    }
  };

  /** Open the { } of a step. */
  const open = (id, lineNo) => {
    const found = allNodes.get(id);
    const node = found ? found.node : addNode(scope(), id, null, undefined, lineNo);
    if (node.type && node.type !== 'subprocess') {
      err(lineNo, `Only a subprocess can hold other steps in { }. "${id}" is a ${node.type}.`);
    } else if (node.opened) {
      err(lineNo, `"${id}" already has its steps in { } (line ${node.opened}).`);
    } else if (found && found.scope !== scope()) {
      err(lineNo, `"${id}" belongs to another level (line ${node.line}), so its { } can't be here.`);
    } else {
      node.opened = lineNo;
      node.children ??= newScope(node);
      stack.push(node.children);
    }
  };

  /**
   * Read `step -> step -> step {`. With `from`, the line starts at an arrow that
   * leaves that step (after a closing brace).
   */
  const readChain = (statement, lineNo, from) => {
    const opens = statement.endsWith('{');
    const parts = splitArrows(opens ? statement.slice(0, -1).trim() : statement);
    let head = null;
    let last = from;
    if (from === undefined) {
      head = readStep(parts[0], lineNo, { afterArrow: false });
      if (!head) return;
      if (parts.length === 1 && !head.type && head.label === undefined && !opens) {
        err(lineNo, `"${head.id}" needs words to show (${head.id} "Label") or an arrow (${head.id} -> next).`);
        return;
      }
      define(head, lineNo);
      last = head.id;
    }
    for (const part of parts.slice(1)) {
      const step = readStep(part, lineNo, { afterArrow: true });
      if (!step) return;
      define(step, lineNo);
      const edge = { id: `e${++edgeSeq}`, from: last, to: step.id, line: lineNo };
      if (step.arrowLabel) edge.label = step.arrowLabel;
      scope().edges.push(edge);
      last = step.id;
    }
    // `sub:a "A" -> b {` has always opened a; otherwise the brace opens the step beside it.
    const owner = head && head.type === 'subprocess' ? head.id : last;
    if (opens) open(owner, lineNo);
    else braceOwner = owner;
  };

  const lines = text.split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const line = stripComment(raw).trim();
    if (!line) return;

    const pending = braceOwner;
    braceOwner = null;

    // "{" on its own line opens the step just before it.
    if (line === '{') {
      if (pending) open(pending, lineNo);
      else err(lineNo, '"{" must come right after a step, like: pay "Pay" {');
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
      if (rest.startsWith('->')) readChain(rest, lineNo, closed.owner.id);
      else if (rest) err(lineNo, `Unexpected text after "}": ${rest}`);
      return;
    }

    readChain(line, lineNo);
  });

  for (let i = stack.length - 1; i >= 1; i--) {
    const owner = stack[i].owner;
    err(owner.line, `Subprocess "${owner.id}" is missing its closing "}".`);
  }

  // Steps only named in arrows. Outer levels go first, so a name used outside a
  // subprocess belongs there.
  const described = [...allNodes.keys()];
  const addMentioned = (sc) => {
    const count = sc.nodes.length;
    for (const edge of sc.edges) {
      for (const id of [edge.from, edge.to]) {
        if (allNodes.has(id)) continue;
        addNode(sc, id, null, undefined, edge.line);
        const meant = described.find((other) => looksLikeTypo(id, other));
        if (meant) err(edge.line, `"${id}" is drawn as a new step. Did you mean "${meant}"? If not, give it words: ${id} "${labelFromId(id)}"`, 'warning');
      }
    }
    // The layout starts a loop at the first step, so keep the order they were written in.
    if (sc.nodes.length > count) sc.nodes.sort((a, b) => firstSeen.get(a.id) - firstSeen.get(b.id));
    sc.nodes.forEach((n) => n.children && addMentioned(n.children));
  };
  addMentioned(root);

  // An arrow stays inside one level: it can't reach into or out of a subprocess.
  // Once a level's arrows are settled, they tell the type of its untyped steps.
  const resolveScope = (sc) => {
    sc.edges = sc.edges.filter((edge) => {
      for (const end of [edge.from, edge.to]) {
        const found = allNodes.get(end);
        if (found.scope !== sc) {
          const there = found.scope.owner ? `inside subprocess "${found.scope.owner.id}"` : 'outside the subprocess';
          const here = sc.owner ? `inside subprocess "${sc.owner.id}"` : 'at the top level';
          err(edge.line, `"${edge.from} -> ${edge.to}" is ${here}, but "${end}" is ${there}. Arrows can't cross a subprocess edge.`);
          return false;
        }
      }
      return true;
    });
    const flowEdges = sc.edges.filter((e) => isFlowNode(allNodes.get(e.from).node) && isFlowNode(allNodes.get(e.to).node));
    sc.nodes.forEach((n) => {
      n.type ??= inferType(n, flowEdges);
      if (n.children) resolveScope(n.children);
    });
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
