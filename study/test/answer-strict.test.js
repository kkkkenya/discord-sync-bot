// No false "right" (22 Dec 2026): a different unit, the opposite sense, or one part of several is never a plain match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareAnswers as v, parseAnswer } from '../server/answer.js';
import { answerParts, sameAnswer } from '../server/gold.js';

const verdict = (a, b) => v(a, b).verdict;

test('the same number in another kind of unit is never right', () => {
  for (const [a, b] of [['5 V', '5 m'], ['5 MPa', '5 V'], ['12 kg', '12 K'], ['5 furlongs', '5 m'], ['3 A', '3 V'], ['4 ohm', '4 A']]) assert.notEqual(verdict(a, b), 'right', `${a} vs ${b}`);
  assert.equal(verdict('5 furlongs', '5 m'), 'unreadable');
});

test('electrical, thermal and everyday units are known', () => {
  for (const [a, b] of [['230 V', '0.23 kV'], ['20 mA', '0.02 A'], ['4.7 kΩ', '4700 ohm'], ['10 µF', '1e-5 F'], ['2 bar', '200 kPa'], ['5%', '0.05'], ['45 W/m^2K', '45 W/(m².K)'], ['25 °C', '298.15 K'],
    ['3 L', '0.003 m^3'], ['12 kN-m', '12000 N m'], ['142.5 MPA', '142.5 MPa'], ['7 kn', '7 kN'], ['10 seconds', '10 s']]) assert.equal(verdict(a, b), 'right', `${a} vs ${b}`);
});

test('words after the unit are read, and an opposite sense is not the same answer', () => {
  assert.equal(verdict('10 kN (tension)', '10 kN'), 'right');
  assert.equal(verdict('10 kN tensile', '10 kN (T)'), 'right');
  for (const [a, b] of [['10 kN (tension)', '10 kN (compression)'], ['10 kN T', '10 kN C'], ['5 kNm clockwise', '5 kNm anticlockwise'], ['4 kN up', '4 kN downwards'], ['4 kN ↑', '4 kN ↓']]) {
    assert.deepEqual([v(a, b).verdict, v(a, b).reason], ['wrong', 'sign'], `${a} vs ${b}`);
  }
  assert.equal(verdict('-10 kN tension', '10 kN compression'), 'right');
});

test('an answer copied from LaTeX is read', () => {
  assert.ok(Math.abs(parseAnswer('$2.9143 \\times 10^{-4}\\ \\text{m}^4$').value - 2.9143e-4) < 1e-12);
  assert.equal(verdict('142.5\\ \\text{MPa}', '142.5 MPa'), 'right');
});

test('several answers in one line are parts, not one answer', () => {
  assert.notEqual(verdict('4.5 kN', '4.5 kN, 9 kN'), 'right');
  assert.deepEqual(answerParts('4.5 kN, 9 kN'), ['4.5 kN', '9 kN']);
  assert.deepEqual(answerParts('R_A = 4.5 kN and R_B = 9 kN'), ['R_A = 4.5 kN', 'R_B = 9 kN']);
  assert.deepEqual(answerParts('1,250 N'), ['1,250 N']);
  assert.equal(sameAnswer('4.5 kN, 9 kN', '4.5 kN, 9 kN'), true);
  assert.equal(sameAnswer('4.5 kN, 9 kN', '4.5 kN, 8 kN'), false);
  assert.equal(sameAnswer('5 V', '5 A'), false);
});

test('two solvers that give a different number of parts do not simply agree', () => {
  assert.equal(sameAnswer('4.5 kN', '4.5 kN, 9 kN'), true); // kept for a printed key with more parts
  assert.equal(sameAnswer('4.5 kN', '4.5 kN, 9 kN', { all: true }), null);
});
