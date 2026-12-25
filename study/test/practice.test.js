import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useStore } from './helpers.js';

useStore('legacy-study.json');
const { data } = await import('../server/store.js');
const { weakness } = await import('../server/analysis.js');
const { breakOf, checkAnswer, ensureCheckpoints, flagCheckpoint, markBroke, schemeFor, tidyExplain } = await import('../server/practice.js');

data.subtopics.push(
  { id: 's1', unit: 'EMM 302', topicId: 't1', name: 'Sign convention', audit: 'solid', at: 'x' },
  { id: 's2', unit: 'EMM 302', topicId: 't1', name: 'Principal stresses', audit: 'shaky', at: 'x' },
);
const row = () => ({ id: 'q1', unit: 'EMM 302', fileId: 'f1', source: 'EMM 302 CAT 1 2023.pdf', year: 2023, type: 'CAT1', number: 1, marks: 10, text: 'A plane stress element has sx = 80 MPa, sy = 20 MPa and txy = 40 MPa. Find the maximum principal stress.', topicId: 't1', subtopicIds: ['s2'], topicFrom: 'you' });
data.paperq.push(row());

const SOLVED = { answer: '90 MPa', checkpoints: [
  { step: 'State the sign convention', equation: 'tension positive', value: '-', subtopic: 'Sign convention', errorType: 'sign-convention' },
  { step: 'Mean stress', equation: '(80+20)/2', value: '50 MPa', subtopic: 'Principal stresses', errorType: 'algebra-calculus' },
  { step: 'Radius', equation: 'sqrt(30^2+40^2)', value: '50 MPa', subtopic: 'Principal stresses', errorType: 'wrong-equation' },
  { step: 'Maximum principal stress', equation: '50+50', value: '100 MPa', subtopic: 'Nonsense', errorType: 'bogus' },
] };
let calls = 0;
const ai = { ready: () => true, solve: async () => { calls++; return structuredClone(SOLVED); } };
const noAi = { ready: () => false, solve: async () => { throw new Error('should not be called'); } };
const ask = (body, o = ai) => checkAnswer({ unit: 'EMM 302', questionId: 'q1', ...body }, o);

test('with no key and no AI it asks for a key instead of guessing', async () => {
  const r = await ask({ answer: '90 MPa' }, noAi);
  assert.equal(r.needKey, true);
  assert.equal(data.attempts.length, 0);
});

test('a typed key accepts the right answer in other units, with no AI at all', async () => {
  const r = await ask({ answer: '0.09 GPa', key: '90 MPa' }, noAi);
  assert.deepEqual([r.verdict, r.key.source, r.key.label], ['right', 'you', 'your answer key']);
  assert.deepEqual(data.attempts.map((a) => [a.verdict, a.keySource, a.subtopicId]), [['right', 'you', 's2']]);
  assert.equal(data.paperq[0].key.answer, '90 MPa', 'the key is kept for next time');
});

test('an unreadable answer is not saved or marked', async () => {
  const before = data.attempts.length;
  const r = await ask({ answer: 'no idea' }, noAi);
  assert.equal(r.verdict, 'unreadable');
  assert.equal(data.attempts.length, before);
});

test('an AI-solved key is labelled "verify", and a wrong answer shows tidy checkpoints but blames nothing yet', async () => {
  delete data.paperq[0].key;
  data.attempts.length = 0;
  const r = await ask({ answer: '100 MPa' });
  assert.deepEqual([r.verdict, r.key.source, r.key.label], ['wrong', 'ai', 'AI-solved: verify']);
  assert.deepEqual(r.checkpoints.map((c) => [c.n, c.subtopicId, c.errorType]), [[1, 's1', 'sign-convention'], [2, 's2', 'algebra-calculus'], [3, 's2', 'wrong-equation'], [4, 's2', null]]);
  assert.equal(data.attempts[0].verdict, 'mismatch');
  const s2 = data.subtopics.find((s) => s.id === 's2');
  assert.equal(weakness(s2, data.attempts), 0.6, 'a mismatch does not move the weakspot');
  await ask({ answer: '90 MPa' });
  assert.equal(calls, 1, 'the saved key and checkpoints are reused');
});

