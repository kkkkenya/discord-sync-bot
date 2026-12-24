// One AI helper for Crux, with a provider switch. Every AI call goes through structured().
// Providers: deepseek (first, owner 2026-11-20 Track H1; OpenAI-compatible JSON, validated + retried) and gemini
// (native REST, schema-enforced; reads photos and recordings, and takes over above DeepSeek's monthly cap).
// Keys: GEMINI_API_KEY, DEEPSEEK_API_KEY. Model names override via AI_MODEL.
// On the owner's own computer (never on Vercel), CRUX_AI=claude-code sends every call to Claude Code instead: the
// owner's Claude plan, no API key (claudeCodeCall).
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderPdfPages } from './pdf-pages.js';
import { tmpdir } from 'node:os';
import { deepseekCost } from './defs.js';
import { becauseOf, classify, logAiError } from './ai-errors.js';
import { GEMINI_CHAIN, GEMINI_MAIN, GEMINI_OLD, thinkingFor } from './gemini-compat.js';
import { data, requestScope } from './store.js';
import { addDeepseekSpend, deepseekOpen } from './usage.js';

export const PROVIDERS = ['gemini', 'deepseek'];
// DeepSeek is every plan's first model while the month's budget lasts (defs.js DEEPSEEK.monthlyCapUsd); then Gemini.
const deepseekFor = () => deepseekOpen();
export const localClaude = () => !process.env.VERCEL && process.env.CRUX_AI === 'claude-code';

// tools/gold.js runs two model families side by side in one process: withModel(provider, model, fn) picks them for
// every structured() call inside fn, without touching CRUX_AI. Claude Code is never used on Vercel.
const pinned = new AsyncLocalStorage();
export function withModel(via, name, fn) {
  if (via === 'claude-code' && process.env.VERCEL) throw new Error('Claude Code runs only on the owner\'s computer.');
  if (!['claude-code', ...PROVIDERS].includes(via)) throw new Error(`Unknown provider "${via}"`);
  return pinned.run({ via, name }, fn);
}
const pin = () => pinned.getStore();

// One provider and no other for every call inside fn: a second opinion must not come from the same model as the first
// (second-solve.js), so there is no switch to the other one when it fails.
const only = new AsyncLocalStorage();
export const onlyProvider = (p, fn) => only.run(p, fn);
export const bothReady = () => !pin() && !localClaude() && PROVIDERS.every((p) => process.env[KEYS[p]]) && deepseekFor();

export const provider = () => {
  if (pin()) return pin().via;
  if (localClaude()) return 'claude-code';
  if (only.getStore()) return only.getStore();
  const p = data?.settings?.aiProvider || process.env.AI_PROVIDER || 'deepseek';
  return p === 'deepseek' && !deepseekFor() ? 'gemini' : p;
};

const MODELS = { gemini: GEMINI_MAIN, deepseek: 'deepseek-flash' }; // Gemini 4 Hydrogen since 2026-11-26
const KEYS = { gemini: 'GEMINI_API_KEY', deepseek: 'DEEPSEEK_API_KEY' };

export const aiReady = () => provider() === 'claude-code' || Boolean(process.env[KEYS[provider()]]);
// What each provider can read besides text: photos of working, and voice teach-backs.
export const CAN = { gemini: { image: true, audio: true }, deepseek: { image: false, audio: false }, 'claude-code': { image: false, audio: false } };
// A photo or a recording goes to Gemini when the student's provider can't read it (mediaProvider).
const mediaProvider = (p, kinds) => (kinds.every((k) => CAN[p]?.[k]) ? p : p !== 'claude-code' && !pin() && process.env.GEMINI_API_KEY ? 'gemini' : p);
export const canRead = (kind) => aiReady() && Boolean(CAN[mediaProvider(provider(), [kind])]?.[kind]);
const model = () => { const m = pin()?.name || (only.getStore() ? '' : process.env.AI_MODEL) || MODELS[provider()]; return GEMINI_OLD[m] || m; };
// DeepSeek asked in Gemini's place needs its own model's name, not the one the student picked
const deepseekModel = () => (provider() === 'deepseek' ? model() : MODELS.deepseek);
// The model behind the next call, as stored with a shared solution ('opus', 'gemini-3.8-flash').
export const modelInUse = () => (provider() === 'claude-code' ? (pin()?.name || process.env.CRUX_CLAUDE_MODEL || 'sonnet') : model());

