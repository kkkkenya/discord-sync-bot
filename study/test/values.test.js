// The values a plain-text question gets in bold (web/src/values.js): whole numbers with their powers and units.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VALUE } from '../web/src/values.js';
const found = (t) => [...t.matchAll(VALUE)].map((m) => m[0].trim());

test('a power of ten stays with its number and its unit', () => {
  assert.deepEqual(found('Taking E = 200 GPa and I = 80 x 10^6 mm^4, find'), ['E = 200 GPa', 'I = 80 x 10^6 mm^4']);
  assert.deepEqual(found('I = 80 × 10⁶ mm⁴ and 2.5 x 10^-3 m3 of oil'), ['I = 80 × 10⁶ mm⁴', '2.5 x 10^-3 m3']);
});
test('plain values as before', () => {
  assert.deepEqual(found('a span of 6 m carries 12 kN/m at 200 rev/min'), ['6 m', '12 kN/m', '200 rev/min']);
  assert.deepEqual(found('with G = 80 GPa, d = 50 mm.'), ['G = 80 GPa', 'd = 50 mm']);
  assert.deepEqual(found('6 members and 3 supports'), []);
});
test('a word after the number is not cut into a unit', () => {
  assert.deepEqual(found('x = 5 metres'), ['x = 5']);
});