test('Broke here counts as a failure on that sub-topic; marking again replaces the mark', () => {
  const s1 = data.subtopics.find((x) => x.id === 's1');
  const s2 = data.subtopics.find((x) => x.id === 's2');
  const id = data.attempts.find((a) => a.verdict === 'mismatch').id;
  data.attempts = data.attempts.filter((a) => a.verdict !== 'right'); // so only the failure moves the score
  const a = markBroke({ id, step: 2, subtopicId: 's2', errorType: 'algebra-calculus' });
  assert.deepEqual([a.verdict, a.brokeAt, a.errorType, a.subtopicId], ['wrong', 2, 'algebra-calculus', 's2']);
  assert.equal(s2.mistakeCount, 1);
  assert.equal(weakness(s2, data.attempts), 0.7, 'shaky 0.6 + 0.1 for one broken checkpoint');
  markBroke({ id, step: 1, subtopicId: 's1', errorType: 'sign-convention' });
  assert.deepEqual([s1.mistakeCount, s2.mistakeCount], [1, 0]);
  assert.equal(weakness(s2, data.attempts), 0.6);
  assert.equal(weakness(s1, data.attempts), 0.2, 'solid 0.1 + 0.1');
  // the context pack's "where my working broke" needs the question and the step, not just ids
  const f = breakOf(data.attempts.find((x) => x.id === id));
  assert.match(f.question, /^EMM 302 CAT 1 2023\.pdf Q1: A plane stress element/);
  assert.equal(f.checkpoint, 'State the sign convention');
});

test('Broke here refuses a step that is not a checkpoint, an unknown mistake type, and a right answer', async () => {
  const id = data.attempts.find((a) => a.verdict === 'wrong').id;
  assert.throws(() => markBroke({ id, step: 9, errorType: 'units' }), /numbered checkpoints/);
  assert.throws(() => markBroke({ id, step: 1, errorType: 'bad' }), /kind of mistake/);
  assert.throws(() => markBroke({ id, step: 1, subtopicId: 'nope', errorType: 'units' }), /sub-topic/);
  await ask({ answer: '90 MPa' });
  const right = data.attempts.at(-1);
  assert.equal(right.verdict, 'right');
  assert.throws(() => markBroke({ id: right.id, step: 1, errorType: 'units' }), /no broken step/);
  // a right answer can be disputed: a student can match a wrong key (trust.test.js)
});

test('"This checkpoint looks wrong" saves the flag, holds nothing against you, and forgets an AI key', async () => {
  const before = data.subtopics.map((x) => [x.id, x.mistakeCount || 0]);
  await ask({ answer: '95 MPa' });
  const id = data.attempts.at(-1).id;
  assert.equal(data.attempts.at(-1).verdict, 'mismatch');
  const a = flagCheckpoint({ id, step: 3, note: 'radius should be 50' });
  assert.deepEqual([a.verdict, a.flag.step, a.flag.note], ['disputed', 3, 'radius should be 50']);
  assert.deepEqual(data.subtopics.map((x) => [x.id, x.mistakeCount || 0]), before);
  assert.equal(data.attempts.filter((x) => x.verdict === 'wrong').length, 1, 'only the earlier Broke here counts');
  assert.equal(data.paperq[0].key, undefined, 'the AI key is dropped so it is solved again');
  assert.throws(() => flagCheckpoint({ id: data.attempts.find((x) => x.verdict === 'wrong').id }), /already marked/);
});

test('a key you typed survives a dispute, and replaces the AI key', async () => {
  await ask({ answer: '95 MPa', key: '100 MPa' });
  assert.equal(data.paperq[0].key.source, 'you');
  assert.equal(data.paperq[0].key.checkpoints.length, 4, 'checkpoints for the typed key were written');
  flagCheckpoint({ id: data.attempts.at(-1).id, step: 1 });
  assert.equal(data.paperq[0].key.answer, '100 MPa');
});

test('a pasted question works too, and an AI failure falls back to asking for a key', async () => {
  const r = await checkAnswer({ unit: 'EMM 302', question: 'Find the deflection of a cantilever of length 2 m under 5 kN at the tip.', answer: '3 mm', key: '3.0 mm' }, noAi);
  assert.equal(r.verdict, 'right');
  assert.equal(data.attempts.at(-1).questionId, null);
  const failing = { ready: () => true, solve: async () => { throw new Error('Gemini 503'); } };
  const f = await checkAnswer({ unit: 'EMM 302', question: 'Find the deflection of a cantilever of length 2 m under 5 kN at the tip.', answer: '3 mm' }, failing);
  assert.match(f.message, /Gemini 503/);
  await assert.rejects(checkAnswer({ unit: 'EMM 302', question: 'short', answer: '1' }, noAi), /Pick a past-paper question/);
  await assert.rejects(checkAnswer({ unit: 'XYZ 1', question: 'long enough question text here', answer: '1' }, noAi), /Pick one of your units/);
});

