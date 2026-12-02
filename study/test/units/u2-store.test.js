// fixplan-j U2 (§3.3): tutor sessions in Supabase, one row each, with a turn lock.
//
// Contract (study/server/tutor-store.js):
//   tutorStore(db, { now }) -> { create, list, get, save, remove, claim, release }
//     create(userId, { kind, title?, unit?, topic?, record }) -> { id }
//     list(userId) -> [{ id, kind, title, unit, topic, updatedAt, running }], newest first, at most 50
//     get(userId, id) -> { id, kind, title, unit, topic, record, turnIds, running } | null (another student's: null)
//     save(userId, id, { record, title?, turnId? }) -> appends turnId to turn_ids; the record goes through cutRecord
//     remove(userId, id) -> boolean
//     claim(userId, id, turnId) -> boolean   (one PATCH, conditional on the lock being free or expired)
//     release(userId, id, turnId) -> boolean (only the turn that holds it)
//   cutRecord(record, maxBytes = 2 MiB), imageKey(userId, sessionId, snapshotId), LOCK_SECONDS = 330
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cutRecord, imageKey, LOCK_SECONDS, tutorStore } from '../../server/tutor-store.js';

// A stand-in for lib/db.js over one table, understanding the PostgREST filters the store may use:
// col=eq.x, col=in.(a,b), col=is.null, col=lt.<iso>, col=gt.<iso>, or=(a.is.null,a.lt.<iso>), order, limit, select.
function fakeDb() {
  const rows = [];
  let n = 0;
  const cond = (row, col, op) => {
    const v = row[col];
    if (op.startsWith('eq.')) return String(v) === op.slice(3);
    if (op.startsWith('in.(')) return op.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, '')).includes(String(v));
    if (op === 'is.null') return v == null;
    if (op.startsWith('lt.')) return v != null && new Date(v) < new Date(op.slice(3));
    if (op.startsWith('gt.')) return v != null && new Date(v) > new Date(op.slice(3));
    throw new Error(`fakeDb: unsupported filter ${col}=${op}`);
  };
  const filter = (qs) => {
    const parts = qs.split('&').filter(Boolean).map((p) => { const i = p.indexOf('='); return [p.slice(0, i), decodeURIComponent(p.slice(i + 1))]; });
    let order = null; let limit = Infinity;
    const tests = [];
    for (const [k, v] of parts) {
      if (k === 'select') continue;
      if (k === 'order') { order = v; continue; }
      if (k === 'limit') { limit = Number(v); continue; }
      if (k === 'or') {
        const alts = v.replace(/^\(|\)$/g, '').split(',').map((a) => { const [col, ...op] = a.split('.'); return [col, op.join('.')]; });
        tests.push((r) => alts.some(([c, o]) => cond(r, c, o)));
      } else tests.push((r) => cond(r, k, v));
    }
    return { pick: (r) => tests.every((t) => t(r)), order, limit };
  };
  const check = (table) => assert.equal(table, 'crux_sessions');
  return {
    rows,
    async select(table, qs = '') {
      check(table);
      const { pick, order, limit } = filter(qs);
      let out = rows.filter(pick).map((r) => structuredClone(r));
      if (order) { const [col, dir] = order.split('.'); out.sort((a, b) => (a[col] < b[col] ? -1 : 1) * (dir === 'desc' ? -1 : 1)); }
      return out.slice(0, limit);
    },
    async insert(table, list) {
      check(table);
      return list.map((r) => { const row = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, turn_ids: [], lock_until: null, lock_turn: null, ...structuredClone(r) }; rows.push(row); return structuredClone(row); });
    },
    async update(table, qs, patch) {
      check(table);
      const { pick } = filter(qs);
      return rows.filter(pick).map((r) => structuredClone(Object.assign(r, structuredClone(patch))));
    },
    async remove(table, qs) {
      check(table);
      const { pick } = filter(qs);
      const gone = rows.filter(pick);
      for (const g of gone) rows.splice(rows.indexOf(g), 1);
      return gone;
    },
  };
}

const record = (n = 0) => ({ messages: Array.from({ length: n }, (_, i) => ({ id: `m${i}`, role: 'user', content: 'hi', timestamp: i })) });
const setup = () => {
  let t = Date.parse('2026-12-02T09:00:00Z');
  const db = fakeDb();
  const store = tutorStore(db, { now: () => t });
  return { db, store, tick: (ms) => { t += ms; } };
};

test('create, get and list are one student\'s own', async () => {
  const { store, tick } = setup();
  const a = await store.create('u1', { kind: 'teach', title: 'Beams', unit: 'EMM 302', topic: 'Shear', record: record(1) });
  tick(1000);
  const b = await store.create('u1', { kind: 'practice', record: record() });
  await store.create('u2', { kind: 'teach', record: record() });
  const got = await store.get('u1', a.id);
  assert.equal(got.title, 'Beams');
  assert.equal(got.unit, 'EMM 302');
  assert.equal(got.record.messages.length, 1);
  assert.deepEqual(got.turnIds, []);
  assert.equal(got.running, false);
  assert.equal(await store.get('u2', a.id), null, 'another student read the session');
  const list = await store.list('u1');
  assert.deepEqual(list.map((s) => s.id), [b.id, a.id], 'newest first, only u1');
  assert.equal(list[1].title, 'Beams');
  assert.equal(typeof list[0].updatedAt, 'string');
});

