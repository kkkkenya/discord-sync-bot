// The dashboard's new tabs (owner, 2026-12-05): class-rep watcher, Crux metrics, adding files to the Drive Drop folder.
// Pure parts only; the routes are glue. Written before the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aggregateCrux, aggregateHub, aggregateWhatsApp, flushOutbox, repDecisions, repSummary, restartDays, uploadTarget } from '../dashboard/extra.js';

const NOW = Date.UTC(2026, 11, 5, 9, 0); // Sat 5 Dec 2026, 12:00 Nairobi

test('uploadTarget: a safe file name in Drop\\Dashboard\\<unit>, or a clear refusal', () => {
  const units = new Set(['EMM 305']);
  assert.equal(uploadTarget('G:\\Hub\\Drop', 'notes.pdf', 'EMM 305', units).path, 'G:\\Hub\\Drop\\Dashboard\\EMM 305\\notes.pdf');
  assert.equal(uploadTarget('G:\\Hub\\Drop', 'notes.pdf', '', units).path, 'G:\\Hub\\Drop\\Dashboard\\notes.pdf', 'no unit: the dumper sorts it');
  assert.equal(uploadTarget('G:\\Hub\\Drop', '..\\..\\evil.pdf', '', units).path, 'G:\\Hub\\Drop\\Dashboard\\evil.pdf', 'no climbing out of Drop');
  assert.match(uploadTarget('G:\\Hub\\Drop', 'x.exe', '', units).error, /PDF/);
  assert.match(uploadTarget('G:\\Hub\\Drop', 'x.pdf', 'ZZZ 999', units).error, /unit/);
  assert.match(uploadTarget('G:\\Hub\\Drop', '', '', units).error, /name/);
});

test('repSummary: paused, posts today, what is coming up, and the last decisions', () => {
  const state = {
    paused: false, buffer: [{}, {}], posts: { date: '2026-12-05', count: 2 },
    events: [{ kind: 'cat', unit: 'EMM 305', title: 'Metrology CAT', date: '2026-12-08', time: '9am' }, { kind: 'cat', unit: 'X', title: 'Old', date: '2026-12-01' }],
    linked: { 'EMM 305': NOW - 3600000 },
  };
  const s = repSummary(state, { pausedFile: true, log: ['2026-12-05T08:00:00Z [rep] post: cat EMM 305', 'other line'], now: NOW });
  assert.equal(s.paused, true);
  assert.equal(s.postsToday, 2);
  assert.equal(s.waiting, 2);
  assert.deepEqual(s.upcoming.map((e) => e.title), ['Metrology CAT'], 'past ones left out');
  assert.equal(s.upcoming[0].day, 'Tue 8 Dec');
  assert.deepEqual(s.log, ['2026-12-05T08:00:00Z [rep] post: cat EMM 305']);
  assert.equal(repSummary({ posts: { date: '2026-12-04', count: 3 } }, { now: NOW }).postsToday, 0, 'yesterday\'s count is not today\'s');
});

test('aggregateCrux: units studied, sessions a day, active students, files used, downloads', () => {
  const day = (d) => `2026-12-0${d}T10:00:00Z`;
  const sessions = [
    { unit: 'EMM 302', kind: 'teach', user_id: 'a', created_at: day(5) },
    { unit: 'EMM 302', kind: 'practice', user_id: 'b', created_at: day(4) },
    { unit: 'EMM 305', kind: 'teach', user_id: 'a', created_at: day(1) },
    { unit: null, kind: 'teach', user_id: 'c', created_at: '2026-10-01T10:00:00Z' },
    { unit: null, kind: 'teach', user_id: 'a', created_at: day(3) },
  ];
  const recent = [{ sources: [{ name: 'EMM302 tut 1.pdf', text: 'x' }, { name: 'My notes', text: 'y' }] }, { sources: [{ name: 'EMM302 tut 1.pdf', text: 'z' }] }, { sources: null }];
  const usage = [{ user_id: 'a', day: '2026-12-05', kind: 'download', count: 4 }, { user_id: 'b', day: '2026-12-05', kind: 'download', count: 1 }, { user_id: 'a', day: '2026-12-04', kind: 'ai', count: 7 }];
  const m = aggregateCrux({ sessions, recent, usage, now: NOW });
  assert.deepEqual(m.units[0], { unit: 'EMM 302', sessions: 2, students: 2 });
  assert.equal(m.units.find((u) => u.unit === 'No unit').sessions, 1);
  assert.equal(m.students7, 2);
  assert.equal(m.students30, 2, 'the October one is older than 30 days');
  assert.equal(m.days.length, 30);
  assert.equal(m.days.at(-1).day, '2026-12-05');
  assert.equal(m.days.at(-1).sessions, 1);
  assert.equal(m.days.at(-1).downloads, 5);
  assert.deepEqual(m.files[0], { name: 'EMM302 tut 1.pdf', sessions: 2 });
  assert.equal(m.answers7, 7);
});

