// Nothing is called checked unless code or a printed source checked it (22 Dec 2026).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { useStore } from './helpers.js';

useStore('legacy-study.json');
const { data } = await import('../server/store.js');
const { checkAnswer, currentExplain, disputeSolution, explainQuestion, schemeFor, shapeSolution, tellOwner } = await import('../server/practice.js');
const { resetSharedForTests, shareSolution, sharedSolution, flagSolution } = await import('../server/shared.js');
const { schemeHas, trustOf } = await import('../server/trust.js');
const { library } = await import('../server/ingest.js');

const Q = 'A solid steel shaft of diameter 50 mm carries a torque of 2 kNm. Find the maximum shear stress.';
const row = () => data.paperq.find((q) => q.id === 'tr1');
const ask = (answer, deps = {}, body = {}) => checkAnswer({ unit: 'EMM 302', questionId: 'tr1', answer, ...body }, { ready: () => true, ...deps });
const one = (answer) => async () => ({ answer, checkpoints: [{ step: 'Shear stress', equation: '16T/πd³', value: answer, subtopic: '', errorType: 'units' }] });
const two = (a, b) => async () => ({ first: await one(a)(), second: b == null ? null : await one(b)() });

beforeEach(() => {
  resetSharedForTests();
  data.paperq = data.paperq.filter((q) => q.id !== 'tr1');
  data.paperq.push({ id: 'tr1', unit: 'EMM 302', fileId: 'tf1', source: 'EMM 302 CAT 1 2022.pdf', year: 2022, type: 'CAT1', number: 1, marks: 10, text: Q, topicId: 't1', subtopicIds: [], topicFrom: 'auto' });
  library.files.tf1 = { unit: 'EMM 302', name: 'EMM 302 CAT 1 2022.pdf', paper: true, text: `Answer ALL questions. ${Q}` };
  delete library.files.tf2;
});

test('a paper that says "Answer ALL questions" is not its own marking scheme', () => {
  assert.equal(schemeFor(row()), null);
  library.files.tf1.text = `EMM 302 CAT 1 MARKING SCHEME. ${Q} 81.5 MPa`;
  assert.equal(schemeFor(row()).name, 'EMM 302 CAT 1 2022.pdf');
});

test('"from the marking scheme" needs the number to be in the scheme', async () => {
  library.files.tf2 = { unit: 'EMM 302', name: 'EMM 302 CAT 1 2022 marking scheme.pdf', text: 'Question 1: τ = 16T/πd³ = 81.5 MPa (4 marks)' };
  const wrong = await ask('64 MPa', { solve: one('64 MPa') });
  assert.equal(wrong.key.source, 'ai');
  assert.equal(wrong.trust.state, 'unchecked');
  // and it is not solved again on every check because a scheme exists
  await ask('64 MPa', { solve: async () => { throw new Error('solved again'); } }).then((r) => assert.equal(r.verdict, 'right'));
  delete row().key;
  const right = await ask('81.5 MPa', { solve: one('81.5 MPa') });
  assert.deepEqual([right.key.source, right.trust.state], ['scheme', 'checked']);
});

test('an old saved "scheme" key whose number is not in the scheme loses the label', async () => {
  library.files.tf2 = { unit: 'EMM 302', name: 'EMM 302 CAT 1 2022 marking scheme.pdf', text: 'Question 1: 81.5 MPa' };
  row().key = { answer: '64 MPa', source: 'scheme', schemeFile: 'EMM 302 CAT 1 2022 marking scheme.pdf', checkpoints: [] };
  const r = await ask('64 MPa', { solve: async () => { throw new Error('no AI needed'); } });
  assert.equal(r.trust.state, 'unchecked');
});

test('schemeHas finds a number with its unit, not a chance digit', () => {
  assert.equal(schemeHas('d = 32.3 mm and τ = 81.5 MPa', '81.5 MPa'), true);
  assert.equal(schemeHas('d = 32.3 mm and τ = 81.5 MPa', '0.0323 m, 81.5 MPa'), true);
  assert.equal(schemeHas('d = 32.3 mm', '32.3 kN'), false);
  assert.equal(schemeHas('Question 5 (5 marks)', '5 kN'), false);
  assert.equal(schemeHas('', '5 kN'), false);
  assert.equal(schemeHas('shown', 'proved'), false);
});

test('two solvers that agree are said to agree, never to be checked', async () => {
  const r = await ask('81.5 MPa', { pair: two('81.5 MPa', '0.0815 GPa') });
  assert.deepEqual([r.verdict, r.key.source, r.trust.state], ['right', 'agreed', 'agreed']);
});

