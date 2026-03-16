'use client';

import React, { useRef, useState, useEffect, useMemo } from 'react';
import { LayoutFlow, LayoutNode } from '@/lib/dsl/types';
import { getEdgePath } from '@/lib/dsl/layout';

interface DiagramRendererProps {
  flow: LayoutFlow;
  onNodeClick?: (node: LayoutNode) => void;
  selectedNodeId?: string;
}

// BPMN-compliant minimalist color scheme
const NODE_COLORS: Record<string, { fill: string; stroke: string; text: string }> = {
  start: { fill: 'transparent', stroke: '#16a34a', text: '#16a34a' },
  end: { fill: 'transparent', stroke: '#dc2626', text: '#dc2626' },
  task: { fill: 'transparent', stroke: '#374151', text: '#1f2937' },
  gateway: { fill: 'transparent', stroke: '#d97706', text: '#92400e' },
  subprocess: { fill: 'rgba(20, 184, 166, 0.05)', stroke: '#14b8a6', text: '#0f766e' },
  event: { fill: 'transparent', stroke: '#f59e0b', text: '#92400e' },
  data: { fill: 'transparent', stroke: '#6b7280', text: '#374151' },
  annotation: { fill: 'transparent', stroke: '#9ca3af', text: '#6b7280' },
};

const STROKE_WIDTHS: Record<string, number> = {
  start: 2,
  end: 4,
  task: 1.5,
  gateway: 1.5,
  subprocess: 1.5,
  event: 2,
  data: 1.5,
  annotation: 1,
};

