import { useEffect, useState } from 'react';
import { currentUser } from './device.js';

// Shown when Crux can't be reached (no connection): nothing was saved.
export const OFFLINE = "Couldn't reach Crux, so nothing was saved. Check your connection and try again.";

const send = async (method, path, body) => {
  const r = await fetch(`/api/${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let out;
  try { out = await r.json(); } catch { throw Object.assign(new Error(`Crux had a problem (${r.status}). Try again.`), { status: r.status }); }
  // "DeepSeek is busy, so Gemini answered." (server/ai.js, Track H3): App.jsx shows it once
  const note = r.headers.get('X-Crux-Note');
  if (note && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('crux-ai-note', { detail: note }));
  if (!r.ok) throw Object.assign(new Error(out.error || r.statusText), { status: r.status });
  return out;
};

// Offline changes: edits that need no AI (dates, ratings, topics, settings, timer, marks) are kept on this device
// and sent in order when Crux is back online. Anything that needs AI or reads files still needs a connection.
const QUEUE = /^(units|stickies(\/[\w-]+)?|marks(\/[\w-]+)?|topics(\/(?!suggest)[\w-]+)?|subtopics(\/audit|\/(?!suggest)[\w-]+)?|settings|sync|focus|hints|attempts\/(broke|flag)|mocks\/[\w-]+|materials\/(?!make)[\w-]+|learner|exams)(\?.*)?$/;
const OUTBOX = 'crux-outbox';
const every = () => { try { const l = JSON.parse(localStorage.getItem(OUTBOX)); return Array.isArray(l) ? l : []; } catch { return []; } };
const mine = (x) => !x.uid || x.uid === currentUser();
export const outbox = () => every().filter(mine); // this account's changes; another account's wait for it
const keep = (list) => { try { localStorage.setItem(OUTBOX, JSON.stringify(list)); } catch { /* private window */ } window.dispatchEvent(new Event('crux-outbox')); };
const idOf = (x) => x.qid || JSON.stringify([x.method, x.path, x.at, x.body]);
let sending = ''; // the change being sent now: too late to edit it

// A note or highlight made offline has only a temporary id: editing or deleting it changes what will be sent.
export function editQueued(path, tempId, fields) {
  const hit = outbox().find((x) => x.method === 'POST' && x.path === path && x.body?.id === tempId);
  if (!hit || idOf(hit) === sending) return false;
  keep(every().flatMap((x) => (idOf(x) !== idOf(hit) ? [x] : fields ? [{ ...x, body: { ...x.body, ...fields } }] : [])));
  return true;
}

// Requests that use one of the day's AI answers (server/routes.js USES_AI): the answers-left count drops by one.
const AI_PATHS = /^(teach(\/audio)?|notes|mocks(\/[\w-]+\/submit)?|subtopics\/suggest|topics\/suggest|materials\/make|attempts\/(check|photo|checkpoints|explain|explain-batch|ask)|ask\/passage|learn\/guide|predict\/map)(\?.*)?$/;

export async function api(method, path, body) {
  try {
    const out = await send(method, path, body);
    if (method === 'POST' && AI_PATHS.test(path) && typeof window !== 'undefined') window.dispatchEvent(new Event('crux-ai-used'));
    return out;
  } catch (e) {
    if (e.status && method === 'POST' && AI_PATHS.test(path) && typeof window !== 'undefined') window.dispatchEvent(new Event('crux-ai-check'));
    if (e.status) throw e; // the server answered: a real error, not a lost connection
    if (method === 'GET' || !QUEUE.test(path)) throw new Error(OFFLINE);
    keep([...every(), { qid: crypto.randomUUID(), uid: currentUser() || undefined, method, path, body, at: Date.now() }]);
    return { queued: true };
  }
}

// Sends what was saved offline, oldest first. A change leaves the list only when it was saved, or refused for good.
// Anything else (no connection, signed out, busy, a server fault) keeps it and everything after it for later.
const REFUSED = new Set([400, 404, 413, 422]); // not 409: that is two saves at once, and works on the next try
const tell = (text) => window.dispatchEvent(new CustomEvent('crux-outbox-note', { detail: text }));
let flushing = false;
export async function flushOutbox() {
  if (flushing || !outbox().length) return 0;
  flushing = true;
  const run = async () => {
    let sent = 0;
    for (let [next] = outbox(); next; [next] = outbox()) {
      const id = idOf(next);
      sending = id;
      try {
        await send(next.method, next.path, next.body);
        sent += 1;
      } catch (e) {
        if (!e.status) break;
        if (!REFUSED.has(e.status)) {
          tell(e.status === 401 ? 'Sign in again to send your saved changes. They are still on this device.' : "Your saved changes couldn't be sent yet. They are still on this device.");
          break;
        }
        tell(`A change made offline was refused, so it wasn't saved: ${e.message}`);
      }
      keep(every().filter((x) => idOf(x) !== id));
    }
    return sent;
  };
  try {
    // one tab at a time, so two open tabs don't send the same change twice
    const locks = globalThis.navigator?.locks;
    return await (locks ? locks.request(OUTBOX, run) : run());
  } finally { flushing = false; sending = ''; }
}