test('a new session without a title is called Untitled session', async () => {
  const { store } = setup();
  const { id } = await store.create('u1', { kind: 'teach', record: record() });
  assert.equal((await store.get('u1', id)).title, 'Untitled session');
});

test('the list stops at 50', async () => {
  const { store, tick } = setup();
  for (let i = 0; i < 55; i++) { await store.create('u1', { kind: 'teach', record: record() }); tick(10); }
  assert.equal((await store.list('u1')).length, 50);
});

test('one turn at a time: the lock', async () => {
  const { store, tick } = setup();
  const { id } = await store.create('u1', { kind: 'teach', record: record() });
  assert.equal(await store.claim('u1', id, 't1'), true);
  assert.equal(await store.claim('u1', id, 't2'), false, 'a second turn got in');
  assert.equal((await store.get('u1', id)).running, true);
  assert.equal((await store.list('u1'))[0].running, true);
  assert.equal(await store.release('u1', id, 't2'), false, 'another turn released the lock');
  assert.equal(await store.release('u1', id, 't1'), true);
  assert.equal(await store.claim('u1', id, 't3'), true);
  tick((LOCK_SECONDS + 1) * 1000);
  assert.equal((await store.get('u1', id)).running, false, 'an expired lock still shows running');
  assert.equal(await store.claim('u1', id, 't4'), true, 'an expired lock could not be taken');
  assert.equal(await store.claim('u2', id, 't5'), false, 'another student claimed the session');
});

test('the lock is one conditional update, not a read then a write', async () => {
  const { db, store } = setup();
  const { id } = await store.create('u1', { kind: 'teach', record: record() });
  db.select = async () => { throw new Error('claim must not read first'); };
  const both = await Promise.all([store.claim('u1', id, 'a'), store.claim('u1', id, 'b')]);
  assert.deepEqual(both.sort(), [false, true]);
});

test('save keeps the record and remembers the turn', async () => {
  const { store } = setup();
  const { id } = await store.create('u1', { kind: 'teach', record: record() });
  await store.save('u1', id, { record: record(3), title: 'Shear force', turnId: 't1' });
  await store.save('u1', id, { record: record(4), turnId: 't2' });
  const got = await store.get('u1', id);
  assert.equal(got.record.messages.length, 4);
  assert.equal(got.title, 'Shear force');
  assert.deepEqual(got.turnIds, ['t1', 't2']);
});

test('remove deletes only your own session', async () => {
  const { store } = setup();
  const { id } = await store.create('u1', { kind: 'teach', record: record() });
  assert.equal(await store.remove('u2', id), false);
  assert.equal(await store.remove('u1', id), true);
  assert.equal(await store.get('u1', id), null);
});

test('a record over 2 MiB loses its oldest tool results first', () => {
  const big = 'x'.repeat(100_000);
  const messages = Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, role: 'toolResult', toolCallId: `c${i}`, toolName: 'read', content: [{ type: 'text', text: big }], isError: false, timestamp: i }));
  const out = cutRecord({ messages });
  assert.ok(JSON.stringify(out).length <= 2 * 1024 * 1024, 'still over 2 MiB');
  assert.equal(out.messages.length, 30, 'messages were dropped instead of cut');
  assert.equal(out.messages[29].content[0].text, big, 'the newest result was cut');
  assert.ok(out.messages[0].content[0].text.length < 200, 'the oldest result was kept whole');
  const small = { messages: record(2).messages };
  assert.deepEqual(cutRecord(small), small, 'a small record changed');
});

test('image keys are plain ASCII', () => {
  const key = imageKey('1234', 'sess’ion–é', 'snap 1😀');
  assert.match(key, /^tutor\/1234\/[\x21-\x7e]+\/[\x21-\x7e]+\.jpg$/);
});

test('the SQL is at the end of crux.sql with RLS on and no policies', () => {
  const sql = readFileSync(new URL('../../../supabase/crux.sql', import.meta.url), 'utf8');
  const at = sql.indexOf('create table if not exists crux_sessions');
  assert.ok(at > 0, 'no crux_sessions table');
  const tail = sql.slice(at);
  assert.match(tail, /alter table crux_sessions enable row level security/);
  assert.doesNotMatch(tail, /create policy/i);
  for (const col of ['user_id', 'kind', 'record jsonb', 'turn_ids', 'lock_until', 'lock_turn', 'updated_at']) assert.ok(tail.includes(col), `missing ${col}`);
});
