// The class-rep watcher (owner, 2026-12-05): picks CATs, deadlines and class changes out of the class groups with the
// local model (Ollama) and decides by itself what goes to the class group. Fully automatic by the owner's choice, so
// the guard rails are in code: only clear news (unit + date + high confidence), never twice, at most 3 posts a day,
// nothing late at night unless it's about tomorrow, never a repeat of what the class group already said, and a pause.
// The model only reads and labels; units and dates are worked out here, in code.

export const KINDS = ['cat', 'exam', 'assignment', 'deadline', 'class_reminder', 'class_change', 'class_cancelled', 'notice'];
export const MAX_POSTS_A_DAY = 3;
const DAY = 86400000;
const TZ = 3 * 3600000; // Africa/Nairobi, UTC+3 all year

const nairobi = (ms) => new Date(ms + TZ); // read with getUTC*
const ymd = (d) => d.toISOString().slice(0, 10);
export const todayOf = (ms) => ymd(nairobi(ms));
const addDays = (date, n) => ymd(new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY));

/** The words of a WhatsApp message: text, long text or a caption; '' for none. */
export function textOf(m) {
  if (!m) return '';
  return String(m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.documentMessage?.caption
    || m.videoMessage?.caption || m.documentWithCaptionMessage?.message?.documentMessage?.caption || '').trim();
}

const WEEKDAYS = [
  ['sunday', 'sun', 'jumapili'], ['monday', 'mon', 'jumatatu'], ['tuesday', 'tue', 'tues', 'jumanne'],
  ['wednesday', 'wed', 'jumatano'], ['thursday', 'thu', 'thur', 'thurs', 'alhamisi'], ['friday', 'fri', 'ijumaa'],
  ['saturday', 'sat', 'jumamosi'],
];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** 'tomorrow', 'Tuesday 9am', 'next wednesday', '16th', '9/12', 'jumanne' -> 'YYYY-MM-DD' in Nairobi, counted from
 *  `at` (when the message was sent); null when it isn't a day ('next week', ''). */
export function resolveWhen(text, at) {
  const s = String(text || '').toLowerCase();
  if (!s.trim()) return null;
  const now = nairobi(at);
  const today = ymd(now);
  const y = now.getUTCFullYear(), mo = now.getUTCMonth(), d = now.getUTCDate();
  const pick = (yy, mm, dd) => { // a day this year (or month), moved on if it's already well past
    const date = new Date(Date.UTC(yy, mm, dd));
    return date.getUTCMonth() === mm ? ymd(date) : null;
  };
  let m = s.match(/\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/);
  if (m) {
    const yy = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : y;
    let date = pick(yy, Number(m[2]) - 1, Number(m[1]));
    if (date && !m[3] && date < addDays(today, -30)) date = pick(y + 1, Number(m[2]) - 1, Number(m[1]));
    return date;
  }
  m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
  if (m) {
    const mm = MONTHS.indexOf(m[2]);
    let date = pick(y, mm, Number(m[1]));
    if (date && date < addDays(today, -30)) date = pick(y + 1, mm, Number(m[1]));
    return date;
  }
  m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)\b/);
  if (m) {
    const dd = Number(m[1]);
    return dd >= d ? pick(y, mo, dd) : pick(mo === 11 ? y + 1 : y, (mo + 1) % 12, dd);
  }
  if (/\b(today|tonight|leo)\b/.test(s)) return today;
  if (/\b(tomorrow|tmrw|kesho)\b/.test(s)) return addDays(today, 1);
  for (let wd = 0; wd < 7; wd++) {
    if (WEEKDAYS[wd].some((w) => new RegExp(`\\b${w}\\b`).test(s))) {
      const ahead = (wd - now.getUTCDay() + 7) % 7 || 7; // today's weekday name means next week's
      return addDays(today, ahead);
    }
  }
  return null;
}

/** '9am', '2 p.m.', '14:00', 'afternoon' from the when-text, for the message; '' for none. */
export function timeOf(text) {
  const s = String(text || '').toLowerCase();
  const m = s.match(/\b(\d{1,2})(?::(\d{2}))?\s?(a\.?m\.?|p\.?m\.?)/) || s.match(/\b(\d{1,2}):(\d{2})\b/);
  if (m) return `${Number(m[1])}${m[2] ? `:${m[2]}` : ''}${m[3] ? m[3].replace(/\./g, '') : ''}`;
  const part = s.match(/\b(morning|afternoon|evening)\b/);
  return part ? part[1] : '';
}

const plainTitle = (t) => t.toLowerCase().replace(/\s+(i{1,3}|iv|v)$/i, '').trim();

