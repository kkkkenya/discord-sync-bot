// Topic finder (pure, no I/O, no model call): turns a student's plain request ("I want to study integration by parts")
// into matching units and hub files so Crux can offer them before starting a session.
import { FINDER_FILES, TOPIC_SHORT } from './defs.js';

const MAX_UNITS = 3;
const STOPWORDS = new Set(['the', 'of', 'a', 'an', 'and', 'in', 'on', 'for', 'to', 'with', 'using']);

const LEADING = /^(?:i want to study|i want to learn|help me with|teach me|explain|study|learn|revise|practice)(?:\s+|$)/;
const TRAILING = /(?:\s*,?\s*\bplease\b|[?.])+$/g;

// Lower-case, trim, drop a leading request and trailing "please"/"?"/".". Keeps apostrophes.
export function topicOf(text) {
  let s = String(text || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
  s = s.replace(TRAILING, '').trim();
  s = s.replace(LEADING, '').trim();
  s = s.replace(TRAILING, '').trim();
  return s;
}

// Fold case and accents while keeping 1-to-1 character offsets for pageStarts lookup.
const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\u2018\u2019]/g, "'");
const stem = (w) => (w.length > 2 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordPat = (w) => {
  const s = stem(w);
  const suf = s.length > 2 && !s.endsWith('s') ? "(?:'s|s)?" : "(?:'s)?";
  return `(?<![a-z0-9])${escRe(s)}${suf}(?![a-z0-9])`;
};
const pageAt = (pageStarts, offset) => (pageStarts?.length && offset >= 0 ? Math.max(1, pageStarts.findLastIndex((s) => s <= offset) + 1) : null);

function parseTopic(query) {
  const raw = topicOf(query);
  if (!raw) return null;
  const cleaned = fold(raw).replace(/'s\b/g, '');
  const rawTokens = cleaned.split(/[^a-z0-9]+/).filter(Boolean);
  // Expand short forms before matching (supports plurals like "ODEs" -> "ode").
  const expanded = rawTokens.flatMap((t) => {
    const hit = TOPIC_SHORT[t] || TOPIC_SHORT[stem(t)];
    return hit ? hit.split(/\s+/) : [t];
  });
  const sigPairs = [];
  const seen = new Set();
  for (const w of expanded) {
    if (STOPWORDS.has(w)) continue;
    const st = stem(w);
    if (!seen.has(st)) {
      seen.add(st);
      sigPairs.push({ raw: w, stem: st });
    }
  }
  if (!sigPairs.length) return null;
  // Trim leading/trailing stopwords from the phrase while keeping internal connectors (e.g. "by" in "integration by parts").
  let start = 0;
  let end = expanded.length;
  while (start < end && STOPWORDS.has(expanded[start])) start += 1;
  while (end > start && STOPWORDS.has(expanded[end - 1])) end -= 1;
  const phraseTokens = expanded.slice(start, end);
  const phraseRe = new RegExp(phraseTokens.map(wordPat).join('[^a-z0-9]+'));
  const wordRes = sigPairs.map((p) => new RegExp(wordPat(p.raw)));
  const displayWords = sigPairs.map((p) => p.raw);
  return { phraseRe, wordRes, displayWords, expandedText: expanded.join(' ') };
}

export function findMaterial(query, { units = [], topicLists = {}, files = [] } = {}, { maxUnits = MAX_UNITS, maxFiles = FINDER_FILES } = {}) {
  const parsed = parseTopic(query);
  if (!parsed) return { units: [], files: [] };
  const { phraseRe, wordRes, displayWords } = parsed;
  const allWords = (s) => Boolean(s) && wordRes.every((re) => re.test(s));

  // Score files first so each unit can include the sum of its files' scores.
  const scoredFiles = [];
  for (const f of files) {
    const fText = fold(f.text);
    const fName = fold(f.name);
    let score = 0;
    let why = '';
    let page = null;

    const textPhrase = fText ? phraseRe.exec(fText) : null;
    if (textPhrase) {
      score += 10;
      page = pageAt(f.pageStarts, textPhrase.index);
      why = page ? `on page ${page}` : 'mentions it';
    } else if (allWords(fText)) {
      score += 4;
      why = `covers ${displayWords.join(', ')}`;
    }

    const namePhrase = Boolean(fName) && phraseRe.test(fName);
    const nameWords = !namePhrase && allWords(fName);
    if (namePhrase) {
      score += score ? 3 : 8;
      if (!page) why = 'named after it';
    } else if (nameWords) {
      score += score ? 2 : 4;
      if (!why) why = 'named after it';
    }

    if (score > 0) {
      scoredFiles.push({ id: f.id, name: f.name, unit: f.unit, pages: f.pages || 0, why, score });
    }
  }

  // Group file scores by unit code (supporting cross-listed unit codes).
  const canonicalOf = new Map();
  for (const u of units) {
    const codes = u.codes?.length ? u.codes : [u.code];
    for (const c of codes) canonicalOf.set(c, u.code);
  }
  const fileSumByUnit = new Map();
  for (const f of scoredFiles) {
    const code = canonicalOf.get(f.unit) || f.unit;
    fileSumByUnit.set(code, (fileSumByUnit.get(code) || 0) + f.score);
  }

  // Score units: topic list (strongest), title words, and sum of its files' scores.
  const scoredUnits = [];
  const unitScore = new Map();
  for (const u of units) {
    const codes = u.codes?.length ? u.codes : [u.code];
    const topics = codes.flatMap((c) => topicLists?.[c] || []);
    let topicScore = 0;
    for (const t of topics) {
      const names = typeof t === 'string' ? [t] : [t?.name, ...(t?.subtopics || [])];
      for (const n of names) {
        const fn = fold(n);
        if (!fn) continue;
        if (phraseRe.test(fn)) topicScore = Math.max(topicScore, 30);
        else if (allWords(fn)) topicScore = Math.max(topicScore, 20);
      }
    }

    const fTitle = fold(u.title);
    let titleScore = 0;
    if (fTitle) {
      if (phraseRe.test(fTitle)) titleScore = 18;
      else if (allWords(fTitle)) titleScore = 12;
    }

    const filesScore = fileSumByUnit.get(u.code) || 0;
    const total = topicScore + titleScore + filesScore;
    if (total > 0) {
      const why = topicScore ? 'in its topic list' : titleScore ? 'in its name' : 'in its files';
      scoredUnits.push({ code: u.code, title: u.title || '', why, score: total });
      for (const c of codes) unitScore.set(c, Math.max(unitScore.get(c) || 0, total));
    }
  }

  scoredUnits.sort((a, b) => b.score - a.score || a.code.localeCompare(b.code));
  scoredFiles.sort((a, b) => b.score - a.score || (unitScore.get(b.unit) || 0) - (unitScore.get(a.unit) || 0) || a.name.localeCompare(b.name));

  return {
    units: scoredUnits.slice(0, maxUnits),
    files: scoredFiles.slice(0, maxFiles),
  };
}
