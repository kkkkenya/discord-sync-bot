// Every API route of Crux, shared by the local dev server (index.js) and the Vercel function (api/router.js).
// Handlers read and write `data`, which is the signed-in student's document for this request (store.js).
import { coach, coachReady } from './coach.js';
import { aiReady, canRead, clamp, provider } from './ai.js';
import { makeQuestions, makeStudyMaterial, mapQuestions, markAnswers, suggestSubtopics, suggestTopics, transcribe } from './brain.js';
import { checkMedia, saveUpload } from './uploads.js';
import { LOCAL_TYPES, addLocalFile, bookExamples, contextFor, ensureLibrary, library, libraryMeta, localFiles, outlineContext, prepareUnit, remote, removeLocalFile } from './ingest.js';
import { ALL_UNITS, calendar, filesFor, searchFiles } from './library.js';
import { COURSES, cohortUnits, courses, validCohort } from './cohort.js';
import { ERROR_TYPES, LEARNER, PUBLIC_ROOMS, STAGES, TBA, validUnit } from './defs.js';
import { stageMix, validStage } from './stages.js';
import { masteryMap, withChange } from './mastery.js';

// the topic a practice question is filed under (the done bar's before and after)
const topicOfQuestion = (questionId) => data.topics.find((t) => t.id === data.paperq.find((x) => x.id === questionId)?.topicId);
import { checkSubtopic } from './analysis.js';
import { PARSER_VERSION, hintFields, isBook, parsePapers, pastePaper, predictFor, scannedPapers, teachFlags, weakspotsFor } from './weakspots.js';
import { garbled, predictedMock, readableQuestion } from './predict.js';
import { GOALS, STYLES, buildPack } from './context-pack.js';
import { isDay, nairobiDay, stats, todayPlan, unitStage } from './plan.js';
import { todayBoard } from './board.js';
import { buildPrompt } from './prompt.js';
import { nextActions } from './next.js';
import { ankiResponse } from './anki-store.js';
import { activity, insights } from './insights.js';
import { progress } from './progress.js';
import { examsToAsk, mergeExams, tellExam } from './after-exam.js';
import { roomQuestion, tryQuestion } from './try-store.js';
import { deleteNote, importNotes, listNotes, loadNotes, ownNotes } from './notes-store.js';
import { bump, usedToday } from './usage.js';
import { downloadLink } from './downloads.js';
import { requestScope } from './store.js';
import { KITS, KIT_FOR, makeKitFor } from './kit.js';
import { focusCounts, setFocus } from './focus.js';
import { allClassLists, classHints, classList, confirmHint, listOf, offerList, removeHint, shareHint } from './shared.js';
import { findMaterial, topicOf } from './topic-finder.js';
import { newMaterial } from './inbox.js';
import { makeGuideFor } from './guide.js';
import { contributors, finishUpload, myUploads, postedDays, startUpload, unitPapers } from './hub-uploads.js';
import { rewardInfo } from './rewards.js';
import { askText, firstAsk, schemeList } from './schemes.js';
import { dm } from '../../lib/discord.js';
import { learnFor, topicPlaces } from './learn-store.js';
import { aboutStudent, learnerState, learnerUpdate } from './learner-store.js';
import { KEY_LABEL, askAbout, askPassage, breakOf, checkAnswer, checkPhoto, classExplain, currentExplain, disputeSolution, ensureCheckpoints, explainBatch, explainQuestion, markBroke, savedExplain } from './practice.js';
import { LISTS, add, data, patch, remove, save } from './store.js';
import { CAPS, INTAKE } from './defs.js';
import { cleanAnswers, followUps, makePlan, notePlan, planAllowed } from './intake.js';

// The retired flashcards (cards, reviews) stay in study.json but never go to the dashboard; only their count does,
// for the one-time "flashcards retired" note.
const state = () => {
  const today = nairobiDay();
  const { cards, reviews, ...shown } = data;
  const units = Object.fromEntries(data.units.map((u) => [u.code, unitStage(u, today)]));
  return {
    units, stageMix: stageMix(Object.values(units).map((x) => x.stage)), stages: STAGES.map(({ maxDays, ...s }) => s),
    errorTypes: ERROR_TYPES, kits: { names: KITS, forStage: KIT_FOR },
    goals: Object.entries(GOALS).map(([id, g]) => ({ id, name: g.name })),
    styles: Object.entries(STYLES).map(([id, x]) => ({ id, name: x.name })),
    today, data: shown, calendar, plan: todayPlan(today), stats: stats(today),
    retiredCards: cards?.length || 0, coach: coachReady(), ai: aiReady(), media: { image: canRead('image'), audio: canRead('audio') }, provider: provider(), settings: data.settings,
    mastery: masteryMap(today), library: libraryMeta(), board: todayBoard(today), examsToAsk: examsToAsk(data, today),
    next: nextActions(today, { prepared: new Set(Object.values(library.files).filter((e) => e.text).map((e) => e.unit)) }),
  };
};

// every intake model call counts, plans or not (a failed or empty plan used to be free to retry forever)
// The count is the database's (crux_bump), taken before the call: a count kept on the student's document was lost
// whenever the call failed, and shared by parallel requests.
const intakeCall = async (ctx) => {
  if (ctx?.redo) return; // a redo after a save conflict reuses the answer already paid for
  const used = await bump(ctx?.user || { id: 'local', tier: 'owner' }, 'intake');
  if (!used.ok) throw Object.assign(new Error("That's enough plan questions for today. Try again tomorrow."), { status: 429 });
};
const intakeLimit = () => Object.assign(new Error(`You've made ${INTAKE.perDay} plans today. Try again tomorrow.`), { status: 429 });

