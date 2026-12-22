// A hung connection must not hold a run for ever: every request has a time limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { latestNews } from '../src/feeds.js';
import { ask } from '../src/gemini.js';
import { discord, load } from '../src/rest.js';

test('feeds, Discord, Supabase and Gemini requests all carry a timeout', async (t) => {
  const signals = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    signals.push([String(url), Boolean(init.signal)]);
    return Response.json(String(url).includes('googleapis') ? { candidates: [{ content: { parts: [{ text: 'ok' }] } }] } : []);
  });
  await latestNews();
  await discord('GET', '/users/@me');
  process.env.SUPABASE_URL = 'http://supabase.test';
  await load('done', {});
  await ask([{ role: 'user', text: 'hi' }]);
  assert.ok(signals.length >= 4);
  assert.deepEqual(signals.filter(([, has]) => !has), []);
});
