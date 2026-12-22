// Production quirks (audit L7, M4, L2, L10). Fakes only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.CRUX_STRICT = '1';
process.env.CRUX_SESSION_SECRET = 'test-secret';
// a data folder that can't be written to, like Vercel's: it is a file
const blocked = join(mkdtempSync(join(tmpdir(), 'crux-ro-')), 'data');
writeFileSync(blocked, '');
process.env.STUDY_DATA_DIR = blocked;
const { sign } = await import('../../lib/session.js');
const { makeRouter } = await import('../api/router.js');
const { data, emptyDoc, withDoc } = await import('../server/store.js');
const { saveUpload } = await import('../server/uploads.js');

test('L7: an internal error says nothing about the inside', async () => {
  const router = makeRouter({ load: async () => { throw new Error('supabase GET /crux_docs -> 500: secret table detail'); } }, { db: { upsert: async () => [] }, member: async () => null });
  const real = console.error;
  console.error = () => {};
  try {
    const cookie = `crux_session=${sign({ id: '1', tier: 'basic', checked: Date.now(), exp: Date.now() + 60e3 })}`;
    const r = await router(new Request('https://crux.test/api/router?path=state', { headers: { cookie } }));
    assert.equal(r.status, 500);
    assert.doesNotMatch(await r.text(), /supabase|secret/);
  } finally { console.error = real; }
});

test('M4: on the website a photo or recording is used and not written to disk', () => {
  process.env.VERCEL = '1';
  try { assert.equal(saveUpload({ mime: 'image/png', data: 'aGk=' }, 'photo'), null); } finally { delete process.env.VERCEL; }
});

test('L2: uploads started together stop at the daily number', async () => {
  const { startUpload, PER_DAY } = await import('../server/hub-uploads.js');
  const real = globalThis.fetch;
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  globalThis.fetch = async (url, o) => new Response(JSON.stringify(o?.method === 'POST' ? [{ id: 1 }] : []));
  let signed = 0;
  try {
    await withDoc(emptyDoc(), async () => {
      data.units.push({ code: 'EMM 302' });
      await Promise.allSettled(Array.from({ length: PER_DAY + 20 }, () => startUpload({ unit: 'EMM 302', name: 'a.pdf', size: 10 }, { id: 'u1', name: 'A' }, { store: async () => { signed += 1; return { url: '/x' }; } })));
    });
  } finally { globalThis.fetch = real; delete process.env.SUPABASE_URL; }
  assert.equal(signed, PER_DAY);
});

test('L10: the state has one "next", the actions', async () => {
  const { dispatch } = await import('../server/routes.js');
  await withDoc(emptyDoc(), async () => assert.ok(Array.isArray((await dispatch('GET', '/api/state', new URLSearchParams(), null, {})).next)));
});
