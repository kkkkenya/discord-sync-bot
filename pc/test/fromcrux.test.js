// Collecting Crux uploads and crediting them. Supabase, Storage and Discord are fakes; Drop is a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { db } from '../../lib/db.js';
import { collectFromCrux, markPosted, noteMade, retryMarks } from '../src/uploader/fromcrux.js';
import { state } from '../src/state.js';

process.env.SUPABASE_URL = 'http://fake.test';
const dumper = { drop: mkdtempSync(join(tmpdir(), 'hub-drop-')) };
const row = (id, name, batch = 'b1') => ({ id, name, batch, unit_code: 'EMM 302', user_id: 'u1', user_name: 'Amina', path: `p/${id}` });
const quiet = () => {};

// rows: what a status=new query returns; fetch: what Storage answers
function fake(t, rows, fetch = async () => new Response('data')) {
  const updates = [];
  let downloads = 0;
  t.mock.method(db, 'select', async (table, qs) => (qs.startsWith('status=eq.new') ? rows : [rows[0]]));
  t.mock.method(db, 'update', async (table, qs, patch) => { updates.push([qs, patch.status]); });
  t.mock.method(globalThis, 'fetch', async (url, opts) => { if (opts.method === 'GET') { downloads++; return fetch(); } return new Response(''); });
  t.mock.method(console, 'log', quiet);
  t.mock.method(console, 'error', quiet);
  return { updates, downloads: () => downloads };
}
const folder = (batch) => join(dumper.drop, 'From Crux', `EMM 302 ${batch} (from Amina)`);

// first in the file: a failed list query must not mute the next poll
test('M14: a network error is retried at the next poll; only a missing table waits half an hour', async (t) => {
  let calls = 0, error = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
  t.mock.method(db, 'select', async () => { calls++; throw error; });
  const seen = [];
  t.mock.method(console, 'error', (m) => seen.push(m));
  await collectFromCrux(dumper, quiet);
  await collectFromCrux(dumper, quiet);
  assert.equal(calls, 2);
  assert.match(seen[0], /ENOTFOUND/);
  assert.doesNotMatch(seen[0], /crux\.sql/);
  error = new Error('supabase GET /crux_uploads -> 404: PGRST205');
  t.mock.timers.enable({ apis: ['Date'], now: 1_000 });
  await collectFromCrux(dumper, quiet);
  await collectFromCrux(dumper, quiet);
  assert.equal(calls, 3);
  assert.match(seen.at(-1), /crux\.sql/);
  t.mock.timers.setTime(31 * 60e3);
});

test('H4: a blip or a 5xx leaves the upload to be collected later; a missing object marks it failed', async (t) => {
  let answer = async () => { throw new TypeError('fetch failed'); };
  const f = fake(t, [row(1, 'blip.pdf')], () => answer());
  await collectFromCrux(dumper, quiet);
  answer = async () => new Response('', { status: 503 });
  await collectFromCrux(dumper, quiet);
  assert.deepEqual(f.updates, []);
  answer = async () => new Response('', { status: 404 });
  await collectFromCrux(dumper, quiet);
  assert.deepEqual(f.updates, [['id=eq.1', 'failed']]);
});

test('H4: a status update that fails after the download does not make a second copy', async (t) => {
  const f = fake(t, [row(2, 'once.pdf', 'b2')]);
  let down = true;
  t.mock.method(db, 'update', async (table, qs, patch) => { if (down) throw new Error('supabase PATCH -> 503'); f.updates.push([qs, patch.status]); });
  await collectFromCrux(dumper, quiet);
  down = false;
  await collectFromCrux(dumper, quiet);
  assert.deepEqual(readdirSync(folder('once')), ['once.pdf']);
  assert.equal(f.downloads(), 1);
  assert.deepEqual(f.updates, [['id=eq.2', 'received']]);
});

test('H5: a slow run is not overlapped by the next one', async (t) => {
  const f = fake(t, [row(3, 'slow.pdf', 'b3')], () => new Promise((ok) => setTimeout(() => ok(new Response('x')), 50)));
  await Promise.all([collectFromCrux(dumper, quiet), collectFromCrux(dumper, quiet)]);
  assert.equal(f.downloads(), 1);
  assert.deepEqual(readdirSync(folder('slow')), ['slow.pdf']);
});

test('a name the scanner would skip is renamed, not lost', async (t) => {
  fake(t, [row(4, '.hidden notes.pdf', 'b4')]);
  await collectFromCrux(dumper, quiet);
  assert.ok(existsSync(join(folder('.hidden notes'), 'hidden notes.pdf')) || existsSync(join(folder('hidden notes'), 'hidden notes.pdf')));
});

test('M3: a PDF saved as " (2)" is credited, a failure is recorded, and a failed update is retried', async () => {
  const dir = join(dumper.drop, 'From Crux', 'EMM 302 waves (from Amina)');
  state.fromCrux = { [dir]: { user_id: 'u1', user_name: 'Amina', files: { 'a.jpg': 31, 'b.jpg': 32, 'c.pdf': 33 } } };
  noteMade([join(dir, 'b.jpg')], join(dir, 'EMM 302 waves (from Amina) (2).pdf'));
  const updates = [];
  const deps = { update: async (t, qs, patch) => updates.push([qs, patch.status]), select: async () => [], tell: async () => {} };
  await markPosted(join(dir, 'EMM 302 waves (from Amina) (2).pdf'), 'posted', quiet, deps);
  assert.deepEqual(updates, [['id=eq.32', 'posted']]);

  await assert.rejects(markPosted(join(dir, 'c.pdf'), 'failed', quiet, { ...deps, update: async () => { throw new Error('supabase PATCH -> 503'); } }));
  await retryMarks(quiet, deps);
  assert.deepEqual(updates.at(-1), ['id=in.(33)&status=neq.posted', 'failed']);
  assert.deepEqual(state.fromCrux[dir].files, { 'a.jpg': 31 });
});
