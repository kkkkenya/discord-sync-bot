// The intake (fixplan-j §3.11): eight short questions, up to three follow-ups about the student's own answers and
// material, then a week-by-week plan of sessions. Two structured() calls, paid by the owner (not in USES_AI),
// limited to INTAKE.perDay plans a Nairobi day. Not a scheduler: dates come from the answers; Breakpoint still
// decides what is weak. `ai` is injected as ai(schema, system, content) so tests need no model.
import { structured } from './ai.js';
import { INTAKE } from './defs.js';
import { isDay, nairobiDay } from './plan.js';

export const QUESTIONS = [
  { id: 'units', ask: 'Which units are you studying this semester?' },
  { id: 'dates', ask: 'When is the next CAT or exam for each unit?' },
  { id: 'hours', ask: 'How many hours a day can you study, and on which days?' },
  { id: 'confidence', ask: 'How sure are you of each topic?' },
  { id: 'goal', ask: 'What are you aiming for: a pass, a B or an A?' },
  { id: 'material', ask: 'What do you have to study from?' },
  { id: 'style', ask: 'How do you learn best?' },
  { id: 'data', ask: 'How much data can you use?' },
];

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const GOALS = ['pass', 'B', 'A'];
export const MATERIALS = ['hub', 'own', 'none'];
export const STYLE_IDS = ['example-first', 'questions-first', 'explanation-first'];
export const DATA_IDS = ['low', 'normal'];
export const LEVELS = ['solid', 'shaky', 'stuck'];
const STEP_KINDS = ['teach', 'practice'];
const MAX_UNITS = 12;
const MAX_STEPS = 80;