const routes = {
  'GET /api/state': () => state(),
  'GET /api/me': (q, body, ctx) => ctx.user,
  // Everything Crux keeps about you, as one JSON file (Settings → Export my data).
  'GET /api/export': async (q, body, ctx) => ({ exportedAt: new Date().toISOString(), user: ctx?.user, doc: JSON.parse(JSON.stringify(data)), notes: await listNotes(ctx?.user?.id), about: learnerState(ctx?.today || nairobiDay()) }),
  // a text file (Response), not JSON: the router and the local server send it as it is
  'GET /api/export/anki': (q) => ankiResponse(q?.get?.('unit') || ''),
  // "Bring data back": a file from Export my data, merged in. Nothing you have now is replaced: units, topics,
  // attempts, notes, highlights and the rest come back only where they're missing. { added: { list: n }, notes }.
  'POST /api/import': async (q, body, ctx) => importData(body || {}, ctx?.user?.id),
  // Imported notes (Obsidian, Notion): parsed in the browser, saved per unit and title.
  'GET /api/notes': (q, body, ctx) => listNotes(ctx.user.id, q.get('unit')),
  // Today's AI actions against the member's limit, for Settings.
  // the bell and the Focus page: small, cheap reads the app makes at most every few minutes
  // the shared unit library: the class's topic list for a unit. Opening a unit with your own list of 3+ topics
  // shares it if the class has none yet; using the class list copies it into your document.
  'GET /api/class': async (q, body, ctx) => {
    const unit = q.get('unit');
    const mine = listOf(data, unit);
    // only a unit you take, that the university has, can start a class list
    const offer = data.units.some((u) => u.code === unit) && ALL_UNITS.some((u) => u.codes.includes(unit));
    const list = (await offerList(unit, offer ? mine : [], ctx?.user?.id || 'local').catch(() => null)) || await classList(unit).catch(() => null);
    return { list, yours: mine.length };
  },
  'POST /api/class/use': async (q, { unit } = {}) => {
    if (!data.units.some((u) => u.code === unit)) throw Object.assign(new Error('Pick one of your units first.'), { status: 400 });
    const list = await classList(unit);
    if (!list) throw Object.assign(new Error('No class list for this unit yet.'), { status: 404 });
    let order = Math.max(0, ...data.topics.filter((t) => t.unit === unit).map((t) => t.order || 0));
    for (const t of list.topics) {
      let tp = data.topics.find((x) => x.unit === unit && x.name.toLowerCase() === t.name.toLowerCase());
      if (!tp) tp = add('topics', { unit, name: t.name, status: 'red', order: ++order });
      let n = Math.max(0, ...data.subtopics.filter((x) => x.topicId === tp.id).map((x) => x.order || 0));
      const have = new Set(data.subtopics.filter((x) => x.topicId === tp.id).map((x) => x.name.toLowerCase()));
      for (const name of t.subtopics || []) if (!have.has(name.toLowerCase())) add('subtopics', { ...checkSubtopic({ name, kind: 'concept' }, { create: true }), unit, topicId: tp.id, order: ++n });
    }
    parsePapers(unit); // the new topics tag the unit's past-paper questions straight away
    return state();
  },
  // the owner can replace a unit's class list with theirs (a better or corrected outline)
  'POST /api/class/share': async (q, { unit } = {}, ctx) => {
    if (ctx?.user && ctx.user.tier !== 'owner') throw Object.assign(new Error('Only the owner can replace a class list.'), { status: 403 });
    return { list: await offerList(unit, listOf(data, unit), ctx?.user?.id || 'local', { force: true }) };
  },
  // class hints: a lecturer hint marked "the whole class heard this", with a count of who heard it too
  'GET /api/class/hints': (q, body, ctx) => classHints(q.get('unit'), ctx?.user?.id || 'local'),
  'POST /api/class/hints': async (q, { unit, kind, text, topicIds = [] } = {}, ctx) => {
    if (!data.units.some((u) => u.code === unit)) throw Object.assign(new Error('Pick one of your units first.'), { status: 400 });
    if (!['focus', 'exclude', 'note'].includes(kind) || !String(text || '').trim()) throw Object.assign(new Error('A hint needs its words and a kind.'), { status: 400 });
    const topics = data.topics.filter((t) => topicIds.includes(t.id)).map((t) => t.name);
    if (ctx?.user && !(await bump(ctx.user, 'hint')).ok) throw Object.assign(new Error("That's enough class hints for today. Add more tomorrow."), { status: 429 });
    return shareHint(unit, { kind, text, topics }, ctx?.user?.id || 'local');
  },
  'POST /api/class/hints/remove': async (q, { id } = {}, ctx) => {
    if (ctx?.user && ctx.user.tier !== 'owner') throw Object.assign(new Error('Only the owner can remove a class hint.'), { status: 403 });
    return { removed: await removeHint(id) };
  },
  // "I heard it too": counts you once and copies the hint into your own hints, so it moves your predictions
  'POST /api/class/hints/confirm': async (q, { id } = {}, ctx) => {
    const me = ctx?.user?.id || 'local';
    const h = await confirmHint(id, me);
    if (!h) throw Object.assign(new Error('That hint is gone.'), { status: 404 });
    if (data.units.some((u) => u.code === h.unit_code) && !data.hints.some((x) => x.unit === h.unit_code && x.text === h.text)) {
      const names = (h.topics || []).map((n) => n.toLowerCase());
      const topicIds = data.topics.filter((t) => t.unit === h.unit_code && names.includes(t.name.toLowerCase())).map((t) => t.id);
      add('hints', hintFields(h.unit_code, h.text, { kind: h.kind, topicIds: topicIds.length ? topicIds : undefined }));
    }
    return classHints(h.unit_code, me);
  },
  'POST /api/sync': (q, body = {}) => {
    const at = Date.now();
    data.settings.sync = { ...data.settings.sync };
    for (const k of ['look', 'unit', 'bellSeen', 'inboxSeen', 'focus']) if (k in body) data.settings.sync[k] = { v: body[k], at };
    save();
    return { at };
  },
  'GET /api/inbox': (q) => newMaterial(data.units.map((u) => u.code), q.get('since')),
  'GET /api/focus': (q, body, ctx) => focusCounts(ctx?.user?.id || 'local', q.get('unit') || null).catch(() => ({ others: null, room: null })),
  'POST /api/focus': (q, { until = null, unit = null } = {}, ctx) => setFocus(ctx?.user?.id || 'local', until, Date.now(), PUBLIC_ROOMS.some((r) => r.id === unit) ? unit : null) /* the public rooms (defs.js); hosted rooms count as focusing, without a room */.catch((e) => { if (e.status) throw e; return { others: null, room: null }; }),
  'GET /api/usage': async (q, body, ctx) => ({ ai: await usedToday(ctx?.user, 'ai'), download: await usedToday(ctx?.user, 'download') }),
  'POST /api/notes/import': (q, { notes } = {}, ctx) => importNotes(ctx.user.id, notes, data.units.map((u) => u.code)),
  // Units for a course + year (default: the saved cohort, else EMM year 3), plus the whole catalogue to search.
  'GET /api/catalog': (q) => {
    const saved = data.settings.cohort || { course: 'EMM', year: 3, sem: 1 };
    const course = COURSES[q.get('course')] ? q.get('course') : saved.course;
    const year = Number(q.get('year')) || saved.year;
    return { courses: courses(ALL_UNITS), course, year, ...cohortUnits(ALL_UNITS, { course, year }), all: ALL_UNITS };
  },
  // A unit's marking schemes beside their papers, and the papers with none yet (UnitSchemes.jsx, Crux Harness).
  'GET /api/schemes': async (q) => {
    const unit = q.get('unit');
    if (!unit) return { schemes: [], missing: [] };
    const { files, note } = await filesFor(unit);
    return { note: note || null, ...schemeList(files) };
  },
  // "Ask for the marking scheme": a DM to the owner about one of the unit's papers with no scheme, once per student,
  // paper and day, and at most LIMITS.ask a day (counted in the database).
  'POST /api/schemes/ask': async (q, { unit, paperId } = {}, ctx) => {
    if (typeof unit !== 'string' || !unit.trim() || !/^\d{1,12}$/.test(String(paperId ?? ''))) throw Object.assign(new Error('Pick a paper first.'), { status: 400 });
    const { files } = await filesFor(unit.trim());
    const paper = schemeList(files).missing.find((p) => p.id === String(paperId));
    if (!paper) throw Object.assign(new Error('That paper already has a scheme, or is not on the hub.'), { status: 400 });
    if (!firstAsk(ctx.user.id, unit, paper.id, nairobiDay())) return { asked: true, again: true };
    const used = await bump(ctx.user, 'ask');
    if (!used.ok) throw Object.assign(new Error("You've asked for 5 schemes today. Ask again tomorrow."), { status: 429 });
    const owner = process.env.OWNER_ID;
    const sent = owner ? await dm(owner, askText(unit, paper.name, ctx.user.name)) : false;
    return { asked: true, sent };
  },
  // The Hub files page: every hub file whose name or unit code has all the typed words, grouped by unit.
  'GET /api/hubfiles': (q) => searchFiles(q.get('q')),
  // The topic finder (no AI): turns a plain topic query into matching units and hub files before a study session starts.
  'GET /api/find': async (q) => {
    const raw = String(q?.get?.('q') || '').slice(0, 200);
    const topic = topicOf(raw);
    if (!topic) return { units: [], files: [] };
    const topicLists = await allClassLists();
    const first = findMaterial(raw, { units: ALL_UNITS, topicLists, files: [] }, { maxUnits: 8 });
    const nameHits = await searchFiles(topic).catch(() => ({ units: [] }));
    const canonical = new Map(ALL_UNITS.flatMap((u) => u.codes.map((c) => [c, u.code])));
    const unitCodes = [];
    const addCode = (c) => {
      const code = canonical.get(c) || c;
      if (code && !unitCodes.includes(code) && unitCodes.length < 8) unitCodes.push(code);
    };
    for (const u of first.units) addCode(u.code);
    for (const g of nameHits.units || []) addCode(g.unit);
    await ensureLibrary(unitCodes);
    const lists = await Promise.all(unitCodes.map((c) => filesFor(c).catch(() => ({ files: [] }))));
    const files = [];
    const seen = new Set();
    unitCodes.forEach((code, idx) => {
      const hubFiles = lists[idx]?.files || [];
      for (const f of hubFiles) {
        if (seen.has(f.id)) continue;
        seen.add(f.id);
        const e = library.files[f.id];
        files.push({ id: f.id, name: f.name, unit: f.unit || code, pages: e?.pages || 0, text: e?.text || '', pageStarts: e?.pageStarts });
      }
      if (!hubFiles.length) {
        const codes = ALL_UNITS.find((u) => u.code === code)?.codes || [code];
        for (const [id, e] of Object.entries(library.files)) {
          if (seen.has(id) || e.local || !codes.includes(e.unit)) continue;
          seen.add(id);
          files.push({ id, name: e.name, unit: e.unit || code, pages: e.pages || 0, text: e.text || '', pageStarts: e.pageStarts });
        }
      }
    });
    return findMaterial(raw, { units: ALL_UNITS, topicLists, files });
  },
  // A unit's server files merged with the ingested context-library cache (sync status + extracted text).
  'GET /api/library': async (q) => {
    const unit = q.get('unit');
    if (!unit) return { files: [] };
    const { files: hub, note } = await filesFor(unit);
    const files = [...hub, ...localFiles(unit)];
    const merged = files.map((f) => {
      const e = library.files[f.id];
      return { id: f.id, name: f.name, paper: f.paper, url: f.url, synced: Boolean(e), status: e?.status || null, chars: e?.text?.length || 0, pages: e?.pages || 0, text: q.get('lite') ? '' : e?.text || '', local: Boolean(e?.local) }; // lite: names only (the rooms paper picker)
    });
    return { note, files: merged };
  },
  // Reads a unit's files into the shared library (scans through OCR), about 45 seconds at a time: the app calls again
  // while `pending` > 0. Then reads the unit's past papers into questions (no AI), so Predict is ready.
  'POST /api/library/prepare': async (q, { unit }) => {
    if (!data.units.some((u) => u.code === unit)) throw Object.assign(new Error('Pick one of your units first.'), { status: 400 });
    const { files, note } = await filesFor(unit);
    if (note) return { note, files: [], done: 0, total: 0, pending: 0 };
    const { results, ...progress } = await prepareUnit(files, unit);
    return { files: results, ...progress, parsed: parsePapers(unit) };
  },
  // A file from this computer: { unit, name, file: { data (base64) } }. Kept in the library, then the unit's papers are
  // read again, so a tutorial's questions (and its printed answers, as keys) show up straight away.
  'POST /api/library/upload': async (q, { unit, name, file }) => {
    if (!data.units.some((u) => u.code === unit)) throw Object.assign(new Error('Pick one of your units first.'), { status: 400 });
    if (remote()) throw Object.assign(new Error("Adding files from your device isn't ready on the web yet. Drop them in the Hub Dumper folder instead."), { status: 400 });
    if (!LOCAL_TYPES.test(String(name || '')) || !file?.data) throw Object.assign(new Error('Add a PDF, Word (.docx), PowerPoint (.pptx) or text file.'), { status: 400 });
    const added = await addLocalFile(unit, String(name), Buffer.from(file.data, 'base64'));
    if (!added.chars) return { ...added, note: 'No text could be read from it (a scan or picture). Paste its questions in Predict instead.' };
    return { ...added, parsed: parsePapers(unit) };
  },
  'POST /api/library/remove': (q, { id }) => {
    const unit = library.files[id]?.unit;
    const removed = removeLocalFile(id);
    if (removed) { data.paperq = data.paperq.filter((x) => x.fileId !== id); save(); }
    return { removed, ...(removed && unit && { parsed: parsePapers(unit) }) };
  },
  // AI topic suggestions for a unit from its synced course outline and past papers; nothing is saved until the
  // student adds them.
  'POST /api/topics/suggest': async (q, { unit }) => {
    const u = data.units.find((x) => x.code === unit);
    if (!u) throw Object.assign(new Error('Pick one of your units first.'), { status: 400 });
    if (!aiReady()) throw Object.assign(new Error('No AI key for the selected provider. Copy the topics from the course outline by hand, or use the Prompt Builder.'), { status: 400 });
    if (!data.paperq.some((x) => x.unit === unit)) parsePapers(unit);
    const have = data.topics.filter((t) => t.unit === unit).map((t) => t.name);
    const { text, sources, outline } = outlineContext(unit, data.paperq.filter((x) => x.unit === unit && !isBook(x)).map((x) => x.text));
    const { topics } = await suggestTopics({ unit, title: u.title, have, context: text, outline });
    return { suggestions: topics.filter((t) => !have.some((h) => h.toLowerCase() === t.name.toLowerCase())), sources, outline };
  },
  // body: [{ code, title }] — the units you're taking. Keeps the dates and confidence you already set; a unit you
  // untick is remembered in settings.unitArchive (its topics and logs are never touched), so ticking it again
  // brings its date back.
  'PUT /api/units': (q, body) => {
    if (!Array.isArray(body)) throw Object.assign(new Error('expected a list of units'), { status: 400 });
    // a code already saved may stay: refusing it would stop the student changing their list at all
    if (!body.every((u) => validUnit(u?.code) || data.units.some((x) => x.code === u?.code))) throw Object.assign(new Error('That is not a unit code.'), { status: 400 });
    const archive = data.settings.unitArchive ||= {};
    const keep = new Set(body.map((u) => u.code));
    for (const u of data.units) if (!keep.has(u.code)) { const { code, title, ...rest } = u; archive[code] = rest; }
    data.units = body.map((u) => ({ ...archive[u.code], ...data.units.find((x) => x.code === u.code), code: u.code, title: u.title || '' }));
    for (const code of keep) delete archive[code];
    save();
    return state();
  },
  // catDate: 'YYYY-MM-DD', 'TBA' or null (use the KU calendar)
  'PATCH /api/units': (q, body) => {
    const u = data.units.find((x) => x.code === q.get('code'));
    if (!u) throw Object.assign(new Error('not one of your units'), { status: 404 });
    if ('catDate' in body && !(body.catDate === null || body.catDate === TBA || isDay(body.catDate))) throw Object.assign(new Error('a date (YYYY-MM-DD), TBA, or nothing'), { status: 400 });
    if ('stage' in body && !validStage(body.stage)) throw Object.assign(new Error('unknown study stage'), { status: 400 });
    Object.assign(u, body, { code: u.code });
    save();
    return state();
  },
  'POST /api/teach': async (q, { unit, topic, text }, ctx) => withChange(() => data.topics.find((x) => x.unit === unit && x.name.toLowerCase() === String(topic || '').toLowerCase()), () => teachBack({ unit, topic, text }), ctx?.today),
  // A spoken teach-back (Phase 9): { unit, topic, audio: { mime, data } } → transcribed, then marked like a typed one.
  'POST /api/teach/audio': async (q, { unit, topic, audio }) => {
    if (!unit || !topic) throw Object.assign(new Error('Pick the unit and the topic first.'), { status: 400 });
    const clip = checkMedia(audio, 'audio');
    if (!canRead('audio')) throw Object.assign(new Error(`${provider()} can't listen to recordings. Switch to Gemini in Settings, or type your explanation.`), { status: 400 });
    const { transcript, clear } = await transcribe({ topic, audio: clip });
    if (!clear || String(transcript || '').trim().length < 20) return { unclear: true, transcript: transcript || '', message: 'That recording was too quiet, too short or off the topic. Record again somewhere quieter, or type it.' };
    return { ...(await teachBack({ unit, topic, text: transcript.trim(), audio: saveUpload(clip, 'voice') })), transcript: transcript.trim() };
  },
  // body: { topicId, name } or { topicId, names: [...] } — add one or several sub-topics under a topic
  'POST /api/subtopics': (q, body) => {
    if (body.restore) return { added: [add('subtopics', checkSubtopic(body.restore, { create: true }))] }; // undo a delete
    const tp = data.topics.find((t) => t.id === body.topicId);
    if (!tp) throw Object.assign(new Error('pick a topic first'), { status: 400 });
    const names = (body.names || [body.name]).map((n) => String(n || '').trim()).filter(Boolean);
    if (!names.length) throw Object.assign(new Error('a sub-topic needs a name'), { status: 400 });
    let order = Math.max(0, ...data.subtopics.filter((s) => s.topicId === tp.id).map((s) => s.order || 0));
    const have = new Set(data.subtopics.filter((s) => s.topicId === tp.id).map((s) => s.name.toLowerCase()));
    const added = [];
    for (const name of names) {
      if (have.has(name.toLowerCase())) continue;
      have.add(name.toLowerCase());
      added.push(add('subtopics', { ...checkSubtopic({ name, kind: body.kind || 'concept' }, { create: true }), unit: tp.unit, topicId: tp.id, order: ++order }));
    }
    return { added };
  },
  // The 60-second self-audit: { ratings: { <subtopicId>: 'solid'|'shaky'|'stuck'|'untested' } }
  'POST /api/subtopics/audit': (q, { ratings = {} }) => {
    const at = new Date().toISOString();
    for (const [id, audit] of Object.entries(ratings)) {
      const s = data.subtopics.find((x) => x.id === id);
      if (!s) throw Object.assign(new Error('unknown sub-topic'), { status: 404 });
      Object.assign(s, checkSubtopic({ audit }), { auditAt: at, auditFrom: 'you' });
    }
    save();
    return state();
  },
  // The files a pack can carry, for the Prompt Builder's file list: { files: [{ id, name, paper, size (bytes) | null,
  // tokens, scanned }] }. Sizes come from the hub's file index; tokens from the text Crux has read.
  'GET /api/pack/files': async (q) => {
    const unit = q.get('unit');
    const hub = new Map((await filesFor(unit).catch(() => ({ files: [] }))).files.map((f) => [String(f.id), f]));
    const files = Object.entries(library.files).filter(([, e]) => e.unit === unit)
      .map(([id, e]) => ({ id, name: e.name, paper: Boolean(e.paper), size: hub.get(id)?.size || null, tokens: Math.ceil((e.text || '').length / 4), scanned: !e.text }))
      .sort((a, b) => Number(b.paper) - Number(a.paper) || a.name.localeCompare(b.name));
    return { files };
  },
  // Deep Context Pack: { unit, topicId? | topic? (name), questionIds? | questionId?, fileIds?, goal? } → { prompt, md,
  // filename, checklist, tokens, cut }. fileIds limits the course material to those files. Works without an AI key.
  'POST /api/pack': (q, body) => {
    const unit = data.units.find((u) => u.code === body.unit);
    if (!unit) throw Object.assign(new Error('Pick one of your units first.'), { status: 400 });
    if (body.goal && !GOALS[body.goal]) throw Object.assign(new Error('unknown goal'), { status: 400 });
    const wanted = Array.isArray(body.questionIds) ? body.questionIds : body.questionId ? [body.questionId] : [];
    const targets = wanted.map((id) => data.paperq.find((x) => x.id === id && x.unit === unit.code)).filter(Boolean).slice(0, 12);
    const question = targets[0] || null;
    const only = Array.isArray(body.fileIds) ? new Set(body.fileIds.map(String)) : null;
    const topic = data.topics.find((t) => t.unit === unit.code && (t.id === (body.topicId || question?.topicId) || (body.topic && t.name.toLowerCase() === String(body.topic).toLowerCase()))) || null;
    const subs = data.subtopics.filter((s) => s.unit === unit.code && (!topic || s.topicId === topic.id));
    const ids = new Set(subs.map((s) => s.id));
    const { critical, errors } = weakspotsFor(unit.code, nairobiDay());
    const since = Date.now() - 30 * 86400000;
    const cohort = data.settings.cohort ? { ...data.settings.cohort, name: COURSES[data.settings.cohort.course] } : null;
    return buildPack({
      unit, cohort, stage: body.stage && validStage(body.stage) ? body.stage : unitStage(unit).stage.id, topic, subtopics: subs, goal: body.goal, style: body.style, focus: body.focus,
      weak: critical.filter((c) => !topic || c.topicId === topic.id), errors: errors.counts,
      hints: data.hints.filter((h) => h.unit === unit.code && (!topic || !h.topicIds?.length || h.topicIds.includes(topic.id))),
      questions: data.paperq.filter((x) => x.unit === unit.code && (topic ? x.topicId === topic.id : true)).slice(0, 40),
      targets,
      failures: data.attempts.filter((a) => a.verdict === 'wrong' && Date.parse(a.at) >= since && (ids.has(a.subtopicId) || (topic && a.topicId === topic.id))).map(breakOf),
      files: Object.entries(library.files).filter(([id, e]) => e.unit === unit.code && (!only || only.has(id))).map(([, e]) => ({ name: e.name, paper: e.paper, text: e.text || '' })),
      today: nairobiDay(),
      guide: topic?.guide || null,
      places: topic ? topicPlaces(unit.code, topic) : [],
      unitTopics: data.topics.filter((t) => t.unit === unit.code).sort((a, b) => (a.order || 0) - (b.order || 0)).map((t) => t.name),
    });
  },
  // Checkpoint feedback: { unit, questionId? | question?, topicId?, answer, operations?, key?, showCheckpoints? } →
  // the verdict, the answer key and its source, and numbered checkpoints. Nothing is held against you until you
  // mark the step where your working broke.
  // Learn a topic: { unit, topicId } → pages to read in your own files, questions to try, then what next. No AI.
  'GET /api/learn': async (q) => learnFor(q.get('unit'), q.get('topicId')),
  // The learner file (E5): what Crux knows about you, with evidence, your notes, and the block prompts get (<= 600 characters).
  // POST: one edit { action: addNote | deleteNote | hide | show | clear }. No AI.
  'GET /api/learner': (q, body, ctx) => learnerState(ctx?.today || nairobiDay()),
  'POST /api/learner': (q, body, ctx) => learnerUpdate(body || {}, ctx?.today || nairobiDay()),
  // The intake and study plan (server/intake.js, fixplan-j U5). The owner pays for these two calls, so they are NOT in
  // USES_AI; their own limit is INTAKE.perDay plans a Nairobi day.
  'GET /api/intake/plan': () => ({ plan: data.studyPlan || null, startedSteps: data.startedSteps || [] }),
  'POST /api/intake/questions': async (q, body, ctx) => {
    const today = ctx?.today || nairobiDay();
    if (!planAllowed(data, today)) throw intakeLimit();
    await intakeCall(ctx);
    return { questions: await followUps(cleanAnswers(body?.answers)) };
  },
  'POST /api/intake/plan': async (q, body, ctx) => {
    const today = ctx?.today || nairobiDay();
    if (!planAllowed(data, today)) throw intakeLimit();
    const answers = cleanAnswers(body?.answers);
    if (!answers.units?.length) throw Object.assign(new Error('Pick at least one unit first.'), { status: 400 });
    await intakeCall(ctx);
    const plan = await makePlan(answers, body?.extra, { today });
    if (!plan.weeks.length) throw Object.assign(new Error("Couldn't make a plan from those answers. Try again in a moment."), { status: 502 });
    data.studyPlan = { ...plan, madeAt: today, answers };
    data.startedSteps = [];
    notePlan(data, today);
    save();
    return { plan: data.studyPlan, startedSteps: [] };
  },
  // A plan step was opened as a session: Today's "Next up" moves on to the next one.
  'POST /api/intake/started': (q, body) => {
    const id = String(body?.id || '');
    const known = (data.studyPlan?.weeks || []).some((w) => w.steps.some((s) => s.id === id));
    if (!known) throw Object.assign(new Error('That step is not in your plan.'), { status: 404 });
    if (!(data.startedSteps || []).includes(id)) { data.startedSteps = [...(data.startedSteps || []), id]; save(); }
    return { startedSteps: data.startedSteps };
  },
  // Files a student adds for the hub: a link to upload straight to storage, then "done" queues it for the hub PC.
  'POST /api/uploads/start': async (q, body, ctx) => startUpload(body || {}, ctx.user),
  'POST /api/uploads/done': async (q, body, ctx) => finishUpload(body || {}, ctx.user),
  'GET /api/uploads/papers': (q) => ({ papers: unitPapers(q.get('unit')) }),
  'GET /api/uploads': async (q, body, ctx) => ({ files: await myUploads(q.get('unit'), ctx.user), credits: await rewardInfo(ctx.user, ctx.today || nairobiDay()) }),
  // A topic's study guide: { unit, topicId, fresh? } → what to learn and where in your books. Shared with the class.
  'POST /api/learn/guide': async (q, body) => makeGuideFor(body || {}),
  // Study kit (Phase 10): { unit, kind?, topicId? } → the saved material, or { needKey, goal } with no AI key.
  'POST /api/materials/make': async (q, body) => makeKitFor(body || {}),
  'POST /api/attempts/check': async (q, body, ctx) => withChange(() => topicOfQuestion(body?.questionId), () => checkAnswer(body || {}), ctx?.today),
  // A photo of your working (Phase 9): { unit, questionId? | question?, image: { mime, data } } → read, checked, and
  // the broken checkpoint suggested.
  'POST /api/attempts/photo': async (q, body, ctx) => withChange(() => topicOfQuestion(body?.questionId), () => checkPhoto(body || {}), ctx?.today),
  'POST /api/attempts/checkpoints': async (q, body) => ensureCheckpoints(body || {}),
  // The full worked solution and free body diagram for a question: { unit, questionId, fresh? }.
  'GET /api/attempts/explain': async (q) => {
    const row = data.paperq.find((x) => x.id === q.get('questionId') && x.unit === q.get('unit'));
    return (row && (await currentExplain(row) || await classExplain(row))) || { none: true }; // a shared solution costs no AI
  },
  'POST /api/attempts/explain': async (q, body) => explainQuestion(body || {}),
  // Solve several: { unit, questionIds } → the next 2-4 solved in one AI call; { done, left }.
  'POST /api/attempts/explain-batch': async (q, body) => explainBatch(body || {}),
  // "Ask about this": { unit, questionId, messages } → { reply }, a follow-up on the question and its solution
  'POST /api/attempts/ask': async (q, body) => askAbout(body || {}),
  'POST /api/ask/passage': async (q, body) => askPassage(body || {}), // fixplan-e E4: ask about selected text
  'POST /api/attempts/broke': (q, body, ctx) => withChange(() => data.topics.find((t) => t.id === data.attempts.find((a) => a.id === body?.id)?.topicId), () => markBroke(body || {}), ctx?.today),
  'POST /api/attempts/flag': async (q, body) => disputeSolution(body || {}),
  // The weakspot matrix for one unit: critical sub-topics (exam weight × weakness) and recurring errors.
  // Insights across every unit: weakspots by priority (with the mistakes behind each and when it was last tried),
  // mistakes by type over 14 days, and questions tried per day for 14 days.
  'GET /api/insights': (q, body, ctx) => insights(ctx?.today || nairobiDay()),
  // Strengths and weaknesses: a score for each kind of mistake, now, before and by half-year, and each unit's understanding.
  'GET /api/progress': () => progress(data),
  // One real past-paper question to try: ?turn=n for another, ?unit= for one unit; ?room=hub&unit= for the question
  // everyone in that public room is on. No AI.
  'GET /api/try': (q, body, ctx) => (q.get('room') ? roomQuestion(q.get('room'), q.get('unit')) : tryQuestion({ unit: q.get('unit'), turn: Number(q.get('turn')) || 0, today: ctx?.today || nairobiDay() })),
  'GET /api/exams': (q, body, ctx) => ({ examsToAsk: examsToAsk(data, ctx?.today || nairobiDay()) }),
  // How a paper went: { unit, date, how, note? }, asked the first time Crux opens after its day.
  'POST /api/exams': (q, body, ctx) => { tellExam(data, body || {}); save(); return { examsToAsk: examsToAsk(data, ctx?.today || nairobiDay()) }; },
  'GET /api/activity': async (q, body, ctx) => {
    const today = ctx?.today || nairobiDay();
    const since = new Date(Date.parse(`${today}T00:00:00+03:00`) - 150 * 864e5).toISOString();
    return activity(today, ctx?.user ? await postedDays(ctx.user, since).catch(() => []) : []);
  },
  'GET /api/contributors': async (q, body, ctx) => contributors(ctx?.user || {}),
  'GET /api/weakspots': (q) => {
    const unit = q.get('unit');
    if (!data.units.some((u) => u.code === unit)) throw Object.assign(new Error('Pick one of your units first.'), { status: 400 });
    return weakspotsFor(unit, nairobiDay());
  },
  // Predictions for one unit: ranked topics, its parsed past-paper questions, hints and scanned papers.
  'GET /api/predict': (q) => {
    const unit = q.get('unit');
    if (!data.units.some((u) => u.code === unit)) throw Object.assign(new Error('Pick one of your units first.'), { status: 400 });
    // papers read by an older question splitter are read again once (no AI), so fixes reach saved questions
    const read = data.settings.papersRead ||= {};
    if (read[unit] !== PARSER_VERSION) { parsePapers(unit); read[unit] = PARSER_VERSION; save(); }
    return { ranked: predictFor(unit, nairobiDay()), questions: data.paperq.filter((x) => x.unit === unit), hints: data.hints.filter((h) => h.unit === unit), scanned: scannedPapers(unit) };
  },
  // Re-read the unit's synced past papers (no AI). Your topic corrections are kept.
  'POST /api/predict/parse': (q, { unit }) => {
    if (!data.units.some((u) => u.code === unit)) throw Object.assign(new Error('Pick one of your units first.'), { status: 400 });
    return parsePapers(unit);
  },
  // Paste a paper's questions by hand: { unit, label: '2022 CAT 1', text }
  'POST /api/predict/paste': (q, { unit, label, text }) => {
    if (!data.units.some((u) => u.code === unit)) throw Object.assign(new Error('Pick one of your units first.'), { status: 400 });
    if (!String(text || '').trim() || !String(label || '').trim()) throw Object.assign(new Error('a label (e.g. 2022 CAT 1) and the question text are needed'), { status: 400 });
    return { added: pastePaper(unit, label.trim(), text) };
  },
  // AI maps the questions it couldn't place (and earlier guesses) to the unit's topics. Yours stay as you set them.
  'POST /api/predict/map': async (q, { unit }) => {
    if (!aiReady()) throw Object.assign(new Error('No AI key for the selected provider. Pick each question\'s topic by hand.'), { status: 400 });
    const topics = data.topics.filter((t) => t.unit === unit);
    if (!topics.length) throw Object.assign(new Error('Add the unit\'s topics in Units first.'), { status: 400 });
    // the ones no AI has tried come first, so asking again carries on where this stopped
    const all = data.paperq.filter((x) => x.unit === unit && x.topicFrom !== 'you' && !isBook(x))
      .sort((a, b) => Number(a.topicFrom === 'ai') - Number(b.topicFrom === 'ai'));
    if (!all.length) return { mapped: 0 };
    const todo = all.slice(0, CAPS.mapBatch);
    const left = all.slice(CAPS.mapBatch).filter((x) => x.topicFrom !== 'ai').length;
    let mapped = 0;
    for (let i = 0; i < todo.length; i += 25) {
      const batch = todo.slice(i, i + 25);
      const { results } = await mapQuestions({ unit, topics: topics.map((t) => t.name), questions: batch.map((x) => x.text) });
      for (const r of results || []) {
        const row = batch[r.index];
        const tp = topics.find((t) => t.name.toLowerCase() === String(r.topic || '').toLowerCase());
        if (!row) continue;
        Object.assign(row, { topicId: tp?.id || null, topicFrom: 'ai' });
        if (tp) mapped++;
      }
    }
    save();
    return { mapped, of: todo.length, left };
  },
  // A lecturer hint: { unit, text, kind?, topicIds? }. Kind and topics are read from the wording unless given.
  'POST /api/hints': (q, body) => {
    if (body.restore) return add('hints', checkHint(body.restore)); // undo a delete
    if (!data.units.some((u) => u.code === body.unit)) throw Object.assign(new Error('Pick one of your units first.'), { status: 400 });
    if (!String(body.text || '').trim()) throw Object.assign(new Error('What did the lecturer say?'), { status: 400 });
    return add('hints', checkHint(hintFields(body.unit, body.text, body)));
  },
  // AI suggestions from the synced notes for one topic; nothing is saved until the student adds them.
  'POST /api/subtopics/suggest': async (q, { topicId }) => {
    const tp = data.topics.find((t) => t.id === topicId);
    if (!tp) throw Object.assign(new Error('pick a topic first'), { status: 400 });
    if (!aiReady()) throw Object.assign(new Error('No AI key for the selected provider. Add sub-topics by hand, or use the Prompt Builder to list them in another AI.'), { status: 400 });
    const have = data.subtopics.filter((s) => s.topicId === tp.id).map((s) => s.name);
    const { subtopics } = await suggestSubtopics({ unit: tp.unit, topic: tp.name, have, context: contextFor(tp.unit, tp.name) });
    return { suggestions: subtopics.filter((s) => !have.some((h) => h.toLowerCase() === s.name.toLowerCase())) };
  },
  // AI provider toggle + other dashboard settings.
  'POST /api/settings': (q, body) => {
    for (const [k, v] of Object.entries(body || {})) {
      if (k === 'aiProvider' && !['gemini', 'deepseek'].includes(v)) throw Object.assign(new Error('unknown AI provider'), { status: 400 });
      if (k === 'cohort' && !validCohort(v)) throw Object.assign(new Error('pick a course, a year (1-5) and a semester (1 or 2)'), { status: 400 });
      if (k === 'stage' && !validStage(v)) throw Object.assign(new Error('unknown study stage'), { status: 400 });
      data.settings[k] = v;
      if (k === 'aiProvider') data.settings.aiPicked = true;
    }
    save();
    return state();
  },
  // Notes → CAT questions for the timed-paper bank: pasted text, or one of your imported notes (noteId).
  'POST /api/notes': async (q, { unit, topic, text: pasted, noteId }) => {
    const text = pasted || ownNotes(unit).find((n) => n.id === noteId)?.text;
    if (!aiReady()) throw Object.assign(new Error('No AI key for the selected provider. Pick another provider in the top bar, or add the key.'), { status: 400 });
    if (!data.units.some((u) => u.code === unit)) throw Object.assign(new Error('Pick one of your units first.'), { status: 400 });
    if (!topic?.trim() || !text?.trim()) throw Object.assign(new Error('A topic and some notes are needed.'), { status: 400 });
    const { questions } = await makeStudyMaterial({ unit, topic: topic.trim(), text: text.trim().slice(0, CAPS.notes), context: contextFor(unit, topic) });
    for (const qq of questions) add('questions', { unit, topic: topic.trim(), q: qq.q, a: qq.a, marks: clamp(qq.marks, 5, 25), from: 'notes' });
    return { questions: questions.length };
  },
  // Start a mock: bank questions for the unit first, generate more from its topics if needed (and an AI key is set).
  'POST /api/mocks': async (q, body) => {
    if (body.restore) return add('mocks', body.restore); // undo a delete
    const unit = body.unit;
    if (!data.units.some((u) => u.code === unit)) throw Object.assign(new Error('Pick one of your units first.'), { status: 400 });
    if (body.predicted) {
      const questions = predictedMock(predictFor(unit, nairobiDay()), data.paperq.filter((x) => x.unit === unit && !isBook(x)))
        // the answer key saved by "Check my answer" when there is one; without, the mock is self-marked (see submitMock)
        .map((x) => (x.key
          ? { q: x.q, a: `Final answer (${KEY_LABEL[x.key.source]}): ${x.key.answer}`, marks: x.marks, topic: x.topic, fileId: x.fileId, page: x.page }
          : { q: x.q, a: `No answer key yet: mark it against the ${x.source || 'paper'} marking scheme, or check it in Check answer first.`, marks: x.marks, topic: x.topic, fileId: x.fileId, page: x.page, noKey: true }));
      if (!questions.length) throw Object.assign(new Error('No past-paper questions mapped to topics yet. In Predictions, read the past papers and check their topics.'), { status: 400 });
      const mock = add('mocks', { unit, name: body.name?.trim() || `${unit} predicted mock`, questions, predicted: true });
      return { id: mock.id, unit: mock.unit, name: mock.name, at: mock.at, questions: mock.questions.map(({ q, marks, fileId, page, book }) => ({ q, marks, fileId, page, book })) };
    }
    const count = body.count ? clamp(body.count, 1, 10) : 5;
    const bank = data.questions.filter((x) => x.unit === unit).sort(() => Math.random() - 0.5);
    let questions = bank.slice(0, count).map((x) => ({ q: x.q, a: x.a, marks: x.marks, topic: x.topic || '' }));
    const topicName = (id) => data.topics.find((t) => t.id === id)?.name || '';
    const books = data.paperq.filter((x) => x.unit === unit && isBook(x) && readableQuestion(x.text)).sort((a, b) => Number(Boolean(b.bookSolution)) - Number(Boolean(a.bookSolution)) || Math.random() - 0.5);
    questions = questions.concat(books.slice(0, count - questions.length).map((x) => ({
      q: x.text, marks: 10, topic: topicName(x.topicId), source: `${x.source}, ${x.label}`, fileId: x.fileId, page: x.page || null, book: true,
      a: x.bookSolution ? `The book's solution (${x.label}):\n${x.bookSolution}` : `The book gives no worked solution for ${x.label}. Open it in Practise for a full worked solution.`,
    })));
    if (questions.length < count && aiReady()) {
      const extra = await makeQuestions({ unit, topics: data.topics.filter((t) => t.unit === unit), count: count - questions.length, context: contextFor(unit, '', 6000), examples: bookExamples(unit) });
      questions = questions.concat(extra.questions.map((x) => ({ q: x.q, a: x.a, marks: clamp(x.marks, 5, 25), topic: x.topic || '', ...(x.from && { source: x.from }) })));
    }
    if (!questions.length) throw Object.assign(new Error(aiReady() ? 'Nothing to build a mock from. Add topics in Units, or add questions from your notes (below).' : 'No banked questions for this unit and no AI key to write some. Use the Prompt Builder (Mock exam questions) in another AI, or add a key.'), { status: 400 });
    const mock = add('mocks', { unit, name: body.name?.trim() || `${unit} mock`, questions });
    return { id: mock.id, unit: mock.unit, name: mock.name, at: mock.at, questions: mock.questions.map(({ q, marks, fileId, page, book }) => ({ q, marks, fileId, page, book })) };
  },
  // Build a self-contained prompt to paste into any other AI chat, grounded in the synced library.
  'POST /api/prompt': (q, body) => buildPrompt(body || {}),
};

