/**
 * Renderer: turns a layout into an SVG string.
 *
 * Each node type is told apart three ways (shape, fill and outline colour), and
 * every colour pair meets WCAG contrast: text at least 4.5:1, lines and shape
 * outlines at least 3:1 against the page. Colours are written into the SVG so an
 * exported file looks the same as the screen.
 */
import { FONTS } from './layout.js';

export const FONT_FAMILY = "system-ui, -apple-system, 'Segoe UI', Roboto, Inter, 'Helvetica Neue', Arial, sans-serif";

export const PALETTES = {
  light: {
    bg: '#ffffff',
    text: '#111827',
    muted: '#374151',
    edge: '#4b5563',
    labelBg: '#ffffff',
    focus: '#2563eb',
    nodes: {
      start: { fill: '#dcfce7', stroke: '#15803d' },
      end: { fill: '#fee2e2', stroke: '#b91c1c' },
      event: { fill: '#fef3c7', stroke: '#b45309' },
      task: { fill: '#eff6ff', stroke: '#1d4ed8' },
      subprocess: { fill: '#f5f3ff', stroke: '#6d28d9' },
      gateway: { fill: '#fef9c3', stroke: '#a16207' },
      data: { fill: '#f8fafc', stroke: '#475569' },
      annotation: { fill: 'none', stroke: '#64748b' },
    },
  },
  dark: {
    bg: '#13171f',
    text: '#e5e7eb',
    muted: '#cbd5e1',
    edge: '#9ca3af',
    labelBg: '#13171f',
    focus: '#60a5fa',
    nodes: {
      start: { fill: '#052e16', stroke: '#4ade80' },
      end: { fill: '#450a0a', stroke: '#f87171' },
      event: { fill: '#451a03', stroke: '#fbbf24' },
      task: { fill: '#172554', stroke: '#60a5fa' },
      subprocess: { fill: '#2e1065', stroke: '#a78bfa' },
      gateway: { fill: '#422006', stroke: '#facc15' },
      data: { fill: '#1e293b', stroke: '#94a3b8' },
      annotation: { fill: 'none', stroke: '#94a3b8' },
    },
  },
};

const TYPE_NAMES = {
  start: 'Start event',
  end: 'End event',
  event: 'Event',
  task: 'Task',
  subprocess: 'Subprocess',
  gateway: 'Gateway',
  data: 'Data',
  annotation: 'Note',
};

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const r1 = (v) => Math.round(v * 10) / 10;

/** Text block: lines centred on cx, block centred on cy (or starting at top). */
function textLines(text, x, top, anchor, color, weight = text.font.weight) {
  const { size, line } = text.font;
  return text.lines
    .map((l, i) => {
      const y = top + i * line + line / 2 + size * 0.35;
      return `<text x="${r1(x)}" y="${r1(y)}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" fill="${color}">${esc(l)}</text>`;
    })
    .join('');
}

