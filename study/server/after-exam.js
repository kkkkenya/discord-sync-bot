// After a CAT or exam: the first time a student opens Crux once the day has passed, it asks how the paper went and
// offers to add the paper to the hub. Only for dates the student set (the calendar's guess is not a sitting).
import { isDay, daysBetween } from './plan.js';

export const HOW = ['good', 'okay', 'hard', 'skipped']; // 'skipped': closed without answering, never asked again
const ASK_DAYS = 14;
const NOTE = 500;
const bad = (message) => Object.assign(new Error(message), { status: 400 });

// [{ unit, title, date }], the latest paper first. doc.exams: [{ unit, date, how, note, at }]
export function examsToAsk(doc, today) {
  const told = new Set((doc.exams || []).map((e) => `${e.unit}|${e.date}`));
  return doc.units.filter((u) => isDay(u.catDate) && !told.has(`${u.code}|${u.catDate}`))
    .map((u) => ({ unit: u.code, title: u.title || '', date: u.catDate, ago: daysBetween(u.catDate, today) }))
    .filter((x) => x.ago >= 1 && x.ago <= ASK_DAYS)
    .sort((a, b) => a.ago - b.ago)
    .map(({ ago, ...x }) => x);
}

// Answers from an exported file ("Bring data back"): only the papers this document has no answer for. Returns how many.
export function mergeExams(doc, rows) {
  const have = new Set((doc.exams || []).map((e) => `${e.unit}|${e.date}`));
  let added = 0;
  for (const e of Array.isArray(rows) ? rows : []) {
    if (!e || !doc.units.some((u) => u.code === e.unit) || !isDay(e.date) || !HOW.includes(e.how) || have.has(`${e.unit}|${e.date}`)) continue;
    const note = String(e.note || '').trim().slice(0, NOTE);
    doc.exams.push({ unit: e.unit, date: e.date, how: e.how, at: String(e.at || '').slice(0, 30), ...(note && { note }) });
    have.add(`${e.unit}|${e.date}`);
    added++;
  }
  return added;
}

// Saves one answer in doc.exams, once a paper. The caller saves the document.
export function tellExam(doc, { unit, date, how, note } = {}, at = new Date().toISOString()) {
  const u = doc.units.find((x) => x.code === unit);
  if (!u || u.catDate !== date || !isDay(date)) throw bad('Pick one of your papers first.');
  if (!HOW.includes(how)) throw bad('Say if it was good, okay or hard.');
  const row = { unit, date, how, at, ...(String(note || '').trim() && { note: String(note).trim().slice(0, NOTE) }) };
  doc.exams = [...(doc.exams || []).filter((e) => !(e.unit === unit && e.date === date)), row];
  return row;
}
