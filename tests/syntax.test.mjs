import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDSL, DEFAULT_DIAGRAM } from '../src/parser.js';

const edges = (r) => r.flow.edges.map((e) => [e.from, e.to, e.label ?? '']);
const byId = (nodes) => Object.fromEntries(nodes.map((n) => [n.id, n]));

test('R1/R4/R5/R6 Ira example: A -> B -> C, then B -> F attaches to existing B', () => {
  const r = parseDSL('A -> B -> C\nB -> F');
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.flow.nodes.map((n) => [n.id, n.type, n.label, n.line]), [
    ['A', 'start', 'A', 1],
    ['B', 'task', 'B', 1],
    ['C', 'end', 'C', 1],
    ['F', 'end', 'F', 2],
  ]);
  assert.deepEqual(edges(r), [['A', 'B', ''], ['B', 'C', ''], ['B', 'F', '']]);
  assert.deepEqual(r.flow.edges.map((e) => e.id), ['e1', 'e2', 'e3']);
});

test('R2/R3 quoted and bracketed labels, parts in either order', () => {
  const r = parseDSL('pay "Pay now" task\ninvoice task "Invoice"\ncheck["Check stock"]\naudit ["Audit"] event\nmy-task "Mine"');
  assert.deepEqual(r.errors, []);
  const n = byId(r.flow.nodes);
  assert.deepEqual([n.pay.type, n.pay.label], ['task', 'Pay now']);
  assert.deepEqual([n.invoice.type, n.invoice.label], ['task', 'Invoice']);
  assert.deepEqual([n.check.type, n.check.label], ['task', 'Check stock']);
  assert.deepEqual([n.audit.type, n.audit.label], ['event', 'Audit']);
  assert.deepEqual([n['my-task'].type, n['my-task'].label], ['task', 'Mine']);
});

test('R3 the first bare token is always the name, even start/end', () => {
  const r = parseDSL('start task "Not a start" -> end "Done"');
  assert.deepEqual(r.errors, []);
  const n = byId(r.flow.nodes);
  assert.deepEqual([n.start.type, n.start.label], ['task', 'Not a start']);
  assert.deepEqual([n.end.type, n.end.label], ['end', 'Done']);
  assert.deepEqual(edges(r), [['start', 'end', '']]);
});

test('R4 defined at first appearance; later mention fills missing parts, conflicts warn and keep first', () => {
  const r = parseDSL('a -> b -> c\nb "Bee" task\nb "Other" gateway\nc "Cee"');
  assert.deepEqual(r.errors.map((e) => [e.line, e.severity]), [[3, 'warning'], [3, 'warning']]);
  const n = byId(r.flow.nodes);
  assert.deepEqual([n.a.type, n.a.label, n.a.line], ['start', 'a', 1]);
  assert.deepEqual([n.b.type, n.b.label, n.b.line], ['task', 'Bee', 1]);
  assert.deepEqual([n.c.type, n.c.label, n.c.line], ['end', 'Cee', 1]);
  assert.deepEqual(edges(r), [['a', 'b', ''], ['b', 'c', '']]);
});

test('R4/R11 a later label fills in but node.line stays at first appearance', () => {
  const r = parseDSL('a -> b\nb "Bee"');
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.flow.nodes.map((n) => [n.id, n.type, n.label, n.line]), [
    ['a', 'start', 'a', 1],
    ['b', 'end', 'Bee', 1],
  ]);
});

test('R7 & branches apart and joins back together, members carry their own parts', () => {
  const r = parseDSL('g -> a "North" & b "South" & c -> j');
  assert.deepEqual(r.errors, []);
  const n = byId(r.flow.nodes);
  assert.deepEqual(r.flow.nodes.map((x) => x.id), ['g', 'a', 'b', 'c', 'j']);
  assert.deepEqual([n.g.type, n.a.type, n.b.type, n.c.type, n.j.type], ['start', 'task', 'task', 'task', 'end']);
  assert.deepEqual([n.a.label, n.b.label, n.c.label], ['North', 'South', 'c']);
  assert.deepEqual(edges(r), [['g', 'a', ''], ['g', 'b', ''], ['g', 'c', ''], ['a', 'j', ''], ['b', 'j', ''], ['c', 'j', '']]);
});