/** Orthogonal path with softly rounded corners. */
function edgePath(points, radius = 6) {
  if (points.length < 2) return '';
  let d = `M${r1(points[0].x)},${r1(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i - 1];
    const c = points[i];
    const n = points[i + 1];
    const lin = Math.hypot(c.x - p.x, c.y - p.y);
    const lout = Math.hypot(n.x - c.x, n.y - c.y);
    const r = Math.min(radius, lin / 2, lout / 2);
    const ax = c.x - ((c.x - p.x) / lin) * r;
    const ay = c.y - ((c.y - p.y) / lin) * r;
    const bx = c.x + ((n.x - c.x) / lout) * r;
    const by = c.y + ((n.y - c.y) / lout) * r;
    d += ` L${r1(ax)},${r1(ay)} Q${r1(c.x)},${r1(c.y)} ${r1(bx)},${r1(by)}`;
  }
  const last = points[points.length - 1];
  return `${d} L${r1(last.x)},${r1(last.y)}`;
}

function nodeShape(n, colors) {
  const { fill, stroke } = colors;
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  switch (n.type) {
    case 'start':
      return `<circle class="shape" cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(n.w / 2 - 1)}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
    case 'end':
      return `<circle class="shape" cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(n.w / 2 - 2)}" fill="${fill}" stroke="${stroke}" stroke-width="4"/>`;
    case 'event':
      return (
        `<circle class="shape" cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(n.w / 2 - 1)}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>` +
        `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(n.w / 2 - 5)}" fill="none" stroke="${stroke}" stroke-width="1.5"/>`
      );
    case 'gateway': {
      const pts = `${r1(cx)},${r1(n.y + 1)} ${r1(n.x + n.w - 1)},${r1(cy)} ${r1(cx)},${r1(n.y + n.h - 1)} ${r1(n.x + 1)},${r1(cy)}`;
      const k = n.w * 0.17;
      return (
        `<polygon class="shape" points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>` +
        `<path d="M${r1(cx - k)},${r1(cy - k)} L${r1(cx + k)},${r1(cy + k)} M${r1(cx + k)},${r1(cy - k)} L${r1(cx - k)},${r1(cy + k)}" stroke="${stroke}" stroke-width="3" stroke-linecap="round"/>`
      );
    }
    case 'data': {
      const f = 10;
      const d = `M${r1(n.x + 1)},${r1(n.y + 1)} H${r1(n.x + n.w - f)} L${r1(n.x + n.w - 1)},${r1(n.y + f)} V${r1(n.y + n.h - 1)} H${r1(n.x + 1)} Z`;
      const fold = `M${r1(n.x + n.w - f)},${r1(n.y + 1)} V${r1(n.y + f)} H${r1(n.x + n.w - 1)}`;
      return `<path class="shape" d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/><path d="${fold}" fill="none" stroke="${stroke}" stroke-width="1.5"/>`;
    }
    case 'annotation':
      return (
        `<rect class="shape" x="${r1(n.x)}" y="${r1(n.y)}" width="${r1(n.w)}" height="${r1(n.h)}" fill="transparent" stroke="none"/>` +
        `<path d="M${r1(n.x + 10)},${r1(n.y + 1)} H${r1(n.x + 1)} V${r1(n.y + n.h - 1)} H${r1(n.x + 10)}" fill="none" stroke="${stroke}" stroke-width="2"/>`
      );
    case 'subprocess':
      return `<rect class="shape" x="${r1(n.x + 1)}" y="${r1(n.y + 1)}" width="${r1(n.w - 2)}" height="${r1(n.h - 2)}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
    default:
      return `<rect class="shape" x="${r1(n.x + 1)}" y="${r1(n.y + 1)}" width="${r1(n.w - 2)}" height="${r1(n.h - 2)}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
  }
}

/** BPMN marker for a subprocess: a small square with + (collapsed) or - (expanded). */
function subMarker(n, stroke, bg) {
  const s = 14;
  const x = n.x + n.w / 2 - s / 2;
  const y = n.y + n.h - s - 7;
  const cx = x + s / 2;
  const cy = y + s / 2;
  const plus = n.expanded ? '' : `M${r1(cx)},${r1(cy - 4)} V${r1(cy + 4)}`;
  return (
    `<rect x="${r1(x)}" y="${r1(y)}" width="${s}" height="${s}" rx="2" fill="${bg}" stroke="${stroke}" stroke-width="1.5"/>` +
    `<path d="M${r1(cx - 4)},${r1(cy)} H${r1(cx + 4)} ${plus}" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round"/>`
  );
}

function renderEdges(layout, pal, markerId) {
  return layout.edges
    .map((e) => {
      const d = edgePath(e.points);
      let label = '';
      if (e.labelBox) {
        const b = e.labelBox;
        const text = { lines: b.lines, font: FONTS.edge };
        label =
          `<rect x="${r1(b.x - 3)}" y="${r1(b.y - 1)}" width="${r1(b.w + 6)}" height="${r1(b.h + 2)}" rx="3" fill="${pal.labelBg}" fill-opacity="0.92"/>` +
          textLines(text, b.x + b.w / 2, b.y, 'middle', pal.muted);
      }
      // Sequence flow: solid with a filled head. Data association: dotted with an
      // open head. Association to a note: dotted, no head (BPMN 2.0 notation).
      const dotted = e.kind === 'association' || e.kind === 'data' ? ' stroke-dasharray="2 4" stroke-linecap="round"' : '';
      const head = e.kind === 'association' ? '' : ` marker-end="url(#${markerId}${e.kind === 'data' ? '-open' : ''})"`;
      return `<g class="edge edge-${e.kind || 'flow'}" data-from="${esc(e.from)}" data-to="${esc(e.to)}"><path d="${d}" fill="none" stroke="${pal.edge}" stroke-width="1.75" stroke-linejoin="round"${dotted}${head}/>${label}</g>`;
    })
    .join('');
}

