// Offline caching rules (audit 5: L3) and maths inside inline code (L2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { renderMarkdown } from '../web/src/md/render.js';

// what the worker does with a request: the cache key it would store the answer under, or 'not handled'
async function keyFor(path, mode = 'no-cors') {
  const handlers = {};
  const puts = [];
  const cache = { put: (k) => puts.push(typeof k === 'string' ? k : new URL(k.url).pathname), match: async () => null, addAll: async () => {} };
  runInNewContext(readFileSync(new URL('../web/public/sw.js', import.meta.url), 'utf8'), {
    URL, location: new URL('https://crux.test/sw.js?v=1'), caches: { open: async () => cache, match: async () => null, keys: async () => [] },
    fetch: async () => ({ ok: true, clone: () => ({}) }),
    self: { addEventListener: (type, fn) => { handlers[type] = fn; }, location: new URL('https://crux.test/') },
  });
  let reply;
  handlers.fetch({ request: { method: 'GET', url: `https://crux.test${path}`, mode }, respondWith: (p) => { reply = p; } });
  if (!reply) return 'not handled';
  await reply;
  await new Promise((ok) => setImmediate(ok));
  return puts[0] ?? 'not stored';
}

test('only the app page becomes the offline app page', async () => {
  assert.equal(await keyFor('/', 'navigate'), '/');
  assert.equal(await keyFor('/app', 'navigate'), '/');
  assert.equal(await keyFor('/plans-channel.png', 'navigate'), 'not handled');
  assert.equal(await keyFor('/auth/logout', 'navigate'), 'not handled');
});

test('assets and reads are kept; sign-in, downloads and file bytes are not', async () => {
  assert.equal(await keyFor('/assets/index-a.js'), '/assets/index-a.js');
  assert.equal(await keyFor('/api/state'), '/api/state');
  for (const p of ['/api/me', '/api/files/1/download', '/api/files/bytes']) assert.equal(await keyFor(p), 'not handled', p);
});

test('dollars inside inline code stay as written', () => {
  const html = renderMarkdown('Type `$x$` to write $y$.');
  assert.match(html, /<code>\$x\$<\/code>/);
  assert.match(html, /class="katex"/);
});

test('the lazy session view is given to React.lazy as a default export', () => {
  const src = readFileSync(new URL('../web/src/study/Study.jsx', import.meta.url), 'utf8');
  assert.match(src, /import\('\.\.\/session\/Session\.jsx'\)\.then\(\(m\) => \(\{ default: m\.SessionPane \}\)\)/);
});
