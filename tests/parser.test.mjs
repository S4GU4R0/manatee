import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDSL, DEFAULT_DIAGRAM } from '../src/parser.js';

const edges = (r) => r.flow.edges.map((e) => [e.from, e.to, e.label ?? '']);

test('arrow labels go on the arrow they are written on (Help example)', () => {
  const r = parseDSL('gateway:check "?"\ntask:yesPath "y"\ntask:noPath "n"\ncheck -> yesPath [label: "Yes"]\ncheck -> noPath [label: "No"]');
  assert.deepEqual(edges(r), [['check', 'yesPath', 'Yes'], ['check', 'noPath', 'No']]);
  assert.equal(r.errors.length, 0);
});

test('a label in the middle of a chain stays on its own arrow', () => {
  const r = parseDSL('task:a "A"\ntask:b "B"\ntask:c "C"\na -> b [label: "x"] -> c');
  assert.deepEqual(edges(r), [['a', 'b', 'x'], ['b', 'c', '']]);
});

test('"} -> next" closes the subprocess and connects it', () => {
  const r = parseDSL('start:s "S"\nsub:p "P" {\n task:i "I"\n} -> e\nend:e "E"\ns -> p');
  assert.deepEqual(edges(r), [['p', 'e', ''], ['s', 'p', '']]);
  const p = r.flow.nodes.find((n) => n.id === 'p');
  assert.deepEqual(p.children.nodes.map((n) => n.id), ['i']);
  assert.deepEqual(r.flow.nodes.map((n) => n.id).sort(), ['e', 'p', 's']);
  assert.equal(r.errors.length, 0);
});

test('a brace on the next line opens the subprocess; ids may contain hyphens', () => {
  const r = parseDSL('sub:p "P"\n{\n task:i "I"\n}\ntask:my-task "A"\nmy-task->p');
  assert.deepEqual(edges(r), [['my-task', 'p', '']]);
  assert.equal(r.flow.nodes.find((n) => n.id === 'p').children.nodes.length, 1);
});

test('problems are reported with line numbers instead of failing silently', () => {
  const r = parseDSL('task:a "A"\na -> \nfoo bar\n}\ntask:a "again"\nwhat:x "y"\ntask:b "B" // trailing\nb -> a [label: "has // slash"]');
  assert.deepEqual(r.errors.map((e) => e.line), [2, 3, 4, 5, 6]);
  assert.match(r.errors[0].message, /needs a step after/i);
  assert.equal(r.errors.find((e) => e.line === 5).severity, 'warning');
  assert.deepEqual(edges(r), [['b', 'a', 'has // slash']]);
});

test('arrows across a subprocess boundary are refused with an error', () => {
  const r = parseDSL('sub:p "P" {\n task:i "I"\n}\ntask:o "O"\no -> i');
  assert.equal(r.flow.edges.length, 0);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].line, 5);
});

test('an unclosed subprocess is reported', () => {
  const r = parseDSL('sub:p "P" {\n task:i "I"');
  assert.ok(r.errors.some((e) => /not closed|unclosed|missing/i.test(e.message)));
});

test('edge ids are stable between parses', () => {
  assert.deepEqual(parseDSL(DEFAULT_DIAGRAM).flow.edges.map((e) => e.id), parseDSL(DEFAULT_DIAGRAM).flow.edges.map((e) => e.id));
});

test('the built-in example parses cleanly', () => {
  const r = parseDSL(DEFAULT_DIAGRAM);
  assert.equal(r.errors.length, 0);
  assert.equal(r.flow.edges.length, 7);
  assert.equal(r.flow.nodes.find((n) => n.id === 'ship').children.nodes.length, 4);
});

test('never throws on junk input', () => {
  for (const junk of ['', '}}}', '{', '->', 'a ->', '"', 'task:', 'task:x "unterminated', '\u0000\u0001', 'x'.repeat(5000)]) {
    assert.doesNotThrow(() => parseDSL(junk));
  }
});

