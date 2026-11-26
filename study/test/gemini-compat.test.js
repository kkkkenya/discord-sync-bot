// Gemini through the relay (server/gemini-compat.js, 2026-11-26): thought signatures survive the desktop's round trip,
// Gemini 4's refused fields are taken out, and Hydrogen being busy falls to 3.8 Flash quietly. No network.
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.CRUX_SESSION_SECRET = 'test-secret';
const { compatPayload, fold, foldStream, readId, sigId, thinkingFor, unfold, GEMINI_CHAIN } = await import('../server/gemini-compat.js');
const { aiToken, relay } = await import('../server/ai-relay.js');

const SIG = 'EpsFCpgFAWkU+fR/zu==';
const H = 'gemini-4-hydrogen';

test('a signature folds into the tool call id and back, in id-safe characters', () => {
  const id = sigId('call_1', SIG, H);
  assert.match(id, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(readId(id), { id: 'call_1', signature: SIG, model: H });
  assert.deepEqual(readId('plain'), { id: 'plain', signature: null, model: null });
  const tricky = '//+/+/++//8='; // base64 that turns into "__" when made url-safe
  assert.ok(sigId('c', tricky, H).includes('__-_'));
  assert.deepEqual(readId(sigId('c', tricky, H)), { id: 'c', signature: tricky, model: H });
});

const turn = (id) => [
  { role: 'user', content: 'time?' },
  { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'get_time', arguments: '{}' } }] },
  { role: 'tool', tool_call_id: id, content: '14:05' },
];

test('Gemini gets its own signature back; another model gets the plain id and no Google field', () => {
  const id = sigId('call_1', SIG, H);
  const g = unfold(turn(id), H, true);
  assert.equal(g[1].tool_calls[0].id, 'call_1');
  assert.equal(g[1].tool_calls[0].extra_content.google.thought_signature, SIG);
  assert.equal(g[2].tool_call_id, 'call_1');
  const d = unfold(turn(id), 'deepseek-flash', false);
  assert.equal(d[1].tool_calls[0].id, 'call_1');
  assert.equal(d[1].tool_calls[0].extra_content, undefined);
  assert.equal(d[2].tool_call_id, 'call_1');
});

test('a tool call another model made (or 3.8 replaying Hydrogen\'s) gets Google\'s placeholder, on the first call only', () => {
  const msgs = [{ role: 'user', content: 'x' }, { role: 'assistant', tool_calls: [{ id: 'a', type: 'function', function: { name: 'f', arguments: '{}' } }, { id: 'b', type: 'function', function: { name: 'f', arguments: '{}' } }] }];
  const out = unfold(msgs, H, true);
  assert.equal(out[1].tool_calls[0].extra_content.google.thought_signature, 'skip_thought_signature_validator');
  assert.equal(out[1].tool_calls[1].extra_content, undefined);
  const cross = unfold(turn(sigId('c', SIG, H)), 'gemini-3.8-flash', true);
  assert.equal(cross[1].tool_calls[0].extra_content.google.thought_signature, 'skip_thought_signature_validator');
});

test('Gemini 4\'s refused fields go: penalties, minimal effort, a trailing model turn', () => {
  const out = compatPayload({ model: 'x', frequency_penalty: 0.2, presence_penalty: 0.1, n: 2, reasoning_effort: 'minimal', messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'Hel' }] }, H);
  assert.equal(out.model, H);
  for (const k of ['frequency_penalty', 'presence_penalty', 'n']) assert.equal(k in out, false, k);
  assert.equal(out.reasoning_effort, 'low');
  assert.deepEqual(out.messages, [{ role: 'user', content: 'hi' }]);
  assert.equal(compatPayload({ reasoning_effort: 'max', messages: [] }, H).reasoning_effort, 'high');
});

test('native calls: Gemini 4 thinks LOW so short answers are not cut off; older models keep their default', () => {
  assert.deepEqual(thinkingFor(H), { thinkingConfig: { thinkingLevel: 'LOW' } });
  assert.deepEqual(thinkingFor('gemini-3.8-flash'), {});
  assert.deepEqual(GEMINI_CHAIN, [H, 'gemini-3.8-flash', 'gemini-3.5-flash-lite']);
});

