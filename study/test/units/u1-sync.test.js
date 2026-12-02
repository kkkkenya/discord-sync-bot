// fixplan-j U1 (D1): study/tutor/src is exactly what PIN.json says was copied, and (when the learnharness checkout
// is on this machine) exactly what learnharness has now. A hand edit to the copy, or a Harness change not yet
// re-synced, fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DEST, diffHashes, hashTree, LH, PIN, SYNC_LIST } from '../../tools/sync-tutor.js';

test('PIN.json names a commit and every copied file', () => {
  assert.ok(existsSync(PIN), 'no tutor/PIN.json: run node tools/sync-tutor.js');
  const pin = JSON.parse(readFileSync(PIN, 'utf8'));
  assert.match(pin.commit, /^[0-9a-f]{40}$/);
  assert.ok(Object.keys(pin.files).length >= SYNC_LIST.length, 'fewer files than SYNC_LIST entries');
});

test('the copy has not been edited by hand', () => {
  const pin = JSON.parse(readFileSync(PIN, 'utf8'));
  assert.deepEqual(diffHashes(pin.files, hashTree(DEST)), []);
});

test('the copy matches learnharness now', { skip: !existsSync(LH) && 'no learnharness checkout here' }, () => {
  const pin = JSON.parse(readFileSync(PIN, 'utf8'));
  assert.deepEqual(diffHashes(pin.files, hashTree(LH)), [], 'learnharness changed: run node tools/sync-tutor.js');
});
