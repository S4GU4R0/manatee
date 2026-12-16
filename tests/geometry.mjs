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
  L.nodes.forEach((n) => n.expanded && problems.push(...checkLayout(n.child, `${where}/${n.id}`)));
  return problems;
}
