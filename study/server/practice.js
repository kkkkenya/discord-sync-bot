// Checkpoint feedback (Phase 8): check a final answer against a key, show numbered checkpoints, and record where
// the student's working broke. Store-aware glue; the number and unit maths is pure, in answer.js.
//
// An attempt's verdict: 'right' (matched the key: a clean solve), 'mismatch' (didn't match, nothing blamed yet),
// 'wrong' (the student marked the checkpoint where their paper diverged: the only thing that counts as a weakspot
// failure) or 'disputed' (the student says the checkpoints are wrong: nothing is held against them).
import { compareAnswers, signFromQuestion } from './answer.js';
import { aiReady, canRead, modelInUse, provider } from './ai.js';
import { compareWorking, explainProgram, explainSolution, explainSolutions, followUp, readWorking, solveWithCheckpoints } from './brain.js';
import { isProgramming, stripComments, taughtNames, untaught } from './taught.js';
import { ERROR_TYPES, GOLD } from './defs.js';
import { contextFor, library } from './ingest.js';
import { paperInfo, sheetNo } from './predict.js';
import { answerParts, rank, sameAnswer, strong } from './gold.js';
import { solvePair } from './second-solve.js';
import { schemeHas, solutionTrust, trustOf } from './trust.js';
import { checkTruss } from './diagram-check.js';
import { flagSolution, shareSolution, sharedSolution } from './shared.js';
import { add, data, patch, requestScope, save } from './store.js';
import { bump } from './usage.js';
import { dm } from '../../lib/discord.js';
import { checkMedia, saveUpload } from './uploads.js';
import { aboutStudent } from './learner-store.js';
import { nairobiDay } from './plan.js';
import { reviewsToday } from './review-store.js';
import { fromFile } from './weakspots.js';

const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const SCHEME_WORDS = /mark(?:ing)?[\s_-]*scheme|solutions?|memo|answers?/i; // in a file's name
// at the top of the paper itself: "Answer ALL questions" is on every exam, so 'answer' alone proves nothing
const SCHEME_HEADING = /mark(?:ing)?[\s_-]*scheme|(?:model|suggested|worked)\s+(?:answers?|solutions?)|memorandum/i;
const ERROR_IDS = ERROR_TYPES.map((e) => e.id);
export const KEY_LABEL = { you: 'your answer key', sheet: 'given on the tutorial sheet', scheme: 'from the marking scheme', ai: 'AI-solved: verify', agreed: 'two solvers agree', strong: 'solved once, not double-checked' };

// Shared solutions (fixplan-e E1). Only questions from the unit's files are shared: never a pasted paper, never an
// answer key a student typed.
const shareable = (row) => Boolean(row?.fileId) && !String(row.fileId).startsWith('paste-');
const classGet = { get: sharedSolution };
// Reported by enough students: not served again until it is solved afresh (gold.js shouldReplace) or checked.
const withdrawn = (g) => (g?.flagged || 0) >= GOLD.flagsToReplace;
// A classmate-shared solution as this student's key, when it is worth more than their own AI solve: checked
// (agreed or key) or made by a strong model. Its source names the level, so every label (app, bot, pack) shows it.
const SOURCE_OF_LEVEL = { key: 'sheet', agreed: 'agreed', single: 'strong' };
function classKey(g, subs, fallbackSub) {
  if (!g?.answer || withdrawn(g) || !(rank(g.level) > 0 || strong(g.model))) return null;
  return { answer: g.answer, source: SOURCE_OF_LEVEL[g.level] || 'strong', level: g.level, fromClass: true, ...(g.flagged > 0 && { reported: g.flagged }), checkpoints: tidy(g.checkpoints, subs, fallbackSub) };
}

// Marking-scheme text for a past-paper question: the paper's own file when it says it is a solution, else a library
// file of the unit whose name says scheme/solution and that matches the paper's year and type. { name, text } | null.
export function schemeFor(row, files = library.files) {
  if (row?.bookSolution) return { name: `${row.source}, ${row.label}`, text: row.bookSolution }; // the book's own solution
  if (!row?.fileId) return null;
  const entries = Object.entries(files).filter(([, e]) => e.unit === row.unit && e.text);
  const own = files[row.fileId];
  if (own?.text && (SCHEME_WORDS.test(own.name) || SCHEME_HEADING.test(own.text.slice(0, 400)))) return { name: own.name, text: own.text.slice(0, 12000) };
  const hit = entries.find(([id, e]) => id !== row.fileId && SCHEME_WORDS.test(e.name)
    && (!row.year || paperInfo(e.name).year === row.year) && paperInfo(e.name).type === row.type
    && (row.type !== 'Tutorial' || sheetNo(e.name) === sheetNo(row.source)));
  return hit ? { name: hit[1].name, text: hit[1].text.slice(0, 12000) } : null;
}

// The AI's checkpoints, cleaned: at most 6, sub-topic names turned into ids, unknown error types dropped.
export function tidy(checkpoints, subs, fallbackSub) {
  return (checkpoints || []).slice(0, 6).map((c, i) => {
    const sub = subs.find((s) => s.name.trim().toLowerCase() === String(c.subtopic || '').trim().toLowerCase());
    return {
      n: i + 1, step: String(c.step || '').trim(), equation: String(c.equation || '').trim(), value: String(c.value || '').trim(),
      subtopicId: sub?.id || fallbackSub || null, errorType: ERROR_IDS.includes(c.errorType) ? c.errorType : null,
    };
  }).filter((c) => c.step || c.equation);
}

