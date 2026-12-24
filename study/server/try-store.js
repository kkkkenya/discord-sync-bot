// The store side of "Try this question" (try-question.js): reads the student's parsed papers, and the unit's hub papers
// for a room. Papers not yet split into questions are split on the way (no AI).
import { PUBLIC_ROOMS } from './defs.js';
import { library } from './ingest.js';
import { masteryMap } from './mastery.js';
import { nairobiDay, unitStage } from './plan.js';
import { isScheme } from './predict.js';
import { data, save } from './store.js';
import { needsFigure, paperName, pickRoomQuestion, pickTry, roomBlock } from './try-question.js';
import { PARSER_VERSION, papersOrExercises, parsePapers } from './weakspots.js';

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const hubPapers = (unit) => Object.entries(library.files).filter(([, e]) => e.unit === unit && e.paper && e.text && !e.local && !isScheme(e.name));

// a unit's papers as questions in the student's document, read again when the splitter has improved
function ready(unit) {
  const read = data.settings.papersRead ||= {};
  if (read[unit] === PARSER_VERSION || !hubPapers(unit).length) return;
  parsePapers(unit);
  read[unit] = PARSER_VERSION;
  save();
}

const shown = (q) => q && {
  id: q.id, unit: q.unit, title: data.units.find((u) => u.code === q.unit)?.title || '', topicId: q.topicId || null, topic: data.topics.find((t) => t.id === q.topicId)?.name || '',
  source: paperName(q.source, q.unit), year: q.year || null, type: q.type, number: q.number, marks: q.marks || null, text: q.text, fileId: q.fileId, page: q.page || null, figure: needsFigure(q),
};

export function tryQuestion({ unit = null, turn = 0, today }) {
  if (unit && !data.units.some((u) => u.code === unit)) throw bad('Pick one of your units first.');
  const units = data.units.map((u) => ({ code: u.code, days: unitStage(u, today).days }));
  for (const u of units) if (!unit || u.code === unit) ready(u.code);
  const weakness = Object.fromEntries(Object.entries(masteryMap(today)).map(([id, m]) => [id, 1 - m.U]));
  return { question: shown(pickTry({ questions: data.paperq, units, attempts: data.attempts, weakness, day: today, turn, unit })) };
}

// Chosen from the hub's papers, not the student's own list, so everyone taking the unit gets the same one.
// No unit: the one sitting soonest. units: what the student can switch to.
export function roomQuestion(room, asked, now = Date.now()) {
  if (!PUBLIC_ROOMS.some((r) => r.id === room)) throw bad('Pick one of the public rooms.');
  if (asked && !data.units.some((u) => u.code === asked)) throw bad('Pick one of your units first.');
  const days = (u) => { const d = unitStage(u, nairobiDay(new Date(now))).days; return d == null || d < 0 ? 999 : d; };
  const unit = asked || [...data.units].sort((a, b) => days(a) - days(b))[0]?.code || null;
  const all = hubPapers(unit).flatMap(([fileId, e]) => papersOrExercises(e.text).map((q) => ({ ...q, id: `${fileId}-${q.number}`, unit, fileId })));
  const pick = pickRoomQuestion(all, { room, unit, now });
  const mine = () => pick && data.paperq.find((q) => String(q.fileId) === String(pick.fileId) && q.number === pick.number);
  if (pick && !mine()) { parsePapers(unit); }
  return { question: shown(mine()) || null, block: roomBlock(room, now), unit, units: data.units.map((u) => ({ code: u.code, title: u.title || '' })) };
}
