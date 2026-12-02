// Claude through the relay (BUILD.md unit `cost`). The desktop app speaks OpenAI chat to the relay; for Claude models
// the relay talks to Anthropic's Messages API itself, because only that API has prompt caching with cache_control.
// Shapes below are from Anthropic's API docs (raw HTTP): POST /v1/messages with x-api-key and anthropic-version;
// system as text blocks, tools with input_schema, tool_use / tool_result blocks, cache_control {type:'ephemeral', ttl?},
// stream events message_start, content_block_start/delta/stop, message_delta, message_stop, error, and usage fields
// input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens.
//
// Rules that come from the docs for the 5.5 models:
// - temperature, top_p and top_k are rejected on version 2026-10-21: never sent.
// - budget_tokens is rejected: never sent. thinking is {type:'adaptive'} only when the relay asks for reasoning.
//   With none asked, Sonnet gets {type:'between_tools'} and Haiku {type:'disabled'} (both think by default); Opus
//   cannot be turned off, so it gets no field.
// - a forced tool_choice is a 400: 'required' and a named function are dropped (the model then picks freely).
// - the 5.5 models keep prior-turn thinking blocks in the prompt (preserved thinking), and the cache key is the exact
//   prompt bytes, so the history must replay with every thinking / redacted_thinking block, signature included. The
//   app's pi-ai parser keeps `reasoning_details` entries it is streamed and sends them back on that assistant message
//   unchanged, so each block rides there as one `reasoning.encrypted` entry (opaque, never merged with its neighbours)
//   whose data is the block's JSON plus the model that made it. A block from another model is dropped on replay
//   (signatures are bound to the model). Limit: OpenAI chat cannot say where a thinking block sat among text and
//   tool_use blocks, so replayed thinking goes first, which is where the API puts it.
import { classify } from './ai-errors.js';
import { claudeUsage } from './prices.js';

export const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
export const ANTHROPIC_VERSION = '2026-10-21';

const cache = (ttl) => ({ type: 'ephemeral', ...(ttl === '1h' ? { ttl: '1h' } : {}) });
/** Pure: a tool-call id Anthropic accepts ([A-Za-z0-9_-]); the same function on the call and on its result. */
export const toolId = (id) => String(id ?? '').replace(/[^A-Za-z0-9_-]/g, '_') || 'call';

function imageBlock(url) {
  const data = /^data:([^;,]+);base64,(.*)$/s.exec(url || '');
  return data ? { type: 'image', source: { type: 'base64', media_type: data[1], data: data[2] } } : { type: 'image', source: { type: 'url', url } };
}

/** Pure: OpenAI content (string or parts) as Messages content blocks. Empty text is dropped (it is a 400). */
function blocks(content) {
  if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
  const out = [];
  for (const p of Array.isArray(content) ? content : []) {
    if (p?.type === 'text' && p.text) out.push({ type: 'text', text: p.text });
    else if (p?.type === 'image_url' && p.image_url?.url) out.push(imageBlock(p.image_url.url));
  }
  return out;
}

export const THINKING_FORMAT = 'crux-claude/1';

/** Pure: a thinking or redacted_thinking block as the reasoning_details entry that carries it. */
export const thinkingDetail = (block, model) => ({ type: 'reasoning.encrypted', format: THINKING_FORMAT, data: JSON.stringify({ model, block: block.type === 'redacted_thinking' ? { type: 'redacted_thinking', data: block.data } : { type: 'thinking', thinking: block.thinking ?? '', signature: block.signature ?? '' } }) });

/** Pure: the thinking blocks an assistant message carries for `model`, from its reasoning_details. */
export function thinkingBlocks(details, model) {
  const out = [];
  for (const d of Array.isArray(details) ? details : []) {
    if (d?.format !== THINKING_FORMAT || typeof d.data !== 'string') continue;
    try { const v = JSON.parse(d.data); if (v?.model === model && v.block) out.push(v.block); } catch { /* not ours */ }
  }
  return out;
}

const parseArgs = (s) => { try { const v = typeof s === 'string' ? JSON.parse(s || '{}') : s; return v && typeof v === 'object' ? v : {}; } catch { return {}; } };

/** Pure: the thinking fields for a model, given the effort the relay allows (low, medium or high) or null. */
export function thinkingFields(model, effort) {
  if (effort) return { thinking: { type: 'adaptive' }, output_config: { effort } };
  if (/sonnet/.test(model)) return { thinking: { type: 'between_tools' } };
  if (/haiku/.test(model)) return { thinking: { type: 'disabled' } };
  return {};
}