test('R8 arrow labels sit on the arrow in quotes, and apply to a whole & group', () => {
  const r = parseDSL('inStock "In stock?"\ninStock -"Yes"-> pack\ninStock -"No"-> reorder\npack -> done\nreorder -> done');
  assert.deepEqual(r.errors, []);
  const n = byId(r.flow.nodes);
  assert.deepEqual([n.inStock.type, n.pack.type, n.reorder.type, n.done.type], ['gateway', 'task', 'task', 'end']);
  assert.deepEqual(edges(r), [['inStock', 'pack', 'Yes'], ['inStock', 'reorder', 'No'], ['pack', 'done', ''], ['reorder', 'done', '']]);

  const g = parseDSL('g -"Yes"-> a & b\na -> j\nb -> j');
  assert.deepEqual(g.errors, []);
  assert.deepEqual(edges(g), [['g', 'a', 'Yes'], ['g', 'b', 'Yes'], ['a', 'j', ''], ['b', 'j', '']]);
});

test('R5 ? label is a gateway, isolated node is a task, self-loop is a task, explicit type wins', () => {
  const r = parseDSL('a -> g -> b\ng "In stock?"\nlonely\nloop -> loop\nx task -> y');
  assert.deepEqual(r.errors, []);
  const n = byId(r.flow.nodes);
  assert.deepEqual([n.a.type, n.g.type, n.g.label, n.b.type], ['start', 'gateway', 'In stock?', 'end']);
  assert.deepEqual([n.lonely.type, n.lonely.label], ['task', 'lonely']);
  assert.equal(n.loop.type, 'task');
  assert.deepEqual([n.x.type, n.y.type], ['task', 'end']);
});

test('R5 arrows to/from data and annotation do not count as sequence flow', () => {
  const r = parseDSL('s -> a -> e\na -> d\nd data "Data"\nnote annotation "Note"\nnote -> a');
  assert.deepEqual(r.errors, []);
  const n = byId(r.flow.nodes);
  assert.deepEqual([n.s.type, n.a.type, n.e.type, n.d.type, n.d.label, n.note.type, n.note.label],
    ['start', 'task', 'end', 'data', 'Data', 'annotation', 'Note']);
  assert.deepEqual(edges(r), [['s', 'a', ''], ['a', 'e', ''], ['a', 'd', ''], ['note', 'a', '']]);
});

test('R9 a chain line ending in { opens that last node; positional types inside the subprocess', () => {
  const r = parseDSL('a -> b -> sub {\n  x -> y -> z\n}\nsub -> c');
  assert.deepEqual(r.errors, []);
  const n = byId(r.flow.nodes);
  assert.deepEqual([n.a.type, n.b.type, n.sub.type, n.sub.label, n.c.type], ['start', 'task', 'subprocess', 'sub', 'end']);
  assert.deepEqual(edges(r), [['a', 'b', ''], ['b', 'sub', ''], ['sub', 'c', '']]);
  const kids = byId(n.sub.children.nodes);
  assert.deepEqual(n.sub.children.nodes.map((x) => [x.id, x.type]), [['x', 'start'], ['y', 'task'], ['z', 'end']]);
  assert.equal(kids.y.label, 'y');
  assert.deepEqual(n.sub.children.edges.map((e) => [e.from, e.to]), [['x', 'y'], ['y', 'z']]);
});

test('R9 { alone on the next line opens the previous node', () => {
  const r = parseDSL('ship "Ship it"\n{\n  s -> m -> e\n}\na -> ship -> z');
  assert.deepEqual(r.errors, []);
  const n = byId(r.flow.nodes);
  assert.deepEqual([n.ship.type, n.ship.label, n.a.type, n.z.type], ['subprocess', 'Ship it', 'start', 'end']);
  assert.deepEqual(edges(r), [['a', 'ship', ''], ['ship', 'z', '']]);
  assert.deepEqual(n.ship.children.nodes.map((x) => [x.id, x.type]), [['s', 'start'], ['m', 'task'], ['e', 'end']]);
});

test('R10 old syntax mixed with new syntax still parses exactly as before', () => {
  const r = parseDSL('task:a "A"\nb "B"\na -> b [label: "Yes"]\nb -"No"-> c\ngateway:g "G?"\na -> g\ng -> b');
  assert.deepEqual(r.errors, []);
  const n = byId(r.flow.nodes);
  assert.deepEqual([n.a.type, n.a.label], ['task', 'A']);
  assert.deepEqual([n.b.type, n.b.label], ['task', 'B']);
  assert.deepEqual([n.c.type, n.c.label], ['end', 'c']);
  assert.deepEqual([n.g.type, n.g.label], ['gateway', 'G?']);
  assert.deepEqual(edges(r), [['a', 'b', 'Yes'], ['b', 'c', 'No'], ['a', 'g', ''], ['g', 'b', '']]);
});

