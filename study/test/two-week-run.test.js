// Faults a simulated student hit in two weeks of study (2026-12-25): timed papers with unreadable book questions, a
// thermal stress marked wrong for its missing minus, "about 100 MPa" refused, "undefined questions added", the question
// list squeezed and left over the question, and raw maths under the tutor's choices.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from './helpers.js';
import { compareAnswers, signFromQuestion } from '../server/answer.js';
import { bookQuestions, readableQuestion } from '../server/predict.js';
import { pastedLine } from '../web/src/paste-line.js';

let srv;
before(async () => { srv = await startServer('legacy-study.json'); });
after(() => srv.stop());
const v = (a, b) => compareAnswers(a, b).verdict;

test('a book question whose symbols did not survive, or that leans on another question, is not usable', () => {
  assert.equal(readableQuestion('A tube of length L \u0002 400 mm carries a load P. Find the shortening \u0005 of the bar.'), false);
  assert.equal(readableQuestion('A bar with modulus \uf045 200 GPa is pulled by 5 kN. Find the extension.'), false);
  assert.equal(readableQuestion('Solve the preceding problem if the mass of the tail gate is 27 kg.'), false);
  assert.equal(readableQuestion('Repeat the previous example for a hollow shaft of the same weight.'), false);
  assert.equal(readableQuestion('A steel rod 20 mm in diameter carries 60 kN.\n\tFind σ and δ if E = 200 GPa, α = 12 × 10⁻⁶ /°C.'), true);
});

test('the running header of the next page is not part of a book question', () => {
  const text = 'Example 1.1 An aluminium bar of a square section of 10 mm carries a compression of 12 kN. What is the average normal stress? Chapter 1 Stresses and Strains 7 Solution. 120 MPa. '
    + 'Problem 1.3-2 Imagine that a long wire of tungsten hangs from a balloon. What is the greatest length it can have? 16 CHAPTER 1 Tension, Compression, and Shear Solution 1.3-2 8 km.';
  assert.deepEqual(bookQuestions(text).map((q) => q.text.slice(-24)), ['e average normal stress?', 'test length it can have?']);
});

test('a hedge in front of the number is read past', () => {
  for (const a of ['about 100 MPa', 'approx. 100 MPa', 'approximately 100 MPa', 'σ ≈ 100 MPa', 'Around 100 MPa', 'roughly 100MPa']) assert.equal(v(a, '100 MPa'), 'right', a);
  assert.equal(v('about 90 MPa', '100 MPa'), 'wrong');
  assert.equal(v('about right', '100 MPa'), 'unreadable');
});

test('"compressive" and a minus sign say the same thing', () => {
  assert.equal(v('96 MPa compressive', '-96 MPa'), 'right');
  assert.equal(v('-96 MPa', '96 MPa (compressive)'), 'right');
  assert.equal(v('96 MPa tensile', '-96 MPa'), 'wrong');
  assert.equal(v('96 MPa', '-96 MPa'), 'wrong', 'without the question, the sign still counts');
});

const HEATED = 'A steel bar is held between two rigid walls at 20 degrees C with no stress. The temperature rises to 60 degrees C. Calculate the thermal stress in the bar.';
test('the sign may be left out only when the question itself fixes it', () => {
  const ok = (q, a, k) => Boolean(signFromQuestion(q, a, k));
  assert.equal(ok(HEATED, '96 MPa', '-96 MPa'), true);
  assert.equal(ok(HEATED, '-96 MPa', '96 MPa'), true);
  assert.equal(ok('A column carries a compressive load of 100 kN on 1000 mm2. Find the stress.', '100 MPa', '-100 MPa'), true);
  assert.equal(ok('A strut is loaded by 50 kN. Find its shortening.', '0.5 mm', '-0.5 mm'), true);
  // the student chose a direction, and it is the wrong one
  assert.equal(ok(HEATED, '96 MPa tensile', '-96 MPa'), false);
  assert.equal(ok(HEATED, '+96 MPa', '-96 MPa'), false);
  // the direction is what is being asked, or can go either way
  assert.equal(ok(`${HEATED} State whether it is tensile or compressive.`, '96 MPa', '-96 MPa'), false);
  assert.equal(ok('The bar is held between walls and cooled by 40 degrees C. Find the stress.', '-96 MPa', '96 MPa'), false);
  assert.equal(ok('A composite bar of steel and copper is fixed between walls and heated by 40 degrees C. Find the stress in the steel.', '96 MPa', '-96 MPa'), false);
  assert.equal(ok('Find the bending moment at C.', '12 kN m', '-12 kN m'), false);
  assert.equal(ok('Find the principal stresses for the element in compression.', '20 MPa', '-20 MPa'), false);
  assert.equal(ok('Find the change in diameter of the bar.', '0.01 mm', '-0.01 mm'), false);
});

