/**
 * Layout Engine
 * Positions nodes and calculates edge paths
 */

const NODE_WIDTHS = {
  start: 48,
  end: 48,
  event: 48,
  task: 120,
  gateway: 48,
  subprocess: 160,
  data: 100,
  annotation: 140,
};

const NODE_HEIGHTS = {
  start: 48,
  end: 48,
  event: 48,
  task: 60,
  gateway: 48,
  subprocess: 120, // Extra room for controls
  data: 60,
  annotation: 40,
};

function layoutDiagram(flow, isNested = false) {
  const nodes = flow.nodes.map(node => ({
    ...node,
    width: NODE_WIDTHS[node.type] || 100,
    height: NODE_HEIGHTS[node.type] || 60,
    x: 0,
    y: 0,
  }));

  // Build adjacency list
  const outgoing = new Map();
  nodes.forEach(n => outgoing.set(n.id, []));
  flow.edges.forEach(edge => {
    const list = outgoing.get(edge.from) || [];
    list.push(edge);
    outgoing.set(edge.from, list);
  });

  // Topological sort levels
  const levels = [];
  const visited = new Set();
  const inDegree = new Map();
  
  nodes.forEach(n => inDegree.set(n.id, 0));
  flow.edges.forEach(e => {
    inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1);
  });

  let currentLevel = nodes.filter(n => (inDegree.get(n.id) || 0) === 0);
  
  while (currentLevel.length > 0) {
    levels.push(currentLevel);
    currentLevel.forEach(n => visited.add(n.id));
    
    const nextLevel = [];
    currentLevel.forEach(n => {
      const edges = outgoing.get(n.id) || [];
      edges.forEach(edge => {
        if (!visited.has(edge.to)) {
          inDegree.set(edge.to, (inDegree.get(edge.to) || 0) - 1);
          if (inDegree.get(edge.to) === 0) {
            const node = nodes.find(n2 => n2.id === edge.to);
            if (node && !nextLevel.includes(node)) {
              nextLevel.push(node);
            }
          }
        }
      });
    });
    
    currentLevel = nextLevel;
  }

  // Position nodes level by level
  const levelHeight = 180;
  const nodeSpacing = 50;
  
  levels.forEach((level, levelIdx) => {
    const totalWidth = level.reduce((sum, n) => sum + n.width, 0) + (level.length - 1) * nodeSpacing;
    let x = -totalWidth / 2;
    
    level.forEach(node => {
      node.x = x;
      node.y = levelIdx * levelHeight;
      x += node.width + nodeSpacing;
    });
  });

  // Calculate bounds
  const bounds = {
    width: Math.max(...nodes.map(n => n.x + n.width), 200),
    height: Math.max(...nodes.map(n => n.y + n.height), 200),
  };

  return {
    nodes,
    edges: flow.edges,
    bounds,
  };
}

// Layout for nested subprocess view (scaled down)
function layoutNestedFlow(flow) {
  const layout = layoutDiagram(flow, true);
  return layout;
}

function getEdgePath(fromNode, toNode) {
  const fromX = fromNode.x + fromNode.width / 2;
  const fromY = fromNode.y + fromNode.height;
  const toX = toNode.x + toNode.width / 2;
  const toY = toNode.y;

  // Simple curved path
  const midY = (fromY + toY) / 2;
  const path = `M ${fromX} ${fromY} C ${fromX} ${midY}, ${toX} ${midY}, ${toX} ${toY}`;

  return {
    path,
    labelPos: {
      x: (fromX + toX) / 2,
      y: midY - 5,
    },
  };
}

function truncateLabel(label, maxWidth) {
  const maxChars = Math.floor(maxWidth / 7);
  if (label.length <= maxChars) return label;
  return label.slice(0, Math.max(1, maxChars - 1)) + '…';
}

// Calculate viewBox for modal
function calculateModalViewBox(flow) {
  const padding = 60;
  const width = Math.max(flow.bounds?.width || 400, 400);
  const height = Math.max(flow.bounds?.height || 300, 300);
  return `${-padding} ${-padding} ${width + padding * 2} ${height + padding * 2}`;
}
