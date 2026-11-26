// Gemini, one place (owner, 2026-11-26): which models, and what Gemini's OpenAI-compatible endpoint needs that other
// providers don't. Used by the hosted-models relay (ai-relay.js) and Crux's own calls (ai.js).
//
// Why Gemini failed so often in Crux Harness (tested against the API on 2026-11-26):
// 1. Every tool call Gemini makes carries a thought signature (extra_content.google.thought_signature). The desktop's
//    OpenAI client drops it, so the next turn was refused: "Function call is missing a thought_signature" (400), and
//    the relay moved the student to DeepSeek. The relay now folds the signature into the tool call's id on the way out
//    and unfolds it on the way back in (sigId / unfold below), so no desktop update is needed.
// 2. Gemini 4 refuses frequency_penalty / presence_penalty, a "minimal" thinking level, and a history that ends with
//    the model's own turn. compatPayload() takes those out.
// 3. Gemini 4 Hydrogen is often "experiencing high demand" (503), so each request tries 3.8 Flash and then 3.5 Flash
//    Lite before saying it is busy (GEMINI_CHAIN).

export const GEMINI_MAIN = 'gemini-4-hydrogen'; // ai.google.dev / Vertex docs, GA 12 Nov 2026; on the Hub's key since then
export const GEMINI_CHAIN = [GEMINI_MAIN, 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
// Ids a saved session or setting may still name.
export const GEMINI_OLD = { 'gemini-3.8-flash': GEMINI_MAIN };

/** Pure: the native generateContent thinking config for a model. Gemini 4 thinks on HIGH unless told, and the thinking
 * counts toward maxOutputTokens, so Crux's short structured calls came back cut off. 3.x and older keep their default. */
export const thinkingFor = (model) => (/^gemini-4/.test(model) ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {});

const MARK = '__gsig__';
const DUMMY = 'skip_thought_signature_validator'; // Google's documented value when the real signature isn't available
const b64url = (s) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => { const t = s.replace(/-/g, '+').replace(/_/g, '/'); return t + '='.repeat((4 - (t.length % 4)) % 4); };

/** Pure: a tool call id that carries Gemini's signature and the model that made it. Only [A-Za-z0-9_-]. */
export const sigId = (id, signature, model) => `${id}${MARK}${model}__${b64url(signature)}`;

/** Pure: { id, signature, model } from a tool call id (signature/model null when it carries none). */
export function readId(id) {
  const s = String(id ?? '');
  const at = s.indexOf(MARK);
  if (at < 0) return { id: s, signature: null, model: null };
  const rest = s.slice(at + MARK.length);
  const cut = rest.indexOf('__');
  if (cut < 0) return { id: s.slice(0, at), signature: null, model: null };
  return { id: s.slice(0, at), model: rest.slice(0, cut), signature: unb64url(rest.slice(cut + 2)) };
}

/** Pure: messages for one upstream call. Ids go back to what the provider gave; a Gemini target gets each tool call's
 * signature back (the real one from the same model, Google's placeholder for calls another model made). */
export function unfold(messages, target, isGemini) {
  return (messages || []).map((m) => {
    if (m?.role === 'tool' && m.tool_call_id) return { ...m, tool_call_id: readId(m.tool_call_id).id };
    if (m?.role !== 'assistant' || !Array.isArray(m.tool_calls) || !m.tool_calls.length) return m;
    const read = m.tool_calls.map((c) => readId(c.id));
    const signed = read.some((r) => r.signature && r.model === target);
    const tool_calls = m.tool_calls.map((c, n) => {
      const { extra_content, ...call } = { ...c, id: read[n].id };
      if (!isGemini) return call;
      const r = read[n];
      if (r.signature && r.model === target) return { ...call, extra_content: { google: { thought_signature: r.signature } } };
      // Gemini wants a signature on the first call of a turn; a turn it signed itself needs nothing more
      if (!signed && n === 0) return { ...call, extra_content: { google: { thought_signature: DUMMY } } };
      return call;
    });
    return { ...m, tool_calls };
  });
}

/** Pure: an outgoing Gemini reply (a JSON body or one SSE chunk's JSON) with each tool call's signature folded into its id. */
export function fold(reply, model) {
  for (const choice of reply?.choices || []) {
    const msg = choice.delta || choice.message;
    for (const c of msg?.tool_calls || []) {
      const sig = c.extra_content?.google?.thought_signature;
      if (sig && c.id) { c.id = sigId(c.id, sig, model); delete c.extra_content; }
    }
  }
  return reply;
}

/** A response body stream (SSE) with every data chunk folded. Lines are re-joined as they came. */
export function foldStream(body, model) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  let buf = '';
  const line = (l) => {
    const m = /^data:\s?(.*)$/.exec(l);
    if (!m || m[1].trim() === '[DONE]' || !m[1].includes('thought_signature')) return l;
    try { return `data: ${JSON.stringify(fold(JSON.parse(m[1]), model))}`; } catch { return l; }
  };
  return new ReadableStream({
    async pull(c) {
      for (;;) { // read until a whole line is out (a pull that enqueues nothing is not called again)
        const { done, value } = await reader.read();
        if (done) { if (buf) c.enqueue(enc.encode(line(buf))); c.close(); return; }
        buf += dec.decode(value, { stream: true });
        const parts = buf.split('\n');
        buf = parts.pop();
        if (parts.length) { c.enqueue(enc.encode(parts.map(line).join('\n') + '\n')); return; }
      }
    },
    cancel(reason) { return reader.cancel(reason); },
  });
}

const REFUSED_FIELDS = ['frequency_penalty', 'presence_penalty', 'logit_bias', 'logprobs', 'top_logprobs'];

/** Pure: a chat/completions payload Gemini's OpenAI endpoint takes. */
export function compatPayload(payload, target) {
  const out = { ...payload, model: target, messages: unfold(payload.messages, target, true) };
  for (const k of REFUSED_FIELDS) delete out[k];
  if (out.n != null && out.n !== 1) delete out.n;
  if (out.reasoning_effort === 'none' || out.reasoning_effort === 'minimal') out.reasoning_effort = 'low';
  if (out.reasoning_effort === 'max' || out.reasoning_effort === 'xhigh') out.reasoning_effort = 'high';
  // "Requests ending with a model turn are not supported": drop a trailing assistant text (prefill), keep tool calls
  while (out.messages.length > 1 && out.messages.at(-1)?.role === 'assistant' && !out.messages.at(-1).tool_calls?.length) out.messages = out.messages.slice(0, -1);
  return out;
}
