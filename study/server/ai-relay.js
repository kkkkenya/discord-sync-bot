// Hosted models for the Crux desktop app (owner, 2026-11-12): students need no API key of their own.
// The desktop asks for a relay key with its Crux session (GET /api/ai/token), then talks to an OpenAI-compatible
// endpoint here: GET /api/ai/v1/models, POST /api/ai/v1/chat/completions, GET /api/ai/usage.
// Each request is checked against the student's plan and daily allowance, then forwarded with the Hub's own key.
//
// Plans (lib/plan-names.js): DeepSeek Flash is the first model on every plan (owner, 2026-11-20, Track H1), Gemini
// the second. Imai (trial) and Gacrux use them on low effort, Mimosa up to medium (GLM too when it is back), Acrux
// (and the owner) get every model on any effort. A paused model a saved session still names goes to the fallback.
import { createHash } from 'node:crypto';
import { db } from '../../lib/db.js';
import { sign, verify } from '../../lib/session.js';
import { nairobiDay } from './plan.js';
import { becauseOf, classify, logAiError } from './ai-errors.js';
import { compatPayload, fold, foldStream, GEMINI_CHAIN, GEMINI_MAIN, GEMINI_OLD, unfold } from './gemini-compat.js';
import { ANTHROPIC_URL, ANTHROPIC_VERSION, messageToOpenAI, streamToOpenAI, toMessages } from './anthropic-compat.js';
import { capsFrom, CAP_SAY, holdSpend, record } from './ledger.js';
import { count } from './usage.js';
import { claudeUsage, costOf, openaiUsage, pricePerM } from './prices.js';

const UPSTREAM = {
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', key: 'GEMINI_API_KEY' },
  deepseek: { url: 'https://api.deepseek.com/chat/completions', key: 'DEEPSEEK_API_KEY' },
  glm: { url: 'https://api.z.ai/api/paas/v4/chat/completions', key: 'GLM_API_KEY' },
  // Paid (unit `cost`): Claude on its own Messages API (anthropic-compat.js), OpenAI on chat completions.
  anthropic: { url: ANTHROPIC_URL, key: 'ANTHROPIC_API_KEY', headers: (key) => ({ 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION, 'Content-Type': 'application/json' }) },
  openai: { url: 'https://api.openai.com/v1/chat/completions', key: 'OPENAI_API_KEY' },
};
// What students see in the model picker. context/maxTokens are what the desktop budgets with.
export const MODELS = {
  'deepseek-flash': { provider: 'deepseek', name: 'DeepSeek Flash', context: 131072, maxTokens: 32768, image: false, reasoning: true },
  // Gemini 4 Hydrogen since 2026-11-26 (owner); a session that still names gemini-3.8-flash gets it (GEMINI_OLD)
  [GEMINI_MAIN]: { provider: 'gemini', name: 'Gemini 4 Hydrogen', context: 1048576, maxTokens: 65536, image: true, reasoning: true },
  'deepseek-v4-pro': { provider: 'deepseek', name: 'DeepSeek V4 Pro', context: 131072, maxTokens: 32768, image: false, reasoning: true },
  // GLM is paused (owner, 2026-11-18: the z.ai account has no credit; DeepSeek carries on). Remove `off` to bring it back.
  'glm-5.3-flash': { provider: 'glm', name: 'GLM 5.3 Flash', context: 200000, maxTokens: 32768, image: false, reasoning: true, off: true },
  'glm-5.3': { provider: 'glm', name: 'GLM 5.3', context: 200000, maxTokens: 32768, image: false, reasoning: true, off: true },
  // Paid models (unit `cost`, owner plans only so far). Offered only when the provider's key and CRUX_MONTHLY_USD_CAP are
  // set, never used as a fallback, and every call goes in the money ledger (ledger.js). Prices: prices.js.
  'claude-opus-5-5': { provider: 'anthropic', name: 'Claude Opus 5.5', context: 200000, maxTokens: 32768, image: true, reasoning: true, paid: true },
  'claude-sonnet-5-5': { provider: 'anthropic', name: 'Claude Sonnet 5.5', context: 200000, maxTokens: 32768, image: true, reasoning: true, paid: true },
  'claude-haiku-5-5': { provider: 'anthropic', name: 'Claude Haiku 5.5', context: 200000, maxTokens: 32768, image: true, reasoning: false, paid: true },
  // OpenAI context sizes are guesses: check before launch (with the prices).
  'gpt-6.2-sol': { provider: 'openai', name: 'GPT 6.2 Sol', context: 256000, maxTokens: 32768, image: true, reasoning: true, paid: true },
  'gpt-6-luna': { provider: 'openai', name: 'GPT 6 Luna', context: 128000, maxTokens: 16384, image: true, reasoning: false, paid: true },
};
const FIRST = 'deepseek-flash';
const ENTRY = [FIRST, GEMINI_MAIN];
export const PLANS = {
  trial: { models: ENTRY, fallback: FIRST, effort: 'low', perDay: 15 },
  basic: { models: ENTRY, fallback: FIRST, effort: 'low', perDay: 15 },
  premium: { models: [...ENTRY, 'glm-5.3-flash'], fallback: FIRST, effort: 'medium', perDay: 40 },
  vvip: { models: Object.keys(MODELS), fallback: FIRST, effort: null, perDay: 80, cheap: 'claude-haiku-5-5' },
  owner: { models: Object.keys(MODELS), fallback: FIRST, effort: null, perDay: 100000, unlimited: true, cheap: 'claude-haiku-5-5' },
};
// `cheap` = where background calls go (figure maker, PDF reader, compaction); a plan without it uses its fallback.
/** Pure: the model a plan runs in place of a paused one: its fallback, else its first live model. */
export const liveFirst = (plan) => (plan.fallback && !MODELS[plan.fallback]?.off ? plan.fallback : plan.models.find((id) => !MODELS[id].off));
const TOKEN_HOURS = 12;
export const BUSY_MARK = '[crux:gemini-busy]'; // Harness 0.7.0 and older look for it; since H3 the relay switches models itself
const EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'max'];

