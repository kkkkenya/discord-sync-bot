// The context library: downloads a unit's files from Discord, extracts their text (Gemini reads scanned PDFs), and
// keeps it. Hub files are the same for every student, so the text is shared: in production it lives in Supabase
// (crux_file_text) and each instance caches it per unit; locally it's study/data/library.json. fileId -> entry.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { db, enc } from '../../lib/db.js';
import { validUnit } from './defs.js';
import { ocrPdf } from './ai.js';
import { MAX_LOCAL_TEXT, extract } from './extract.js';
import { ownNotes } from './notes-store.js';

// Same folder as study.json (STUDY_DATA_DIR overrides both).
const DIR = process.env.STUDY_DATA_DIR ? pathToFileURL(`${process.env.STUDY_DATA_DIR.replace(/[\\/]$/, '')}/`) : new URL('../data/', import.meta.url);
const FILE = new URL('library.json', DIR);
const EMPTY = { files: {} };

export const library = existsSync(FILE) ? { ...EMPTY, ...JSON.parse(readFileSync(FILE, 'utf8')) } : structuredClone(EMPTY);

export function saveLibrary() {
  mkdirSync(DIR, { recursive: true });
  const tmp = new URL('library.json.tmp', DIR);
  writeFileSync(tmp, JSON.stringify(library, null, 1));
  renameSync(tmp, FILE);
}

// Production keeps file text in Supabase; locally (dev, tests) it's library.json. CRUX_REMOTE_LIBRARY=1 tries Supabase locally.
export const remote = () => Boolean(process.env.VERCEL) || process.env.CRUX_REMOTE_LIBRARY === '1';
const loadedAt = new Map(); // unit → when its text was loaded into library.files on this instance
const TTL = 10 * 60e3;
const entryOf = (r) => ({ unit: r.unit_code, name: r.name, paper: r.paper, pages: r.pages || 0, chars: r.chars || 0, text: r.text || '', status: r.status, method: r.method, at: r.updated_at, ...(r.page_starts && { pageStarts: r.page_starts }), ...(r.sections && { sections: r.sections }) });

// Before a request runs: the text of these units' files, from Supabase (no-op locally).
export async function ensureLibrary(units) {
  const stale = [...new Set(units.filter(validUnit))].filter((u) => !(Date.now() - (loadedAt.get(u) || 0) < TTL));
  if (!remote() || !stale.length) return;
  const rows = await db.select('crux_file_text', `unit_code=in.(${stale.map((u) => `"${enc(u)}"`).join(',')})&select=*`); // * : the sections column is newer than some databases
  for (const [id, e] of Object.entries(library.files)) if (stale.includes(e.unit)) delete library.files[id];
  for (const row of rows) library.files[row.file_id] = entryOf(row);
  for (const u of stale) loadedAt.set(u, Date.now());
}

let noSections = false;
async function saveEntry(id, e, method, error = null) {
  library.files[id] = e;
  if (!remote()) return saveLibrary();
  const row = {
    file_id: Number(id), unit_code: e.unit, name: e.name, paper: Boolean(e.paper), status: e.status, method, pages: e.pages || null,
    chars: e.text.length, text: e.text.replace(/\u0000/g, '') || null, page_starts: e.pageStarts || null, error, updated_at: new Date().toISOString(), // Postgres text can't hold NUL
  };
  // the headings go in their own column; a database without it yet still keeps the text
  if (noSections) return db.upsert('crux_file_text', [row], 'file_id');
  await db.upsert('crux_file_text', [{ ...row, sections: e.sections || null }], 'file_id').catch((err) => {
    if (!/sections/.test(err.message)) throw err;
    noSections = true; // until supabase/crux.sql adds the column, books aren't read again for headings
    return db.upsert('crux_file_text', [row], 'file_id');
  });
}

export const libraryMeta = () =>
  Object.fromEntries(Object.entries(library.files).map(([id, e]) => [id, { unit: e.unit, name: e.name, chars: e.chars, paper: e.paper, at: e.at }]));

