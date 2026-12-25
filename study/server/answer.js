// Unit-aware answer comparison for checkpoint feedback (Phase 8). Pure: no store, no AI, no I/O.
// parseAnswer('142.5 MPa') -> { value, unit } and compareAnswers(student, key) -> a verdict with a reason.

const PI = Math.PI;
// symbol -> dimension exponents (L length, M mass, T time, I current, K temperature, n amount; C is a Celsius reading)
// and the factor to SI. Angles and percent are dimensionless.
const d = (dims, f = 1) => ({ d: dims, f });
const BASE = {
  m: d({ L: 1 }), g: d({ M: 1 }, 1e-3), s: d({ T: 1 }), min: d({ T: 1 }, 60), h: d({ T: 1 }, 3600),
  N: d({ M: 1, L: 1, T: -2 }), Pa: d({ M: 1, L: -1, T: -2 }), J: d({ M: 1, L: 2, T: -2 }), Nm: d({ M: 1, L: 2, T: -2 }), W: d({ M: 1, L: 2, T: -3 }),
  Hz: d({ T: -1 }), rpm: d({ T: -1 }, (2 * PI) / 60), rad: d({}), deg: d({}, PI / 180), pct: d({}, 0.01),
  A: d({ I: 1 }), C: d({ I: 1, T: 1 }), V: d({ M: 1, L: 2, T: -3, I: -1 }), ohm: d({ M: 1, L: 2, T: -3, I: -2 }), S: d({ M: -1, L: -2, T: 3, I: 2 }),
  F: d({ M: -1, L: -2, T: 4, I: 2 }), H: d({ M: 1, L: 2, T: -2, I: -2 }), Wb: d({ M: 1, L: 2, T: -2, I: -1 }), T: d({ M: 1, T: -2, I: -1 }), VA: d({ M: 1, L: 2, T: -3 }),
  K: d({ K: 1 }), degC: d({ C: 1 }), mol: d({ n: 1 }), L: d({ L: 3 }, 1e-3), l: d({ L: 3 }, 1e-3), bar: d({ M: 1, L: -1, T: -2 }, 1e5), atm: d({ M: 1, L: -1, T: -2 }, 101325),
  tonne: d({ M: 1 }, 1e3), ha: d({ L: 2 }, 1e4),
};
const PREFIX = { G: 1e9, M: 1e6, k: 1e3, d: 1e-1, c: 1e-2, m: 1e-3, u: 1e-6, n: 1e-9, p: 1e-12 };
// how students type them; only where the capitals can't mean another unit (never mw: milli or mega?)
const TYPED = { kn: 'kN', KN: 'kN', Kn: 'kN', mpa: 'MPa', MPA: 'MPa', Mpa: 'MPa', gpa: 'GPa', GPA: 'GPa', Gpa: 'GPa', kpa: 'kPa', KPA: 'kPa', KPa: 'kPa', Kpa: 'kPa', pa: 'Pa', PA: 'Pa', hz: 'Hz', HZ: 'Hz', kw: 'kW', KW: 'kW',
  KG: 'kg', Kg: 'kg', KM: 'km', Km: 'km', MM: 'mm', CM: 'cm', v: 'V', kv: 'kV', KV: 'kV', kj: 'kJ', KJ: 'kJ', RPM: 'rpm', sec: 's', secs: 's', second: 's', seconds: 's', minute: 'min', minutes: 'min', hr: 'h', hrs: 'h', hour: 'h', hours: 'h',
  metre: 'm', metres: 'm', meter: 'm', meters: 'm', newton: 'N', newtons: 'N', pascal: 'Pa', pascals: 'Pa', watt: 'W', watts: 'W', volt: 'V', volts: 'V', amp: 'A', amps: 'A', ohms: 'ohm', joule: 'J', joules: 'J',
  degree: 'deg', degrees: 'deg', degs: 'deg', radian: 'rad', radians: 'rad', rads: 'rad', percent: 'pct', litre: 'L', litres: 'L', liter: 'L', liters: 'L', tonnes: 'tonne', knm: 'kNm', KNm: 'kNm', KNM: 'kNm', celsius: 'degC' };

function symbol(letters) {
  if (BASE[letters]) return BASE[letters];
  if (TYPED[letters]) return symbol(TYPED[letters]);
  const p = PREFIX[letters[0]];
  const rest = BASE[letters.slice(1)];
  return p && rest ? { d: rest.d, f: rest.f * p } : null;
}