test('R3 unknown extra words, two labels, and two type words are errors on that line but keep the node', () => {
  const r = parseDSL('a bogus\nb "B" "again"\nc task gateway\nd task task');
  assert.deepEqual(r.errors.map((e) => [e.line, e.severity]), [[1, 'error'], [2, 'error'], [3, 'error'], [4, 'error']]);
  assert.deepEqual(r.flow.nodes.map((n) => [n.id, n.type, n.label]), [
    ['a', 'task', 'a'],
    ['b', 'task', 'B'],
    ['c', 'task', 'c'],
    ['d', 'task', 'd'],
  ]);
  assert.equal(r.flow.edges.length, 0);
});

test('R11 partial line: a task "T" task keeps node a (task, "T") with one error for the second type word', () => {
  const r = parseDSL('a task "T" task');
  assert.deepEqual(r.errors.map((e) => [e.line, e.severity]), [[1, 'error']]);
  assert.deepEqual(r.flow.nodes.map((n) => [n.id, n.type, n.label]), [['a', 'task', 'T']]);
  assert.deepEqual(edges(r), []);
});

test('R11 partial line: a "x" "y" keeps node a with label "x" and one error', () => {
  const r = parseDSL('a "x" "y"');
  assert.deepEqual(r.errors.map((e) => [e.line, e.severity]), [[1, 'error']]);
  assert.deepEqual(r.flow.nodes.map((n) => [n.id, n.type, n.label]), [['a', 'task', 'x']]);
  assert.deepEqual(edges(r), []);
});

test('R11 partial line: foo bar -> c keeps foo, the edge foo -> c, and one error for "bar"', () => {
  const r = parseDSL('foo bar -> c');
  assert.deepEqual(r.errors.map((e) => [e.line, e.severity]), [[1, 'error']]);
  assert.deepEqual(r.flow.nodes.map((n) => [n.id, n.type, n.label]), [['foo', 'start', 'foo'], ['c', 'end', 'c']]);
  assert.deepEqual(edges(r), [['foo', 'c', '']]);
});

test('R12 every non-comment line of DEFAULT_DIAGRAM that is not a lone } holds an arrow', () => {
  const lines = DEFAULT_DIAGRAM.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//') && l !== '}');
  assert.ok(lines.length > 0);
  for (const line of lines) assert.ok(line.includes('->'), `line has no arrow: ${line}`);
});

test('R12 DEFAULT_DIAGRAM is the same diagram in the new, shorter syntax', () => {
  const r = parseDSL(DEFAULT_DIAGRAM);
  assert.deepEqual(r.errors, []);
  assert.ok(DEFAULT_DIAGRAM.length < 420);
  assert.equal(DEFAULT_DIAGRAM.includes('task:'), false);
  const n = byId(r.flow.nodes);
  assert.deepEqual(r.flow.nodes.map((x) => [x.id, x.type, x.label]), [
    ['start', 'start', 'Order received'],
    ['check', 'task', 'Check stock'],
    ['inStock', 'gateway', 'In stock?'],
    ['pack', 'task', 'Pack the order'],
    ['ship', 'subprocess', 'Ship it'],
    ['done', 'end', 'Order complete'],
    ['reorder', 'task', 'Reorder from supplier'],
  ]);
  assert.deepEqual(edges(r), [
    ['start', 'check', ''],
    ['check', 'inStock', ''],
    ['inStock', 'pack', 'Yes'],
    ['pack', 'ship', ''],
    ['ship', 'done', ''],
    ['inStock', 'reorder', 'No'],
    ['reorder', 'check', ''],
  ]);
  assert.equal(r.flow.edges.length, 7);
  assert.deepEqual(n.ship.children.nodes.map((x) => [x.id, x.type, x.label]), [
    ['s', 'start', 'Packed'],
    ['label', 'task', 'Print label'],
    ['pickup', 'task', 'Hand to carrier'],
    ['e', 'end', 'Shipped'],
  ]);
  assert.deepEqual(n.ship.children.edges.map((e) => [e.from, e.to, e.label ?? '']), [
    ['s', 'label', ''],
    ['label', 'pickup', ''],
    ['pickup', 'e', ''],
  ]);
});
