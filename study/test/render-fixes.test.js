// Rendering seen in live testing on 2026-12-11: [!IMPORTANT] callouts shown as raw text, "(c)" drawn as ©, and the
// first Papers question carrying the paper's header, instructions and constants.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderMarkdown } from '../web/src/md/render.js';
import { parseQuestions } from '../server/predict.js';

test('GitHub-style callouts render as a labelled box', () => {
  const html = renderMarkdown('> [!IMPORTANT]\n> Check the units first.\n');
  assert.doesNotMatch(html, /\[!IMPORTANT\]/);
  assert.match(html, /class="md-callout md-callout-important"/);
  assert.match(html, /<p class="md-callout-title">Important<\/p>/);
  assert.match(html, /Check the units first\./);
  for (const [k, title] of [['NOTE', 'Note'], ['TIP', 'Tip'], ['WARNING', 'Warning'], ['CAUTION', 'Caution']]) {
    const h = renderMarkdown(`> [!${k}]\n> text\n`);
    assert.match(h, new RegExp(`md-callout-${k.toLowerCase()}`), k);
    assert.match(h, new RegExp(`>${title}<`), k);
  }
  // a plain quote stays a quote
  assert.match(renderMarkdown('> just a quote\n'), /<blockquote>/);
});

test('"(c)" stays "(c)": the body font has its common ligatures off (Manrope draws (c) as ©)', () => {
  const css = readFileSync(new URL('../web/src/styles.css', import.meta.url), 'utf8');
  const body = css.match(/(?:^|\n)body\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(body, /font-variant-ligatures:\s*no-common-ligatures/);
});

// The shape of a KU CAT as pdf.js reads it (one squashed line): header, instructions, constants, then "1(i)".
const CAT = 'KENYATTA UNIVERSITY UNIVERSITY EXAMINATIONS 2026/2027 FIRST YEAR FIRST SEMESTER SECOND CONTINUOUS ASSESSMENT TEST (CAT2) FOR THE DEGREE OF BACHELOR OF SCIENCE ECU 101: PHYSICS FOR ENGINEERS I DATE: 2nd December 2026 TIME: 1 HOUR INSTRUCTIONS: Answer all the questions. The following constants may be useful: G = 6.67 x 10 - 11 NM 2 /Kg 2 , g = 9.80 m/s 2 , R = 8.31 J/moleK '
  + '1(i) What is meant by centripetal acceleration? (1 mark) (ii) A hammer athlete throws a 7.3 kg hammer while executing a 1.9 m radius circle. If the period is 0.5 s, find the tension. (3 marks) '
  + '2(i) State Hooke\'s law. (1 mark) (ii) A steel wire of length 2 m and diameter 1 mm stretches 0.5 mm under a load. Find the load. (4 marks) '
  + '3(a) Define the coefficient of linear expansion. (2 marks) (b) A steel rail 12 m long is laid at 10 C. Find its length at 40 C. (3 marks)';

test('a paper\'s header, instructions and constants are not its first question', () => {
  const qs = parseQuestions(CAT);
  assert.equal(qs.length, 3);
  assert.deepEqual(qs.map((q) => q.number), [1, 2, 3]);
  for (const q of qs) {
    assert.doesNotMatch(q.text, /KENYATTA|INSTRUCTIONS|Answer all|constants may be useful/i);
  }
  assert.match(qs[0].text, /^\(i\) What is meant by centripetal acceleration/);
  assert.equal(qs[0].marks, 4);
});

test('papers laid out as "Question One" still parse as before', () => {
  const qs = parseQuestions('INSTRUCTIONS Answer question ONE and any other TWO. QUESTION ONE (30 marks) a) Define stress and strain with examples. (4 marks) QUESTION TWO (20 marks) a) Derive the torsion equation for a shaft. (10 marks)');
  assert.deepEqual(qs.map((q) => q.number), [1, 2]);
  assert.doesNotMatch(qs[0].text, /Answer question ONE/);
});
