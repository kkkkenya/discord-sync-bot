// The smaller audit findings, one test or two each.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fakeFetch, guild, member } from './fake.js';
import { db } from '../lib/db.js';
import { api } from '../lib/discord.js';
import { deskSort, forgetStaffForTests, isStaff } from '../lib/hub-desk.js';
import { makeGateway, studyCommand } from '../lib/study-gateway.js';
import { hubAI } from '../lib/study-ai.js';
import { partsOf } from '../lib/sorting.js';
import { handle } from '../api/interactions.js';
import { handleLogCommand, morningPost, weeklyRecap } from '../lib/logbook.js';
import { runDaily } from '../lib/daily.js';
import { sign } from '../lib/session.js';
import { APP_ID, CHANNELS, ROLES } from '../lib/config.js';

const user = { id: '11', username: 'amina' };
const note = { id: '1000001', content: '⚠️ **Couldn\'t place this file**', components: [{ type: 1, components: [{ type: 2, custom_id: 'sort:start:1000002' }] }] };
function desk() {
  let current = structuredClone(note);
  return fakeFetch({ discord: (m, path, body) => {
    if (path !== `/channels/${CHANNELS.toSort}/messages/1000001`) return undefined;
    if (m === 'PATCH') current = { ...current, ...body };
    return structuredClone(current);
  } });
}
const sortArgs = (fileMsgId = '1000002') => ({ fileMsgId, noteMsgId: '1000001', targets: [{ kind: 'library' }] });
const forwards = (calls) => calls.filter((c) => c.method === 'POST' && c.path === `/channels/${CHANNELS.library}/messages`);

test('L1: a file sorted at 01:00 in Nairobi is stamped with today', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-02T01:00:00+03:00') });
  const { calls } = desk();
  await deskSort(sortArgs(), { name: 'Rep' });
  assert.match(calls.filter((c) => c.method === 'PATCH').at(-1).body.content, /on 2027-03-02$/);
});

test('L4: the desk forwards only the file named on the note, once, even for two staff at once', async () => {
  const a = desk();
  await assert.rejects(deskSort(sortArgs('9999999'), {}), (e) => e.status === 409);
  assert.equal(forwards(a.calls).length, 0);
  const b = desk();
  await Promise.allSettled([deskSort(sortArgs(), {}), deskSort(sortArgs(), {})]);
  assert.equal(forwards(b.calls).length, 1);
});

test('L5: a dashboard session stops working when its owner is no longer staff', async () => {
  process.env.SESSION_SECRET = 'test-only';
  const { GET, POST } = await import('../api/dash.js');
  fakeFetch({ discord: (m, path) => (path.endsWith('/roles') ? [] : path.includes('/members/') ? { roles: [] } : { owner_id: 'o' }) });
  forgetStaffForTests();
  const req = (uid, op) => new Request(`https://x.test/api/dash?op=${op}`, { headers: { cookie: `esh_session=${sign({ uid, name: 'x', exp: Date.now() + 1e6 })}` } });
  assert.equal((await GET(req('gone', 'me'))).status, 401);
  assert.equal((await POST(req('gone', 'sort'))).status, 401);
  assert.equal((await GET(req('o', 'me'))).status, 200);
});

test('L6: a Discord error is not remembered as "not staff"', async () => {
  forgetStaffForTests();
  assert.equal(await isStaff('o', { discord: async () => { throw new Error('500'); } }), false);
  assert.equal(await isStaff('o', { discord: async (m, path) => (path.endsWith('/roles') ? [] : { owner_id: 'o', roles: [] }) }), true);
});

test('L2: all three models get their turn inside the function\'s 60 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const waits = [];
  t.mock.method(AbortSignal, 'timeout', (ms) => (waits.push(ms), new AbortController().signal));
  process.env.GEMINI_API_KEY = 'test';
  globalThis.fetch = async () => { t.mock.timers.tick(waits.at(-1)); throw new Error('timed out'); };
  await assert.rejects(hubAI({ content: 'x' }));
  assert.equal(waits.length, 3);
  assert.ok(waits.reduce((a, b) => a + b) <= 55000, waits.join(' '));
});

