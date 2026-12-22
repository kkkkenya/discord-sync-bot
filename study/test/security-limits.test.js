// Limits on what one signed-in student can spend or store (audit H2, M5, M6, M8, L1, L2). Fakes only.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.CRUX_STRICT = '1';
process.env.CRUX_SESSION_SECRET = 'test-secret';
const { sign } = await import('../../lib/session.js');
const { makeRouter } = await import('../api/router.js');
const { emptyDoc } = await import('../server/store.js');

function memoryDocs(seed = {}) {
  const docs = new Map(Object.entries(seed).map(([id, doc]) => [id, { rev: 1, doc }]));
  return {
    load: async (id) => ({ rev: docs.get(id)?.rev || 0, doc: structuredClone(docs.get(id)?.doc || emptyDoc()) }),
    save: async (id, rev, doc) => { docs.set(id, { rev: rev + 1, doc: structuredClone(doc) }); return rev + 1; },
    peek: (id) => docs.get(id)?.doc,
  };
}
const deps = { db: { upsert: async () => [] }, member: async () => { throw new Error('no network'); } };
const call = async (router, method, path, body, user = 'amina') => {
  const cookie = `crux_session=${sign({ id: user, name: user, tier: 'trial', checked: Date.now(), exp: Date.now() + 60e3 })}`;
  const r = await router(new Request(`https://crux.test/api/router?path=${path}`, { method, headers: { cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }));
  return { status: r.status, body: await r.json() };
};
// stands in for DeepSeek: answers every call with `out`
async function withModel(out, fn) {
  const real = globalThis.fetch;
  const seen = { calls: 0 };
  process.env.DEEPSEEK_API_KEY = 'test-key';
  globalThis.fetch = async () => { seen.calls += 1; return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }] })); };
  try { return await fn(seen); } finally { globalThis.fetch = real; delete process.env.DEEPSEEK_API_KEY; }
}

test('H2: intake calls that make no plan still count, and stop at the daily limit', () => withModel({ weeks: [] }, async (seen) => {
  const router = makeRouter(memoryDocs(), deps);
  const statuses = [];
  for (let i = 0; i < 20; i++) statuses.push((await call(router, 'POST', 'intake/plan', { answers: { units: ['EMM 302'], dates: { 'EMM 302': '2000-01-01' } } }, 'h2')).status);
  assert.deepEqual(statuses.slice(0, 9), Array(9).fill(502));
  assert.deepEqual([...new Set(statuses.slice(9))], [429]);
  assert.equal(seen.calls, 9);
}));

const withUnit = (extra = {}) => ({ ...emptyDoc(), units: [{ code: 'EMM 302', title: 'Strength' }], topics: [{ id: 't1', unit: 'EMM 302', name: 'Torsion' }], ...extra });

test('M5: one "map" action maps at most 100 questions and says how many are left', () => withModel({ results: Array.from({ length: 25 }, (_, index) => ({ index, topic: 'Torsion' })) }, async (seen) => {
  const paperq = Array.from({ length: 1000 }, (_, i) => ({ id: `q${i}`, unit: 'EMM 302', fileId: 'paste-a', text: `Question number ${i} about shafts`, topicFrom: 'auto' }));
  const docs = memoryDocs({ m5: withUnit({ paperq }) });
  const router = makeRouter(docs, { ...deps, db: { ...deps.db } });
  const r = await call(router, 'POST', 'predict/map', { unit: 'EMM 302' }, 'm5');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seen.calls, 4);
  assert.deepEqual([r.body.of, r.body.left], [100, 900]);
  const again = await call(router, 'POST', 'predict/map', { unit: 'EMM 302' }, 'm5');
  assert.equal(again.body.left, 800, 'the next call takes the ones not mapped yet');
}));

test('M6: an oversized row or text is refused', async () => {
  const docs = memoryDocs({ big: withUnit() });
  const router = makeRouter(docs, deps);
  const huge = 'x'.repeat(300_000);
  assert.equal((await call(router, 'POST', 'topics', { unit: 'EMM 302', name: huge }, 'big')).status, 413);
  assert.equal((await call(router, 'PATCH', 'topics/t1', { name: huge }, 'big')).status, 413);
  assert.equal((await call(router, 'POST', 'teach', { unit: 'EMM 302', topic: 'Torsion', text: 'x'.repeat(30_000) }, 'big')).status, 413);
  assert.equal((await call(router, 'POST', 'notes', { unit: 'EMM 302', topic: 'Torsion', text: 'x'.repeat(70_000) }, 'big')).status, 413);
  assert.equal(docs.peek('big').topics.length, 1);
});

test('M6: a document cannot grow past the cap, and one already over it can still be cleared', async () => {
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, text: 'y'.repeat(100_000) }));
  const docs = memoryDocs({ full: withUnit({ stickies: rows(83) }), over: withUnit({ stickies: rows(90) }) });
  const router = makeRouter(docs, deps);
  const add = await call(router, 'POST', 'teach', { unit: 'EMM 302', topic: 'Torsion', text: 'z'.repeat(19_000) }, 'full');
  assert.equal(add.status, 200, 'under the cap');
  const more = [];
  for (let i = 0; i < 5; i++) more.push((await call(router, 'POST', 'teach', { unit: 'EMM 302', topic: 'Torsion', text: 'z'.repeat(19_000) }, 'full')).status);
  assert.ok(more.includes(413), more.join());
  assert.ok(JSON.stringify(docs.peek('full')).length <= 8 * 1024 * 1024);
  assert.equal((await call(router, 'DELETE', 'stickies/s1', undefined, 'over')).status, 200);
});

test('M6: tutor sessions have a daily limit, and a turn a size limit', async () => {
  const { makeTutorRoutes } = await import('../server/tutor-routes.js');
  let made = 0;
  const tutor = makeTutorRoutes({ store: { create: async () => ({ id: String(++made) }) }, allowance: { left: async () => 5 } });
  const user = { id: 'sess', tier: 'trial' };
  const statuses = [];
  for (let i = 0; i < 45; i++) statuses.push((await tutor({ method: 'POST', path: '/api/tutor/sessions', body: {} }, user)).status);
  assert.equal(made, 40);
  assert.equal(statuses.at(-1), 429);
  const r = await tutor({ method: 'POST', path: '/api/tutor/turn', body: { sessionId: 's', turnId: 't', input: { text: 'x'.repeat(300_000) } } }, user);
  assert.equal(r.status, 413);
});