// 'N/mm^2', 'kN.m', 'mm2', 'rad/s', 'W/m^2K' -> { dims, factor } | null when any part isn't a unit we know.
export function parseUnit(text) {
  const s = String(text || '').trim().replace(/[°º]\s*C\b/g, 'degC').replace(/[°º]\s*K\b/g, 'K').replace(/[°º](?!\s*F)/g, 'deg').replace(/[ΩΩ]/g, 'ohm').replace(/%/g, 'pct')
    .replace(/[·⋅•*×]/g, '.').replace(/[µμ]/g, 'u').replace(/⁻¹/g, '^-1').replace(/⁻²/g, '^-2').replace(/²/g, '^2').replace(/³/g, '^3').replace(/⁴/g, '^4').replace(/\bper\b/g, '/')
    .replace(/[(){}[\]]/g, '').replace(/([A-Za-z0-9])-(?=[A-Za-z])/g, '$1.').replace(/\s*([/^])\s*/g, '$1').replace(/\s+/g, '.').replace(/(\d)(?=[A-Za-z])/g, '$1.');
  if (!s) return null;
  const dims = {};
  let factor = 1;
  const [top, ...bottom] = s.split('/');
  for (const [part, sign] of [[top, 1], [bottom.join('.'), -1]]) {
    for (const tok of part.split('.').filter(Boolean)) {
      const m = tok.match(/^([A-Za-z]+)(?:\^?(-?\d+))?$/);
      const sym = m && symbol(m[1]);
      if (!sym) return null;
      const exp = (m[2] ? Number(m[2]) : 1) * sign;
      factor *= sym.f ** exp;
      for (const [k, v] of Object.entries(sym.d)) dims[k] = (dims[k] || 0) + v * exp;
    }
  }
  for (const k of Object.keys(dims)) if (!dims[k]) delete dims[k];
  return { dims, factor };
}

// Which way a force, moment or angle acts: 'tension' and 'compression' with the same number are opposite answers.
const SENSES = [
  [/\b(tension|tensile)\b/i, /\b(compression|compressive)\b/i],
  [/\b(anti-?clockwise|counter-?clockwise|a\.?c\.?w|c\.?c\.?w)\b|↺/i, /\b(clockwise|c\.?w)\b|↻/i],
  [/\b(up|upwards?)\b|↑/i, /\b(down|downwards?)\b|↓/i],
  [/\b(left|leftwards?)\b|←/i, /\b(right|rightwards?)\b|→/i],
  [/\bsagging\b/i, /\bhogging\b/i],
  [/\blagging\b/i, /\bleading\b/i],
];
function senseOf(text) {
  const t = text.replace(/((?:k|M|G)?N)\s*\(?T\)?\s*$/, '$1 tension').replace(/((?:k|M|G)?N)\s*\(?C\)?\s*$/, '$1 compression').replace(/^\s*\(T\)\s*$/, 'tension').replace(/^\s*\(C\)\s*$/, 'compression');
  for (const [n, [a, b]] of SENSES.entries()) {
    if (a.test(t)) return { n, way: 1, rest: t.replace(a, ' ') };
    if (b.test(t)) return { n, way: -1, rest: t.replace(b, ' ') };
  }
  return { n: -1, way: 0, rest: t };
}
// The unit at the start of the text after the number, words after it left out: 'kN at A' -> kN.
function leadingUnit(text) {
  const whole = parseUnit(text);
  if (whole) return whole;
  const words = text.replace(/\(\s*\)/g, ' ').trim().split(/\s+/);
  for (let n = words.length - 1; n > 0; n--) {
    const u = parseUnit(words.slice(0, n).join(' ').replace(/[.,;:]+$/, ''));
    if (u) return u;
  }
  return null;
}

const NUMBER = /^\s*(?:[=≈~]\s*)?([+\-−–]?)\s*(\d[\d,]*\.?\d*|\.\d+)\s*(?:[eE]\s*([+\-−–]?\d+)|[x×*]\s*10\s*\^?\s*\(?([+\-−–]?\d+)\)?)?/;
const sign = (s) => (/[\-−–]/.test(s || '') ? -1 : 1);

// '142.5 MPa' -> { value: 142.5, unitText: 'MPa', unit: {dims, factor} | null }. value null = no number found.
// A label in front of the value is dropped: "d = 3.23 mm", "∴ d = 3.23 mm", "Ans: 3.23 mm" all read as 3.23 mm.
const LABEL = /^\s*(?:\u2234|therefore\b)?\s*(?:(?:ans(?:wer)?|final(?: answer)?)\s*[:=]?|[A-Za-z\u0391-\u03c9_]{1,6}(?:_?\{?[\w,]{0,6}\}?)?\s*[=≈])\s*/i;

