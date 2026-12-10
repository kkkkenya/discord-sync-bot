// The lesson audit reads any recorded lesson (any unit, any year) and lists what a student would see broken,
// plus whether the lesson went step by step (owner, 2026-12-10: "a system that will work for all units").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditText, auditLesson } from '../server/lesson-audit.js';

const kinds = (fs) => fs.map((f) => f.kind).sort();

test('clean text with inline and display maths has no findings', () => {
  assert.deepEqual(auditText('Here $V = 20$ kN.\n\n$$\nM = 42.5\n$$\n\nDone.'), []);
});

test('display maths opened on its first row is flagged (Harness drops that row)', () => {
  const t = '$$\\begin{aligned}\na&=1\\\\\nb&=2\n\\end{aligned}$$';
  assert.deepEqual(kinds(auditText(t)), ['math-fence']);
});

test('maths KaTeX cannot parse is flagged', () => {
  assert.ok(kinds(auditText('$$\n\\frac{1}{\n$$')).includes('math-error'));
});

test('a beam drawn as text art is flagged; code is not', () => {
  const art = '```\n   20 kN\n     ↓\n A ▲─────┼──── B\n R_A = 20.8\n```';
  assert.deepEqual(kinds(auditText(art)), ['text-art']);
  assert.deepEqual(auditText('```python\nfor i in range(3):\n    print(i)\n```'), []);
});

test('fbd errors and solver disagreements are flagged', () => {
  assert.deepEqual(kinds(auditText('```fbd\n{"kind":"beam","length":-1}\n```')), ['figure-error']);
  const miss = '```fbd\n{"kind":"beam","length":6,"loads":[{"type":"point","x":2,"value":20}],"claimed":{"By":99}}\n```';
  assert.deepEqual(kinds(auditText(miss)), ['figure-mismatch']);
});

test('JSON left in a question and very long display lines are flagged', () => {
  assert.deepEqual(kinds(auditText('Name the unit."}]')), ['json-debris']);
  const long = `$$\n${'20.833(3.083) - 20(1.083) - '.repeat(4)}0\n$$`;
  assert.deepEqual(kinds(auditText(long)), ['long-math']);
});

test('a lesson: findings carry where they are, and the step-by-step shape is measured', () => {
  const messages = [
    { role: 'user', content: [{ type: 'text', text: 'Teach me beams' }] },
    { role: 'assistant', content: [{ type: 'toolCall', name: 'probe', arguments: { question: 'Reaction at A?', options: [{ label: '$20.8$ kN' }] } }] },
    { role: 'assistant', content: [{ type: 'text', text: '```mermaid\nflowchart TD\n a --> b\n```' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'Step 1. Cut at $x$.' }, { type: 'toolCall', name: 'quiz', arguments: { question: 'V at 4 m?"}]' } }] },
  ];
  const r = auditLesson(messages);
  assert.deepEqual(r.findings.map((f) => [f.kind, f.where]), [['json-debris', 'message 4, quiz']]);
  assert.equal(r.shape.questions, 2);
  assert.equal(r.shape.plan, true);
  assert.equal(r.shape.probedFirst, true);
});
