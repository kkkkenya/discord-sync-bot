// Hub file status on a unit's Notes tab (live testing 2026-12-11, ECU 101): the header said "21 of 21 read" when one
// file had text, and every file had an "Open" button, even Word files and split .doc.001 parts the viewer can't show.
// web/src/file-status.js is pure: what each row says, which button it gets, and the header count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canView, fileStatus, readableLine } from '../web/src/file-status.js';

const row = (name, extra = {}) => ({ id: '1', name, synced: true, chars: 0, status: 'done', ...extra });

test('a file with text is Read', () => {
  assert.deepEqual(fileStatus(row('notes.pdf', { chars: 5000 })), { tone: 'good', label: 'Read', readable: true });
  assert.equal(fileStatus(row('ECU_101_CAT2.docx', { chars: 2109 })).label, 'Read');
});

test('a PDF with no text is a scan Crux cannot read yet', () => {
  const s = fileStatus(row('CamScanner_07-02-2026.pdf'));
  assert.equal(s.label, "Scan, can't read yet");
  assert.equal(s.tone, 'warn');
  assert.equal(s.readable, false);
  assert.equal(fileStatus(row('scan.pdf', { status: 'queued' })).label, "Scan, can't read yet");
  assert.equal(fileStatus(row('photo.jpg')).label, "Scan, can't read yet");
});

test('a file Crux has no reader for says to open it in Discord', () => {
  for (const name of ['ECU_101_physics.doc.001', 'ECU_101_physics.doc.002', 'old.doc', 'marks.xlsx', 'slides.ppt']) {
    const s = fileStatus(row(name));
    assert.equal(s.label, "Can't preview, open in Discord", name);
    assert.equal(s.readable, false, name);
  }
});

test('a file not read yet says so, with no tone', () => {
  assert.deepEqual(fileStatus({ id: '9', name: 'new.pdf', synced: false, chars: 0 }), { tone: null, label: 'Not read yet', readable: false });
});

test('only PDFs open in the in-app viewer', () => {
  assert.equal(canView('ECU_101_CAT_1.pdf'), true);
  assert.equal(canView('Notes.PDF'), true);
  for (const name of ['ECU_101_CAT2.docx', 'ECU_101_physics.doc.001', 'photo.jpg', 'slides.pptx']) assert.equal(canView(name), false, name);
});

test('the header counts readable files, not files Crux has looked at', () => {
  const files = [row('ECU_101_CAT2.docx', { chars: 2109 }), ...Array.from({ length: 20 }, (_, i) => row(`scan${i}.pdf`))];
  assert.equal(readableLine(files), '1 of 21 readable');
  assert.equal(readableLine([]), 'No files yet');
  assert.equal(readableLine([row('a.pdf', { chars: 10 })]), '1 of 1 readable');
});
