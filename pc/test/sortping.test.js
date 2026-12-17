// The #to-sort ping: at most once a day, from 9:00 Nairobi, with everything since the last one (owner, 2026-12-05).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sortPing } from '../src/uploader/sortping.js';

const at = (iso) => Date.parse(iso);

test('the first batch after 9:00 pings; later batches that day wait', () => {
  let r = sortPing({}, 5, at('2026-12-05T07:00:00Z')); // 10:00 Nairobi
  assert.deepEqual([r.ping, r.total], [true, 5]);
  r = sortPing(r.next, 3, at('2026-12-05T10:00:00Z'));
  assert.equal(r.ping, false);
  r = sortPing(r.next, 2, at('2026-12-05T15:00:00Z'));
  assert.equal(r.ping, false);
  assert.equal(r.next.pending, 5, 'kept for tomorrow');
  r = sortPing(r.next, 1, at('2026-12-06T06:30:00Z')); // 9:30 Nairobi next day
  assert.deepEqual([r.ping, r.total], [true, 6]);
});

test('no ping at night; it waits for the morning', () => {
  let r = sortPing({}, 4, at('2026-12-05T02:00:00Z')); // 5:00 Nairobi
  assert.equal(r.ping, false);
  r = sortPing(r.next, 1, at('2026-12-05T06:10:00Z')); // 9:10
  assert.deepEqual([r.ping, r.total], [true, 5]);
});