export function DiagramRenderer({ flow, onNodeClick, selectedNodeId }: DiagramRendererProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [expandedSubs, setExpandedSubs] = useState<Set<string>>(new Set());
  
  // Modal state for subprocess zoom
  const [modalSubprocess, setModalSubprocess] = useState<LayoutNode | null>(null);
  const [modalScale, setModalScale] = useState(1);
  const [modalPan, setModalPan] = useState({ x: 0, y: 0 });
  const [isModalDragging, setIsModalDragging] = useState(false);
  const [modalDragStart, setModalDragStart] = useState({ x: 0, y: 0 });

  // Calculate viewBox to center the diagram
  const viewBox = useMemo(() => {
    const padding = 40;
    const diagramWidth = flow.bounds.width + padding * 2;
    const diagramHeight = flow.bounds.height + padding * 2;
    return `${-padding} ${-padding} ${diagramWidth} ${diagramHeight}`;
  }, [flow.bounds]);

  // Mouse handlers for main diagram
  const handleMouseDown = (e: React.MouseEvent) => {
    const target = e.target as Element;
    if (target.closest('button') || target.closest('.subprocess-btn')) return;
    
    if (target === containerRef.current || target.tagName === 'svg' || target.tagName === 'g' || target.tagName === 'path') {
      setIsDragging(true);
      setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging) {
      setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
    }
  };

  const handleMouseUp = () => setIsDragging(false);

  // Touch handlers
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      const target = e.target as Element;
      if (target.closest('button') || target.closest('.subprocess-btn')) return;
      
      setIsDragging(true);
      setDragStart({ x: e.touches[0].clientX - pan.x, y: e.touches[0].clientY - pan.y });
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (isDragging && e.touches.length === 1) {
      setPan({ x: e.touches[0].clientX - dragStart.x, y: e.touches[0].clientY - dragStart.y });
    }
  };

  const handleTouchEnd = () => setIsDragging(false);

  // Zoom handler
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    setScale((s) => Math.min(Math.max(s * (e.deltaY > 0 ? 0.9 : 1.1), 0.25), 4));
  };

  const toggleSubprocess = (nodeId: string) => {
    setExpandedSubs((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  const openSubprocessModal = (node: LayoutNode) => {
    setModalSubprocess(node);
    setModalScale(1);
    setModalPan({ x: 0, y: 0 });
  };

  const closeSubprocessModal = () => {
    setModalSubprocess(null);
  };

  // Modal mouse handlers
  const handleModalMouseDown = (e: React.MouseEvent) => {
    setIsModalDragging(true);
    setModalDragStart({ x: e.clientX - modalPan.x, y: e.clientY - modalPan.y });
  };

  const handleModalMouseMove = (e: React.MouseEvent) => {
    if (isModalDragging) {
      setModalPan({ x: e.clientX - modalDragStart.x, y: e.clientY - modalDragStart.y });
    }
  };

  const handleModalMouseUp = () => setIsModalDragging(false);

  const handleModalWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    setModalScale((s) => Math.min(Math.max(s * (e.deltaY > 0 ? 0.9 : 1.1), 0.25), 4));
  };

  // Reset view
  const resetView = () => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  };

  const resetModalView = () => {
    setModalScale(1);
    setModalPan({ x: 0, y: 0 });
  };

  return (
    <div
      ref={containerRef}
      className="w-full h-full overflow-hidden cursor-grab active:cursor-grabbing bg-muted/30 relative"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onWheel={handleWheel}
    >
      <svg
        id="diagram-svg"
        width="100%"
        height="100%"
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
          transformOrigin: '0 0',
        }}
        suppressHydrationWarning
      >
        <defs>
          <marker
            id="arrowhead"
            markerWidth="8"
            markerHeight="6"
            refX="7"
            refY="3"
            orient="auto"
          >
            <path d="M0,0 L8,3 L0,6 L2,3 Z" fill="#6b7280" />
          </marker>
          
          <filter id="selected-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        <g>
          {/* Render edges */}
          {flow.edges.map((edge) => {
            const fromNode = flow.nodes.find((n) => n.id === edge.from);
            const toNode = flow.nodes.find((n) => n.id === edge.to);
            if (!fromNode || !toNode) return null;
            const { path, labelPos } = getEdgePath(fromNode, toNode);

            return (
              <g key={edge.id}>
                <path
                  d={path}
                  fill="none"
                  stroke="#9ca3af"
                  strokeWidth={1.5}
                  markerEnd="url(#arrowhead)"
                  className="transition-colors"
                  suppressHydrationWarning
                />
                {edge.label && (
                  <text
                    x={labelPos.x}
                    y={labelPos.y}
                    textAnchor="middle"
                    fontSize={10}
                    fill="#6b7280"
                    fontFamily="system-ui, sans-serif"
                  >
                    {edge.label}
                  </text>
                )}
              </g>
            );
          })}

          {/* Render nodes */}
          {flow.nodes.map((node) => {
            const colors = NODE_COLORS[node.type] || NODE_COLORS.task;
            const strokeWidth = STROKE_WIDTHS[node.type] || 1.5;
            const isExpanded = expandedSubs.has(node.id);
            const isSelected = selectedNodeId === node.id;
            const cx = node.x + node.width / 2;
            const cy = node.y + node.height / 2;

            return (
              <g
                key={node.id}
                onClick={() => onNodeClick?.(node)}
                className="cursor-pointer"
                filter={isSelected ? 'url(#selected-glow)' : undefined}
              >
                {/* Start node */}
                {node.type === 'start' && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={node.width / 2 - 2}
                    fill={colors.fill}
                    stroke={colors.stroke}
                    strokeWidth={strokeWidth}
                    className="transition-all hover:stroke-[3px]"
                  />
                )}

                {/* End node */}
                {node.type === 'end' && (
                  <>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={node.width / 2 - 2}
                      fill={colors.fill}
                      stroke={colors.stroke}
                      strokeWidth={strokeWidth}
                      className="transition-all hover:stroke-[5px]"
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={node.width / 2 - 8}
                      fill={colors.fill}
                      stroke={colors.stroke}
                      strokeWidth={strokeWidth / 2}
                    />
                  </>
                )}

                {/* Event node */}
                {node.type === 'event' && (
                  <>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={node.width / 2 - 2}
                      fill={colors.fill}
                      stroke={colors.stroke}
                      strokeWidth={strokeWidth}
                      className="transition-all hover:stroke-[2.5px]"
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={node.width / 2 - 6}
                      fill={colors.fill}
                      stroke={colors.stroke}
                      strokeWidth={1}
                    />
                  </>
                )}

                {/* Gateway node */}
                {node.type === 'gateway' && (
                  <polygon
                    points={`${cx},${node.y + 4} ${node.x + node.width - 4},${cy} ${cx},${node.y + node.height - 4} ${node.x + 4},${cy}`}
                    fill={colors.fill}
                    stroke={colors.stroke}
                    strokeWidth={strokeWidth}
                    className="transition-all hover:stroke-[2.5px]"
                  />
                )}

                {/* Task node */}
                {node.type === 'task' && (
                  <rect
                    x={node.x + 1}
                    y={node.y + 1}
                    width={node.width - 2}
                    height={node.height - 2}
                    rx={6}
                    ry={6}
                    fill={colors.fill}
                    stroke={colors.stroke}
                    strokeWidth={strokeWidth}
                    className="transition-all hover:stroke-[2px]"
                  />
                )}

                {/* Data node */}
                {node.type === 'data' && (
                  <path
                    d={`M ${node.x + 8} ${node.y + 1} 
                        L ${node.x + node.width - 1} ${node.y + 1} 
                        L ${node.x + node.width - 1} ${node.y + node.height - 8}
                        L ${node.x + node.width - 8} ${node.y + node.height - 1}
                        L ${node.x + 1} ${node.y + node.height - 1}
                        L ${node.x + 1} ${node.y + 8}
                        L ${node.x + 8} ${node.y + 1}
                        M ${node.x + node.width - 1} ${node.y + 8}
                        L ${node.x + node.width - 8} ${node.y + 8}
                        L ${node.x + node.width - 8} ${node.y + 1}`}
                    fill={colors.fill}
                    stroke={colors.stroke}
                    strokeWidth={strokeWidth}
                    className="transition-all hover:stroke-[2px]"
                  />
                )}

                {/* Subprocess node */}
                {node.type === 'subprocess' && (
                  <g>
                    <rect
                      x={node.x + 1}
                      y={node.y + 1}
                      width={node.width - 2}
                      height={node.height - 2}
                      rx={6}
                      ry={6}
                      fill={isExpanded ? 'rgba(20, 184, 166, 0.03)' : colors.fill}
                      stroke={isSelected ? '#0d9488' : colors.stroke}
                      strokeWidth={isSelected ? 2 : strokeWidth}
                      strokeDasharray={isExpanded ? "4,2" : undefined}
                      className="transition-all hover:stroke-[2px]"
                    />
                    {/* Control buttons at bottom */}
                    <g transform={`translate(${cx}, ${node.y + node.height - 16})`}>
                      {/* Expand/Collapse button */}
                      <g 
                        className="subprocess-btn cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSubprocess(node.id);
                        }}
                      >
                        <rect
                          x={-32}
                          y={-10}
                          width={28}
                          height={20}
                          rx={4}
                          fill="white"
                          stroke={colors.stroke}
                          strokeWidth={1.5}
                        />
                        <text
                          x={-18}
                          y={4}
                          textAnchor="middle"
                          fontSize={16}
                          fontWeight={600}
                          fill={colors.stroke}
                          fontFamily="system-ui, sans-serif"
                        >
                          {isExpanded ? '−' : '+'}
                        </text>
                      </g>
                      
                      {/* Zoom button */}
                      {node.children && (
                        <g 
                          className="subprocess-btn cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            openSubprocessModal(node);
                          }}
                        >
                          <rect
                            x={4}
                            y={-10}
                            width={28}
                            height={20}
                            rx={4}
                            fill="white"
                            stroke={colors.stroke}
                            strokeWidth={1.5}
                          />
                          <text
                            x={18}
                            y={4}
                            textAnchor="middle"
                            fontSize={14}
                            fontWeight={500}
                            fill={colors.stroke}
                            fontFamily="system-ui, sans-serif"
                          >
                            ⤢
                          </text>
                        </g>
                      )}
                    </g>
                    {/* Nested flow (inline preview) */}
                    {isExpanded && node.children && (
                      <g transform={`translate(${node.x + 12}, ${node.y + 30})`}>
                        <NestedFlow flow={node.children} />
                      </g>
                    )}
                  </g>
                )}

                {/* Node label */}
                {node.type !== 'subprocess' && (
                  <text
                    x={cx}
                    y={cy + 1}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={node.type === 'gateway' ? 10 : 11}
                    fontWeight={500}
                    fill={colors.text}
                    fontFamily="system-ui, sans-serif"
                    className="pointer-events-none select-none"
                  >
                    {truncateLabel(node.label, node.width)}
                  </text>
                )}

                {/* Subprocess label */}
                {node.type === 'subprocess' && (
                  <text
                    x={cx}
                    y={node.y + 18}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={500}
                    fill={colors.text}
                    fontFamily="system-ui, sans-serif"
                    className="pointer-events-none select-none"
                  >
                    {truncateLabel(node.label, node.width - 20)}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      {/* Zoom controls */}
      <div className="absolute bottom-4 right-4 flex flex-col gap-1">
        <button
          onClick={() => setScale((s) => Math.min(s * 1.2, 4))}
          className="w-8 h-8 rounded-md bg-white/90 border border-gray-200 shadow-sm flex items-center justify-center hover:bg-gray-50 text-sm text-gray-600"
          title="Zoom in"
        >
          +
        </button>
        <button
          onClick={() => setScale((s) => Math.max(s / 1.2, 0.25))}
          className="w-8 h-8 rounded-md bg-white/90 border border-gray-200 shadow-sm flex items-center justify-center hover:bg-gray-50 text-sm text-gray-600"
          title="Zoom out"
        >
          −
        </button>
        <button
          onClick={resetView}
          className="w-8 h-8 rounded-md bg-white/90 border border-gray-200 shadow-sm flex items-center justify-center hover:bg-gray-50 text-xs text-gray-600"
          title="Reset view"
        >
          ⟲
        </button>
      </div>

      {/* Zoom indicator */}
      <div className="absolute bottom-4 left-4 px-2 py-1 rounded-md bg-white/90 border border-gray-200 text-xs text-gray-500">
        {Math.round(scale * 100)}%
      </div>

      {/* Subprocess Modal */}
      {modalSubprocess && modalSubprocess.children && (
        <div 
          className="absolute inset-0 bg-white/95 backdrop-blur-sm z-10"
          onMouseDown={handleModalMouseDown}
          onMouseMove={handleModalMouseMove}
          onMouseUp={handleModalMouseUp}
          onMouseLeave={handleModalMouseUp}
          onWheel={handleModalWheel}
        >
          {/* Modal header */}
          <div className="absolute top-0 left-0 right-0 h-12 bg-white border-b flex items-center justify-between px-4 z-20">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-gray-700">{modalSubprocess.label}</span>
              <span className="text-xs text-gray-400">• Subprocess View</span>
            </div>
            <button
              onClick={closeSubprocessModal}
              className="w-8 h-8 rounded-md hover:bg-gray-100 flex items-center justify-center text-gray-500 hover:text-gray-700"
              title="Close"
            >
              ✕
            </button>
          </div>
          
          {/* Modal SVG */}
          <svg
            className="w-full h-full pt-12"
            viewBox={`${-40} ${-40} ${modalSubprocess.children.bounds.width + 80} ${modalSubprocess.children.bounds.height + 80}`}
            preserveAspectRatio="xMidYMid meet"
            style={{
              transform: `translate(${modalPan.x}px, ${modalPan.y}px) scale(${modalScale})`,
              transformOrigin: '0 0',
              cursor: isModalDragging ? 'grabbing' : 'grab',
            }}
            suppressHydrationWarning
          >
            <defs>
              <marker
                id="modal-arrowhead"
                markerWidth="8"
                markerHeight="6"
                refX="7"
                refY="3"
                orient="auto"
              >
                <path d="M0,0 L8,3 L0,6 L2,3 Z" fill="#6b7280" />
              </marker>
            </defs>
            
            <g>
              {modalSubprocess.children.edges.map((edge) => {
                const fromNode = modalSubprocess.children!.nodes.find((n) => n.id === edge.from);
                const toNode = modalSubprocess.children!.nodes.find((n) => n.id === edge.to);
                if (!fromNode || !toNode) return null;
                const { path, labelPos } = getEdgePath(fromNode, toNode);
                return (
                  <g key={edge.id}>
                    <path
                      d={path}
                      fill="none"
                      stroke="#9ca3af"
                      strokeWidth={1.5}
                      markerEnd="url(#modal-arrowhead)"
                      suppressHydrationWarning
                    />
                    {edge.label && (
                      <text
                        x={labelPos.x}
                        y={labelPos.y}
                        textAnchor="middle"
                        fontSize={10}
                        fill="#6b7280"
                        fontFamily="system-ui, sans-serif"
                      >
                        {edge.label}
                      </text>
                    )}
                  </g>
                );
              })}
              
              {modalSubprocess.children.nodes.map((node) => (
                <NodeRenderer key={node.id} node={node} />
              ))}
            </g>
          </svg>
          
          {/* Modal zoom controls */}
          <div className="absolute bottom-4 right-4 flex flex-col gap-1 z-20">
            <button
              onClick={() => setModalScale((s) => Math.min(s * 1.2, 4))}
              className="w-8 h-8 rounded-md bg-white/90 border border-gray-200 shadow-sm flex items-center justify-center hover:bg-gray-50 text-sm text-gray-600"
              title="Zoom in"
            >
              +
            </button>
            <button
              onClick={() => setModalScale((s) => Math.max(s / 1.2, 0.25))}
              className="w-8 h-8 rounded-md bg-white/90 border border-gray-200 shadow-sm flex items-center justify-center hover:bg-gray-50 text-sm text-gray-600"
              title="Zoom out"
            >
              −
            </button>
            <button
              onClick={resetModalView}
              className="w-8 h-8 rounded-md bg-white/90 border border-gray-200 shadow-sm flex items-center justify-center hover:bg-gray-50 text-xs text-gray-600"
              title="Reset view"
            >
              ⟲
            </button>
          </div>
          
          <div className="absolute bottom-4 left-4 px-2 py-1 rounded-md bg-white/90 border border-gray-200 text-xs text-gray-500 z-20">
            {Math.round(modalScale * 100)}%
          </div>
        </div>
      )}
    </div>
  );
}