// Relevant material to ground an AI call: the student's own notes for the unit first, then the unit's hub files,
// topic-matching ones first within each, capped. hubOnly: for anything the whole class will see (server/shared.js),
// so no notes and no files from one student's computer.
export function contextFor(unit, topic, maxChars = 12000, { hubOnly = false } = {}) {
  const own = hubOnly ? [] : ownNotes(unit).map((n) => ({ name: n.title, text: n.text, own: true }));
  const entries = [...own, ...Object.entries(library.files)
    .map(([, e]) => e)
    .filter((e) => e.unit === unit && e.text && !(hubOnly && e.local))];
  if (!entries.length) return '';
  const needle = (topic || '').trim().toLowerCase();
  const score = (e) => {
    if (!needle) return 0;
    const name = (e.name || '').toLowerCase();
    const text = e.text.toLowerCase();
    if (text.includes(needle)) return 2;
    const words = needle.split(/\s+/).filter((w) => w.length > 3);
    if (words.some((w) => text.includes(w) || name.includes(w))) return 1;
    return 0;
  };
  entries.sort((a, b) => Number(Boolean(b.own)) - Number(Boolean(a.own)) || score(b) - score(a));
  let out = '';
  for (const e of entries) {
    if (out.length >= maxChars) break;
    out += `\n\n--- ${e.name} (${e.own ? 'my notes' : e.paper ? 'past paper / CAT' : 'notes'}) ---\n${e.text}`;
  }
  return out.slice(0, maxChars);
}

// Numbered worked examples and exercises in the unit's books and notes ("Example 4.2", "Problem 7"), for making
// questions the way the books set them. A random spread across files, each cut to one example's length.
const EXAMPLE = /\b(?:Worked [Ee]xample|Illustrative [Ee]xample|Example|EXAMPLE|Exercise|EXERCISE|Problem|PROBLEM)\s*\d+(?:\.\d+)*/g;
export function bookExamples(unit, maxChars = 14000, files = library.files, pick = Math.random) {
  const found = [];
  for (const e of Object.values(files).filter((x) => x.unit === unit && x.text && !x.paper)) {
    const hits = [...e.text.matchAll(EXAMPLE)];
    hits.forEach((m, i) => {
      const end = Math.min(hits[i + 1]?.index ?? Infinity, m.index + 1400);
      const text = e.text.slice(m.index, end).replace(/\s+/g, ' ').trim();
      if (text.length > 80) found.push(`--- ${e.name}: ${text}`);
    });
  }
  const out = [];
  let size = 0;
  for (const piece of found.map((p) => [pick(), p]).sort((a, b) => a[0] - b[0]).map(([, p]) => p)) {
    if (size + piece.length > maxChars) continue;
    out.push(piece);
    size += piece.length;
  }
  return out.join('\n\n');
}

const OUTLINE = /outline|syllabus|course[\s_-]*(content|description)/i;

// What a unit covers, for suggesting its topics: the course outline first, then the parsed past-paper questions,
// then the opening of each notes file (often its contents page). { text, sources: what was read }.
export function outlineContext(unit, questions = [], files = library.files, maxChars = 14000) {
  const mine = Object.values(files).filter((e) => e.unit === unit && e.text);
  const parts = [];
  const sources = [];
  for (const e of mine.filter((x) => OUTLINE.test(x.name))) { parts.push(`--- Course outline: ${e.name} ---\n${e.text.slice(0, 6000)}`); sources.push(e.name); }
  if (questions.length) {
    parts.push(`--- Past-paper questions ---\n${questions.map((q) => `- ${q.slice(0, 400)}`).join('\n')}`);
    sources.push(`${questions.length} past-paper question${questions.length === 1 ? '' : 's'}`);
  }
  for (const e of mine.filter((x) => !x.paper && !OUTLINE.test(x.name))) {
    if (parts.join('').length >= maxChars) break;
    parts.push(`--- Notes: ${e.name} ---\n${e.text.slice(0, 3000)}`);
    sources.push(e.name);
  }
  return { text: parts.join('\n\n').slice(0, maxChars), sources, outline: mine.some((x) => OUTLINE.test(x.name)) };
}