// A teach-back, typed or spoken: marked by the coach when there's an AI key, saved either way, and its gaps flag
// the matching sub-topics shaky.
async function teachBack({ unit, topic, text, audio }) {
  if (!unit || !topic || !text?.trim()) throw Object.assign(new Error('unit, topic and text are needed'), { status: 400 });
  let feedback = null;
  let error = null;
  if (coachReady()) { try { feedback = await coach({ unit, topic, text, about: aboutStudent() }); } catch (e) { error = e.message; } }
  // audio: the saved recording's path, null when spoken but not kept, undefined when typed
  const item = add('teach', { unit, topic, text, feedback, ...(audio !== undefined && { spoken: true, ...(audio && { audio }) }) });
  const tp = data.topics.find((x) => x.unit === unit && x.name.toLowerCase() === topic.toLowerCase());
  if (tp) { tp.taughtAt = item.at; save(); }
  return { item, error, flags: teachFlags(unit, topic, feedback) };
}

// the book's solution goes to the marker as it is; the student gets the page when its symbols can't be shown
const shownSolution = (qq) => (qq.book && garbled(qq.a) ? `The book's solution has symbols that can't be shown here. Open the book${qq.page ? ` at page ${qq.page}` : ''} to read it.` : qq.a);
const mockResult = (mock) => ({
  id: mock.id, unit: mock.unit, name: mock.name, score: mock.score ?? null, outOf: mock.outOf ?? null, overall: mock.overall || '',
  items: mock.questions.map((qq, i) => ({ q: qq.q, a: shownSolution(qq), ...(qq.fileId && { fileId: qq.fileId, page: qq.page, book: qq.book }), marks: qq.marks, user: mock.answers?.[i]?.user || '', earned: mock.answers?.[i]?.earned ?? null, note: mock.answers?.[i]?.note || '' })),
});