export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n) || lo)));

// Never let a hung provider request freeze the dashboard: abort after 30s, or longer for a long answer (about 12ms per
// token asked for, so an 8000-token study kit gets ~96s). A timeout is retryable, not fatal.
// Reading a photo or a recording takes longer whatever the answer's size: at least 90s then.
const waitFor = (maxTokens, media = []) => Math.max(media.length ? 90000 : 30000, (maxTokens || 0) * 12);
const fetchWithTimeout = (url, options, ms = 30000) => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { ...options, signal: ctrl.signal })
    .catch((e) => {
      if (e.name === 'AbortError') throw Object.assign(new Error('AI request timed out'), { retryable: true, ai: { kind: 'timeout' } });
      throw Object.assign(new Error(`AI request failed: ${e.message}`), { retryable: true, ai: { kind: 'network', text: e.message } });
    })
    .finally(() => clearTimeout(t));
};
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ---- Gemini (native REST, schema enforced via responseSchema) ----
const GEMINI_FALLBACK = 'gemini-3.5-flash-lite';

// Gemini's responseSchema is a subset of OpenAPI: it rejects additionalProperties, so strip it.
function toGeminiSchema(s) {
  if (Array.isArray(s)) return s.map(toGeminiSchema);
  if (s && typeof s === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(s)) if (k !== 'additionalProperties') out[k] = toGeminiSchema(v);
    return out;
  }
  return s;
}

// Scanned PDFs try a third Gemini model too: each model has its own quota, so one busy model rarely means all are.
const GEMINI_OCR_CHAIN = [...GEMINI_CHAIN, 'gemini-2.5-flash'];
// Hydrogen is often busy: its chain carries on to 3.8 Flash and 3.5 Flash Lite; another pinned model has the lighter one.
const geminiChain = (m) => (m === GEMINI_MAIN ? GEMINI_CHAIN : [m, GEMINI_FALLBACK]);

async function geminiCall(schema, system, content, maxTokens, media = [], chain = null) {
  const key = process.env.GEMINI_API_KEY;
  const body = (m) => JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [...media.map((m) => ({ inlineData: { mimeType: m.mime, data: m.data } })), { text: content }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: toGeminiSchema(schema), temperature: 0.2, maxOutputTokens: maxTokens, ...thinkingFor(m) },
  });
  const run = async (m) => {
    const r = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: body(m),
    }, waitFor(maxTokens, media));
    const raw = await r.text().catch(() => '');
    let d = {};
    try { d = JSON.parse(raw); } catch { /* not JSON: kept as text for the log */ }
    if (!r.ok) throw Object.assign(new Error(`Gemini ${r.status}: ${d.error?.message || 'request failed'}`), { retryable: [429, 500, 502, 503, 504].includes(r.status), ai: { status: r.status, text: raw.slice(0, 2000), retryAfter: r.headers.get('retry-after') } });
    const text = d.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    const why = d.candidates?.[0]?.finishReason || d.promptFeedback?.blockReason || 'empty';
    if (!text) throw Object.assign(new Error(`Gemini gave no answer (${why})`), { ai: /SAFETY|BLOCK|PROHIBITED|RECITATION/i.test(why) ? { kind: 'blocked', text: why } : { kind: 'bad_json', text: why } });
    try { return JSON.parse(text); } catch (e) { throw Object.assign(new Error(`Gemini gave bad JSON: ${e.message}`), { ai: { kind: 'bad_json', text: e.message } }); }
  };
  // Busy/hung servers are common and short-lived: one go on the primary, then straight to the lighter model, so a
  // failure shows in about a minute rather than two.
  let last;
  for (const [n, m] of (chain || geminiChain(provider() === 'gemini' ? model() : MODELS.gemini)).entries()) { // OCR uses Gemini whatever the provider
    if (n) await sleep(4000 * n);
    try { return await run(m); } catch (e) { last = e; if (!e.retryable) throw e; }
  }
  throw last;
}