const text = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// Raw answers from the phone → answers with every bad value dropped. A skipped question is simply missing.
export function cleanAnswers(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  const units = [...new Set((Array.isArray(a.units) ? a.units : []).map((u) => text(u, 20)).filter(Boolean))].slice(0, MAX_UNITS);
  if (units.length) out.units = units;
  const known = new Set(units);
  if (a.dates && typeof a.dates === 'object') {
    const dates = {};
    for (const [u, d] of Object.entries(a.dates)) if (known.has(u) && isDay(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`))) dates[u] = d;
    if (Object.keys(dates).length) out.dates = dates;
  }
  if (a.hours && typeof a.hours === 'object') {
    const hours = {};
    const perDay = Number(a.hours.perDay);
    if (Number.isFinite(perDay) && perDay > 0) hours.perDay = Math.min(16, Math.round(perDay * 2) / 2);
    const days = [...new Set((Array.isArray(a.hours.days) ? a.hours.days : []).filter((d) => DAYS.includes(d)))];
    if (days.length) hours.days = days;
    if (Object.keys(hours).length) out.hours = hours;
  }
  if (a.confidence && typeof a.confidence === 'object') {
    const confidence = {};
    for (const [u, topics] of Object.entries(a.confidence)) {
      if (!known.has(u) || !topics || typeof topics !== 'object') continue;
      const row = {};
      for (const [t, level] of Object.entries(topics)) if (LEVELS.includes(level) && text(t, 80)) row[text(t, 80)] = level;
      if (Object.keys(row).length) confidence[u] = row;
    }
    if (Object.keys(confidence).length) out.confidence = confidence;
  }
  if (GOALS.includes(a.goal)) out.goal = a.goal;
  if (MATERIALS.includes(a.material)) out.material = a.material;
  if (STYLE_IDS.includes(a.style)) out.style = a.style;
  if (DATA_IDS.includes(a.data)) out.data = a.data;
  return out;
}

const FOLLOW_SCHEMA = {
  type: 'object',
  properties: { questions: { type: 'array', items: { type: 'string' }, description: `At most ${INTAKE.maxFollowUps} short questions.` } },
  required: ['questions'],
  additionalProperties: false,
};
const FOLLOW_SYSTEM = `You are a study coach for a Kenyan engineering student. They just answered a short questionnaire about this semester.
Ask at most ${INTAKE.maxFollowUps} follow-up questions that would change the study plan. Ground every question in THEIR answers and material: name their unit, the topic they marked stuck or shaky, or the date they gave. Do not repeat a question they already answered. Do not ask about anything generic.
Each question is one plain sentence, under 120 characters, that a tired student can answer in a few words on a phone. No greetings, no numbering.`;

// Up to INTAKE.maxFollowUps questions about this student's answers: one model call.
export async function followUps(answers, { ai = structured } = {}) {
  const out = await ai(FOLLOW_SCHEMA, FOLLOW_SYSTEM, JSON.stringify({ answers: cleanAnswers(answers) }), 800);
  const list = Array.isArray(out?.questions) ? out.questions : [];
  return list.map((q) => text(q, 160)).filter(Boolean).slice(0, INTAKE.maxFollowUps);
}

const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    weeks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          start: { type: 'string', description: 'The Monday of the week, YYYY-MM-DD.' },
          steps: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Unique short id: s1, s2, ...' },
                unit: { type: 'string', description: "One of the student's unit codes, exactly as given." },
                topic: { type: 'string' },
                kind: { type: 'string', enum: STEP_KINDS },
                minutes: { type: 'integer', description: '10 to 120.' },
                why: { type: 'string', description: 'One plain sentence naming their own answer that led to this step.' },
              },
              required: ['id', 'unit', 'topic', 'kind', 'minutes', 'why'],
              additionalProperties: false,
            },
          },
        },
        required: ['start', 'steps'],
        additionalProperties: false,
      },
    },
  },
  required: ['weeks'],
  additionalProperties: false,
};
const PLAN_SYSTEM = `You make a week-by-week study plan for a Kenyan engineering student from their answers.
Each step is one study session: kind "teach" (learn a topic) or "practice" (work problems), 10 to 120 minutes, for one of THEIR units only.
Rules:
- Start from the week containing today. Weeks start on a Monday.
- Fit the minutes of each week inside their hours a day and their study days.
- Never put a step in a week that starts after that unit's exam date. Put the weakest topics (stuck, then shaky) first, and end each unit with practice before its date.
- Match their goal (pass, B or A), and lead with their preferred style: example first, questions first or explanation first.
- If they are on low data, keep sessions short and few.
- Every "why" is one plain sentence that points to something they told you. No filler, no praise.
- Use unique ids s1, s2, s3 across the whole plan.`;

// Clean the model's plan against the student's answers: only their units, teach|practice, minutes 10 to 120,
// unique ids, no step in a week that starts after that unit's exam date, no empty week.
export function cleanPlan(raw, answers) {
  const units = new Set(answers.units || []);
  const seen = new Set();
  let count = 0;
  const weeks = [];
  for (const w of Array.isArray(raw?.weeks) ? raw.weeks : []) {
    if (!isDay(w?.start)) continue;
    const steps = [];
    for (const s of Array.isArray(w.steps) ? w.steps : []) {
      const id = text(s?.id, 24);
      if (!id || seen.has(id) || !units.has(s?.unit) || !STEP_KINDS.includes(s?.kind)) continue;
      const exam = answers.dates?.[s.unit];
      if (exam && w.start > exam) continue;
      const minutes = Math.min(120, Math.max(10, Math.round(Number(s.minutes)) || 30));
      const topic = text(s.topic, 120);
      if (!topic || count >= MAX_STEPS) continue;
      seen.add(id); count += 1;
      steps.push({ id, unit: s.unit, topic, kind: s.kind, minutes, why: text(s.why, 200) });
    }
    if (steps.length) weeks.push({ start: w.start, steps });
  }
  weeks.sort((a, b) => (a.start < b.start ? -1 : 1));
  return { weeks };
}

// The plan: one model call (answers + the follow-up answers), then cleaned. extra: the answers to the follow-ups.
export async function makePlan(answers, extra, { ai = structured, today = nairobiDay() } = {}) {
  const clean = cleanAnswers(answers);
  const more = (Array.isArray(extra) ? extra : []).map((x) => text(x, 300)).filter(Boolean).slice(0, INTAKE.maxFollowUps);
  const out = await ai(PLAN_SCHEMA, PLAN_SYSTEM, JSON.stringify({ today, answers: clean, followUpAnswers: more }), 6000);
  return cleanPlan(out, clean);
}

// Plans made today, kept on the student's doc as intakeLog: { day, n }.
export const planAllowed = (doc, today = nairobiDay()) => (doc?.intakeLog?.day === today ? doc.intakeLog.n < INTAKE.perDay : true);
export function notePlan(doc, today = nairobiDay()) {
  doc.intakeLog = { day: today, n: (doc.intakeLog?.day === today ? doc.intakeLog.n : 0) + 1 };
}

// The first step not started, or null
export function nextStep(plan, startedIds = []) {
  const done = new Set(startedIds);
  for (const w of plan?.weeks || []) for (const s of w.steps || []) if (!done.has(s.id)) return s;
  return null;
}
