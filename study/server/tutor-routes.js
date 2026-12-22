// The tutor's HTTP routes (fixplan-j §2, §3.4): sessions, one turn per POST as a stream, the allowance, dismissals.
// Served before the student's document loads (api/router.js, TUTOR_PATHS). The tutor itself is the bundle in
// tutor/dist/server.js; every model call goes through relayCall (ai-relay.js) via the engine.
import { db, enc } from '../../lib/db.js';
import { classify } from './ai-errors.js';
import { ocrPdf, readNotesPhoto } from './ai.js';
import { answersLeft, giveBackBackground, PLANS, relayCall, takeBackground } from './ai-relay.js';
import { CAPS, TUTOR_SOURCES } from './defs.js';
import { bump } from './usage.js';
import { withSavedDoc } from './doc-store.js';
import { add, data, save } from './store.js';
import { tutorStore } from './tutor-store.js';
import { ingestFile, library } from './ingest.js';
import { placeWeakSpot } from './weak-spots.js';

export const TUTOR_PATHS = /^\/api\/tutor\//;
const READ_MAX_BYTES = 8 * 1024 * 1024;
const READ_USED_UP = "Today's photo and scan reading is used up. It resets at midnight, Nairobi time.";
const KINDS = new Set(['teach', 'practice']);
const NO_STORE = { 'Cache-Control': 'no-store' };
const json = (body, status = 200) => Response.json(body, { status, headers: NO_STORE });
const fail = (error, status, extra = {}) => json({ error, ...extra }, status);
const bundle = () => import('../tutor/dist/server.js');
const short = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined);

// the faux engine is for dev and the end-to-end check only, never on Vercel (fixplan-j U8)
export const fauxOn = () => process.env.CRUX_TUTOR_FAUX === '1' && !process.env.VERCEL;

/** Production engine: the plan's first hosted model, every call through relayCall. One per turn. */
async function relayEngineFor({ user }) {
  const T = await bundle();
  if (fauxOn()) return T.fauxEngine([{ text: 'This is the faux tutor. Your message arrived and the turn ran.' }]);
  return T.relayEngine({ user, call: (purpose, body, signal) => relayCall({ user, body, purpose, signal }) });
}

// A Hub file's text for a session. Text is extracted when a unit is prepared; a file nobody has prepared yet is read
// here, now (ingestFile: download from Discord, extract, Gemini OCR for scans), and saved for every student.
// "[p. N]" before each page, from the page offsets kept when the file was read, so the tutor can cite pages
export function withPages(text, starts) {
  if (!Array.isArray(starts) || starts.length < 2) return text;
  let out = text;
  for (let i = starts.length - 1; i >= 0; i--) {
    const at = Number(starts[i]);
    if (!Number.isFinite(at) || at < 0 || at > out.length) continue;
    out = `${out.slice(0, at)}
[p. ${i + 1}]
${out.slice(at)}`;
  }
  return out;
}

const hubText = async (fileId) => {
  const id = Number(fileId);
  if (!Number.isFinite(id)) return { error: 'That Hub file was not found.' };
  const [row] = await db.select('crux_file_text', `file_id=eq.${enc(id)}&select=name,text,status,page_starts`).catch(() => []);
  if (row?.text) return { name: row.name || 'Hub file', text: withPages(row.text, row.page_starts) };
  if (library.files[id]?.text) return { name: library.files[id].name, text: withPages(library.files[id].text, library.files[id].pageStarts) };
  const [f] = await db.select('files', `id=eq.${enc(id)}&select=id,name,kind,size,channel_id,message_id,unit_code`).catch(() => []);
  if (!f) return { error: 'That Hub file was not found.' };
  const read = () => ingestFile({ ...f, paper: /\b(cat|exam|paper|test|quiz)\b/i.test(f.name) }, f.unit_code).catch((e) => ({ error: e.message }));
  let out = await read();
  if (!library.files[id]?.text && /fetch failed|ECONNRESET|ETIMEDOUT|socket/i.test(String(out?.error))) out = await read(); // one retry on a network blip
  const text = library.files[id]?.text || '';
  if (text) return { name: f.name, text: withPages(text, library.files[id]?.pageStarts) };
  console.error('tutor hub read:', id, out?.error);
  return { error: /tomorrow|queued/.test(String(out?.error)) ? `${f.name} is a scan Crux reads overnight. Add it again tomorrow, or add a photo of the pages.` : `Crux couldn't read the text in ${f.name}. Add a photo or a PDF of it instead.` };
};

