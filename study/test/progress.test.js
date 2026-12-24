// Strengths and weaknesses over time (server/progress.js), against numbers worked out by hand.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.CRUX_STRICT = '1';
const { SKILLS, asOf, periodOf, skillsIn, progress } = await import('../server/progress.js');
const { ERROR_TYPES } = await import('../server/defs.js');

const cps = (...types) => types.map((errorType, i) => ({ n: i + 1, step: 's', errorType, subtopicId: null }));
const a = (o) => ({ unit: 'EMM 302', topicId: 't1', questionId: 'q', at: '2026-12-20T09:00:00.000Z', ...o });

test('one skill for each kind of mistake Crux records', () => {
  assert.deepEqual(SKILLS.map((x) => x.id).sort(), ERROR_TYPES.map((x) => x.id).sort());
});

test('a right answer needed the idea, the method, the reading, the maths and the units; signs and boundaries only when a step tests them', () => {
  const s = skillsIn([
    a({ verdict: 'right', checkpoints: [] }),
    a({ verdict: 'right', checkpoints: cps('sign-convention', 'sign-convention') }),
    a({ verdict: 'wrong', brokeAt: 3, errorType: 'units', checkpoints: cps('concept-gap', 'boundary-condition', 'algebra-calculus', 'units') }),
  ]);
  assert.deepEqual(s['concept-gap'], { held: 3, broke: 0 });
  assert.deepEqual(s['sign-convention'], { held: 1, broke: 0 }); // once an answer, however many steps
  assert.deepEqual(s['boundary-condition'], { held: 1, broke: 0 });
  assert.deepEqual(s.units, { held: 2, broke: 1 });
  assert.deepEqual(s['algebra-calculus'], { held: 2, broke: 0 }); // the step that broke says units, not algebra
});

test('a lesson records which layer broke, not which mistake: it is left out here', () => {
  const s = skillsIn([a({ fromTutor: true, verdict: 'wrong', brokeAt: 1, errorType: 'sign-convention', checkpoints: [] }), a({ fromTutor: true, verdict: 'right', checkpoints: [] })]);
  assert.deepEqual(s['sign-convention'], { held: 0, broke: 0 });
  assert.deepEqual(s.units, { held: 0, broke: 0 });
});

test('a wrong answer with no step marked, an open one and a disputed one say nothing', () => {
  const s = skillsIn([a({ verdict: 'wrong', brokeAt: null, checkpoints: cps('units') }), a({ verdict: 'mismatch', checkpoints: cps('units') }), a({ verdict: 'disputed', brokeAt: 1, errorType: 'units', checkpoints: cps('units') })]);
  assert.deepEqual(s.units, { held: 0, broke: 0 });
});

test('half-years, by Nairobi month', () => {
  assert.equal(periodOf('2026-06-30T22:00:00Z').id, '2026-2'); // already July in Nairobi
  assert.equal(periodOf('2026-06-30T20:00:00Z').label, 'Jan to Jun 2026');
});

test('the past is read as it was then: later work is not in it', () => {
  const lists = { attempts: [a({}), a({ at: '2026-01-05T09:00:00Z' })], teach: [], mocks: [{ at: '2026-01-01T00:00:00Z', finishedAt: '2026-12-01T00:00:00Z' }], subtopics: [{ id: 's', audit: 'solid', auditAt: '2026-12-01T00:00:00Z' }], paperq: [] };
  const then = asOf(lists, Date.parse('2026-02-01T00:00:00Z'));
  assert.equal(then.attempts.length, 1);
  assert.equal(then.mocks.length, 0);
  assert.equal(then.subtopics[0].auditAt, null); // the sub-topic stays, its later rating does not
});

test('now against before, strongest and weakest, and a line for every half-year', () => {
  const many = (n, o) => Array.from({ length: n }, (_, i) => a({ questionId: `q${i}`, ...o }));
  const old = { at: '2025-10-01T09:00:00Z' };
  const doc = {
    units: [{ code: 'EMM 302', title: 'Strength' }], topics: [{ id: 't1', unit: 'EMM 302', name: 'Torsion' }], subtopics: [], teach: [], mocks: [], paperq: [],
    attempts: [
      ...many(2, { ...old, verdict: 'right', checkpoints: cps('units') }), ...many(6, { ...old, verdict: 'wrong', brokeAt: 1, errorType: 'units', checkpoints: cps('units') }),
      ...many(9, { verdict: 'right', checkpoints: cps('units', 'concept-gap') }), ...many(1, { verdict: 'wrong', brokeAt: 2, errorType: 'units', checkpoints: cps('concept-gap', 'units') }),
      ...many(4, { verdict: 'wrong', brokeAt: 1, errorType: 'sign-convention', checkpoints: cps('sign-convention') }), ...many(2, { verdict: 'right', checkpoints: cps('sign-convention') }),
    ],
  };
  const p = progress(doc, Date.parse('2026-12-24T09:00:00Z'));
  const units = p.skills.find((x) => x.id === 'units');
  assert.equal(units.now, 92); // 11 of 12
  assert.equal(units.before, 25); // 2 of 8
  assert.equal(units.change, 67);
  assert.equal(units.answers, 12);
  assert.equal(p.strongest.id, 'concept-gap');
  assert.equal(p.weakest.id, 'sign-convention'); // 2 of 6
  assert.deepEqual(units.history.map((h) => [h.id, h.score]), [['2025-2', 25], ['2026-1', null], ['2026-2', 92]]);
  assert.equal(p.skills.find((x) => x.id === 'boundary-condition').now, null); // not tested: no score, not zero
  assert.equal(p.units[0].code, 'EMM 302');
  assert.ok(p.units[0].now > 0 && p.units[0].now <= 100);
});

test('fewer than five answers is not a score', () => {
  const doc = { units: [], topics: [], subtopics: [], teach: [], mocks: [], paperq: [], attempts: Array.from({ length: 4 }, () => a({ verdict: 'right', checkpoints: cps('units') })) };
  const p = progress(doc, Date.parse('2026-12-24T09:00:00Z'));
  assert.equal(p.skills.find((x) => x.id === 'units').now, null);
  assert.equal(p.strongest, null);
  assert.deepEqual(p.units, []);
});