const fail = (message, status, code, extra = {}, headers = {}) => Response.json({ error: { message, type: code || 'crux_relay', code: code || null, ...extra } }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

/** A relay key for a signed-in student: their id and plan, for 12 hours. */
export const aiToken = (user, now = Date.now()) => ({ token: sign({ kind: 'ai', id: user.id, tier: user.tier, exp: now + TOKEN_HOURS * 3600e3 }), exp: now + TOKEN_HOURS * 3600e3, tier: user.tier });

/** Pure: the effort word each provider accepts. DeepSeek takes none; Gemini low, medium or high; GLM low, high or max
 * (it refuses medium: "use low, high, or max", 2026-11-18). A plan's effort is a ceiling, so medium becomes low on GLM. */
export function providerEffort(provider, effort) {
  if (!effort || provider === 'deepseek') return null;
  if (provider === 'glm') return effort === 'max' ? 'max' : effort === 'high' ? 'high' : 'low';
  return effort === 'max' ? 'high' : effort === 'minimal' ? 'low' : effort;
}

/** Pure: the effort a plan allows, given the one asked for. null = leave as asked. */
export function effortFor(plan, asked) {
  if (!plan.effort) return asked ?? null;
  if (!asked) return plan.effort;
  return EFFORT_ORDER.indexOf(asked) > EFFORT_ORDER.indexOf(plan.effort) ? plan.effort : asked;
}

/** Pure: the models list a plan sees, OpenAI style plus the details the desktop budgets with. */
export function modelsFor(tier, env = process.env) {
  const plan = PLANS[tier];
  if (!plan) return [];
  return plan.models.filter((id) => !MODELS[id].off && available(id, env)).map((id) => ({ id, object: 'model', owned_by: 'crux', name: MODELS[id].name, context_length: MODELS[id].context, max_tokens: MODELS[id].maxTokens, image: MODELS[id].image, reasoning: MODELS[id].reasoning, ...(pricePerM(id) && { price: pricePerM(id) }) }));
}

/** Pure: can this model be called? A paid one needs its provider's key and a monthly cap (no cap, no paid spend). */
export const available = (id, env) => !MODELS[id].paid || Boolean(env[UPSTREAM[MODELS[id].provider].key] && capsFrom(env).monthly > 0);

/** Pure: the model a background call goes to, or the asked one when the plan has no cheap model here or the call
 * carries an image the cheap model cannot see. */
export function cheapFor(plan, asked, body, env) {
  const cheap = plan.cheap || plan.fallback;
  if (!cheap || cheap === asked || !plan.models.includes(cheap) || MODELS[cheap].off || !available(cheap, env) || !env[UPSTREAM[MODELS[cheap].provider].key]) return asked;
  const sees = (body.messages || []).some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url'));
  return sees && !MODELS[cheap].image ? asked : cheap;
}

const usageRow = async (store, userId, day) => (await store.select('crux_ai_usage', `user_id=eq.${encodeURIComponent(userId)}&day=eq.${day}&select=answers,gemini_failed_at`))[0] || { answers: 0, gemini_failed_at: null };
const saveUsage = (store, userId, day, patch) => store.upsert('crux_ai_usage', [{ user_id: userId, day, ...patch }], 'user_id,day');
// Background calls (figure maker, PDF reader, compaction) have their own daily cap: this many per answer of the plan.
export const BACKGROUND_PER_ANSWER = 4;
// The app says which calls are background, so they are only worth a short answer: otherwise the header turns the
// background allowance into four more full answers each (audit M3). The owner is not held to it.
export const BACKGROUND_MAX_TOKENS = 8192;
export const PAID_PER_MINUTE = 30; // paid calls one student can start in a minute, counted across instances
/** Atomic count in the database (supabase/crux.sql crux_ai_take): one more answer or background call, or null when the
 * cap is reached. A read-then-write would let parallel calls share one count. `kind`: 'answers' | 'background'. */
async function take(store, userId, day, kind, cap) {
  const n = await store.rpc('crux_ai_take', { p_user: userId, p_day: day, p_kind: kind, p_cap: cap });
  return typeof n === 'number' ? n : null;
}
const giveBack = (store, userId, day, kind) => store.rpc('crux_ai_give_back', { p_user: userId, p_day: day, p_kind: kind }).catch((e) => console.error('crux_ai_give_back:', e.message));

/** One background call for a feature that is not a model turn (the tutor's photo and scan reader): the same atomic
 * count and cap the relay uses. false when today's cap is used up. giveBackBackground returns it when the read failed. */
export async function takeBackground(who, { store = db, now = () => Date.now() } = {}) {
  const plan = PLANS[who.tier];
  if (!plan) return false;
  return (await take(store, who.id, nairobiDay(new Date(now())), 'background', plan.perDay * BACKGROUND_PER_ANSWER)) !== null;
}
export const giveBackBackground = (who, { store = db, now = () => Date.now() } = {}) => giveBack(store, who.id, nairobiDay(new Date(now())), 'background');

/** What a student has left of today's answers (the same count the relay keeps). */
export async function answersLeft(who, { store = db, now = () => Date.now() } = {}) {
  const plan = PLANS[who.tier];
  if (!plan) return 0;
  if (plan.unlimited) return null;
  const usage = await usageRow(store, who.id, nairobiDay(new Date(now())));
  return Math.max(0, plan.perDay - usage.answers);
}

function caller(request) {
  const auth = request.headers.get('authorization') || '';
  const data = verify(auth.replace(/^Bearer\s+/i, ''));
  return data?.kind === 'ai' && PLANS[data.tier] ? data : null;
}

/** /api/ai/v1/* and /api/ai/usage. deps: { store, fetch, now } for tests. */
export async function relay(request, path, { store = db, fetchImpl = fetch, now = () => Date.now(), env = process.env } = {}) {
  const who = caller(request);
  if (!who) return fail('Sign in to Crux again in the desktop app.', 401, 'signed_out');
  const plan = PLANS[who.tier];
  const day = nairobiDay(new Date(now()));

  if (path === '/api/ai/v1/models') return Response.json({ object: 'list', data: modelsFor(who.tier, env) }, { headers: { 'Cache-Control': 'no-store' } });
  let usage;
  try { usage = await usageRow(store, who.id, day); } catch { return fail('Hosted models are not set up yet. Ask the Hub admin.', 503, 'not_ready'); }
  if (path === '/api/ai/usage') return Response.json({ tier: who.tier, answers: usage.answers, perDay: plan.perDay, left: Math.max(0, plan.perDay - usage.answers), day });
  if (path !== '/api/ai/v1/chat/completions' || request.method !== 'POST') return fail('No such endpoint.', 404, 'not_found');

  let body;
  try { body = await request.json(); } catch { return fail('That request was not valid JSON.', 400, 'bad_request'); }
  const purpose = request.headers.get('x-crux-purpose') === 'background' ? 'background' : 'answer';
  return relayCall({ user: who, body, purpose, usage }, { store, fetchImpl, now, env });
}

/** The relay's core without the HTTP and token parts (fixplan-j D7). purpose: 'answer' counts one answer and is refused
 * at the daily limit; 'step' (a later call of the same tutor turn) counts nothing, is not refused by the limit and keeps
 * the model it was given; 'background' (figure maker, PDF reader, compaction) goes to the plan's cheap model and counts
 * nothing. `usage` may be passed when the caller has already read it. */
export async function relayCall({ user: who, body, purpose = 'answer', signal, usage }, { store = db, fetchImpl = fetch, now = () => Date.now(), env = process.env } = {}) {
  const plan = PLANS[who.tier];
  if (!plan) return fail('Sign in to Crux again in the desktop app.', 401, 'signed_out');
  const day = nairobiDay(new Date(now()));
  if (!usage) {
    try { usage = await usageRow(store, who.id, day); } catch { return fail('Hosted models are not set up yet. Ask the Hub admin.', 503, 'not_ready'); }
  }
  let model = String(body?.model || '');
  if (GEMINI_OLD[model]) model = GEMINI_OLD[model];
  // a paused model (GLM) that a saved session still names goes to the plan's first live model, not to an error
  if (MODELS[model]?.off) model = liveFirst(plan) || model;
  // Background work (figure maker, PDF reader, compaction) isn't a student's answer: it goes to the plan's cheap model
  // and skips the daily count, but the ledger still sees it.
  const background = purpose === 'background';
  const counted = purpose === 'answer';
  if (background && MODELS[model]) model = cheapFor(plan, model, body, env);
  if (!plan.models.includes(model)) return fail(`${model || 'That model'} isn't part of your plan. Pick another model in the list.`, 403, 'model_not_in_plan');
  if (counted && usage.answers >= plan.perDay) { const c = classify({ kind: 'daily_limit', perDay: plan.perDay }); return fail(c.say, c.status, c.code, { action: c.action }); }
  // With the database function (production), the count is taken atomically before any model is asked and given back
  // if every model fails. Test stores without rpc keep the read-then-write count after a success.
  const atomic = typeof store.rpc === 'function' && (counted || background);
  let taken = null;
  if (atomic) {
    const kind = counted ? 'answers' : 'background';
    const cap = counted ? plan.perDay : plan.perDay * BACKGROUND_PER_ANSWER;
    try { taken = await take(store, who.id, day, kind, cap); } catch (e) { console.error('crux_ai_take:', e.message); return fail('Hosted models are not set up yet. Ask the Hub admin.', 503, 'not_ready'); }
    if (taken === null) {
      if (counted) { const c = classify({ kind: 'daily_limit', perDay: plan.perDay }); return fail(c.say, c.status, c.code, { action: c.action }); }
      return fail("Today's background work on your plan is used up. It resets at midnight, Nairobi time.", 429, 'background_limit', { action: 'wait' });
    }
  }
  // the most one answer from this model may be
  const outTokens = (spec) => {
    const most = background && !plan.unlimited ? Math.min(spec.maxTokens, BACKGROUND_MAX_TOKENS) : spec.maxTokens;
    return Math.min(Number(body.max_tokens) || most, most);
  };
  const failed = (response) => { if (atomic && taken !== null) giveBack(store, who.id, day, counted ? 'answers' : 'background'); return response; };

  // Track H3: the asked model, then (when it fails for a reason that isn't the student's) the plan's next live
  // models, in plan order, that have a key here. Gemini also tries its lighter model (its own quota) first.
  // Paid models are never a fallback: a failure moves to a free model, so money is only spent on what was picked.
  const order = [model, ...plan.models.filter((id) => id !== model && !MODELS[id].off && !MODELS[id].paid)].filter((id) => env[UPSTREAM[MODELS[id].provider].key] && available(id, env));
  if (!order.length || order[0] !== model) return failed(fail('This model is not set up on Crux yet. Pick another model in the list.', 503, 'not_ready', { action: 'switch' }));
  let release = () => {};
  if (MODELS[model].paid) {
    let held;
    try {
      // what this call could cost at most: the input as sent, and every output token it may use
      const worst = costOf(model, { fresh: Math.ceil(JSON.stringify(body.messages || []).length / 4), write5m: 0, write1h: 0, read: 0, out: outTokens(MODELS[model]) });
      if (!(await count(who.id, `paid-${new Date(now()).toISOString().slice(11, 16)}`, PAID_PER_MINUTE)).ok) return failed(fail('Too many requests at once. Wait a minute and try again.', 429, 'rate_limit', { action: 'wait', wait_seconds: 60 }, { 'Retry-After': '60' }));
      held = await holdSpend(store, who.id, day, env, worst);
    } catch (e) { console.error('crux_ai_spend:', e.message); return failed(fail('This model is not set up on Crux yet. Pick another model in the list.', 503, 'not_ready', { action: 'switch' })); }
    if (held.why) return failed(plainAnswer(CAP_SAY[held.why], model, body.stream));
    release = held.release;
  }
  const ttl = env.CRUX_CLAUDE_CACHE_TTL === '1h' ? '1h' : '5m';
  const effort = effortFor(plan, body.reasoning_effort);
  let first = null; // what went wrong with the asked model, for the note
  let last = null;
  for (const id of order) {
    const spec = MODELS[id];
    const up = UPSTREAM[spec.provider];
    const out = { ...body, model: id, max_tokens: outTokens(spec) };
    delete out.max_completion_tokens;
    delete out.n; // one answer a call
    let sent = spec.reasoning === false ? null : providerEffort(spec.provider, effort);
    if (spec.provider === 'anthropic' && !['low', 'medium', 'high'].includes(sent)) sent = null;
    if (sent && spec.provider !== 'anthropic') out.reasoning_effort = sent; else delete out.reasoning_effort;
    // reasoning_details carries Claude's thinking blocks (anthropic-compat.js): only Claude reads them
    if (spec.provider !== 'anthropic') out.messages = (out.messages || []).map((m) => (m && 'reasoning_details' in m ? (({ reasoning_details, ...rest }) => rest)(m) : m));
    if (!spec.image) out.messages = (out.messages || []).map((m) => (Array.isArray(m.content) ? { ...m, content: m.content.filter((p) => p.type !== 'image_url') } : m));
    const gemini = spec.provider === 'gemini';
    // Gemini: Hydrogen, then 3.8 Flash and 3.5 Flash Lite (each its own quota) while it is busy, quietly
    for (const upstreamId of gemini ? GEMINI_CHAIN : [id]) {
      const unfolded = { ...out, model: upstreamId, messages: unfold(out.messages, upstreamId, false) };
      let payload;
      if (gemini) payload = compatPayload(out, upstreamId);
      else if (spec.provider === 'anthropic') payload = toMessages(unfolded, { model: upstreamId, maxTokens: out.max_tokens, ttl, effort: sent });
      else if (spec.provider === 'openai') payload = openaiPayload(unfolded, who.id);
      else payload = unfolded;
      if (spec.provider === 'deepseek') payload.messages = withReasoning(payload.messages);
      const got = await call(fetchImpl, up.url, up.headers ? up.headers(env[up.key]) : { Authorization: `Bearer ${env[up.key]}`, 'Content-Type': 'application/json' }, payload, 60e3, signal);
      if (got.ok) {
        if (id !== model) release(); // a free model answered: nothing to hold
        if (counted && !atomic) await saveUsage(store, who.id, day, { answers: usage.answers + 1, gemini_failed_at: usage.gemini_failed_at }).catch((e) => console.error('crux_ai_usage:', e.message));
        const left = Math.max(0, plan.perDay - (counted && atomic ? taken : usage.answers + (counted ? 1 : 0)));
        const headers = { 'Content-Type': got.r.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store', 'X-Crux-Answers-Left': String(left), 'X-Crux-Model': id };
        if (first && id !== model) headers['X-Crux-Note'] = `${MODELS[model].name} ${becauseOf(first.code)}, so ${spec.name} answered.`;
        // the ledger: what this call cost, written when its usage is known (the end of a stream)
        const bill = spec.paid ? async (u) => {
          const usd = costOf(id, spec.provider === 'anthropic' ? claudeUsage(u, ttl) : openaiUsage(u));
          await record(store, who.id, day, usd, background).catch((e) => console.error('crux_ai_spend:', e.message));
          release();
        } : null;
        if (spec.provider === 'anthropic') {
          if (body.stream) return new Response(streamToOpenAI(got.r.body, { model: id, onUsage: bill }), { status: 200, headers: { ...headers, 'Content-Type': 'text/event-stream' } });
          const msg = await got.r.json().catch(() => null);
          if (!msg) { last = classify({ kind: 'bad_json' }); break; }
          await bill?.(msg.usage);
          return new Response(JSON.stringify(messageToOpenAI(msg, id)), { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
        }
        return new Response(await answer(got.r, body.stream, gemini && upstreamId, spec.provider === 'openai' ? bill : null), { status: 200, headers });
      }
      last = classify(got.err, { model: spec.name });
      logAiError(`ai relay ${upstreamId}`, `${got.err.status || got.err.kind} ${got.err.text || ''}`, env);
      if (!first) first = last;
      if (!['busy', 'timeout', 'down'].includes(last.code)) break; // the lighter Gemini only helps when Gemini is busy
    }
    if (!last.switch) break; // the student's doing (too long, refused): another model won't help
  }
  release();
  return failed(fail(last.say, last.status, last.code, { action: last.action, ...(last.waitSeconds != null && { wait_seconds: last.waitSeconds }) }, last.waitSeconds != null ? { 'Retry-After': String(last.waitSeconds) } : {}));
}

/** Pure: DeepSeek's thinking mode refuses an assistant tool-call turn without reasoning_content ("must be passed back",
 * 400), which is every turn another model made (a session that moved from Gemini). An empty one is accepted. */
export const withReasoning = (messages) => (messages || []).map((m) => (m?.role === 'assistant' && m.tool_calls?.length && typeof m.reasoning_content !== 'string' ? { ...m, reasoning_content: '' } : m));

/** One upstream call: { ok, r } or { ok: false, err } in the shape classify() reads. Waits up to a minute for the
 * reply to start (the answer itself may stream for longer). */
async function call(fetchImpl, url, headers, payload, waitMs = 60e3, outer = null) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), waitMs);
  if (outer) { if (outer.aborted) ctrl.abort(); else outer.addEventListener('abort', () => ctrl.abort(), { once: true }); }
  try {
    const r = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(payload), signal: ctrl.signal });
    if (r.ok) return { ok: true, r };
    return { ok: false, err: { status: r.status, text: (await r.text().catch(() => '')).slice(0, 2000), retryAfter: r.headers.get('retry-after') } };
  } catch (e) {
    return { ok: false, err: { kind: ctrl.signal.aborted ? 'timeout' : 'network', text: e?.message || '' } };
  } finally { clearTimeout(timer); }
}

