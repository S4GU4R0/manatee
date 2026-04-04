/**
 * SVG Diagram Renderer
 * Handles subprocess expansion and modal rendering
 */

const NODE_COLORS = {
  start: { fill: 'transparent', stroke: '#16a34a', text: '#16a34a' },
  end: { fill: 'transparent', stroke: '#dc2626', text: '#dc2626' },
  task: { fill: 'transparent', stroke: '#374151', text: '#1f2937' },
  gateway: { fill: 'transparent', stroke: '#d97706', text: '#92400e' },
  subprocess: { fill: 'rgba(20, 184, 166, 0.05)', stroke: '#14b8a6', text: '#0f766e' },
  event: { fill: 'transparent', stroke: '#f59e0b', text: '#92400e' },
  data: { fill: 'transparent', stroke: '#6b7280', text: '#374151' },
  annotation: { fill: 'transparent', stroke: '#9ca3af', text: '#6b7280' },
};

const STROKE_WIDTHS = {
  start: 2,
  end: 4,
  task: 1.5,
  gateway: 1.5,
  subprocess: 1.5,
  event: 2,
  data: 1.5,
  annotation: 1,
};

// Subprocess callbacks set by app.js
let onToggleSubprocessCallback = null;
let onOpenSubprocessModalCallback = null;

// Access expanded subprocesses through window (managed by app.js)
function isSubprocessExpanded(nodeId) {
  return window.expandedSubprocesses && window.expandedSubprocesses.has(nodeId);
}

function setSubprocessCallbacks(toggleFn, modalFn) {
  onToggleSubprocessCallback = toggleFn;
  onOpenSubprocessModalCallback = modalFn;
}

function wrapLabel(label, maxWidth, fontSize = 11, maxLines = 2) {
  // Approximate width per character (px) for the given font size
  const charWidth = fontSize * 0.6; // Rough estimate based on 6.6px for 11px font
  const maxCharsPerLine = Math.floor(maxWidth / charWidth);
  
  if (label.length <= maxCharsPerLine) {
    return [label];
  }
  
  const words = label.split(' ');
  const lines = [];
  let currentLine = '';
  
  for (const word of words) {
    const testLine = currentLine ? currentLine + ' ' + word : word;
    if (testLine.length <= maxCharsPerLine) {
      currentLine = testLine;
    } else {
      if (currentLine) {
        lines.push(currentLine);
      }
      // If a single word is longer than maxCharsPerLine, break it
      if (word.length > maxCharsPerLine) {
        const chunks = [];
        for (let i = 0; i < word.length; i += maxCharsPerLine) {
          chunks.push(word.slice(i, i + maxCharsPerLine));
        }
        // First chunk goes to current line, rest as new lines
        lines.push(chunks[0]);
        for (let j = 1; j < chunks.length; j++) {
          lines.push(chunks[j]);
        }
        currentLine = '';
      } else {
        currentLine = word;
      }
    }
  }
  
  if (currentLine) {
    lines.push(currentLine);
  }
  
  // Limit to maxLines
  if (lines.length > maxLines) {
    const lastLine = lines[maxLines - 1];
    const truncated = lastLine.slice(0, Math.max(1, maxCharsPerLine - 1)) + '…';
    return lines.slice(0, maxLines - 1).concat(truncated);
  }
  
  return lines;
}

function createMultilineText(x, y, lines, fontSize, fill, fontWeight = 500, lineHeight = 1.2) {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const lineHeightPx = fontSize * lineHeight;
  const totalHeight = lines.length * lineHeightPx;
  const startY = y - totalHeight / 2 + fontSize * 0.4; // Adjust vertical centering
  
  lines.forEach((line, i) => {
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', x);
    text.setAttribute('y', startY + i * lineHeightPx);
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('font-size', fontSize);
    text.setAttribute('font-weight', fontWeight);
    text.setAttribute('fill', fill);
    text.setAttribute('font-family', 'system-ui, sans-serif');
    text.textContent = line;
    g.appendChild(text);
  });
  
  return g;
}