/** A unit code from a code ('EMM318', 'emm 318') or a title/alias ('metrology') in the text; null otherwise. */
export function unitOf(text, units = []) {
  const s = String(text || '');
  const code = s.match(/\b([A-Za-z]{3})\s?(\d{3})\b/);
  if (code) {
    const c = `${code[1].toUpperCase()} ${code[2]}`;
    if (!units.length || units.some((u) => u.codes.includes(c))) return c;
  }
  const low = s.toLowerCase();
  let best = null;
  for (const u of units) {
    for (const name of [u.title, ...(u.aliases || [])].filter(Boolean)) {
      const t = plainTitle(name);
      if (t.length >= 5 && low.includes(t) && (!best || t.length > best.len)) best = { code: u.codes[0], len: t.length };
    }
  }
  return best?.code || null;
}

// What each kind needs to see in its own message, so a label the model made up is dropped.
const EVIDENCE = {
  cat: /\b(cats?|test|quiz)\b/i,
  exam: /\b(exams?|papers?|finals?|supp)\b/i,
  assignment: /\b(assignments?|homework|tutorials?|tuts?|submi\w*|presentations?|present|reports?|projects?)\b/i,
  deadline: /\b(deadline|due|submi\w*|by (mon|tue|wed|thu|fri|sat|sun)\w*)\b/i,
  class_reminder: /\b(class|lecture|lab|practical|session|today|tomorrow|tmrw|kesho|leo|\d{1,2}(:\d\d)?\s?[ap]\.?m\.?)(?![a-z])/i,
  class_change: /\b(postpon\w*|moved?|resched\w*|shift\w*|change\w*|instead|venue|room|class|lecture|lab|practical)\b/i,
  class_cancelled: /\b(cancel\w*|postpon\w*|no class|hakuna|hamna|haiko|called off)\b/i,
  notice: /\b(notice|announce\w*|reminder|urgent|attention|department|dean|lecturer|registration|register)\b/i,
};
const CLASS_WORDS = new RegExp([
  ...Object.values(EVIDENCE).map((r) => r.source),
  /\b(today|tomorrow|tonight|leo|kesho|next week|wiki ijayo)\b/.source,
  `\\b(${WEEKDAYS.flat().join('|')})\\b`,
  /\b\d{1,2}(st|nd|rd|th)\b/.source, /\b\d{1,2}[/.-]\d{1,2}\b/.source, /\b[A-Za-z]{3}\s?\d{3}\b/.source,
].join('|'), 'i');

/** Cheap first pass in code: only messages with class words reach the model. */
export const worthReading = (text) => {
  const t = String(text || '').trim();
  return t.length >= 8 && !/^https?:\/\/\S+$/.test(t) && CLASS_WORDS.test(t);
};

