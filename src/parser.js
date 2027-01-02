/**
 * Manatee DSL parser.
 *
 *   check "Check stock"             define a node (name is its id and label)
 *   pay task "Pay now"              parts in any order: a label and a type word
 *   a -> b -> c                     connect nodes (a chain)
 *   g -> a & b -> j                 branch apart and back together
 *   inStock -"Yes"-> pack           label the arrow
 *   ship "Ship it" { ... }          subprocess with its own nodes and arrows
 *   } -> next                       close a subprocess and connect it
 *   // comment
 *
 * Old lines still work: task:check "Check stock" and b [label: "Yes"].
 *
 * parseDSL never throws. Problems come back in `errors`, each with a line number,
 * and everything that could be understood is still returned. One bad part is
 * reported and skipped; the rest of its line is kept.
 */

export const NODE_TYPES = ['start', 'end', 'task', 'gateway', 'event', 'data', 'annotation', 'subprocess'];

// Bare type words after a name. `sub` is short for `subprocess`.
const TYPE_WORDS = new Map([
  ['start', 'start'],
  ['end', 'end'],
  ['task', 'task'],
  ['gateway', 'gateway'],
  ['event', 'event'],
  ['data', 'data'],
  ['annotation', 'annotation'],
  ['sub', 'subprocess'],
  ['subprocess', 'subprocess'],
]);

// Ids: letters, digits, underscore, and hyphens inside (my-task). A hyphen may not
// start or end an id, so `a->b` and `a -> b` both read as an arrow.
const ID_SRC = '[\\p{L}\\p{N}_](?:[\\p{L}\\p{N}_-]*[\\p{L}\\p{N}_])?';
const WORD_RE = new RegExp(`^(?:([A-Za-z]+):)?(${ID_SRC})`, 'u');

export const DEFAULT_DIAGRAM = `// Order handling
start "Order received" -> check "Check stock" -> inStock "In stock?"
inStock -"Yes"-> pack "Pack the order" -> ship "Ship it" {
  s "Packed" -> label "Print label" -> pickup "Hand to carrier" -> e "Shipped"
} -> done "Order complete"
inStock -"No"-> reorder "Reorder from supplier" -> check`;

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

function newScope(owner) {
  return { owner, nodes: [], edges: [] };
}

/** Split a line into words, quoted text, brackets, arrows, &, and braces. */
function tokenize(text) {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '&') { tokens.push({ kind: 'amp' }); i++; continue; }
    if (ch === '{') { tokens.push({ kind: 'open' }); i++; continue; }
    if (ch === '}') { tokens.push({ kind: 'close' }); i++; continue; }
    if (ch === '[') {
      let j = i + 1;
      let inQuotes = false;
      let found = -1;
      while (j < text.length) {
        const c = text[j];
        if (c === '"') inQuotes = !inQuotes;
        else if (!inQuotes && c === ']') { found = j; break; }
        j++;
      }
      if (found === -1) { tokens.push({ kind: 'bad', text: text.slice(i) }); break; }
      tokens.push({ kind: 'bracket', content: text.slice(i + 1, found) });
      i = found + 1;
      continue;
    }
    if (ch === '"') {
      const j = text.indexOf('"', i + 1);
      if (j === -1) { tokens.push({ kind: 'bad', text: text.slice(i) }); break; }
      tokens.push({ kind: 'quoted', value: text.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    if (ch === '-') {
      const m = text.slice(i).match(/^-\s*"([^"]*)"\s*->/);
      if (m) { tokens.push({ kind: 'arrow', label: m[1] }); i += m[0].length; continue; }
      if (text.startsWith('->', i)) { tokens.push({ kind: 'arrow' }); i += 2; continue; }
      tokens.push({ kind: 'bad', text: '-' });
      i++;
      continue;
    }
    const m = text.slice(i).match(WORD_RE);
    if (!m) { tokens.push({ kind: 'bad', text: ch }); i++; continue; }
    tokens.push({ kind: 'word', typeRaw: m[1], id: m[2], text: m[0] });
    i += m[0].length;
  }
  return tokens;
}

/** A bracket is either a node label (["Label"]) or the old arrow label ([label: "Yes"]). */
function bracketInfo(content) {
  const s = content.trim();
  let m = s.match(/^label\s*:\s*"([^"]*)"$/);
  if (m) return { kind: 'arrowLabel', label: m[1] };
  m = s.match(/^"([^"]*)"$/);
  if (m) return { kind: 'nodeLabel', label: m[1] };
  return { kind: 'bad' };
}