function renderDiagram(flow, svg, options = {}) {
  const svgElement = typeof svg === 'string' ? document.getElementById(svg) : svg;
  if (!svgElement) return;

  // Clear existing
  svgElement.innerHTML = '';

  const isModal = options.isModal || false;
  const padding = 60;
  const width = Math.max(flow.bounds.width + padding * 2, 400);
  const height = Math.max(flow.bounds.height + padding * 2, 300);

  svgElement.setAttribute('viewBox', `${-padding} ${-padding} ${width} ${height}`);
  svgElement.setAttribute('width', '100%');
  svgElement.setAttribute('height', '100%');

  // Create defs
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  const markerId = isModal ? 'modal-arrowhead' : 'arrowhead';
  defs.innerHTML = `
    <marker id="${markerId}" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
      <path d="M0,0 L8,3 L0,6 L2,3 Z" fill="#6b7280" />
    </marker>
  `;
  svgElement.appendChild(defs);

  // Create group
  const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  if (!isModal) {
    group.setAttribute('id', 'diagram-group');
  }
  svgElement.appendChild(group);

  // Render edges first (behind nodes)
  flow.edges.forEach(edge => {
    const fromNode = flow.nodes.find(n => n.id === edge.from);
    const toNode = flow.nodes.find(n => n.id === edge.to);
    if (!fromNode || !toNode) return;

    const g = createEdgePath(fromNode, toNode, edge.label, markerId);
    group.appendChild(g);
  });

  // Render nodes
  flow.nodes.forEach(node => {
    const nodeGroup = createNodeElement(node, flow, isModal);
    group.appendChild(nodeGroup);
  });
}

function createEdgePath(fromNode, toNode, label, markerId) {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  
  const fromX = fromNode.x + fromNode.width / 2;
  const fromY = fromNode.y + fromNode.height;
  const toX = toNode.x + toNode.width / 2;
  const toY = toNode.y;
  
  const midY = (fromY + toY) / 2;
  const d = `M ${fromX} ${fromY} C ${fromX} ${midY}, ${toX} ${midY}, ${toX} ${toY}`;

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', '#9ca3af');
  path.setAttribute('stroke-width', '1.5');
  path.setAttribute('marker-end', `url(#${markerId})`);
  g.appendChild(path);

  if (label) {
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', (fromX + toX) / 2);
    text.setAttribute('y', midY - 5);
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('font-size', '10');
    text.setAttribute('fill', '#6b7280');
    text.setAttribute('font-family', 'system-ui, sans-serif');
    text.textContent = label;
    g.appendChild(text);
  }

  return g;
}