// The model's words come from whatever a group member typed, and they are posted from the owner's WhatsApp. So the title
// of anything with a unit is written here from the kind and unit, and other free text loses links and numbers.
const LINK = /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|info|io|co|ke|me|app|ly|xyz|site|link|gd|gl|to|tk)\b(?:\/\S*)?/gi;
const NUMBER = /\+?\d(?:[\s().-]*\d){4,}/g; // phone, till and account numbers
const scrub = (s, max) => String(s || '').replace(LINK, ' ').replace(NUMBER, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const LABEL = { cat: 'CAT', exam: 'exam', assignment: 'assignment', deadline: 'deadline', class_reminder: 'class', class_change: 'class moved', class_cancelled: 'class cancelled', notice: 'notice' };
const ASKS = /\b(pay\w*|send|kes|ksh|m-?pesa|paybill|till|click|link|join|call|text|inbox|whatsapp)\b/i;

function titleOf(kind, unit, text, units) {
  const name = units.find((u) => u.codes.includes(unit))?.title || unit;
  // "assignment" covers reports and presentations: keep the message's own word, from that fixed list
  const word = kind === 'assignment' && text.match(/\b(presentation|report|project|tutorial|homework)s?\b/i)?.[1].toLowerCase();
  const numbers = kind === 'cat' ? [...text.matchAll(/\bcat\s?([1-3])\b/gi)] : [];
  return `${name} ${word || LABEL[kind]}${numbers.length === 1 ? ` ${numbers[0][1]}` : ''}`;
}

// A venue: short, plain characters, no dots (so no links), no long numbers, nothing asking the reader to do something.
function placeOf(place) {
  const s = typeof place === 'string' ? place.trim() : '';
  return /^[\p{L}\p{N} ,&'()/-]{1,30}$/u.test(s) && !/\d{5}/.test(s.replace(/[\s()-]/g, '')) && !ASKS.test(s) ? s : null;
}

/** The model's JSON -> checked items. Anything not right is dropped, never guessed. */
export function parseItems(raw, batch, { units = [] } = {}) {
  let data;
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return []; }
  const list = Array.isArray(data?.items) ? data.items : [];
  const out = [];
  for (const it of list) {
    const n = Number(it?.source);
    const src = Number.isInteger(n) && n >= 1 && n <= batch.length ? batch[n - 1] : null;
    const said = String(it?.title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!src || !KINDS.includes(it?.kind) || !said || !EVIDENCE[it.kind].test(src.text)) continue;
    const when = scrub(it.when, 80);
    const one = batch.length === 1; // one message per call: its own text can fill the unit and the date
    const unit = unitOf(`${it.unit || ''} ${said}`, units) || (one ? unitOf(src.text, units) : null);
    out.push({
      kind: it.kind,
      unit,
      title: unit ? titleOf(it.kind, unit, src.text, units) : scrub(said, 120) || LABEL[it.kind],
      when,
      date: resolveWhen(it.when && String(it.when).slice(0, 80), src.time) || (one ? resolveWhen(src.text, src.time) : null),
      time: timeOf(it.when) || (one ? timeOf(src.text) : ''),
      place: placeOf(it.place),
      urgent: it.urgent === true,
      confidence: ['high', 'medium', 'low'].includes(it.confidence) ? it.confidence : 'low',
      source: src,
    });
  }
  return out;
}

/** Same news, however it was worded or wherever it came from. */
export function keyOf(item) {
  return item.unit && item.date ? `${item.kind}|${item.unit}|${item.date}` : `${item.kind}|${item.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;
}

/** What to do with one item:
 *  post      to the class group now
 *  hold      to the class group in the morning (quiet hours)
 *  remember  only the evening summary (the class group said it already)
 *  self      to the owner's own chat, for their information (not clear enough, paused, or the day's posts used up)
 *  skip      nothing (already announced, or over) */
export function decide(item, { now, classId, sent = new Set(), selfSent = new Set(), postsToday = 0, paused = false }) {
  const today = todayOf(now);
  // told to the owner only: not told again, but a later clear message can still take it to the class
  const self = () => (selfSent.has(keyOf(item)) ? 'skip' : 'self');
  if (item.date && item.date < today) return 'skip';
  if (sent.has(keyOf(item))) return 'skip';
  if (item.source.groupId === classId) return item.unit && item.date ? 'remember' : 'skip'; // the class saw it already
  if (!item.unit || !item.date || item.confidence !== 'high') return self();
  if (paused || postsToday >= MAX_POSTS_A_DAY) return self();
  const hour = nairobi(now).getUTCHours() + nairobi(now).getUTCMinutes() / 60;
  if (hour >= 22 || hour < 6.5) return item.urgent && item.date <= addDays(today, 1) ? 'post' : 'hold';
  return 'post';
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayLabel = (date) => { const d = new Date(`${date}T00:00:00Z`); return `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };

const line = (i) => {
  const unit = i.unit && !i.title.toUpperCase().includes(i.unit.replace(' ', '')) && !i.title.toUpperCase().includes(i.unit) ? ` (${i.unit})` : '';
  return `${i.title}${unit}: ${i.date ? dayLabel(i.date) : i.when}${i.time ? `, ${i.time}` : ''}${i.place ? `, ${i.place}` : ''}`;
};

/** The class-group message for new items. */
export function formatPost(items) {
  const from = [...new Set(items.map((i) => i.source.group))].join(', ');
  const body = items.length === 1 ? line(items[0]) : items.map((i) => `• ${line(i)}`).join('\n');
  return `Update: ${items.length === 1 ? body : `\n${body}`}\n(from ${from})`;
}

/** The evening summary: what's on in the next 7 days; null when nothing is. */
export function formatDigest(events, now) {
  const today = todayOf(now), end = addDays(today, 7);
  const soon = events.filter((e) => e.date && e.date >= today && e.date <= end).sort((a, b) => a.date.localeCompare(b.date));
  if (!soon.length) return null;
  return `Coming up this week:\n${soon.map((e) => `• ${line(e)}`).join('\n')}`;
}

const SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: KINDS },
          unit: { type: 'string' },
          title: { type: 'string' },
          when: { type: 'string' },
          place: { type: 'string' },
          urgent: { type: 'boolean' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          source: { type: 'integer' },
        },
        required: ['kind', 'title', 'when', 'confidence', 'source'],
      },
    },
  },
  required: ['items'],
};