test('pasting a paper says how many questions went in', async () => {
  const one = await srv.call('POST', 'predict/paste', { unit: 'ECU 300', label: '2023 CAT 1', text: 'QUESTION ONE (20 MARKS) Show that Gamma(n+1) = n Gamma(n). QUESTION TWO (10 MARKS) Evaluate the gamma function at 5/2.' });
  assert.equal(pastedLine(one.body), '2 questions added.');
  assert.equal(pastedLine({ added: [{}] }), '1 question added.');
});

test('a timed paper leaves unreadable book questions out, and never prints a garbled solution', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'study-mock-'));
  const store = JSON.parse(readFileSync(new URL('./fixtures/legacy-study.json', import.meta.url), 'utf8'));
  const book = (id, text, bookSolution) => ({ id, unit: 'ECU 300', fileId: 'b1', source: 'Book', label: id, number: 1, page: 9, type: 'Book', text, topicId: null, subtopicIds: [], topicFrom: 'auto', bookSolution, at: '2026-12-01T00:00:00.000Z' });
  store.paperq = [
    book('bk1', 'A tube of length L \u0002 400 mm carries a load. Find the shortening of the tube.', 'x \u0002 1'),
    book('bk2', 'Solve the preceding problem if the mass of the tail gate is 27 kg in place of 30 kg.', '5 kN'),
    book('bk3', 'A steel rod 20 mm in diameter carries 60 kN. Find the stress in the rod.', '\u0003 \u0002 191 MPa'),
  ];
  writeFileSync(join(dir, 'study.json'), JSON.stringify(store));
  const srv = await startServer(null, { STUDY_DATA_DIR: dir });
  t.after(() => srv.stop());
  const m = (await srv.call('POST', 'mocks', { unit: 'ECU 300', count: 10 })).body;
  const books = m.questions.filter((q) => q.book);
  assert.deepEqual(books.map((q) => q.q.slice(0, 11)), ['A steel rod']);
  const r = (await srv.call('POST', `mocks/${m.id}/submit`, { answers: [] })).body;
  assert.match(r.items.find((i) => i.q.startsWith('A steel rod')).a, /can't be shown here\. Open the book at page 9/);
});

const css = readFileSync(new URL('../web/src/styles.css', import.meta.url), 'utf8');
const jsx = (f) => readFileSync(new URL(`../web/src/${f}`, import.meta.url), 'utf8');
test('the laptop column rules leave the full-page question list alone', () => {
  const wide = [...css.matchAll(/^ {2}body:not\(\.pdf-split\) (\.practise-layout|\.qnav|\.qnav-body|\.qnav-list)(?![\w-])([^{]*)\{/gm)].map((m) => m[0]);
  assert.ok(wide.length >= 4);
  for (const rule of wide) assert.match(rule, /:not\(\.is-browse\)|\.is-folded/, rule);
});
test('the pop-out list closes after a pick and the choices\' small text goes through the maths renderer', () => {
  assert.match(css, /\.qnav\.is-folded:not\(\.is-picked\):hover \.qnav-body/);
  assert.match(jsx('PractiseQuestions.jsx'), /is-picked/);
  assert.match(jsx('session/Cards.jsx'), /<Markdown text=\{fix\(o\.description\)\}/);
});
