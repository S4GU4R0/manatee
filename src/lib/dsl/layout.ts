import { DiagramNode, DiagramEdge, DiagramFlow, LayoutNode, LayoutFlow } from './types';

const NODE_SIZES = {
  start: { width: 36, height: 36 },
  end: { width: 36, height: 36 },
  task: { width: 100, height: 60 },
  gateway: { width: 40, height: 40 },
  subprocess: { width: 180, height: 120 },
  event: { width: 36, height: 36 },
  data: { width: 50, height: 60 },
  annotation: { width: 100, height: 40 },
};

const HORIZONTAL_GAP = 80;
const VERTICAL_GAP = 60;
const PADDING = 50;

export function layoutDiagram(flow: DiagramFlow, depth: number = 0): LayoutFlow {
  const nodes = flow.nodes;
  const edges = flow.edges;

  if (nodes.length === 0) {
    return {
      nodes: [],
      edges,
      bounds: { width: PADDING * 2, height: PADDING * 2 },
    };
  }

  // Filter out edges that reference non-existent nodes
  const validEdges = edges.filter((e) => 
    nodes.some((n) => n.id === e.from) && nodes.some((n) => n.id === e.to)
  );

  // Build adjacency info
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();

  nodes.forEach((n) => {
    outgoing.set(n.id, []);
    incoming.set(n.id, []);
  });

  validEdges.forEach((e) => {
    outgoing.get(e.from)?.push(e.to);
    incoming.get(e.to)?.push(e.from);
  });

  // Find start nodes (no incoming edges or type=start)
  const startNodes = nodes.filter(
    (n) => n.type === 'start' || (incoming.get(n.id)?.length ?? 0) === 0
  );

  // Level-based layout using topological sort
  const levels = new Map<string, number>();
  const queue: string[] = startNodes.map((n) => n.id);
  
  queue.forEach((id) => levels.set(id, 0));

  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentLevel = levels.get(current) ?? 0;

    const targets = outgoing.get(current) ?? [];
    targets.forEach((target) => {
      const existingLevel = levels.get(target);
      const newLevel = currentLevel + 1;
      
      if (existingLevel === undefined || newLevel > existingLevel) {
        levels.set(target, newLevel);
        // Re-queue if we found a longer path
        if (!queue.includes(target)) {
          queue.push(target);
        }
      }
    });
  }

  // Assign nodes that weren't reached
  nodes.forEach((n) => {
    if (!levels.has(n.id)) {
      levels.set(n.id, Math.max(...Array.from(levels.values()), 0) + 1);
    }
  });

  // Group nodes by level
  const levelGroups = new Map<number, string[]>();
  levels.forEach((level, id) => {
    if (!levelGroups.has(level)) {
      levelGroups.set(level, []);
    }
    levelGroups.get(level)!.push(id);
  });

  // Calculate positions
  const positions = new Map<string, { x: number; y: number }>();
  let maxWidth = 0;

  // Sort levels and assign positions
  const sortedLevels = Array.from(levelGroups.keys()).sort((a, b) => a - b);
  
  // Track cumulative X position based on actual node widths per level
  let cumulativeX = PADDING;
  const levelXPositions: number[] = [];

  // First pass: calculate X positions for each level based on max width in that level
  sortedLevels.forEach((level) => {
    const group = levelGroups.get(level)!;
    levelXPositions[level] = cumulativeX;
    
    // Find max width in this level
    let maxNodeWidth = 0;
    group.forEach((id) => {
      const node = nodes.find((n) => n.id === id)!;
      const size = getNodeSize(node);
      maxNodeWidth = Math.max(maxNodeWidth, size.width);
    });
    
    cumulativeX += maxNodeWidth + HORIZONTAL_GAP;
    maxWidth = Math.max(maxWidth, group.length);
  });

  // Second pass: assign positions with proper spacing
  sortedLevels.forEach((level) => {
    const group = levelGroups.get(level)!;
    const levelWidth = group.length;

    // Calculate total height needed for this level
    let totalHeight = 0;
    const nodeSizes: { id: string; size: { width: number; height: number } }[] = [];
    
    group.forEach((id) => {
      const node = nodes.find((n) => n.id === id)!;
      const size = getNodeSize(node);
      nodeSizes.push({ id, size });
      totalHeight += size.height;
    });
    totalHeight += (group.length - 1) * VERTICAL_GAP;

    // Center the level vertically if smaller than max
    const levelStartY = PADDING + (levelWidth < maxWidth ? (maxWidth - levelWidth) * VERTICAL_GAP / 2 : 0);
    
    let currentY = levelStartY;
    nodeSizes.forEach(({ id, size }) => {
      positions.set(id, {
        x: levelXPositions[level],
        y: currentY,
      });
      currentY += size.height + VERTICAL_GAP;
    });
  });

  // Create layout nodes
  const layoutNodes: LayoutNode[] = nodes.map((node) => {
    const pos = positions.get(node.id) ?? { x: 0, y: 0 };
    const size = getNodeSize(node);
    
    // Handle subprocess children
    let children: LayoutFlow | undefined;
    if (node.type === 'subprocess' && node.children) {
      children = layoutDiagram(node.children, depth + 1);
      // Adjust subprocess size to fit children
      size.width = Math.max(size.width, children.bounds.width + 20);
      size.height = Math.max(size.height, children.bounds.height + 40);
    }

    return {
      ...node,
      x: pos.x,
      y: pos.y,
      width: size.width,
      height: size.height,
      children,
      depth,
    };
  });

  // Calculate bounds
  let maxX = 0;
  let maxY = 0;

  layoutNodes.forEach((node) => {
    maxX = Math.max(maxX, node.x + node.width);
    maxY = Math.max(maxY, node.y + node.height);
  });

  return {
    nodes: layoutNodes,
    edges: validEdges,
    bounds: {
      width: maxX + PADDING,
      height: maxY + PADDING,
    },
  };
}

