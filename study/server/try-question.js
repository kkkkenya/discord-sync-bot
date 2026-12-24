// "Try this question": one real past-paper question for Today and the desktop's Home, and one question a block for
// everybody in an always-open study room. Pure, no AI: the caller passes the unit's parsed questions (weakspots.js).
import { createHash } from 'node:crypto';
import { PUBLIC_ROOMS } from './defs.js';

const MIN = 60, MAX = 1200; // characters: long enough to be a question, short enough for a card
const ASKS = /\?|\b(define|state|find|calculate|compute|derive|explain|show|determine|discuss|describe|prove|evaluate|solve|sketch|draw|design|obtain|estimate|express|write|compare|differentiate|integrate|outline|list|give)\b/i;
const NOT_A_QUESTION = /\buniversity\b|\binstructions\b|\banswer (all|any|question)\b|\bexaminations?\b/i;
const FIGURE = /\bfig(ure|\.)?\b|\bshown\b|\bdiagram\b|\btable\b|\bsketch(ed)? below\b/i;

// a scan read badly comes out as single letters: "d e t e r m i n e"
const garbled = (t) => { const w = t.split(/\s+/); return w.filter((x) => /^[a-z]$/i.test(x)).length / w.length > 0.3; };

export const needsFigure = (q) => FIGURE.test(q.text);
// a whole question from a paper on the hub: no books, nothing the student pasted, nothing cut short or unreadable
export function usable(q) {
  const t = String(q?.text || '').trim();
  return Boolean(q?.fileId) && !String(q.fileId).startsWith('paste-') && q.type !== 'Book'
    && t.length >= MIN && t.length <= MAX && !t.endsWith('…') && ASKS.test(t) && !NOT_A_QUESTION.test(t) && !garbled(t);
}

// "EMM 302 Exam 2024.pdf" as a student would say it: "Exam 2024" (the unit is shown beside it)
export const paperName = (source, unit) => {
  const t = String(source || '').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const [dept, no] = String(unit).split(' ');
  return t.replace(new RegExp(`^${dept}[\\s-]*${no}[\\s:,-]*`, 'i'), '').trim() || t;
};

const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);
const by = (f) => (a, b) => { const x = f(a), y = f(b); return x < y ? -1 : x > y ? 1 : 0; };

// The question for this student: the unit sitting soonest, then their weakest topic, those that read without a figure
// first. The same one all day; turn (0, 1, 2 …) is "Another". units: [{ code, days }], weakness: { topicId: 0-1 }.
export function pickTry({ questions, units, attempts = [], weakness = {}, day, turn = 0, unit = null }) {
  const done = new Set(attempts.map((a) => a.questionId));
  const days = new Map(units.filter((u) => u.days == null || u.days >= 0).map((u) => [u.code, u.days ?? 999]));
  const list = questions.filter((q) => days.has(q.unit) && (!unit || q.unit === unit) && !done.has(q.id) && usable(q))
    .sort(by((q) => hash(`${day}|${q.id}`)))
    .sort((a, b) => days.get(a.unit) - days.get(b.unit) || Number(needsFigure(a)) - Number(needsFigure(b)) || (weakness[b.topicId] ?? 0.5) - (weakness[a.topicId] ?? 0.5));
  return list.length ? list[Math.abs(Math.trunc(turn) || 0) % list.length] : null;
}

// Which block of a public room `now` is in, counted from 1970: the rooms run on the clock, so every phone agrees.
export const roomBlock = (room, now = Date.now()) => Math.floor(now / ((PUBLIC_ROOMS.find((r) => r.id === room) || PUBLIC_ROOMS[0]).block * 60e3));
// The room's question for one unit: chosen by the clock, so everyone taking the unit is on the same one with no host.
// None comes back until all have been shown.
export function pickRoomQuestion(questions, { room, unit, now = Date.now() }) {
  const all = questions.filter((q) => q.unit === unit && usable(q));
  const plain = all.filter((q) => !needsFigure(q));
  const list = (plain.length >= 3 ? plain : all).sort(by((q) => hash(`${room}|${q.id}`)));
  return list.length ? list[roomBlock(room, now) % list.length] : null;
}