// ---- DeepSeek (OpenAI-compatible; json_object mode, no schema enforcement → validate + retry once) ----
function validate(obj, schema) {
  const fail = (s) => s;
  if (!schema) return null;
  if (schema.type === 'object') {
    if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return fail('not an object');
    for (const k of schema.required || []) if (!(k in obj)) return fail(`missing "${k}"`);
    for (const [k, sub] of Object.entries(schema.properties || {})) {
      if (!(k in obj)) continue;
      const err = validate(obj[k], sub);
      if (err) return fail(`${k}: ${err}`);
    }
  } else if (schema.type === 'array') {
    if (!Array.isArray(obj)) return fail('not an array');
    for (let i = 0; i < obj.length; i++) {
      const err = validate(obj[i], schema.items || {});
      if (err) return fail(`[${i}] ${err}`);
    }
  } else if (schema.type === 'integer') {
    if (!Number.isInteger(obj)) return fail('not an integer');
  } else if (schema.type === 'number') {
    if (typeof obj !== 'number') return fail('not a number');
  } else if (schema.type === 'string') {
    if (typeof obj !== 'string') return fail('not a string');
  } else if (schema.type === 'boolean') {
    if (typeof obj !== 'boolean') return fail('not a boolean');
  }
  return null;
}

// One headless Claude Code run per call: the question on stdin, the answer checked against the schema by Claude Code
// itself (--json-schema). No tools, no settings, no MCP servers and no saved session: it can only answer.
const WIN_CLAUDE = `${process.env.APPDATA}\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe`;
const claudeBin = () => process.env.CLAUDE_BIN || (process.platform === 'win32' && existsSync(WIN_CLAUDE) ? WIN_CLAUDE : 'claude');
export function claudeCodeCall(schema, system, content, maxTokens, run = spawn) {
  const args = ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema), '--system-prompt', system, '--tools', '',
    '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config', '--model', (pin()?.via === 'claude-code' && pin().name) || process.env.CRUX_CLAUDE_MODEL || 'sonnet'];
  return new Promise((resolve, reject) => {
    const child = run(claudeBin(), args, { cwd: tmpdir(), windowsHide: true });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(Object.assign(new Error('Claude Code took too long to answer'), { retryable: true })); }, Math.max(120000, waitFor(maxTokens)));
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`Couldn't start Claude Code (${e.message}). Check it's installed and signed in: run claude once in a terminal.`)); });
    child.on('close', () => {
      clearTimeout(timer);
      let d;
      try { d = JSON.parse(out); } catch { return reject(new Error(`Claude Code gave no answer: ${(err || out).trim().slice(0, 200) || 'empty'}`)); }
      if (d.is_error || !d.structured_output) return reject(new Error(`Claude Code: ${String(d.result || d.subtype || 'no answer').slice(0, 200)}`));
      return resolve(d.structured_output);
    });
    child.stdin.end(content);
  });
}

async function deepseekCall(schema, system, content, maxTokens) {
  const schemaText = JSON.stringify(schema);
  const messages = [
    { role: 'system', content: `${system}\n\nReturn ONLY a JSON object matching this JSON Schema exactly (no markdown fences, no extra text):\n${schemaText}` },
    { role: 'user', content },
  ];
  let last = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let r;
    let text;
    try {
      r = await fetchWithTimeout('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}` },
        body: JSON.stringify({ model: deepseekModel(), messages, response_format: { type: 'json_object' }, max_tokens: maxTokens, temperature: 0.1 }),
      }, waitFor(maxTokens));
      text = await r.text();
    } catch (e) {
      if (!e.retryable || attempt === 2) throw e;
      await sleep(3000 * (attempt + 1));
      continue;
    }
    if (!r.ok) throw Object.assign(new Error(`DeepSeek ${r.status}: ${text.slice(0, 200)}`), { ai: { status: r.status, text: text.slice(0, 2000), retryAfter: r.headers.get('retry-after') } });
    // the owner's own laptop runs (withModel) are not the students' monthly budget
    if (!pin()) try { addDeepseekSpend(deepseekCost(JSON.parse(text).usage)).catch((e) => console.error('DeepSeek spend:', e.message)); } catch { /* no usage block */ }
    let raw = '';
    let obj;
    try { raw = JSON.parse(text).choices?.[0]?.message?.content ?? ''; obj = JSON.parse(raw); }
    catch (e) { last = e.message; messages.push({ role: 'assistant', content: raw }, { role: 'user', content: `That wasn't valid JSON. ${e.message}. Return ONLY the corrected JSON.` }); continue; }
    const err = validate(obj, schema);
    if (err) { last = err; messages.push({ role: 'assistant', content: raw }, { role: 'user', content: `The JSON didn't match the schema (${err}). Return the corrected JSON only.` }); continue; }
    return obj;
  }
  throw Object.assign(new Error(`DeepSeek returned invalid JSON after retries: ${last}`), { ai: { kind: 'bad_json', text: String(last) } });
}

