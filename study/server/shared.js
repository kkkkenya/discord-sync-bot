// The shared unit library (fixplan D1). Students in the same unit sit the same CAT, so work that comes from the hub
// files is done once per unit and shared: the topic list, and each past-paper question's worked checkpoints. Shared
// rows only ever hold material derived from files and papers, never what a student wrote about themselves. Using a
// shared list copies it into your own document, so your edits stay private.
import { createHash, randomUUID } from 'node:crypto';
import { db, enc } from '../../lib/db.js';
import { shouldReplace } from './gold.js';
import { remote } from './ingest.js';

const memory = { units: new Map(), questions: new Map() }; // local runs and tests
const MIN_TOPICS = 3; // a list this short isn't worth sharing yet

// ---- topic lists: crux_unit_kb (one row per unit) ----
let allListsCache = null; // { at, map }
const ALL_LISTS_TTL = 10 * 60 * 1000;

export async function classList(unit) {
  if (!remote()) return memory.units.get(unit) || null;
  const [row] = await db.select('crux_unit_kb', `unit_code=eq.${enc(unit)}&select=topics,updated_at`);
  return row ? { topics: row.topics, at: row.updated_at } : null;
}

export async function allClassLists() {
  if (!remote()) return Object.fromEntries([...memory.units.entries()].map(([u, v]) => [u, v.topics || []]));
  if (allListsCache && Date.now() - allListsCache.at < ALL_LISTS_TTL) return allListsCache.map;
  const rows = await db.select('crux_unit_kb', 'select=unit_code,topics').catch(() => []);
  const map = Object.fromEntries((rows || []).map((r) => [r.unit_code, r.topics || []]));
  allListsCache = { at: Date.now(), map };
  return map;
}

// a student's list for a unit, in outline order: [{ name, subtopics: [names] }]
export function listOf(doc, unit) {
  return doc.topics.filter((t) => t.unit === unit).sort((a, b) => (a.order || 0) - (b.order || 0)).map((t) => ({
    name: t.name,
    subtopics: doc.subtopics.filter((s) => s.topicId === t.id).sort((a, b) => (a.order || 0) - (b.order || 0)).map((s) => s.name),
  }));
}

// The first student with a real list for a unit shares it; after that only the owner can replace it.
export async function offerList(unit, topics, userId, { force = false } = {}) {
  if (topics.length < MIN_TOPICS) return null;
  const have = await classList(unit);
  if (have && !force) return have;
  // names reach other students' screens and prompts: cut to the size of a real one
  topics = topics.slice(0, 40).map((t) => ({ name: String(t.name).slice(0, 80), subtopics: (t.subtopics || []).slice(0, 40).map((s) => String(s).slice(0, 120)) }));
  const at = new Date().toISOString();
  if (!remote()) memory.units.set(unit, { topics, at });
  else {
    await db.upsert('crux_unit_kb', [{ unit_code: unit, topics, updated_by: userId, updated_at: at }], 'unit_code');
    allListsCache = null;
  }
  return { topics, at };
}

// ---- worked checkpoints: crux_question_kb (one row per question, keyed by unit and wording) ----
export const questionKey = (unit, text) => createHash('sha1').update(`${unit}|${String(text).toLowerCase().replace(/\s+/g, ' ').trim()}`).digest('hex');

// A row: { checkpoints, level, model, answer, solution, flagged } (fixplan-e E1). level 'key' | 'agreed' | 'single'
// (server/gold.js); answer and solution (the full worked solution) come from tools/gold.js. A database that hasn't run
// the E1 SQL yet still shares checkpoints the old way, and says so once in the log.
let oldTable = false;
const isColumnError = (e) => /column|42703|PGRST204/i.test(e?.message || '');
const noteOldTable = (e) => { if (!oldTable) console.error('crux_question_kb has no E1 columns yet (run the E1 SQL in supabase/crux.sql):', e.message); oldTable = true; };
const rowOf = (r) => (r && (r.checkpoints?.length || r.solution) ? { checkpoints: r.checkpoints || [], level: r.level || 'single', model: r.model || null, answer: r.answer || null, solution: r.solution || null, flagged: r.flagged || 0 } : null);

export async function sharedSolution(unit, text) {
  const key = questionKey(unit, text);
  if (!remote()) return rowOf(memory.questions.get(key));
  if (!oldTable) {
    try {
      const [row] = await db.select('crux_question_kb', `qkey=eq.${key}&select=checkpoints,level,model,answer,solution,flagged`);
      return rowOf(row);
    } catch (e) { if (!isColumnError(e)) { console.error('crux_question_kb read:', e.message); return null; } noteOldTable(e); }
  }
  const [row] = await db.select('crux_question_kb', `qkey=eq.${key}&select=checkpoints`).catch(() => []);
  return rowOf(row);
}

