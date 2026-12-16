import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDSL, DEFAULT_DIAGRAM } from '../src/parser.js';
import { layoutFlow } from '../src/layout.js';
import { renderDiagram, PALETTES } from '../src/renderer.js';

// WCAG relative luminance and contrast
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

for (const [name, p] of Object.entries(PALETTES)) {
  test(`${name} theme meets WCAG contrast`, () => {
    assert.ok(contrast(p.text, p.bg) >= 7, 'outside labels');
    assert.ok(contrast(p.muted, p.labelBg) >= 4.5, 'arrow labels');
    assert.ok(contrast(p.edge, p.bg) >= 3, 'arrows');
    for (const [type, c] of Object.entries(p.nodes)) {
      assert.ok(contrast(c.stroke, p.bg) >= 3, `${type} outline vs page`);
      if (c.fill !== 'none') assert.ok(contrast(p.text, c.fill) >= 4.5, `${type} text on fill`);
    }
  });
}

test('output escapes labels and is well-formed', () => {
  const { flow } = parseDSL('task:a "Tom & Jerry <script>"\nend:b "Done"\na -> b [label: "x < y"]');
  const { svg } = renderDiagram(layoutFlow(flow));
  assert.ok(!svg.includes('<script>'));
  assert.ok(svg.includes('Tom &amp; Jerry &lt;script&gt;'));
  // every opened tag is closed
  const open = (svg.match(/<(?!\/)[a-z]+[^>]*[^/]>/g) || []).length;
  const close = (svg.match(/<\/[a-z]+>/g) || []).length;
  assert.equal(open, close);
});

test('every node is focusable and named for screen readers', () => {
  const { flow } = parseDSL(DEFAULT_DIAGRAM);
  const { svg } = renderDiagram(layoutFlow(flow));
  const nodes = svg.match(/<g class="node node-[^"]*"[^>]*>/g);
  assert.equal(nodes.length, flow.nodes.length);
  nodes.forEach((g) => {
    assert.match(g, /tabindex="0"/);
    assert.match(g, /aria-label="[^"]+"/);
  });
  assert.match(svg, /aria-label="Subprocess: Ship it, folded/);
});

test('associations to notes are dotted with no arrowhead', () => {
  const { flow } = parseDSL('annotation:n "Note"\ntask:t "T"\nn -> t');
  const { svg } = renderDiagram(layoutFlow(flow));
  const edge = svg.match(/<g class="edge edge-association".*?<\/g>/)[0];
  assert.match(edge, /stroke-dasharray/);
  assert.ok(!edge.includes('marker-end'));
});