// Seconds since `busy` turned on, ticking once a second: long AI waits show they are still going.
export function useElapsed(busy) {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    if (!busy) return;
    const t0 = Date.now();
    const t = setInterval(() => setN(Math.round((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(t);
  }, [busy]);
  return n;
}

// Units with no date of their own count down to the KU calendar. This marks them all TBA (dates moved by the strike).
export async function markUndatedTba(units) {
  for (const u of units.filter((x) => !x.catDate)) await api('PATCH', `units?code=${encodeURIComponent(u.code)}`, { catDate: 'TBA' });
}

export const daysUntil = (today, day) => Math.round((new Date(`${day}T12:00:00Z`) - new Date(`${today}T12:00:00Z`)) / 86400000);
export const pct = (p) => Math.round((p.score / p.outOf) * 100);

// Reads a unit's files into the library, calling again every 3 seconds while some are left (each call runs about
// 45 seconds). onProgress({ done, total }) after each call. Returns the last answer, with every file's result.
export async function prepareUnit(unit, onProgress = () => {}) {
  const files = [];
  for (;;) {
    const r = await api('POST', 'library/prepare', { unit });
    files.push(...(r.files || []));
    onProgress(r);
    if (r.note || !r.pending) return { ...r, files };
    await new Promise((ok) => setTimeout(ok, 3000));
  }
}

// A hub file opened at a page, in Crux's own read-only viewer (PdfViewer.jsx, shown by App on 'crux-open-file').
// Discord's file links last about a day, so one is kept per file for 20 hours: opening the same book again, at
// another page, doesn't use another of today's downloads.
const LINKS = 'crux-file-links';
export async function openFile(fileId, page) {
  let links = {};
  try { links = JSON.parse(localStorage.getItem(LINKS) || '{}'); } catch { /* private window */ }
  try {
    let link = links[fileId]?.until > Date.now() ? links[fileId] : null;
    if (!link) {
      const r = await api('GET', `files/${fileId}/download`);
      link = { url: r.url, name: r.name, until: Date.now() + 20 * 3600e3 };
      links[fileId] = link;
      try { localStorage.setItem(LINKS, JSON.stringify(links)); } catch { /* not kept: the next open asks again */ }
    }
    window.dispatchEvent(new CustomEvent('crux-open-file', { detail: { fileId: String(fileId), url: link.url, name: link.name, until: link.until, page: page || 1 } }));
  } catch (e) {
    throw new Error(e.message === 'download-limit' ? "Today's downloads are used: more tomorrow, or open the file in Discord." : e.message);
  }
}
export const hubFile = (id) => /^\d+$/.test(String(id ?? ''));
