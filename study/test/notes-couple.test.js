// A curved arrow (a couple) read from a photo: EMM 302 CAT 2 Q2's clockwise 100 kN·m was read as
// counter-clockwise when the reader named a direction without tracing the arrow. The reader now traces it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOTES_SYSTEM } from '../server/ai.js';

test('the photo reader traces a curved arrow before naming its direction', () => {
  assert.match(NOTES_SYSTEM, /curved arrow/);
  assert.match(NOTES_SYSTEM, /where its tail starts/);
  assert.match(NOTES_SYSTEM, /arrowhead points/);
  assert.match(NOTES_SYSTEM, /clockwise or counter-clockwise/);
});
