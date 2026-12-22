// The dashboard's newer tabs (owner, 2026-12-05): the WhatsApp class-rep watcher, Crux metrics from Supabase, and
// adding files to the Drive Drop folder (the drive dumper sorts and posts them). Pure helpers first, then the glue.
import fs from 'node:fs';
import path from 'node:path';

const DAY = 86400000;
const nbDay = (ms) => new Date(ms + 3 * 3600000).toISOString().slice(0, 10); // Africa/Nairobi
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const label = (date) => { const d = new Date(`${date}T00:00:00Z`); return `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };

// ── uploads ──
export const UPLOAD_TYPES = /\.(pdf|docx?|pptx?|xlsx?|txt|md|jpe?g|png)$/i;
export const UPLOAD_MAX = 100 * 1024 * 1024;

/** Where an uploaded file goes: Drop\Dashboard\<unit>\<name> (no unit: Drop\Dashboard\<name>), or { error }. */
export function uploadTarget(drop, name, unit, units) {
  const base = path.win32.basename(String(name || '').replace(/\//g, '\\')).replace(/[<>:"|?*\x00-\x1f]/g, '_').trim().slice(0, 150);
  if (!base || base === '.' || base === '..') return { error: 'The file has no name.' };
  if (!UPLOAD_TYPES.test(base)) return { error: 'Add PDFs, Word, PowerPoint or Excel files, text, or photos (JPG, PNG).' };
  const u = String(unit || '').trim();
  if (u && !units.has(u)) return { error: `"${u}" is not a unit in the catalogue.` };
  return { path: path.win32.join(drop, 'Dashboard', ...(u ? [u] : []), base) };
}

function dropDir() {
  return path.join(process.env.DUMPER_DIR || 'G:\\My Drive\\Hub Dumper', 'Drop');
}

export function unitList(root) {
  const units = JSON.parse(fs.readFileSync(path.join(root, 'lib', 'units.json'), 'utf8'));
  return units.flatMap((u) => u.codes.map((code) => ({ code, title: u.title }))).sort((a, b) => a.code.localeCompare(b.code));
}

const freeName = (p, exists = fs.existsSync) => { let d = p; for (let n = 2; exists(d); n++) d = p.replace(/(\.[^.]+)?$/, (ext) => ` (${n})${ext || ''}`); return d; };
// When Google Drive isn't there (not running, signed out), uploads wait here and move into Drop once it's back.
// With Drive running but the internet down, Drop itself is the offline copy: Drive uploads it when it reconnects.
const outboxDir = (root) => path.join(root, 'ops', 'data', 'outbox');
const driveUp = (drop) => fs.existsSync(path.dirname(drop));

/** The raw request body (one file) into the Drop folder (or the outbox while Drive is away), as .part first so
 * the dumper never reads half a file. */
export async function saveUpload(root, req, q) {
  const units = new Set(unitList(root).map((u) => u.code));
  const drop = dropDir();
  const queued = !driveUp(drop);
  const base = queued ? outboxDir(root) : drop;
  const t = uploadTarget(base, q.get('name'), q.get('unit'), units);
  if (t.error) throw Object.assign(new Error(t.error), { status: 400 });
  const size = Number(req.headers['content-length'] || 0);
  if (size > UPLOAD_MAX) throw Object.assign(new Error('Files up to 100 MB.'), { status: 413 });
  fs.mkdirSync(path.dirname(t.path), { recursive: true });
  // a name being uploaded right now is taken too (its .part file, made here before anything is awaited)
  const dest = freeName(t.path, (p) => fs.existsSync(p) || fs.existsSync(`${p}.part`));
  const part = `${dest}.part`;
  fs.closeSync(fs.openSync(part, 'wx'));
  const out = fs.createWriteStream(part);
  let failed = null;
  out.on('error', (e) => { failed = e; }); // disk full, Drive gone: the upload fails, not the dashboard
  let got = 0;
  try {
    for await (const chunk of req) {
      got += chunk.length;
      if (got > UPLOAD_MAX) throw Object.assign(new Error('Files up to 100 MB.'), { status: 413 });
      if (failed) throw failed;
      if (!out.write(chunk)) await new Promise((ok, no) => { out.once('drain', ok); out.once('error', no); });
    }
    await new Promise((ok, no) => out.end((e) => (e ? no(e) : ok())));
    fs.renameSync(part, dest);
  } catch (e) {
    out.destroy();
    fs.rmSync(part, { force: true });
    throw e;
  }
  return { ok: true, queued, saved: path.relative(base, dest), bytes: got };
}

function walkFiles(dir, depth = 0, out = []) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of list) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 4) walkFiles(p, depth + 1, out);
    else if (e.isFile() && !e.name.endsWith('.part')) out.push(p);
  }
  return out;
}

/** Moves waiting outbox files into Drop, same folders, once Drive is there. Returns how many moved. */
export function flushOutbox(root, drop = dropDir()) {
  const box = outboxDir(root);
  if (!driveUp(drop) || !fs.existsSync(box)) return 0;
  let moved = 0;
  for (const src of walkFiles(box)) {
    const dest = freeName(path.join(drop, path.relative(box, src)));
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, `${dest}.part`); // across drives: copy, then rename, so the dumper never sees half a file
      fs.renameSync(`${dest}.part`, dest);
      fs.rmSync(src);
      moved++;
    } catch (e) {
      fs.rmSync(`${dest}.part`, { force: true });
      console.log(`outbox: couldn't move ${path.relative(box, src)} (${e.code || e.message}); trying again in a minute`);
    }
  }
  return moved;
}

