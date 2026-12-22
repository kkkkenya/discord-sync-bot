// The chat half's limits, with a fake Discord message and a faked Gemini. State goes to a temp folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

process.env.COMMUNITY_DATA_DIR = pathToFileURL(join(mkdtempSync(join(tmpdir(), 'talk-')), '/')).href;
const { onMessage } = await import('../src/talk.js');
const { today } = await import('../src/state.js');
const { MAX_REPLIES_PER_USER } = await import('../src/config.js');

const client = { user: { id: 'bot' } };
function message(user) {
  const author = { id: user, bot: false, username: user };
  const channel = { id: 'c', isThread: () => false, sendTyping: async () => {}, send: async () => {},
    messages: { fetch: async () => new Map([['1', { author, content: 'hi @bot', member: null }]]) } };
  return { author, guildId: 'g', channel, mentions: { users: new Map([['bot', true]]) }, attachments: new Map(), replies: [],
    async reply(p) { this.replies.push(p.content); } };
}
const gemini = (t) => { const asked = []; t.mock.method(globalThis, 'fetch', async (url) => { asked.push(url); return Response.json({ candidates: [{ content: { parts: [{ text: 'sure' }] } }] }); }); return asked; };

test('a burst of mentions from one person is answered once', async (t) => {
  const asked = gemini(t);
  const before = today().replies;
  await Promise.all(Array.from({ length: 10 }, () => onMessage(message('spammer'), client)));
  assert.equal(asked.length, 1);
  assert.equal(today().replies, before + 1);
});

test('one person cannot use up the whole day', async (t) => {
  const asked = gemini(t);
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  for (let i = 0; i < MAX_REPLIES_PER_USER + 5; i++) { now += 6000; await onMessage(message('keen'), client); }
  assert.equal(asked.length, MAX_REPLIES_PER_USER);
  await onMessage(message('other'), client);
  assert.equal(asked.length, MAX_REPLIES_PER_USER + 1);
});

test('the day limit holds when many people ask at once', async (t) => {
  const asked = gemini(t);
  today().replies = 299;
  await Promise.all(['a', 'b', 'c', 'd'].map((u) => onMessage(message(u), client)));
  assert.equal(asked.length, 1);
});