test('a marking scheme is found by the paper itself saying so, or by name, year and type', () => {
  const files = {
    f1: { unit: 'EMM 302', name: 'EMM 302 CAT 1 2023.pdf', text: 'CAT 1 questions' },
    f2: { unit: 'EMM 302', name: 'EMM 302 CAT 1 2023 marking scheme.pdf', text: 'Q1 answer 90 MPa' },
    f3: { unit: 'EMM 302', name: 'EMM 302 CAT 1 2019 marking scheme.pdf', text: 'old' },
    f4: { unit: 'EMM 308', name: 'EAR 302 CAT Solution.pdf', text: 'CAT Solution Answer all questions' },
  };
  assert.equal(schemeFor({ unit: 'EMM 302', fileId: 'f1', year: 2023, type: 'CAT1' }, files).name, 'EMM 302 CAT 1 2023 marking scheme.pdf');
  assert.equal(schemeFor({ unit: 'EMM 302', fileId: 'f1', year: 2021, type: 'CAT1' }, files), null);
  assert.equal(schemeFor({ unit: 'EMM 308', fileId: 'f4', type: 'CAT' }, files).name, 'EAR 302 CAT Solution.pdf');
  assert.equal(schemeFor({ unit: 'EMM 302' }, files), null);
});

test('"Show checkpoints" on a right answer writes them once, without a second attempt', async () => {
  data.paperq[0].key = { answer: '100 MPa', source: 'you', checkpoints: [] };
  await ask({ answer: '100 MPa' }, noAi);
  const a = data.attempts.at(-1);
  assert.deepEqual([a.verdict, a.checkpoints.length], ['right', 0]);
  const none = await ensureCheckpoints({ id: a.id }, noAi);
  assert.match(none.note, /need the built-in AI/);
  const n = data.attempts.length;
  const got = await ensureCheckpoints({ id: a.id }, ai);
  assert.equal(got.checkpoints.length, 4);
  assert.equal(data.attempts.length, n);
  assert.equal(data.attempts.at(-1).checkpoints.length, 4);
  assert.equal(data.paperq[0].key.checkpoints.length, 4);
  await assert.rejects(ensureCheckpoints({ id: 'nope' }, ai), /not found/);
});

// Phase 9: a photo of working is read into a final answer and steps, checked like a typed answer, and the first
// broken checkpoint is suggested (not marked: you confirm it)
const { checkPhoto } = await import('../server/practice.js');
const PHOTO = { mime: 'image/jpeg', data: Buffer.from('fake jpeg').toString('base64') };
const reads = (finalAnswer, steps, readable = true) => async () => ({ readable, finalAnswer, steps, note: readable ? '' : 'blurry' });
const photoDeps = (read, compare = async () => ({ brokeAt: 3, errorType: 'units', why: 'used mm as m' })) => ({ ...ai, canSee: () => true, read, compare });

test('a photo of wrong working: read, checked, and the broken checkpoint suggested but not marked', async () => {
  const row = data.paperq.find((q) => q.id === 'q1');
  row.key = { answer: '90 MPa', source: 'you', checkpoints: [{ n: 1, step: 'Mean', value: '50' }, { n: 2, step: 'Radius', value: '50' }, { n: 3, step: 'Max', value: '100' }] };
  const r = await checkPhoto({ unit: 'EMM 302', questionId: 'q1', image: PHOTO }, photoDeps(reads('120 MPa', ['sx = 80', 'R = 70', 's1 = 120 MPa'])));
  assert.equal(r.verdict, 'wrong');
  assert.equal(r.read.finalAnswer, '120 MPa');
  assert.deepEqual([r.suggest.brokeAt, r.suggest.errorType], [3, 'units']);
  assert.equal(r.attempt.verdict, 'mismatch', 'nothing held against you until you confirm');
  assert.match(r.attempt.photo, /^uploads\/photo-.+\.jpg$/);
  assert.deepEqual(r.attempt.steps, ['sx = 80', 'R = 70', 's1 = 120 MPa']);
});

