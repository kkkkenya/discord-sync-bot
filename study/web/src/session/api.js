// Every call the session screen makes to /api/tutor/*, in one place (fixplan-j §3.4 and §3.5), so the wiring is one file.
// The turn is a stream (text/event-stream); the other calls are plain JSON.
export const OFFLINE_LINE = "Couldn't reach Crux. Check your connection and try again.";

const fail = async (r) => {
  let msg = '';
  try { msg = (await r.json()).error || ''; } catch { /* no JSON body */ }
  return Object.assign(new Error(msg || (r.status === 401 ? 'Sign in again to carry on.' : 'Something went wrong. Try again.')), { status: r.status });
};

const json = async (method, path, body) => {
  let r;
  try {
    r = await fetch(`/api/tutor/${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch { throw Object.assign(new Error(OFFLINE_LINE), { status: 0 }); }
  if (!r.ok) throw await fail(r);
  return r.json();
};

// { id, kind, title, messages, tree, running, answersLeft }
export const getSession = (id) => json('GET', `sessions/${encodeURIComponent(id)}`);
// one of the session's files, for the context sidebar: { name, text } -> the text
export const getSourceText = async (id, n) => (await json('GET', `sessions/${encodeURIComponent(id)}/sources/${n}`)).text;
export const getAllowance = () => json('GET', 'allowance');
export const renameSession = (id, title) => json('PATCH', `sessions/${encodeURIComponent(id)}`, { title });
// the silent dismissals (a skipped question, a discarded problem): no model call
export const dismiss = (sessionId, input) => json('POST', 'dismiss', { sessionId, input });

// One turn. Calls onEvent for each event of the stream; resolves when the stream ends with turn-settled.
// Throws an Error with .status: 409 (still working), 429 (allowance spent), 0 (the connection dropped), or the server's.
// A stream that stops before turn-settled throws status 0 with .dropped: the turn carries on on the server (D5).
export async function sendTurn({ sessionId, turnId, input, onEvent, signal }) {
  let r;
  try {
    r = await fetch('/api/tutor/turn', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId, turnId, input }), signal });
  } catch (e) { throw Object.assign(new Error(OFFLINE_LINE), { status: 0, aborted: e?.name === 'AbortError' }); }
  if (!r.ok) throw await fail(r);
  if (!r.body) throw Object.assign(new Error(OFFLINE_LINE), { status: 0, dropped: true });
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let settled = false;
  const handle = (block) => {
    const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
    if (!data || data === '[DONE]') return;
    let ev;
    try { ev = JSON.parse(data); } catch { return; }
    if (ev.type === 'turn-settled') settled = true;
    onEvent(ev);
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 2); }
    }
    if (buf.trim()) handle(buf);
  } catch (e) {
    if (e?.name === 'AbortError') throw Object.assign(new Error('Stopped.'), { status: 0, aborted: true });
    if (!settled) throw Object.assign(new Error(OFFLINE_LINE), { status: 0, dropped: true });
  }
  if (!settled) throw Object.assign(new Error(OFFLINE_LINE), { status: 0, dropped: true });
}

// The Study screen's calls
export const listSessions = () => json('GET', 'sessions');
export const deleteSession = (id) => json('DELETE', `sessions/${encodeURIComponent(id)}`);
// body: { kind: 'teach' | 'practice', title, unit, sources: [{ type: 'file', name, text } | { type: 'hub', fileId }] } -> the new id
export async function createSession(body) {
  const r = await json('POST', 'sessions', body);
  if (!r?.id) throw new Error('Something went wrong. Try again.');
  return r.id;
}
// the same shape as the app's api(method, path, body), for the file reader (study/add-files.js): path is 'tutor/read'
export const tutorCall = (method, path, body) => json(method, path.replace(/^tutor\//, ''), body);
