/**
 * Layout engine: a layered (Sugiyama-style) layout with orthogonal arrows.
 *
 * 1. Loops are found with a depth-first pass; the arrows that close a loop are
 *    left out of ranking and drawn around the side instead.
 * 2. Every node gets a rank (longest path), long arrows get invisible bend points
 *    in the ranks they pass through, and the order inside each rank is chosen to
 *    cut crossings.
 * 3. Positions inside each rank pull each node toward its neighbours while keeping
 *    the spacing, so branches spread evenly and chains stay straight.
 * 4. Arrows run in channels between ranks; arrows that would share a channel line
 *    get their own track.
 *
 * The same code lays out top-to-bottom (TD) or left-to-right (LR): it works in
 * "rank" and "cross" coordinates and maps them to x and y at the end.
 * All coordinates in the result start at 0,0.
 */

export const FONTS = {
  inside: { size: 13, line: 17, weight: 500 },
  outside: { size: 12, line: 15, weight: 500 },
  edge: { size: 12, line: 15, weight: 500 },
};

const OUTSIDE_LABEL_TYPES = new Set(['start', 'end', 'event', 'gateway', 'data']);
const SHAPE_SIZES = {
  start: [36, 36],
  end: [36, 36],
  event: [36, 36],
  gateway: [48, 48],
  data: [36, 46],
};

const NODE_GAP = 40; // space between neighbouring nodes in a rank
const DUMMY_GAP = 18; // space next to an arrow's bend point
const TRACK = 12; // distance between parallel arrow tracks
const LABEL_GAP = 8; // space between a small shape and its outside label
const LANE_GAP = 28; // distance from the diagram to the first loop-back lane