// Files added from this computer (a tutorial sheet, an outline you were sent): kept in the library like synced ones,
// id 'local-<hash of the contents>' so the same file isn't added twice. Tutorials, CATs and papers count as papers.
const PAPER_NAME = /tut(?:orial)?|(?<![a-z])cats?(?![a-z])|exam|paper|assignment|quiz/i;
export const LOCAL_TYPES = /\.(pdf|docx|pptx|txt|md)$/i;

export async function addLocalFile(unit, name, buf) {
  const id = `local-${createHash('sha1').update(buf).digest('hex').slice(0, 12)}`;
  const had = library.files[id];
  if (had) return { id, name: had.name, chars: had.chars, paper: had.paper, duplicate: true };
  const { pages, text, pageStarts, sections } = await extract(buf, name, { max: MAX_LOCAL_TEXT });
  const paper = PAPER_NAME.test(name) && !OUTLINE.test(name);
  library.files[id] = { unit, name, kind: 'local', paper, pages, at: new Date().toISOString(), chars: text.length, text, local: true, ...(pageStarts && { pageStarts }), ...(sections && { sections }) };
  saveLibrary();
  return { id, name, chars: text.length, paper };
}

export const localFiles = (unit) => Object.entries(library.files).filter(([, e]) => e.local && e.unit === unit)
  .map(([id, e]) => ({ id, name: e.name, paper: e.paper, url: null, synced: true, chars: e.chars, pages: e.pages, text: e.text, local: true }));

export function removeLocalFile(id) {
  if (!library.files[id]?.local) return false;
  delete library.files[id];
  saveLibrary();
  return true;
}

export async function messageFor(channelId, messageId) {
  const r = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages/${messageId}`, {
    headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` },
  });
  if (!r.ok) {
    const err = new Error(`Discord message ${r.status}`);
    if (r.status === 429) {
      const body = await r.json().catch(() => null);
      const sec = Number(body?.retry_after);
      err.retryable = true;
      err.retryAfterMs = Number.isFinite(sec) && sec > 0 ? Math.round(sec * 1000) : 5000;
    } else if (r.status >= 500) {
      err.retryable = true;
    }
    throw err;
  }
  return r.json();
}

// A forwarded message keeps its files in message_snapshots, not in attachments. With several files, the one whose
// name matches (Discord swaps spaces for underscores), else the first.
const plain = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
export function attachmentOf(msg, name) {
  const all = msg.attachments?.length ? msg.attachments : msg.message_snapshots?.[0]?.message?.attachments || [];
  return all.find((a) => plain(a.filename) === plain(name)) || all[0] || null;
}

// Gemini reads scanned PDFs once for everyone. The free quota is shared, so at most OCR_PER_DAY a day across all
// students; files over it wait as 'queued' and are read on a later day.
const OCR_PER_DAY = 200;
const OCR_MAX_BYTES = 20 * 1024 * 1024; // Gemini's inline limit
// Under 100 characters a page counts as a scan. Only the first pages of a long book are read, so a book is judged
// on its first 30 pages, not its page count.
export const scanned = (text, pages) => pages > 0 && text.length < 100 * Math.min(pages, 30);
async function ocrAllowed() {
  if (!remote()) return true;
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
  return (await db.rpc('crux_bump', { p_user: 'global', p_day: day, p_kind: 'ocr', p_limit: OCR_PER_DAY })) !== null;
}

// A file still to read: never read, waiting for OCR, a scan read before OCR existed, rate-limited >2 min ago,
// failed >1 day ago, a PDF saved with no text and no pages (broken worker), read before page numbers were kept
// (PDFs and slides are read again once, so "Learn a topic" can cite pages), or a book read before its section
// headings were (read again once, so a topic opens at its section).
export const needsReading = (f, e = library.files[f.id]) => Boolean(!e || ['new', 'queued'].includes(e.status) || (!e.status && !e.text)
  || (e.status === 'retry' && Date.now() - Date.parse(e.at || 0) > 2 * 60e3)
  || (e.status === 'error' && Date.now() - Date.parse(e.at || 0) > 864e5)
  || (e.status === 'done' && e.method === 'none' && !e.text && !e.pages && /\.pdf$/i.test(f.name))
  || (e.text && !e.pageStarts && e.method !== 'ocr' && /\.(pdf|pptx)$/i.test(f.name))
  || (e.text && !e.paper && !e.sections && !noSections && e.method === 'pdf' && e.pages > MAX_TEXT_PAGES));
