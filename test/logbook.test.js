// Study Hub Milestones: the board, the morning post and the daily limits (lib/logbook.js, lib/commands.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeFetch } from './fake.js';
import { handleLogCommand, morningPost, weeklyRecap } from '../lib/logbook.js';
import { handle } from '../api/interactions.js';
import { CYCLE, addDays } from '../lib/milestones.js';

const user = { id: '11', username: 'amina' };
const command = (name) => ({ data: { name }, member: { permissions: '8', roles: [] } });
const run = async (name, o = {}) => (await (await handleLogCommand(command(name), user, null, o)).json()).data.content;
const days = (n, last) => Array.from({ length: n }, (_, k) => ({ id: k + 1, user_id: '11', day: addDays(last, -k), minutes: 10, track: 'ai' }));

test('M5: a 90-day streak shows as 90 on /board and in the Sunday recap', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-01T09:00:00+03:00') });
  fakeFetch({ tables: { log_members: [{ user_id: '11', name: 'Amina' }], log_entries: days(90, '2027-03-01') } });
  assert.match(await run('board'), /🔥 90 /);
  assert.match((await weeklyRecap('2027-03-02', { dry: true })).content, /Amina: 90 days/);
});

test('M6: the morning post fits Discord on every day of the cycle, with nothing cut off', async () => {
  for (let k = 0; k < CYCLE.days; k++) {
    const day = addDays(CYCLE.start, k);
    const { messages } = await morningPost(day, { dry: true });
    for (const m of messages) assert.ok(m.length <= 2000, `${day}: ${m.length}`);
    assert.match(messages.at(-1), /`\/today` shows just your tracks\.$/, day);
  }
});

const tables = () => ({ log_members: [], log_entries: [], log_tracks: [], log_milestones: [], community_state: [], groups: [], group_members: [] });
const channels = (path) => (path.endsWith('/channels') ? [{ id: '7', name: 'study-groups' }, { id: '6', name: 'bot-log' }] : path.endsWith('/threads') ? { id: '8' } : path.endsWith('/roles') ? [] : undefined);
const posts = (calls, path) => calls.filter((c) => c.method === 'POST' && c.path === path).length;

test('M7: /log, /suggest and /milestone own stop after their daily limit', async () => {
  const { calls, tables: t } = fakeFetch({ tables: tables(), discord: (m, path) => channels(path) });
  for (let k = 0; k < 12; k++) await run('log', { what: `did part ${k}`, track: 'ai' });
  assert.equal(t.log_entries.length, 10);
  assert.match(await run('log', { what: 'one more', track: 'ai' }), /limit/i);
  for (let k = 0; k < 7; k++) await run('suggest', { text: `idea ${k}` });
  assert.equal(posts(calls, '/channels/6/messages'), 5);
  for (let k = 0; k < 12; k++) await handleLogCommand(command('milestone'), user, 'own', { title: `Goal number ${k}` });
  assert.equal(t.log_milestones.length, 10);
});

test('M7: /group create stops at 3 threads a day, even all at once', async () => {
  const { calls } = fakeFetch({ tables: tables(), discord: (m, path) => channels(path) });
  const i = { type: 2, member: { permissions: '0', roles: [] }, data: { name: 'group', options: [{ type: 1, name: 'create', options: [{ name: 'name', value: 'Thermo' }] }] } };
  const replies = await Promise.all(Array.from({ length: 6 }, async () => (await (await handle({ ...i, member: { ...i.member, user } })).json()).data.content));
  assert.equal(posts(calls, '/channels/7/threads'), 3);
  assert.equal(replies.filter((r) => /limit/i.test(r)).length, 3);
});

test('M7: a sixth payment claim in one day is not posted', async () => {
  const claims = Array.from({ length: 5 }, (_, k) => ({ id: `${k}`, timestamp: new Date().toISOString(), content: `💰 **Payment claim** from <@11> (amina)\nM-Pesa code: \`AAAAAAAAA${k}\`` }));
  const { calls } = fakeFetch({ discord: (m) => (m === 'GET' ? claims : undefined) });
  const field = (custom_id, value) => ({ components: [{ custom_id, value }] });
  const i = { type: 5, member: { user, permissions: '0', roles: [] }, data: { custom_id: 'pay:form', components: [field('code', 'TJK4ABC12D'), field('sender', 'Amina'), field('plan', 'Gacrux')] } };
  assert.match((await (await handle(i)).json()).data.content, /limit|already/i);
  assert.equal(calls.filter((c) => c.method === 'POST').length, 0);
});