// superscripts typed or pasted: 10⁻³ → 10^-3
const SUP = { '⁻': '-', '⁺': '+', '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };
const unSup = (s) => s.replace(/10([⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, e) => `10^${[...e].map((c) => SUP[c]).join('')}`);

// LaTeX an answer was copied in: 2.9 \\times 10^{-4}\\ \\text{m}^4 -> 2.9 × 10^-4 m^4
const plain = (t) => (/[\\$]/.test(t) ? t.replace(/\$/g, '').replace(/\\(?:times|cdot)/g, '×').replace(/\\(?:text|mathrm|mathbf|boldsymbol)\s*\{([^{}]*)\}/g, '$1').replace(/\^\{([^{}]*)\}/g, '^$1').replace(/\^\s*\\circ/g, '°').replace(/\\(?:mu)\b/g, 'µ').replace(/\\(?:Omega)\b/g, 'Ω').replace(/\\%/g, '%').replace(/\\(?:[,;:! ]|q?quad|approx|left|right|boxed)/g, ' ') : t);

// "about 100 MPa", "≈ 100 MPa": the number is still the answer
const HEDGE = /^\s*(?:about|approx(?:imately|\.)?|around|roughly|nearly|almost|circa)\s+(?=[+\-−–]?\s*[\d.])/i;

export function parseAnswer(text) {
  text = unSup(plain(String(text ?? '')));
  text = text.replace(LABEL, '').replace(HEDGE, '');
  const m = text.replace(LABEL, '').match(NUMBER);
  if (!m) return { value: null, unitText: '', unit: null, sense: null, several: false };
  const digits = /^\d{1,3}(,\d{3})+(\.\d*)?$/.test(m[2]) ? m[2].replace(/,/g, '') : m[2].replace(',', '.');
  const exp = m[3] ?? m[4];
  const value = sign(m[1]) * Number(digits) * (exp ? 10 ** (sign(exp) * Number(exp.replace(/[^\d]/g, ''))) : 1);
  const unitText = String(text).replace(LABEL, '').slice(m[0].length).trim().replace(/^[\s.,;]+|[\s.,;]+$/g, '');
  const sense = senseOf(unitText);
  // another number after a comma, a semicolon or "and": several answers, not one
  const several = /(?:[,;&]|\band\b)[^\d]*\d/.test(unitText);
  return { value, unitText, unit: several ? null : leadingUnit(sense.rest.replace(/\(\s*\)/g, ' ').trim().replace(/^[\s.,;]+|[\s.,;]+$/g, '')), sense: sense.way ? { n: sense.n, way: sense.way } : null, several };
}

const sameDims = (a, b) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => (a[k] || 0) === (b[k] || 0));
};
const bare = (t) => t.replace(/\s+/g, '').toLowerCase();
const named = (x) => Boolean(x.unit) || Boolean(senseOf(x.unitText).rest.replace(/[()\s]/g, '')); // more than a direction word
const near = (x, y, tol) => Math.abs(x - y) <= tol * Math.abs(y);