// Submit a finished mock. With an AI key it's marked in one call; without, the model answers are
// returned and the dashboard lets you self-mark (then PATCH /api/mocks/<id> saves the score).
async function submitMock(id, { answers = [] }) {
  const mock = data.mocks.find((m) => m.id === id);
  if (!mock) throw Object.assign(new Error('mock not found'), { status: 404 });
  const items = mock.questions.map((qq, i) => ({ q: qq.q, a: qq.a, marks: qq.marks, user: String(answers[i] ?? '').trim() }));
  mock.answers = items.map((it) => ({ user: it.user }));
  mock.finishedAt = new Date().toISOString();
  save();
  if (!aiReady() || mock.questions.some((qq) => qq.noKey)) { // an AI can't mark against a key that isn't there
    return { selfMark: true, ...mockResult(mock) };
  }
  const out = await markAnswers(items);
  const results = out.results || [];
  let earned = 0;
  mock.answers = items.map((it, i) => {
    const e = clamp(results[i]?.earned, 0, it.marks);
    earned += e;
    return { user: it.user, earned: e, note: results[i]?.note || '' };
  });
  mock.score = earned;
  mock.outOf = items.reduce((n, it) => n + it.marks, 0);
  mock.overall = out.overall || '';
  save();
  return mockResult(mock);
}