/** Rough text width when no real measurer is given (Node tests). */
export function approxMeasure(text, size) {
  let w = 0;
  for (const ch of text) {
    if (/[A-Z@#%&MWmw]/.test(ch)) w += 0.72;
    else if (/[ilIjtf.,:;'!|]/.test(ch)) w += 0.3;
    else if (ch === ' ') w += 0.28;
    else if (ch.codePointAt(0) > 0x2e80) w += 1;
    else w += 0.56;
  }
  return w * size;
}

/** Word-wrap text to maxWidth. Never truncates; very long words are split. */
export function wrapText(text, maxWidth, size, measure) {
  const words = String(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let cur = '';
  const pushWord = (word) => {
    // split a single over-long word into pieces that fit
    let piece = '';
    for (const ch of word) {
      if (piece && measure(piece + ch, size) > maxWidth) {
        lines.push(piece);
        piece = ch;
      } else piece += ch;
    }
    return piece;
  };
  for (const word of words) {
    const test = cur ? `${cur} ${word}` : word;
    if (measure(test, size) <= maxWidth) {
      cur = test;
    } else if (!cur) {
      cur = pushWord(word);
    } else {
      lines.push(cur);
      cur = measure(word, size) <= maxWidth ? word : pushWord(word);
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function textBlock(text, maxWidth, font, measure) {
  const lines = wrapText(text, maxWidth, font.size, measure);
  const width = Math.max(...lines.map((l) => measure(l, font.size)), 0);
  return { lines, width: Math.ceil(width), height: lines.length * font.line, font };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Size one node: its shape box and, for small shapes, the label beside it. */
function sizeNode(node, opts) {
  const { measure, expanded } = opts;
  const n = { ...node, outside: OUTSIDE_LABEL_TYPES.has(node.type) };
  if (n.outside) {
    const [w, h] = SHAPE_SIZES[node.type];
    n.w = w;
    n.h = h;
    n.text = textBlock(node.label, opts.direction === 'TD' ? 130 : 104, FONTS.outside, measure);
    return n;
  }
  if (node.type === 'annotation') {
    n.text = textBlock(node.label, 170, FONTS.inside, measure);
    n.w = n.text.width + 22;
    n.h = Math.max(36, n.text.height + 16);
    return n;
  }
  if (node.type === 'subprocess' && expanded.has(node.id) && node.children && node.children.nodes.length) {
    const child = layoutFlow(node.children, opts);
    const pad = 20;
    const innerW = child.width + pad * 2;
    n.text = textBlock(node.label, Math.max(140, innerW - 56), FONTS.inside, measure);
    const header = n.text.height + 18;
    n.w = Math.max(innerW, n.text.width + 64, 170);
    n.h = header + child.height + pad + 30; // 30: band for the -/open controls
    n.expanded = true;
    n.child = child;
    n.childOffset = { x: (n.w - child.width) / 2, y: header };
    return n;
  }
  // task, or a collapsed subprocess
  const isSub = node.type === 'subprocess';
  n.text = textBlock(node.label, 160, FONTS.inside, measure);
  n.w = clamp(n.text.width + 28, isSub ? 140 : 120, 190);
  n.h = Math.max(isSub ? 76 : 60, n.text.height + (isSub ? 46 : 26));
  return n;
}

/** Number of crossings between two adjacent layers. */
function countCrossings(upper, lower, succ) {
  const posL = new Map(lower.map((v, i) => [v, i]));
  const segs = [];
  upper.forEach((u, i) => (succ.get(u) || []).forEach((v) => posL.has(v) && segs.push([i, posL.get(v)])));
  let c = 0;
  for (let a = 0; a < segs.length; a++) {
    for (let b = a + 1; b < segs.length; b++) {
      if ((segs[a][0] - segs[b][0]) * (segs[a][1] - segs[b][1]) < 0) c++;
    }
  }
  return c;
}

/**
 * Place items in order with minimum separations, as close as possible to their
 * desired positions (least squares; pool-adjacent-violators).
 */
function placeInOrder(desired, seps) {
  const n = desired.length;
  const offs = [0];
  for (let i = 1; i < n; i++) offs[i] = offs[i - 1] + seps[i - 1];
  const blocks = [];
  for (let i = 0; i < n; i++) {
    blocks.push({ sum: desired[i] - offs[i], count: 1, start: i });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1];
      const a = blocks[blocks.length - 2];
      if (a.sum / a.count <= b.sum / b.count) break;
      a.sum += b.sum;
      a.count += b.count;
      blocks.pop();
    }
  }
  const out = new Array(n);
  blocks.forEach((b, bi) => {
    const end = bi + 1 < blocks.length ? blocks[bi + 1].start : n;
    const z = b.sum / b.count;
    for (let i = b.start; i < end; i++) out[i] = z + offs[i];
  });
  return out;
}

/**
 * @param {{nodes: object[], edges: object[]}} flow
 * @param {{direction?: 'TD'|'LR', measure?: Function, expanded?: Set<string>}} options
 */
export function layoutFlow(flow, options = {}) {
  const opts = {
    direction: options.direction === 'LR' ? 'LR' : 'TD',
    measure: options.measure || approxMeasure,
    expanded: options.expanded || new Set(),
  };
  const TD = opts.direction === 'TD';
  const nodes = flow.nodes.map((n) => sizeNode(n, opts));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = flow.edges.filter((e) => byId.has(e.from) && byId.has(e.to)).map((e) => ({ ...e }));

  if (!nodes.length) return { direction: opts.direction, nodes: [], edges: [], width: 0, height: 0 };

  // Abstract extents of each node: cross axis before/after its centre, rank size.
  nodes.forEach((n) => {
    const shapeCross = TD ? n.w : n.h;
    const shapeRank = TD ? n.h : n.w;
    n.shapeRank = shapeRank;
    n.crossBefore = shapeCross / 2;
    n.crossAfter = shapeCross / 2;
    n.rankSize = shapeRank;
    if (n.outside) {
      const labelCross = TD ? n.text.width : n.text.height;
      const labelRank = TD ? n.text.height : n.text.width;
      n.crossAfter += LABEL_GAP + labelCross;
      n.rankSize = Math.max(shapeRank, labelRank);
    }
  });
  // A step that loops back to itself gets a small loop on its cross-before side
  // (left in TD, top in LR), away from any outside label.
  const SELF_OUT = 20;
  edges.forEach((e) => {
    if (e.from !== e.to) return;
    const n = byId.get(e.from);
    if (n.selfRoom) return;
    let room = SELF_OUT + 8;
    if (e.label) {
      e.labelText = textBlock(e.label, 120, FONTS.edge, opts.measure);
      room += (TD ? e.labelText.width : e.labelText.height) + 6;
      n.rankSize = Math.max(n.rankSize, TD ? e.labelText.height : e.labelText.width);
    }
    n.selfRoom = room;
    n.crossBefore += room;
  });

  // ---- 1. find loop-closing arrows (depth-first) ----
  const out = new Map(nodes.map((n) => [n.id, []]));
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  edges.forEach((e) => {
    out.get(e.from).push(e);
    if (e.from !== e.to) indeg.set(e.to, indeg.get(e.to) + 1);
  });
  const roots = [
    ...nodes.filter((n) => indeg.get(n.id) === 0),
    ...nodes.filter((n) => n.type === 'start'),
    ...nodes,
  ];
  const state = new Map(); // 1 = on stack, 2 = done
  const visit = (id) => {
    state.set(id, 1);
    for (const e of out.get(id)) {
      if (e.from === e.to) {
        e.self = true;
        continue;
      }
      const s = state.get(e.to);
      if (s === 1) e.back = true;
      else if (!s) visit(e.to);
    }
    state.set(id, 2);
  };
  roots.forEach((n) => !state.has(n.id) && visit(n.id));

  const fwd = edges.filter((e) => !e.back && !e.self);
  const succ = new Map(nodes.map((n) => [n.id, []]));
  const pred = new Map(nodes.map((n) => [n.id, []]));
  fwd.forEach((e) => {
    succ.get(e.from).push(e.to);
    pred.get(e.to).push(e.from);
  });

  // ---- 2. ranks: longest path, then pull sources down next to their targets ----
  const rank = new Map();
  const remaining = new Map(nodes.map((n) => [n.id, pred.get(n.id).length]));
  const queue = nodes.filter((n) => remaining.get(n.id) === 0).map((n) => n.id);
  const topo = [];
  while (queue.length) {
    const id = queue.shift();
    topo.push(id);
    const r = Math.max(-1, ...pred.get(id).map((p) => rank.get(p))) + 1;
    rank.set(id, r);
    succ.get(id).forEach((s) => {
      remaining.set(s, remaining.get(s) - 1);
      if (remaining.get(s) === 0) queue.push(s);
    });
  }
  [...topo].reverse().forEach((id) => {
    const n = byId.get(id);
    if (pred.get(id).length === 0 && succ.get(id).length && n.type !== 'start') {
      rank.set(id, Math.min(...succ.get(id).map((s) => rank.get(s))) - 1);
    }
  });
  const minRank = Math.min(...rank.values());
  rank.forEach((r, id) => rank.set(id, r - minRank));
  const layerCount = Math.max(...rank.values()) + 1;

  // ---- bend points for arrows that span more than one rank ----
  const items = new Map(); // id -> item (real node or bend point)
  nodes.forEach((n) => items.set(n.id, { id: n.id, node: n, layer: rank.get(n.id), before: n.crossBefore, after: n.crossAfter }));
  const isucc = new Map(nodes.map((n) => [n.id, []]));
  const ipred = new Map(nodes.map((n) => [n.id, []]));
  const link = (a, b) => {
    isucc.get(a).push(b);
    ipred.get(b).push(a);
  };
  fwd.forEach((e) => {
    const chain = [e.from];
    for (let l = rank.get(e.from) + 1; l < rank.get(e.to); l++) {
      const id = `\u0000${e.id}:${l}`;
      items.set(id, { id, dummy: true, layer: l, before: 0, after: 0 });
      isucc.set(id, []);
      ipred.set(id, []);
      chain.push(id);
    }
    chain.push(e.to);
    for (let i = 0; i + 1 < chain.length; i++) link(chain[i], chain[i + 1]);
    e.chain = chain;
  });

  // ---- 3. order inside layers ----
  const layers = Array.from({ length: layerCount }, () => []);
  const seen = new Set();
  const place = (id) => {
    if (seen.has(id)) return;
    seen.add(id);
    layers[items.get(id).layer].push(id);
    isucc.get(id).forEach(place);
  };
  [...nodes].sort((a, b) => rank.get(a.id) - rank.get(b.id)).forEach((n) => place(n.id));
  items.forEach((_, id) => place(id));

  const totalCrossings = (ls) => {
    let c = 0;
    for (let l = 0; l + 1 < ls.length; l++) c += countCrossings(ls[l], ls[l + 1], isucc);
    return c;
  };
  let best = layers.map((l) => [...l]);
  let bestC = totalCrossings(best);
  for (let iter = 0; iter < 24 && bestC > 0; iter++) {
    const down = iter % 2 === 0;
    const range = down ? [...Array(layerCount).keys()].slice(1) : [...Array(layerCount).keys()].reverse().slice(1);
    range.forEach((l) => {
      const ref = layers[down ? l - 1 : l + 1];
      const pos = new Map(ref.map((v, i) => [v, i]));
      const keyed = layers[l].map((v, i) => {
        const nb = (down ? ipred : isucc).get(v).filter((x) => pos.has(x));
        const key = nb.length ? nb.reduce((s, x) => s + pos.get(x), 0) / nb.length : i;
        return { v, key, i };
      });
      keyed.sort((a, b) => a.key - b.key || a.i - b.i);
      layers[l] = keyed.map((k) => k.v);
    });
    const c = totalCrossings(layers);
    if (c < bestC) {
      bestC = c;
      best = layers.map((l) => [...l]);
    }
  }
  best.forEach((l, i) => (layers[i] = l));

  // ---- 4. cross positions ----
  const sep = (a, b) => {
    const ia = items.get(a);
    const ib = items.get(b);
    const gap = ia.dummy && ib.dummy ? 14 : ia.dummy || ib.dummy ? DUMMY_GAP : NODE_GAP;
    return ia.after + gap + ib.before;
  };
  const cross = new Map();
  layers.forEach((layer) => {
    let c = 0;
    layer.forEach((id, i) => {
      if (i > 0) c += sep(layer[i - 1], id);
      cross.set(id, c);
    });
    const shift = c / 2; // centre each layer on 0 to start
    layer.forEach((id) => cross.set(id, cross.get(id) - shift));
  });
  const relax = (l, neighbours) => {
    const layer = layers[l];
    if (!layer.length) return;
    const desired = layer.map((id) => {
      const nb = neighbours(id);
      if (!nb.length) return cross.get(id);
      return nb.reduce((s, x) => s + cross.get(x), 0) / nb.length;
    });
    const seps = layer.slice(1).map((id, i) => sep(layer[i], id));
    placeInOrder(desired, seps).forEach((c, i) => cross.set(layer[i], c));
  };
  for (let round = 0; round < 10; round++) {
    for (let l = 1; l < layerCount; l++) relax(l, (id) => ipred.get(id));
    for (let l = layerCount - 2; l >= 0; l--) relax(l, (id) => isucc.get(id));
  }
  for (let l = 0; l < layerCount; l++) relax(l, (id) => [...ipred.get(id), ...isucc.get(id)]);

  // Straighten: move a node onto a neighbour's line when that removes a bend and
  // the spacing in its layer still holds. Small jogs read as mistakes.
  // A node moves together with everything already lined up with it.
  const neighbours = (id) => [...ipred.get(id), ...isucc.get(id)];
  const slot = new Map();
  const refreshSlots = () => layers.forEach((layer) => layer.forEach((id, i) => slot.set(id, { layer, i })));
  refreshSlots();
  const aligned = (id) => {
    const c = cross.get(id);
    const group = new Set([id]);
    const stack = [id];
    while (stack.length) {
      neighbours(stack.pop()).forEach((x) => {
        if (!group.has(x) && Math.abs(cross.get(x) - c) < 0.5) {
          group.add(x);
          stack.push(x);
        }
      });
    }
    return group;
  };
  const groupJogs = (group, delta) => {
    let j = 0;
    group.forEach((id) =>
      neighbours(id).forEach((x) => {
        const cx = cross.get(x) + (group.has(x) ? delta : 0);
        if (Math.abs(cx - (cross.get(id) + delta)) >= 0.5) j++;
      }),
    );
    return j;
  };
  const fits = (group, delta) =>
    [...group].every((id) => {
      const { layer, i } = slot.get(id);
      const c = cross.get(id) + delta;
      const left = layer[i - 1];
      const right = layer[i + 1];
      if (left && !group.has(left) && cross.get(left) + sep(left, id) > c + 0.01) return false;
      if (right && !group.has(right) && cross.get(right) - sep(id, right) < c - 0.01) return false;
      return true;
    });
  for (let pass = 0; pass < 8; pass++) {
    let moved = false;
    items.forEach((_, id) => {
      const group = aligned(id);
      const cur = cross.get(id);
      const before = groupJogs(group, 0);
      if (!before) return;
      let best = null;
      group.forEach((g) =>
        neighbours(g).forEach((x) => {
          if (group.has(x)) return;
          const delta = cross.get(x) - cur;
          if (Math.abs(delta) < 0.5 || !fits(group, delta)) return;
          const gain = before - groupJogs(group, delta);
          if (gain > 0 && (!best || gain > best.gain)) best = { delta, gain };
        }),
      );
      if (best) {
        group.forEach((g) => cross.set(g, cross.get(g) + best.delta));
        moved = true;
      }
    });
    if (!moved) break;
  }
  let minCross = Infinity;
  items.forEach((it, id) => (minCross = Math.min(minCross, cross.get(id) - it.before)));
  cross.forEach((c, id) => cross.set(id, Math.round(c - minCross)));

  // ---- 5. arrow channels between layers ----
  // gap g lies after layer g; gap -1 is before layer 0.
  const gapSegs = new Map();
  const addSeg = (gap, c1, c2, key, edge) => {
    if (!gapSegs.has(gap)) gapSegs.set(gap, []);
    gapSegs.get(gap).push({ lo: Math.min(c1, c2), hi: Math.max(c1, c2), key, edge });
  };
  const fanOut = new Map();
  const fanIn = new Map();
  fwd.forEach((e) => {
    fanOut.set(e.from, (fanOut.get(e.from) || 0) + 1);
    fanIn.set(e.to, (fanIn.get(e.to) || 0) + 1);
  });

  // lanes for loop-closing arrows, outside the diagram on the cross-after side
  const back = edges.filter((e) => e.back);
  back.sort((a, b) => rank.get(a.from) - rank.get(a.to) - (rank.get(b.from) - rank.get(b.to)));
  const layerMax = (lo, hi) => {
    let m = -Infinity;
    for (let l = lo; l <= hi; l++) layers[l].forEach((id) => (m = Math.max(m, cross.get(id) + items.get(id).after)));
    return m;
  };
  const usedLanes = [];
  back.forEach((e) => {
    const lo = rank.get(e.to);
    const hi = rank.get(e.from);
    let lane = layerMax(lo, hi) + LANE_GAP;
    // step outward past lanes that overlap in rank
    usedLanes
      .filter((u) => !(u.hi < lo || u.lo > hi))
      .forEach((u) => (lane = Math.max(lane, u.c + TRACK + 2)));
    usedLanes.push({ lo, hi, c: lane });
    e.lane = lane;
  });

  // A dotted line (note or data) never shares a port with the sequence flow, or it
  // would read as part of that flow. Where a step has other arrows on that side,
  // the dotted line joins it off centre, on the side its other end lies.
  const flowNode = (id) => !['data', 'annotation'].includes(byId.get(id).type);
  const portOffset = (id, towards) => {
    const n = byId.get(id);
    const halfC = (TD ? n.w : n.h) / 2;
    const sign = Math.sign(towards - cross.get(id)) || 1;
    return sign * Math.min(halfC * 0.55, 30);
  };
  fwd.forEach((e) => {
    e.offFrom = 0;
    e.offTo = 0;
    if (flowNode(e.from) && flowNode(e.to)) return;
    if (flowNode(e.from) && fanOut.get(e.from) > 1) e.offFrom = portOffset(e.from, cross.get(e.chain[1]));
    if (flowNode(e.to) && fanIn.get(e.to) > 1) e.offTo = portOffset(e.to, cross.get(e.chain[e.chain.length - 2]));
    // When the note or data object reaches across to that off-centre port, leave it
    // there too, so the dotted line runs straight instead of down a flow arrow's line.
    const reach = (id, c) => {
      const half = (TD ? byId.get(id).w : byId.get(id).h) / 2;
      return Math.abs(c - cross.get(id)) < half - 8;
    };
    if (e.offTo && !flowNode(e.from) && e.chain.length === 2) {
      const c = cross.get(e.to) + e.offTo;
      if (reach(e.from, c)) e.offFrom = c - cross.get(e.from);
    }
    if (e.offFrom && !flowNode(e.to) && e.chain.length === 2 && flowNode(e.from)) {
      const c = cross.get(e.from) + e.offFrom;
      if (reach(e.to, c)) e.offTo = c - cross.get(e.to);
    }
  });
  const crossAt = (e, id) => cross.get(id) + (id === e.from ? e.offFrom || 0 : id === e.to ? e.offTo || 0 : 0);

  fwd.forEach((e) => {
    e.hops = [];
    const dotted = !(flowNode(e.from) && flowNode(e.to));
    for (let i = 0; i + 1 < e.chain.length; i++) {
      const a = e.chain[i];
      const b = e.chain[i + 1];
      const ca = crossAt(e, a);
      const cb = crossAt(e, b);
      if (Math.abs(ca - cb) < 1) {
        cross.set(b, b === e.to ? cross.get(b) : ca); // keep straight runs exactly straight
        continue;
      }
      const first = i === 0;
      const last = i + 2 === e.chain.length;
      let key = `${e.id}:${i}`;
      if (dotted) key = `own:${e.id}:${i}`;
      else if (first && fanOut.get(e.from) > 1) key = `src:${e.from}`;
      else if (last && fanIn.get(e.to) > 1) key = `dst:${e.to}`;
      const gap = items.get(a).layer;
      e.hops.push({ i, gap, key });
      addSeg(gap, ca, cb, key, e);
    }
  });
  // A loop leaves or enters a node through its side when nothing in the node's
  // layer sits further out and the side has no label; otherwise it uses a channel.
  const lastInLayer = (id) => {
    const layer = layers[rank.get(id)];
    return layer[layer.length - 1] === id;
  };
  back.forEach((e) => {
    const cu = cross.get(e.from);
    const cv = cross.get(e.to);
    e.sideOut = lastInLayer(e.from) && !byId.get(e.from).outside;
    e.sideIn = lastInLayer(e.to) && !byId.get(e.to).outside;
    if (!e.sideOut) addSeg(rank.get(e.from), cu, e.lane, `back:${e.id}:out`, e);
    if (!e.sideIn) addSeg(rank.get(e.to) - 1, e.lane, cv, `back:${e.id}:in`, e);
  });

  // assign tracks inside each gap
  const tracks = new Map(); // `${gap}|${key}` -> track index
  const gapTracks = new Map();
  gapSegs.forEach((segs, gap) => {
    const merged = new Map();
    segs.forEach((s) => {
      const m = merged.get(s.key);
      if (m) {
        m.lo = Math.min(m.lo, s.lo);
        m.hi = Math.max(m.hi, s.hi);
      } else merged.set(s.key, { ...s });
    });
    const list = [...merged.values()].sort((a, b) => a.lo - b.lo || a.hi - b.hi);
    const ends = [];
    list.forEach((s) => {
      let t = ends.findIndex((end) => end < s.lo - 10);
      if (t === -1) {
        t = ends.length;
        ends.push(s.hi);
      } else ends[t] = s.hi;
      tracks.set(`${gap}|${s.key}`, t);
    });
    gapTracks.set(gap, ends.length);
  });

  // ---- 6. rank positions ----
  const layerSize = layers.map((layer) => Math.max(0, ...layer.map((id) => (items.get(id).node ? items.get(id).node.rankSize : 0))));
  const edgeLabelRank = (e) => {
    if (!e.label) return 0;
    if (!e.labelText) e.labelText = textBlock(e.label, 120, FONTS.edge, opts.measure);
    return TD ? e.labelText.height : e.labelText.width;
  };
  // room a gap needs after its channel for arrow labels
  const gapNeed = new Map();
  const need = (gap, v) => gapNeed.set(gap, Math.max(gapNeed.get(gap) || 0, v));
  fwd.forEach((e) => {
    if (!e.label) return;
    const g = e.hops.length ? e.hops[0].gap : rank.get(e.from);
    need(g, edgeLabelRank(e) + (e.hops.length ? 12 : 24));
  });
  const gapSize = (g) => {
    const t = gapTracks.get(g) || 0;
    const zone = Math.max(0, t - 1) * TRACK;
    if (g < 0 || g >= layerCount - 1) return t ? 16 + zone + 16 : 0;
    const post = Math.max(26, gapNeed.get(g) || 0);
    return 26 + zone + post;
  };
  const layerStart = [];
  let r = gapSize(-1);
  for (let l = 0; l < layerCount; l++) {
    layerStart[l] = r;
    r += layerSize[l] + gapSize(l);
  }
  const center = (l) => layerStart[l] + layerSize[l] / 2;
  const trackPos = (gap, key) => {
    const t = tracks.get(`${gap}|${key}`) || 0;
    const count = gapTracks.get(gap) || 1;
    if (gap < 0) return layerStart[0] - gapSize(-1) + 16 + t * TRACK;
    const begin = layerStart[gap] + layerSize[gap];
    if (gap >= layerCount - 1) return begin + 16 + t * TRACK;
    return begin + 26 + (t - 0) * TRACK - (count - 1) * 0; // tracks stack downward from the top margin
  };

  // ---- 7. build final geometry ----
  const toXY = (rk, cr) => (TD ? { x: cr, y: rk } : { x: rk, y: cr });
  const shapeBefore = (id) => center(rank.get(id)) - byId.get(id).shapeRank / 2;
  const shapeAfter = (id) => center(rank.get(id)) + byId.get(id).shapeRank / 2;
  // where the outline is, `d` off centre along the cross axis (side -1 before, +1 after)
  const outlineAt = (id, d, side) => {
    const n = byId.get(id);
    const halfR = n.shapeRank / 2;
    const halfC = (TD ? n.w : n.h) / 2;
    let inset = halfR;
    if (d && n.type === 'gateway') inset = halfR * (1 - Math.abs(d) / halfC);
    else if (d && ['start', 'end', 'event'].includes(n.type)) inset = Math.sqrt(Math.max(0, halfR * halfR - d * d));
    return center(rank.get(id)) + side * inset;
  };

  const outNodes = nodes.map((n) => {
    const c = cross.get(n.id);
    const rc = center(rank.get(n.id));
    const p = toXY(rc, c);
    const res = {
      id: n.id,
      type: n.type,
      label: n.label,
      line: n.line,
      x: p.x - n.w / 2,
      y: p.y - n.h / 2,
      w: n.w,
      h: n.h,
      text: n.text,
    };
    if (n.outside) {
      res.labelBox = TD
        ? { x: res.x + n.w + LABEL_GAP, y: p.y - n.text.height / 2, w: n.text.width, h: n.text.height, align: 'start' }
        : { x: p.x - n.text.width / 2, y: res.y + n.h + LABEL_GAP, w: n.text.width, h: n.text.height, align: 'middle' };
    }
    if (n.expanded) {
      res.expanded = true;
      res.child = n.child;
      res.childOffset = n.childOffset;
    }
    if (n.type === 'subprocess') res.hasChildren = !!(n.children && n.children.nodes.length);
    return res;
  });

  const simplify = (pts) => {
    const outPts = [];
    pts.forEach((p) => {
      const q = { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
      const last = outPts[outPts.length - 1];
      if (last && Math.abs(last.x - q.x) < 0.5 && Math.abs(last.y - q.y) < 0.5) return;
      if (outPts.length >= 2) {
        const a = outPts[outPts.length - 2];
        if ((Math.abs(a.x - last.x) < 0.5 && Math.abs(last.x - q.x) < 0.5) || (Math.abs(a.y - last.y) < 0.5 && Math.abs(last.y - q.y) < 0.5)) {
          outPts[outPts.length - 1] = q;
          return;
        }
      }
      outPts.push(q);
    });
    return outPts;
  };

  const labelAt = (e, rk, cr, mode) => {
    // mode 'after-run': label sits beside an along-rank run that starts at rk.
    const t = e.labelText;
    if (TD) return { x: cr + 6, y: mode === 'mid' ? rk - t.height / 2 : rk + 4, w: t.width, h: t.height, lines: t.lines };
    return { x: mode === 'mid' ? rk - t.width / 2 : rk + 6, y: cr + 4, w: t.width, h: t.height, lines: t.lines };
  };

  // BPMN: a note is joined by a dotted association; data by a dotted data association.
  const edgeKind = (e) => {
    const types = [byId.get(e.from).type, byId.get(e.to).type];
    if (types.includes('annotation')) return 'association';
    if (types.includes('data')) return 'data';
    return 'flow';
  };
  const outEdges = edges.map((e) => {
    const res = { id: e.id, from: e.from, to: e.to, label: e.label, line: e.line, back: !!e.back, kind: edgeKind(e) };
    if (e.label && !e.labelText) e.labelText = textBlock(e.label, 120, FONTS.edge, opts.measure);
    const pts = [];
    if (e.self) {
      const n = byId.get(e.from);
      const rc = center(rank.get(e.from));
      const half = (TD ? n.w : n.h) / 2;
      const halfR = n.shapeRank / 2;
      const q = Math.min(halfR / 2, 12);
      // where the shape's edge is, q away from the centre along the rank axis
      let inset = half;
      if (n.type === 'gateway') inset = half - (q * half) / halfR;
      else if (['start', 'end', 'event'].includes(n.type)) inset = Math.sqrt(Math.max(0, half * half - q * q));
      const c = cross.get(e.from);
      const sideAt = c - inset;
      const outer = c - half - SELF_OUT;
      pts.push([rc - q, sideAt], [rc - q, outer], [rc + q, outer], [rc + q, sideAt]);
      if (e.labelText) {
        const t = e.labelText;
        const p = toXY(rc, outer - 6 - (TD ? t.width : t.height) / 2);
        res.labelBox = { x: p.x - t.width / 2, y: p.y - t.height / 2, w: t.width, h: t.height, lines: t.lines };
      }
    } else if (!e.back) {
      pts.push([outlineAt(e.from, e.offFrom, 1), crossAt(e, e.from)]);
      let labelPlaced = false;
      e.hops.forEach((h) => {
        const a = e.chain[h.i];
        const b = e.chain[h.i + 1];
        const tr = trackPos(h.gap, h.key);
        pts.push([tr, crossAt(e, a)], [tr, crossAt(e, b)]);
        if (e.label && !labelPlaced) {
          res.labelBox = labelAt(e, tr, crossAt(e, b), 'after-run');
          labelPlaced = true;
        }
      });
      const end = outlineAt(e.to, e.offTo, -1);
      pts.push([end, crossAt(e, e.to)]);
      if (e.label && !labelPlaced) {
        const g = rank.get(e.from);
        const t = gapTracks.get(g) || 0;
        if (t) {
          // other arrows cross this gap: keep the label below their channel
          const zoneEnd = layerStart[g] + layerSize[g] + 26 + (t - 1) * TRACK;
          res.labelBox = labelAt(e, zoneEnd, cross.get(e.from), 'after-run');
        } else {
          const start = shapeAfter(e.from);
          const stop = e.chain.length > 2 ? layerStart[g + 1] : end;
          res.labelBox = labelAt(e, (start + stop) / 2, cross.get(e.from), 'mid');
        }
      }
    } else {
      const side = (id) => cross.get(id) + byId.get(id).crossBefore;
      const outTrack = e.sideOut ? center(rank.get(e.from)) : trackPos(rank.get(e.from), `back:${e.id}:out`);
      const inTrack = e.sideIn ? center(rank.get(e.to)) : trackPos(rank.get(e.to) - 1, `back:${e.id}:in`);
      if (e.sideOut) pts.push([outTrack, side(e.from)]);
      else pts.push([shapeAfter(e.from), cross.get(e.from)], [outTrack, cross.get(e.from)]);
      pts.push([outTrack, e.lane], [inTrack, e.lane]);
      if (e.sideIn) pts.push([inTrack, side(e.to)]);
      else pts.push([inTrack, cross.get(e.to)], [shapeBefore(e.to), cross.get(e.to)]);
      if (e.label) res.labelBox = labelAt(e, (outTrack + inTrack) / 2, e.lane, 'mid');
    }
    res.points = simplify(pts.map(([rk, cr]) => toXY(rk, cr)));
    return res;
  });

  // ---- 7b. arrow labels: keep the preferred spot unless it collides ----
  const boxOverlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const segHits = (p, q, b) => {
    if (Math.abs(p.x - q.x) < 0.01) {
      const y1 = Math.min(p.y, q.y);
      const y2 = Math.max(p.y, q.y);
      return p.x > b.x && p.x < b.x + b.w && y2 > b.y && y1 < b.y + b.h;
    }
    const x1 = Math.min(p.x, q.x);
    const x2 = Math.max(p.x, q.x);
    return p.y > b.y && p.y < b.y + b.h && x2 > b.x && x1 < b.x + b.w;
  };
  const solid = [];
  outNodes.forEach((n) => {
    solid.push({ x: n.x, y: n.y, w: n.w, h: n.h });
    if (n.labelBox) solid.push(n.labelBox);
  });
  const placed = [];
  const clear = (b) => {
    const pad = { x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 4 };
    if (solid.some((s) => boxOverlap(pad, s)) || placed.some((s) => boxOverlap(pad, s))) return false;
    // keep a little air between a label and any line it does not belong to
    const air = { x: b.x - 4, y: b.y - 4, w: b.w + 8, h: b.h + 8 };
    return !outEdges.some((o) => o.points.some((p, k) => k + 1 < o.points.length && segHits(p, o.points[k + 1], o.labelBox === b ? b : air)));
  };
  // Parts of an arrow that run on top of another arrow (a fork's trunk, a join's
  // tail). A label beside such a part could belong to either arrow, so it goes on
  // a part that is this arrow's alone.
  const segsOf = (res) => res.points.slice(0, -1).map((p, k) => [p, res.points[k + 1]]);
  const sharedParts = (res) => {
    const out = [];
    segsOf(res).forEach(([p, q], k) => {
      const vert = Math.abs(p.x - q.x) < 0.01;
      const along = vert ? 'y' : 'x';
      const fixed = vert ? 'x' : 'y';
      const lo = Math.min(p[along], q[along]);
      const hi = Math.max(p[along], q[along]);
      outEdges.forEach((o) => {
        if (o === res) return;
        segsOf(o).forEach(([a, b]) => {
          const oVert = Math.abs(a.x - b.x) < 0.01;
          if (oVert !== vert || Math.abs(a[fixed] - p[fixed]) > 0.5) return;
          const s1 = Math.max(lo, Math.min(a[along], b[along]));
          const s2 = Math.min(hi, Math.max(a[along], b[along]));
          if (s2 - s1 > 1) out.push({ k, lo: s1, hi: s2 });
        });
      });
    });
    return out;
  };
  const nearShared = (b, res, shared) =>
    shared.some(({ k, lo, hi }) => {
      const p = res.points[k];
      const vert = Math.abs(p.x - res.points[k + 1].x) < 0.01;
      // beside the shared stretch, not merely past its end
      const r = vert ? { x: p.x - 14, y: lo + 2, w: 28, h: hi - lo - 4 } : { x: lo + 2, y: p.y - 14, w: hi - lo - 4, h: 28 };
      return boxOverlap(b, r);
    });
  const candidates = (res, t, shared) => {
    const list = [];
    segsOf(res).forEach(([p, q], k) => {
      const vert = Math.abs(p.x - q.x) < 0.01;
      const along = vert ? 'y' : 'x';
      const dir = Math.sign(q[along] - p[along]);
      // free stretches of this segment, in travel order
      let runs = [[Math.min(p[along], q[along]), Math.max(p[along], q[along])]];
      if (shared) {
        shared.filter((sp) => sp.k === k).forEach(({ lo, hi }) => {
          runs = runs.flatMap(([a, b]) => [[a, Math.min(b, lo)], [Math.max(a, hi), b]].filter(([x, y]) => y - x > 0.5));
        });
      }
      if (dir < 0) runs.reverse();
      runs.forEach(([a, b]) => {
        const from = dir > 0 ? a : b;
        if (vert) {
          if (b - a < t.height + 10) return;
          const y = dir > 0 ? from + 6 : from - 6 - t.height;
          list.push({ x: p.x + 6, y }, { x: p.x - 6 - t.width, y });
        } else {
          if (b - a < t.width + 14) return;
          const x = dir > 0 ? from + 8 : from - 8 - t.width;
          list.push({ x, y: p.y + 4 }, { x, y: p.y - 4 - t.height });
        }
      });
    });
    return list.map((c) => ({ ...c, w: t.width, h: t.height, lines: t.lines }));
  };
  outEdges.forEach((res) => {
    const e = edges.find((x) => x.id === res.id);
    if (!res.labelBox || !e.labelText) return;
    const shared = sharedParts(res);
    const own = [res.labelBox, ...candidates(res, e.labelText, shared)].filter((b) => !nearShared(b, res, shared));
    const pick = own.find((b) => clear(b)) || [res.labelBox, ...candidates(res, e.labelText)].find((b) => clear(b));
    if (pick) res.labelBox = pick;
    placed.push(res.labelBox);
  });

  // ---- 8. normalise to 0,0 ----
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (x, y, w = 0, h = 0) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  };
  outNodes.forEach((n) => {
    grow(n.x, n.y, n.w, n.h);
    if (n.labelBox) grow(n.labelBox.x, n.labelBox.y, n.labelBox.w, n.labelBox.h);
  });
  outEdges.forEach((e) => {
    e.points.forEach((p) => grow(p.x, p.y));
    if (e.labelBox) grow(e.labelBox.x, e.labelBox.y, e.labelBox.w, e.labelBox.h);
  });
  const shift = (o) => {
    o.x -= minX;
    o.y -= minY;
  };
  outNodes.forEach((n) => {
    shift(n);
    if (n.labelBox) shift(n.labelBox);
  });
  outEdges.forEach((e) => {
    e.points.forEach(shift);
    if (e.labelBox) shift(e.labelBox);
  });

  return {
    direction: opts.direction,
    nodes: outNodes,
    edges: outEdges,
    width: Math.ceil(maxX - minX),
    height: Math.ceil(maxY - minY),
  };
}
