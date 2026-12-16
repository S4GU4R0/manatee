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
  const r = parseDSL('task:a "A"\na -> zz\nfoo bar\n}\ntask:a "again"\nwhat:x "y"\ntask:b "B" // trailing\nb -> a [label: "has // slash"]');
  assert.deepEqual(r.errors.map((e) => e.line), [2, 3, 4, 5, 6]);
  assert.match(r.errors[0].message, /no node named/i);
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
