import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { destDir, fileName, freePath, parsePick, safe, stamp, todo, wanted } from '../src/plan.js';

const doc = (o = {}) => ({ id: 'false_123@g.us_ABCDEF123456', type: 'document', hasMedia: true, mimetype: 'application/pdf', size: 1e6, timestamp: 1795000000, ...o });

test('takes documents, photos only when asked, never audio, video, stickers or huge files', () => {
  assert.equal(wanted(doc()), 'doc');
  assert.equal(wanted(doc({ mimetype: 'video/mp4' })), null);
  assert.equal(wanted(doc({ size: 300 * 1024 * 1024 })), null);
  assert.equal(wanted(doc({ type: 'image', mimetype: 'image/jpeg' })), null);
  assert.equal(wanted(doc({ type: 'image', mimetype: 'image/jpeg' }), { photos: true }), 'photo');
  for (const type of ['ptt', 'audio', 'video', 'sticker']) assert.equal(wanted(doc({ type }), { photos: true }), null);
  assert.equal(wanted({ type: 'chat', hasMedia: false }), null);
});

test('documents keep their name, gain the caption unit code, and an extension', () => {
  assert.equal(fileName(doc({ filename: 'Fluids CAT 1.pdf' }), 'doc'), 'Fluids CAT 1.pdf');
  assert.equal(fileName(doc({ filename: 'scan0001.pdf', caption: 'emm302 cat answers' }), 'doc'), 'EMM 302 - scan0001.pdf');
  assert.equal(fileName(doc({ filename: 'EMM 302 notes.pdf', caption: 'ECU 203' }), 'doc'), 'EMM 302 notes.pdf');
  assert.equal(fileName(doc({ filename: 'Lecture 4' }), 'doc'), 'Lecture 4.pdf');
  assert.match(fileName(doc({ caption: 'Thermo notes\nsecond line' }), 'doc'), /^Thermo notes \d{4}-\d\d-\d\d \d\d-\d\d\.pdf$/);
});

test('photos are named by caption, Nairobi time and id', () => {
  const p = doc({ type: 'image', mimetype: 'image/jpeg', caption: 'EMM 302 board', timestamp: 1795000000 });
  assert.equal(fileName(p, 'photo'), `EMM 302 board ${stamp(1795000000)} 123456.jpg`);
  assert.equal(stamp(0), '1970-01-01 03-00'); // UTC+3
  assert.match(fileName({ ...p, caption: '' }, 'photo'), /^Photo /);
});

test('safe names', () => {
  assert.equal(safe('a/b:c*?.pdf'), 'a b c.pdf');
  assert.equal(safe('  ..hidden.  '), 'hidden');
  assert.equal(safe('x'.repeat(200) + '.pdf').length, 150);
  assert.ok(safe('x'.repeat(200) + '.pdf').endsWith('.pdf'));
  assert.ok(!/[<>:"/\\|?*]/.test(safe('EMM 302: "final" <v2>?.pdf')));
});

test('folders and free paths', () => {
  assert.equal(destDir('D:\\Drop', 'EMM 302: Fluids'), join('D:\\Drop', 'WhatsApp', 'EMM 302 Fluids'));
  const taken = new Set([join('d', 'a.pdf'), join('d', 'a (2).pdf')]);
  assert.equal(freePath('d', 'a.pdf', (p) => taken.has(p)), join('d', 'a (3).pdf'));
});

test('parsePick', () => {
  assert.deepEqual(parsePick('1, 4 7-9', 10), [1, 4, 7, 8, 9]);
  assert.deepEqual(parsePick('9-7, 0, 12, x', 10), [7, 8, 9]);
  assert.deepEqual(parsePick('', 5), []);
});

test('todo: newer than last run, unfinished, oldest first; failed ones retried up to 3 times', () => {
  const m = (id, timestamp) => ({ id, timestamp });
  const msgs = [m('c', 30), m('a', 10), m('b', 20), m('d', 5), m('e', 6)];
  assert.deepEqual(todo(msgs).map((x) => x.id), ['d', 'e', 'a', 'b', 'c']);
  assert.deepEqual(todo(msgs, { lastTs: 20, done: { b: 'ok', d: 2, e: 3 } }).map((x) => x.id), ['d', 'c']);
  assert.deepEqual(todo(msgs, { done: { a: 'gone' } }).map((x) => x.id), ['d', 'e', 'b', 'c']);
});