test('aggregateWhatsApp: files copied per group and per day shared', () => {
  const ts = Math.floor(NOW / 1000);
  const doc = (id, t = ts) => ({ key: { id }, messageTimestamp: t, message: { documentMessage: {} } });
  const store = { g1: { a: doc('a'), b: doc('b'), t: { key: { id: 't' }, message: { conversation: 'hi' } } }, g2: { c: doc('c', { low: ts - 86400, high: 0 }) } };
  const w = aggregateWhatsApp({ groups: [{ id: 'g1', name: 'Mech ', label: 'Mech' }, { id: 'g2', name: 'Aero', label: 'Aero' }, { id: 'g3', name: 'Empty', label: 'E' }], store, done: { a: 'ok', b: 2, c: 'ok' }, now: NOW });
  assert.deepEqual(w.groups.map((g) => [g.name, g.copied, g.seen]), [['Aero', 1, 1], ['Mech', 1, 2], ['Empty', 0, 0]]);
  assert.equal(w.total, 2);
  assert.equal(w.days.length, 30);
  assert.deepEqual(w.days.slice(-2).map((d) => d.n), [1, 1]);
});

test('restartDays and repDecisions read the logs', () => {
  const lines = ['2026-12-05T08:53:09.351Z start pid 1', '2026-12-05T08:53:45.557Z exit code 1 after 36s', '2026-12-04T08:00:00.000Z exit code 1 after 2s', '2026-11-01T08:00:00.000Z exit code 1 after 2s'];
  const d = restartDays(lines, NOW);
  assert.equal(d.length, 14);
  assert.deepEqual(d.slice(-2).map((x) => x.n), [1, 1]);
  const r = repDecisions(['x [rep] post: cat EMM 305', 'x [rep] self: notice ?', 'x [rep] sent to MECH ENGINEERING Communication:', 'x [rep] sent to you:', 'x [rep] skip: a']);
  assert.deepEqual(r, { post: 1, remember: 0, self: 1, hold: 0, skip: 1, sent: 1 });
});

test('aggregateHub: files per day and per unit, /log entries', () => {
  const h = aggregateHub({ files: [{ unit_code: 'EMM 305', created_at: '2026-12-05T08:00:00Z' }, { unit_code: 'EMM 305', created_at: '2026-12-04T08:00:00Z' }, { unit_code: null, created_at: '2026-12-05T08:00:00Z' }], logs: [{ user_id: 'a', day: '2026-12-05' }, { user_id: 'a', day: '2026-12-01' }], now: NOW });
  assert.deepEqual(h.units[0], { unit: 'EMM 305', n: 2 });
  assert.equal(h.units[1].unit, 'Books and general');
  assert.equal(h.files.at(-1).n, 2);
  assert.equal(h.logs.at(-1).n, 1);
  assert.equal(h.loggers, 1);
});

test('flushOutbox: waiting files move into Drop, same folders, only when Drive is there', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'outbox-'));
  const box = path.join(tmp, 'ops', 'data', 'outbox', 'Dashboard', 'EMM 305');
  fs.mkdirSync(box, { recursive: true });
  fs.writeFileSync(path.join(box, 'a.pdf'), 'x');
  const drop = path.join(tmp, 'drive', 'Drop');
  assert.equal(flushOutbox(tmp, drop), 0, 'no Drive: stays put');
  assert.ok(fs.existsSync(path.join(box, 'a.pdf')));
  fs.mkdirSync(path.join(drop, 'Dashboard', 'EMM 305'), { recursive: true });
  fs.writeFileSync(path.join(drop, 'Dashboard', 'EMM 305', 'a.pdf'), 'old');
  assert.equal(flushOutbox(tmp, drop), 1);
  assert.equal(fs.readFileSync(path.join(drop, 'Dashboard', 'EMM 305', 'a (2).pdf'), 'utf8'), 'x', 'a name clash gets (2)');
  assert.ok(!fs.existsSync(path.join(box, 'a.pdf')));
  fs.rmSync(tmp, { recursive: true, force: true });
});