const MAX_TEXT_PAGES = 60; // a PDF longer than this has pages past the text kept

// Ingest one file record (from library.js filesFor) into the library. Returns { id, name, chars, cached, error }.
// A file with no text even after OCR is still recorded, so it isn't downloaded again every time.
export async function ingestFile(f, unitCode) {
  const existing = library.files[f.id];
  if (!needsReading(f, existing)) return { id: f.id, name: f.name, chars: existing.text?.length || 0, cached: true };
  const failed = async (error, retryable = false) => {
    if (existing?.text) return { id: f.id, name: f.name, chars: existing.text.length, error }; // keep what was read before
    const status = retryable ? 'retry' : 'error';
    await saveEntry(f.id, { unit: unitCode, name: f.name, kind: f.kind, paper: f.paper, pages: 0, at: new Date().toISOString(), chars: 0, text: '', status, method: 'none' }, 'none', error);
    return { id: f.id, name: f.name, error };
  };
  let att;
  try {
    att = attachmentOf(await messageFor(f.channel_id, f.message_id), f.name);
  } catch (e) {
    return failed(e.message, Boolean(e.retryable));
  }
  if (!att) return failed('no attachment');
  const dl = await fetch(att.url);
  if (!dl.ok) return failed(`download ${dl.status}`, dl.status === 429);
  const buf = Buffer.from(await dl.arrayBuffer());
  let { pages, text, pageStarts, sections } = await extract(buf, att.filename);
  const ext = (att.filename.split('.').pop() || '').toLowerCase();
  let method = { pdf: 'pdf', docx: 'docx', pptx: 'pptx' }[ext] || (text ? 'text' : 'none');
  let status = 'done';
  let error = null;
  if (ext === 'pdf' && scanned(text, pages) && process.env.GEMINI_API_KEY) {
    if (buf.length > OCR_MAX_BYTES) error = 'too big to read as a scan (over 20 MB)';
    else if (!(await ocrAllowed())) status = 'queued';
    else {
      try {
        const out = await ocrPdf(buf);
        if (out.text.length > text.length) { text = out.text; pageStarts = undefined; method = 'ocr'; }
      } catch (e) {
        // Busy or nothing to read it with right now: keep the text layer and try the scan again on the next pass.
        if (e.retryable) status = 'queued';
        else error = `OCR failed: ${e.message}`;
      }
    }
  }
  if (!text && status === 'done') method = 'none';
  const entry = { unit: unitCode, name: f.name, kind: f.kind, paper: f.paper, pages, at: new Date().toISOString(), chars: text.length, text, status, method, ...(pageStarts && { pageStarts }), ...(sections && { sections }) };
  await saveEntry(f.id, entry, method, error);
  return { id: f.id, name: f.name, chars: text.length, method, error: error || (status === 'queued' ? 'waiting for tomorrow\'s OCR' : text.length ? null : 'no text (scanned?)') };
}

// Reads a unit's unread files for up to `budgetMs` (Vercel cuts a request off), so the app calls again until
// nothing is pending. One broken file is recorded with its error and the rest carry on.
export async function prepareUnit(files, unitCode, budgetMs = 45e3) {
  const started = Date.now();
  const results = [];
  for (const f of files.filter((x) => needsReading(x))) {
    if (Date.now() - started > budgetMs) break;
    const r = await ingestFile(f, unitCode).catch((e) => ({ id: f.id, name: f.name, error: e.message }));
    results.push(r);
    if (/\b429\b|rate limit/i.test(r.error || '')) break;
  }
  const pending = files.filter((x) => {
    const s = library.files[x.id]?.status;
    return (needsReading(x) && s !== 'queued') || s === 'retry';
  }).length;
  return { results, total: files.length, done: files.length - files.filter((x) => needsReading(x)).length, pending };
}
