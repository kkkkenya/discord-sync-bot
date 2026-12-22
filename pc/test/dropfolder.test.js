// The Drop folder: loose photos stay apart, temp files are left alone, and a failed or partly read conversion is
// retried before anything goes to Problems. Everything is in temp folders; no Office.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { SETTLE, convertDrop, plan } from '../src/uploader/dropconvert.js';

const DROP = join(tmpdir(), 'Hub Dumper', 'Drop');
const at = (...p) => join(DROP, ...p);
const NOW = 1_000_000_000;
const jobsFor = (files, mtime = () => NOW - SETTLE) => plan(DROP, files, mtime, NOW);

test('H6: unrelated photos in a WhatsApp group or Dashboard folder are one PDF each', () => {
  for (const dir of [['WhatsApp', 'ME 3.2'], ['Dashboard'], ['Dashboard', 'EMM 302']]) {
    const files = [at(...dir, 'EMM 305 cat 2026-12-01 09-14 a1b2c3.jpg'), at(...dir, 'EMM 302 notes 2026-12-01 09-15 d4e5f6.jpg'), at(...dir, 'Photo 2026-12-01 09-15 aaaaaa.jpg'), at(...dir, 'Photo 2026-12-01 09-15 bbbbbb.jpg')];
    assert.deepEqual(jobsFor(files).map((j) => j.from.length), [1, 1, 1, 1], dir.join('\\'));
  }
});

test('H6: photos sent together under one caption become one PDF, in the order they arrived', () => {
  const g = ['WhatsApp', 'ME 3.2'];
  const first = at(...g, 'EMM 302 cat 2026-12-01 09-59 zzzzzz.jpg');
  const second = at(...g, 'EMM 302 cat 2026-12-01 10-00 aaaaaa.jpg');
  const later = at(...g, 'EMM 302 cat 2026-12-03 10-00 cccccc.jpg');
  const jobs = jobsFor([later, second, first], (f) => NOW - SETTLE - (f === first ? 100 : f === second ? 50 : 0));
  assert.deepEqual(jobs, [
    { out: at(...g, 'EMM 302 cat 2026-12-01 09-59.pdf'), from: [first, second] },
    { out: at(...g, 'EMM 302 cat 2026-12-03 10-00 cccccc.pdf'), from: [later] },
  ]);
});

test('H6: a folder a person or Crux makes still becomes one PDF', () => {
  for (const dir of [['EMM 302 CAT'], ['From Crux', 'EMM 302 p1 (from A)'], ['Dashboard', 'EMM 302', 'CAT scans']]) {
    assert.equal(jobsFor([at(...dir, 'a.jpg'), at(...dir, 'b.jpg')]).length, 1, dir.join('\\'));
  }
});

function folders() {
  const home = mkdtempSync(join(tmpdir(), 'hub-dumper-'));
  const d = { drop: join(home, 'Drop'), done: join(home, 'Done'), problems: join(home, 'Problems') };
  mkdirSync(d.drop);
  return d;
}
const put = (file) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, 'x'); const t = new Date(Date.now() - 2 * SETTLE); utimesSync(file, t, t); };
const list = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.\w+$/.test(f)).sort() : []);

test('M4: temp and hidden files are left alone', async () => {
  const d = folders();
  put(join(d.drop, '~$report.docx'));
  put(join(d.drop, '._photo.jpg'));
  const made = [];
  await convertDrop(d, () => {}, { make: async (from) => { made.push(from); return { bytes: 'pdf', skipped: [] }; } });
  assert.equal(made.length, 0);
  assert.equal(list(d.drop).length, 2);
});

test('M4: a failed conversion is tried 3 times before Problems', async (t) => {
  t.mock.method(console, 'error', () => {});
  const d = folders();
  put(join(d.drop, 'slides.pptx'));
  const make = async () => { throw new Error('Office is busy'); };
  await convertDrop(d, () => {}, { make });
  await convertDrop(d, () => {}, { make });
  assert.deepEqual(list(d.drop), ['slides.pptx']);
  await convertDrop(d, () => {}, { make });
  assert.deepEqual(list(d.drop), []);
  assert.deepEqual(list(d.problems), ['slides.pptx', 'slides.pptx.txt']);
});

test('M4: a photo that cannot be read goes to Problems with a note, not to Done', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  const d = folders();
  put(join(d.drop, 'CAT', 'good.jpg'));
  put(join(d.drop, 'CAT', 'bad.jpg'));
  const logs = [];
  const make = async () => ({ bytes: 'pdf', skipped: ['bad.jpg (broken)'], skippedPaths: [join(d.drop, 'CAT', 'bad.jpg')] });
  await convertDrop(d, (m) => logs.push(m), { make });
  await convertDrop(d, (m) => logs.push(m), { make });
  assert.equal(list(d.drop).length, 2, 'nothing made yet: the photo may still be syncing');
  await convertDrop(d, (m) => logs.push(m), { make });
  assert.deepEqual(list(d.drop), [join('CAT', 'CAT.pdf')]);
  assert.deepEqual(list(d.problems), ['bad.jpg', 'bad.jpg.txt']);
  assert.deepEqual(list(join(d.done, 'Originals')).map((f) => f.split(/[\\/]/).at(-1)), ['good.jpg']);
  assert.match(logs.join(), /bad\.jpg/);
});
