// fixplan-j final review (2026-12-02): the fixes the review asked for, pinned.
// 1-2: the daily count is taken atomically in the database (crux_ai_take) before any model is asked, background calls
//      have their own cap, and the count is given back when every model fails.
// 4:   a turn stops at its wall-clock deadline and keeps what it has.
// 5:   a rename writes the title only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.CRUX_SESSION_SECRET = 'test-secret';
const { relayCall, PLANS, BACKGROUND_PER_ANSWER } = await import('../../server/ai-relay.js');
const T = await import(pathToFileURL(fileURLToPath(new URL('../../tutor/dist/server.js', import.meta.url))).href);
const { makeTutorRoutes } = await import('../../server/tutor-routes.js');

const ENV = { GEMINI_API_KEY: 'g', DEEPSEEK_API_KEY: 'd' };
const user = { id: 'u1', tier: 'basic' };
const body = { model: 'deepseek-flash', messages: [{ role: 'user', content: 'hi' }] };

// crux_ai_take / crux_ai_give_back over memory, as the SQL does it
function rpcStore() {
  const row = { answers: 0, background: 0 };
  const calls = [];
  return {
    row, calls,
    select: async () => [{ answers: row.answers, gemini_failed_at: null }],
    upsert: async () => { throw new Error('the atomic path must not read-then-write'); },
    rpc: async (fn, a) => {
      calls.push([fn, a.p_kind]);
      if (fn === 'crux_ai_take') { if (row[a.p_kind] >= a.p_cap) return null; row[a.p_kind] += 1; return row[a.p_kind]; }
      if (fn === 'crux_ai_give_back') { row[a.p_kind] = Math.max(0, row[a.p_kind] - 1); return null; }
      throw new Error(fn);
    },
  };
}
const ok = async () => new Response('{"choices":[]}', { status: 200, headers: { 'content-type': 'application/json' } });
const down = async () => new Response('down', { status: 500 });

test('an answer is taken atomically and refused at the cap', async () => {
  const store = rpcStore();
  store.row.answers = PLANS.basic.perDay - 1;
  assert.equal((await relayCall({ user, body, purpose: 'answer' }, { store, fetchImpl: ok, env: ENV })).status, 200);
  assert.equal(store.row.answers, PLANS.basic.perDay);
  const r = await relayCall({ user, body, purpose: 'answer' }, { store: { ...store, select: async () => [{ answers: 0 }] }, fetchImpl: ok, env: ENV });
  assert.equal(r.status, 429, 'a stale read let a call past the cap');
});

test('background calls have their own cap and no longer go free', async () => {
  const store = rpcStore();
  store.row.background = PLANS.basic.perDay * BACKGROUND_PER_ANSWER;
  const r = await relayCall({ user, body, purpose: 'background' }, { store, fetchImpl: ok, env: ENV });
  assert.equal(r.status, 429);
});

test('a step counts nothing, even at the cap', async () => {
  const store = rpcStore();
  store.row.answers = PLANS.basic.perDay;
  assert.equal((await relayCall({ user, body, purpose: 'step' }, { store, fetchImpl: ok, env: ENV })).status, 200);
  assert.deepEqual(store.calls, []);
});

test('when every model fails the answer is given back', async () => {
  const store = rpcStore();
  const r = await relayCall({ user, body, purpose: 'answer' }, { store, fetchImpl: down, env: ENV });
  assert.notEqual(r.status, 200);
  assert.equal(store.row.answers, 0);
  assert.deepEqual(store.calls.map((c) => c[0]), ['crux_ai_take', 'crux_ai_give_back']);
});

test('a turn stops at its deadline with the stop line', async () => {
  const now = new Date().toISOString();
  const store = new T.MemoryChatStore({ id: 'c', title: 't', createdAt: now, updatedAt: now, messages: [] });
  const steps = Array.from({ length: 5 }, (_, i) => ({ tool: { name: 'no_such_tool', args: { i } } }));
  const out = await T.runTurn({ store, chatId: 'c', input: { type: 'text', text: 'hi' }, engine: T.fauxEngine(steps), deadlineMs: 0, onEvent: () => {} });
  assert.equal(out.status, 'stopped');
  assert.ok(JSON.stringify(store.record.messages).includes('That step took too long'));
});

test('a rename writes the title only', async () => {
  const log = [];
  const store = {
    create: async () => ({ id: 's1' }),
    rename: async (uid, id, title) => { log.push(['rename', title]); return true; },
    save: async () => { log.push(['save']); return true; },
  };
  const handle = makeTutorRoutes({ store, engineFor: () => null, allowance: { left: async () => 1 } });
  const r = await handle({ method: 'PATCH', path: '/api/tutor/sessions/s1', body: { title: 'Shear force' } }, user);
  assert.equal(r.status, 200);
  assert.deepEqual(log, [['rename', 'Shear force']]);
});