// Two solvers disagreed: no verdict, no attempt, nothing held against anyone. Both answers are shown.
function unsure(answers, answer) {
  const like = answers.findIndex((x) => sameAnswer(answer, x));
  return { verdict: 'unsure', answers, trust: trustOf('split'), checkpoints: [],
    note: `${like >= 0 ? `Yours matches the ${like ? 'second' : 'first'} one, but that doesn't make it right. ` : ''}Check your marking scheme, then type its answer as the key.` };
}
// One answer against a key with one or more parts: any part may be the one meant.
function compareOne(answer, parts) {
  const tries = parts.map((p) => compareAnswers(answer, p));
  const at = tries.findIndex((c) => c.verdict === 'right');
  const cmp = tries[at] || tries.find((c) => c.verdict === 'wrong' && c.reason !== 'dimension') || tries[0];
  return { cmp: { ...cmp }, matched: at >= 0 && parts.length > 1 ? { of: parts.length, parts: [parts[at]] } : null };
}
// Several answers at once ("4.5 kN, 9 kN"): every one of them must match a part of the key.
function compareSeveral(mine, parts) {
  const each = mine.map((m) => compareOne(m, parts));
  const hit = [...new Set(each.flatMap((x) => x.matched?.parts || []))];
  const off = each.findIndex((x) => x.cmp.verdict !== 'right');
  if (off < 0) return { cmp: { ...each[0].cmp }, matched: { of: parts.length, parts: hit } };
  const { cmp } = each[off];
  return { cmp: { ...cmp, note: `Part ${off + 1} of your answer (${mine[off]}) doesn't match.${cmp.note ? ` ${cmp.note}` : ''}` }, matched: hit.length ? { of: parts.length, parts: hit } : null };
}

// body: { unit, questionId? | question?, topicId?, answer, operations?, key? }.
// Where the key comes from, in order: a key you typed, a saved one, the marking scheme (read by the AI), an AI solve.
// Returns { needKey, message } when there is no key and the AI can't make one.
export async function checkAnswer(body, { solve = solveWithCheckpoints, pair = solvePair, ready = aiReady, shared = { get: sharedSolution, put: shareSolution } } = {}) {
  const unit = data.units.find((u) => u.code === body.unit);
  if (!unit) throw bad('Pick one of your units first.');
  const row = body.questionId ? data.paperq.find((x) => x.id === body.questionId && x.unit === unit.code) : null;
  const question = String(row?.text || body.question || '').trim();
  if (question.length < 10) throw bad('Pick a past-paper question, or paste the question text.');
  const answer = String(body.answer || '').trim();
  if (!answer) throw bad('Enter your final answer first, for example 142.5 MPa.');
  const topic = data.topics.find((t) => t.unit === unit.code && t.id === (body.topicId || row?.topicId)) || null;
  const subs = data.subtopics.filter((s) => s.unit === unit.code && (!topic || s.topicId === topic.id));
  const fallbackSub = row?.subtopicIds?.[0] || null;
  const ask = (extra) => solve({ about: aboutStudent(), unit: unit.code, topic: topic?.name || '', question, subtopics: subs.map((s) => s.name), ...extra });

  // 1. the key
  let key = row?.key || null;
  // saved before the scheme had to hold the number (22 Dec 2026): looked for now, and the label goes when it isn't there
  if (key?.source === 'scheme' && !key.inScheme) key = schemeHas(schemeFor(row)?.text, key.answer) ? { ...key, inScheme: true } : { ...key, source: 'ai' };
  const came = freshScheme(row);
  const newScheme = came && came !== (key?.schemeFile ?? row?.split?.schemeFile);
  if (key?.source === 'ai' && newScheme) key = null; // a marking scheme has come in since the AI solved it
  const typed = String(body.key || '').trim();
  // a shared checked solution beats this student's own AI solve, and is looked at again in case it has been checked since
  let gold = null;
  if (!typed && (!key || key.fromClass || ['ai', 'strong', 'agreed'].includes(key.source)) && shareable(row)) {
    gold = await shared.get(unit.code, question).catch(() => null);
    if (key?.fromClass && withdrawn(gold)) key = null;
    key = classKey(gold, subs, fallbackSub) || key; // nothing shared: keep what this student has (a gold --local key too)
  }
  if (typed && typed !== key?.answer) key = { answer: typed, source: 'you', checkpoints: [] };
  let solved = null;
  if (!key) {
    if (!ready()) return { needKey: true, message: 'There is no answer key for this question and no AI key. Type the answer from your marking scheme or textbook, or take the question to the Prompt Builder.' };
    if (row?.split && !newScheme) return unsure(row.split.answers, answer);
    const scheme = schemeFor(row);
    // shared when both solvers agree: then nothing about this student goes into the prompt
    const publish = shareable(row) && !row.imported && fromFile(row);
    const args = { about: publish ? '' : aboutStudent(), unit: unit.code, topic: publish ? '' : topic?.name || '', question, subtopics: publish ? [] : subs.map((s) => s.name), scheme: scheme?.text || '' };
    let second;
    try { ({ first: solved, second } = await pair(solve, args)); } catch (e) {
      return { needKey: true, message: `The AI couldn't solve this one (${e.message}). Type the answer from your marking scheme or textbook, or take the question to the Prompt Builder.` };
    }
    let source = 'ai';
    const proved = [solved, second].find((x) => x && schemeHas(scheme?.text, x.answer));
    const agree = second ? sameAnswer(solved.answer, second.answer, { all: true }) : null;
    if (proved) { solved = proved; source = 'scheme'; }
    else if (agree) source = 'agreed';
    else if (agree === false) { // nobody is marked against a coin toss
      const answers = [solved, second].map((x) => String(x.answer || '').trim().slice(0, 200));
      if (row) { row.split = { answers, schemeFile: scheme?.name || null, at: new Date().toISOString() }; save(); }
      return unsure(answers, answer);
    }
    key = { answer: String(solved.answer || '').trim(), source, ...(source === 'scheme' && { inScheme: true }), schemeFile: scheme?.name || null, checkpoints: tidy(solved.checkpoints, subs, fallbackSub) };
    if (source === 'agreed' && publish) await shared.put?.(unit.code, question, solved.checkpoints, { level: 'agreed', model: 'two-solvers', answer: key.answer }).catch((e) => console.error('sharing an agreed answer:', e.message));
  }

  // 2. compare: a key with several parts ("175 kNm; 4.3°" on a tutorial sheet) accepts any one of them; a wrong answer is
  // judged against the first part of the same kind of quantity
  const listed = key.parts?.length ? key.parts : answerParts(key.answer);
  const parts = listed.length > 1 ? listed : [key.answer];
  const mine = parts.length > 1 ? answerParts(answer) : [];
  const { cmp, matched } = mine.length > 1 ? compareSeveral(mine, parts) : compareOne(answer, parts);
  const way = cmp.reason === 'sign' && parts.length === 1 && signFromQuestion(question, answer, parts[0]);
  if (way) Object.assign(cmp, { verdict: 'right', reason: 'ok', errorType: null, note: `The size is right. It is ${way}, so say that or write a minus sign in the exam.` });
  if (cmp.verdict === 'right' && cmp.assumed && !cmp.note) cmp.note = 'The numbers match. Write the unit too: a missing unit loses marks.';
  const shown = key.parts?.length || listed.length > 1 ? parts.join('; ') : key.answer;
  if (cmp.verdict === 'unreadable') return { verdict: 'unreadable', note: cmp.note, key: { answer: shown, source: key.source, label: KEY_LABEL[key.source] } };

  // 3. the checkpoints: written now when the answer is wrong (a right one gets them on request, see ensureCheckpoints)
  let checkpointNote = '';
  if (!key.checkpoints?.length && cmp.verdict === 'wrong' && shareable(row) && key.source !== 'you') {
    // shared checkpoints that lead to this same answer: free, and no AI needed
    gold = gold || await shared.get(unit.code, question).catch(() => null);
    if (gold?.checkpoints?.length && gold.answer && sameAnswer(gold.answer, shown)) Object.assign(key, { checkpoints: tidy(gold.checkpoints, subs, fallbackSub), fromClass: true, level: gold.level });
  }
  if (!key.checkpoints?.length && cmp.verdict === 'wrong' && ready()) {
    try {
      const out = await ask({ expected: shown });
      key.checkpoints = tidy(out.checkpoints, subs, fallbackSub);
    } catch (e) { checkpointNote = `Couldn't write the checkpoints (${e.message}). Take it to the Prompt Builder for a full solution.`; }
  }
  if (row) { row.key = key; delete row.split; save(); }

  const right = cmp.verdict === 'right';
  // the review flag counts only for a question that is one of today's due reviews (E2); any other flag is ignored
  const reviewing = body.review === true && reviewsToday(nairobiDay()).some((r) => r.questionId === body.questionId);
  const attempt = add('attempts', {
    unit: unit.code, questionId: row?.id || null, topicId: topic?.id || null, subtopicId: right ? fallbackSub : null,
    answer, operations: String(body.operations || '').trim().slice(0, 500), verdict: right ? 'right' : 'mismatch',
    keySource: key.source, keyAnswer: shown, checkpoints: key.checkpoints || [], brokeAt: null, errorType: null,
    ...(key.fromClass && { fromClass: true, checkLevel: key.level || 'single' }),
    ...(reviewing && { review: true }), // asked from a Today review (E2): counts toward today's reviews
    ...(!row && { question: question.slice(0, 1500) }),
  });
  return {
    attempt, verdict: cmp.verdict, reason: cmp.reason, note: cmp.note || '', assumedUnit: Boolean(cmp.assumed), ...(matched && { matched }),
    trust: trustOf(key.source, { reported: key.reported }),
    key: { answer: shown, source: key.source, label: KEY_LABEL[key.source], schemeFile: key.schemeFile || null, ...(key.fromClass && { level: key.level || 'single' }) },
    checkpoints: key.checkpoints || [], checkpointNote,
    // the best guess to pre-fill "Broke here": the number checks say units/sign, else the checkpoint's own tag
    guess: { errorType: cmp.errorType || null, subtopicId: fallbackSub },
    subtopics: subs.map((s) => ({ id: s.id, name: s.name })),
  };
}

// Phase 9: a photo of handwritten working. The AI reads the final answer and the steps off it (transcribing, not
// correcting); that answer is checked exactly like a typed one; for a wrong answer, the written steps are compared with
// the checkpoints and the first broken one is suggested. A suggestion holds nothing against you: you confirm it with
// "Broke here" like any other. body: { unit, questionId? | question?, image: { mime, data }, key? }.
export async function checkPhoto(body, { read = readWorking, compare = compareWorking, solve = solveWithCheckpoints, ready = aiReady, canSee = () => canRead('image') } = {}) {
  const image = checkMedia(body.image, 'photo');
  if (!canSee()) return { needVision: true, message: `${provider()} can't read photos. Switch to Gemini or Claude in Settings, or type your final answer.` };
  const unit = data.units.find((u) => u.code === body.unit);
  if (!unit) throw bad('Pick one of your units first.');
  const row = body.questionId ? data.paperq.find((x) => x.id === body.questionId && x.unit === unit.code) : null;
  const question = String(row?.text || body.question || '').trim();
  if (question.length < 10) throw bad('Pick a past-paper question, or paste the question text.');
  const seen = await read({ unit: unit.code, question, image });
  const steps = (seen.steps || []).map((s) => String(s).trim()).filter(Boolean).slice(0, 30);
  if (!seen.readable || !String(seen.finalAnswer || '').trim()) {
    return { unreadablePhoto: true, note: `${seen.note ? `${seen.note}. ` : ''}Couldn't read a final answer. Retake it flat, in good light, with the whole page in frame, or type your answer.`, read: { finalAnswer: '', steps } };
  }
  const out = await checkAnswer({ ...body, answer: String(seen.finalAnswer).trim(), operations: steps.join(' | ') }, { solve, ready });
  const result = { ...out, read: { finalAnswer: String(seen.finalAnswer).trim(), steps } };
  if (out.attempt) result.attempt = patch('attempts', out.attempt.id, { photo: saveUpload(image, 'photo'), steps });
  if (out.verdict === 'wrong' && out.checkpoints?.length && steps.length) {
    try {
      const s = await compare({ question, steps, checkpoints: out.checkpoints, expected: out.key.answer, about: aboutStudent() });
      if (Number.isInteger(s.brokeAt) && s.brokeAt >= 1 && s.brokeAt <= out.checkpoints.length) {
        result.suggest = { brokeAt: s.brokeAt, errorType: ERROR_IDS.includes(s.errorType) ? s.errorType : null, why: String(s.why || '').trim() };
      }
    } catch { /* no suggestion: you pick the step yourself */ }
  }
  return result;
}

// "Show checkpoints" on an attempt that has none (a right answer): writes them for the key, once. { checkpoints, note }.
export async function ensureCheckpoints({ id }, { solve = solveWithCheckpoints, ready = aiReady, shared = { get: sharedSolution, put: shareSolution }, modelName = modelInUse } = {}) {
  const a = data.attempts.find((x) => x.id === id);
  if (!a) throw bad('That attempt was not found.', 404);
  if (a.checkpoints?.length) return { checkpoints: a.checkpoints, note: '' };
  const row = data.paperq.find((q) => q.id === a.questionId);
  const question = row?.text || a.question;
  const topic = data.topics.find((t) => t.id === a.topicId);
  const subs = data.subtopics.filter((s) => s.unit === a.unit && (!topic || s.topicId === topic.id));
  // a classmate already had this question solved: reuse it (free, instant, works without AI)
  // only for questions from the unit's files; a key the student typed is never shared, and reuses a shared one only
  // when it is the same answer
  const typedKey = a.keySource === 'you';
  const found = question && shareable(row) ? await shared.get(a.unit, question) : null;
  const known = found?.checkpoints?.length && (!typedKey || (found.answer && sameAnswer(found.answer, a.keyAnswer))) ? found : null;
  if (!known && (!ready() || !question)) return { checkpoints: [], note: 'The checkpoints need the built-in AI. Take the question to the Prompt Builder for a full step-by-step solution.' };
  // published only when the question is the file's own and nothing here was brought in from outside; the names a
  // student typed then stay out of the prompt
  const publish = !known && shareable(row) && !typedKey && !a.imported && !row.imported && fromFile(row);
  try {
    const out = known || await solve({ unit: a.unit, topic: publish ? '' : topic?.name || '', question, subtopics: publish ? [] : subs.map((s) => s.name), expected: a.keyAnswer });
    if (publish) await shared.put(a.unit, question, out.checkpoints, { level: 'single', model: modelName() });
    const checkpoints = tidy(out.checkpoints, subs, row?.subtopicIds?.[0]);
    if (row?.key) row.key.checkpoints = checkpoints;
    patch('attempts', id, { checkpoints, ...(known && { fromClass: true, checkLevel: known.level }) });
    return { checkpoints, note: '' };
  } catch (e) { return { checkpoints: [], note: `Couldn't write the checkpoints (${e.message}). Take it to the Prompt Builder for a full solution.` }; }
}

// "Full worked solution": a readable breakdown and a free body diagram for one past-paper question, made once and
// kept on the question. body: { unit, questionId, fresh? } → { breakdown, fbd, diagram, answer } or { needAi, message }.
export async function explainQuestion({ unit, questionId, fresh = false }, { explain = explainSolution, ready = aiReady, shared = classGet } = {}) {
  const row = data.paperq.find((x) => x.id === questionId && x.unit === unit);
  if (!row) throw bad('Pick a question first.');
  const kept = fresh ? null : await currentExplain(row, shared);
  if (kept) return kept;
  const mine = !fresh && await classExplain(row, shared);
  if (mine) return mine;
  if (programmingUnit(unit)) { if (!ready()) return { needAi: true, message: 'The full solution needs the built-in AI. Take the question to the Prompt Builder instead.' }; return explainCode(row); }
  if (!ready()) return { needAi: true, message: 'The full solution needs the built-in AI. Take the question to the Prompt Builder instead.' };
  const topic = data.topics.find((t) => t.id === row.topicId);
  const scheme = schemeFor(row);
  const out = await explain({ unit, topic: topic?.name || '', question: row.text, expected: row.key?.answer || '', scheme: scheme?.text || '', about: aboutStudent() });
  return keepSolution(row, out, scheme?.name);
}

// The saved solution as the student may see it now: a class one that has been withdrawn since is dropped, and one a
// classmate reported says so.
export async function currentExplain(row, shared = classGet) {
  const saved = savedExplain(row);
  if (!saved?.fromClass || !shareable(row)) return saved;
  const g = await shared.get(row.unit, row.text).catch(() => null);
  if (withdrawn(g)) { delete row.explain; save(); return null; }
  return g?.flagged ? { ...saved, reported: g.flagged, trust: trustOf('', { reported: g.flagged }) } : saved;
}

// A question with no forces on a body gets no free body diagram, and no line saying so: an fbd that only says it
// isn't needed is dropped, and so is a "## Free body diagram" section that says the same. Saved solutions made before
// this are tidied when read (routes.js).
const NO_FBD = /\b(not (needed|required|applicable|relevant)|n\/?a\b|no (free[- ]body|fbd|forces?|diagram)|does not (need|require|apply)|isn'?t (needed|required)|unnecessary)/i;
export function tidyExplain(e) {
  if (!e) return e;
  const fbd = String(e.fbd || '').trim();
  const breakdown = String(e.breakdown || '').replace(/^##\s*free[- ]body diagram[^\n]*\n([\s\S]*?)(?=^##\s|$(?![\s\S]))/im,
    (section, body) => (body.trim().length < 240 && NO_FBD.test(body) ? '' : section));
  return { ...e, breakdown, fbd: fbd.length < 240 && NO_FBD.test(fbd) ? '' : fbd };
}

// The marking scheme for a question when it is a file of its own (not the paper itself): its name, else null. A
// solution or AI key made before it came in is made again from it.
export function freshScheme(row, files = library.files) {
  const scheme = row?.bookSolution ? null : schemeFor(row, files);
  return scheme && scheme.name !== files[row.fileId]?.name ? scheme.name : null;
}
// the saved solution, unless a marking scheme has come in since it was made
export function savedExplain(row, files = library.files) {
  if (!row?.explain) return null;
  const scheme = freshScheme(row, files);
  if (scheme && row.explain.schemeFile !== scheme) return null;
  const e = tidyExplain(row.explain);
  if (e.code) return e; // a program: nothing here compares its output
  // decided on every read, from what is known now: never from what was saved with it
  const trust = e.fromClass || e.gold ? trustOf(SOURCE_OF_LEVEL[e.level] || 'strong') : solutionTrust(e.answer, row.key, row.split);
  return { ...e, trust };
}

// The solution as one markdown text too, for the places that read it as text (Ask about this, shared solutions).
export function breakdownOf(x) {
  const out = [];
  if (x.given?.length) out.push('## Given', ...x.given.map((g) => `- ${g}`));
  if (x.find) out.push(`Find: ${x.find}`);
  if (x.assumptions?.length) out.push('## Assumptions', ...x.assumptions.map((a) => `- ${a}`));
  if (x.fbd) out.push('## Free body diagram', x.fbd);
  if (x.method) out.push('## Method', x.method);
  if (x.steps?.length) out.push('## Solution', ...x.steps.map((s, i) => `${i + 1}. $${s.math}$${s.reason ? ` [${s.reason}]` : ''}${s.note ? `\n${s.note}` : ''}`));
  if (x.check) out.push('## Check', x.check);
  if (x.trap) out.push(`Trap: ${x.trap}`);
  if (x.realLife) out.push(`Real life: ${x.realLife}`);
  return out.join('\n');
}

// ---- programming units: answers the way the course teaches them (owner, 2026-11-15) ----
export const programmingUnit = (code) => isProgramming(data.units.find((u) => u.code === code)?.title);
const codeBreakdown = (x) => [`\`\`\`${x.language || ''}`, x.code, '\`\`\`', ...(x.explanation.length ? ['', 'How it works:', ...x.explanation.map((e) => `- ${e}`)] : []), ...(x.output ? ['', 'Output:', x.output] : [])].join('\n');

// The program, its explanation after it, and what it uses that the notes don't. The code is checked in code: comments
// come out (and join the explanation), and a call the notes never use gets one rewrite without it.
export async function explainCode(row, { program = explainProgram, files = library.files, notes = contextFor } = {}) {
  const taught = taughtNames(Object.values(files).filter((e) => e.unit === row.unit && e.text).map((e) => e.text));
  const topic = data.topics.find((t) => t.id === row.topicId);
  const base = { about: aboutStudent(), unit: row.unit, topic: topic?.name || '', question: row.text, taught: [...taught].sort(), notes: notes(row.unit, topic?.name || row.text.slice(0, 120), 6000) || '' };
  const read = (out) => { const c = stripComments(out.code, out.language); return { out, clean: c, extra: untaught(c.code, taught) }; };
  let best = read(await program(base));
  if (!taught.size) best.extra = []; // notes with no text teach nothing to check against
  if (best.extra.length) {
    const again = read(await program({ ...base, avoid: best.extra }));
    if (again.extra.length <= best.extra.length) best = again;
  }
  const x = {
    language: text(best.out.language).toLowerCase(), code: best.clean.code, output: text(best.out.output), untaught: best.extra,
    explanation: [...(best.out.explanation || []), ...best.clean.comments].map(text).filter(Boolean),
  };
  return patch('paperq', row.id, { explain: { ...x, breakdown: codeBreakdown(x), answer: '', fbd: '', diagram: null, schemeFile: null } }).explain;
}

// The shared full solution for a question (tools/gold.js), copied onto this student's question with its level: no AI.
export async function classExplain(row, shared = classGet) {
  if (!shareable(row)) return null;
  const g = await shared.get(row.unit, row.text).catch(() => null);
  if (!g?.solution || withdrawn(g)) return null;
  patch('paperq', row.id, { explain: { ...tidyExplain(g.solution), level: g.level, model: g.model, fromClass: true } });
  return currentExplain(row, shared);
}

const text = (v) => String(v || '').trim();
// A model's solution in the shape that is saved and shown (Solution.jsx). Also used by tools/gold.js.
export function shapeSolution(out, schemeFile = null, key = null, split = null) {
  const d = out.diagram || {};
  // a truss is drawn from its joints, and marked checked only when every joint balances in code
  const truss = d.kind === 'truss' && d.nodes?.length > 1 ? { ...d, checked: (() => { try { return checkTruss(d).ok; } catch { return false; } })() } : null;
  const diagram = truss || (d.kind && d.kind !== 'none' && d.length > 0 ? d : null);
  const list = (a) => (Array.isArray(a) ? a.map(text).filter(Boolean) : []);
  const steps = (out.steps || []).map((s) => ({ math: text(s.math).replace(/^\$+|\$+$/g, ''), reason: text(s.reason).replace(/^\[|\]$/g, ''), note: text(s.note) })).filter((s) => s.math);
  const parts = steps.length ? { given: list(out.given), find: text(out.find), assumptions: list(out.assumptions), method: text(out.method), steps, check: text(out.check), trap: text(out.trap), realLife: text(out.realLife) } : {};
  const fbd = text(out.fbd);
  const breakdown = text(out.breakdown) || breakdownOf({ ...parts, fbd });
  return tidyExplain({ ...parts, breakdown, fbd, diagram, answer: text(out.answer), schemeFile: schemeFile || null, trust: solutionTrust(text(out.answer), key, split) });
}
const keepSolution = (row, out, schemeFile = null) => patch('paperq', row.id, { explain: shapeSolution(out, schemeFile, row.key, row.split) }).explain;

// How many questions one AI call solves: a full solution runs to about 900 tokens plus 150 a mark, and one call
// writes up to OUT_BUDGET tokens, so short questions go 4 at a time and long ones 2 (1 when only one is left).
const OUT_BUDGET = 9000;
const SCHEME_BUDGET = 24000; // characters of marking scheme a batch carries (about 6k tokens)
export const solutionTokens = (row) => 900 + 150 * Math.min(Number(row.marks) || 10, 30);
export function nextBatch(rows) {
  const batch = [];
  let used = 0;
  for (const row of rows) {
    const need = solutionTokens(row);
    if (batch.length >= 4 || (batch.length >= 2 && used + need > OUT_BUDGET)) break;
    batch.push(row);
    used += need;
  }
  return { batch, tokens: used };
}

// "Solve several": body { unit, questionIds } → solves the next 2-4 that have no saved solution, in one AI call, and
// keeps each on its question. { done: [ids], left: [ids] }: the app calls again while anything is left.
export async function explainBatch({ unit, questionIds = [] }, { explain = explainSolutions, ready = aiReady, shared = classGet } = {}) {
  const rows = questionIds.map((id) => data.paperq.find((x) => x.id === id && x.unit === unit)).filter(Boolean);
  const fromClass = [];
  for (const r of rows) if (!savedExplain(r) && await classExplain(r, shared)) fromClass.push(r.id);
  const todo = rows.filter((r) => !savedExplain(r));
  if (!todo.length) return { done: fromClass, left: [] };
  if (programmingUnit(unit)) { // one at a time: each is checked against the notes
    if (!ready()) return { needAi: true, message: 'Solving needs the built-in AI. Take the questions to the Prompt Builder instead.' };
    await explainCode(todo[0]);
    return { done: [...fromClass, todo[0].id], left: todo.slice(1).map((r) => r.id) };
  }
  if (!ready()) return { needAi: true, message: 'Solving needs the built-in AI. Take the questions to the Prompt Builder instead.' };
  const { batch, tokens } = nextBatch(todo);
  const schemes = [...new Map(batch.map((r) => [r.fileId, schemeFor(r)]).filter(([, x]) => x)).values()];
  let room = SCHEME_BUDGET;
  const schemeText = schemes.map((x) => { const t = x.text.slice(0, Math.max(room, 0)); room -= t.length; return t; }).filter(Boolean);
  const items = batch.map((r) => ({ id: r.id, topic: data.topics.find((t) => t.id === r.topicId)?.name || '', question: r.text, expected: r.key?.answer || '' }));
  const out = await explain({ unit, items, schemes: schemeText, about: aboutStudent(), maxTokens: Math.min(24000, Math.round(tokens * 2.2)) });
  const done = [];
  for (const sol of out.solutions || []) {
    const row = batch.find((r) => r.id === sol.id);
    if (row && (sol.breakdown || sol.steps?.length)) { keepSolution(row, sol, schemeFor(row)?.name); done.push(row.id); }
  }
  if (!done.length) throw bad('The AI sent back no usable solutions. Try again, or solve them one at a time.', 502);
  done.unshift(...fromClass);
  return { done, left: todo.filter((r) => !savedExplain(r)).map((r) => r.id) };
}

// "Ask about this": body { unit, questionId, messages: [{ role, text }] } → { reply }. The chat lives in the app; each
// message is one AI action, grounded in the question, its saved solution and the unit's notes on the topic.
export async function askAbout({ unit, questionId, messages = [] }, { ask = followUp, ready = aiReady, notes = contextFor } = {}) {
  const row = data.paperq.find((x) => x.id === questionId && x.unit === unit);
  if (!row) throw bad('Pick a question first.');
  const history = (Array.isArray(messages) ? messages : []).slice(-12)
    .map((m) => ({ role: m.role === 'tutor' ? 'tutor' : 'student', text: String(m.text || '').trim().slice(0, 4000) })).filter((m) => m.text);
  if (history.at(-1)?.role !== 'student') throw bad('Type your question first.');
  if (!ready()) return { needAi: true, message: 'Asking about a solution needs the built-in AI. Take the question to the Prompt Builder instead.' };
  const topic = data.topics.find((t) => t.id === row.topicId);
  const sol = row.explain;
  const steps = (row.key?.checkpoints || []).map((c) => `${c.n}. ${c.step} ${c.equation} = ${c.value}`).join('\n');
  const out = await ask({
    about: aboutStudent(),
    unit, topic: topic?.name || '', question: row.text, solution: sol?.breakdown || steps, answer: sol?.answer || row.key?.answer || '',
    notes: topic ? notes(unit, topic.name, 4000) : '', history,
  });
  return { reply: String(out.reply || '').trim() };
}

// Ask about a passage (fixplan-e E4): text the student selected in a file, a solution or a guide, and their question.
// The passage is capped at 2,000 characters and the chat at its last 6 turns. For a Hub file whose text Crux has, up
// to 1,500 characters around the passage go with it, so symbols and the step before it make sense.
export const PASSAGE = { chars: 2000, around: 1500, turns: 6 };
const squash = (t) => String(t || '').replace(/\s+/g, ' ').trim();
export function aroundPassage(text, passage, around = PASSAGE.around) {
  const all = squash(text), p = squash(passage).slice(0, 200);
  if (!all || p.length < 8) return '';
  const at = all.indexOf(p);
  if (at < 0) return '';
  const half = Math.floor((around - Math.min(around, squash(passage).length)) / 2);
  return all.slice(Math.max(0, at - half), Math.min(all.length, at + squash(passage).length + half));
}
export async function askPassage({ unit, passage, where = {}, messages = [] }, { ask = followUp, ready = aiReady, notes = contextFor, files = () => library.files } = {}) {
  if (!data.units.some((u) => u.code === unit)) throw bad('Pick one of your units first.');
  const quote = String(passage || '').trim().slice(0, PASSAGE.chars);
  if (quote.length < 2) throw bad('Select some text first.');
  const history = (Array.isArray(messages) ? messages : []).slice(-PASSAGE.turns * 2)
    .map((m) => ({ role: m.role === 'tutor' ? 'tutor' : 'student', text: String(m.text || '').trim().slice(0, 2000) })).filter((m) => m.text);
  if (history.at(-1)?.role !== 'student') throw bad('Type your question first.');
  if (!ready()) return { needAi: true, message: 'Asking about a passage needs the built-in AI. Copy it into the Prompt Builder instead.' };
  const label = String(where.label || '').trim().slice(0, 120);
  const file = where.fileId ? files()[where.fileId] : null;
  const context = file?.unit === unit ? aroundPassage(file.text, quote) : '';
  const out = await ask({
    about: aboutStudent(), unit, passage: true,
    question: `The passage the student selected${label ? ` (from ${label}${where.page ? `, page ${where.page}` : ''})` : ''}:\n> ${quote.replace(/\n/g, '\n> ')}`,
    solution: context ? `The text around it in the same file:\n${context}` : '',
    notes: notes(unit, quote.slice(0, 160), 3000) || '', history,
  });
  return { reply: String(out.reply || '').trim() };
}

// "Broke here": the student found the checkpoint where their paper diverged. This is the only thing that counts as a
// failure against a sub-topic. Re-marking replaces the earlier mark.
export function markBroke({ id, step, subtopicId = null, errorType }) {
  const a = data.attempts.find((x) => x.id === id);
  if (!a) throw bad('That attempt was not found.', 404);
  if (a.verdict === 'right') throw bad('That answer matched the key, so there is no broken step.');
  if (!Number.isInteger(step) || step < 1 || step > (a.checkpoints?.length || 0)) throw bad('Pick one of the numbered checkpoints.');
  if (!ERROR_IDS.includes(errorType)) throw bad('Pick what kind of mistake it was.');
  const sub = subtopicId ? data.subtopics.find((s) => s.id === subtopicId && s.unit === a.unit) : null;
  if (subtopicId && !sub) throw bad('That sub-topic is not one of this unit\'s.');
  const prev = a.verdict === 'wrong' && a.subtopicId ? data.subtopics.find((s) => s.id === a.subtopicId) : null;
  if (prev) prev.mistakeCount = Math.max(0, (prev.mistakeCount || 0) - 1);
  if (sub) { sub.mistakeCount = (sub.mistakeCount || 0) + 1; sub.lastTested = new Date().toISOString(); }
  delete a.flag;
  return patch('attempts', id, { verdict: 'wrong', brokeAt: step, errorType, subtopicId: sub?.id || null, markedAt: new Date().toISOString() });
}

// A marked attempt as the context pack shows it: the question (paper and number, or the pasted text) and the
// checkpoint step where the working broke.
export function breakOf(a) {
  const row = data.paperq.find((q) => q.id === a.questionId);
  const text = String(row?.text || a.question || '').replace(/\s+/g, ' ').trim();
  const question = text ? `${row ? `${row.source} ${row.label || `Q${row.number}`}: ` : ''}${text.length > 160 ? `${text.slice(0, 160)}…` : text}` : '';
  return { ...a, question, checkpoint: a.brokeAt ? a.checkpoints?.[a.brokeAt - 1]?.step || '' : '' };
}

// "This checkpoint looks wrong": saves the flag and holds nothing against the student. The key or the AI may be the
// one that is wrong. Only an attempt that hasn't been marked broken can be flagged.
export function flagCheckpoint({ id, step = null, note = '' }) {
  const a = data.attempts.find((x) => x.id === id);
  if (!a) throw bad('That attempt was not found.', 404);
  if (a.verdict === 'wrong') throw bad('You already marked a broken step. Mark a different one to change it (on Discord: `mark broke <number>`).');
  // an AI or scheme key may be the wrong thing: forget it so the next try solves again (a key you typed stays)
  const row = data.paperq.find((q) => q.id === a.questionId);
  if (row?.key && row.key.source !== 'you') { delete row.key; save(); }
  // a shared solution's flag counts once per student per question (disputeSolution adds it to the shared row)
  const counted = Boolean(a.fromClass) && shareable(row) && !data.attempts.some((x) => x.id !== id && x.questionId === a.questionId && x.flag?.counted);
  return patch('attempts', id, { verdict: 'disputed', flag: { step, note: String(note).trim().slice(0, 300), at: new Date().toISOString(), ...(counted && { counted: true }) } });
}

// "This looks wrong", from the app and the bot: { id } for a checked answer (right ones too: a student can match a wrong
// key), or { unit, questionId } for a solution. Counted once a student a question on the shared row; only the count is
// shared, never who. At GOLD.flagsToReplace reports the shared answer is withdrawn. The owner is told.
export async function disputeSolution(body, { flag = flagSolution, tell = tellOwner } = {}) {
  let a = null;
  let row;
  let first;
  if (body.id) {
    const seen = data.attempts.find((x) => x.id === body.id);
    row = data.paperq.find((q) => q.id === seen?.questionId);
    first = !row?.reported;
    a = flagCheckpoint(body);
    if (first && a.flag?.counted === undefined && shareable(row) && (a.keySource === 'agreed' || row.explain?.fromClass)) a.flag.counted = true;
  } else {
    row = data.paperq.find((q) => q.id === body.questionId && q.unit === body.unit);
    if (!row) throw bad('Pick a question first.');
    first = !row.reported;
  }
  if (row) { row.reported = new Date().toISOString(); save(); }
  if (!first && row) return a || { reported: true, again: true };
  const n = row && shareable(row) && (!a || a.flag?.counted) ? await flag(row.unit, row.text) : null;
  await Promise.resolve(tell({ unit: row?.unit || a?.unit, where: row ? `${row.source} ${row.label || `Q${row.number || ''}`}` : 'a pasted question', answer: a?.keyAnswer || row?.explain?.answer || '', note: body.note, n })).catch((e) => console.error('report:', e.message));
  return a || { reported: true };
}

// The owner's DM about a report. What a student typed is cleaned: it goes out from the bot.
const clean = (s, n) => String(s || '').replace(/[*_~`|>@#<\[\]()]/g, ' ').replace(/https?:\S*/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
export async function tellOwner({ unit, where, answer, note, n }, { send = dm, take = bump } = {}) {
  const owner = process.env.OWNER_ID;
  const user = requestScope()?.user;
  if (!owner || !user || !(await take(user, 'report')).ok) return false;
  const state = n >= GOLD.flagsToReplace ? ' It has been withdrawn from the class.' : n ? ` Reports so far: ${n}.` : '';
  return send(owner, `Reported as wrong: **${clean(unit, 20)}** · ${clean(where, 160)}. Crux's answer: ${clean(answer, 120) || 'none'}.${note ? ` The student says: ${clean(note, 300)}` : ''}${state}`);
}
