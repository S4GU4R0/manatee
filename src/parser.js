/**
 * Manatee DSL Parser
 * Parses a Mermaid-like syntax into a diagram structure
 */

const DEFAULT_DIAGRAM = `start:start "Begin Your Flow"
task:process "Do Something Interesting"
sub:sub1 "Checkout Process" {
  task:inner "Handle Payment"
}
end:end "Done!"

start -> process -> sub1 -> end`;

function parseDSL(text) {
  const ctx = {
    nodes: new Map(),
    edges: [],
    currentDepth: 0,
  };

  const lines = text.split('\n');
  let i = 0;

  while (i < lines.length) {
    i = parseLine(lines, i, ctx, 0);
  }

  const flow = {
    nodes: Array.from(ctx.nodes.values()),
    edges: ctx.edges,
  };

  return { flow };
}

function parseLine(lines, index, ctx, depth) {
  if (index >= lines.length) return index;

  const line = lines[index].trim();

  // Skip empty lines and comments
  if (!line || line.startsWith('//')) {
    return index + 1;
  }

  // Check for closing brace (end of subprocess)
  if (line === '}') {
    return index + 1;
  }

  // Check for subprocess definition with opening brace
  const subProcessMatch = line.match(
    /^(sub|subprocess):(\w+)\s+"([^"]+)"\s*\{?\s*$/
  );

  if (subProcessMatch) {
    const [, , id, label] = subProcessMatch;
    
    const node = {
      id,
      type: 'subprocess',
      label,
      depth,
      children: { nodes: [], edges: [] },
    };

    // Check if there's content on the same line or next lines
    if (line.includes('{')) {
      const nestedCtx = {
        nodes: new Map(),
        edges: [],
        currentDepth: depth + 1,
      };

      let i = index + 1;
      while (i < lines.length) {
        const nestedLine = lines[i].trim();
        if (nestedLine === '}') {
          i++;
          break;
        }
        i = parseLine(lines, i, nestedCtx, depth + 1);
      }

      node.children = {
        nodes: Array.from(nestedCtx.nodes.values()),
        edges: nestedCtx.edges,
      };

      ctx.nodes.set(id, node);

      // Check for connections after the closing brace
      if (i < lines.length) {
        const afterBrace = lines[i]?.trim();
        if (afterBrace?.startsWith('->')) {
          const connectionPart = afterBrace.slice(2).trim();
          const targets = parseConnections(connectionPart);
          targets.forEach((target, idx) => {
            ctx.edges.push({
              id: `${id}-${target}-${idx}`,
              from: id,
              to: target,
            });
          });
          i++;
        }
      }

      return i;
    }

    ctx.nodes.set(id, node);
    return index + 1;
  }

  // Check for node with inline connections
  const nodeWithConnections = parseNodeWithConnections(line, depth);
  
  if (nodeWithConnections) {
    const { node, connections } = nodeWithConnections;

    // Add or update node
    if (!ctx.nodes.has(node.id)) {
      ctx.nodes.set(node.id, node);
    }

    // Add connections
    let currentFrom = node.id;
    connections.forEach((target, idx) => {
      // Check if this is an edge label [label: "text"]
      if (target.startsWith('label:')) {
        const labelMatch = target.match(/label:\s*"([^"]+)"/);
        if (labelMatch && ctx.edges.length > 0) {
          ctx.edges[ctx.edges.length - 1].label = labelMatch[1];
        }
        return;
      }

      ctx.edges.push({
        id: `${currentFrom}-${target}-${idx}`,
        from: currentFrom,
        to: target,
      });
      currentFrom = target;
    });

    return index + 1;
  }

  // Check for standalone connection (from -> to)
  const connectionMatch = line.match(/^(\w+)\s*->\s*(.+)$/);
  if (connectionMatch) {
    const [, from, rest] = connectionMatch;
    const targets = parseConnections(rest);
    let currentFrom = from;
    
    targets.forEach((target, idx) => {
      if (target.startsWith('label:')) {
        const labelMatch = target.match(/label:\s*"([^"]+)"/);
        if (labelMatch && ctx.edges.length > 0) {
          ctx.edges[ctx.edges.length - 1].label = labelMatch[1];
        }
        return;
      }

      ctx.edges.push({
        id: `${currentFrom}-${target}-${idx}-${Date.now()}`,
        from: currentFrom,
        to: target,
      });
      currentFrom = target;
    });

    return index + 1;
  }

  return index + 1;
}

