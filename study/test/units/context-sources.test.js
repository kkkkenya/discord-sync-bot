// The context sidebar on Crux web (2026-12-06): a session lists its files with their own titles, and one file's
// text is served by its place in the session's sources, so the sidebar can open what the tutor names.
//
// Contract:
//   GET /api/tutor/sessions/:id -> sources: [{ name, chars, title }] (title: the first heading, else the opening words)
//   GET /api/tutor/sessions/:id/sources/:n -> { name, text }; 404 for an unknown session or index.
//   tutor/src/lib/document-refs.ts is synced from learnharness (tools/sync-tutor.js SYNC_LIST).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { makeTutorRoutes } = await import('../../server/tutor-routes.js');
const { findReference } = await import('../../tutor/src/lib/document-refs.ts').catch(() => ({}));

const user = { id: 'u1', tier: 'basic' };
const row = { id: 's1', kind: 'teach', title: 'EMM 301', running: false, record: { messages: [], sources: [
  { name: 'EMM 301 CAT 2 (typed).md', text: '# EMM 301 CAT 2, Question two\n\nThe crank DC is turning at 50 rev/min.' },
  { name: 'Dunn tutorial.txt', text: 'SOLID MECHANICS TUTORIAL velocity and acceleration diagrams' },
] } };
const handle = makeTutorRoutes({
  store: { get: async (uid, id) => (uid === 'u1' && id === 's1' ? row : null) },
  engineFor: () => null, allowance: { left: async () => 5 },
});
const call = async (path) => { const r = await handle({ method: 'GET', path }, user); return { status: r.status, body: r.status === 200 ? await r.json() : null }; };

test('a session lists its files with their own titles', async () => {
  const { status, body } = await call('/api/tutor/sessions/s1');
  assert.equal(status, 200);
  assert.deepEqual(body.sources.map((s) => s.title), ['EMM 301 CAT 2, Question two', 'SOLID MECHANICS TUTORIAL velocity and acceleration diagrams']);
  assert.ok(!('text' in body.sources[0]), 'the session view stays light: text comes one file at a time');
});

test('one file\'s text by its place; unknown sessions and places are 404', async () => {
  const { status, body } = await call('/api/tutor/sessions/s1/sources/0');
  assert.equal(status, 200);
  assert.equal(body.name, 'EMM 301 CAT 2 (typed).md');
  assert.match(body.text, /50 rev\/min/);
  assert.equal((await call('/api/tutor/sessions/s1/sources/5')).status, 404);
  assert.equal((await call('/api/tutor/sessions/nope/sources/0')).status, 404);
  assert.equal((await call('/api/tutor/sessions/s1/sources/x')).status, 404);
});

test('the synced matcher names the CAT 2 from the tutor\'s real question', { skip: !findReference && 'node cannot load .ts here' }, () => {
  const docs = row.record.sources.map((s) => ({ name: s.name }));
  assert.equal(findReference('In your CAT 2, crank $DC$ is $30\\ \\text{mm}$ long. What is the speed of point $C$?', docs)?.doc, 0);
});