export function outboxList(root) {
  const box = outboxDir(root);
  return walkFiles(box).map((p) => { const st = fs.statSync(p); return { name: path.relative(box, p), bytes: st.size, at: st.mtime.toISOString() }; });
}

/** What's waiting in Drop (newest first) and how many files sit in Problems. */
export function dropStatus(root) {
  return { ...dropOnly(), queued: root ? outboxList(root) : [] };
}

function dropOnly() {
  const drop = dropDir();
  const files = [];
  const walk = (dir, depth = 0) => {
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() && depth < 4) walk(p, depth + 1);
      else if (e.isFile() && !e.name.endsWith('.part')) { const st = fs.statSync(p); files.push({ name: path.relative(drop, p), bytes: st.size, at: st.mtime.toISOString() }); }
    }
  };
  walk(drop);
  let problems = 0;
  try { problems = fs.readdirSync(path.join(path.dirname(drop), 'Problems')).length; } catch { /* none */ }
  files.sort((a, b) => b.at.localeCompare(a.at));
  return { drop, waiting: files.length, recent: files.slice(0, 25), problems, available: fs.existsSync(drop) };
}

// ── class-rep watcher ──
export function repSummary(state, { pausedFile = false, log = [], now = Date.now() } = {}) {
  const today = nbDay(now);
  return {
    paused: Boolean(state.paused || pausedFile),
    pausedFrom: state.paused ? 'WhatsApp ("rep resume" there to undo)' : pausedFile ? 'the dashboard' : null,
    postsToday: state.posts?.date === today ? state.posts.count : 0,
    waiting: (state.buffer || []).length,
    held: (state.held || []).length,
    upcoming: (state.events || []).filter((e) => e.date && e.date >= today).sort((a, b) => a.date.localeCompare(b.date))
      .map((e) => ({ kind: e.kind, unit: e.unit, title: e.title, day: label(e.date), time: e.time || '', place: e.place || '', from: e.source?.group || '' })),
    linked: Object.entries(state.linked || {}).map(([unit, at]) => ({ unit, at: new Date(at).toISOString() })),
    log: log.filter((l) => l.includes('[rep]')).slice(-40),
  };
}

export function repStatus(root) {
  const data = path.join(root, 'whatsapp', 'data');
  let state = {};
  try { state = JSON.parse(fs.readFileSync(path.join(data, 'rep-state.json'), 'utf8')); } catch { /* not started yet */ }
  const day = nbDay(Date.now());
  let log = [];
  try { log = fs.readFileSync(path.join(data, 'logs', `${day}.log`), 'utf8').split(/\r?\n/); } catch { /* no log today */ }
  return repSummary(state, { pausedFile: fs.existsSync(path.join(data, 'rep-paused')), log });
}

export function setRepPaused(root, paused) {
  const f = path.join(root, 'whatsapp', 'data', 'rep-paused');
  if (paused) fs.writeFileSync(f, new Date().toISOString()); else fs.rmSync(f, { force: true });
  return repStatus(root);
}