/** Production reader: a photo of notes through Gemini, a scanned PDF through the OCR chain. Returns the text. */
async function defaultReader({ mime, buffer }) {
  // a scanned PDF of notes is read like photos: line breaks, LaTeX and diagram descriptions kept (ocrPdf, used for
  // Hub files, folds all whitespace); the older reader stays the fallback
  if (mime === 'application/pdf') {
    const text = await readNotesPhoto(buffer, mime).catch(() => '');
    return text || (await ocrPdf(buffer)).text;
  }
  return readNotesPhoto(buffer, mime);
}
const defaultQuota = { take: takeBackground, giveBack: giveBackBackground };

/** Breakpoint evidence into the student's document, one short save (fixplan-j §3.8). */
export function evidenceRecorder(docs) {
  const ERROR_OF_LAYER = { why: 'concept-gap', how: 'sign-convention', do: 'algebra-calculus' };
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  // a 409 (another save of the student's document at the same moment) gets one retry, so evidence is not lost
  const once = (user, evidence) => withSavedDoc(docs, user.id, async () => {
    for (const e of evidence) {
      if (e.kind === 'weak') { placeWeakSpot(data, e, { add: (row) => add('subtopics', row), now: new Date().toISOString() }); save(); continue; }
      const topic = data.topics.find((t) => t.unit === e.unit && (t.id === e.topic || same(t.name, e.topic)));
      if (!topic) continue; // a topic the student's plan does not have: no evidence
      add('attempts', {
        unit: e.unit, questionId: null, topicId: topic.id, subtopicId: null, answer: '', operations: '',
        verdict: e.correct ? 'right' : e.layer ? 'wrong' : 'mismatch', // a miss with no layer: something broke, place unknown
        keySource: 'tutor', keyAnswer: '', checkpoints: [], brokeAt: e.correct || !e.layer ? null : 1,
        errorType: e.correct ? null : ERROR_OF_LAYER[e.layer] || null, fromTutor: true,
      });
    }
  });
  return async (user, evidence) => {
    try { await once(user, evidence); } catch (e) {
      if (e?.status !== 409) throw e;
      await once(user, evidence);
    }
  };
}