// ---------- implicit syntax ----------
const types = (flow) => Object.fromEntries(flow.nodes.map((n) => [n.id, n.type]));

test('the first step is a start and the last an end, without saying so', () => {
  const r = parseDSL('a "A" -> b "B" -> c "C"');
  assert.deepEqual(types(r.flow), { a: 'start', b: 'task', c: 'end' });
  assert.equal(r.errors.length, 0);
});

test('steps can be named in arrows only, and keep the order they were written in', () => {
  const r = parseDSL('begin -> packOrder -> use_APIKey -> begin\npackOrder "Pack it"');
  assert.deepEqual(r.flow.nodes.map((n) => [n.id, n.label]), [['begin', 'Begin'], ['packOrder', 'Pack it'], ['use_APIKey', 'Use API key']]);
  assert.deepEqual(r.flow.nodes.map((n) => n.type), ['task', 'task', 'task'], 'a closed loop has no beginning or end');
  assert.equal(r.errors.length, 0);
});

test('a written type always wins', () => {
  const r = parseDSL('task:a "A" -> event:b "B" -> task:c "C"');
  assert.deepEqual(types(r.flow), { a: 'task', b: 'event', c: 'task' });
});

test('more than one way out is a decision', () => {
  assert.equal(types(parseDSL('a -> b -> c\nb -> d').flow).b, 'gateway');
  assert.equal(types(parseDSL('q "Raining?" -> b\nq -> c').flow).q, 'gateway', 'a question at the beginning');
  assert.equal(types(parseDSL('q -> b [Yes]\nq -> c [No]').flow).q, 'gateway', 'labeled ways out at the beginning');
  assert.equal(types(parseDSL('q -> b\nq -> c').flow).q, 'start');
});

test('notes, data and arrows to itself do not change where a flow begins or ends', () => {
  const r = parseDSL('data:d "D" -> a -> b -> b [again]\nannotation:n "N" -> b\nlone "Alone"');
  assert.deepEqual(types(r.flow), { d: 'data', a: 'start', b: 'end', n: 'annotation', lone: 'task' });
});

test('a step with { } is a subprocess with its own start and end', () => {
  for (const src of ['a -> p "P" {\n x -> y\n} -> z', 'a -> p "P"\n{\n x -> y\n} -> z', 'p "P"\na -> p {\n x -> y\n} -> z', 'a -> p\np -> z\np {\n x -> y\n}']) {
    const r = parseDSL(src);
    assert.deepEqual(r.errors, [], src);
    assert.deepEqual(types(r.flow), { a: 'start', p: 'subprocess', z: 'end' }, src);
    assert.deepEqual(types(r.flow.nodes.find((n) => n.id === 'p').children), { x: 'start', y: 'end' }, src);
  }
  const typed = parseDSL('sub:p "P" -> z {\n x -> y\n}');
  assert.equal(typed.flow.nodes.find((n) => n.id === 'p').children.nodes.length, 2, 'a typed sub at the head keeps its brace');
});

test('short and long arrow labels read the same', () => {
  for (const label of ['[Yes]', '["Yes"]', '[label: "Yes"]', '[label: Yes]']) {
    assert.deepEqual(edges(parseDSL(`a -> b ${label} -> c`)), [['a', 'b', 'Yes'], ['b', 'c', '']]);
  }
  assert.match(parseDSL('a [Yes] -> b').errors[0].message, /labels an arrow/);
});

test('a likely typo is drawn and pointed out', () => {
  const r = parseDSL('check "Check stock" -> pack\npack -> chekc\nstep1 "One" -> step2');
  assert.deepEqual(r.errors.map((e) => [e.line, e.severity]), [[2, 'warning']]);
  assert.match(r.errors[0].message, /Did you mean "check"/);
});

test('the built-in example needs no types', () => {
  assert.deepEqual(types(parseDSL(DEFAULT_DIAGRAM).flow), { order: 'start', check: 'task', inStock: 'gateway', pack: 'task', reorder: 'task', ship: 'subprocess', done: 'end' });
});