// Separate node renderer for cleaner code
function NodeRenderer({ node }: { node: LayoutNode }) {
  const colors = NODE_COLORS[node.type] || NODE_COLORS.task;
  const strokeWidth = STROKE_WIDTHS[node.type] || 1.5;
  const cx = node.x + node.width / 2;
  const cy = node.y + node.height / 2;

  return (
    <g>
      {node.type === 'start' && (
        <circle cx={cx} cy={cy} r={node.width / 2 - 2} fill={colors.fill} stroke={colors.stroke} strokeWidth={strokeWidth} />
      )}
      {node.type === 'end' && (
        <>
          <circle cx={cx} cy={cy} r={node.width / 2 - 2} fill={colors.fill} stroke={colors.stroke} strokeWidth={strokeWidth} />
          <circle cx={cx} cy={cy} r={node.width / 2 - 8} fill={colors.fill} stroke={colors.stroke} strokeWidth={strokeWidth / 2} />
        </>
      )}
      {node.type === 'event' && (
        <>
          <circle cx={cx} cy={cy} r={node.width / 2 - 2} fill={colors.fill} stroke={colors.stroke} strokeWidth={strokeWidth} />
          <circle cx={cx} cy={cy} r={node.width / 2 - 6} fill={colors.fill} stroke={colors.stroke} strokeWidth={1} />
        </>
      )}
      {node.type === 'gateway' && (
        <polygon
          points={`${cx},${node.y + 4} ${node.x + node.width - 4},${cy} ${cx},${node.y + node.height - 4} ${node.x + 4},${cy}`}
          fill={colors.fill}
          stroke={colors.stroke}
          strokeWidth={strokeWidth}
        />
      )}
      {(node.type === 'task' || node.type === 'data') && (
        <rect
          x={node.x + 1}
          y={node.y + 1}
          width={node.width - 2}
          height={node.height - 2}
          rx={6}
          ry={6}
          fill={colors.fill}
          stroke={colors.stroke}
          strokeWidth={strokeWidth}
        />
      )}
      <text
        x={cx}
        y={cy + 1}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={node.type === 'gateway' ? 10 : 11}
        fontWeight={500}
        fill={colors.text}
        fontFamily="system-ui, sans-serif"
        className="pointer-events-none select-none"
      >
        {truncateLabel(node.label, node.width)}
      </text>
    </g>
  );
}

// Nested flow renderer (smaller scale for inline preview)
function NestedFlow({ flow }: { flow: LayoutFlow }) {
  return (
    <g transform="scale(0.55)">
      {flow.edges.map((edge) => {
        const fromNode = flow.nodes.find((n) => n.id === edge.from);
        const toNode = flow.nodes.find((n) => n.id === edge.to);
        if (!fromNode || !toNode) return null;
        const { path } = getEdgePath(fromNode, toNode);
        return (
          <path
            key={edge.id}
            d={path}
            fill="none"
            stroke="#9ca3af"
            strokeWidth={1.5}
            markerEnd="url(#arrowhead)"
            suppressHydrationWarning
          />
        );
      })}
      {flow.nodes.map((node) => (
        <NodeRenderer key={node.id} node={node} />
      ))}
    </g>
  );
}

function truncateLabel(label: string, maxWidth: number): string {
  const maxChars = Math.floor(maxWidth / 7);
  if (label.length <= maxChars) return label;
  return label.slice(0, Math.max(1, maxChars - 1)) + '…';
}