function checkHint(b) {
  if ('kind' in b && !['focus', 'exclude', 'note'].includes(b.kind)) throw Object.assign(new Error('a hint is focus, exclude or note'), { status: 400 });
  if ('topicIds' in b && !(Array.isArray(b.topicIds) && b.topicIds.every((id) => data.topics.some((t) => t.id === id)))) throw Object.assign(new Error('unknown topic in the hint'), { status: 400 });
  return b;
}

// Validation for generic list writes (undo re-POSTs a deleted row with its id, so create goes through here too).
const CHECKS = {
  hints: (b) => checkHint(b),
  // highlights in the PDF viewer: { file (hub file id), page, rects [[x, y, w, h] as fractions of the page], text }
  marks: (b, opts) => {
    const out = {};
    if (opts?.create) {
      out.file = String(b.file || '').slice(0, 40);
      out.page = Math.max(1, Math.round(Number(b.page) || 1));
      out.rects = (Array.isArray(b.rects) ? b.rects : []).slice(0, 60).map((r) => (Array.isArray(r) ? r.slice(0, 4).map((v) => Math.min(1, Math.max(0, Number(v) || 0))) : null)).filter((r) => r?.length === 4);
      if (!out.file || !out.rects.length) throw Object.assign(new Error('Select some text on the page first.'), { status: 400 });
    }
    if ('text' in b || opts?.create) out.text = String(b.text || '').trim().slice(0, 1000);
    return out;
  },
  // the notes bar: { text (up to 2000 characters), unit (a unit code, or null for all units), from, order }
  stickies: (b, opts) => {
    const out = {};
    if ('text' in b || opts?.create) {
      out.text = String(b.text ?? '').trim().slice(0, 2000);
      if (!out.text) throw Object.assign(new Error('Write something first.'), { status: 400 });
    }
    if ('unit' in b || opts?.create) out.unit = data.units.some((u) => u.code === b.unit) ? b.unit : null;
    if ('from' in b) out.from = String(b.from || '').trim().slice(0, 120);
    if ('order' in b) out.order = Number(b.order) || 0;
    return out;
  },
  // a topic you pick for a past-paper question is yours: re-reading the papers won't change it
  // the questions themselves come from the files (parsePapers, pastePaper): text, file and answer key are not editable
  paperq: (b, opts) => {
    if (opts?.create) throw Object.assign(new Error('Questions come from your past papers: paste them in Predict.'), { status: 400 });
    const out = {};
    if ('topicId' in b) Object.assign(out, { topicId: typeof b.topicId === 'string' ? b.topicId : null, topicFrom: 'you' });
    if (Array.isArray(b.subtopicIds)) out.subtopicIds = b.subtopicIds.filter((id) => data.subtopics.some((s) => s.id === id));
    return out;
  },
  subtopics: (b, opts) => {
    const out = checkSubtopic(b, opts);
    if ('audit' in b && !opts?.create) Object.assign(out, { auditAt: new Date().toISOString(), auditFrom: 'you' });
    return out;
  },
};

