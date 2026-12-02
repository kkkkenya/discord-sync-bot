// fixplan-j §12 W2: a session's own material (files the student adds, read once; Hub files), photos and scanned PDFs
// read by Gemini under the background cap, and weak spots logged by just saying them.
//
// Contract:
//   server/tutor-routes.js makeTutorRoutes({ ..., reader, quota })
//     sources: { type: 'file', name, text } | { type: 'hub', fileId }; 'paste' is gone (400). At most 16 sources and
//       120,000 characters in all (400 past either).
//     POST /api/tutor/read { name, mime, data (base64) } -> { name, text }: image/* or application/pdf, at most 8 MB of
//       data; quota.take(user) first (false -> 429, the model is never asked); reader({ name, mime, buffer }) does it.
//   server/weak-spots.js
//     placeWeakSpot(data, { unit, topic, level }, { add, now }) -> { placed: 'subtopic' | 'new-subtopic' | null, id? }
//       a sub-topic of that unit whose name matches (case-insensitive, contained either way) gets audit = level,
//       auditAt = now, auditFrom = 'tutor'; else a topic of that unit that matches gets a new sub-topic via add();
//       else null. level is 'shaky' or 'stuck'.
//   tutor bundle: every agent has the tool `note_weak_spot` ({ unit, topic, level }); evidenceFrom returns
//     { kind: 'weak', unit, topic, level } for each such call (alongside graded checks).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { makeTutorRoutes } = await import('../../server/tutor-routes.js');
const { placeWeakSpot } = await import('../../server/weak-spots.js');
const T = await import(pathToFileURL(fileURLToPath(new URL('../../tutor/dist/server.js', import.meta.url))).href);

const user = { id: 'u1', tier: 'basic' };
function routes({ quotaOk = true } = {}) {
  const made = [];
  const read = [];
  const store = { create: async (uid, s) => { made.push(s); return { id: 's1' }; } };
  const handle = makeTutorRoutes({
    store, engineFor: () => null, allowance: { left: async () => 5 },
    reader: async ({ name, mime, buffer }) => { read.push({ name, mime, bytes: buffer.length }); return 'Torsion: T = GJ phi / L'; },
    quota: { take: async () => quotaOk },
  });
  return { made, read, call: (method, path, body) => handle({ method, path, body }, user) };
}

test('a session takes the student\'s own files and Hub files together; pasting is gone', async () => {
  const { made, call } = routes();
  const ok = await call('POST', '/api/tutor/sessions', { kind: 'teach', sources: [{ type: 'file', name: 'my notes.pdf', text: 'Shear force is...' }] });
  assert.equal(ok.status, 200);
  assert.deepEqual(made[0].record.sources, [{ name: 'my notes.pdf', text: 'Shear force is...' }]);
  assert.equal((await call('POST', '/api/tutor/sessions', { kind: 'teach', sources: [{ type: 'paste', text: 'x' }] })).status, 400);
});

test('limits: 16 sources and 120,000 characters', async () => {
  const { call } = routes();
  const many = Array.from({ length: 17 }, (_, i) => ({ type: 'file', name: `f${i}.txt`, text: 'x' }));
  assert.equal((await call('POST', '/api/tutor/sessions', { kind: 'teach', sources: many })).status, 400);
  const big = [{ type: 'file', name: 'a.txt', text: 'x'.repeat(70000) }, { type: 'file', name: 'b.txt', text: 'x'.repeat(60000) }];
  assert.equal((await call('POST', '/api/tutor/sessions', { kind: 'teach', sources: big })).status, 400);
  const fine = Array.from({ length: 16 }, (_, i) => ({ type: 'file', name: `f${i}.txt`, text: 'x'.repeat(7000) }));
  assert.equal((await call('POST', '/api/tutor/sessions', { kind: 'teach', sources: fine })).status, 200);
});

