// Announcements, without running the sender: the opt-out lookup must fail loudly, and the one-sender lock.
// Nothing here talks to Discord; Supabase is a fake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../../lib/db.js';
import { optedOutIds } from '../announce/stage.js';
import { oneAtATime } from '../announce/lock.js';

test('H3: an unreadable opt-out list is an error, not an empty list', async (t) => {
  t.mock.method(db, 'select', async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(optedOutIds(), /fetch failed/);
});

test('M12: a second holder is refused while the first runs, and the lock is let go afterwards', async () => {
  const key = `test-${process.pid}-${Date.now()}`;
  let free;
  const first = oneAtATime(key, () => new Promise((ok) => { free = ok; }));
  while (!free) await new Promise((r) => setImmediate(r));
  await assert.rejects(oneAtATime(key, async () => 'second'), /already sending/i);
  free('first');
  assert.equal(await first, 'first');
  assert.equal(await oneAtATime(key, async () => 'third'), 'third');
  await assert.rejects(oneAtATime(key, async () => { throw new Error('boom'); }), /boom/);
  assert.equal(await oneAtATime(key, async () => 'fourth'), 'fourth', 'let go after an error too');
});