// "Bring data back" (POST /api/import): an exported file merged into your document, adding only what's missing.
async function importData(file, userId) {
  const doc = file.doc;
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.units)) throw Object.assign(new Error("That isn't a Crux export (the file from Export my data)."), { status: 400 });
  const added = {};
  const units = new Set(data.units.map((u) => u.code));
  for (const u of doc.units) if (validUnit(u?.code) && !units.has(u.code)) { data.units.push(u); units.add(u.code); added.units = (added.units || 0) + 1; }
  // the learner file's notes and hidden lines come back where they're missing (at most the note limit)
  const have = new Set((data.learner?.notes || []).map((n) => n.id));
  for (const n of doc.learner?.notes || []) if (n?.id && !have.has(n.id) && data.learner.notes.length < LEARNER.notes) { data.learner.notes.push(n); have.add(n.id); added.learnerNotes = (added.learnerNotes || 0) + 1; }
  data.learner.hidden = [...new Set([...data.learner.hidden, ...(doc.learner?.hidden || [])])];
  for (const list of [...LISTS, 'attempts']) {
    if (!Array.isArray(doc[list]) || !Array.isArray(data[list])) continue;
    const have = new Set(data[list].map((x) => x?.id));
    // what comes back from a file is marked, so nothing worked out for it is ever shared with the class (practice.js)
    const mark = list === 'paperq' || list === 'attempts';
    for (const x of doc[list]) if (x?.id && !have.has(x.id)) { data[list].push(mark ? { ...x, imported: true } : x); have.add(x.id); added[list] = (added[list] || 0) + 1; }
  }
  const exams = mergeExams(data, doc.exams);
  if (exams) added.exams = exams;
  const notes = Array.isArray(file.notes) && file.notes.length && userId ? await importNotes(userId, file.notes, data.units.map((u) => u.code)) : null;
  save();
  return { added, notes };
}

