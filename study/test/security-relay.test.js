// The relay's money caps and background calls (audit M8, M3). Stand-in store and upstream.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.CRUX_SESSION_SECRET = 'test-secret';
const { aiToken, relay, relayCall, BACKGROUND_MAX_TOKENS, PAID_PER_MINUTE } = await import('../server/ai-relay.js');

const NOW = Date.parse('2026-11-29T09:00:00Z');
const ENV = { ANTHROPIC_API_KEY: 'a', DEEPSEEK_API_KEY: 'd', CRUX_MONTHLY_USD_CAP: '50' };
const day = '2026-11-29';
const reply = () => new Response(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 1000 } }), { headers: { 'content-type': 'application/json' } });
function setup(spent = {}) {
  const store = {
    select: async (table, qs) => {
      if (table !== 'crux_ai_spend') return [];
      const id = decodeURIComponent(qs.match(/user_id=eq\.([^&]+)/)[1]);
      return spent[id] ? [{ usd: spent[id] }] : [];
    },
    upsert: async () => [],
    rpc: async (fn, a) => {
      if (fn === 'crux_ai_spend_add') { for (const u of [a.p_user, '*']) spent[u] = (spent[u] || 0) + a.p_usd; return spent[a.p_user]; }
      return 1;
    },
  };
  return store;
}
const ask = (store, id, fetchImpl) => relayCall({ user: { id, tier: 'vvip' }, body: { model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: 'hi' }] } }, { store, fetchImpl, now: () => NOW, env: ENV });
const slow = (seen) => async () => { seen.n += 1; await new Promise((ok) => setTimeout(ok, 30)); return reply(); };

test('M8: with room for one paid call, ten at once make one', async () => {
  const store = setup({ u1: 0.9, '*': 0.9 });
  const seen = { n: 0 };
  const rs = await Promise.all(Array.from({ length: 10 }, () => ask(store, 'u1', slow(seen))));
  assert.equal(seen.n, 1);
  assert.equal(rs.filter((r) => r.headers.get('x-crux-capped')).length, 9);
});

test('M8: the hold ends with the call, and a failed call holds nothing', async () => {
  const store = setup();
  const seen = { n: 0 };
  for (let i = 0; i < 4; i++) await ask(store, 'u2', async () => new Response('down', { status: 503 }));
  for (let i = 0; i < 4; i++) await ask(store, 'u2', slow(seen));
  assert.equal(seen.n, 4);
});

test('M8: paid calls have a per-minute limit counted in the database', async () => {
  const store = setup();
  const seen = { n: 0 };
  const fetchImpl = async () => { seen.n += 1; return reply(); };
  let last;
  for (let i = 0; i < PAID_PER_MINUTE + 3; i++) last = await ask({ ...store, select: async () => [] }, 'u3', fetchImpl);
  assert.equal(seen.n, PAID_PER_MINUTE);
  assert.equal(last.status, 429);
});

test('M3: a background call gets a small answer whatever it asks for', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push(JSON.parse(init.body)); return new Response('{"choices":[]}', { headers: { 'content-type': 'application/json' } }); };
  const send = (max) => relay(new Request('https://crux.test/api/ai/v1/chat/completions', { method: 'POST', headers: { authorization: `Bearer ${aiToken({ id: 'u4', tier: 'trial' }).token}`, 'x-crux-purpose': 'background' }, body: JSON.stringify({ model: 'deepseek-flash', messages: [], n: 8, ...(max && { max_tokens: max }) }) }), '/api/ai/v1/chat/completions', { store: setup(), fetchImpl, env: ENV });
  assert.equal((await send(32768)).status, 200);
  await send();
  await send(500);
  assert.deepEqual(seen.map((b) => b.max_tokens), [BACKGROUND_MAX_TOKENS, BACKGROUND_MAX_TOKENS, 500]);
  assert.ok(!('n' in seen[0]));
});