// Writes only when the write rule allows it (gold.js shouldReplace): a cheap solve never replaces a checked one.
// meta: { level = 'single', model, answer, solution }. Returns true when it wrote.
export async function shareSolution(unit, text, checkpoints, { level = 'single', model = null, answer = null, solution = null } = {}) {
  const incoming = { checkpoints: checkpoints || [], level, model, answer, solution };
  if (!incoming.checkpoints.length && !solution) return false;
  const key = questionKey(unit, text);
  const stored = await sharedSolution(unit, text);
  if (!shouldReplace(stored, incoming)) return false;
  if (!remote()) { memory.questions.set(key, { ...incoming, flagged: 0 }); return true; }
  const at = new Date().toISOString();
  if (!oldTable) {
    try {
      await db.upsert('crux_question_kb', [{ qkey: key, unit_code: unit, ...incoming, flagged: 0, updated_at: at }], 'qkey');
      return true;
    } catch (e) { if (!isColumnError(e)) { console.error('crux_question_kb write:', e.message); return false; } noteOldTable(e); }
  }
  if (stored || !incoming.checkpoints.length) return false; // the old table can't tell levels apart: first one stays
  await db.upsert('crux_question_kb', [{ qkey: key, unit_code: unit, checkpoints: incoming.checkpoints, updated_at: at }], 'qkey').catch((e) => console.error('crux_question_kb write:', e.message));
  return true;
}

// A student disputed a shared solution: one more flag (atomic, in SQL). The student's id is never stored here.
export async function flagSolution(unit, text) {
  const key = questionKey(unit, text);
  if (!remote()) { const r = memory.questions.get(key); if (r) r.flagged = (r.flagged || 0) + 1; return r?.flagged ?? null; }
  return db.rpc('crux_flag_question', { p_qkey: key }).catch((e) => { console.error('crux_flag_question:', e.message); return null; });
}

export const usesOldTable = () => oldTable;

export const resetSharedForTests = () => { memory.units.clear(); memory.questions.clear(); oldTable = false; allListsCache = null; };

// ---- sheets: crux_kit_kb (ladders and recipes per unit, kind, stage and topic) ----
// Trap sheets are never shared: they carry the student's own recurring mistakes.
export const SHARED_KITS = ['ladder', 'recipes'];
const memoryKits = new Map();
export const kitKey = (unit, kind, stage, topic = '') => `${unit}|${kind}|${stage}|${topic.toLowerCase()}`;

export async function sharedKit(key) {
  if (!remote()) return memoryKits.get(key) || null;
  const [row] = await db.select('crux_kit_kb', `kkey=eq.${enc(key)}&select=content`).catch(() => []);
  return row?.content || null;
}

export async function shareKit(key, unit, content) {
  if (!remote()) { memoryKits.set(key, content); return; }
  await db.upsert('crux_kit_kb', [{ kkey: key, unit_code: unit, content, updated_at: new Date().toISOString() }], 'kkey').catch(() => {});
}

// ---- class hints: crux_class_hints (only hints marked "the whole class heard this") ----
// Topics travel as names (topic ids are private to each student). Who confirmed is kept for the count and is never
// sent to the app.
const memoryHints = [];
const shape = (h, userId) => ({ id: h.id, kind: h.kind, text: h.text, topics: h.topics || [], count: (h.by_ids || []).length, mine: (h.by_ids || []).includes(userId), at: h.created_at });

export async function classHints(unit, userId) {
  if (!remote()) return memoryHints.filter((h) => h.unit_code === unit).map((h) => shape(h, userId));
  const rows = await db.select('crux_class_hints', `unit_code=eq.${enc(unit)}&select=id,kind,text,topics,by_ids,created_at&order=created_at.desc&limit=20`).catch(() => []);
  return rows.map((h) => shape(h, userId)).sort((a, b) => b.count - a.count);
}

export async function shareHint(unit, { kind, text, topics = [] }, userId) {
  const row = { unit_code: unit, kind, text: String(text).trim().slice(0, 280), topics: topics.slice(0, 6), by_ids: [userId], created_at: new Date().toISOString() };
  if (!remote()) memoryHints.push({ id: randomUUID(), ...row });
  else await db.insert('crux_class_hints', [row]);
  return classHints(unit, userId);
}

// The owner takes a hint down.
export async function removeHint(id) {
  if (!remote()) {
    const i = memoryHints.findIndex((h) => h.id === String(id));
    return i >= 0 && memoryHints.splice(i, 1).length > 0;
  }
  return (await db.remove('crux_class_hints', `id=eq.${enc(id)}`)).length > 0;
}

// "I heard it too": adds you to the count once. Returns the hint (so the app can copy it into your own hints).
export async function confirmHint(id, userId) {
  if (!remote()) {
    const h = memoryHints.find((x) => x.id === String(id));
    if (h && !h.by_ids.includes(userId)) h.by_ids.push(userId);
    return h || null;
  }
  const [h] = await db.select('crux_class_hints', `id=eq.${enc(id)}&select=id,unit_code,kind,text,topics,by_ids`);
  if (!h) return null;
  if (!h.by_ids.includes(userId)) await db.update('crux_class_hints', `id=eq.${enc(id)}`, { by_ids: [...h.by_ids, userId] });
  return h;
}

export const resetMoreSharedForTests = () => { memoryKits.clear(); memoryHints.length = 0; };