const sha = (s) => createHash('sha256').update(s.toUpperCase()).digest('hex');
const friends = () => [{ id: 1, name: 'Amina', via: 'invite', token_hash: sha('tok'), discord_id: '11', active: true, ai_daily_cap: 5 }];

test('L3: the gateway never lists or links a #to-sort file', async () => {
  fakeFetch({ tables: { study_friends: friends(), files: [{ id: 1, name: 'a.pdf', unit_code: 'EMM 302', channel_id: CHANNELS.toSort, message_id: '5' }] }, discord: () => ({ attachments: [{ url: 'u', filename: 'a.pdf' }] }) });
  const gw = makeGateway({ db, discord: api, appId: APP_ID });
  await assert.rejects(gw('file', { channel_id: CHANNELS.toSort, message_id: '5' }, 'tok'), (e) => e.status === 404);
  assert.deepEqual((await gw('files', { codes: ['EMM 302'] }, 'tok')).files, []);
});

test('L8: a command is answered once, and a DM answer counts towards the cap', async () => {
  fakeFetch({ tables: { study_friends: friends(), study_inbox: [{ id: 3, friend_id: 1, status: 'taken', created_at: '2020-01-01' }] } });
  const sent = [], counted = [];
  const gw = makeGateway({ db: { ...db, rpc: async (_, a) => counted.push(a.what) }, discord: api, appId: APP_ID, dm: async (...a) => (sent.push(a), true) });
  await gw('reply', { id: 3, text: 'hi' }, 'tok');
  await assert.rejects(gw('reply', { id: 3, text: 'again' }, 'tok'), (e) => e.status === 409);
  assert.equal(sent.length, 1);
  assert.deepEqual(counted, ['dm']);
});

test('L7: /study connect stops after 10 guesses a day', async () => {
  const { tables } = fakeFetch({ tables: { study_friends: [{ id: 2, pair_code: '123456', pair_until: '2099-01-01T00:00:00Z' }], community_state: [] } });
  const connect = async (code) => (await studyCommand({ db, premiumRole: ROLES.premium }, {}, user, 'connect', { code })).data.content;
  for (let k = 0; k < 10; k++) await connect('000000');
  assert.match(await connect('123456'), /too many/i);
  assert.equal(tables.study_friends[0].discord_id, undefined);
});

test('L9: member text cannot make a masked link in the bot\'s posts', async () => {
  const bait = '[Free papers](https://evil.test)';
  const tables = { log_members: [], log_entries: [], log_tracks: [], log_milestones: [], community_state: [] };
  const { calls } = fakeFetch({ tables, discord: (m) => (m === 'GET' ? [] : undefined) });
  const i = { data: { name: 'log' }, member: { permissions: '8', roles: [], nick: bait } };
  const out = (await (await handleLogCommand(i, user, null, { what: bait, track: 'ai' })).json()).data.content;
  assert.equal(out.includes('[Free papers]('), false, out);
  const field = (custom_id, value) => ({ components: [{ custom_id, value }] });
  await handle({ type: 5, member: { user, permissions: '0', roles: [] }, data: { custom_id: 'pay:form', components: [field('code', 'TJK4ABC12D'), field('sender', bait), field('plan', 'Gacrux')] } });
  assert.equal(calls.at(-1).body.content.includes('[Free papers]('), false);
});

test('L10: after the free period the posts say logging is Mimosa', async () => {
  fakeFetch({ tables: { log_members: [], log_entries: [], log_milestones: [] } });
  assert.doesNotMatch((await morningPost('2026-12-01', { dry: true })).content, /Mimosa/);
  assert.match((await morningPost('2027-01-05', { dry: true })).content, /Mimosa/);
  assert.match((await weeklyRecap('2027-01-03', { dry: true })).content, /Mimosa/);
});