test('a photo of right working needs no comparison', async () => {
  let compared = false;
  const r = await checkPhoto({ unit: 'EMM 302', questionId: 'q1', image: PHOTO }, photoDeps(reads('0.09 GPa', ['...']), async () => { compared = true; }));
  assert.equal(r.verdict, 'right');
  assert.equal(compared, false);
});

test('an unreadable photo, or an AI that cannot see, says what to do instead', async () => {
  const blurry = await checkPhoto({ unit: 'EMM 302', questionId: 'q1', image: PHOTO }, photoDeps(reads('', [], false)));
  assert.equal(blurry.unreadablePhoto, true);
  assert.match(blurry.note, /blurry/);
  const blind = await checkPhoto({ unit: 'EMM 302', questionId: 'q1', image: PHOTO }, { ...ai, canSee: () => false });
  assert.equal(blind.needVision, true);
  assert.match(blind.message, /type your final answer/i);
  await assert.rejects(checkPhoto({ unit: 'EMM 302', questionId: 'q1', image: { mime: 'application/pdf', data: 'x' } }, photoDeps(reads('1', []))), /JPEG/);
});

test('an answer given on a tutorial sheet is the key: any of its parts can be checked, with no AI', async () => {
  data.paperq.push({ id: 'tut3-2', unit: 'EMM 302', fileId: 'local-tut3', source: 'KU EMM 302 TUT 3.docx', number: 2, marks: null, text: 'The shearing stress in a hollow shaft is limited to 75 MPa. What is the maximum torque? What is the angle of twist?', topicId: 't1', subtopicIds: [], key: { answer: '175 kNm', parts: ['175 kNm', '4.3°'], source: 'sheet', checkpoints: [] } });
  const torque = await checkAnswer({ unit: 'EMM 302', questionId: 'tut3-2', answer: '175000 N m' }, noAi);
  assert.equal(torque.verdict, 'right');
  assert.equal(torque.key.label, 'given on the tutorial sheet');
  assert.equal((await checkAnswer({ unit: 'EMM 302', questionId: 'tut3-2', answer: '4.3°' }, noAi)).verdict, 'right', 'the second part counts too');
  const wrong = await checkAnswer({ unit: 'EMM 302', questionId: 'tut3-2', answer: '17.5 kNm' }, noAi);
  assert.equal(wrong.verdict, 'wrong');
  assert.match(wrong.key.answer, /175 kNm; 4\.3°/, 'all parts are shown');
});

// The full worked solution: made once with the AI and kept on the question; an empty diagram is dropped
const { explainQuestion } = await import('../server/practice.js');
test('the full worked solution is made once, kept, and remade only when asked', async () => {
  let made = 0;
  const explain = async () => { made += 1; return { breakdown: '## Given\n- sx = 80 MPa', fbd: '', diagram: { kind: 'none', length: 0, supports: [], loads: [], reactions: [] }, answer: '100 MPa' }; };
  const none = await explainQuestion({ unit: 'EMM 302', questionId: 'q1' }, { explain, ready: () => false });
  assert.equal(none.needAi, true);
  const a = await explainQuestion({ unit: 'EMM 302', questionId: 'q1' }, { explain, ready: () => true });
  assert.deepEqual([a.answer, a.diagram, made], ['100 MPa', null, 1]);
  await explainQuestion({ unit: 'EMM 302', questionId: 'q1' }, { explain, ready: () => true });
  assert.equal(made, 1);
  await explainQuestion({ unit: 'EMM 302', questionId: 'q1', fresh: true }, { explain, ready: () => true });
  assert.equal(made, 2);
  await assert.rejects(explainQuestion({ unit: 'EMM 302', questionId: 'nope' }, { explain }), /Pick a question/);
});

