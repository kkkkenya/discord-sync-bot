// Deep Context Pack (Phase 7): a Master Prompt + <UNIT>-<TOPIC>-context.md for an external reasoning model, when
// the built-in AI's context or effort limits would hurt the answer. Pure: index.js gathers the data. No AI needed.
import { stageName, STAGES } from './defs.js';
import { isScheme } from './predict.js';

export const GOALS = {
  breakdown: { name: 'Deep sub-topic & concept breakdown', ask: 'Explain my weak sub-topics from first principles: the governing principle, where each equation comes from (derive it), every assumption and when it breaks down, sign conventions, and one fully worked example per sub-topic.' },
  solution: { name: 'Step-by-step past-paper solution', ask: 'Solve the target question (or the most likely past-paper questions in the pack) exactly as a KU marking scheme would award marks: every step a numbered checkpoint with its intermediate value and SI units, and the final answer boxed with units.' },
  shortcuts: { name: '1-week method shortcuts & exam patterns', ask: 'Give me the fastest reliable solving recipe for each question type this topic produces in the past papers in the pack: the standard steps, the shortcut, and the traps that cost marks. Then one exam-style question per recipe for me to try.' },
  sheet: { name: 'Last-minute formula, units & trap sheet', ask: 'Build a one-page formula and trap sheet: every formula I need, what each symbol means with its SI unit, when the formula does NOT apply, sign conventions, and my own recurring mistakes from the pack as warnings.' },
  // Owner, 2026-12-10: students photograph 2-4 CAT questions and take this to their own AI, which writes the whole
  // scheme, figures included; they don't come back to Crux. Never a stage default: the student picks it.
  scheme: { name: 'Marking scheme for my questions (photos)', ask: 'Write the marking scheme for the questions I attached.' },
  diagnose: { name: 'Diagnose my mistakes & targeted practice', ask: 'Look at where my working broke (in the pack), name the exact misconception or slip behind each, explain the correct reasoning, then give me 3 targeted practice questions that would catch the same mistake, one at a time.' },
};

// How the answer should explain (the Prompt Builder's "explanation style")
export const STYLES = {
  teacher: { name: 'Like a teacher', ask: 'Explain like a patient lecturer: the intuition first, then the maths, with an everyday picture where it helps, and check my understanding as you go.' },
  steps: { name: 'Basic, step by step', ask: 'Keep it basic: short numbered steps, one idea per step, no skipped algebra, and define every symbol the first time it appears.' },
  exam: { name: 'Exam-quick', ask: 'Exam-quick: only what earns marks, laid out the way a marking scheme awards them: the method, the key equations and the answer.' },
};

// The goal a stage leans on when none is picked; a target question means "solve it".
export const defaultGoal = (stage, question) => (question ? 'solution' : { adequate: 'breakdown', 'one-week': 'shortcuts', 'last-minute': 'sheet', 'exam-eve': 'solution' }[stage] || 'breakdown');

const STAGE_TONE = {
  adequate: 'I have 2+ weeks (or the date is not set yet): go deep — first principles, full derivations, physical assumptions.',
  'one-week': 'I have about a week: focus on the high-yield predicted topics, standard solving procedures and shortcuts. Skip history and side topics.',
  'last-minute': 'I have 1-3 days: formulas, units, symbols and traps for the highest-risk sub-topics. Skip long derivations unless the lecturer pinned them.',
  'exam-eve': 'The paper is within 24 hours: walk me through the 1-2 most likely questions step by step, and keep everything else to a survival sheet.',
};

const FIGURE = /\b(fig(ure)?s?|diagram|shown|sketch(ed)?|drawing|graph)\b/i;