// verdict 'right' | 'wrong' | 'unreadable'. reason: ok | sign | units | dimension | value | unreadable. errorType is a
// best guess for the error list in defs.js (null when the numbers alone can't say). `assumed` = one side had no unit.
export function compareAnswers(student, key, { tol = 0.01 } = {}) {
  const a = parseAnswer(student);
  const k = parseAnswer(key);
  if (a.value == null) return { verdict: 'unreadable', reason: 'unreadable', note: 'Start with the number, then the unit, for example 142.5 MPa.' };
  if (k.value == null) return { verdict: 'unreadable', reason: 'unreadable', note: 'The answer key has no number to compare with.' };
  if (a.several || k.several) return { verdict: 'unreadable', reason: 'several', note: 'That is more than one answer. Check them one at a time.' };
  let A = a.value;
  let K = k.value;
  let assumed = false;
  // opposite ways of the same thing (tension against compression): turn one round, so the sign check below sees it
  if (a.sense && k.sense && a.sense.n === k.sense.n && a.sense.way !== k.sense.way) A = -A;
  // tension is positive: "96 MPa compressive" and "-96 MPa" are the same answer
  const pushed = (x) => x.sense?.n === 0 && x.sense.way < 0 && x.value > 0;
  if (pushed(a) && !k.sense && K < 0) A = -A;
  if (pushed(k) && !a.sense && A < 0) K = -K;
  const only = (u, key) => u && Object.keys(u.dims).join() === key;
  if (a.unit && k.unit && ((only(a.unit, 'C') && only(k.unit, 'K')) || (only(a.unit, 'K') && only(k.unit, 'C')))) {
    // a Celsius reading against kelvin: the same temperature, or the same difference
    const inK = (x) => (only(x.unit, 'C') ? x.value + 273.15 : x.value * x.unit.factor);
    if (Math.abs(inK(a) - inK(k)) <= 1) return { verdict: 'right', reason: 'ok', assumed };
  } else if (a.unit && k.unit) {
    if (!sameDims(a.unit.dims, k.unit.dims)) return { verdict: 'wrong', reason: 'dimension', errorType: 'units', note: `Your unit (${a.unitText}) isn't the same kind of quantity as the key's (${k.unitText}).` };
    A *= a.unit.factor;
    K *= k.unit.factor;
  } else if (a.unitText && k.unitText && bare(a.unitText) !== bare(k.unitText) && (named(a) && named(k))) {
    // a unit Crux doesn't know: never compared as a plain number (5 V is not 5 m)
    return { verdict: 'unreadable', reason: 'unreadable', note: `I can't compare "${a.unitText}" with "${k.unitText}". Write the answer in the key's unit.` };
  } else if (a.unitText !== k.unitText && (a.unitText || k.unitText)) {
    assumed = true; // compared as plain numbers
  }
  // a percentage against a plain number: 5% is 5 or 0.05
  for (const [x, other, v] of [[a, k, K], [k, a, A]]) if (x.unit?.factor === 0.01 && !Object.keys(x.unit.dims).length && !other.unitText && near(x.value / 100, v, tol)) return { verdict: 'right', reason: 'ok', assumed };
  if (K === 0 ? Math.abs(A) <= 1e-9 : near(A, K, tol)) return { verdict: 'right', reason: 'ok', assumed };
  if (K !== 0 && near(A, -K, tol)) return { verdict: 'wrong', reason: 'sign', errorType: 'sign-convention', note: 'The size matches but the sign is opposite: check your sign convention.', assumed };
  const ratio = K === 0 ? 0 : A / K;
  const slip = [3, 6, 9, 1, 2].flatMap((p) => [p, -p]).find((p) => ratio > 0 && near(ratio, 10 ** p, tol));
  if (slip != null) return { verdict: 'wrong', reason: 'units', errorType: 'units', note: `Off by a factor of ${10 ** slip}: check the unit conversion (mm to m, kN to N, MPa to Pa).`, assumed };
  return { verdict: 'wrong', reason: 'value', errorType: null, assumed };
}

// Does the question itself say which way the answer acts, so that leaving the minus out (or putting it in) is not a
// mistake? "96 MPa" against "-96 MPa" for a bar heated between walls: yes. A bending moment, a principal stress, or a
// question that asks for the direction: no, there the sign is part of the answer. One side must be a plain number; a
// student who typed "+", "tensile" or "compressive" chose a direction. Returns the word for the direction, or null.
const ASKS_WAY = /\b(whether|nature|sense|direction|sign|tensile or compressive|compressive or tensile|tension or compression|compression or tension|principal|plane stress|mohr|component|moment|residual)\b/i;
const TWO_PARTS = /\b(composite|compound|sleeve|brass|copper|alumini?um)\b[^.]*\b(steel|brass|copper|alumini?um|iron)\b|\b(steel|iron)\b[^.]*\b(brass|copper|alumini?um)\b|\b(composite|compound|sleeve|each (?:bar|material|part))\b/i;
export function signFromQuestion(question, student, key) {
  const q = String(question || '').replace(/\s+/g, ' ');
  const a = parseAnswer(student);
  const k = parseAnswer(key);
  if (a.value == null || k.value == null || a.value * k.value >= 0 || a.sense || k.sense) return null;
  if (/^[^\d]*\+/.test(String(student)) || ASKS_WAY.test(q) || TWO_PARTS.test(q)) return null;
  const dims = (a.unit || k.unit)?.dims;
  if (!dims) return null;
  const is = (want) => sameDims(dims, want);
  if (is({ M: 1, L: -1, T: -2 })) {
    const held = /\b(held|fixed|rigid(ly)?|walls?|clamped|prevented|constrained|restrained|supports?)\b/i.test(q);
    const heated = /\b(heated|warmed)\b|temperature[^.]*\b(ris(e|es|en|ing)|rose|raised|increas\w*)\b|\b(rise|increase) (in|of) temperature\b/i.test(q);
    const cooled = /\b(cool\w*|falls?|fell|drops?|dropped|lowered|decreas\w*)\b/i.test(q);
    if (held && heated && !cooled) return 'compressive';
    if (/\bcompress(ive|ed|ion)\b/i.test(q) && !/\b(tension|tensile)\b/i.test(q) && !heated && !cooled) return 'compressive';
  }
  if ((is({ L: 1 }) || is({})) && /\b(decrease|shortening|contraction|reduction)\b/i.test(q) && !/\b(increase|extension|elongation|change)\b/i.test(q)) return 'a decrease';
  return null;
}
