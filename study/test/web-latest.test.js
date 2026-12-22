// A reply for an earlier choice is ignored (audit 5: H9, M5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latest } from '../web/src/latest.js';

test('only the newest request counts', () => {
  const ask = latest();
  const first = ask();
  assert.equal(first(), true);
  const second = ask();
  assert.equal(first(), false);
  assert.equal(second(), true);
});