function parseNodeWithConnections(line, depth) {
  // Match: type:id "label" -> connections
  // or just: type:id "label"
  const nodeMatch = line.match(
    /^(start|end|task|gateway|event|data|annotation|sub|subprocess):(\w+)\s+"([^"]+)"(?:\s*->\s*(.*))?$/
  );

  if (nodeMatch) {
    let [, typeRaw, id, label, connectionPart] = nodeMatch;
    
    // Normalize type
    const type = typeRaw === 'sub' ? 'subprocess' : typeRaw;

    const node = {
      id,
      type,
      label,
      depth,
    };

    const connections = connectionPart ? parseConnections(connectionPart) : [];

    return { node, connections };
  }

  return null;
}

function parseConnections(text) {
  // Split by -> but handle edge labels
  const parts = [];
  let current = '';
  let inBrackets = false;
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const char = text[i];
    
    if (char === '[') inBrackets = true;
    if (char === ']') inBrackets = false;
    if (char === '"') inQuotes = !inQuotes;

    // Check for -> arrow
    if (char === '-' && i + 1 < text.length && text[i + 1] === '>' && !inBrackets && !inQuotes) {
      if (current.trim()) {
        parts.push(current.trim());
      }
      current = '';
      i += 2; // Skip both - and >
      continue;
    }

    current += char;
    i++;
  }

  if (current.trim()) {
    // Check for edge label: [label: "text"]
    const labelMatch = current.match(/\[\s*label:\s*"([^"]+)"\s*\]/);
    if (labelMatch) {
      parts.push(`label:"${labelMatch[1]}"`);
      const remaining = current.replace(/\[\s*label:\s*"([^"]+)"\s*\]/, '').trim();
      if (remaining) {
        parts.push(remaining);
      }
    } else {
      parts.push(current.trim());
    }
  }

  return parts.filter(Boolean);
}

function serializeToDSL(diagram) {
  const lines = ['// BPMN Diagram', ''];

  const serializeFlow = (flow, depth = 0) => {
    const indent = '  '.repeat(depth);

    // Serialize nodes
    flow.nodes.forEach((node) => {
      if (node.type === 'subprocess' && node.children) {
        lines.push(`${indent}${node.type}:${node.id} "${node.label}" {`);
        serializeFlow(node.children, depth + 1);
        lines.push(`${indent}}`);
      } else {
        // Find outgoing edges from this node
        const outgoingEdges = flow.edges.filter((e) => e.from === node.id);
        if (outgoingEdges.length > 0) {
          const targets = outgoingEdges.map((e) => {
            if (e.label) {
              return `${e.to} [label: "${e.label}"]`;
            }
            return e.to;
          });
          lines.push(`${indent}${node.type}:${node.id} "${node.label}" -> ${targets.join(' -> ')}`);
        } else {
          lines.push(`${indent}${node.type}:${node.id} "${node.label}"`);
        }
      }
    });

    // Serialize standalone edges
    flow.edges.forEach((edge) => {
      const fromExists = flow.nodes.some((n) => n.id === edge.from);
      const toExists = flow.nodes.some((n) => n.id === edge.to);
      
      if (!fromExists || !toExists) {
        const labelPart = edge.label ? ` [label: "${edge.label}"]` : '';
        lines.push(`${indent}${edge.from} -> ${edge.to}${labelPart}`);
      }
    });
  };

  serializeFlow(diagram.flow);

  return lines.join('\n');
}