function renderNodes(layout, pal, markerId, depth) {
  return layout.nodes
    .map((n) => {
      const colors = pal.nodes[n.type] || pal.nodes.task;
      const parts = [nodeShape(n, colors)];
      if (n.labelBox) {
        const b = n.labelBox;
        const x = b.align === 'start' ? b.x : b.x + b.w / 2;
        parts.push(textLines(n.text, x, b.y, b.align, pal.text));
      } else if (n.expanded) {
        parts.push(textLines(n.text, n.x + n.w / 2, n.y + 10, 'middle', pal.text, 600));
        const inner = n.child;
        const ox = n.x + n.childOffset.x;
        const oy = n.y + n.childOffset.y;
        parts.push(`<g transform="translate(${r1(ox)},${r1(oy)})">${renderEdges(inner, pal, markerId)}${renderNodes(inner, pal, markerId, depth + 1)}</g>`);
      } else if (n.type === 'annotation') {
        parts.push(textLines(n.text, n.x + 12, n.y + (n.h - n.text.height) / 2, 'start', pal.text, 400));
      } else {
        const lift = n.type === 'subprocess' && n.hasChildren ? 10 : 0;
        parts.push(textLines(n.text, n.x + n.w / 2, n.y + (n.h - n.text.height) / 2 - lift, 'middle', pal.text));
      }
      if (n.type === 'subprocess' && n.hasChildren) parts.push(subMarker(n, colors.stroke, pal.bg));
      const toggle = n.type === 'subprocess' && n.hasChildren;
      const state = toggle ? (n.expanded ? ', open. Press Enter to fold' : ', folded. Press Enter to open') : '';
      const attrs = `class="node node-${n.type}" data-id="${esc(n.id)}" data-line="${n.line || ''}"${toggle ? ' data-toggle="1"' : ''} tabindex="0" role="button" aria-label="${esc(`${TYPE_NAMES[n.type] || n.type}: ${n.label}${state}`)}"`;
      return `<g ${attrs}>${parts.join('')}</g>`;
    })
    .join('');
}

/**
 * @param {object} layout result of layoutFlow
 * @param {{theme?: 'light'|'dark', idPrefix?: string, background?: boolean, padding?: number}} opts
 * @returns {{svg: string, inner: string, width: number, height: number, viewBox: number[]}}
 */
export function renderDiagram(layout, opts = {}) {
  const pal = PALETTES[opts.theme === 'dark' ? 'dark' : 'light'];
  const pad = opts.padding ?? 24;
  const markerId = `${opts.idPrefix || 'mt'}-arrow`;
  const defs = `<defs><marker id="${markerId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0.5 L9.5,5 L0,9.5 Z" fill="${pal.edge}"/></marker><marker id="${markerId}-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto"><path d="M0.5,0.5 L9,5 L0.5,9.5" fill="none" stroke="${pal.edge}" stroke-width="1.5" stroke-linejoin="round"/></marker></defs>`;
  const inner = `${defs}<g class="edges">${renderEdges(layout, pal, markerId)}</g><g class="nodes">${renderNodes(layout, pal, markerId, 0)}</g>`;
  const width = layout.width + pad * 2;
  const height = layout.height + pad * 2;
  const viewBox = [-pad, -pad, width, height];
  const bg = opts.background ? `<rect x="${-pad}" y="${-pad}" width="${width}" height="${height}" fill="${pal.bg}"/>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox.join(' ')}" width="${width}" height="${height}" font-family="${esc(FONT_FAMILY)}">${bg}${inner}</svg>`;
  return { svg, inner: bg + inner, width, height, viewBox };
}