const longDay = (ms) => {
  const d = nairobi(ms);
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${names[d.getUTCDay()]} ${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

export function prompt(batch, { now, units = [] }) {
  const system = [
    'You read WhatsApp messages from a mechanical engineering class at Kenyatta University, Kenya. Messages mix English, Swahili and Sheng.',
    `Today is ${longDay(now)}.`,
    'Pick out only news a class rep should pass on: CATs, exams, assignments and deadlines, reminders that a class is on (for example "Design tomorrow at 2pm"), classes moved or cancelled, venue changes, notices from lecturers or the department.',
    'A list in one message ("next week we have X cat, Y cat and Z cat") is one item per thing. Keep news whose time is vague ("next week") with when copied as written. A statement followed by a short "ama?" or "right?" is still news.',
    'For each: kind; unit (the code or name as written, empty if not said); a short title in plain English; when, copied as written (for example "Tuesday 9am", "next wednesday afternoon", "16th"), empty if not said; place if said; urgent (true only if it happens today or tomorrow); confidence (high only when the message states it as fact, not a question, guess or rumour); source (the message number).',
    'Ignore chat, jokes, greetings, questions nobody answered, links, adverts and elections. If nothing qualifies, return an empty list.',
    units.length ? `This class's units: ${units.map((u) => `${u.codes[0]} ${u.title}`).join('; ')}.` : '',
  ].filter(Boolean).join('\n');
  const user = batch.map((m, i) => `${i + 1}. [${m.group}] ${String(m.sender || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'someone'}: ${String(m.text).replace(/\s+/g, ' ').slice(0, 600)}`).join('\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

// Gemini wants the same schema with upper-case type names.
const geminiSchema = (x) => (Array.isArray(x) ? x.map(geminiSchema) : x && typeof x === 'object'
  ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'type' ? String(v).toUpperCase() : geminiSchema(v)])) : x);

async function askGemini(messages, { key, model = 'gemini-3.5-flash-lite' }, fetchImpl) {
  const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: messages[0].content }] },
      contents: [{ role: 'user', parts: [{ text: messages[1].content }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 1200, responseMimeType: 'application/json', responseSchema: geminiSchema(SCHEMA) },
    }),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}`);
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
}

async function askOllama(messages, { url = 'http://localhost:11434', model = 'qwen2.5:3b' }, fetchImpl) {
  const res = await fetchImpl(`${url.replace(/\/$/, '')}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, stream: false, format: SCHEMA, options: { temperature: 0, num_ctx: 8192 }, messages }),
    signal: AbortSignal.timeout(300000),
  });
  if (!res.ok) throw new Error(`Ollama ${res.status}`);
  return (await res.json())?.message?.content ?? '';
}

/** A batch of messages -> checked items, from the first backend that answers (Gemini, then Ollama); null when none
 *  did (keep the batch and try later). `url`/`model` alone mean one Ollama backend. */
export async function extract(batch, { backends, url, model, fetchImpl = fetch, now = Date.now(), units = [], log = () => {} } = {}) {
  const list = backends || [{ type: 'ollama', url, model }];
  const messages = prompt(batch, { now, units });
  for (const be of list) {
    try {
      const raw = be.type === 'gemini' ? await askGemini(messages, be, fetchImpl) : await askOllama(messages, be, fetchImpl);
      return parseItems(raw, batch, { units });
    } catch (e) {
      log(`${be.type}: ${String(e.message).slice(0, 80)}`);
    }
  }
  return null;
}

/** When a CAT or exam is announced for a unit, the unit's Hub channel (notes, past papers) for the class group:
 *  { text, units } or null. Once a week per unit (`linked`: unit -> last time), only on clear news, only for a CAT or
 *  exam not already over, only units with a link. Unit names come from the item titles. */
export function hubLinks(items, { links = {}, linked = {}, now = Date.now(), titles = {} }) {
  const today = todayOf(now);
  const units = [];
  for (const i of items) {
    if (!['cat', 'exam'].includes(i.kind) || !i.unit || !links[i.unit] || i.confidence !== 'high') continue;
    if (i.date && i.date < today) continue;
    if (now - (linked[i.unit] || 0) < 7 * DAY || units.some((u) => u.unit === i.unit)) continue;
    units.push({ unit: i.unit, kind: i.kind, name: titles[i.unit] || i.title.replace(/\s*\b(cat|exam)s?\b.*$/i, '').trim() || i.unit });
  }
  if (!units.length) return null;
  const lines = units.map((u) => `• ${u.name} (${u.unit}) ${u.kind === 'exam' ? 'exam' : 'CAT'}: ${links[u.unit]}`);
  return { units: units.map((u) => u.unit), text: `Revise on the Hub (notes and past papers):\n${lines.join('\n')}` };
}
