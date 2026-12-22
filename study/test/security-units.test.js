// Unit codes go into Storage URLs and database filters (audit M2, L3, L4, M12). Fakes only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.CRUX_STRICT = '1';
process.env.STUDY_DATA_DIR = mkdtempSync(join(tmpdir(), 'crux-units-'));
process.env.SUPABASE_URL = 'https://example.supabase.co';
const { data, emptyDoc, withDoc } = await import('../server/store.js');
const { validUnit } = await import('../server/defs.js');
const { ALL_UNITS } = await import('../server/library.js');
const { startUpload } = await import('../server/hub-uploads.js');
const { dispatch } = await import('../server/routes.js');

const EVIL = '../crux-backups/x';
const call = (method, path, body, q = '') => dispatch(method, `/api/${path}`, new URLSearchParams(q), body, { user: { id: 'u1', tier: 'trial' } });
const inDoc = (fn) => withDoc(emptyDoc(), fn);

test('every catalogue code is a valid unit code, and paths and filter syntax are not', () => {
  for (const u of ALL_UNITS) for (const c of u.codes) assert.ok(validUnit(c), c);
  for (const c of [EVIL, '..', 'EMM 302/..', 'EMM 302")', 'emm 302', '', null, 5]) assert.equal(validUnit(c), false, String(c));
});

test('M2: a unit code with a path is refused by PUT units, import and the upload link', () => inDoc(async () => {
  await assert.rejects(call('PUT', 'units', [{ code: EVIL }]), /unit code/);
  await call('POST', 'import', { doc: { units: [{ code: EVIL }, { code: 'EMM 302' }] } });
  assert.deepEqual(data.units.map((u) => u.code), ['EMM 302']);
  data.units.push({ code: EVIL }); // saved before this check existed
  await assert.rejects(startUpload({ unit: EVIL, name: 'a.pdf', size: 10 }, { id: 'u1' }, { store: async () => { throw new Error('storage called'); } }), /your units/);
  await call('PUT', 'units', [{ code: 'EMM 302' }, { code: EVIL }]); // still lets them save their list
}));

const user = (tier = 'trial', id = 'u1') => ({ user: { id, tier } });
const names = (n, tag = 'Topic') => Array.from({ length: n }, (_, i) => ({ id: `${tag}${i}`, unit: 'EMM 302', name: `${tag} ${i} ${'z'.repeat(300)}`, order: i }));
const ask = (path, body, ctx, q = '') => dispatch(body ? 'POST' : 'GET', `/api/${path}`, new URLSearchParams(q), body, ctx);

test('L3: a class list is shared only for your own catalogue unit, with names cut to size', async () => {
  const { classList, resetSharedForTests } = await import('../server/shared.js');
  resetSharedForTests();
  await inDoc(async () => {
    data.topics.push(...names(3));
    await ask('class', null, user(), 'unit=EMM 302'); // not one of their units
    assert.equal(await classList('EMM 302'), null);
    data.units.push({ code: 'QQQ 999' });
    data.topics.push(...names(3).map((t) => ({ ...t, id: `q${t.id}`, unit: 'QQQ 999' })));
    await ask('class', null, user(), 'unit=QQQ 999'); // not in the catalogue
    assert.equal(await classList('QQQ 999'), null);
    data.units.push({ code: 'EMM 302' });
    await ask('class', null, user(), 'unit=EMM 302');
    const list = await classList('EMM 302');
    assert.equal(list.topics.length, 3);
    assert.ok(list.topics.every((t) => t.name.length <= 80));
  });
});

test('M12: class hints have a daily limit, and the owner can remove one', () => inDoc(async () => {
  const { classHints, resetMoreSharedForTests } = await import('../server/shared.js');
  resetMoreSharedForTests();
  data.units.push({ code: 'EMM 302' });
  const hint = (i, ctx) => ask('class/hints', { unit: 'EMM 302', kind: 'note', text: `hint ${i}` }, ctx);
  for (let i = 0; i < 10; i++) await hint(i, user('trial', 'spam'));
  await assert.rejects(hint(11, user('trial', 'spam')), (e) => e.status === 429);
  const [first] = await classHints('EMM 302', 'x');
  await assert.rejects(ask('class/hints/remove', { id: first.id }, user('vvip')), (e) => e.status === 403);
  await ask('class/hints/remove', { id: first.id }, user('owner'));
  assert.equal((await classHints('EMM 302', 'x')).length, 9);
}));
