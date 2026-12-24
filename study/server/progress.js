// Strengths and weaknesses over time, for the chart on Insights and in the desktop app. It keeps no score of its own:
// a skill is a count of your checked answers (how many got through without that kind of mistake), and a unit is the
// Breakpoint model's understanding (understanding.js) read now and as it was. Pure: give it the student's document.
import { ERROR_TYPES } from './defs.js';
import { calibration, understand } from './understanding.js';

const DAY = 864e5;
const NOW_DAYS = 120; // "now" is about a semester; everything earlier is "before"
const UNIT_BACK_DAYS = 60;
const MIN_ANSWERS = 5; // fewer is not a score

const NAMES = {
  'concept-gap': 'Concepts', 'wrong-equation': 'Method', 'sign-convention': 'Signs', units: 'Units',
  'algebra-calculus': 'Maths', 'boundary-condition': 'Boundaries', 'misread-question': 'Reading',
};
export const SKILLS = ERROR_TYPES.map((e) => ({ id: e.id, name: NAMES[e.id] || e.label, mistake: e.label }));
// what any right answer needed; signs and boundary conditions count only where a step tests them
const ALWAYS = ['concept-gap', 'wrong-equation', 'units', 'algebra-calculus', 'misread-question'];

const time = (iso) => Date.parse(iso) || 0;

// { skill: { held, broke } }, each answer counted once a skill. A wrong answer counts only once the student marked
// where it broke; lessons (fromTutor) record a layer, not a kind of mistake, so they are not in here.
export function skillsIn(attempts) {
  const out = Object.fromEntries(SKILLS.map((s) => [s.id, { held: 0, broke: 0 }]));
  for (const a of attempts) {
    if (a.fromTutor) continue;
    const steps = a.checkpoints || [];
    if (a.verdict === 'right') {
      for (const id of new Set([...ALWAYS, ...steps.map((c) => c.errorType)])) if (out[id]) out[id].held++;
    } else if (a.verdict === 'wrong' && a.brokeAt && out[a.errorType]) {
      out[a.errorType].broke++;
      for (const id of new Set(steps.slice(0, a.brokeAt - 1).map((c) => c.errorType))) if (out[id] && id !== a.errorType) out[id].held++;
    }
  }
  return out;
}
const scoreOf = ({ held, broke }) => (held + broke >= MIN_ANSWERS ? Math.round((100 * held) / (held + broke)) : null);

// the half-year a moment falls in, by its Nairobi month
export function periodOf(at) {
  const [year, month] = new Date(at).toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' }).split('-').map(Number);
  const half = month <= 6 ? 1 : 2;
  return { id: `${year}-${half}`, label: `${half === 1 ? 'Jan to Jun' : 'Jul to Dec'} ${year}` };
}
function periodsBetween(from, to) {
  const out = [];
  let [y, h] = periodOf(from).id.split('-').map(Number);
  const last = periodOf(to).id;
  for (let i = 0; i < 20; i++) { // ten years
    out.push({ id: `${y}-${h}`, label: `${h === 1 ? 'Jan to Jun' : 'Jul to Dec'} ${y}` });
    if (out.at(-1).id === last) break;
    if (h === 2) { y++; h = 1; } else h = 2;
  }
  return out;
}

// the lists as they stood at `when`: nothing done later is in them
export function asOf(lists, when) {
  const was = (iso) => time(iso) <= when;
  return {
    ...lists,
    attempts: lists.attempts.filter((a) => was(a.at)),
    teach: lists.teach.filter((t) => was(t.at)),
    mocks: lists.mocks.filter((m) => was(m.finishedAt || m.at)),
    subtopics: lists.subtopics.map((s) => (s.auditAt && !was(s.auditAt) ? { ...s, auditAt: null } : s)),
  };
}

function unitScore(topics, lists, when) {
  const past = asOf(lists, when);
  const k = calibration(topics, past, when);
  const tried = topics.map((t) => understand(t, past, when, k)).filter((r) => r.tried);
  return { score: tried.length ? Math.round((100 * tried.reduce((n, r) => n + r.U, 0)) / tried.length) : null, tried: tried.length };
}

export function progress(doc, now = Date.now()) {
  const answers = doc.attempts.filter((a) => time(a.at) && time(a.at) <= now);
  const edge = now - NOW_DAYS * DAY;
  const recent = skillsIn(answers.filter((a) => time(a.at) > edge));
  const earlier = skillsIn(answers.filter((a) => time(a.at) <= edge));
  const first = answers.length ? answers.reduce((m, a) => Math.min(m, time(a.at)), now) : now;
  const periods = periodsBetween(first, now).map((p) => ({ ...p, skills: skillsIn(answers.filter((a) => periodOf(a.at).id === p.id)) }));
  const skills = SKILLS.map((s) => {
    const at = scoreOf(recent[s.id]), was = scoreOf(earlier[s.id]);
    return {
      ...s, now: at, before: was, change: at != null && was != null ? at - was : null,
      answers: recent[s.id].held + recent[s.id].broke, slips: recent[s.id].broke,
      history: periods.map((p) => ({ id: p.id, label: p.label, score: scoreOf(p.skills[s.id]) })),
    };
  });
  const scored = skills.filter((s) => s.now != null);
  const strongest = [...scored].sort((a, b) => b.now - a.now || b.answers - a.answers)[0] || null;
  const weakest = [...scored].sort((a, b) => a.now - b.now || b.answers - a.answers)[0] || null;
  const lists = { subtopics: doc.subtopics, teach: doc.teach || [], attempts: doc.attempts, mocks: doc.mocks, paperq: doc.paperq };
  const units = doc.units.map((u) => {
    const topics = doc.topics.filter((t) => t.unit === u.code);
    const at = unitScore(topics, lists, now), was = unitScore(topics, lists, now - UNIT_BACK_DAYS * DAY);
    return { code: u.code, title: u.title || '', now: at.score, before: was.score, tried: at.tried, topics: topics.length };
  }).filter((u) => u.now != null);
  const pick = (s) => s && { id: s.id, name: s.name, mistake: s.mistake, now: s.now };
  // one skill can't be both; all level means there is nothing to single out
  const level = !weakest || weakest.now === strongest.now;
  return { skills, strongest: pick(strongest), weakest: level ? null : pick(weakest), units, needed: MIN_ANSWERS, since: answers.length ? periods[0].label : null };
}