/** The reply body for the desktop: Gemini's tool-call signatures folded into the ids (gemini-compat.js), then guarded. */
async function answer(r, streamed, geminiModel, onUsage = null) {
  const sse = /event-stream/.test(r.headers.get('content-type') || '');
  if (onUsage && r.body) { // OpenAI: the usage rides in the reply (the last chunk of a stream)
    if (streamed && sse) return guard(tapUsage(r.body, onUsage), true);
    const text = await r.text();
    try { await onUsage(JSON.parse(text).usage); } catch { /* unreadable: the answer still goes out */ }
    return text;
  }
  if (!geminiModel || !r.body) return guard(r.body, streamed && sse);
  if (sse) return guard(foldStream(r.body, geminiModel), streamed);
  const text = await r.text();
  try { return JSON.stringify(fold(JSON.parse(text), geminiModel)); } catch { return text; }
}

/** A streamed answer that breaks off mid-reply ends with an OpenAI-style error chunk (the desktop's client throws it
 * as an error with the plain sentence), instead of stopping silently. */
function guard(body, streamed) {
  if (!streamed || !body) return body;
  const reader = body.getReader();
  const cut = classify({ kind: 'cut' });
  let over = false; // the reader finished, or the client stopped reading: nothing more to send
  return new ReadableStream({
    async pull(c) {
      let got;
      try { got = await reader.read(); } catch (e) {
        if (over) return;
        logAiError('ai relay stream', e);
        over = true;
        try {
          c.enqueue(new TextEncoder().encode(`\n\ndata: ${JSON.stringify({ error: { message: cut.say, code: cut.code, type: 'crux_relay' } })}\n\n`));
          c.close();
        } catch { /* the client already left */ }
        return;
      }
      if (over) return;
      try {
        if (got.done) { over = true; c.close(); } else c.enqueue(got.value);
      } catch { over = true; } // the client stopped reading (a tutor turn aborted, a phone that left): not a broken stream
    },
    cancel(reason) { over = true; return reader.cancel(reason); },
  });
}