// ── Crux metrics ──
export function aggregateCrux({ sessions = [], recent = [], usage = [], now = Date.now() }) {
  const since = (days) => nbDay(now - days * DAY);
  const in30 = sessions.filter((s) => nbDay(Date.parse(s.created_at)) >= since(30));
  const byUnit = new Map();
  for (const s of in30) {
    const u = s.unit || 'No unit';
    const e = byUnit.get(u) || { unit: u, sessions: 0, users: new Set() };
    e.sessions++; e.users.add(s.user_id);
    byUnit.set(u, e);
  }
  const units = [...byUnit.values()].map((e) => ({ unit: e.unit, sessions: e.sessions, students: e.users.size })).sort((a, b) => b.sessions - a.sessions || a.unit.localeCompare(b.unit));
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const day = nbDay(now - i * DAY);
    days.push({
      day,
      sessions: sessions.filter((s) => nbDay(Date.parse(s.created_at)) === day).length,
      downloads: usage.filter((u) => u.day === day && u.kind === 'download').reduce((n, u) => n + u.count, 0),
      answers: usage.filter((u) => u.day === day && u.kind === 'ai').reduce((n, u) => n + u.count, 0),
    });
  }
  const files = new Map();
  for (const r of recent) for (const s of r.sources || []) if (s?.name) files.set(s.name, (files.get(s.name) || 0) + 1);
  return {
    units: units.slice(0, 20),
    days,
    students7: new Set(sessions.filter((s) => nbDay(Date.parse(s.created_at)) >= since(7)).map((s) => s.user_id)).size,
    students30: new Set(in30.map((s) => s.user_id)).size,
    sessions30: in30.length,
    files: [...files].map(([name, n]) => ({ name, sessions: n })).sort((a, b) => b.sessions - a.sessions).slice(0, 15),
    answers7: usage.filter((u) => u.kind === 'ai' && u.day >= since(7)).reduce((n, u) => n + u.count, 0),
    downloads7: usage.filter((u) => u.kind === 'download' && u.day >= since(7)).reduce((n, u) => n + u.count, 0),
  };
}

export async function cruxMetrics(root) {
  const cache = path.join(root, 'ops', 'data', 'crux-cache.json');
  try {
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) throw Object.assign(new Error('Supabase keys missing in pc/.env.'), { status: 409 });
    const { db } = await import('../../lib/db.js');
    const from = new Date(Date.now() - 31 * DAY).toISOString();
    const [sessions, recent, usage, answers] = await Promise.all([
      db.select('crux_sessions', `select=unit,kind,user_id,created_at&created_at=gte.${from}&order=created_at.desc&limit=3000`),
      // the files each recent session was built on (names only are used; the text comes along, so keep this small)
      db.select('crux_sessions', `select=sources:record->sources&created_at=gte.${from}&order=created_at.desc&limit=40`),
      db.select('crux_usage', `select=user_id,day,kind,count&day=gte.${from.slice(0, 10)}&user_id=neq.global&limit=10000`),
      // the tutor's answers are counted in crux_ai_usage (one row per student and day)
      db.select('crux_ai_usage', `select=user_id,day,answers&day=gte.${from.slice(0, 10)}&limit=10000`),
    ]);
    const all = [...usage, ...answers.filter((a) => a.answers > 0).map((a) => ({ user_id: a.user_id, day: a.day, kind: 'ai', count: a.answers }))];
    const m = { ...aggregateCrux({ sessions, recent, usage: all }), note: 'Which Hub file a student downloads is not recorded yet: downloads are counts per day.', at: new Date().toISOString() };
    writeCache(cache, m);
    return m;
  } catch (e) {
    // offline: the last numbers that came through, marked with when
    const old = readCache(cache);
    if (!old) throw e;
    return { ...old, stale: true, note: `Offline (${e.message.slice(0, 80)}): these are the numbers from ${old.at}.` };
  }
}

function writeCache(file, data) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(`${file}.tmp`, JSON.stringify(data)); fs.renameSync(`${file}.tmp`, file); } catch { /* disk busy: next time */ }
}
function readCache(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }

// ── analytics (the Analytics tab) ──
const lastDays = (n, now) => Array.from({ length: n }, (_, i) => nbDay(now - (n - 1 - i) * DAY));
const tally = (days, list) => { const m = new Map(days.map((d) => [d, 0])); for (const d of list) if (m.has(d)) m.set(d, m.get(d) + 1); return days.map((day) => ({ day, n: m.get(day) })); };
const tsOf = (v) => (v && typeof v === 'object' ? (v.high || 0) * 2 ** 32 + (v.low >>> 0) : Number(v || 0)) * 1000;