test('two solvers that disagree mark nobody right or wrong', async () => {
  const before = data.attempts.length;
  const r = await ask('81.5 MPa', { pair: two('81.5 MPa', '64 MPa') });
  assert.equal(r.verdict, 'unsure');
  assert.deepEqual(r.answers, ['81.5 MPa', '64 MPa']);
  assert.equal(r.trust.state, 'disagree');
  assert.equal(data.attempts.length, before);
  assert.equal(await sharedSolution('EMM 302', Q), null);
  const again = await ask('64 MPa', { pair: async () => { throw new Error('no second bill'); } });
  assert.equal(again.verdict, 'unsure');
  // the student's own key settles it
  assert.equal((await ask('81.5 MPa', { pair: two('1 Pa', '2 Pa') }, { key: '81.5 MPa' })).verdict, 'right');
});

test('one solver alone is unchecked, and says so', async () => {
  const r = await ask('81.5 MPa', { pair: two('81.5 MPa', null) });
  assert.deepEqual([r.key.source, r.trust.state], ['ai', 'unchecked']);
  assert.match(r.trust.line, /not checked/i);
});

test('one part of several is said to be one part', async () => {
  row().key = { answer: '4.5 kN; 9 kN', parts: ['4.5 kN', '9 kN'], source: 'sheet', checkpoints: [] };
  const r = await ask('4.5 kN');
  assert.equal(r.verdict, 'right');
  assert.deepEqual(r.matched, { of: 2, parts: ['4.5 kN'] });
  assert.equal((await ask('4.5 kN, 9 kN')).matched.parts.length, 2);
  assert.equal((await ask('4.5 kN, 7 kN')).verdict, 'wrong');
});

test('a missing unit is pointed out', async () => {
  row().key = { answer: '81.5 MPa', source: 'sheet', checkpoints: [] };
  assert.match((await ask('81.5')).note, /unit/i);
});

test('a withdrawn shared answer is not used as a key, a solution, or from a saved copy', async () => {
  const sol = { breakdown: 'x', answer: '64 MPa', steps: [] };
  await shareSolution('EMM 302', Q, [{ step: 'a' }], { level: 'agreed', model: 'opus', answer: '64 MPa', solution: sol });
  await ask('64 MPa', { solve: one('1 Pa') });
  assert.equal(row().key.fromClass, true);
  await explainQuestion({ unit: 'EMM 302', questionId: 'tr1' }, { ready: () => false });
  assert.equal((await currentExplain(row())).fromClass, true);
  await flagSolution('EMM 302', Q);
  assert.equal((await currentExplain(row())).reported, 1);
  await flagSolution('EMM 302', Q); await flagSolution('EMM 302', Q);
  const r = await ask('64 MPa', { solve: one('81.5 MPa') });
  assert.equal(r.verdict, 'wrong');
  assert.equal(r.key.answer, '81.5 MPa');
  assert.equal(await currentExplain(row()), null);
});

test('a solution that ends away from the key says so, and a model cannot call itself checked', () => {
  const out = { status: 'checked', trust: { state: 'checked' }, level: 'key', answer: '64 MPa', breakdown: 'x', steps: [] };
  const key = { answer: '81.5 MPa', source: 'sheet' };
  assert.equal(shapeSolution(out, null, key).trust.state, 'differs');
  assert.equal(shapeSolution({ ...out, answer: '81.5 MPa' }, null, key).trust.state, 'checked');
  assert.equal(shapeSolution({ ...out, answer: '81.5 MPa' }, null, { answer: '81.5 MPa', source: 'ai' }).trust.state, 'unchecked');
  assert.equal(shapeSolution(out).trust.state, 'unchecked');
  assert.equal(shapeSolution(out).level, undefined);
  assert.equal(shapeSolution({ ...out, answer: 'proved' }, null, key).trust.state, 'unchecked');
});

test('trust lines never promise more than was done', () => {
  assert.equal(trustOf('strong').state, 'unchecked');
  assert.equal(trustOf('nonsense').state, 'unchecked');
  assert.match(trustOf('agreed').line, /can still be wrong/i);
  assert.equal(trustOf('sheet', { reported: 1 }).state, 'reported');
});

test('a right answer can be reported too, once, and the owner hears once a question', async () => {
  await shareSolution('EMM 302', Q, [{ step: 'a' }], { level: 'agreed', model: 'opus', answer: '64 MPa' });
  const r = await ask('64 MPa', { solve: one('1 Pa') });
  const told = [];
  const tell = async (x) => { told.push(x); };
  await disputeSolution({ id: r.attempt.id, note: 'The scheme says 81.5 MPa' }, { tell });
  assert.equal(data.attempts.find((a) => a.id === r.attempt.id).verdict, 'disputed');
  assert.equal((await sharedSolution('EMM 302', Q)).flagged, 1);
  assert.equal(told.length, 1);
  // a solution with no attempt can be reported by its question
  await disputeSolution({ unit: 'EMM 302', questionId: 'tr1', note: 'again' }, { tell });
  assert.equal((await sharedSolution('EMM 302', Q)).flagged, 1, 'one report a student a question');
  assert.equal(typeof tellOwner, 'function');
});