// Figures are drawn inside the student's own AI (owner, 2026-12-10: the student does not come back to Crux), by the
// Python it runs (Gemini and ChatGPT both run matplotlib and show the image in the chat).
const SCHEME_FIGURES = `## Diagrams and graphs
Draw every diagram and graph the question asks for, or that the answer needs, by running Python with matplotlib and showing the image in your reply. Never just describe a graph you could draw.
- Size each figure for a phone screen: figsize about (6, 4.5), font size 12 or more, thick lines, every axis labelled with its quantity and unit, and the key values written on the figure.
- Graphs: compute the points first. Use at least 8 points across the full range, more for a curve, including the intercepts, peaks and turning points, and mark them on the curve. Never plot from only 3 points. Give the table of values too (2 or 3 columns).
- Velocity and acceleration diagrams: draw the vector polygon to scale from your computed vectors, label each vector and its magnitude, and read the answer off the drawing as a check on the calculation.
- Beams: the loaded beam with its reactions, then the shear force and bending moment diagrams under it, with the values at each change of slope and the maximum.
- Free body diagrams, mechanisms, circuits, cams and other sketches: a clean labelled line drawing with the dimensions given in the question.
- Show only the figures, not the code, in the answer text. If you cannot run code, give a short numbered description of the labelled sketch a student can draw in the exam.`;

