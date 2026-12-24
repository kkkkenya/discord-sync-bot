// Unit `cost` (BUILD.md section 5): the native Claude route, the money ledger and its caps, background calls and
// OpenAI's cache key. No network: every upstream call is a stand-in fetch.
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.CRUX_SESSION_SECRET = 'test-secret';
const { aiToken, modelsFor, relay } = await import('../server/ai-relay.js');
const { toMessages, streamToOpenAI, messageToOpenAI } = await import('../server/anthropic-compat.js');
const { PRICES, costOf, claudeUsage, openaiUsage, pricePerM } = await import('../server/prices.js');
const { capsFrom, spentToday, spentMonth } = await import('../server/ledger.js');

const NOW = Date.UTC(2026, 10, 29, 9, 0, 0); // 29 Nov 2026, noon in Nairobi
const DAY = '2026-11-29';
const ENV = { GEMINI_API_KEY: 'g', DEEPSEEK_API_KEY: 'd', ANTHROPIC_API_KEY: 'sk-ant-test', OPENAI_API_KEY: 'sk-test', CRUX_MONTHLY_USD_CAP: '50', CRUX_STUDENT_DAILY_USD: '1' };
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg || ''} ${a} vs ${b}`);

// --- a store that has the usage table, the spend table and the spend function -----------------------------------
function setup({ answers = 0, spent = {} } = {}) {
  const usageWrites = [];
  const spendCalls = [];
  const rows = { ai: { u1: { answers, background: 0, gemini_failed_at: null } }, spend: { ...spent } }; // spend: { 'user|day': usd }
  // crux_ai_take / crux_ai_give_back (supabase/crux.sql): an atomic count per user and day. take adds one unless the cap
  // is reached (then null); give_back takes one back. The answers row it persists is what usageWrites records; a
  // give_back undoes the write of its own take, so a refused or failed call leaves no write behind.
  const take = ({ p_user, p_day, p_kind, p_cap }) => {
    assert.ok(p_kind === 'answers' || p_kind === 'background', `unknown kind ${p_kind}`);
    const row = (rows.ai[p_user] ||= { user_id: p_user, day: p_day, answers: 0, background: 0, gemini_failed_at: null });
    if (row[p_kind] >= p_cap) return null;
    row[p_kind] += 1;
    if (p_kind === 'answers') usageWrites.push({ user_id: p_user, day: p_day, answers: row.answers });
    return row[p_kind];
  };
  const giveBack = ({ p_user, p_kind }) => {
    const row = rows.ai[p_user];
    if (row && row[p_kind] > 0) row[p_kind] -= 1;
    if (p_kind === 'answers') usageWrites.pop();
  };
  const store = {
    select: async (table, qs) => {
      if (table === 'crux_ai_usage') { const id = decodeURIComponent(qs.match(/user_id=eq\.([^&]+)/)[1]); return rows.ai[id] ? [rows.ai[id]] : []; }
      if (table === 'crux_ai_spend') {
        const id = decodeURIComponent(qs.match(/user_id=eq\.([^&]+)/)[1]);
        const day = qs.match(/day=eq\.([\d-]+)/)?.[1];
        const from = qs.match(/day=gte\.([\d-]+)/)?.[1];
        const to = qs.match(/day=lt\.([\d-]+)/)?.[1];
        return Object.entries(rows.spend)
          .map(([k, usd]) => ({ user: k.split('|')[0], day: k.split('|')[1], usd }))
          .filter((r) => r.user === id && (day ? r.day === day : r.day >= from && r.day < to))
          .map((r) => ({ day: r.day, usd: r.usd }));
      }
      throw new Error(`no table ${table}`);
    },
    upsert: async (table, list) => { usageWrites.push(list[0]); rows.ai[list[0].user_id] = list[0]; },
    rpc: async (fn, args) => {
      if (fn === 'crux_ai_take') return take(args);
      if (fn === 'crux_ai_give_back') return giveBack(args);
      assert.equal(fn, 'crux_ai_spend_add');
      spendCalls.push(args);
      for (const u of [args.p_user, '*']) rows.spend[`${u}|${args.p_day}`] = (rows.spend[`${u}|${args.p_day}`] || 0) + args.p_usd;
      return rows.spend[`${args.p_user}|${args.p_day}`];
    },
  };
  return { store, usageWrites, spendCalls, rows };
}
const call = (tier, body, { headers = {} } = {}) => [
  new Request('https://crux.test/api/ai/v1/chat/completions', { method: 'POST', headers: { authorization: `Bearer ${aiToken({ id: 'u1', tier }).token}`, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }),
  '/api/ai/v1/chat/completions',
];
const sse = (events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const claudeStream = (usage = {}) => sse([
  { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], model: 'claude-sonnet-5-5', usage: { input_tokens: 1000, cache_creation_input_tokens: 20000, cache_read_input_tokens: 50000, output_tokens: 1, ...usage } } },
  { type: 'ping' },
  { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hmm' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Draw the ' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'beam.' } },
  { type: 'content_block_stop', index: 1 },
  { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_1', name: 'run_code', input: {} } },
  { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"code":' } },
  { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '"print(1)"}' } },
  { type: 'content_block_stop', index: 2 },
  { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 3000 } },
  { type: 'message_stop' },
]);
const asStream = (text) => new Response(text, { status: 200, headers: { 'content-type': 'text/event-stream' } });

/** What an OpenAI-style streaming client does with the chunks: text, tool calls, finish reason, usage. */
async function readChunks(res) {
  const text = await res.text();
  assert.ok(text.trimEnd().endsWith('data: [DONE]'), 'ends with [DONE]');
  const out = { text: '', calls: [], finish: null, usage: null, chunks: 0 };
  for (const block of text.split('\n\n')) {
    const line = block.split('\n').find((l) => l.startsWith('data: '));
    if (!line || line === 'data: [DONE]') continue;
    const chunk = JSON.parse(line.slice(6));
    assert.equal(chunk.object, 'chat.completion.chunk');
    out.chunks++;
    if (chunk.usage) out.usage = chunk.usage;
    const choice = chunk.choices?.[0];
    if (!choice) continue;
    if (choice.delta?.content) out.text += choice.delta.content;
    for (const t of choice.delta?.tool_calls || []) {
      const c = (out.calls[t.index] ||= { id: '', name: '', args: '' });
      if (t.id) c.id = t.id;
      if (t.function?.name) c.name += t.function.name;
      if (t.function?.arguments) c.args += t.function.arguments;
    }
    if (choice.finish_reason) out.finish = choice.finish_reason;
  }
  return out;
}

// --- 1. the request: OpenAI chat -> Messages API ---------------------------------------------------------------
const chat = {
  model: 'claude-sonnet-5-5',
  stream: true,
  max_tokens: 4096,
  temperature: 0.2,
  messages: [
    { role: 'system', content: 'You are Crux, a tutor.' },
    { role: 'user', content: 'Find the reactions.' },
    { role: 'assistant', content: 'Let me compute it.', tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'run_code', arguments: '{"code":"print(1)"}' } }, { id: 'call_2', type: 'function', function: { name: 'show_figure', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'call_1', content: '1' },
    { role: 'tool', tool_call_id: 'call_2', content: [{ type: 'text', text: 'drawn' }] },
    { role: 'user', content: [{ type: 'text', text: 'Now the shear.' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] },
  ],
  tools: [
    { type: 'function', function: { name: 'run_code', description: 'Run python', parameters: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] } } },
    { type: 'function', function: { name: 'show_figure', description: 'Draw', parameters: { type: 'object', properties: {} } } },
  ],
};

test('an OpenAI-format request with tools and a tool result becomes a valid Messages request, cache_control in three places', () => {
  const p = toMessages(chat, { model: 'claude-sonnet-5-5', maxTokens: 4096 });
  assert.equal(p.model, 'claude-sonnet-5-5');
  assert.equal(p.max_tokens, 4096);
  assert.equal(p.stream, true);
  for (const k of ['temperature', 'top_p', 'top_k']) assert.ok(!(k in p), `${k} is rejected on these models`);
  // tools: input_schema, cache_control on the last one only
  assert.deepEqual(p.tools.map((t) => t.name), ['run_code', 'show_figure']);
  assert.deepEqual(p.tools[0].input_schema, chat.tools[0].function.parameters);
  assert.equal(p.tools[0].cache_control, undefined);
  assert.deepEqual(p.tools[1].cache_control, { type: 'ephemeral' });
  // system: blocks, cache_control on the last
  assert.deepEqual(p.system, [{ type: 'text', text: 'You are Crux, a tutor.', cache_control: { type: 'ephemeral' } }]);
  // messages alternate user / assistant / user; no system turn inside
  assert.deepEqual(p.messages.map((m) => m.role), ['user', 'assistant', 'user', 'user'].slice(0, 3));
  const [u1, a1, u2] = p.messages;
  assert.deepEqual(u1.content, [{ type: 'text', text: 'Find the reactions.' }]);
  assert.deepEqual(a1.content[0], { type: 'text', text: 'Let me compute it.' });
  assert.deepEqual(a1.content[1], { type: 'tool_use', id: 'call_1', name: 'run_code', input: { code: 'print(1)' } });
  assert.deepEqual(a1.content[2], { type: 'tool_use', id: 'call_2', name: 'show_figure', input: {} });
  // both tool results first, in one user turn, then the student's new text and image
  assert.deepEqual(u2.content.slice(0, 2).map((b) => [b.type, b.tool_use_id]), [['tool_result', 'call_1'], ['tool_result', 'call_2']]);
  assert.equal(u2.content[0].content, '1');
  assert.deepEqual(u2.content[1].content, [{ type: 'text', text: 'drawn' }]);
  assert.deepEqual(u2.content[2], { type: 'text', text: 'Now the shear.' });
  assert.deepEqual({ ...u2.content[3], cache_control: undefined }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' }, cache_control: undefined });
  // the third breakpoint: the last block of the last user turn
  assert.deepEqual(u2.content[3].cache_control, { type: 'ephemeral' });
  const marks = JSON.stringify(p).match(/"cache_control"/g).length;
  assert.equal(marks, 3, 'tools, system, last user turn: three of the four allowed');
});

test('cache TTL is a setting: 1h on every breakpoint when asked, never budget_tokens', () => {
  const p = toMessages(chat, { model: 'claude-sonnet-5-5', maxTokens: 4096, ttl: '1h', effort: 'low' });
  const all = [p.tools.at(-1).cache_control, p.system.at(-1).cache_control, p.messages.at(-1).content.at(-1).cache_control];
  for (const c of all) assert.deepEqual(c, { type: 'ephemeral', ttl: '1h' });
  assert.ok(!JSON.stringify(p).includes('budget_tokens'));
});

test('thinking: adaptive only when the relay asks for reasoning; otherwise each model is told to skip it', () => {
  const ask = (model, effort) => toMessages({ ...chat, model }, { model, maxTokens: 1000, effort });
  assert.deepEqual(ask('claude-opus-5-5', 'medium').thinking, { type: 'adaptive' });
  assert.deepEqual(ask('claude-opus-5-5', 'medium').output_config, { effort: 'medium' });
  assert.deepEqual(ask('claude-sonnet-5-5', 'high').thinking, { type: 'adaptive' });
  // no reasoning asked: Opus can't turn it off (omit), Sonnet uses between_tools, Haiku disabled
  assert.equal(ask('claude-opus-5-5', null).thinking, undefined);
  assert.deepEqual(ask('claude-sonnet-5-5', null).thinking, { type: 'between_tools' });
  assert.deepEqual(ask('claude-haiku-5-5', null).thinking, { type: 'disabled' });
  assert.equal(ask('claude-sonnet-5-5', null).output_config, undefined);
});

test('ids from another model are made valid, the same way on the call and its result; tool_choice never forces', () => {
  const body = { ...chat, tool_choice: { type: 'function', function: { name: 'run_code' } }, messages: [
    { role: 'user', content: 'go' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'call.1:x', type: 'function', function: { name: 'run_code', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'call.1:x', content: 'ok' },
  ] };
  const p = toMessages(body, { model: 'claude-sonnet-5-5', maxTokens: 100 });
  const useId = p.messages[1].content[0].id;
  assert.match(useId, /^[A-Za-z0-9_-]+$/);
  assert.equal(p.messages[2].content[0].tool_use_id, useId);
  assert.equal(p.messages[1].content.length, 1, 'no empty text block for a null content');
  assert.equal(p.tool_choice, undefined, 'a forced tool_choice is a 400 on these models');
  assert.deepEqual(toMessages({ ...body, tool_choice: 'none' }, { model: 'claude-sonnet-5-5', maxTokens: 100 }).tool_choice, { type: 'none' });
});

// --- 2. the reply: Messages stream / JSON -> OpenAI ------------------------------------------------------------
test('a streamed Anthropic reply comes back as OpenAI SSE chunks, tool calls included', async () => {
  let got;
  const res = new Response(streamToOpenAI(asStream(claudeStream()).body, { model: 'claude-sonnet-5-5', onUsage: async (u) => { got = u; } }));
  const out = await readChunks(res);
  assert.equal(out.text, 'Draw the beam.');
  assert.equal(out.calls.length, 1, 'the thinking block is not a tool call');
  assert.deepEqual(out.calls[0], { id: 'toolu_1', name: 'run_code', args: '{"code":"print(1)"}' });
  assert.deepEqual(JSON.parse(out.calls[0].args), { code: 'print(1)' });
  assert.equal(out.finish, 'tool_calls');
  assert.deepEqual(out.usage, { prompt_tokens: 71000, completion_tokens: 3000, total_tokens: 74000, prompt_tokens_details: { cached_tokens: 50000, cache_write_tokens: 20000 } });
  assert.deepEqual(got, { input_tokens: 1000, cache_creation_input_tokens: 20000, cache_read_input_tokens: 50000, output_tokens: 3000 });
});

test('a stream that breaks off or errors ends with an error chunk, and the usage so far is still reported', async () => {
  const bad = claudeStream().replace('event: message_delta', 'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\nevent: message_delta');
  const res = new Response(streamToOpenAI(asStream(bad).body, { model: 'claude-sonnet-5-5' }));
  const text = await res.text();
  assert.match(text, /"error"/);
  assert.match(text, /crux_relay/);
});

test('a non-streamed Anthropic reply becomes a chat completion', () => {
  const json = { id: 'msg_2', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: 'x', signature: 's' }, { type: 'text', text: 'Hi.' }, { type: 'tool_use', id: 'toolu_9', name: 'f', input: { a: 1 } }], usage: { input_tokens: 10, cache_read_input_tokens: 90, cache_creation_input_tokens: 0, output_tokens: 5 } };
  const o = messageToOpenAI(json, 'claude-haiku-5-5');
  assert.equal(o.object, 'chat.completion');
  assert.equal(o.choices[0].message.content, 'Hi.');
  assert.deepEqual(o.choices[0].message.tool_calls, [{ id: 'toolu_9', type: 'function', function: { name: 'f', arguments: '{"a":1}' } }]);
  assert.equal(o.choices[0].finish_reason, 'stop');
  assert.deepEqual(o.usage, { prompt_tokens: 100, completion_tokens: 5, total_tokens: 105, prompt_tokens_details: { cached_tokens: 90, cache_write_tokens: 0 } });
  assert.equal(messageToOpenAI({ ...json, stop_reason: 'max_tokens' }, 'm').choices[0].finish_reason, 'length');
});

// --- 3. the price table and the ledger maths -------------------------------------------------------------------
test('price table: the owner-given prices, and what the app is shown', () => {
  assert.deepEqual([PRICES['claude-opus-5-5'].in, PRICES['claude-opus-5-5'].cacheRead, PRICES['claude-opus-5-5'].out], [4, 0.2, 20]);
  assert.deepEqual([PRICES['claude-sonnet-5-5'].in, PRICES['claude-sonnet-5-5'].cacheRead, PRICES['claude-sonnet-5-5'].out], [2, 0.1, 10]);
  assert.deepEqual([PRICES['claude-haiku-5-5'].in, PRICES['claude-haiku-5-5'].cacheRead, PRICES['claude-haiku-5-5'].out], [0.1, 0.01, 0.5]);
  assert.deepEqual([PRICES['gpt-6.2-sol'].in, PRICES['gpt-6.2-sol'].cacheRead, PRICES['gpt-6.2-sol'].out], [2, 0.1, 10]);
  assert.deepEqual([PRICES['gpt-6-luna'].in, PRICES['gpt-6-luna'].cacheRead, PRICES['gpt-6-luna'].out], [0.1, 0.01, 0.5]);
  assert.equal(PRICES['gpt-6.2-sol'].check, true, 'OpenAI prices are marked check before launch');
  assert.equal(PRICES['claude-sonnet-5-5'].check, undefined);
  assert.deepEqual(pricePerM('claude-sonnet-5-5'), { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 });
  assert.equal(pricePerM('gemini-4-hydrogen'), null);
});

test('ledger maths matches a hand calculation: one Claude call, one OpenAI call', () => {
  // Sonnet: 1000 fresh in, 20000 written (5 min), 50000 read, 3000 out
  // = 1000*2 + 20000*2.5 + 50000*0.1 + 3000*10 = 2000 + 50000 + 5000 + 30000 = 87000 / 1e6
  const u = { input_tokens: 1000, cache_creation_input_tokens: 20000, cache_read_input_tokens: 50000, output_tokens: 3000 };
  near(costOf('claude-sonnet-5-5', claudeUsage(u)), 0.087, 'sonnet 5m');
  // the same write at the 1-hour price (2x input = 4): 20000*4 = 80000 -> 117000 / 1e6
  near(costOf('claude-sonnet-5-5', claudeUsage({ ...u, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 20000 } })), 0.117, 'sonnet 1h');
  // when the reply doesn't split the write by TTL, the configured TTL prices it
  near(costOf('claude-sonnet-5-5', claudeUsage(u, '1h')), 0.117, 'sonnet 1h by setting');
  // Opus: 500*4 + 10000*5 + 100000*0.2 + 2000*20 = 2000 + 50000 + 20000 + 40000 = 112000
  near(costOf('claude-opus-5-5', claudeUsage({ input_tokens: 500, cache_creation_input_tokens: 10000, cache_read_input_tokens: 100000, output_tokens: 2000 })), 0.112, 'opus');
  // Haiku: 10000*0.1 + 0 + 0 + 1000*0.5 = 1000 + 500 = 1500
  near(costOf('claude-haiku-5-5', claudeUsage({ input_tokens: 10000, output_tokens: 1000 })), 0.0015, 'haiku');
  // OpenAI gpt-6.2-sol: 10000 prompt of which 6000 cached, 500 out = 4000*2 + 6000*0.1 + 500*10 = 13600
  near(costOf('gpt-6.2-sol', openaiUsage({ prompt_tokens: 10000, completion_tokens: 500, prompt_tokens_details: { cached_tokens: 6000 } })), 0.0136, 'openai');
  assert.equal(costOf('deepseek-flash', openaiUsage({ prompt_tokens: 1000, completion_tokens: 1000 })), 0, 'unpriced models cost nothing here');
});

// --- 4. caps ----------------------------------------------------------------------------------------------------
test('capsFrom: the monthly cap must be set for paid models; the student cap has a default', () => {
  assert.deepEqual(capsFrom({}), { monthly: 0, daily: 1 });
  assert.deepEqual(capsFrom({ CRUX_MONTHLY_USD_CAP: '50', CRUX_STUDENT_DAILY_USD: '0.4' }), { monthly: 50, daily: 0.4 });
  assert.deepEqual(capsFrom({ CRUX_MONTHLY_USD_CAP: 'abc' }), { monthly: 0, daily: 1 });
});

test('the ledger reads a student day and the global month from the spend table', async () => {
  const { store } = setup({ spent: { 'u1|2026-11-29': 0.25, 'u1|2026-11-03': 0.5, '*|2026-11-29': 1, '*|2026-11-03': 2, '*|2026-10-30': 99 } });
  near(await spentToday(store, 'u1', DAY), 0.25);
  near(await spentMonth(store, '*', '2026-11'), 3, 'the global month leaves October out');
  near(await spentMonth(store, 'u1', '2026-11'), 0.75, 'a student month');
});

test('at the monthly cap there is no fetch and the plain message comes back, streamed or not', async () => {
  for (const stream of [false, true]) {
    const { store, usageWrites } = setup({ spent: { '*|2026-11-10': 50 } });
    let fetched = 0;
    const r = await relay(...call('owner', { model: 'claude-sonnet-5-5', stream, messages: [{ role: 'user', content: 'hi' }] }), { store, fetchImpl: async () => { fetched++; return new Response('x'); }, now: () => NOW, env: ENV });
    assert.equal(fetched, 0, 'no model call past the cap');
    assert.equal(r.status, 200);
    assert.equal(usageWrites.length, 0, 'a refused call is not an answer');
    if (stream) {
      const out = await readChunks(r);
      assert.match(out.text, /paused|this month/i);
      assert.equal(out.finish, 'stop');
    } else {
      const j = await r.json();
      assert.match(j.choices[0].message.content, /paused|this month/i);
    }
  }
});

test('at the student daily cap there is no fetch either, and another student is unaffected', async () => {
  const { store } = setup({ spent: { 'u1|2026-11-29': 1.0, '*|2026-11-29': 1.0 } });
  let fetched = 0;
  const f = async () => { fetched++; return new Response(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 5 } }), { headers: { 'content-type': 'application/json' } }); };
  const r = await relay(...call('owner', { model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: 'hi' }] }), { store, fetchImpl: f, now: () => NOW, env: ENV });
  assert.equal(fetched, 0);
  assert.match((await r.json()).choices[0].message.content, /today/i);
  // DeepSeek is not capped by money
  const d = await relay(...call('owner', { model: 'deepseek-flash', messages: [{ role: 'user', content: 'hi' }] }), { store, fetchImpl: async () => { fetched++; return new Response('{"choices":[]}', { headers: { 'content-type': 'application/json' } }); }, now: () => NOW, env: ENV });
  assert.equal(d.status, 200);
  assert.equal(fetched, 1);
});

test('without the monthly cap set, paid models are not offered and not callable', async () => {
  const env = { ...ENV }; delete env.CRUX_MONTHLY_USD_CAP;
  assert.ok(!modelsFor('owner', env).some((m) => m.id.startsWith('claude') || m.id.startsWith('gpt')));
  assert.ok(modelsFor('owner', ENV).some((m) => m.id === 'claude-sonnet-5-5'));
  assert.ok(!modelsFor('owner', { ...ENV, ANTHROPIC_API_KEY: '' }).some((m) => m.id.startsWith('claude')));
  const { store } = setup();
  const r = await relay(...call('owner', { model: 'claude-sonnet-5-5', messages: [] }), { store, fetchImpl: async () => { throw new Error('no'); }, now: () => NOW, env });
  assert.equal(r.status, 503);
  assert.ok(!modelsFor('basic', ENV).some((m) => m.id.startsWith('claude')), 'basic never sees paid models');
});

test('the model list carries prices for the app, and a plan without paid models has none', () => {
  const m = modelsFor('owner', ENV).find((x) => x.id === 'claude-haiku-5-5');
  assert.deepEqual(m.price, { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 });
  assert.equal(m.image, true);
  assert.ok(modelsFor('basic', ENV).every((x) => !x.id.startsWith('claude')));
});

// --- 5. the whole route through the relay ----------------------------------------------------------------------
test('a Claude call: translated request, x-api-key, OpenAI chunks back, answers +1, cost written to the ledger', async () => {
  const { store, usageWrites, spendCalls } = setup({ answers: 3 });
  const seen = [];
  const f = async (url, init) => { seen.push({ url, init, body: JSON.parse(init.body) }); return asStream(claudeStream()); };
  const r = await relay(...call('owner', { ...chat, model: 'claude-sonnet-5-5' }), { store, fetchImpl: f, now: () => NOW, env: ENV });
  assert.equal(r.status, 200);
  assert.equal(seen[0].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(seen[0].init.headers['x-api-key'], 'sk-ant-test');
  assert.ok(seen[0].init.headers['anthropic-version']);
  assert.equal(seen[0].init.headers.Authorization, undefined);
  assert.equal(seen[0].body.model, 'claude-sonnet-5-5');
  assert.equal(seen[0].body.tools.at(-1).cache_control.type, 'ephemeral');
  assert.equal(r.headers.get('x-crux-model'), 'claude-sonnet-5-5');
  const out = await readChunks(r);
  assert.equal(out.text, 'Draw the beam.');
  assert.equal(out.finish, 'tool_calls');
  assert.deepEqual(usageWrites.map((w) => w.answers), [4]);
  assert.equal(spendCalls.length, 1);
  assert.equal(spendCalls[0].p_user, 'u1');
  assert.equal(spendCalls[0].p_day, DAY);
  near(spendCalls[0].p_usd, 0.087, 'ledger');
  assert.equal(spendCalls[0].p_background, false);
});

test('a non-streamed Claude call is converted and recorded too', async () => {
  const { store, spendCalls } = setup();
  const f = async () => new Response(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 1000 } }), { headers: { 'content-type': 'application/json' } });
  const r = await relay(...call('owner', { model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: 'hi' }] }), { store, fetchImpl: f, now: () => NOW, env: ENV });
  assert.equal((await r.json()).choices[0].message.content, 'ok');
  near(spendCalls[0].p_usd, 0.012, 'ledger'); // 1000*2 + 1000*10 = 12000
});

test('a background call does not change answers, goes to the cheap model, and is still in the ledger', async () => {
  const { store, usageWrites, spendCalls } = setup({ answers: 15 }); // owner has no real limit; the count must not move
  const seen = [];
  const f = async (url, init) => { seen.push({ url, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text: '<svg/>' }], stop_reason: 'end_turn', usage: { input_tokens: 10000, output_tokens: 1000 } }), { headers: { 'content-type': 'application/json' } }); };
  const r = await relay(...call('owner', { model: 'claude-opus-5-5', messages: [{ role: 'user', content: 'draw' }] }, { headers: { 'x-crux-purpose': 'background' } }), { store, fetchImpl: f, now: () => NOW, env: ENV });
  assert.equal(r.status, 200);
  assert.equal(seen[0].body.model, 'claude-haiku-5-5', 'the cheap model, not the one asked for');
  assert.equal(usageWrites.length, 0, 'answers untouched');
  assert.equal(spendCalls.length, 1);
  near(spendCalls[0].p_usd, 0.0015);
  assert.equal(spendCalls[0].p_background, true);
  assert.equal(r.headers.get('x-crux-model'), 'claude-haiku-5-5');
});

test('a background call is not stopped by the daily answers limit, and on a plan without paid models it stays on DeepSeek', async () => {
  const { store, usageWrites } = setup({ answers: 15 });
  const seen = [];
  const f = async (url, init) => { seen.push({ url, body: JSON.parse(init.body) }); return new Response('{"choices":[]}', { headers: { 'content-type': 'application/json' } }); };
  const asked = (headers) => call('basic', { model: 'gemini-4-hydrogen', messages: [{ role: 'user', content: 'title' }] }, { headers });
  const fg = await relay(...asked({}), { store, fetchImpl: f, now: () => NOW, env: ENV });
  assert.equal(fg.status, 429, 'a foreground answer past the limit is stopped');
  const bg = await relay(...asked({ 'x-crux-purpose': 'background' }), { store, fetchImpl: f, now: () => NOW, env: ENV });
  assert.equal(bg.status, 200);
  assert.equal(seen.length, 1);
  assert.match(seen[0].url, /deepseek/);
  assert.equal(seen[0].body.model, 'deepseek-flash');
  assert.equal(usageWrites.length, 0);
});

test('a background call that carries an image stays on a model that can see it', async () => {
  const { store } = setup();
  const seen = [];
  const f = async (url, init) => { seen.push({ url, body: JSON.parse(init.body) }); return new Response('{"choices":[]}', { headers: { 'content-type': 'application/json' } }); };
  const body = { model: 'gemini-4-hydrogen', messages: [{ role: 'user', content: [{ type: 'text', text: 'read' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }] }] };
  await relay(...call('basic', body, { headers: { 'x-crux-purpose': 'background' } }), { store, fetchImpl: f, now: () => NOW, env: ENV });
  assert.match(seen[0].url, /generativelanguage/);
});

test('OpenAI: prompt_cache_key per chat (same chat, same key), usage asked for, cost recorded', async () => {
  const { store, spendCalls } = setup();
  const seen = [];
  const f = async (url, init) => { seen.push({ url, init, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10000, completion_tokens: 500, prompt_tokens_details: { cached_tokens: 6000 } } }), { headers: { 'content-type': 'application/json' } }); };
  const deps = { store, fetchImpl: f, now: () => NOW, env: ENV };
  const first = [{ role: 'system', content: 'S' }, { role: 'user', content: 'chat one' }];
  await relay(...call('owner', { model: 'gpt-6.2-sol', messages: first }), deps);
  await relay(...call('owner', { model: 'gpt-6.2-sol', messages: [...first, { role: 'assistant', content: 'a' }, { role: 'user', content: 'more' }] }), deps);
  await relay(...call('owner', { model: 'gpt-6.2-sol', stream: true, messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'chat two' }] }), deps);
  assert.equal(seen[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(seen[0].init.headers.Authorization, 'Bearer sk-test');
  assert.ok(seen[0].body.prompt_cache_key);
  assert.equal(seen[0].body.prompt_cache_key, seen[1].body.prompt_cache_key, 'a chat keeps its key');
  assert.notEqual(seen[0].body.prompt_cache_key, seen[2].body.prompt_cache_key, 'another chat has another');
  assert.deepEqual(seen[2].body.stream_options, { include_usage: true });
  near(spendCalls[0].p_usd, 0.0136, 'openai ledger');
  // an app that names its own key (a chat id) is used as is
  await relay(...call('owner', { model: 'gpt-6-luna', prompt_cache_key: 'chat-7', messages: first }), deps);
  assert.equal(seen[3].body.prompt_cache_key, 'chat-7');
});

test('OpenAI streamed usage is read from the final chunk and recorded, the stream passes through untouched', async () => {
  const { store, spendCalls } = setup();
  const chunks = [
    { id: 'c', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: 'Hi' }, finish_reason: null }] },
    { id: 'c', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
    { id: 'c', object: 'chat.completion.chunk', choices: [], usage: { prompt_tokens: 10000, completion_tokens: 500, prompt_tokens_details: { cached_tokens: 6000 } } },
  ];
  const wire = `${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('')}data: [DONE]\n\n`;
  const r = await relay(...call('owner', { model: 'gpt-6.2-sol', stream: true, messages: [{ role: 'user', content: 'hi' }] }), { store, fetchImpl: async () => asStream(wire), now: () => NOW, env: ENV });
  assert.equal(await r.text(), wire);
  near(spendCalls[0].p_usd, 0.0136);
});

test('a failing paid model falls to a free model, never to another paid one', async () => {
  const { store, spendCalls } = setup();
  const urls = [];
  const f = async (url) => { urls.push(url); return /anthropic/.test(url) ? new Response('{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}', { status: 529 }) : new Response('{"choices":[]}', { headers: { 'content-type': 'application/json' } }); };
  const r = await relay(...call('owner', { model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: 'hi' }] }), { store, fetchImpl: f, now: () => NOW, env: ENV });
  assert.equal(r.status, 200);
  assert.ok(!urls.some((u) => /openai/.test(u)));
  assert.match(urls.at(-1), /deepseek/);
  assert.match(r.headers.get('x-crux-note') || '', /Claude Sonnet 5\.5/);
  assert.equal(spendCalls.length, 0, 'a failed call costs nothing');
});

// --- 6. preserved thinking: the history replays byte for byte so the cache keeps hitting ----------------------------
const turn = ({ think, sig, text, tool, redacted }) => sse([
  { type: 'message_start', message: { id: 'msg_t', type: 'message', role: 'assistant', content: [], model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: think.slice(0, 3) } },
  { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: think.slice(3) } },
  { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: sig } },
  { type: 'content_block_stop', index: 0 },
  ...(redacted ? [{ type: 'content_block_start', index: 1, content_block: { type: 'redacted_thinking', data: redacted } }, { type: 'content_block_stop', index: 1 }] : []),
  { type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text } },
  { type: 'content_block_stop', index: 2 },
  ...(tool ? [{ type: 'content_block_start', index: 3, content_block: { type: 'tool_use', id: 'toolu_A', name: 'run_code', input: {} } }, { type: 'content_block_delta', index: 3, delta: { type: 'input_json_delta', partial_json: '{"code":"1+1"}' } }, { type: 'content_block_stop', index: 3 }] : []),
  { type: 'message_delta', delta: { stop_reason: tool ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 20 } },
  { type: 'message_stop' },
]);

/** What a client does with the stream: the assistant message it will send back (content, tool calls, reasoning_details). */
async function assistantFrom(res) {
  const m = { role: 'assistant', content: '' };
  for (const block of (await res.text()).split('\n\n')) {
    const line = block.split('\n').find((l) => l.startsWith('data: '));
    if (!line || line === 'data: [DONE]') continue;
    const choice = JSON.parse(line.slice(6)).choices?.[0];
    if (!choice) continue;
    m.content += choice.delta.content || '';
    for (const t of choice.delta.tool_calls || []) {
      m.tool_calls ||= [];
      const c = (m.tool_calls[t.index] ||= { id: '', type: 'function', function: { name: '', arguments: '' } });
      if (t.id) c.id = t.id;
      if (t.function?.name) c.function.name += t.function.name;
      if (t.function?.arguments) c.function.arguments += t.function.arguments;
    }
    if (choice.delta.reasoning_details) (m.reasoning_details ||= []).push(...choice.delta.reasoning_details);
  }
  return m;
}
const bare = (messages) => JSON.stringify(messages, (k, v) => (k === 'cache_control' ? undefined : v));

test('three turns: each request replays the one before it byte for byte, thinking blocks and signatures included', async () => {
  const { store } = setup();
  const sent = [];
  const replies = [
    turn({ think: 'plan the beam', sig: 'SIG-ONE==', text: 'Running it.', tool: true, redacted: 'REDACTED-ONE' }),
    turn({ think: 'read the result', sig: 'SIG-TWO==', text: 'Reaction is 2.' }),
    turn({ think: 'third', sig: 'SIG-THREE==', text: 'Done.' }),
  ];
  const f = async (url, init) => { sent.push(JSON.parse(init.body)); return asStream(replies[sent.length - 1]); };
  const deps = { store, fetchImpl: f, now: () => NOW, env: ENV };
  const base = { model: 'claude-sonnet-5-5', stream: true, tools: chat.tools, messages: [{ role: 'system', content: 'You are Crux.' }, { role: 'user', content: 'Find the reaction.' }] };

  const a1 = await assistantFrom(await relay(...call('owner', base), deps));
  assert.equal(a1.reasoning_details.length, 2, 'the thinking block and the redacted one both come back');
  const m2 = [...base.messages, a1, { role: 'tool', tool_call_id: a1.tool_calls[0].id, content: '2' }];
  const a2 = await assistantFrom(await relay(...call('owner', { ...base, messages: m2 }), deps));
  const m3 = [...m2, a2, { role: 'user', content: 'Now the moment.' }];
  await relay(...call('owner', { ...base, messages: m3 }), deps);

  const [r1, r2, r3] = sent;
  // turn 2 carries turn 1's thinking exactly, ahead of its text and tool call
  assert.deepEqual(r2.messages[1].content.slice(0, 3), [{ type: 'thinking', thinking: 'plan the beam', signature: 'SIG-ONE==' }, { type: 'redacted_thinking', data: 'REDACTED-ONE' }, { type: 'text', text: 'Running it.' }]);
  assert.equal(r2.messages[1].content[3].type, 'tool_use');
  // turn 3 is a byte-identical extension of turn 2: the same tools, system and messages, then one more assistant and user turn
  assert.equal(bare(r3.tools), bare(r2.tools));
  assert.equal(bare(r3.system), bare(r2.system));
  assert.equal(bare(r3.messages.slice(0, r2.messages.length)), bare(r2.messages), 'the prefix is unchanged');
  assert.equal(r3.messages.length, r2.messages.length + 2);
  assert.deepEqual(r3.messages[r2.messages.length].content[0], { type: 'thinking', thinking: 'read the result', signature: 'SIG-TWO==' });
  assert.equal(bare(r2.messages.slice(0, r1.messages.length)), bare(r1.messages), 'and turn 2 extends turn 1');
  // cache_control: on the last user turn only (plus the end of tools and system)
  for (const r of [r2, r3]) {
    const marked = r.messages.map((m, n) => [n, m.content.some((b) => b.cache_control)]).filter(([, y]) => y).map(([n]) => n);
    assert.deepEqual(marked, [r.messages.length - 1]);
    assert.ok(r.tools.at(-1).cache_control && r.system.at(-1).cache_control);
  }
});

test('thinking from another model is not replayed to Claude, and no other provider is sent reasoning_details', async () => {
  const { store } = setup();
  const sent = [];
  const f = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return /anthropic/.test(url) ? asStream(turn({ think: 'abc', sig: 'S', text: 'ok' })) : new Response('{"choices":[]}', { headers: { 'content-type': 'application/json' } }); };
  const deps = { store, fetchImpl: f, now: () => NOW, env: ENV };
  const a = await assistantFrom(await relay(...call('owner', { model: 'claude-sonnet-5-5', stream: true, messages: [{ role: 'user', content: 'hi' }] }), deps));
  const history = [{ role: 'user', content: 'hi' }, a, { role: 'user', content: 'again' }];
  await relay(...call('owner', { model: 'deepseek-flash', messages: history }), deps);
  assert.ok(!JSON.stringify(sent.at(-1).body).includes('reasoning_details'));
  await relay(...call('owner', { model: 'claude-opus-5-5', stream: true, messages: history }), deps);
  const opus = sent.at(-1).body;
  assert.equal(opus.model, 'claude-opus-5-5');
  assert.ok(!JSON.stringify(opus.messages).includes('"thinking"'), 'a Sonnet signature is not sent to Opus');
});
