// fixplan-j §12 W1: the chat-first Study screen (works like ChatGPT / Claude / Gemini), files added as photos or
// documents (never pasted), the Harness-style Hub picker grouped by type and sorted A–Z, sortable lists, and hints.
//
// Contract (plain JS modules the screens use; JSX stays thin):
//   web/src/study/files.js
//     typeOf(name) -> 'PDF' | 'Word' | 'Slides' | 'Images' | 'Other'   (by extension, any case)
//     TYPE_ORDER = ['PDF', 'Word', 'Slides', 'Images', 'Other'];  MAX_HUB_PICK = 5
//     groupFiles(files, { by = 'name', dir = 'asc' }) -> [{ type, files }] in TYPE_ORDER, empty groups left out,
//       sorted inside each group: 'name' A–Z (case-insensitive, numbers in order: "CAT 2" before "CAT 10"), 'date' by
//       `date` (newest first when dir is 'desc')
//     sortList(list, by: 'name' | 'date' | 'type', dir) -> a new sorted array (sessions: name = title, date = updatedAt,
//       type = kind)
//   web/src/study/add-files.js
//     kindOf({ name, type }) -> 'text' | 'pdf' | 'docx' | 'image' | 'unsupported'
//   web/src/study/hints.js
//     HINTS: at least 8 strings starting "Hint: ", 20–110 characters, no duplicates; one about prep time before an
//     exam or CAT, one about adding a photo; pickHint(n) -> HINTS[n mod length]
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { groupFiles, MAX_HUB_PICK, sortList, TYPE_ORDER, typeOf } from '../../web/src/study/files.js';
import { kindOf } from '../../web/src/study/add-files.js';
import { HINTS, pickHint } from '../../web/src/study/hints.js';

const SRC = fileURLToPath(new URL('../../web/src/', import.meta.url));
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const sources = walk(SRC).filter((f) => /\.(jsx?|css)$/.test(f)).map((f) => [f, readFileSync(f, 'utf8')]);

test('file types by extension', () => {
  assert.equal(typeOf('CAT 1.PDF'), 'PDF');
  assert.equal(typeOf('notes.docx'), 'Word');
  assert.equal(typeOf('lecture 3.pptx'), 'Slides');
  assert.equal(typeOf('board.JPG'), 'Images');
  assert.equal(typeOf('photo.heic'), 'Images');
  assert.equal(typeOf('README'), 'Other');
  assert.deepEqual(TYPE_ORDER, ['PDF', 'Word', 'Slides', 'Images', 'Other']);
  assert.equal(MAX_HUB_PICK, 5);
});

test('hub files grouped by type, A–Z inside each group, numbers in order', () => {
  const files = [
    { name: 'zeta.pdf', date: '2026-01-02' }, { name: 'CAT 10.pdf', date: '2026-03-01' }, { name: 'cat 2.pdf', date: '2026-02-01' },
    { name: 'b slides.pptx', date: '2026-01-01' }, { name: 'a notes.docx', date: '2026-01-05' }, { name: 'img.png', date: '2026-01-03' },
  ];
  const g = groupFiles(files);
  assert.deepEqual(g.map((x) => x.type), ['PDF', 'Word', 'Slides', 'Images']);
  assert.deepEqual(g[0].files.map((f) => f.name), ['cat 2.pdf', 'CAT 10.pdf', 'zeta.pdf']);
  const byDate = groupFiles(files, { by: 'date', dir: 'desc' });
  assert.deepEqual(byDate[0].files.map((f) => f.name), ['CAT 10.pdf', 'cat 2.pdf', 'zeta.pdf']);
});

test('every list can be sorted: sessions by name, date or type', () => {
  const s = [{ title: 'b', updatedAt: '2026-12-01', kind: 'teach' }, { title: 'A', updatedAt: '2026-12-02', kind: 'practice' }];
  assert.deepEqual(sortList(s, 'name', 'asc').map((x) => x.title), ['A', 'b']);
  assert.deepEqual(sortList(s, 'date', 'desc').map((x) => x.title), ['A', 'b']);
  assert.deepEqual(sortList(s, 'type', 'asc').map((x) => x.kind), ['practice', 'teach']);
  assert.notEqual(sortList(s, 'name', 'asc'), s, 'sortList changed the list in place');
});

test('what a student can add, and what not', () => {
  assert.equal(kindOf({ name: 'notes.txt', type: 'text/plain' }), 'text');
  assert.equal(kindOf({ name: 'notes.md', type: '' }), 'text');
  assert.equal(kindOf({ name: 'scan.pdf', type: 'application/pdf' }), 'pdf');
  assert.equal(kindOf({ name: 'w.docx', type: '' }), 'docx');
  assert.equal(kindOf({ name: 'IMG_2041.jpg', type: 'image/jpeg' }), 'image');
  assert.equal(kindOf({ name: 'photo.heic', type: 'image/heic' }), 'image');
  assert.equal(kindOf({ name: 'song.mp3', type: 'audio/mpeg' }), 'unsupported');
});

test('hints like a loading screen', () => {
  assert.ok(HINTS.length >= 8);
  assert.equal(new Set(HINTS).size, HINTS.length);
  for (const h of HINTS) { assert.match(h, /^Hint: /); assert.ok(h.length >= 20 && h.length <= 110, h); }
  assert.ok(HINTS.some((h) => /prep|CAT|exam/i.test(h)), 'no hint about prep time');
  assert.ok(HINTS.some((h) => /photo/i.test(h)), 'no hint about photos');
  assert.equal(pickHint(HINTS.length + 1), HINTS[1]);
});

test('no pasting notes anywhere in the web app', () => {
  for (const [f, s] of sources) assert.doesNotMatch(s, /Paste your notes|paste your notes/, f);
});

test('the chat-first screen: one composer, + menu with photo, files and the Hub, Teach / Practice', () => {
  const study = sources.filter(([f]) => /[\\/]study[\\/]/.test(f)).map(([, s]) => s).join('\n');
  assert.match(study, /What do you want to learn\?/);
  for (const label of ['Take photo', 'Upload files', 'From the Hub', 'New session', 'Teach', 'Practice']) assert.ok(study.includes(label), `no "${label}"`);
  assert.match(study, /capture="environment"/, 'Take photo does not open the camera on phones');
  assert.match(study, /accept="[^"]*image\/\*/);
});