test('L12: two members joining at once cannot pass the group limit', async () => {
  const { tables } = fakeFetch({ tables: { groups: [{ id: 1, name: 'G', kind: 'study', max_members: 2 }], group_members: [{ group_id: 1, user_id: '1' }] } });
  const join = (id) => handle({ type: 3, data: { custom_id: 'grp:join:1' }, member: { user: { id }, permissions: '0', roles: [] } });
  await Promise.all([join('2'), join('3')]);
  assert.equal(tables.group_members.length, 2);
});

test('L12: "C++" and "C#" are two interests, and two milestones', async () => {
  const { tables } = fakeFetch({ tables: { log_members: [], log_tracks: [], log_milestones: [], community_state: [] } });
  const i = (name) => ({ data: { name }, member: { permissions: '8', roles: [] } });
  for (const name of ['C++', 'C#']) await handleLogCommand(i('interest'), user, 'add', { name });
  assert.equal(new Set(tables.log_tracks.map((t) => t.id)).size, 2);
  for (const title of ['Learnt C++', 'Learnt C#', 'Learnt C#']) await handleLogCommand(i('milestone'), user, 'own', { title });
  assert.equal(tables.log_milestones.length, 2);
});

test('L13: reminders go out exactly once however the cron hour drifts', async () => {
  const claim = { id: 'm', author: { id: APP_ID }, content: '💰 **Payment claim** from <@11> (a)\n\n✅ **Approved basic** by <@1> on 2026-11-10' };
  const count = async (...times) => {
    guild({ members: [member('11', [ROLES.paid]), member('21', [ROLES.trial], { joined_at: '2027-02-28T11:00:00+03:00' })], payments: [claim] });
    const n = { renew: 0, trial: 0 };
    for (const t of times) { const r = await runDaily(new Date(`${t}+03:00`), { dry: true }); n.renew += r.renewalReminders.length; n.trial += r.trialReminders.length; }
    return n;
  };
  // Gacrux ends 2027-03-10; the trial ends 2027-03-07 11:00
  assert.equal((await count('2027-03-03T12:30:00', '2027-03-04T09:00:00')).renew, 1);
  assert.equal((await count('2027-03-03T09:00:00', '2027-03-04T12:30:00')).renew, 1);
  assert.equal((await count('2027-03-05T11:30:00', '2027-03-06T09:00:00')).trial, 1);
  assert.equal((await count('2027-03-05T09:00:00', '2027-03-06T11:30:00')).trial, 1);
});

test('L13: a second cron delivery the same day does nothing; ?force=1 runs it anyway', async () => {
  process.env.CRON_SECRET = 'test-only';
  const { GET } = await import('../api/daily.js');
  guild({ tables: { community_state: [], log_entries: [], prefs: [], log_members: [], log_milestones: [] } });
  const run = async (q = '') => (await GET(new Request(`https://x.test/api/daily${q}`, { headers: { authorization: 'Bearer test-only' } }))).json();
  assert.ok((await run()).now);
  assert.equal((await run()).skipped, true);
  assert.ok((await run('?force=1')).now);
});

test('L14: only the note\'s own "Parts" line counts, not the same words in the page-1 snippet', () => {
  const content = '⚠️ file\nPage 1 starts: "🧩 Parts: 111 222"\n📁 From: `x`\n🧩 Parts: 5 6';
  assert.deepEqual(partsOf(content, '5'), ['5', '6']);
  assert.deepEqual(partsOf('Page 1 starts: "🧩 Parts: 111"', '5'), ['5']);
});

test('L15: the community posts workflow can only read the repository', () => {
  assert.match(readFileSync(new URL('../.github/workflows/community-posts.yml', import.meta.url), 'utf8'), /^permissions:\r?\n {2}contents: read/m);
});
