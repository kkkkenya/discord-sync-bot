// Discord gives an interaction 3 seconds: the slow ones are acknowledged first and finished afterwards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeFetch } from './fake.js';
import { handle } from '../api/interactions.js';
import { APP_ID, CHANNELS, ROLES } from '../lib/config.js';
import { APPROVED } from '../lib/plans.js';

const staff = { user: { id: '1', username: 'rep' }, permissions: String(1n << 3n), roles: [] };
const CTX = Symbol.for('@vercel/request-context');

// A Vercel request context, and a Discord that answers nothing until release() is called.
function slow(special = () => undefined) {
  const jobs = [];
  let open;
  const gate = new Promise((r) => { open = r; });
  globalThis[CTX] = { get: () => ({ waitUntil: (p) => jobs.push(p) }) };
  const fake = fakeFetch({ discord: async (m, path, body) => { await gate; return special(m, path, body); } });
  return { ...fake, finish: async () => { open(); await Promise.all(jobs); delete globalThis[CTX]; } };
}
const note = (content, custom_id) => ({ id: '900', content, components: [{ type: 1, components: [{ type: 2, custom_id }] }] });
const press = (custom_id, message, channel_id = CHANNELS.payments) => ({ type: 3, id: 'i', token: 'tok', channel_id, member: staff, data: { custom_id }, message });
const claim = note('💰 **Payment claim** from <@11> (amina)\nPlan: **Mimosa** (KES 500)', 'pay:approve:11:premium');
const edits = (calls) => calls.filter((c) => c.method === 'PATCH' && c.path === `/channels/${CHANNELS.payments}/messages/900`);

test('M2: Approve answers at once, writes the approval before any role, then grants the roles', async () => {
  const s = slow();
  const res = await (await handle(press('pay:approve:11:premium', claim))).json();
  assert.equal(res.type, 6);
  assert.equal(s.calls.filter((c) => c.method === 'PUT').length, 0);
  await s.finish();
  const written = s.calls.findIndex((c) => c.method === 'PATCH');
  assert.ok(written >= 0 && written < s.calls.findIndex((c) => c.method === 'PUT'));
  assert.equal(APPROVED.exec(edits(s.calls).at(-1).body.content)[1], 'premium');
  assert.deepEqual(s.calls.filter((c) => c.method === 'PUT').map((c) => c.path.split('/roles/')[1]), [ROLES.premium, ROLES.paid]);
});

test('M2: if the roles cannot be given, the record stays and so do the buttons', async () => {
  const s = slow((m) => (m === 'PUT' ? new Response('{}', { status: 403 }) : undefined));
  await handle(press('pay:approve:11:premium', claim));
  await s.finish();
  const last = edits(s.calls).at(-1).body;
  assert.match(last.content, APPROVED);
  assert.match(last.content, /roles/);
  assert.equal(last.components.length, 1);
});

test('M2: a second press on an already decided claim does nothing', async () => {
  const s = slow((m) => (m === 'GET' ? { content: 'x\n\n✅ **Approved premium** by <@1> on 2026-11-13', components: [] } : undefined));
  await handle(press('pay:approve:11:premium', claim));
  await s.finish();
  assert.deepEqual(s.calls.map((c) => c.method), ['GET']);
});

test('M2: Reject and Sort are also answered first', async () => {
  const s = slow();
  assert.equal((await (await handle(press('pay:reject:11', claim))).json()).type, 6);
  const file = note('⚠️ file', 'sort:start:55');
  assert.equal((await (await handle(press('sort:library:55', file, CHANNELS.toSort))).json()).type, 6);
  assert.equal(s.calls.filter((c) => c.method === 'POST').length, 0);
  await s.finish();
  assert.ok(s.calls.some((c) => c.method === 'POST' && c.path === `/channels/${CHANNELS.library}/messages`));
});

test('M2: /group create answers at once and fills in the reply afterwards', async () => {
  const s = slow((m, path) => (path.endsWith('/channels') ? [{ id: '7', name: 'study-groups' }] : path.endsWith('/threads') ? { id: '8' } : undefined));
  const i = { type: 2, id: 'i', token: 'tok', member: { user: { id: '11', username: 'a' }, permissions: '0', roles: [] },
    data: { name: 'group', options: [{ type: 1, name: 'create', options: [{ name: 'name', value: 'Thermo' }] }] } };
  const res = await (await handle(i)).json();
  assert.deepEqual(res, { type: 5, data: { flags: 64 } });
  await s.finish();
  assert.match(s.calls.find((c) => c.path === `/webhooks/${APP_ID}/tok/messages/@original`).body.content, /Created/);
  assert.equal(s.tables.groups.length, 1);
});