/** Pure: the OpenAI request for a paid OpenAI model. prompt_cache_key keeps one chat's turns on one cache: the app's own
 * key if it sends one, else a hash of the student and the chat's first system and user messages. */
export function openaiPayload(body, userId) {
  const out = { ...body };
  if (out.max_tokens != null) { out.max_completion_tokens = out.max_tokens; delete out.max_tokens; }
  const text = (m) => (typeof m?.content === 'string' ? m.content : JSON.stringify(m?.content ?? ''));
  const first = (role) => (out.messages || []).find((m) => m.role === role);
  out.prompt_cache_key = typeof body.prompt_cache_key === 'string' && body.prompt_cache_key ? body.prompt_cache_key : `crux-${createHash('sha256').update([userId, text(first('system')), text(first('user'))].join('\u0000')).digest('hex').slice(0, 24)}`;
  if (out.stream) out.stream_options = { ...out.stream_options, include_usage: true };
  return out;
}

/** A stream passed through untouched; the last `usage` it carries goes to onUsage when it ends. */
function tapUsage(body, onUsage) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let tail = '';
  let usage = null;
  const scan = (final) => {
    const lines = tail.split('\n');
    tail = final ? '' : lines.pop();
    for (const l of lines) {
      if (!l.startsWith('data:') || !l.includes('"usage"')) continue;
      try { const u = JSON.parse(l.slice(5)).usage; if (u) usage = u; } catch { /* a partial line */ }
    }
  };
  return new ReadableStream({
    async pull(c) {
      const { done, value } = await reader.read();
      if (done) {
        scan(true);
        try { await onUsage(usage); } catch { /* the ledger must not break the answer */ }
        c.close();
        return;
      }
      tail += dec.decode(value, { stream: true });
      scan(false);
      c.enqueue(value);
    },
    cancel(reason) { return reader.cancel(reason); },
  });
}

/** A fixed reply as a chat completion (or its SSE form): what the student sees at a money cap, with no model called. */
function plainAnswer(text, model, streamed) {
  const id = 'crux-capped';
  const created = Math.floor(Date.now() / 1000);
  const headers = { 'Cache-Control': 'no-store', 'X-Crux-Model': model, 'X-Crux-Capped': '1' };
  if (!streamed) return Response.json({ id, object: 'chat.completion', created, model, choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } }, { headers });
  const chunk = (delta, finish_reason = null) => `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
  return new Response(`${chunk({ role: 'assistant', content: text })}${chunk({}, 'stop')}data: [DONE]\n\n`, { status: 200, headers: { ...headers, 'Content-Type': 'text/event-stream' } });
}
