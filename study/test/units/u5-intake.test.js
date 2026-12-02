// fixplan-j U5 (§3.11): a fresh student answers 8 short questions and up to 3 follow-ups about their own material,
// then gets a week-by-week plan of sessions. Two structured() calls the owner pays for: not part of the daily AI
// allowance (not in USES_AI), limited to INTAKE.perDay plans a day. No scheduler: dates come from the answers.
//
// Contract (study/server/intake.js; the model is injected as `ai(schema, system, content)` like structured()):
//   QUESTIONS                       8 entries { id, ask }, ids in the order below
//   cleanAnswers(raw)               -> answers with bad values dropped (a question may be skipped)
//   followUps(answers, { ai })      -> at most INTAKE.maxFollowUps question strings
//   makePlan(answers, extra, { ai, today }) -> { weeks: [{ start, steps: [{ id, unit, topic, kind, minutes, why }] }] }
//   planAllowed(doc, today)         -> boolean;   notePlan(doc, today) records one plan made today
//   nextStep(plan, startedIds)      -> the first step not started, or null
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { INTAKE } from '../../server/defs.js';
import { cleanAnswers, followUps, makePlan, nextStep, notePlan, planAllowed, QUESTIONS } from '../../server/intake.js';

const today = '2026-12-02';
const answers = {
  units: ['EMM 302', 'ECE 301'],
  dates: { 'EMM 302': '2026-12-16', 'ECE 301': '2026-12-20' },
  hours: { perDay: 2, days: ['mon', 'tue', 'wed', 'thu', 'sat'] },
  confidence: { 'EMM 302': { 'Shear force': 'stuck', Torsion: 'shaky' } },
  goal: 'B',
  material: 'hub',
  style: 'example-first',
  data: 'low',
};
const fakeAi = (reply) => { const calls = []; const ai = async (schema, system, content) => { calls.push({ schema, system, content }); return reply; }; ai.calls = calls; return ai; };

test('eight questions, in order', () => {
  assert.deepEqual(QUESTIONS.map((q) => q.id), ['units', 'dates', 'hours', 'confidence', 'goal', 'material', 'style', 'data']);
  for (const q of QUESTIONS) assert.ok(q.ask && q.ask.length <= 90, q.id);
});

test('INTAKE limits live in defs.js', () => {
  assert.equal(INTAKE.perDay, 3);
  assert.equal(INTAKE.maxFollowUps, 3);
});

test('bad answers are dropped, skipped ones are fine', () => {
  const c = cleanAnswers({ ...answers, dates: { 'EMM 302': 'next week', 'ECE 301': '2026-12-20' }, hours: { perDay: 40, days: ['mon', 'funday'] }, goal: 'Z', style: undefined });
  assert.deepEqual(c.dates, { 'ECE 301': '2026-12-20' });
  assert.ok(c.hours.perDay <= 16);
  assert.deepEqual(c.hours.days, ['mon']);
  assert.equal(c.goal, undefined);
  assert.equal(c.style, undefined);
  assert.deepEqual(c.units, ['EMM 302', 'ECE 301']);
});

test('follow-ups: at most three, from the model, about their answers', async () => {
  const ai = fakeAi({ questions: ['a?', 'b?', 'c?', 'd?', 'e?'] });
  const qs = await followUps(answers, { ai });
  assert.deepEqual(qs, ['a?', 'b?', 'c?']);
  assert.equal(ai.calls.length, 1);
  assert.match(JSON.stringify(ai.calls[0].content), /EMM 302/);
});

test('the plan keeps only steps that fit the student', async () => {
  const ai = fakeAi({ weeks: [{ start: '2026-12-07', steps: [
    { id: 's1', unit: 'EMM 302', topic: 'Shear force', kind: 'teach', minutes: 30, why: 'You marked it stuck.' },
    { id: 's2', unit: 'XYZ 999', topic: 'Nope', kind: 'teach', minutes: 30, why: 'Not their unit.' },
    { id: 's3', unit: 'EMM 302', topic: 'Torsion', kind: 'practice', minutes: 500, why: 'Too long.' },
    { id: 's1', unit: 'ECE 301', topic: 'Dup id', kind: 'quiz', minutes: 30, why: 'Bad kind, duplicate id.' },
  ] }, { start: '2026-12-21', steps: [
    { id: 's4', unit: 'EMM 302', topic: 'Late', kind: 'teach', minutes: 30, why: 'This week starts after the EMM 302 CAT.' },
  ] }] });
  const plan = await makePlan(answers, ['I have the lecture notes'], { ai, today });
  const steps = plan.weeks.flatMap((w) => w.steps);
  assert.deepEqual(steps.map((s) => s.id).sort(), ['s1', 's3'].sort());
  assert.ok(steps.find((s) => s.id === 's3').minutes <= 120);
  for (const s of steps) assert.ok(['teach', 'practice'].includes(s.kind));
  assert.ok(plan.weeks.every((w) => w.steps.length > 0), 'an empty week was kept');
});

test('three plans a day, counted in Nairobi days', () => {
  const doc = {};
  for (let i = 0; i < 3; i++) { assert.equal(planAllowed(doc, today), true); notePlan(doc, today); }
  assert.equal(planAllowed(doc, today), false);
  assert.equal(planAllowed(doc, '2026-12-03'), true);
});

test('the next step is the first one not started', () => {
  const plan = { weeks: [{ start: '2026-12-07', steps: [{ id: 'a' }, { id: 'b' }] }, { start: '2026-12-14', steps: [{ id: 'c' }] }] };
  assert.equal(nextStep(plan, []).id, 'a');
  assert.equal(nextStep(plan, ['a']).id, 'b');
  assert.equal(nextStep(plan, ['a', 'b']).id, 'c');
  assert.equal(nextStep(plan, ['a', 'b', 'c']), null);
  assert.equal(nextStep(null, []), null);
});

test('the intake routes exist and are not part of the daily AI allowance', () => {
  const routes = readFileSync(new URL('../../server/routes.js', import.meta.url), 'utf8');
  assert.match(routes, /\/api\/intake\/questions/);
  assert.match(routes, /\/api\/intake\/plan/);
  const usesAi = new RegExp(routes.match(/const USES_AI = \/(.+)\/;/)[1]);
  assert.equal(usesAi.test('/api/intake/questions'), false);
  assert.equal(usesAi.test('/api/intake/plan'), false);
});