/** Pure: an OpenAI chat completions request as a Messages request. opts: { model, maxTokens, ttl ('5m'|'1h'), effort }. */
export function toMessages(body, { model, maxTokens, ttl = '5m', effort = null } = {}) {
  const mark = cache(ttl);
  const system = [];
  const messages = [];
  const push = (role, content) => {
    if (!content.length) return;
    const last = messages.at(-1);
    if (last?.role === role) last.content.push(...content); else messages.push({ role, content });
  };
  for (const m of body.messages || []) {
    if (m.role === 'system' || m.role === 'developer') system.push(...blocks(m.content));
    else if (m.role === 'user') push('user', blocks(m.content));
    else if (m.role === 'assistant') {
      const calls = (m.tool_calls || []).map((c) => ({ type: 'tool_use', id: toolId(c.id), name: c.function?.name, input: parseArgs(c.function?.arguments) }));
      push('assistant', [...thinkingBlocks(m.reasoning_details, model), ...blocks(m.content), ...calls]);
    } else if (m.role === 'tool') {
      const inner = blocks(m.content);
      const content = !inner.length ? '(no output)' : inner.every((b) => b.type === 'text') && typeof m.content === 'string' ? m.content : inner;
      push('user', [{ type: 'tool_result', tool_use_id: toolId(m.tool_call_id), content }]);
    }
  }
  // breakpoint 3: the last block of the last user turn (the prefix up to it is what the next turn reads back)
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  if (lastUser) lastUser.content.at(-1).cache_control = mark;
  // breakpoint 2: the end of the system prompt
  if (system.length) system.at(-1).cache_control = mark;
  const out = { model, max_tokens: maxTokens, stream: !!body.stream, ...(system.length && { system }), messages, ...thinkingFields(model, effort) };
  const named = (Array.isArray(body.tools) ? body.tools : []).filter((t) => t?.function?.name);
  if (named.length) {
    out.tools = named.map((t) => ({ name: t.function.name, description: t.function.description || '', input_schema: t.function.parameters || { type: 'object', properties: {} } }));
    out.tools.at(-1).cache_control = mark; // breakpoint 1: the tools come first in the cached prefix
    if (body.tool_choice === 'auto') out.tool_choice = { type: 'auto' };
    else if (body.tool_choice === 'none') out.tool_choice = { type: 'none' };
  }
  const stop = [].concat(body.stop ?? []).filter(Boolean);
  if (stop.length) out.stop_sequences = stop;
  return out;
}

const FINISH = { end_turn: 'stop', stop_sequence: 'stop', max_tokens: 'length', tool_use: 'tool_calls', refusal: 'content_filter', pause_turn: 'stop' };

/** Pure: Anthropic usage as the OpenAI usage object. prompt_tokens counts the cached parts too, as OpenAI's does;
 * cache_write_tokens is the field the app reads for writes. */
export function openaiUsageOf(u = {}) {
  const read = u.cache_read_input_tokens || 0;
  const write = u.cache_creation_input_tokens || 0;
  const prompt = (u.input_tokens || 0) + read + write;
  const out = u.output_tokens || 0;
  return { prompt_tokens: prompt, completion_tokens: out, total_tokens: prompt + out, prompt_tokens_details: { cached_tokens: read, cache_write_tokens: write } };
}

/** Pure: a non-streamed Messages reply as an OpenAI chat completion. */
export function messageToOpenAI(msg, model) {
  const text = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  const calls = (msg.content || []).filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
  const kept = (msg.content || []).filter((b) => b.type === 'thinking' || b.type === 'redacted_thinking').map((b) => thinkingDetail(b, model));
  return {
    id: msg.id || 'msg', object: 'chat.completion', created: Math.floor(Date.now() / 1000), model,
    choices: [{ index: 0, message: { role: 'assistant', content: text || null, ...(calls.length && { tool_calls: calls }), ...(kept.length && { reasoning_details: kept }) }, finish_reason: FINISH[msg.stop_reason] || 'stop' }],
    usage: openaiUsageOf(msg.usage),
  };
}

const enc = new TextEncoder();
const line = (obj) => enc.encode(`data: ${JSON.stringify(obj)}\n\n`);

/** An Anthropic SSE body as an OpenAI chat.completion.chunk SSE stream. onUsage(usage) runs once at the end (before
 * the stream closes, so a serverless function has not stopped yet) with Anthropic's merged usage object. */