export function makeTutorRoutes({
  store = tutorStore(),
  engineFor = relayEngineFor,
  allowance = { left: (user) => answersLeft(user) },
  waitUntil = () => {},
  recordEvidence = async () => {},
  hub = hubText,
  reader = defaultReader,
  quota = defaultQuota,
} = {}) {
  const perDay = (user) => PLANS[user.tier]?.perDay ?? 0;
  const dailyLimit = (user) => { const c = classify({ kind: 'daily_limit', perDay: perDay(user) }); return fail(c.say, c.status, { code: c.code, action: c.action }); };

  // the session row as the Harness record: the row keeps id and title outside the JSON
  const recordOf = (row) => ({ ...row.record, id: row.id, title: row.title, createdAt: row.record.createdAt || new Date().toISOString(), updatedAt: row.record.updatedAt || new Date().toISOString(), messages: row.record.messages || [], ...(row.kind === 'practice' && { kind: 'practice' }) });
  const bare = ({ id, title, ...rest }) => rest;

  async function sourcesOf(list) {
    if (list === undefined) return [];
    if (!Array.isArray(list) || list.length > TUTOR_SOURCES.max) throw Object.assign(new Error(`Add up to ${TUTOR_SOURCES.max} files.`), { status: 400 });
    const out = [];
    let chars = 0;
    for (const s of list) {
      if (s?.type === 'file') {
        const text = String(s.text || '');
        if (!text.trim()) continue;
        out.push({ name: String(s.name || 'My file').slice(0, 120), text });
      } else if (s?.type === 'hub') {
        const file = await hub(s.fileId);
        if (!file || file.error) throw Object.assign(new Error(file?.error || 'That Hub file was not found.'), { status: 400 });
        out.push({ name: String(file.name).slice(0, 120), text: file.text });
      } else throw Object.assign(new Error('That source is not one Crux knows.'), { status: 400 });
      chars += out[out.length - 1].text.length;
      if (chars > TUTOR_SOURCES.chars) throw Object.assign(new Error(`A session can carry up to ${TUTOR_SOURCES.chars.toLocaleString('en-US')} characters of files. Remove one.`), { status: 400 });
    }
    return out;
  }

  /** Photos of handwritten notes and scanned PDFs: read once by a model, under the background cap; the text goes back to the browser. */
  async function read(user, body) {
    const mime = String(body?.mime || '').toLowerCase();
    const name = String(body?.name || 'Photo').slice(0, 120);
    const b64 = typeof body?.data === 'string' ? body.data : '';
    if (!(mime.startsWith('image/') || mime === 'application/pdf') || !b64) return fail('Crux reads photos and PDFs here. Add one of those.', 400);
    if (Math.floor(b64.length * 3 / 4) > READ_MAX_BYTES) return fail('That file is over 8 MB. Take a smaller photo, or split the PDF.', 413);
    if (!(await quota.take(user))) return fail(READ_USED_UP, 429, { code: 'background_limit', action: 'wait' });
    const giveBack = async () => { try { await quota.giveBack?.(user); } catch { /* the count stays */ } };
    let text;
    try {
      text = String((await reader({ name, mime, buffer: Buffer.from(b64, 'base64') })) || '').trim();
    } catch (e) {
      await giveBack();
      const c = classify({ provider: 'gemini', status: e?.status, text: String(e?.message || '') }, { model: 'The reader' });
      console.error('tutor read:', String(e?.message || e).slice(0, 300));
      return fail(c.say, c.status, { code: c.code, action: c.action });
    }
    if (!text) { await giveBack(); return fail("Couldn't read any text on that. Retake it flat, in good light, with the whole page in frame.", 422); }
    return json({ name, text });
  }

  async function create(user, body) {
    const kind = body?.kind ?? 'teach';
    if (!KINDS.has(kind)) return fail('A session is Teach me or Practise.', 400);
    const sources = await sourcesOf(body?.sources);
    if (!(await bump(user, 'session')).ok) return fail("That's a lot of new sessions for one day. Carry on in one you have.", 429);
    const now = new Date().toISOString();
    const planStepId = typeof body?.planStepId === 'string' && body.planStepId.trim() ? body.planStepId.trim().slice(0, 40) : null;
    const record = { createdAt: now, updatedAt: now, messages: [], ...(kind === 'practice' && { kind }), ...(sources.length && { sources }), ...(planStepId && { planStepId }) };
    const { id } = await store.create(user.id, { kind, title: body?.title ? String(body.title).slice(0, 120) : undefined, unit: short(body?.unit, 40), topic: short(body?.topic, 120), record });
    return json({ id });
  }

  // The context sidebar matches the tutor's words against each file's name and its own title (lib/document-refs.ts docTitle).
  const sourceTitle = (text) => {
    const t = String(text || '');
    const h = /^#{1,3}\s+(.+)$/m.exec(t);
    return h ? h[1].trim().slice(0, 160) : t.replace(/\s+/g, ' ').trim().slice(0, 240);
  };

  async function view(user, row) {
    const record = row.record || {};
    return { id: row.id, kind: row.kind, title: row.title, messages: record.messages || [], tree: record.tree ?? null, sources: (record.sources || []).map((x) => ({ name: x.name, chars: String(x.text || '').length, title: sourceTitle(x.text) })), running: row.running, answersLeft: await allowance.left(user).catch(() => 0) };
  }

  async function turn(user, body) {
    const { sessionId, turnId, input } = body || {};
    if (typeof sessionId !== 'string' || typeof turnId !== 'string' || !turnId || turnId.length > 80 || !input || typeof input !== 'object') return fail('That request was not complete.', 400);
    if (JSON.stringify(input).length > CAPS.body) return fail('That message is too long. Cut it down and send it again.', 413);
    const leftBefore = await allowance.left(user);
    if (leftBefore !== null && !(leftBefore > 0)) return dailyLimit(user);
    if (!(await store.claim(user.id, sessionId, turnId))) {
      return (await store.get(user.id, sessionId)) ? fail('This session is still working on your last message.', 409, { code: 'turn_running' }) : fail('That session was not found.', 404);
    }
    let released = false;
    const release = async () => { if (!released) { released = true; await store.release(user.id, sessionId, turnId).catch((e) => console.error('tutor release:', e.message)); } };
    try {
      const row = await store.get(user.id, sessionId);
      if (!row) { await release(); return fail('That session was not found.', 404); }
      if (row.turnIds.includes(turnId)) { await release(); return json({ replay: true }); }
      const T = await bundle();
      const chat = new T.MemoryChatStore(recordOf(row));
      const before = chat.record.messages.length;
      const engine = await engineFor({ user, session: row });
      const enc8 = new TextEncoder();
      let controller = null;
      const queue = [];
      let closed = false;
      let ended = false; // every event is queued, [DONE] included
      const emit = (obj) => {
        const chunk = enc8.encode(`data: ${typeof obj === 'string' ? obj : JSON.stringify(obj)}\n\n`);
        if (!controller) { queue.push(chunk); return; }
        if (closed) return; // the phone left: the turn still finishes and saves
        try { controller.enqueue(chunk); } catch { closed = true; }
      };
      const saveNow = () => store.save(user.id, sessionId, { record: bare(chat.record), title: chat.record.title === row.title ? undefined : chat.record.title });
      let accepted;
      const acceptedP = new Promise((resolve) => { accepted = resolve; });
      const running = T.runTurn({ store: chat, chatId: row.id, unit: row.unit, input, engine, onEvent: emit, onAccepted: async () => { await saveNow(); accepted(); } });
      // finish: save with the turn id, write evidence, release, then tell the phone it settled
      const finish = running.then(async (out) => {
        let errorText = null;
        try {
          await store.save(user.id, sessionId, { record: bare(chat.record), turnId });
          const evidence = T.evidenceFrom(chat.record.messages.slice(before), { unit: row.unit, topic: row.topic });
          if (evidence.length) await recordEvidence(user, evidence).catch((e) => console.error('tutor evidence:', e.message));
        } catch (e) {
          console.error('tutor save:', e.message);
          errorText = 'Your reply could not be saved. Send your message again.';
        }
        await release();
        if (errorText) emit({ type: 'error', errorText });
        const left = await allowance.left(user).catch(() => undefined);
        if (left !== undefined) emit({ type: 'allowance', left });
        emit({ type: 'turn-settled' });
        emit('[DONE]');
        ended = true;
        try { controller?.close(); } catch { /* the phone left */ }
        closed = true;
        return out;
      });
      const settled = finish.catch(async (e) => { // the turn failed outside the model: say so, free the lock
        if (!(e instanceof T.TurnInputError)) console.error('tutor turn:', e?.message);
        await release();
        emit({ type: 'error', errorText: 'Something went wrong on our side. Send your message again.' });
        emit({ type: 'turn-settled' });
        emit('[DONE]');
        ended = true;
        try { controller?.close(); } catch { /* the phone left */ }
        closed = true;
      });
      waitUntil(settled); // keeps the function alive for the turn if the phone drops (Vercel)
      try { await Promise.race([acceptedP, running]); } catch (e) {
        await settled;
        if (e instanceof T.TurnInputError) return fail(e.message, 400);
        return fail('Your message could not be saved. Try again.', 500);
      }
      const stream = new ReadableStream({
        start(c) { controller = c; for (const chunk of queue) c.enqueue(chunk); queue.length = 0; if (ended) { try { c.close(); } catch { /* done */ } closed = true; } },
        cancel() { closed = true; },
      });
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' } });
    } catch (e) {
      await release();
      throw e;
    }
  }

  async function dismiss(user, body) {
    const { sessionId, input } = body || {};
    if (typeof sessionId !== 'string' || !input) return fail('That request was not complete.', 400);
    const turnId = `dismiss-${crypto.randomUUID()}`;
    if (!(await store.claim(user.id, sessionId, turnId))) return (await store.get(user.id, sessionId)) ? fail('This session is still working on your last message.', 409, { code: 'turn_running' }) : fail('That session was not found.', 404);
    try {
      const row = await store.get(user.id, sessionId);
      if (!row) return fail('That session was not found.', 404);
      const T = await bundle();
      const chat = new T.MemoryChatStore(recordOf(row));
      try { T.applyDismiss(chat, row.id, input); } catch (e) { if (e instanceof T.TurnInputError) return fail(e.message, 400); throw e; }
      await store.save(user.id, sessionId, { record: bare(chat.record) });
      return json({ ok: true });
    } finally { await store.release(user.id, sessionId, turnId).catch(() => {}); }
  }

  return async function handle({ method, path, body }, user) {
    try {
      const parts = path.replace(/^\/api\/tutor\//, '').split('/').filter(Boolean);
      const [head, id] = parts;
      if (head === 'sessions' && !id) {
        if (method === 'GET') return json(await store.list(user.id));
        if (method === 'POST') return await create(user, body);
      }
      if (head === 'sessions' && id && parts.length === 2) {
        if (method === 'GET') { const row = await store.get(user.id, id); return row ? json(await view(user, row)) : fail('That session was not found.', 404); }
        if (method === 'PATCH') {
          const title = String(body?.title || '').trim().slice(0, 120);
          if (!title) return fail('A session needs a title.', 400);
          return (await store.rename(user.id, id, title)) ? json({ ok: true }) : fail('That session was not found.', 404);
        }
        if (method === 'DELETE') return (await store.remove(user.id, id)) ? json({ ok: true }) : fail('That session was not found.', 404);
      }
      // one file's text for the context sidebar, chosen by its place in the session's sources
      if (head === 'sessions' && id && parts[2] === 'sources' && /^\d+$/.test(parts[3] || '') && parts.length === 4 && method === 'GET') {
        const row = await store.get(user.id, id);
        if (!row) return fail('That session was not found.', 404);
        const src = (row.record?.sources || [])[Number(parts[3])];
        return src ? json({ name: src.name, text: String(src.text || '') }) : fail('That file is not in this session.', 404);
      }
      if (head === 'turn' && method === 'POST') return await turn(user, body);
      if (head === 'dismiss' && method === 'POST') return await dismiss(user, body);
      if (head === 'read' && method === 'POST') return await read(user, body);
      if (head === 'allowance' && method === 'GET') {
        const left = await allowance.left(user);
        return json({ answers: left === null ? 0 : Math.max(0, perDay(user) - left), perDay: perDay(user), left });
      }
      return fail('No such endpoint.', 404);
    } catch (e) {
      if (e.status) return fail(e.message, e.status);
      console.error('tutor route:', e);
      return fail('Something went wrong on our side. Try again.', 500);
    }
  };
}
