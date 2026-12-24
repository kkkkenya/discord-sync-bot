// The document carries the student's word on each paper (server/after-exam.js); older documents load with an empty list.
import test from 'node:test';
import assert from 'node:assert/strict';
process.env.CRUX_STRICT = '1';
const { VERSION, normalize } = await import('../server/store.js');

test('exams: an empty list for older documents, kept for newer ones', () => {
  assert.equal(VERSION, 4);
  assert.deepEqual(normalize({ version: 3 }).exams, []);
  assert.deepEqual(normalize({ version: 3, exams: 'x' }).exams, []);
  assert.equal(normalize({ version: 4, exams: [{ unit: 'A 100' }] }).exams.length, 1);
});

test('bringing data back restores what you said about each paper, once, and drops rows that are not answers', async () => {
  const { emptyDoc, withDoc } = await import('../server/store.js');
  const { dispatch } = await import('../server/routes.js');
  const mine = { ...emptyDoc(), units: [{ code: 'EMM 302', title: '', catDate: null }], exams: [{ unit: 'EMM 302', date: '2026-12-01', how: 'good', at: 'x' }] };
  const doc = { units: [], exams: [{ unit: 'EMM 302', date: '2026-12-01', how: 'hard', at: 'y' }, { unit: 'EMM 302', date: '2026-08-01', how: 'okay', note: 'n'.repeat(900), at: 'z', extra: 1 }, { unit: 'EMM 302', date: 'soon', how: 'good' }, { unit: 'EMM 302', date: '2026-07-01', how: '<b>' }, null] };
  await withDoc(mine, () => dispatch('POST', '/api/import', new URLSearchParams(), { doc }));
  assert.deepEqual(mine.exams.map((e) => [e.date, e.how]), [['2026-12-01', 'good'], ['2026-08-01', 'okay']]);
  assert.equal(mine.exams[1].note.length, 500);
  assert.equal(mine.exams[1].extra, undefined);
});
