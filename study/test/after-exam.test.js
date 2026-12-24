// "How was the paper?" (server/after-exam.js): asked once, the first time a student opens Crux after a paper's day.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';
import { examsToAsk } from '../server/after-exam.js';

const unit = (code, catDate) => ({ code, title: `${code} title`, catDate });

test('asked from the day after, for two weeks, latest first, and never twice', () => {
  const doc = { units: [unit('A 100', '2026-12-23'), unit('B 100', '2026-12-24'), unit('C 100', '2026-12-10'), unit('D 100', '2026-12-09'), unit('E 100', 'TBA'), unit('F 100', null), unit('G 100', '2026-12-20')] };
  assert.deepEqual(examsToAsk(doc, '2026-12-24').map((x) => x.unit), ['A 100', 'G 100', 'C 100']);
  doc.exams = [{ unit: 'A 100', date: '2026-12-23', how: 'good' }];
  assert.deepEqual(examsToAsk(doc, '2026-12-24').map((x) => x.unit), ['G 100', 'C 100']);
  doc.units[0].catDate = '2026-12-22'; // the next paper of the same unit is a new question
  assert.equal(examsToAsk(doc, '2026-12-24')[0].unit, 'A 100');
});

let srv;
before(async () => { srv = await startServer('legacy-study.json'); });
after(() => srv.stop());

test('the answer is saved, checked, and stops the question', async () => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
  const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);
  await srv.call('PATCH', 'units?code=ECU%20300', { catDate: yesterday });
  const state = (await srv.call('GET', 'state')).body;
  assert.deepEqual(state.examsToAsk.map((x) => [x.unit, x.date]), [['ECU 300', yesterday]]);
  assert.equal((await srv.call('POST', 'exams', { unit: 'ECU 300', date: yesterday, how: 'brilliant' })).status, 400);
  assert.equal((await srv.call('POST', 'exams', { unit: 'NOPE 1', date: yesterday, how: 'good' })).status, 400);
  assert.equal((await srv.call('POST', 'exams', { unit: 'ECU 300', date: '2020-01-01', how: 'good' })).status, 400);
  const done = await srv.call('POST', 'exams', { unit: 'ECU 300', date: yesterday, how: 'hard', note: 'x'.repeat(900) });
  assert.equal(done.status, 200);
  assert.deepEqual(done.body.examsToAsk, []);
  const again = (await srv.call('GET', 'state')).body;
  assert.deepEqual(again.examsToAsk, []);
  assert.equal(again.data.exams.length, 1);
  assert.equal(again.data.exams[0].note.length, 500);
  await srv.call('POST', 'exams', { unit: 'ECU 300', date: yesterday, how: 'good' }); // sent twice: one record
  assert.equal((await srv.call('GET', 'state')).body.data.exams.length, 1);
});
