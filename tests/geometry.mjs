// Geometry checks shared by the tests and the render script.
const inset = (b, d) => ({ x: b.x + d, y: b.y + d, w: b.w - 2 * d, h: b.h - 2 * d });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function segHitsBox(p, q, b) {
  // axis-aligned segment against box interior
  if (Math.abs(p.x - q.x) < 0.01) {
    const y1 = Math.min(p.y, q.y), y2 = Math.max(p.y, q.y);
    return p.x > b.x && p.x < b.x + b.w && y2 > b.y && y1 < b.y + b.h;
  }
  const x1 = Math.min(p.x, q.x), x2 = Math.max(p.x, q.x);
  return p.y > b.y && p.y < b.y + b.h && x2 > b.x && x1 < b.x + b.w;
}

/** Returns a list of problems (empty = clean). */
export function checkLayout(L, where = 'top') {
  const problems = [];
  const P = (m) => problems.push(`${where}: ${m}`);
  const boxes = [];
  L.nodes.forEach((n) => {
    boxes.push({ id: n.id, kind: 'node', b: { x: n.x, y: n.y, w: n.w, h: n.h } });
    if (n.labelBox) boxes.push({ id: n.id, kind: 'node label', b: n.labelBox });
  });
  L.edges.forEach((e) => e.labelBox && boxes.push({ id: e.id, kind: 'arrow label', edge: e, b: e.labelBox }));
  boxes.forEach(({ id, kind, b }) => {
    if (![b.x, b.y, b.w, b.h].every(Number.isFinite)) P(`${kind} ${id} has a non-number position`);
    if (b.x < -0.5 || b.y < -0.5 || b.x + b.w > L.width + 0.5 || b.y + b.h > L.height + 0.5) P(`${kind} ${id} is outside the drawing`);
  });
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i], B = boxes[j];
      if (A.id === B.id) continue;
      if (overlap(inset(A.b, 0.5), inset(B.b, 0.5))) P(`${A.kind} ${A.id} overlaps ${B.kind} ${B.id}`);
    }
  L.edges.forEach((e) => {
    if (e.points.length < 2) P(`arrow ${e.id} has no path`);
    for (let k = 0; k + 1 < e.points.length; k++) {
      const p = e.points[k], q = e.points[k + 1];
      if (Math.abs(p.x - q.x) > 0.01 && Math.abs(p.y - q.y) > 0.01) P(`arrow ${e.id} has a slanted segment`);
      boxes.forEach(({ id, kind, b, edge }) => {
        if (edge === e) return;
        if (kind === 'node' && (id === e.from || id === e.to)) return;
        if (segHitsBox(p, q, inset(b, 1))) P(`arrow ${e.id} (${e.from}->${e.to}) runs through ${kind} ${id}`);
      });
    }
  });
  // A dotted line (note or data) must not run on top of a sequence flow arrow,
  // or it reads as part of the flow.
  const segs = (e) => e.points.slice(0, -1).map((p, k) => [p, e.points[k + 1]]);
  const collinear = ([p, q], [a, b]) => {
    const vert = Math.abs(p.x - q.x) < 0.01;
    if (vert !== Math.abs(a.x - b.x) < 0.01) return false;
    const [f, g] = vert ? ['x', 'y'] : ['y', 'x'];
    if (Math.abs(p[f] - a[f]) > 0.5) return false;
    return Math.min(Math.max(p[g], q[g]), Math.max(a[g], b[g])) - Math.max(Math.min(p[g], q[g]), Math.min(a[g], b[g])) > 1;
  };
  L.edges.forEach((e) => {
    if (e.kind === 'flow') return;
    L.edges.forEach((o) => {
      if (o.kind !== 'flow') return;
      if (segs(e).some((s) => segs(o).some((t) => collinear(s, t)))) P(`dotted line ${e.id} runs on top of arrow ${o.id}`);
    });
  });
  // An arrow label must sit beside a part of its arrow that no other arrow shares,
  // or it could belong to either.
  L.edges.forEach((e) => {
    if (!e.labelBox) return;
    const b = e.labelBox;
    const near = { x: b.x - 8, y: b.y - 8, w: b.w + 16, h: b.h + 16 };
    const ownNear = segs(e).filter(([p, q]) => segHitsBox(p, q, near) || overlap(near, { x: Math.min(p.x, q.x) - 1, y: Math.min(p.y, q.y) - 1, w: Math.abs(p.x - q.x) + 2, h: Math.abs(p.y - q.y) + 2 }));
    if (!ownNear.length) P(`label of arrow ${e.id} is not next to its arrow`);
    // parts of this arrow that another arrow also runs along
    segs(e).forEach(([p, q]) => {
      const vert = Math.abs(p.x - q.x) < 0.01;
      const [f, g] = vert ? ['x', 'y'] : ['y', 'x'];
      L.edges.forEach((o) => {
        if (o === e) return;
        segs(o).forEach(([a, c]) => {
          if ((Math.abs(a.x - c.x) < 0.01) !== vert || Math.abs(a[f] - p[f]) > 0.5) return;
          const lo = Math.max(Math.min(p[g], q[g]), Math.min(a[g], c[g]));
          const hi = Math.min(Math.max(p[g], q[g]), Math.max(a[g], c[g]));
          if (hi - lo <= 1) return;
          // beside it: alongside the shared stretch (not just past its end) and close to the line
          const r = vert ? { x: p.x - 12, y: lo + 2, w: 24, h: hi - lo - 4 } : { x: lo + 2, y: p.y - 12, w: hi - lo - 4, h: 24 };
          if (overlap(b, r)) P(`label of arrow ${e.id} sits on a line it shares with arrow ${o.id}`);
        });
      });
    });
  });
  L.nodes.forEach((n) => n.expanded && problems.push(...checkLayout(n.child, `${where}/${n.id}`)));
  return problems;
}
