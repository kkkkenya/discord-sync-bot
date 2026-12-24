// "Try this question": one real past-paper question for the home page, and the same one for a whole study room.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.CRUX_STRICT = '1';
const { paperName, pickRoomQuestion, pickTry, roomBlock, usable } = await import('../server/try-question.js');

const text = (n) => `A solid steel shaft number ${n} transmits 40 kW at 200 rev/min. Find the maximum shear stress in it.`;
const q = (id, o = {}) => ({ id, unit: 'EMM 302', fileId: '10', source: 'EMM 302 Exam 2023', year: 2023, type: 'Exam', number: 1, marks: 10, text: text(id), topicId: 't1', ...o });
const units = [{ code: 'EMM 302', days: 9 }, { code: 'EMM 305', days: 30 }];

test('only whole questions from real papers', () => {
  assert.equal(usable(q('a')), true);
  assert.equal(usable(q('a', { type: 'Book' })), false);
  assert.equal(usable(q('a', { fileId: 'paste-1' })), false); // typed in by the student: not a paper we can show the source of
  assert.equal(usable(q('a', { text: 'Define stress.' })), false);
  assert.equal(usable(q('a', { text: `${text('a')} …` })), false); // cut short
  assert.equal(usable(q('a', { text: 'x'.repeat(1300) })), false);
  assert.equal(usable(q('a', { text: 'Fig ure 3 sho ws a b e a m w i t h t w o l o a d s o n i t f i n d t h e r e a c t i o n s' })), false); // a bad scan
});

test('the unit sitting soonest first, then the weakest topic; never one already answered', () => {
  const questions = [q('strong'), q('weak', { topicId: 't2' }), q('later', { unit: 'EMM 305', topicId: 't3' })];
  const pick = (attempts = [], turn = 0) => pickTry({ questions, units, attempts, weakness: { t1: 0.2, t2: 0.9, t3: 1 }, day: '2026-12-24', turn })?.id;
  assert.equal(pick(), 'weak');
  assert.equal(pick([{ questionId: 'weak' }]), 'strong');
  assert.equal(pick([{ questionId: 'weak' }, { questionId: 'strong' }]), 'later');
  assert.equal(pick([{ questionId: 'weak' }, { questionId: 'strong' }, { questionId: 'later' }]), undefined);
});

test('the same question all day; "Another" walks through different ones and comes round again', () => {
  const questions = Array.from({ length: 12 }, (_, i) => q(`q${i}`));
  const at = (day, turn) => pickTry({ questions, units, attempts: [], weakness: {}, day, turn }).id;
  assert.equal(at('2026-12-24', 0), at('2026-12-24', 0));
  assert.equal(new Set(Array.from({ length: 12 }, (_, i) => at('2026-12-24', i))).size, 12);
  assert.equal(at('2026-12-24', 12), at('2026-12-24', 0));
  assert.ok(new Set(['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'].map((d) => at(d, 0))).size > 1);
});

test('one unit only when asked', () => {
  const questions = [q('a'), q('b', { unit: 'EMM 305' })];
  assert.equal(pickTry({ questions, units, attempts: [], weakness: {}, day: '2026-12-24', unit: 'EMM 305' }).id, 'b');
});

test('a unit whose paper has passed is not pushed', () => {
  const questions = [q('done'), q('next', { unit: 'EMM 305' })];
  assert.equal(pickTry({ questions, units: [{ code: 'EMM 302', days: -2 }, { code: 'EMM 305', days: null }], attempts: [], weakness: {}, day: '2026-12-24' }).id, 'next');
});

test('a room shows everyone in the unit one question per block, whatever order their lists are in', () => {
  const questions = Array.from({ length: 9 }, (_, i) => q(`q${i}`));
  const t = Date.parse('2026-12-24T18:07:00Z');
  const block = roomBlock('hub', t);
  assert.equal(roomBlock('hub', t + 20 * 60e3), block); // 18:27, the break of the same block
  assert.equal(roomBlock('hub', t + 24 * 60e3), block + 1); // 18:31
  assert.equal(roomBlock('long', t), roomBlock('long', t + 50 * 60e3));
  const a = pickRoomQuestion(questions, { room: 'hub', unit: 'EMM 302', now: t }).id;
  assert.equal(pickRoomQuestion([...questions].reverse(), { room: 'hub', unit: 'EMM 302', now: t }).id, a);
  const night = Array.from({ length: 9 }, (_, i) => pickRoomQuestion(questions, { room: 'hub', unit: 'EMM 302', now: t + i * 30 * 60e3 }).id);
  assert.equal(new Set(night).size, 9); // no repeats until all have been shown
  assert.equal(pickRoomQuestion([], { room: 'hub', unit: 'EMM 302', now: t }), null);
});

test('the paper is named as a student would say it', () => {
  assert.equal(paperName('EMM 302 Exam 2024.pdf', 'EMM 302'), 'Exam 2024');
  assert.equal(paperName('EMM302_CAT_1.docx', 'EMM 302'), 'CAT 1');
  assert.equal(paperName('EMM 302.pdf', 'EMM 302'), 'EMM 302');
  assert.equal(paperName('Mechanics past paper', 'EMM 302'), 'Mechanics past paper');
});
