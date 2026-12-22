// Room codes can't be searched: every way in counts wrong codes, also in a burst (audit M11, L1).
import test from 'node:test';
import assert from 'node:assert/strict';

const { ROOMS } = await import('../server/defs.js');
const { roomsRoute } = await import('../server/rooms-routes.js');
const { resetRoomsForTests } = await import('../server/rooms-store.js');

const T0 = Date.parse('2026-11-29T09:00:00Z');
const call = (user, method, path, body, q = '', now = T0) => roomsRoute(method, path, new URLSearchParams(q), body, user, now);
const host = { id: 'host', name: 'H' };
const guess = { state: (u) => call(u, 'GET', '/api/rooms/state', null, 'code=BCDF'), act: (u) => call(u, 'POST', '/api/rooms/act', { code: 'BCDF', action: 'lock' }), checkin: (u) => call(u, 'POST', '/api/rooms/checkin', { code: 'BCDF', how: 'done' }) };
const outcome = (p) => p.then(() => 200, (e) => e.status);

for (const [name, fn] of Object.entries(guess)) {
  test(`M11: wrong codes through ${name} run out too, and then a real room looks the same`, async () => {
    resetRoomsForTests();
    const { room } = await call(host, 'POST', '/api/rooms', {});
    const user = { id: `g-${name}`, name: 'G' };
    const seen = [];
    for (let i = 0; i < 30; i++) seen.push(await outcome(fn(user)));
    assert.equal(seen.filter((s) => s === 410).length, ROOMS.wrongPerHour);
    assert.equal(seen.at(-1), 429);
    assert.equal(await outcome(call(user, 'GET', '/api/rooms/state', null, `code=${room.code}`)), 429);
    assert.equal(await outcome(call(host, 'GET', '/api/rooms/state', null, `code=${room.code}`)), 200, 'members are never held up');
  });
}

test('M11: asking about a room you are not in counts', async () => {
  resetRoomsForTests();
  const { room } = await call(host, 'POST', '/api/rooms', {});
  const user = { id: 'peek', name: 'P' };
  const seen = [];
  for (let i = 0; i < 15; i++) seen.push(await outcome(call(user, 'GET', '/api/rooms/state', null, `code=${room.code}`)));
  assert.equal(seen.filter((s) => s === 403).length, ROOMS.wrongPerHour);
  assert.equal(seen.at(-1), 429);
});

test('L1: a burst of guesses learns no more than the limit', async () => {
  resetRoomsForTests();
  const seen = await Promise.all(Array.from({ length: 200 }, () => outcome(call({ id: 'burst' }, 'POST', '/api/rooms/join', { code: 'BCDF' }))));
  assert.equal(seen.filter((s) => s === 410).length, ROOMS.wrongPerHour);
});