function createNodeElement(node, parentFlow, isModal = false) {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('class', 'diagram-node');
  g.setAttribute('data-node-id', node.id);
  g.setAttribute('tabindex', '0');
  g.setAttribute('role', 'button');
  g.setAttribute('aria-label', `${node.type} node: ${node.label}`);
  
  const colors = NODE_COLORS[node.type] || NODE_COLORS.task;
  const strokeWidth = STROKE_WIDTHS[node.type] || 1.5;
  const cx = node.x + node.width / 2;
  const cy = node.y + node.height / 2;

  // Check if this subprocess is expanded
  const isExpanded = isSubprocessExpanded(node.id);

  // Create shape based on type
  let shape;
  
  switch (node.type) {
    case 'start':
      shape = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      shape.setAttribute('cx', cx);
      shape.setAttribute('cy', cy);
      shape.setAttribute('r', node.width / 2 - 2);
      break;
      
    case 'end': {
      const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      const outer = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      outer.setAttribute('cx', cx);
      outer.setAttribute('cy', cy);
      outer.setAttribute('r', node.width / 2 - 2);
      outer.setAttribute('fill', colors.fill);
      outer.setAttribute('stroke', colors.stroke);
      outer.setAttribute('stroke-width', strokeWidth);
      
      const inner = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      inner.setAttribute('cx', cx);
      inner.setAttribute('cy', cy);
      inner.setAttribute('r', node.width / 2 - 8);
      inner.setAttribute('fill', colors.fill);
      inner.setAttribute('stroke', colors.stroke);
      inner.setAttribute('stroke-width', strokeWidth / 2);
      
      group.appendChild(outer);
      group.appendChild(inner);
      shape = group;
      break;
    }
      
    case 'event': {
      const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      const outer = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      outer.setAttribute('cx', cx);
      outer.setAttribute('cy', cy);
      outer.setAttribute('r', node.width / 2 - 2);
      outer.setAttribute('fill', colors.fill);
      outer.setAttribute('stroke', colors.stroke);
      outer.setAttribute('stroke-width', strokeWidth);
      
      const inner = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      inner.setAttribute('cx', cx);
      inner.setAttribute('cy', cy);
      inner.setAttribute('r', node.width / 2 - 6);
      inner.setAttribute('fill', colors.fill);
      inner.setAttribute('stroke', colors.stroke);
      inner.setAttribute('stroke-width', 1);
      
      group.appendChild(outer);
      group.appendChild(inner);
      shape = group;
      break;
    }
      
    case 'gateway':
      shape = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      const points = `${cx},${node.y + 4} ${node.x + node.width - 4},${cy} ${cx},${node.y + node.height - 4} ${node.x + 4},${cy}`;
      shape.setAttribute('points', points);
      break;
      
    case 'subprocess': {
      const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      
      // Main rect
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      const expandedHeight = isExpanded && node.children?.nodes?.length > 0 
        ? node.height + 80 // Extra height for nested preview
        : node.height;
      
      rect.setAttribute('x', node.x + 1);
      rect.setAttribute('y', node.y + 1);
      rect.setAttribute('width', node.width - 2);
      rect.setAttribute('height', expandedHeight - 2);
      rect.setAttribute('rx', 6);
      rect.setAttribute('ry', 6);
      rect.setAttribute('fill', isExpanded ? 'rgba(20, 184, 166, 0.05)' : colors.fill);
      rect.setAttribute('stroke', colors.stroke);
      rect.setAttribute('stroke-width', strokeWidth);
      if (isExpanded) {
        rect.setAttribute('stroke-dasharray', '4,2');
      }
      group.appendChild(rect);
      
      // Control buttons at bottom
      const btnY = node.y + expandedHeight - 20;
      
      // Expand/Collapse button
      const expandBtn = createSubprocessButton(
        cx - 24, btnY - 10, 28, 20, 
        isExpanded ? '−' : '+',
        () => {
          if (onToggleSubprocessCallback) {
            onToggleSubprocessCallback(node.id);
          }
        },
        colors.stroke
      );
      group.appendChild(expandBtn);
      
      // Zoom button (if has children)
      if (node.children?.nodes?.length > 0) {
        const zoomBtn = createSubprocessButton(
          cx + 4, btnY - 10, 28, 20,
          '⤢',
          () => {
            if (onOpenSubprocessModalCallback) {
              onOpenSubprocessModalCallback(node);
            }
          },
          colors.stroke
        );
        group.appendChild(zoomBtn);
      }
      
      // Nested flow preview (inline when expanded)
      if (isExpanded && node.children?.nodes?.length > 0) {
        const nestedLayout = layoutNestedFlow(node.children);
        const nestedGroup = createNestedFlowPreview(nestedLayout, node.x + 10, node.y + 40);
        group.appendChild(nestedGroup);
      }
      
      shape = group;
      break;
    }
      
    case 'data':
      shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      const d = `M ${node.x + 8} ${node.y + 1} 
                 L ${node.x + node.width - 1} ${node.y + 1} 
                 L ${node.x + node.width - 1} ${node.y + node.height - 8}
                 L ${node.x + node.width - 8} ${node.y + node.height - 1}
                 L ${node.x + 1} ${node.y + node.height - 1}
                 L ${node.x + 1} ${node.y + 8}
                 L ${node.x + 8} ${node.y + 1}
                 M ${node.x + node.width - 1} ${node.y + 8}
                 L ${node.x + node.width - 8} ${node.y + 8}
                 L ${node.x + node.width - 8} ${node.y + 1}`;
      shape.setAttribute('d', d);
      break;
      
    default: // task
      shape = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      shape.setAttribute('x', node.x + 1);
      shape.setAttribute('y', node.y + 1);
      shape.setAttribute('width', node.width - 2);
      shape.setAttribute('height', node.height - 2);
      shape.setAttribute('rx', 6);
      shape.setAttribute('ry', 6);
  }

  // Apply common styles
  if (node.type !== 'end' && node.type !== 'event' && node.type !== 'subprocess') {
    if (shape.setAttribute) {
      shape.setAttribute('fill', colors.fill);
      shape.setAttribute('stroke', colors.stroke);
      shape.setAttribute('stroke-width', strokeWidth);
    }
  }

  g.appendChild(shape);

  // Add label
  if (node.type !== 'subprocess') {
    const fontSize = node.type === 'gateway' ? 10 : 11;
    const lines = wrapLabel(node.label, node.width - 4, fontSize, 2);
    const labelGroup = createMultilineText(cx, cy + 1, lines, fontSize, colors.text, 500);
    labelGroup.setAttribute('class', 'node-label');
    g.appendChild(labelGroup);
  } else {
    // Subprocess label at top
    const fontSize = 11;
    const lines = wrapLabel(node.label, node.width - 24, fontSize, 2);
    const lineHeight = fontSize * 1.2;
    const startY = node.y + 18;
    lines.forEach((line, i) => {
      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', cx);
      text.setAttribute('y', startY + i * lineHeight);
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('font-size', fontSize);
      text.setAttribute('font-weight', 500);
      text.setAttribute('fill', colors.text);
      text.setAttribute('font-family', 'system-ui, sans-serif');
      text.textContent = line;
      g.appendChild(text);
    });
  }

  return g;
}