// A scanned PDF read whichever provider the student picked: the shared library is read once for everyone.
// Gemini first (three models, each with its own quota). If none can, and Crux runs on the owner's laptop, Claude Code
// reads the file itself. If nothing can now, the error is retryable: ingest.js queues the file for the next pass.
const OCR_SYSTEM = 'You transcribe scanned university exam papers, tutorials and notes. Copy every word, number and equation exactly as printed, in reading order. Write maths in plain text (x^2, sqrt(), integral from a to b). Keep question numbers, part letters and marks like (5 marks). Do not solve, summarise or add anything.';
const OCR_SCHEMA = { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] };
const tidy = (out) => ({ text: String(out?.text || '').replace(/\s+/g, ' ').trim() });

export async function ocrPdf(buf, { gemini = geminiCall, claude = claudeReadPdf } = {}) {
  let last = null;
  if (process.env.GEMINI_API_KEY) {
    try { return tidy(await gemini(OCR_SCHEMA, OCR_SYSTEM, 'Transcribe this document.', 16000, [{ mime: 'application/pdf', data: buf.toString('base64') }], GEMINI_OCR_CHAIN)); }
    catch (e) { last = e; }
  }
  if (claudeHere()) {
    try { return tidy(await claude(buf)); } catch (e) { last = e; }
  }
  throw Object.assign(new Error(last ? `couldn't read the scan now (${last.message})` : 'no AI that can read scans is set up'), { retryable: true });
}

// A photo of handwritten notes or a diagram, for a tutor session (fixplan-j section 12): read once, the text kept in the session.
export const NOTES_SYSTEM = 'You transcribe a student\'s handwritten or printed study notes from a photo. Transcribe them faithfully, in reading order, keeping the student\'s own words and line breaks. Write every equation in LaTeX ($...$). For each diagram, graph or sketch, write a line starting "[Diagram: " that says what it shows, with every label, value, unit and direction you can read. For a curved arrow (a couple or a rotation), first say where its tail starts, which side of its point it passes, and which way its arrowhead points; then say what that path means: clockwise or counter-clockwise as seen on the page. If the arrowhead is unclear, say so instead of guessing. Mark a word you cannot read as [illegible]. Do not correct, solve, summarise or add anything.';
const NOTES_SCHEMA = { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] };
export async function readNotesPhoto(buf, mime, { call = structured } = {}) {
  // Gemini, pinned: the tutor reads outside the student's document, where their provider choice can't be looked up
  const out = await withModel('gemini', GEMINI_MAIN, () => call(NOTES_SCHEMA, NOTES_SYSTEM, 'Transcribe this page.', 8000, [{ mime, data: buf.toString('base64') }]));
  return String(out?.text || '').trim();
}