export function streamToOpenAI(body, { model, onUsage } = {}) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let id = 'msg';
  let usage = {};
  let finish = null;
  let tools = 0;
  const held = new Map(); // content block index -> the thinking block being read
  const toolAt = new Map(); // content block index -> tool_calls index
  const created = Math.floor(Date.now() / 1000);
  const chunk = (delta, finish_reason = null) => line({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason }] });
  let done = false;
  const fail = (c, err) => {
    const say = classify({ kind: 'cut' });
    c.enqueue(enc.encode(`\n\ndata: ${JSON.stringify({ error: { message: err ? classify({ status: err.type === 'overloaded_error' ? 529 : 500, text: err.message }, { model: 'Claude' }).say : say.say, code: say.code, type: 'crux_relay' } })}\n\n`));
  };

  /** One event's effect on the output. Returns chunks to send. */
  function handle(ev, c) {
    switch (ev.type) {
      case 'message_start':
        id = ev.message?.id || id;
        usage = { ...ev.message?.usage };
        c.enqueue(chunk({ role: 'assistant', content: '' }));
        break;
      case 'content_block_start':
        if (ev.content_block?.type === 'thinking' || ev.content_block?.type === 'redacted_thinking') held.set(ev.index, { ...ev.content_block });
        if (ev.content_block?.type === 'tool_use') {
          toolAt.set(ev.index, tools);
          c.enqueue(chunk({ tool_calls: [{ index: tools++, id: ev.content_block.id, type: 'function', function: { name: ev.content_block.name, arguments: '' } }] }));
        }
        break;
      case 'content_block_delta':
        if (ev.delta?.type === 'text_delta' && ev.delta.text) c.enqueue(chunk({ content: ev.delta.text }));
        else if (ev.delta?.type === 'thinking_delta' && held.has(ev.index)) held.get(ev.index).thinking = (held.get(ev.index).thinking || '') + (ev.delta.thinking || '');
        else if (ev.delta?.type === 'signature_delta' && held.has(ev.index)) held.get(ev.index).signature = ev.delta.signature;
        else if (ev.delta?.type === 'input_json_delta' && toolAt.has(ev.index)) c.enqueue(chunk({ tool_calls: [{ index: toolAt.get(ev.index), function: { arguments: ev.delta.partial_json || '' } }] }));
        break; // thinking_delta, signature_delta and the rest: not for the app
      case 'content_block_stop':
        if (held.has(ev.index)) { c.enqueue(chunk({ reasoning_details: [thinkingDetail(held.get(ev.index), model)] })); held.delete(ev.index); }
        break;
      case 'message_delta':
        if (ev.delta?.stop_reason) finish = ev.delta.stop_reason;
        usage = { ...usage, ...ev.usage };
        break;
      case 'error':
        throw Object.assign(new Error(ev.error?.message || 'error'), { api: ev.error });
      default:
    }
  }

  async function finishUp(c) {
    done = true;
    try { await onUsage?.(usage); } catch { /* the ledger must not break the answer */ }
    c.enqueue(chunk({}, FINISH[finish] || 'stop'));
    c.enqueue(line({ id, object: 'chat.completion.chunk', created, model, choices: [], usage: openaiUsageOf(usage) }));
    c.enqueue(enc.encode('data: [DONE]\n\n'));
    c.close();
  }

  return new ReadableStream({
    async pull(c) {
      if (done) return;
      try {
        for (;;) {
          const { done: end, value } = await reader.read();
          if (end) {
            if (!finish) { // ended without message_delta: cut off
              try { await onUsage?.(usage); } catch { /* ignore */ }
              done = true; fail(c); c.close(); return;
            }
            return finishUp(c);
          }
          buf += dec.decode(value, { stream: true });
          let cut;
          while ((cut = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, cut);
            buf = buf.slice(cut + 2);
            const data = block.split('\n').find((l) => l.startsWith('data:'));
            if (!data) continue;
            let ev;
            try { ev = JSON.parse(data.slice(5)); } catch { continue; }
            handle(ev, c);
            if (ev.type === 'message_stop') return finishUp(c);
          }
          if (c.desiredSize !== null && c.desiredSize <= 0) return; // let the reader catch up
        }
      } catch (e) {
        done = true;
        try { await onUsage?.(usage); } catch { /* ignore */ }
        fail(c, e.api);
        c.close();
      }
    },
    cancel(reason) { return reader.cancel(reason); },
  });
}

/** The usage a ledger needs, from Anthropic's merged usage object. */
export const ledgerUsage = (u, ttl) => claudeUsage(u, ttl);
