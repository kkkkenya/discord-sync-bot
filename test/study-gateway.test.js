// The Study Desk gateway: who gets in, and what it lets them spend (lib/study-gateway.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fakeFetch, gone } from './fake.js';
import { db } from '../lib/db.js';
import { api } from '../lib/discord.js';
import { makeGateway, studyCommand } from '../lib/study-gateway.js';
import { CHANNELS, ROLES } from '../lib/config.js';

const sha = (s) => createHash('sha256').update(s.toUpperCase()).digest('hex');
const friend = (more = {}) => ({ id: 1, name: 'Amina', via: 'invite', token_hash: sha('tok'), invite_hash: null, discord_id: '11', active: true, ai_daily_cap: 5, ...more });
function setup({ friends = [friend()], member = { roles: [] }, tables = {}, ai, dm = async () => true } = {}) {
  const fake = fakeFetch({ tables: { study_friends: friends, ...tables }, discord: (m, path) => (path.includes('/members/') ? (typeof member === 'function' ? member() : member) : undefined) });
  const usage = { ai: 0, dm: 0 };
  const fakeDb = { ...db, rpc: async (_, { what }) => ++usage[what] };
  const aiCalls = [];
  const handle = makeGateway({ db: fakeDb, discord: api, dm, appId: 'app', ai: ai || (async (b) => (aiCalls.push(b), { result: 'ok', tokens: 7 })) });
  return { ...fake, handle, aiCalls, usage };
}
const status = (n) => (e) => e.status === n;

test('M4: a lapsed Mimosa member is shut out, an invited friend and a current member are not', async () => {
  await assert.rejects(setup({ friends: [friend({ via: 'premium' })] }).handle('me', {}, 'tok'), status(401));
  await assert.rejects(setup({ friends: [friend({ via: 'premium' })], member: () => gone() }).handle('me', {}, 'tok'), status(401));
  assert.equal((await setup({ friends: [friend()] }).handle('me', {}, 'tok')).name, 'Amina');
  assert.equal((await setup({ friends: [friend({ via: 'premium' })], member: { roles: [ROLES.premium] } }).handle('me', {}, 'tok')).name, 'Amina');
});

test('M4: when Discord cannot be asked, the member keeps access', async () => {
  const { handle } = setup({ friends: [friend({ via: 'premium' })], member: () => new Response('{}', { status: 500 }) });
  assert.equal((await handle('me', {}, 'tok')).name, 'Amina');
});

test('M4: /study link does not undo the owner switching someone off', async () => {
  const { tables } = fakeFetch({ tables: { study_friends: [friend({ active: false, via: 'premium' })] } });
  await studyCommand({ db, premiumRole: ROLES.premium }, { member: { roles: [ROLES.premium] } }, { id: '11' }, 'link', {});
  assert.equal(tables.study_friends[0].active, false);
  assert.equal(tables.study_friends[0].invite_hash, null);
});

test('M3: parallel requests cannot pass the daily AI cap', async () => {
  const { handle, aiCalls } = setup({ friends: [friend({ ai_daily_cap: 1 })] });
  const results = await Promise.allSettled(Array.from({ length: 50 }, () => handle('ai', { content: 'x' }, 'tok')));
  assert.equal(aiCalls.length, 1);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
});

test('M3: oversized prompts and piles of media are refused before the AI is called', async () => {
  const { handle, aiCalls, usage } = setup();
  const photo = { mime: 'image/png', data: 'a'.repeat(1.5 * 1024 * 1024) };
  await assert.rejects(handle('ai', { content: 'x'.repeat(600000) }, 'tok'), status(413));
  await assert.rejects(handle('ai', { system: 'x'.repeat(600000) }, 'tok'), status(413));
  await assert.rejects(handle('ai', { media: [photo, photo, photo] }, 'tok'), status(413));
  assert.equal(aiCalls.length + usage.ai, 0);
});
