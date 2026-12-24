// The question routes on a real document and library (server/try-store.js).
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.CRUX_STRICT = '1';
const { emptyDoc, withDoc } = await import('../server/store.js');
const { library } = await import('../server/ingest.js');
const { roomQuestion, tryQuestion } = await import('../server/try-store.js');

const paper = 'KENYATTA UNIVERSITY UNIVERSITY EXAMINATIONS 2023 INSTRUCTIONS: Answer question ONE and any other TWO. QUESTION ONE (30 MARKS) A solid steel shaft transmits 40 kW at 200 rev/min. Determine the maximum shear stress in the shaft if its diameter is 50 mm. QUESTION TWO (20 MARKS) Derive the torsion equation for a circular shaft, stating each assumption that you make on the way.';
library.files = { 11: { unit: 'EMM 302', name: 'EMM 302 Exam 2023.pdf', paper: true, text: paper }, 12: { unit: 'EMM 302', name: 'EMM 302 Exam 2023 marking scheme.pdf', paper: true, text: paper }, 13: { unit: 'EMM 302', name: 'mine CAT.pdf', paper: true, local: true, text: paper } };
const doc = () => ({ ...emptyDoc(), units: [{ code: 'EMM 302', title: 'Strength of Materials', catDate: '2026-12-30' }, { code: 'EMM 305', title: 'Metrology', catDate: null }] });

test('a question comes with where it is from, papers split on the way; nothing to show is null, not an error', async () => {
  const d = doc();
  await withDoc(d, () => {
    const { question } = tryQuestion({ today: '2026-12-24' });
    assert.equal(question.unit, 'EMM 302');
    assert.equal(question.title, 'Strength of Materials');
    assert.equal(question.year, 2023);
    assert.match(question.source, /Exam 2023/);
    assert.ok(d.paperq.some((q) => q.id === question.id)); // Practise can open it
    assert.equal(tryQuestion({ unit: 'EMM 305', today: '2026-12-24' }).question, null);
    assert.throws(() => tryQuestion({ unit: 'ECE 100', today: '2026-12-24' }), /one of your units/);
  });
});

test('two students in a room get the same question, whatever is in their own lists', async () => {
  const now = Date.parse('2026-12-24T18:07:00Z');
  const ask = async (d) => (await withDoc(d, () => roomQuestion('hub', 'EMM 302', now))).result.question;
  const one = await ask(doc());
  const other = doc();
  other.paperq = [{ id: 'x', unit: 'EMM 302', fileId: 'paste-1', number: 1, type: 'CAT', text: 'Find the reaction at each support of the simply supported beam in my own notes.' }];
  const two = await ask(other);
  assert.equal(two.text, one.text);
  assert.equal(String(one.fileId), '11'); // from the hub's paper: not the scheme, not a private file
  await assert.rejects(async () => { await withDoc(doc(), () => roomQuestion('KXQT', 'EMM 302', now)); }, /public rooms/);
});
