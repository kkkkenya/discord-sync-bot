// fixplan-j U7 (D6, D7, §3.6, §3.7): the tutor reaches the hosted models through relayCall(), the relay's own rules
// without the HTTP and token parts. The first call of a turn counts one answer; the later calls of the same turn
// ('step') use the same model and count nothing. A spent allowance is refused before any model is asked.
//
// Contract (study/server/ai-relay.js):
//   relayCall({ user: { id, tier }, body, purpose: 'answer'|'step'|'background', signal? }, { store, fetchImpl, now, env })
//     -> the same Response relay() gives for /api/ai/v1/chat/completions
//   relay() keeps working exactly as before (test/ai-relay.test.js stays green, unchanged)
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.CRUX_SESSION_SECRET = 'test-secret';
const { relayCall, PLANS } = await import('../../server/ai-relay.js');
const { classify } = await import('../../server/ai-errors.js');

const NOW = Date.now();
const ENV = { GEMINI_API_KEY: 'g', DEEPSEEK_API_KEY: 'd' };
function setup(answers = 0) {
  const rows = { u1: { user_id: 'u1', answers, gemini_failed_at: null } };
  const store = {
    select: async (table, qs) => { const id = decodeURIComponent(qs.match(/user_id=eq\.([^&]+)/)[1]); return rows[id] ? [rows[id]] : []; },
    upsert: async (table, list) => { rows[list[0].user_id] = { ...rows[list[0].user_id], ...list[0] }; },
  };
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push({ url, body: JSON.parse(init.body) }); return new Response('{"choices":[{"message":{"role":"assistant","content":"ok"}}]}', { status: 200, headers: { 'content-type': 'application/json' } }); };
  return { rows, seen, deps: { store, fetchImpl, now: () => NOW, env: ENV } };
}
const user = { id: 'u1', tier: 'basic' };
const body = { model: 'deepseek-flash', messages: [{ role: 'user', content: 'Teach me shear force' }] };

test('an answer counts one, a step counts none', async () => {
  const { rows, deps } = setup(3);
  assert.equal((await relayCall({ user, body, purpose: 'answer' }, deps)).status, 200);
  assert.equal(rows.u1.answers, 4);
  for (let i = 0; i < 4; i++) assert.equal((await relayCall({ user, body, purpose: 'step' }, deps)).status, 200);
  assert.equal(rows.u1.answers, 4, 'steps were counted');
});

test('a step keeps the model it was given (it is not sent to the cheap model)', async () => {
  const { seen, deps } = setup();
  await relayCall({ user, body: { ...body, model: 'gemini-4-hydrogen' }, purpose: 'step' }, deps);
  assert.match(seen[0].url, /generativelanguage/);
});

test('a spent allowance is refused before any model is asked', async () => {
  const { seen, deps } = setup(PLANS.basic.perDay);
  const r = await relayCall({ user, body, purpose: 'answer' }, deps);
  const want = classify({ kind: 'daily_limit', perDay: PLANS.basic.perDay });
  assert.equal(r.status, want.status);
  assert.equal((await r.json()).error.message, want.say);
  assert.equal(seen.length, 0);
});

test('a step finishes the turn even when the answer used the last one of the day', async () => {
  const { seen, deps } = setup(PLANS.basic.perDay);
  assert.equal((await relayCall({ user, body, purpose: 'step' }, deps)).status, 200);
  assert.equal(seen.length, 1);
});

test('a model outside the plan is still refused', async () => {
  const { deps } = setup();
  assert.equal((await relayCall({ user, body: { ...body, model: 'claude-opus-5-5' }, purpose: 'answer' }, deps)).status, 403);
});