// Claude Code on this computer (never on Vercel). Crux draws the pages as pictures itself (pdf-pages.js), so nothing
// else needs installing; Claude reads them with its Read tool, nothing else allowed, and says whether it could.
const CLAUDE_OCR_SCHEMA = { type: 'object', properties: { readable: { type: 'boolean' }, text: { type: 'string' } }, required: ['readable', 'text'] };
export const claudeHere = () => !process.env.VERCEL && (Boolean(process.env.CLAUDE_BIN) || (process.platform === 'win32' && existsSync(WIN_CLAUDE)));
export async function claudeReadPdf(buf, run = spawn, render = renderPdfPages) {
  const dir = mkdtempSync(join(tmpdir(), 'crux-ocr-'));
  const { pages, total } = await render(buf);
  const names = pages.map(({ page, png }) => { const name = `page-${String(page).padStart(3, '0')}.png`; writeFileSync(join(dir, name), png); return name; });
  const system = `${OCR_SYSTEM} The pages are pictures; some are photos turned sideways or upside down: read them the right way round. Set readable to false, with empty text, if you could not see the pages.`;
  const args = ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(CLAUDE_OCR_SCHEMA), '--system-prompt', system, '--tools', 'Read', '--allowedTools', 'Read',
    '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config', '--model', process.env.CRUX_CLAUDE_MODEL || 'sonnet'];
  try {
    return await new Promise((resolve, reject) => {
      const child = run(claudeBin(), args, { cwd: dir, windowsHide: true });
      let out = '', err = '';
      const timer = setTimeout(() => { child.kill(); reject(Object.assign(new Error('Claude Code took too long to read the scan'), { retryable: true })); }, 10 * 60e3);
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { err += d; });
      child.on('error', (e) => { clearTimeout(timer); reject(new Error(`Couldn't start Claude Code (${e.message})`)); });
      child.on('close', () => {
        clearTimeout(timer);
        let d;
        try { d = JSON.parse(out); } catch { return reject(new Error(`Claude Code gave no answer: ${(err || out).trim().slice(0, 200) || 'empty'}`)); }
        if (d.is_error || !d.structured_output) return reject(new Error(`Claude Code: ${String(d.result || d.subtype || 'no answer').slice(0, 200)}`));
        if (!d.structured_output.readable || !String(d.structured_output.text || '').trim()) return reject(Object.assign(new Error('Claude Code could not read the pages'), { retryable: true }));
        return resolve(d.structured_output);
      });
      child.stdin.end(`Transcribe this document. Its ${names.length} page pictures, in order, are in ${dir}: ${names.join(', ')}.${total > names.length ? ` (The first ${names.length} of ${total} pages.)` : ''}`);
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// media: [{ mime, data (base64) }], images or audio, for the providers that can read them (CAN).
export async function structured(schema, system, content, maxTokens = 4000, media = []) {
  if (!aiReady()) throw new Error(`No ${KEYS[provider()]} for provider "${provider()}". Pick another provider in Settings, or add the key.`);
  const p = mediaProvider(provider(), media.map((m) => (m.mime.startsWith('audio/') ? 'audio' : 'image')));
  for (const m of media) {
    const kind = m.mime.startsWith('audio/') ? 'audio' : 'image';
    if (!CAN[p]?.[kind]) throw Object.assign(new Error(`${p} can't read ${kind === 'audio' ? 'recordings' : 'photos'}. Switch to Gemini in Settings, or type it.`), { status: 400 });
  }
  // a request redone after a save conflict (api/router.js) gets the answers it already paid for
  const memo = requestScope()?.memo;
  const key = memo && JSON.stringify([p, schema, system, content, media.map((m) => m.data.length)]);
  if (key && memo.has(key)) return structuredClone(memo.get(key));
  const out = await answer(p, schema, system, content, maxTokens, media);
  if (key) memo.set(key, structuredClone(out));
  return out;
}

const NAMES = { deepseek: 'DeepSeek', gemini: 'Gemini', 'claude-code': 'Claude Code' };
const callOne = (p, schema, system, content, maxTokens, media) => (p === 'claude-code' ? claudeCodeCall(schema, system, content, maxTokens)
  : p === 'gemini' ? geminiCall(schema, system, content, maxTokens, media) : deepseekCall(schema, system, content, maxTokens));

// Track H3: a provider error becomes one plain sentence (ai-errors.js) and the raw error goes to the log. When it
// failed for a reason that isn't the student's (credit, busy, down), the other provider answers, if it has a key and
// can read what was sent, and the request carries a note saying so (api/router.js sends it as X-Crux-Note).
// The owner's own laptop runs (withModel, Claude Code) keep the raw error and never switch.
async function answer(p, schema, system, content, maxTokens, media) {
  try { return await callOne(p, schema, system, content, maxTokens, media); } catch (e) {
    if (pin() || p === 'claude-code' || !e.ai) throw e;
    let c = classify(e.ai, { model: NAMES[p] });
    logAiError(`ai ${p}`, e);
    const other = !only.getStore() && PROVIDERS.find((q) => q !== p && process.env[KEYS[q]] && (q !== 'deepseek' || deepseekFor()) && media.every((m) => CAN[q][m.mime.startsWith('audio/') ? 'audio' : 'image']));
    if (c.switch && other) {
      try {
        const out = await callOne(other, schema, system, content, maxTokens, media);
        requestScope()?.aiNotes?.push(`${NAMES[p]} ${becauseOf(c.code)}, so ${NAMES[other]} answered.`);
        return out;
      } catch (e2) {
        if (!e2.ai) throw e2;
        logAiError(`ai ${other}`, e2);
        c = classify(e2.ai, { model: NAMES[other] });
      }
    }
    throw Object.assign(new Error(c.say), { status: c.status, code: c.code, action: c.action, retryable: e.retryable, ...(c.waitSeconds != null && { waitSeconds: c.waitSeconds }) });
  }
}