test('a reply and a stream split mid-line both come out with the signature in the id', async () => {
  const reply = fold({ choices: [{ message: { tool_calls: [{ id: 'call_9', extra_content: { google: { thought_signature: SIG } } }] } }] }, H);
  assert.deepEqual(readId(reply.choices[0].message.tool_calls[0].id), { id: 'call_9', signature: SIG, model: H });
  const chunk = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_9', type: 'function', function: { name: 'f', arguments: '{}' }, extra_content: { google: { thought_signature: SIG } } }] } }] })}\n\n`;
  const text = `data: {"choices":[{"delta":{"content":"hi"}}]}\n\n${chunk}data: [DONE]\n\n`;
  const pieces = [text.slice(0, 37), text.slice(37, 140), text.slice(140)];
  const body = new ReadableStream({ start(c) { for (const p of pieces) c.enqueue(new TextEncoder().encode(p)); c.close(); } });
  const out = await new Response(foldStream(body, H)).text();
  assert.ok(out.includes('"content":"hi"'));
  assert.ok(out.includes('data: [DONE]'));
  assert.ok(!out.includes('thought_signature'));
  const call = JSON.parse(out.split('\n').find((l) => l.includes('tool_calls')).slice(6)).choices[0].delta.tool_calls[0];
  assert.deepEqual(readId(call.id), { id: 'call_9', signature: SIG, model: H });
});

// ---- through the relay ----
const ENV = { GEMINI_API_KEY: 'g', DEEPSEEK_API_KEY: 'd' };
const NOW = Date.now();
const store = () => ({ select: async () => [], upsert: async () => {} });
const req = (body) => [new Request('https://crux.test/api/ai/v1/chat/completions', { method: 'POST', headers: { authorization: `Bearer ${aiToken({ id: 'u1', tier: 'basic' }, NOW).token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }), '/api/ai/v1/chat/completions'];

test('relay: Hydrogen\'s signature reaches the desktop in the id and goes back to Hydrogen on the next turn', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    const b = JSON.parse(init.body); seen.push(b);
    return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'f', arguments: '{}' }, extra_content: { google: { thought_signature: SIG } } }] } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const r = await relay(...req({ model: 'gemini-3.8-flash', messages: [{ role: 'user', content: 'hi' }] }), { store: store(), fetchImpl, now: () => NOW, env: ENV });
  assert.equal(seen[0].model, H, 'an old 3.8 session id now runs on Hydrogen');
  assert.equal(r.headers.get('x-crux-model'), H);
  const id = (await r.json()).choices[0].message.tool_calls[0].id;
  assert.equal(readId(id).signature, SIG);
  await relay(...req({ model: H, messages: turn(id) }), { store: store(), fetchImpl, now: () => NOW, env: ENV });
  assert.equal(seen[1].messages[1].tool_calls[0].extra_content.google.thought_signature, SIG);
  assert.equal(seen[1].messages[2].tool_call_id, 'call_1');
});

test('relay: Hydrogen busy → 3.8 Flash answers with no note (same Gemini for the student); DeepSeek never sees Google fields', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    const b = JSON.parse(init.body); seen.push(b);
    if (b.model === H) return new Response('{"error":{"message":"high demand"}}', { status: 503 });
    return new Response('{"choices":[]}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const r = await relay(...req({ model: H, messages: [{ role: 'user', content: 'hi' }] }), { store: store(), fetchImpl, now: () => NOW, env: ENV });
  assert.equal(r.status, 200);
  assert.deepEqual(seen.map((b) => b.model), [H, 'gemini-3.8-flash']);
  assert.equal(r.headers.get('x-crux-note'), null);
  seen.length = 0;
  await relay(...req({ model: 'deepseek-flash', messages: turn(sigId('call_1', SIG, H)) }), { store: store(), fetchImpl, now: () => NOW, env: ENV });
  assert.equal(seen[0].messages[1].tool_calls[0].id, 'call_1');
  assert.ok(!JSON.stringify(seen[0]).includes('gsig'));
});

test('relay: a tool-call turn another model made reaches DeepSeek with the reasoning_content it insists on', async () => {
  const { withReasoning } = await import('../server/ai-relay.js');
  const out = withReasoning([{ role: 'user', content: 'x' }, { role: 'assistant', tool_calls: [{ id: 'a' }] }, { role: 'assistant', content: 'hi' }, { role: 'assistant', tool_calls: [{ id: 'b' }], reasoning_content: 'kept' }]);
  assert.equal(out[1].reasoning_content, '');
  assert.equal('reasoning_content' in out[2], false);
  assert.equal(out[3].reasoning_content, 'kept');
});
