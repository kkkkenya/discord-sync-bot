// Audit H4: tutor routes run outside the student's document (as on Vercel), so the photo reader must not need it.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.CRUX_STRICT = '1';
process.env.GEMINI_API_KEY = 'x';
const { makeTutorRoutes } = await import('../server/tutor-routes.js');

test('a photo is read with the default reader, outside any request scope', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /generativelanguage\.googleapis\.com/);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ text: 'F = ma' }) }] } }] }));
  };
  try {
    const tutor = makeTutorRoutes({ store: {}, quota: { take: async () => true, giveBack: async () => {} } });
    const r = await tutor({ method: 'POST', path: '/api/tutor/read', body: { mime: 'image/jpeg', name: 'p.jpg', data: 'aGk=' } }, { id: 'u1', tier: 'basic' });
    assert.deepEqual([r.status, await r.json()], [200, { name: 'p.jpg', text: 'F = ma' }]);
  } finally { globalThis.fetch = real; }
});
