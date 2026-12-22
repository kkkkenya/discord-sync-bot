// Start-up failures, the file index, the clean-up script's choices, and DM progress. Fakes only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { db } from '../../lib/db.js';
import { CALENDAR, CHANNELS } from '../../lib/config.js';

test('M7: a failure while starting ends the process, so the supervisor restarts it', async (t) => {
  const { exitOnFail } = await import('../src/startup.js');
  t.mock.method(console, 'error', () => {});
  const codes = [];
  await exitOnFail(async () => { throw new Error('fetch failed'); }, (c) => codes.push(c))();
  await exitOnFail(async () => {}, (c) => codes.push(c))();
  assert.deepEqual(codes, [1]);
  assert.match(readFileSync(new URL('../src/index.js', import.meta.url), 'utf8'), /ClientReady, exitOnFail\(/);
});

test('M9: a channel with more than 1000 indexed rows gets no extra rows for messages already there', async (t) => {
  const { recordLive } = await import('../src/uploader/existing.js');
  const table = Array.from({ length: 1500 }, (_, n) => ({ message_id: String(n) }));
  const inserted = [];
  t.mock.method(db, 'select', async (name, qs) => {
    const ids = qs.match(/message_id=in\.\(([^)]*)\)/)?.[1].split(',');
    return table.filter((r) => !ids || ids.includes(r.message_id)).slice(0, 1000); // PostgREST's cap
  });
  t.mock.method(db, 'insert', async (name, rows) => { inserted.push(...rows); return rows; });
  const msg = { id: '1400', guildId: 'g', content: '', author: { id: 'u' }, channel: { id: CHANNELS.library, name: 'pdf-library' },
    attachments: new Map([['a', { id: 'a', name: 'x.pdf', size: 5 }]]) };
  await recordLive({ client: { user: { id: 'bot' } } }, msg);
  assert.deepEqual(inserted, []);
});

test('M11: two different files of the same size are not offered for deletion', async () => {
  const { copyCandidates } = await import('../src/duplicates.js');
  const row = (message_id, name) => ({ message_id, name, size: 90_000 });
  const found = copyCandidates([row('10', 'CAT 1.pdf'), row('20', 'Final exam.pdf'), row('30', 'CAT_1.pdf')], () => 100, 0);
  assert.deepEqual(found.map((c) => [c.row.message_id, c.keep.message_id]), [['30', '10']]);
});

test('M10: sorted files get no new buttons; a first part of a split file can', async () => {
  const { withoutNote } = await import('../src/duplicates.js');
  const file = (id, content = '') => ({ id, content, author: { id: 'me' }, attachments: [{}], components: [] });
  const note = (id, content, extra = {}) => ({ id, content, author: { id: 'me' }, attachments: [], components: [], ...extra });
  const recent = [ // newest first, as Discord lists them
    note('90', "⚠️ note\n\n✅ Sorted into EMM 305 by <@1>", { message_reference: { message_id: '10' } }),
    note('80', '⚠️ Couldn\'t place\n🧩 Parts: 50 60\n\n✅ Sorted into EMM 305'),
    file('70', '📄 **lost.pdf**'),
    file('60', '📄 **big.pdf** · part 2 of 2'),
    file('50', '📄 **big.pdf** · part 1 of 2'),
    note('41', '⚠️ old note\n\n✅ Sorted into EMM 302 on the dashboard'),
    file('40'),
    file('30', '📄 **other.pdf** · part 2 of 3'),
    file('25', '📄 **other.pdf** · part 1 of 3'),
    file('10'),
  ];
  assert.deepEqual(withoutNote(recent, 'me').map((m) => m.id), ['70', '25']);
});

test('M13: check-ins and revision packs already sent are on disk even if the run dies midway', async (t) => {
  const { DATA } = await import('../src/data-dir.js');
  const { runExamPush, runNudges } = await import('../src/jobs/community.js');
  const { state } = await import('../src/state.js');
  const saved = () => JSON.parse(readFileSync(new URL('state.json', DATA), 'utf8'));
  t.mock.method(db, 'select', async () => []);
  const member = (id, send) => ({ id, send, displayName: id, user: { bot: false }, permissions: { has: () => false }, roles: { cache: new Map() } });
  const boom = () => { throw new Error('crashed'); };
  const ctx = (list) => ({ guild: { members: { fetch: async () => new Map(list.map((m) => [m.id, m])) } }, index: { forums: new Map() }, setup: { channels: {} }, log: () => {} });

  state.lastActive = { n1: 1, n2: 1 };
  await assert.rejects(runNudges(ctx([member('n1', async () => {}), member('n2', boom)])));
  assert.ok(saved().lastNudged.n1);

  const start = Date.parse(`${CALENDAR.exams.start}T12:00:00+03:00`);
  t.mock.timers.enable({ apis: ['Date'], now: start - CALENDAR.examPushDaysBefore * 86400_000 });
  await assert.rejects(runExamPush(ctx([member('e1', async () => {}), member('e2', boom)])));
  assert.equal(saved().examPushed[CALENDAR.exams.start].e1, true);
});

test('a Crux upload is filed under the unit the student picked, whatever its file name says', async () => {
  const { classify } = await import('../src/uploader/classify.js');
  const { PostIndex } = await import('../src/uploader/posts.js');
  const { join } = await import('node:path');
  const drop = join('H:', 'Hub Dumper', 'Drop');
  const info = await classify(join(drop, 'From Crux', 'EMM 305 EMM 302 notes (from A)', 'EMM 302 notes.pdf'), drop, 10, new PostIndex(null));
  assert.equal(info.code, 'EMM 305');
  assert.equal((await classify(join(drop, 'EMM 305 folder', 'EMM 302 notes.pdf'), drop, 10, new PostIndex(null))).code, 'EMM 302');
});

test('running setup again keeps the settings it does not ask about', async () => {
  const { otherLines } = await import('../src/env-file.js');
  assert.deepEqual(otherLines({ DISCORD_TOKEN: 'a', OLLAMA_MODEL: 'm', MAX_FILE_MB: '200' }, ['DISCORD_TOKEN=a', 'SKIP_FOLDERS=']), ['OLLAMA_MODEL=m', 'MAX_FILE_MB=200']);
});
