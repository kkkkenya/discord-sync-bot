// A daily post goes out once, even when something after the first message fails. Discord, Gemini and Supabase are faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trivia } from '../src/posts.js';
import { runDue } from '../src/run.js';
import { claim, load, release, store } from '../src/rest.js';

process.env.SUPABASE_URL = 'http://supabase.test';
const QUESTION = { question: 'q', choices: ['a', 'b', 'c', 'd'], answer: 0, explanation: 'e', discussion: 'd' };

function fakeWorld(t, { fail }) {
  const rows = new Map(), messages = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const u = String(url), method = init.method || 'GET';
    if (fail(u, method, init)) return new Response('broken', { status: 403 });
    if (u.includes('googleapis')) return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(QUESTION) }] } }] });
    if (u.startsWith('http://supabase.test')) {
      const key = decodeURIComponent(u.match(/key=eq\.([^&]+)/)?.[1] || '');
      if (method === 'GET') return Response.json(rows.has(key) ? [{ value: rows.get(key) }] : []);
      if (method === 'DELETE') { rows.delete(key); return new Response(''); }
      const [row] = JSON.parse(init.body);
      if (init.headers.Prefer.startsWith('resolution=ignore') && rows.has(row.key)) return Response.json([]);
      rows.set(row.key, row.value);
      return Response.json([row]);
    }
    if (method === 'POST' && /\/channels\/\d+\/messages$/.test(u) && !u.includes('/channels/77/')) messages.push(JSON.parse(init.body));
    if (u.endsWith('/threads')) return Response.json({ id: '77' });
    return Response.json({ id: '55' });
  });
  return { rows, messages };
}

const run = () => runDue(['trivia'], '2026-12-22', { jobs: { trivia }, claim, release, load, store, log: () => {} });

for (const [what, fail] of [
  ['the thread', (u) => u.endsWith('/threads')],
  ['a reaction', (u) => u.includes('/reactions/')],
  ['saving the trivia', (u, m, i) => m === 'POST' && String(i.body).includes('"key":"trivia"')],
  ['saving "done"', (u, m, i) => m === 'POST' && String(i.body).includes('"key":"done"')],
]) {
  test(`${what} failing after the message is up does not post it again`, async (t) => {
    const { messages } = fakeWorld(t, { fail });
    await run();
    await run();
    assert.equal(messages.length, 1);
  });
}

test('a message that never went out is tried again', async (t) => {
  let down = true;
  const { messages } = fakeWorld(t, { fail: (u) => down && u.includes('discord.com') });
  assert.equal((await run()).failed, true);
  down = false;
  assert.deepEqual((await run()).sent, ['trivia']);
  assert.equal(messages.length, 1);
});