// One request: method + path → a handler (query, body, ctx). ctx = { user: { id, name, tier }, today }.
// Errors carry .status; the dev server and the Vercel router turn them into { error }.
// Routes that ground their work in the student's own notes: those notes are loaded into the request first.
const READS_NOTES = /^\/api\/(learn|teach|notes$|mocks|subtopics\/suggest|topics\/suggest|materials\/make|pack|attempts\/(check|photo|checkpoints|explain|explain-batch|ask)|ask\/passage)/;

// Routes that use the AI: each request is one "AI action" against the member's daily limit.
const USES_AI = /^\/api\/(teach(\/audio)?|notes|mocks(\/[\w-]+\/submit)?|subtopics\/suggest|topics\/suggest|materials\/make|attempts\/(check|photo|checkpoints|explain|explain-batch|ask)|ask\/passage|learn\/guide|predict\/map)$/;
export const AI_LIMIT_MESSAGE = "Today's AI limit is used. Take this pack to any AI.";

// Refuses oversized input. These carry files and have their own limits:
const OWN_LIMIT = /^\/api\/(import|notes\/import|library\/upload|attempts\/photo|teach\/audio)$/;
function checkSize(pathname, body) {
  if (!body || OWN_LIMIT.test(pathname)) return;
  const tooLong = (max) => typeof body.text === 'string' && body.text.length > max;
  if (JSON.stringify(body).length > CAPS.body || (pathname === '/api/teach' && tooLong(CAPS.teach)) || (pathname === '/api/notes' && tooLong(CAPS.notes))) {
    throw Object.assign(new Error('That is too long. Cut it down and try again.'), { status: 413 });
  }
}

