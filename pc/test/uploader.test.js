// One pass of the uploader over a temp Drop folder, with Discord and Supabase faked: nothing is posted twice after a
// failure, the #to-sort note is never lost, and huge files are not cut into hundreds of messages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { db } from '../../lib/db.js';
import { startUploader } from '../src/uploader/index.js';
import { PostIndex } from '../src/uploader/posts.js';
import { state } from '../src/state.js';

const collection = () => ({ find: () => undefined });
let nextId = 100;
// a channel that records what it's sent; fail(payload) returns an error to throw
function channel(id, fail = () => null) {
  const sent = [];
  return { id, name: id, sent, messages: { fetch: async () => collection() },
    send: async (payload) => { const e = fail(payload); if (e) throw e; sent.push(payload); return { id: String(nextId++), channelId: id }; } };
}
function setup(t, files) {
  const home = join(mkdtempSync(join(tmpdir(), 'hub-up-')), 'Hub Dumper');
  const drop = join(home, 'Drop');
  for (const [name, data] of Object.entries(files)) { const p = join(drop, name); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data); }
  process.env.DUMPER_DIR = home;
  process.env.WATCH_DIRS = '';
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  const unit = channel('unit');
  const toSort = channel('toSort');
  const index = new PostIndex(null);
  index.add(Object.assign(unit, { name: 'EMM 305 — Metrology' }), { name: 'mech-year-3' });
  const ctx = { dry: false, once: true, index, log: () => {}, guild: { id: 'g', premiumTier: 0, roles: { cache: new Map() } },
    client: { user: { id: 'bot' }, channels: { fetch: async () => toSort } } };
  const rows = [];
  const updates = [];
  t.mock.method(db, 'select', async (table, qs) => (table === 'files' && qs.startsWith('size=') ? rows.filter((r) => qs.startsWith(`size=eq.${r.size}&`)) : []));
  t.mock.method(db, 'insert', async (table, list) => { rows.push(...list); return list; });
  t.mock.method(db, 'update', async (table, qs, patch) => { updates.push([qs, patch.status]); });
  const names = (dir) => (existsSync(join(home, dir)) ? readdirSync(join(home, dir), { recursive: true }).map(String).filter((f) => /\.\w+$/.test(f)) : []);
  return { ctx, unit, toSort, rows, updates, drop, names };
}
const posted = (ch) => ch.sent.flatMap((p) => p.files?.map((f) => f.name) || []);

test('M2: a failed record does not post the file again, even once the restart scan has indexed it', async (t) => {
  const s = setup(t, { 'EMM 305 notes.pdf': 'one' });
  let fail = true;
  t.mock.method(db, 'insert', async (table, list) => {
    if (fail) { fail = false; s.rows.push({ name: list[0].name, size: list[0].size, hash: 'discord:x' }); throw new Error('supabase POST /files -> 503'); }
    s.rows.push(...list); return list;
  });
  await startUploader(s.ctx);
  await startUploader(s.ctx);
  assert.deepEqual(posted(s.unit), ['EMM 305 notes.pdf']);
  assert.equal(s.rows.at(-1).unit_code, 'EMM 305');
  assert.equal(s.names('Done').length, 1);
  assert.deepEqual(state.posting, {});
});

test('M2: when a later part fails, the retry sends only the parts still missing', async (t) => {
  const s = setup(t, { 'EMM 305 notes.zip': randomBytes(25 * 1024 * 1024) });
  let calls = 0;
  const send = s.unit.send;
  s.unit.send = async (p) => { if (++calls === 2) throw new Error('400 Bad Request'); return send(p); };
  await startUploader(s.ctx);
  await startUploader(s.ctx);
  assert.equal(posted(s.unit).length, 3);
  assert.equal(new Set(posted(s.unit)).size, 3);
});

test('M1: a #to-sort note that fails to send is sent on the retry, and the file is not posted again', async (t) => {
  const s = setup(t, { 'zzqx.bin': 'mystery' });
  let fail = true;
  const send = s.toSort.send;
  s.toSort.send = async (p) => { if (p.components && fail) { fail = false; throw new Error('400 Bad Request'); } return send(p); };
  await startUploader(s.ctx);
  await startUploader(s.ctx);
  assert.deepEqual(posted(s.toSort), ['zzqx.bin']);
  const notes = s.toSort.sent.filter((p) => p.components);
  assert.equal(notes.length, 1);
  assert.ok(notes[0].reply?.messageReference, 'the note says which file it is about');
});

test('M6 and M3: a file over MAX_FILE_MB goes to Problems unposted, and its Crux upload is marked failed', async (t) => {
  const dir = 'From Crux\\EMM 305 video (from A)';
  const s = setup(t, { [`${dir}\\EMM 305 video.pdf`]: Buffer.alloc(2 * 1024 * 1024) });
  state.fromCrux = { [join(s.drop, dir)]: { user_id: 'u', user_name: 'A', files: { 'EMM 305 video.pdf': 7 } } };
  process.env.MAX_FILE_MB = '1';
  t.after(() => delete process.env.MAX_FILE_MB);
  await startUploader(s.ctx);
  assert.deepEqual(posted(s.unit), []);
  assert.equal(s.names('Problems').length, 2);
  assert.deepEqual(s.updates, [['id=in.(7)&status=neq.posted', 'failed']]);
});

test('only Crux uploads say who shared them', async (t) => {
  const s = setup(t, { 'Notes (from Kim)\\EMM 305 a.pdf': 'aa', 'From Crux\\EMM 305 b (from Lee)\\EMM 305 b.pdf': 'bbb' });
  await startUploader(s.ctx);
  const label = (name) => s.unit.sent.find((p) => p.content.includes(name)).content;
  assert.doesNotMatch(label('EMM 305 a.pdf'), /Kim/);
  assert.match(label('EMM 305 b.pdf'), /shared by \*\*Lee\*\* via Crux/);
});