/** Files the WhatsApp reader copied, per group and per day the file was shared (the reader keeps no copy time). */
export function aggregateWhatsApp({ groups = [], store = {}, done = {}, now = Date.now() }) {
  const days = lastDays(30, now);
  const per = groups.map((g) => {
    const msgs = Object.values(store[g.id] || {});
    const media = msgs.filter((m) => m?.message && (m.message.documentMessage || m.message.imageMessage || m.message.documentWithCaptionMessage));
    const copied = media.filter((m) => done[m.key?.id] === 'ok');
    return { name: g.name.trim(), label: g.label, photos: Boolean(g.photos), seen: media.length, copied: copied.length, when: copied.map((m) => nbDay(tsOf(m.messageTimestamp))) };
  });
  return {
    groups: per.map(({ when, ...g }) => g).sort((a, b) => b.copied - a.copied || a.name.localeCompare(b.name)),
    days: tally(days, per.flatMap((g) => g.when)),
    total: per.reduce((n, g) => n + g.copied, 0),
  };
}

/** Starts and crashes per day from a supervisor restarts.log (start pid / exit code lines). */
export function restartDays(lines, now = Date.now(), n = 14) {
  const days = lastDays(n, now);
  const at = (re) => lines.filter((l) => re.test(l)).map((l) => nbDay(Date.parse(l.slice(0, 24))));
  const exits = tally(days, at(/ exit code /));
  return days.map((day, i) => ({ day, n: exits[i].n }));
}

/** What the class-rep watcher decided, from its log lines. */
export function repDecisions(lines) {
  const out = { post: 0, remember: 0, self: 0, hold: 0, skip: 0, sent: 0 };
  for (const l of lines) {
    const m = l.match(/\[rep\] (post|remember|self|hold|skip): /);
    if (m) out[m[1]]++;
    if (/\[rep\] sent to (?!you)/.test(l)) out.sent++;
  }
  return out;
}

/** Hub files posted per day and per unit, and /log entries per day. */
export function aggregateHub({ files = [], logs = [], now = Date.now() }) {
  const days = lastDays(30, now);
  const units = new Map();
  for (const f of files) { const u = f.unit_code || 'Books and general'; units.set(u, (units.get(u) || 0) + 1); }
  return {
    files: tally(days, files.map((f) => nbDay(Date.parse(f.created_at)))),
    units: [...units].map(([unit, n]) => ({ unit, n })).sort((a, b) => b.n - a.n || a.unit.localeCompare(b.unit)).slice(0, 12),
    logs: tally(days, logs.map((l) => l.day)),
    loggers: new Set(logs.map((l) => l.user_id)).size,
  };
}

const readLines = (file) => { try { return fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch { return []; } };
const readJson = (file, f) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return f; } };

export async function analytics(root) {
  const now = Date.now();
  const wa = path.join(root, 'whatsapp', 'data');
  const whatsapp = aggregateWhatsApp({ groups: readJson(path.join(wa, 'groups.json'), []), store: readJson(path.join(wa, 'messages.json'), {}), done: readJson(path.join(wa, 'state.json'), {}).done || {}, now });
  const watched = readJson(path.join(wa, 'rep.json'), {}).watch || ['MECH ENGINEERING Communication', 'MechEs Engineering Hub', 'MECHANICAL DEPT CLASSREPS', 'KU S.E.T CLASS REPS FORUM'];
  const repLines = lastDays(14, now).flatMap((d) => readLines(path.join(wa, 'logs', `${d}.log`)));
  const bots = ['pc', 'community', 'whatsapp', 'ops'].map((dir) => ({ bot: { pc: 'drive dumper', ops: 'dashboard' }[dir] || dir, days: restartDays(readLines(path.join(root, dir, 'data', 'logs', 'restarts.log')), now) }));
  let hub = null, hubNote = '';
  const cache = path.join(root, 'ops', 'data', 'hub-cache.json');
  try {
    const { db } = await import('../../lib/db.js');
    const from = new Date(now - 31 * DAY).toISOString();
    const [files, logs] = await Promise.all([
      db.select('files', `select=unit_code,created_at&created_at=gte.${from}&limit=20000`),
      db.select('log_entries', `select=user_id,day&day=gte.${from.slice(0, 10)}&limit=20000`),
    ]);
    hub = { ...aggregateHub({ files, logs, now }), at: new Date(now).toISOString() };
    writeCache(cache, hub);
  } catch (e) {
    hub = readCache(cache);
    hubNote = hub ? `Offline: Hub numbers from ${hub.at}.` : `Hub numbers need the internet (${e.message.slice(0, 80)}).`;
  }
  return { whatsapp: { ...whatsapp, watched }, rep: repDecisions(repLines), bots, hub, hubNote };
}
