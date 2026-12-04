// fixplan-j §16 (owner, 2026-12-05): the tutor follows the student's material step by step and references it directly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { withPages } from '../../server/tutor-routes.js';

const T = await import(pathToFileURL(fileURLToPath(new URL('../../tutor/dist/server.js', import.meta.url))).href);

test('Hub text carries page markers the tutor can cite', () => {
  assert.equal(withPages('AAABBBCC', [0, 3, 6]), '\n[p. 1]\nAAA\n[p. 2]\nBBB\n[p. 3]\nCC');
  assert.equal(withPages('abc', null), 'abc');
  assert.equal(withPages('abc', [0]), 'abc', 'a one-page file needs no marker');
});

test('the session-material instructions: read first, lens not syllabus, in order, cite, stay honest', () => {
  const s = T.sourcesSegment([{ name: 'EMM 302 notes.pdf', text: 'Shear force is ...' }]);
  for (const want of [/Read all of it before anything else/, /lens, not the syllabus/, /own order/, /Reference the material directly/, /\[p\. N\]/, /Stay honest/]) assert.match(s, want);
  assert.match(s, /### EMM 302 notes\.pdf/);
  assert.doesNotMatch(s, /\b(he|his|him)\b/);
});