export async function dispatch(method, pathname, query, body, ctx) {
  const scope = requestScope();
  if (scope && ctx?.user) scope.user = ctx.user; // the provider choice depends on the tier (ai.js)
  if (scope && ctx?.memo) scope.memo = ctx.memo; // AI answers kept for a redo after a save conflict
  if (scope && ctx?.aiNotes) scope.aiNotes = ctx.aiNotes; // "DeepSeek is busy, so Gemini answered." (ai.js, Track H3)
  checkSize(pathname, body); // before an AI action is counted
  if (method === 'POST' && USES_AI.test(pathname) && ctx?.user && aiReady() && !ctx.redo) {
    const used = await bump(ctx.user, 'ai');
    if (!used.ok) throw Object.assign(new Error(AI_LIMIT_MESSAGE), { status: 429, limit: 'ai' });
  }
  await ensureLibrary([...data.units.map((u) => u.code), query?.get?.('unit'), body?.unit]); // shared file text, cached
  const unitHere = query?.get?.('unit') || body?.unit || data.topics.find((t) => t.id === (query?.get?.('topicId') || body?.topicId))?.unit;
  if (READS_NOTES.test(pathname) && ctx?.user) await loadNotes(ctx.user.id, unitHere);
  const file = method === 'GET' && pathname.match(/^\/api\/files\/(\d+)\/download$/);
  if (file) return downloadLink(ctx.user, file[1]);
  const note = method === 'DELETE' && pathname.match(/^\/api\/notes\/([\w-]+)$/);
  if (note) return { removed: await deleteNote(ctx.user.id, note[1]) };
  const route = routes[`${method} ${pathname}`];
  if (route) return route(query, body, ctx);
  const submit = pathname.match(/^\/api\/mocks\/([\w-]+)\/submit$/);
  if (method === 'POST' && submit) return submitMock(submit[1], body);
  // generic lists: POST /api/topics, PATCH /api/topics/<id>, DELETE /api/topics/<id>
  const [, list, id] = pathname.match(/^\/api\/(\w+)(?:\/([\w-]+))?$/) || [];
  if (LISTS.includes(list)) {
    const check = CHECKS[list] || ((b) => b);
    if (method === 'POST' && !id) return add(list, check(body, { create: true }));
    if (method === 'PATCH' && id) return patch(list, id, check(body)) ?? Promise.reject(Object.assign(new Error('not found'), { status: 404 }));
    if (method === 'DELETE' && id) return { removed: remove(list, id) };
  }
  throw Object.assign(new Error('no such endpoint'), { status: 404 });
}