function getNodeSize(node: DiagramNode): { width: number; height: number } {
  const base = NODE_SIZES[node.type] ?? NODE_SIZES.task;
  
  // Adjust width based on label length (with fallback for undefined label)
  const label = node.label ?? '';
  const labelWidth = Math.max(base.width, label.length * 8 + 20);
  
  return {
    width: labelWidth,
    height: base.height,
  };
}

// Calculate edge path points with orthogonal routing to avoid overlaps
export function getEdgePath(
  from: LayoutNode,
  to: LayoutNode
): { path: string; labelPos: { x: number; y: number } } {
  // Calculate center points
  const fromCenter = {
    x: from.x + from.width / 2,
    y: from.y + from.height / 2,
  };
  
  const toCenter = {
    x: to.x + to.width / 2,
    y: to.y + to.height / 2,
  };

  // Determine if this is a horizontal or vertical connection
  const dx = toCenter.x - fromCenter.x;
  const dy = toCenter.y - fromCenter.y;
  
  // Calculate edge exit/entry points
  const angle = Math.atan2(dy, dx);
  const fromEdge = getEdgePoint(from, angle);
  const toEdge = getEdgePoint(to, angle + Math.PI);

  // Use orthogonal routing for better clarity
  let path: string;
  let labelPos: { x: number; y: number };

  if (Math.abs(dx) > Math.abs(dy) * 2) {
    // Primarily horizontal: simple curved line
    const midX = (fromEdge.x + toEdge.x) / 2;
    const controlOffset = Math.min(Math.abs(dx) * 0.1, 30);
    path = `M ${fromEdge.x} ${fromEdge.y} C ${midX} ${fromEdge.y}, ${midX} ${toEdge.y}, ${toEdge.x} ${toEdge.y}`;
    labelPos = { x: midX, y: (fromEdge.y + toEdge.y) / 2 - 8 };
  } else if (from.x === to.x || Math.abs(from.x - to.x) < 50) {
    // Same column or close: vertical with small offset
    const midY = (fromEdge.y + toEdge.y) / 2;
    const offsetX = 30;
    path = `M ${fromEdge.x} ${fromEdge.y} 
             C ${fromEdge.x + offsetX} ${fromEdge.y}, 
               ${toEdge.x + offsetX} ${toEdge.y}, 
               ${toEdge.x} ${toEdge.y}`;
    labelPos = { x: fromEdge.x + offsetX, y: midY };
  } else {
    // Diagonal or complex: use stepped path
    const midX = fromEdge.x + dx / 2;
    path = `M ${fromEdge.x} ${fromEdge.y} 
             L ${midX} ${fromEdge.y} 
             L ${midX} ${toEdge.y} 
             L ${toEdge.x} ${toEdge.y}`;
    labelPos = { x: midX, y: (fromEdge.y + toEdge.y) / 2 - 8 };
  }

  return { path, labelPos };
}

function getEdgePoint(node: LayoutNode, angle: number): { x: number; y: number } {
  const cx = node.x + node.width / 2;
  const cy = node.y + node.height / 2;

  // Handle different node shapes
  if (node.type === 'start' || node.type === 'end' || node.type === 'event') {
    // Circle
    const r = node.width / 2;
    return {
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
    };
  }

  if (node.type === 'gateway') {
    // Diamond
    const hw = node.width / 2;
    const hh = node.height / 2;
    
    // Find intersection with diamond
    const tan = Math.tan(angle);
    const dx = hw;
    const dy = hh;
    
    if (Math.abs(tan) <= dy / dx) {
      // Intersects left or right
      const x = angle > -Math.PI / 2 && angle < Math.PI / 2 ? node.x + node.width : node.x;
      const y = cy + (x - cx) * tan;
      return { x, y };
    } else {
      // Intersects top or bottom
      const y = angle > 0 ? node.y + node.height : node.y;
      const x = cx + (y - cy) / tan;
      return { x, y };
    }
  }

  // Rectangle (task, subprocess, data, annotation)
  const hw = node.width / 2;
  const hh = node.height / 2;

  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  if (Math.abs(cos) * hh > Math.abs(sin) * hw) {
    // Intersects left or right
    const x = cos > 0 ? node.x + node.width : node.x;
    const y = cy + sin * hw / Math.abs(cos);
    return { x, y };
  } else {
    // Intersects top or bottom
    const y = sin > 0 ? node.y + node.height : node.y;
    const x = cx + cos * hh / Math.abs(sin);
    return { x, y };
  }
}
