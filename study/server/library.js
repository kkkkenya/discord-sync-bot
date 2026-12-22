// What the Study Hub bot already knows: unit titles (lib/units.json) and forum threads (lib/threads.json), the KU
// calendar (lib/config.js) and the file library in Supabase (past papers, CATs and notes the uploader posted to
// each unit's forum post).
import { readFileSync } from 'node:fs';
import { CALENDAR, GUILD_ID } from '../../lib/config.js';
import { db, enc } from '../../lib/db.js';
import { catalogue } from './cohort.js';
import { validUnit } from './defs.js';
import { groupByUnit, searchParams, SEARCH_LIMIT } from './hub-files.js';

const lib = (file) => JSON.parse(readFileSync(new URL(`../../lib/${file}`, import.meta.url), 'utf8'));
export const ALL_UNITS = catalogue(lib('units.json'), lib('threads.json'));

export const calendar = CALENDAR;

// The catalogue's name for a unit, never the one a student typed (shared material).
export const unitTitle = (code) => ALL_UNITS.find((u) => u.codes.includes(code))?.title || '';

// The next CAT week (or exams) that hasn't finished yet, as of Nairobi `today` (YYYY-MM-DD).
export function nextAssessment(today) {
  const all = [...CALENDAR.cats, CALENDAR.exams].sort((a, b) => a.start.localeCompare(b.start));
  return all.find((x) => x.end >= today) || null;
}

const link = (f) => `https://discord.com/channels/${GUILD_ID}/${f.channel_id}/${f.message_id}`;

const cache = new Map(); // unit code -> { at, files }
export async function filesFor(code) {
  const owner = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY;
  if (!owner) return { files: [], note: 'Supabase keys missing in pc/.env' };
  if (!validUnit(code)) return { files: [] };
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return { files: hit.files };
  const codes = ALL_UNITS.find((u) => u.codes.includes(code))?.codes || [code];
  const rows = await db.select('files', `select=id,name,kind,size,channel_id,message_id,created_at&unit_code=in.(${codes.map((c) => `"${enc(c)}"`).join(',')})&order=name`);
  const files = rows.map(shapeFile);
  cache.set(code, { at: Date.now(), files });
  return { files };
}

// paper: a past paper, CAT or test (by the uploader's kind, or by name for files posted by hand)
export const shapeFile = (f) => ({ id: f.id, name: f.name, kind: f.kind, size: f.size || null, unit: f.unit_code || undefined, channel_id: f.channel_id, message_id: f.message_id, url: link(f), paper: f.kind === 'paper' || /(?<![a-z])(cats?|exams?|papers?|tests?|quiz)(?![a-z])/i.test(f.name) });

// Every hub file whose name or unit code has all the words in `q`, grouped by unit (the Hub files page).
export async function searchFiles(q, { select = null } = {}) {
  const params = searchParams(q);
  if (!params) return { units: [], total: 0 };
  if (!select && !(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY)) return { units: [], total: 0, note: 'Supabase keys missing in pc/.env' };
  const rows = await (select || ((t, p) => db.select(t, p)))('files', params);
  const titles = new Map(ALL_UNITS.flatMap((u) => u.codes.map((c) => [c, u.title])));
  return { units: groupByUnit(rows.map(shapeFile), (c) => titles.get(c)), total: rows.length, more: rows.length >= SEARCH_LIMIT };
}