// The marking-scheme prompt (owner's rules, 2026-12-10): one document, marks per point, checked answers, laid out for a
// phone, and nothing else (no header, summary, examiner's notes or pre-solving audit).
function schemePrompt({ who, unit, unitTopics, hints, targets, filename }) {
  return [
    `You are a Kenyatta University examiner writing the official marking scheme for a CAT or exam in ${unit.code} ${unit.title || ''}. Be technically exact at KU exam level.`,
    `## The course\n${who}${unitTopics.length ? `\nTopics in ${unit.code}, in course order: ${unitTopics.join('; ')}.` : ''}${hints.length ? `\nWhat the lecturer said (verbatim):\n${hints.map((h) => `- "${h.text}"`).join('\n')}` : ''}`,
    `## The questions\nI have attached photos or a PDF of 2 to 4 questions.${targets.map((t, i) => `\n\nQuestion ${i + 1} (${t.source}, ${t.label || `Q${t.number}`}${t.marks ? `, ${t.marks} marks` : ''}):\n${t.text}`).join('')}\nRead every question, part, given value and printed mark exactly. If a value is hard to read, take the most likely reading, say so in one line under that question, and carry on.`,
    `## What to write\nOne complete marking scheme for every question I attached, in one reply. Don't ask me anything, don't offer to continue, and don't stop early.\nStart straight with the first question: no title or header block, no introduction, no summary at the end, no examiner's notes or comments, and no pre-solving audit or plan.\nFor each question:\n1. A heading **Question n (x marks)**, then each part as **(a) (y marks)**.\n2. Every point that earns marks, in order, each ending with its marks in bold brackets, like **[1]**. A part's marks add up to the marks printed for it, and the parts add up to the question's total.\n3. Calculations: the formula, the substitution with units, then the result, with method and answer marks shown separately. Box each final answer with its unit: $\\boxed{...}$.\n4. State, explain and describe parts: one point per mark, with accepted alternatives marked "(or)".\n5. Same depth and layout for every question: the last question gets the same care as the first.`,
    `## Verify before you write\nSolve each part fully, then check it a second way: back-substitution, a different method, the units, or a limiting case. If the check fails, solve it again. Write only the checked working: no drafts, no corrections, no "let me redo this". Under each final answer, one line starting "Check:" with the check in a few words.`,
    `## Laid out for a phone\nThe scheme is read on a phone, so:\n- Tables have at most 3 columns, with short cells. Split a wider table into several, or use a list.\n- Each step that earns marks is one line: the working, then its marks, like $v_A = \\omega r = 9.42\\ \\text{m/s}$ **[1]**.\n- Don't copy out the question text: one short line saying what the part asks is enough.
- Short paragraphs. Bold every given value and every result.`,
    SCHEME_FIGURES,
    `## Source of truth\nUse the attached ${filename} for notation, formulas and the lecturer's emphasis, and follow it over general knowledge. Where it doesn't cover something, use the standard method at KU level.`,
  ].join('\n\n');
}
const tokens = (s) => Math.ceil(s.length / 4);
const slug = (s) => String(s || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Everything the pack and prompt can say. Inputs are plain data:
//   unit { code, title }, cohort { name, year, sem } | null, stage (id), topic { id, name } | null,
//   subtopics (the topic's), weak (weakspot rows for the topic), errors (counts), hints, questions (paperq on the
//   topic), question (the target paperq row) | null, failures (recent wrong attempts, with their checkpoints),
//   files [{ name, paper, text }] (the unit's synced library; text '' = scanned), goal, budget (tokens), today,
//   guide (the topic's study guide) | null, places [{ book, title, page }] (the topic's sections in the books),
//   unitTopics (the unit's topic names, in course order).
export function buildPack(input) {
  const { unit, cohort, stage = 'adequate', topic, subtopics = [], weak = [], errors = [], hints = [], questions = [], question = null, targets: given = null, failures = [], files = [], budget = 120000, today = '', guide = null, places = [], unitTopics = [] } = input;
  const targets = (given || (question ? [question] : [])).filter(Boolean);
  const goal = GOALS[input.goal] ? input.goal : defaultGoal(stage, targets.length > 0);
  const style = STYLES[input.style] ? input.style : null;
  const focus = String(input.focus || '').trim().slice(0, 200);
  const topicName = topic?.name || 'the whole unit';
  const scheme = goal === 'scheme';
  const filename = `${slug(unit.code)}-${scheme ? 'scheme' : slug(topic?.name || 'unit')}-context.md`;
  const st = STAGES.find((s) => s.id === stage);
  const by = (a) => subtopics.filter((s) => s.audit === a).map((s) => s.name);
  const errLine = errors.filter((e) => e.n).map((e) => `${e.label.toLowerCase()} (${e.n})`).join(', ');

  // ---- the Master Prompt ----
  const who = `${cohort ? `${cohort.name} engineering, year ${cohort.year} semester ${cohort.sem}` : 'Engineering'} at Kenyatta University (KU). Unit: ${unit.code} ${unit.title || ''}. Topic: ${topicName}.`;
  const prompt = scheme ? schemePrompt({ who, unit, unitTopics, hints, targets, filename }) : [
    'You are a tough but fair engineering tutor at Kenyatta University, preparing me for a KU CAT/exam. Be technically exact at KU exam level.',
    `## Who I am\n${who}\nStudy stage: ${stageName(stage)} (${st?.window || ''}). ${STAGE_TONE[stage] || ''}`,
    `## What I need (${GOALS[goal].name})\n${GOALS[goal].ask}${style ? `\n\nHow to explain: ${STYLES[style].ask}` : ''}${focus ? `\n\nKey focus: ${focus}` : ''}${targets.map((t, i) => `\n\nTarget question${targets.length > 1 ? ` ${i + 1}` : ''} (${t.source}, ${t.label || `Q${t.number}`}${t.marks ? `, ${t.marks} marks` : ''}):\n${t.text}`).join('')}`,
    topic ? `## The topic: ${topic.name}\n${[
      unitTopics.length > 1 ? `It is topic ${unitTopics.indexOf(topic.name) + 1} of ${unitTopics.length} in ${unit.code} (${unitTopics.join('; ')}), so build on the ones before it and don't teach the ones after.` : '',
      guide?.overview || '',
      subtopics.length ? `Its sub-topics, in the order the course teaches them:\n${subtopics.map((s, i) => {
        const part = guide?.outline?.find((o) => o.name.toLowerCase() === s.name.toLowerCase()) || guide?.outline?.[i];
        return `${i + 1}. ${s.name} (I rate it: ${s.audit || 'untested'})${part?.expect ? `. The course expects me to: ${part.expect}` : ''}${part?.formulas?.length ? `. Formulas: ${part.formulas.join('; ')}` : ''}`;
      }).join('\n')}` : '',
      guide?.exam ? `How the papers examine it: ${guide.exam}` : '',
      places.length ? `Where it is in my books (PDF pages):\n${places.map((p) => `- ${p.book}: ${p.title}, page ${p.page}`).join('\n')}` : '',
    ].filter(Boolean).join('\n\n')}` : '',
    hints.length ? `## What my lecturer said (verbatim)\n${hints.map((h) => `- "${h.text}"${h.kind === 'focus' ? ' (focus)' : h.kind === 'exclude' ? ' (skip)' : ''}`).join('\n')}` : '',
    `## My weakspots${topic ? ` on ${topic.name}` : ''}\n${[
      by('stuck').length ? `- Stuck (don't get the concept or steps): ${by('stuck').join('; ')}` : '',
      by('shaky').length ? `- Shaky (need the formula / slow): ${by('shaky').join('; ')}` : '',
      by('untested').length ? `- Not tried yet: ${by('untested').join('; ')}` : '',
      errLine ? `- Mistakes I keep making: ${errLine}` : '',
      weak.length ? `- Highest risk first: ${weak.slice(0, 5).map((w) => w.name).join('; ')}` : '',
      by('solid').length ? `- Already solid (don't spend effort re-teaching): ${by('solid').join('; ')}` : '',
    ].filter(Boolean).join('\n') || '- Not audited yet: start from the fundamentals and check my understanding as you go.'}\nSpend your effort on the stuck and shaky ones.`,
    `## Rules for your answer\n1. Number every step as a checkpoint: "Checkpoint n — what you do: equation = value [SI unit]", so I can compare my handwritten working line by line. Write equations in LaTeX ($...$ inline, $$...$$ on their own line) and bold the given values and every result.\n2. Carry SI units through every line; convert units before substituting (mm to m, kN to N, MPa to Pa).\n3. State every assumption, the sign convention you use, and when the method stops applying.\n4. Use the attached ${filename} as the source of truth for notation, the syllabus and the lecturer's emphasis. If something isn't in it, say so instead of guessing.\n5. If a question needs a figure I haven't attached, ask for it before solving.\n6. ${topic && subtopics.length ? `Cover every sub-topic under "The topic" in that order (more depth on my stuck and shaky ones): the idea in plain words, each formula with where it comes from and when it does not apply, a worked example at KU exam level with numbers, and the trap that costs marks. ` : ''}Work each answer out and check it before you write it, so what I read is the final method: no second attempts or corrections halfway through.\n7. Finish by testing me: 3 questions on my weak sub-topics, one at a time, waiting for my answer and marking it.`,
  ].filter(Boolean).join('\n\n');

  // ---- the .md pack: the fixed sections first, then course material until the budget runs out ----
  const sec = [];
  sec.push(`# ${unit.code} — ${topicName}: context pack\n\nMade by Study Desk on ${today} for ${cohort ? `${cohort.name} ${cohort.year}.${cohort.sem}` : 'a KU engineering student'}. Study stage: ${stageName(stage)}. Goal: ${GOALS[goal].name}.`);
  if (targets.length) sec.push(`## Target question${targets.length > 1 ? 's' : ''}\n\n${targets.map((t) => `**${t.source}, ${t.label || `Q${t.number}`}${t.marks ? ` (${t.marks} marks)` : ''}**\n\n${t.text}`).join('\n\n')}`);
  if (!scheme) sec.push(`## My weakspot profile\n\n${subtopics.length ? subtopics.map((s) => `- ${s.name} (${s.kind || 'concept'}): **${s.audit}**`).join('\n') : '_No sub-topics listed yet._'}${errLine ? `\n\nRecurring mistakes (last 30 days): ${errLine}.` : ''}${weak.length ? `\n\nFix first: ${weak.slice(0, 5).map((w) => `${w.name} (${w.reason})`).join('; ')}.` : ''}`);
  if (guide) sec.push(`## Study guide for ${topicName}\n\n${guide.overview}\n\n${guide.outline.map((o) => `### ${o.name}\n\n${o.expect}${o.formulas.length ? `\n\n${o.formulas.map((f) => `- ${f}`).join('\n')}` : ''}${o.read.length ? `\n\nRead: ${o.read.map((r) => `${r.book}, ${r.where}`).join('; ')}` : ''}${o.skip ? `\n\nSkip: ${o.skip}` : ''}`).join('\n\n')}\n\n**How it's examined:** ${guide.exam}`);
  if (hints.length) sec.push(`## What the lecturer said\n\n${hints.map((h) => `- "${h.text}" (${h.kind}, ${String(h.at || '').slice(0, 10)})`).join('\n')}`);
  if (questions.length) sec.push(`## Past-paper and CAT questions on ${topicName}\n\n${[...questions].sort((a, b) => (b.year || 0) - (a.year || 0)).map((q) => `### ${q.source} · ${q.label || `Q${q.number}`}${q.marks ? ` · ${q.marks} marks` : ''}\n\n${q.text}`).join('\n\n')}`);
  if (failures.length && !scheme) sec.push(`## Where my working broke recently\n\n${failures.map((f) => `- ${String(f.at || '').slice(0, 10)}: ${f.question || 'a question'}${f.brokeAt ? ` — broke at checkpoint ${f.brokeAt}${f.checkpoint ? ` (${f.checkpoint})` : ''}` : ''}${f.errorType ? `, ${f.errorType}` : ''}${f.answer ? `; my answer: ${f.answer}` : ''}`).join('\n')}`);

  let md = sec.join('\n\n');
  const cut = [];
  const material = files.filter((f) => f.text);
  if (material.length) {
    const need = (topic?.name || '').toLowerCase().split(/\s+/).filter((w) => w.length > 3);
    const score = (f) => (need.length && need.some((w) => f.text.toLowerCase().includes(w) || f.name.toLowerCase().includes(w)) ? 1 : 0);
    const ordered = [...material].sort((a, b) => score(b) - score(a) || Number(b.paper) - Number(a.paper));
    md += '\n\n## Course material (synced from the Study Hub)';
    for (const f of ordered) {
      const block = `\n\n### ${f.name} (${f.paper ? 'past paper / CAT' : 'notes'})\n\n${f.text}`;
      const room = budget * 4 - md.length - 400;
      if (block.length <= room) md += block;
      else if (room > 2000) { md += `${block.slice(0, room)}\n\n_[cut here: over the size budget]_`; cut.push(`${f.name} (partly)`); }
      else cut.push(f.name);
    }
  }
  if (cut.length) md += `\n\n## Not included (over the ~${Math.round(budget / 1000)}k-token budget)\n\n${cut.map((c) => `- ${c}`).join('\n')}\n\nAttach these files themselves if the answer needs them.`;

  // ---- what to upload ----
  const scanned = files.filter((f) => !f.text && f.paper).map((f) => f.name);
  const figures = [...new Set([...targets, ...questions].filter((q) => q && FIGURE.test(q.text)).map((q) => q.source))];
  const schemes = files.filter((f) => isScheme(f.name)).map((f) => f.name).slice(0, 3);
  const checklist = scheme ? [
    `Attach the downloaded file ${filename}.`,
    'Attach clear photos (or a PDF) of the 2 to 4 questions, figures included, one question per photo if you can.',
    ...(schemes.length ? [`For the marking style, also attach a marking scheme from the hub: ${schemes.join(', ')}.`] : []),
    'Paste the prompt and send. In Gemini pick Thinking or Pro, in ChatGPT a reasoning model, so it can check its working and draw the graphs.',
    'To keep it as a PDF: in Gemini, Share & export, then Export to Docs, then download it as a PDF.',
  ] : [
    `Attach the downloaded file ${filename}.`,
    ...targets.filter((t) => FIGURE.test(t.text)).map((t) => `Attach a photo or screenshot of the figure in ${t.source}, ${t.label || `Q${t.number}`}: the question refers to one.`),
    ...(figures.length ? [`Also attach the original PDF${figures.length === 1 ? '' : 's'} with diagrams: ${figures.join(', ')}.`] : []),
    ...(scanned.length ? [`Scanned papers have no text in the pack; attach them if they matter: ${scanned.join(', ')}.`] : []),
    ...(cut.length ? [`Over the size budget, left out of the pack: ${cut.join(', ')}.`] : []),
    'Paste the Master Prompt, and turn on deep reasoning: Claude (extended thinking), DeepSeek (DeepThink / R1), ChatGPT (a reasoning model).',
  ];
  return { goal, prompt, md, filename, checklist, tokens: tokens(md) + tokens(prompt), cut };
}