// Solve several: 2-4 a call by size, each kept on its question, and only the unsolved ones are sent
const { explainBatch, nextBatch } = await import('../server/practice.js');
test('several questions are solved 2-4 a call, sized by marks, and kept', async () => {
  assert.equal(nextBatch([{ marks: 5 }, { marks: 5 }, { marks: 5 }, { marks: 5 }, { marks: 5 }]).batch.length, 4);
  assert.equal(nextBatch([{ marks: 25 }, { marks: 25 }, { marks: 25 }]).batch.length, 2);
  assert.equal(nextBatch([{ marks: 25 }]).batch.length, 1);
  for (const n of [2, 3, 4]) data.paperq.push({ ...row(), id: `b${n}`, number: n, marks: 5, text: `Batch question ${n}: find the stress in a 20 mm bar under 10 kN.` });
  const sent = [];
  const explain = async ({ items }) => { sent.push(items.map((x) => x.id)); return { solutions: items.map((x) => ({ id: x.id, breakdown: `## Solution\n${x.id}`, fbd: '', diagram: { kind: 'none', length: 0, supports: [], loads: [], reactions: [] }, answer: '31.8 MPa' })) }; };
  const ids = ['q1', 'b2', 'b3', 'b4'];
  data.paperq.find((x) => x.id === 'q1').explain = { breakdown: 'kept', fbd: '', diagram: null, answer: '100 MPa' };
  const r = await explainBatch({ unit: 'EMM 302', questionIds: ids }, { explain, ready: () => true });
  assert.deepEqual([r.done, r.left, sent], [['b2', 'b3', 'b4'], [], [['b2', 'b3', 'b4']]]);
  assert.equal(data.paperq.find((x) => x.id === 'b3').explain.answer, '31.8 MPa');
  assert.deepEqual(await explainBatch({ unit: 'EMM 302', questionIds: ids }, { explain, ready: () => true }), { done: [], left: [] });
  assert.equal(sent.length, 1);
});

// A topic's study guide: made once, kept on the topic, shared; a classmate's is used for free
const { makeGuideFor } = await import('../server/guide.js');
test('a study guide is made once, kept on the topic and shared; a shared one costs nothing', async () => {
  const topic = data.topics.find((t) => t.unit === 'EMM 302') || (data.topics.push({ id: 't-guide', unit: 'EMM 302', name: 'Direct stress' }), data.topics.at(-1));
  const store = new Map();
  const shared = { get: async (k) => store.get(k) || null, put: async (k, u, g) => { store.set(k, g); } };
  let made = 0;
  const make = async (input) => { made += 1; assert.equal(input.topic, topic.name); return { overview: 'o', outline: [], exam: 'e', plan: [], checklist: [] }; };
  delete topic.guide;
  assert.equal((await makeGuideFor({ unit: 'EMM 302', topicId: topic.id }, { make, ready: () => false, shared })).needAi, true);
  const g = await makeGuideFor({ unit: 'EMM 302', topicId: topic.id }, { make, ready: () => true, shared });
  assert.deepEqual([g.overview, made, store.size], ['o', 1, 1]);
  delete topic.guide; // a classmate: no guide of their own, the shared one comes free
  assert.equal((await makeGuideFor({ unit: 'EMM 302', topicId: topic.id }, { make, ready: () => false, shared })).overview, 'o');
  assert.equal(made, 1);
  await makeGuideFor({ unit: 'EMM 302', topicId: topic.id, fresh: true }, { make, ready: () => true, shared });
  assert.equal(made, 2);
});

// Ask about this: the chat travels with the request, the AI sees the saved solution, and the private working is dropped
const { askAbout } = await import('../server/practice.js');
test('a follow-up question is answered from the question and its saved solution', async () => {
  let seen = null;
  const ask = async (x) => { seen = x; return { work: 'scratch', reply: 'Mohr\'s circle and the formula agree; the formula is quicker here.' }; };
  const notes = () => 'Notes on principal stresses';
  const messages = [{ role: 'student', text: 'Why not use Mohr\'s circle?' }];
  assert.equal((await askAbout({ unit: 'EMM 302', questionId: 'q1', messages }, { ask, ready: () => false, notes })).needAi, true);
  const r = await askAbout({ unit: 'EMM 302', questionId: 'q1', messages }, { ask, ready: () => true, notes });
  assert.deepEqual(Object.keys(r), ['reply']);
  assert.equal(seen.solution, data.paperq.find((x) => x.id === 'q1').explain.breakdown);
  assert.equal(seen.history.at(-1).text, 'Why not use Mohr\'s circle?');
  await assert.rejects(askAbout({ unit: 'EMM 302', questionId: 'q1', messages: [{ role: 'tutor', text: 'hi' }] }, { ask, ready: () => true, notes }), /Type your question/);
});

