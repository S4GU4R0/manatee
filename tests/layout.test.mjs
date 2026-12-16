import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseDSL, DEFAULT_DIAGRAM } from '../src/parser.js';
import { layoutFlow, wrapText, approxMeasure } from '../src/layout.js';
import { checkLayout } from './geometry.mjs';

const fixtures = [['example', DEFAULT_DIAGRAM]];
const dir = new URL('./fixtures/', import.meta.url);
readdirSync(dir).forEach((f) => fixtures.push([f, readFileSync(new URL(f, dir), 'utf8')]));

const allSubs = (flow, set = new Set()) => {
  flow.nodes.forEach((n) => n.type === 'subprocess' && (set.add(n.id), n.children && allSubs(n.children, set)));
  return set;
};

for (const [name, src] of fixtures) {
  for (const direction of ['TD', 'LR']) {
    for (const open of [false, true]) {
      test(`${name}, ${direction}, subprocesses ${open ? 'open' : 'folded'}: no overlaps, nothing off the page`, () => {
        const { flow } = parseDSL(src);
        const L = layoutFlow(flow, { direction, expanded: open ? allSubs(flow) : new Set() });
        assert.deepEqual(checkLayout(L), []);
        assert.equal(L.nodes.length, flow.nodes.length, 'every node is placed');
      });
    }
  }
}

test('a loop does not stack nodes on top of each other', () => {
  const { flow } = parseDSL('task:a "A"\ntask:b "B"\ntask:c "C"\na -> b -> c -> a');
  const L = layoutFlow(flow, { direction: 'TD' });
  const ys = new Set(L.nodes.map((n) => n.y));
  assert.equal(ys.size, 3);
  assert.ok(L.edges.some((e) => e.back));
  assert.deepEqual(checkLayout(L), []);
});

test('a diagram with no start node still lays out', () => {
  const { flow } = parseDSL('task:a "A"\ntask:b "B"\na -> b\nb -> a');
  const L = layoutFlow(flow);
  assert.deepEqual(checkLayout(L), []);
});

test('coordinates start at 0,0 (nothing is cut off on the left)', () => {
  const { flow } = parseDSL(readFileSync(new URL('wide.mdsl', dir), 'utf8'));
  const L = layoutFlow(flow, { direction: 'TD' });
  const minX = Math.min(...L.nodes.map((n) => n.x), ...L.edges.flatMap((e) => e.points.map((p) => p.x)));
  assert.ok(minX >= 0);
  assert.ok(L.nodes.some((n) => n.x === 0 || (n.labelBox && n.labelBox.x === 0)) || minX < 1);
});

test('long labels wrap and are never cut', () => {
  const text = 'Schedule payment in the next payroll run after finance signs off';
  const lines = wrapText(text, 160, 13, approxMeasure);
  assert.ok(lines.length > 1);
  assert.equal(lines.join(' '), text);
  const word = 'Supercalifragilisticexpialidocious-sized-identifier-label';
  assert.equal(wrapText(word, 120, 13, approxMeasure).join(''), word);
});

test('an empty diagram gives an empty layout', () => {
  const L = layoutFlow({ nodes: [], edges: [] });
  assert.equal(L.width, 0);
  assert.equal(L.nodes.length, 0);
});

test('a 60-step diagram lays out quickly', () => {
  let src = 'start:s0 "Start"\n';
  for (let i = 1; i < 60; i++) src += `task:s${i} "Step ${i}"\n`;
  for (let i = 1; i < 60; i++) src += `s${i - 1} -> s${i}\n`;
  for (let i = 5; i < 60; i += 7) src += `s${i} -> s${i - 4}\n`;
  const { flow } = parseDSL(src);
  const t = performance.now();
  const L = layoutFlow(flow, { direction: 'TD' });
  assert.ok(performance.now() - t < 500);
  assert.deepEqual(checkLayout(L), []);
});
