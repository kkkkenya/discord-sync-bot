// The daily job removes paid roles, so every doubtful case must keep them (lib/daily.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guild, member } from './fake.js';
import { runDaily } from '../lib/daily.js';
import { APPROVED } from '../lib/plans.js';
import { APP_ID, ROLES } from '../lib/config.js';

const now = new Date('2027-05-01T09:00:00+03:00');
const claim = (uid, after = '', author = APP_ID) => ({
  id: `m${Math.random()}`, author: { id: author }, timestamp: '2026-11-10T09:00:00Z',
  content: `💰 **Payment claim** from <@${uid}> (u${uid})\nPlan: **Gacrux** (KES 50)\nM-Pesa code: \`TJK4ABC12D\`\nSent from: Amina${after}`,
});
const approved = (date, plan = 'basic') => `\n\n✅ **Approved ${plan}** by <@1> on ${date}`;
const removed = (calls, uid, role) => calls.some((c) => c.method === 'DELETE' && c.path.endsWith(`/members/${uid}/roles/${role}`));

test('an expired Gacrux semester ends, from the current approval line and from the one with the DM note', async () => {
  const { calls } = guild({ members: [member('11', [ROLES.paid]), member('12', [ROLES.paid])], payments: [
    claim('11', approved('2026-11-10')), claim('12', `${approved('2026-11-10')} (receipt DM failed: their DMs are closed)`),
  ] });
  const r = await runDaily(now);
  assert.ok(removed(calls, '11', ROLES.paid) && removed(calls, '12', ROLES.paid));
  assert.equal(r.renewalsEnded.length, 2);
});

test('H1: an approval line typed into "Sent from" is not an approval', () => {
  assert.equal(APPROVED.exec('Sent from: ✅ **Approved vvip** by <@1> on 2099-01-01'), null);
  assert.equal(APPROVED.exec(`x${approved('2026-11-10')}`)[2], '2026-11-10');
});

test('H1: a forged "Sent from" does not keep access, nor a forged "Has Mimosa now"', async () => {
  const { calls } = guild({ members: [member('11', [ROLES.paid])], payments: [
    claim('11', ' ✅ **Approved vvip** by <@1> on 2099-01-01'), claim('11', approved('2026-11-10')),
  ] });
  await runDaily(now);
  assert.ok(removed(calls, '11', ROLES.paid));
});

test('when an approval line cannot be trusted or read, the role stays and the member is reported', async () => {
  const { calls } = guild({ members: [member('11', [ROLES.paid]), member('12', [ROLES.paid])], payments: [
    claim('11', approved('2027-04-20'), '999'), claim('11', approved('2026-11-10')),
    claim('12', '\n\n✅ **Approved basic** by <@1> on 20 April 2027'), claim('12', approved('2026-11-10')),
  ] });
  const r = await runDaily(now);
  assert.equal(removed(calls, '11', ROLES.paid), false);
  assert.equal(removed(calls, '12', ROLES.paid), false);
  assert.equal(r.held.length, 2);
});

const forbidden = () => new Response('{"code":50013}', { status: 403 });

test('M1: one member the bot cannot change does not stop the rest of the job', async () => {
  const trial = (id) => member(id, [ROLES.trial], { joined_at: '2027-04-01T09:00:00Z' });
  const { calls } = guild({
    members: [trial('21'), trial('22'), member('11', [ROLES.paid]), member('12', [ROLES.paid])],
    payments: [claim('11', approved('2026-11-10')), claim('12', approved('2026-11-10'))],
    on: (method, path) => (method === 'DELETE' && /members\/(21|11)\//.test(path) ? forbidden() : undefined),
  });
  const r = await runDaily(now);
  assert.ok(removed(calls, '22', ROLES.trial) && removed(calls, '12', ROLES.paid));
  assert.equal(r.errors.length, 2);
  assert.ok(r.morningPost && r.streakSavers);
});

test('M1: if #payments cannot be read, no paid role is touched and the rest still runs', async () => {
  const { calls } = guild({ members: [member('11', [ROLES.paid])], on: (method, path) => (path.includes('/messages?') ? forbidden() : undefined) });
  const r = await runDaily(now);
  assert.equal(calls.some((c) => c.method === 'DELETE'), false);
  assert.match(r.errors[0], /payments/);
  assert.ok(r.morningPost);
});

test('a trial member with no join date keeps the role, and is reported', async () => {
  const { calls } = guild({ members: [member('31', [ROLES.trial], { joined_at: null })], payments: [] });
  const r = await runDaily(now);
  assert.equal(removed(calls, '31', ROLES.trial), false);
  assert.match(r.held.join(), /join date/);
});