test('a solution with no forces on a body says nothing about a free body diagram', () => {
  const none = tidyExplain({
    fbd: 'Not applicable: no forces act on a body here.',
    breakdown: '## Given\n- d = 20 mm\n## Free body diagram\nA free body diagram is not needed for this question.\n## Method\nUse the formula.',
  });
  assert.equal(none.fbd, '');
  assert.equal(none.breakdown, '## Given\n- d = 20 mm\n## Method\nUse the formula.');
  const last = tidyExplain({ fbd: '', breakdown: '## Method\nArea ratio.\n## Free body diagram\nN/A' });
  assert.equal(last.breakdown, '## Method\nArea ratio.\n');
  const real = tidyExplain({
    fbd: 'The beam AB, 4 m, pinned at A and on a roller at B, with 20 kN down at 1.5 m.',
    breakdown: '## Free body diagram\nTake upward forces as positive.\n$$R_A + R_B = 20$$\n## Method\nMoments about A.',
  });
  assert.match(real.fbd, /20 kN/);
  assert.match(real.breakdown, /## Free body diagram/);
});

// Ask about a passage (fixplan-e E4): selected text, capped, with the text around it from the same Hub file
const { askPassage, aroundPassage, PASSAGE } = await import('../server/practice.js');
test('asking about a passage: capped, the last 6 turns, the text around it from the same file, needs the AI', async () => {
  let seen = null;
  const ask = async (x) => { seen = x; return { work: 'scratch', reply: 'It says the shear stress grows with the radius.' }; };
  const notes = () => 'Notes on torsion';
  const book = 'Chapter 3. Torsion of circular shafts. The shear stress varies linearly with the radius, from zero at the centre to a maximum at the surface. This is why hollow shafts save material.';
  const files = () => ({ 77: { unit: 'EMM 302', text: book }, 78: { unit: 'EMM 999', text: book } });
  const messages = [...Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'tutor' : 'student', text: `m${i}` })), { role: 'student', text: 'Why linear?' }];
  const passage = 'The shear stress varies linearly with the radius';
  assert.equal((await askPassage({ unit: 'EMM 302', passage, messages }, { ask, ready: () => false, notes, files })).needAi, true);
  const r = await askPassage({ unit: 'EMM 302', passage: passage + ' x'.repeat(3000), where: { fileId: '77', page: 4, label: 'Hibbeler' }, messages }, { ask, ready: () => true, notes, files });
  assert.deepEqual(Object.keys(r), ['reply']);
  assert.equal(seen.passage, true);
  assert.ok(seen.question.length < PASSAGE.chars + 120, 'the passage is capped');
  assert.match(seen.question, /from Hibbeler, page 4/);
  assert.equal(seen.history.length, PASSAGE.turns * 2);
  assert.equal(seen.history.at(-1).text, 'Why linear?');
  await askPassage({ unit: 'EMM 302', passage, where: { fileId: '77' }, messages }, { ask, ready: () => true, notes, files });
  assert.match(seen.solution, /hollow shafts save material/);
  await askPassage({ unit: 'EMM 302', passage, where: { fileId: '78' }, messages }, { ask, ready: () => true, notes, files });
  assert.equal(seen.solution, '', 'a file from another unit is not read');
  await assert.rejects(askPassage({ unit: 'EMM 302', passage: ' ', messages }, { ask, ready: () => true, notes, files }), /Select some text/);
  await assert.rejects(askPassage({ unit: 'XYZ 100', passage, messages }, { ask, ready: () => true, notes, files }), /Pick one of your units/);
  assert.equal(aroundPassage(book, 'not in the book at all, really'), '');
});

test('a thermal stress without its minus is right, with a note; a stress that can go either way is not', async () => {
  const heated = 'A steel bar is held between two rigid walls. The temperature rises by 40 degrees C. Calculate the thermal stress in the bar.';
  const r = await checkAnswer({ unit: 'EMM 302', question: heated, answer: '96 MPa', key: '-96 MPa' }, noAi);
  assert.equal(r.verdict, 'right');
  assert.equal(r.attempt.verdict, 'right');
  assert.match(r.note, /compressive/);
  const w = await checkAnswer({ unit: 'EMM 302', question: 'Find the bending moment at C of the overhanging beam shown.', answer: '12 kN m', key: '-12 kN m' }, noAi);
  assert.deepEqual([w.verdict, w.reason], ['wrong', 'sign']);
});