test('a photo is read once, under the quota', async () => {
  const { read, call } = routes();
  const data = Buffer.from('fake-jpeg-bytes').toString('base64');
  const r = await call('POST', '/api/tutor/read', { name: 'IMG_1.jpg', mime: 'image/jpeg', data });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { name: 'IMG_1.jpg', text: 'Torsion: T = GJ phi / L' });
  assert.deepEqual(read, [{ name: 'IMG_1.jpg', mime: 'image/jpeg', bytes: 15 }]);
});

test('reading refuses past the quota, other types, and huge files, without asking the model', async () => {
  const q = routes({ quotaOk: false });
  assert.equal((await q.call('POST', '/api/tutor/read', { name: 'a.jpg', mime: 'image/jpeg', data: 'AAAA' })).status, 429);
  assert.equal(q.read.length, 0);
  const r = routes();
  assert.equal((await r.call('POST', '/api/tutor/read', { name: 'a.mp3', mime: 'audio/mpeg', data: 'AAAA' })).status, 400);
  assert.equal((await r.call('POST', '/api/tutor/read', { name: 'a.pdf', mime: 'application/pdf', data: 'A'.repeat(11_200_000) })).status, 413);
  assert.equal(r.read.length, 0);
});

test('a weak spot lands on the matching sub-topic, or a new one under the topic', () => {
  const data = {
    topics: [{ id: 't1', unit: 'EMM 302', name: 'Torsion' }, { id: 't2', unit: 'ECE 301', name: 'Torsion' }],
    subtopics: [{ id: 's1', unit: 'EMM 302', topicId: 't1', name: 'Angle of twist' }],
  };
  let n = 0;
  const add = (s) => { const row = { id: `new${++n}`, ...s }; data.subtopics.push(row); return row; };
  const now = '2026-12-02T10:00:00.000Z';
  assert.deepEqual(placeWeakSpot(data, { unit: 'EMM 302', topic: 'angle of twist', level: 'stuck' }, { add, now }), { placed: 'subtopic', id: 's1' });
  assert.equal(data.subtopics[0].audit, 'stuck');
  assert.equal(data.subtopics[0].auditFrom, 'tutor');
  assert.equal(data.subtopics[0].auditAt, now);
  const r = placeWeakSpot(data, { unit: 'EMM 302', topic: 'torsion of hollow shafts', level: 'shaky' }, { add, now });
  assert.equal(r.placed, 'new-subtopic');
  const made = data.subtopics.find((s) => s.id === r.id);
  assert.equal(made.topicId, 't1', 'went under the wrong unit\'s topic');
  assert.equal(made.audit, 'shaky');
  assert.deepEqual(placeWeakSpot(data, { unit: 'EMM 302', topic: 'quantum chromodynamics', level: 'stuck' }, { add, now }), { placed: null });
});

test('every tutor can log a weak spot, and it comes out as evidence', () => {
  const now = new Date().toISOString();
  for (const record of [{ id: 'c', title: 't', createdAt: now, updatedAt: now, messages: [] }, { id: 'c', title: 't', createdAt: now, updatedAt: now, messages: [], kind: 'practice' }]) {
    assert.ok(T.agentFor({ record }).tools.includes('note_weak_spot'));
  }
  const messages = [
    { id: 'u', role: 'user', content: "I'm weak on torsion", timestamp: 1 },
    { id: 'a', role: 'assistant', content: [{ type: 'toolCall', id: 'c1', name: 'note_weak_spot', arguments: { unit: 'EMM 302', topic: 'Torsion', level: 'stuck' } }], stopReason: 'toolUse', timestamp: 2 },
    { id: 'r', role: 'toolResult', toolCallId: 'c1', toolName: 'note_weak_spot', content: [{ type: 'text', text: 'Logged.' }], isError: false, timestamp: 3 },
  ];
  const ev = T.evidenceFrom(messages, { unit: 'EMM 302', topic: 'Shear force' });
  assert.deepEqual(ev.filter((e) => e.kind === 'weak'), [{ kind: 'weak', unit: 'EMM 302', topic: 'Torsion', level: 'stuck' }]);
});
