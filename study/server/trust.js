// How far an answer was checked, decided in code and never by a model (22 Dec 2026). Pure: no store, no AI, no I/O.
// Anything without proof is 'unchecked'. A language model can always be wrong, so the lines say what was done and no more.
import { answerParts, sameAnswer } from './gold.js';
import { compareAnswers, parseAnswer } from './answer.js';

export const TRUST = {
  sheet: { state: 'checked', line: 'Matches the answer printed on the sheet.' },
  scheme: { state: 'checked', line: 'This answer is in the marking scheme.' },
  you: { state: 'checked', line: 'Compared with the key you typed.' },
  agreed: { state: 'agreed', line: 'Two different AI solvers got this answer. They can still be wrong, so compare it with your notes.' },
  split: { state: 'disagree', line: 'Two AI solvers got different answers. Don\'t rely on either until you have checked.' },
  differs: { state: 'differs', line: 'This working ends at a different answer from the key. Don\'t rely on it.' },
  reported: { state: 'reported', line: 'A classmate reported this answer as wrong. Check it before you use it.' },
  unchecked: { state: 'unchecked', line: 'Not checked. One AI solved this, so confirm it with your notes or your lecturer.' },
};

/** source: where a key came from (practice.js KEY_LABEL). Unknown, 'ai' and 'strong' are all unchecked. */
export function trustOf(source, { reported = 0 } = {}) {
  if (reported > 0 && source !== 'you') return TRUST.reported;
  return ['sheet', 'scheme', 'you', 'agreed', 'split'].includes(source) ? TRUST[source] : TRUST.unchecked;
}

/** A worked solution's trust: its final answer against the question's key. key: { answer, parts?, source, reported? } | null. */
export function solutionTrust(answer, key, split = null) {
  if (split) return TRUST.split;
  if (!key?.answer) return TRUST.unchecked;
  const same = sameAnswer(answer, key.parts?.length ? key.parts : key.answer);
  if (same === false) return TRUST.differs;
  return same ? trustOf(key.source, { reported: key.reported }) : TRUST.unchecked;
}

// Every number in a text with what follows it, up to the next number.
const NUMBERS = /[-−]?\d[\d,]*\.?\d*(?:\s*(?:[x×*]\s*10\s*\^?\s*\(?[-−–]?\d+\)?|[eE][-−–]?\d+))?/g;
/** Is this answer written in the marking scheme: every part, number and unit? A part with no unit needs 3 figures, so a
 * question number or a mark never counts as proof. */
export function schemeHas(scheme, answer) {
  const parts = answerParts(answer);
  const text = String(scheme || '');
  if (!parts.length || !text) return false;
  const hits = [...text.matchAll(NUMBERS)];
  const found = hits.map((m, i) => `${m[0]} ${text.slice(m.index + m[0].length, Math.min(hits[i + 1]?.index ?? text.length, m.index + m[0].length + 24)).split(/[,;=()]|\.\s|\s{2,}/)[0].trim()}`);
  return parts.every((p) => {
    const mine = parseAnswer(p);
    const figures = String(p).match(/\d[\d.,]*/)?.[0].replace(/\D/g, '').replace(/^0+/, '').length || 0;
    return found.some((f) => {
      const c = compareAnswers(p, f, { tol: 0.005 });
      return c.verdict === 'right' && ((mine.unit && parseAnswer(f).unit) || figures >= 3);
    });
  });
}