function tokenText(t) {
  if (t.kind === 'word') return t.text;
  if (t.kind === 'quoted') return `"${t.value}"`;
  if (t.kind === 'bracket') return `[${t.content}]`;
  if (t.kind === 'arrow') return '->';
  if (t.kind === 'amp') return '&';
  if (t.kind === 'open') return '{';
  if (t.kind === 'close') return '}';
  return t.text || t.kind;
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
  let pendingNode = null; // last node of the previous line, waiting for a "{" line
  let edgeSeq = 0;

  const scope = () => stack[stack.length - 1];

  // A node is defined where it first appears. A later mention may fill in a
  // missing label or type; a different one keeps the first and warns.
  const getOrCreateNode = (spec, lineNo) => {
    const existing = allNodes.get(spec.id);
    if (!existing) {
      const node = {
        id: spec.id,
        type: spec.explicitType ?? null,
        label: spec.label ?? spec.id,
        line: lineNo,
        children: null,
        explicitType: spec.explicitType !== undefined,
        hasLabel: spec.label !== undefined,
      };
      if (node.type === 'subprocess') node.children = newScope(node);
      scope().nodes.push(node);
      allNodes.set(spec.id, { node, scope: scope() });
      return node;
    }
    const node = existing.node;
    if (spec.label !== undefined) {
      if (!node.hasLabel) {
        node.label = spec.label;
        node.hasLabel = true;
      } else if (node.label !== spec.label) {
        err(lineNo, `"${spec.id}" already has the label "${node.label}" (line ${node.line}). Keeping the first label.`, 'warning');
      }
    }
    if (spec.explicitType !== undefined) {
      if (!node.explicitType) {
        node.type = spec.explicitType;
        node.explicitType = true;
        if (spec.explicitType === 'subprocess' && !node.children) node.children = newScope(node);
      } else if (node.type !== spec.explicitType) {
        err(lineNo, `"${spec.id}" is already a ${node.type} (line ${node.line}). Keeping the first type.`, 'warning');
      }
    }
    return node;
  };

  // Parse and run one chain: node (& node)* (-> node (& node)*)* [{]
  const processChainText = (chainText, lineNo) => {
    const tokens = tokenize(chainText);
    let pos = 0;
    const peek = () => tokens[pos];

    // One node: a name (or old type:id), then a quoted/bracketed label and
    // one type word in any order, then optionally the old [label: "x"].
    // A bad part is reported and skipped; the rest of the node is kept.
    const parseSpec = () => {
      const t = peek();
      if (!t || t.kind !== 'word') {
        err(lineNo, t ? `Expected a node name, found "${tokenText(t)}".` : 'Expected a node name.');
        return null;
      }
      pos++;
      const id = t.id;
      let explicitType;
      if (t.typeRaw !== undefined) {
        const raw = t.typeRaw === 'sub' ? 'subprocess' : t.typeRaw;
        if (!NODE_TYPES.includes(raw)) {
          err(lineNo, `Unknown node type "${t.typeRaw}". Use one of: start, end, task, gateway, event, data, annotation, sub.`);
          // Skip only the bad type prefix; keep the id and the rest.
        } else {
          explicitType = raw;
        }
      }
      let label;
      let arrowLabel;
      while (pos < tokens.length) {
        const p = peek();
        if (p.kind === 'arrow' || p.kind === 'amp' || p.kind === 'open' || p.kind === 'close') break;
        if (p.kind === 'quoted') {
          if (label !== undefined) { err(lineNo, `Node "${id}" has two labels. Write one label, like: ${id} "Label"`); pos++; continue; }
          label = p.value;
          pos++;
          continue;
        }
        if (p.kind === 'bracket') {
          const b = bracketInfo(p.content);
          if (b.kind === 'arrowLabel') {
            if (arrowLabel !== undefined) { err(lineNo, `Node "${id}" has two arrow labels.`); pos++; continue; }
            arrowLabel = b.label;
            pos++;
            continue;
          }
          if (b.kind === 'nodeLabel') {
            if (label !== undefined) { err(lineNo, `Node "${id}" has two labels. Write one label, like: ${id} "Label"`); pos++; continue; }
            label = b.label;
            pos++;
            continue;
          }
          err(lineNo, `Can't read "[${p.content}]". A label looks like: "Label" or ["Label"]`);
          pos++;
          continue;
        }
        if (p.kind === 'word') {
          const typeWord = p.typeRaw === undefined ? TYPE_WORDS.get(p.id) : undefined;
          if (typeWord !== undefined) {
            if (explicitType !== undefined) { err(lineNo, `Node "${id}" has two types. Write one type word, like: ${id} task`); pos++; continue; }
            explicitType = typeWord;
            pos++;
            continue;
          }
          err(lineNo, `Unexpected word "${p.text}" after node "${id}". Parts after a name are a quoted label and one type word (start, end, task, gateway, event, data, annotation, sub).`);
          pos++;
          continue;
        }
        err(lineNo, `Can't read "${p.text}".`);
        pos++;
        continue;
      }
      return { id, explicitType, label, arrowLabel };
    };

    const parseGroup = () => {
      const specs = [];
      while (true) {
        const spec = parseSpec();
        if (!spec) return null;
        specs.push(spec);
        if (peek()?.kind === 'amp') { pos++; continue; }
        break;
      }
      return specs;
    };

    const first = parseGroup();
    if (!first) return;
    const groups = [first];
    const arrowLabels = [undefined];
    let opens = false;
    while (pos < tokens.length) {
      const t = peek();
      if (t.kind === 'open') {
        pos++;
        opens = true;
        if (pos < tokens.length) { err(lineNo, 'Unexpected text after "{".'); return; }
        break;
      }
      if (t.kind !== 'arrow') {
        err(lineNo, `Unexpected "${tokenText(t)}". Expected "->" between nodes.`);
        return;
      }
      const arrowLabel = t.label;
      pos++;
      if (pos >= tokens.length) { err(lineNo, 'An arrow "->" needs a node id after it.'); return; }
      const group = parseGroup();
      if (!group) return;
      groups.push(group);
      arrowLabels.push(arrowLabel);
    }

    const groupNodes = groups.map((group) => group.map((spec) => getOrCreateNode(spec, lineNo)));
    for (let i = 0; i < groupNodes.length - 1; i++) {
      for (let a = 0; a < groupNodes[i].length; a++) {
        for (let b = 0; b < groupNodes[i + 1].length; b++) {
          const label = groups[i + 1][b].arrowLabel ?? arrowLabels[i + 1];
          const edge = { id: `e${++edgeSeq}`, from: groupNodes[i][a].id, to: groupNodes[i + 1][b].id, line: lineNo };
          if (label) edge.label = label;
          scope().edges.push(edge);
        }
      }
    }

    const flat = groupNodes.flat();
    const lastNode = flat[flat.length - 1];
    if (opens) {
      pendingNode = null;
      if (lastNode.explicitType && lastNode.type !== 'subprocess') {
        err(lineNo, `Only a subprocess can hold other nodes in { }. "${lastNode.id}" is a ${lastNode.type}.`);
      } else {
        if (!lastNode.explicitType) { lastNode.type = 'subprocess'; lastNode.explicitType = true; }
        if (!lastNode.children) lastNode.children = newScope(lastNode);
        stack.push(lastNode.children);
      }
    } else {
      pendingNode = lastNode;
    }
  };

  const lines = text.split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const line = stripComment(raw).trim();
    if (!line) return;

    const pending = pendingNode;
    pendingNode = null;

    // "{" on its own line opens the node defined just before it.
    if (line === '{') {
      if (!pending) {
        err(lineNo, '"{" must come right after a node line, like: ship "Ship it" {');
        return;
      }
      if (pending.explicitType && pending.type !== 'subprocess') {
        err(lineNo, `Only a subprocess can hold other nodes in { }. "${pending.id}" is a ${pending.type}.`);
        return;
      }
      if (!pending.explicitType) { pending.type = 'subprocess'; pending.explicitType = true; }
      if (!pending.children) pending.children = newScope(pending);
      stack.push(pending.children);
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
      if (!rest) return;
      if (!rest.startsWith('->') && !rest.startsWith('-')) {
        err(lineNo, `Unexpected text after "}": ${rest}`);
        return;
      }
      processChainText(`${closed.owner.id} ${rest}`, lineNo);
      return;
    }

    processChainText(line, lineNo);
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

  // Positional types, per scope. Arrows to or from data/annotation are not
  // sequence flow. An explicit type always wins.
  const inferScope = (sc) => {
    const incoming = new Set();
    const outgoing = new Set();
    for (const e of sc.edges) {
      const fromNode = allNodes.get(e.from)?.node;
      const toNode = allNodes.get(e.to)?.node;
      if (!fromNode || !toNode) continue;
      if (fromNode.type === 'data' || fromNode.type === 'annotation' || toNode.type === 'data' || toNode.type === 'annotation') continue;
      outgoing.add(e.from);
      incoming.add(e.to);
    }
    for (const n of sc.nodes) {
      if (n.explicitType) continue;
      if (n.label.endsWith('?')) n.type = 'gateway';
      else if (!incoming.has(n.id) && !outgoing.has(n.id)) n.type = 'task';
      else if (!incoming.has(n.id)) n.type = 'start';
      else if (!outgoing.has(n.id)) n.type = 'end';
      else n.type = 'task';
    }
    sc.nodes.forEach((n) => n.children && inferScope(n.children));
  };
  inferScope(root);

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