function createSubprocessButton(x, y, w, h, text, onClick, color) {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('class', 'subprocess-btn');
  g.style.cursor = 'pointer';
  
  const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  rect.setAttribute('x', x);
  rect.setAttribute('y', y);
  rect.setAttribute('width', w);
  rect.setAttribute('height', h);
  rect.setAttribute('rx', 4);
  rect.setAttribute('fill', 'white');
  rect.setAttribute('stroke', color);
  rect.setAttribute('stroke-width', 1.5);
  
  const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  label.setAttribute('x', x + w / 2);
  label.setAttribute('y', y + h / 2 + 4);
  label.setAttribute('text-anchor', 'middle');
  label.setAttribute('font-size', text === '⤢' ? 12 : 14);
  label.setAttribute('font-weight', '600');
  label.setAttribute('fill', color);
  label.setAttribute('font-family', 'system-ui, sans-serif');
  label.textContent = text;
  
  // Hover effect
  g.addEventListener('mouseenter', () => {
    rect.setAttribute('fill', 'rgba(20, 184, 166, 0.1)');
  });
  g.addEventListener('mouseleave', () => {
    rect.setAttribute('fill', 'white');
  });
  
  g.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  
  g.appendChild(rect);
  g.appendChild(label);
  return g;
}

function createNestedFlowPreview(layout, offsetX, offsetY) {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('transform', `translate(${offsetX}, ${offsetY}) scale(0.5)`);
  
  // Render edges
  layout.edges.forEach(edge => {
    const fromNode = layout.nodes.find(n => n.id === edge.from);
    const toNode = layout.nodes.find(n => n.id === edge.to);
    if (!fromNode || !toNode) return;
    
    const edgeG = createEdgePathForNested(fromNode, toNode, edge.label);
    g.appendChild(edgeG);
  });
  
  // Render nodes (simplified)
  layout.nodes.forEach(node => {
    const nodeG = createSimpleNode(node);
    g.appendChild(nodeG);
  });
  
  return g;
}

function createEdgePathForNested(fromNode, toNode, label) {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  
  const fromX = fromNode.x + fromNode.width / 2;
  const fromY = fromNode.y + fromNode.height;
  const toX = toNode.x + toNode.width / 2;
  const toY = toNode.y;
  
  const midY = (fromY + toY) / 2;
  const d = `M ${fromX} ${fromY} C ${fromX} ${midY}, ${toX} ${midY}, ${toX} ${toY}`;

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', '#9ca3af');
  path.setAttribute('stroke-width', '1.5');
  g.appendChild(path);

  return g;
}

function createSimpleNode(node) {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  
  const colors = NODE_COLORS[node.type] || NODE_COLORS.task;
  const cx = node.x + node.width / 2;
  const cy = node.y + node.height / 2;
  
  let shape;
  if (node.type === 'start' || node.type === 'end' || node.type === 'event') {
    shape = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    shape.setAttribute('cx', cx);
    shape.setAttribute('cy', cy);
    shape.setAttribute('r', node.width / 2 - 2);
  } else if (node.type === 'gateway') {
    shape = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    const points = `${cx},${node.y + 4} ${node.x + node.width - 4},${cy} ${cx},${node.y + node.height - 4} ${node.x + 4},${cy}`;
    shape.setAttribute('points', points);
  } else {
    shape = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    shape.setAttribute('x', node.x + 1);
    shape.setAttribute('y', node.y + 1);
    shape.setAttribute('width', node.width - 2);
    shape.setAttribute('height', node.height - 2);
    shape.setAttribute('rx', 4);
  }
  
  shape.setAttribute('fill', colors.fill);
  shape.setAttribute('stroke', colors.stroke);
  shape.setAttribute('stroke-width', 1.5);
  g.appendChild(shape);
  
  return g;
}

// Modal rendering
function renderModalDiagram(flow, svgElement) {
  renderDiagram(flow, svgElement, { isModal: true });
}
