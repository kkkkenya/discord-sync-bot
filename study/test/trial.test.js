// The free trial's end: one rule (lib/trial.js) for the daily job, the session and the page.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.CRUX_STRICT = '1';
process.env.SESSION_SECRET = 'test-secret';
const { sign, verify } = await import('../../lib/session.js');
const { ROLES } = await import('../../lib/config.js');
const { trialEnd } = await import('../../lib/trial.js');
const { trialView } = await import('../tutor/src/lib/crux-trial.ts');
const { makeRouter } = await import('../api/router.js');
const { emptyDoc } = await import('../server/store.js');

const HOUR = 3600e3, DAY = 24 * HOUR;
const docs = { load: async () => ({ rev: 0, doc: emptyDoc() }), save: async () => 1 };
const cookie = (extra) => `crux_session=${sign({ kind: 'session', id: '7', name: 'Amina', tier: 'trial', checked: Date.now(), exp: Date.now() + DAY, ...extra })}`;
const me = async (session, member) => {
  const r = await makeRouter(docs, { db: { upsert: async () => [] }, member })(new Request('https://crux.test/api/router?path=me', { headers: { cookie: cookie(session) } }));
  return { body: await r.json(), set: r.headers.get('set-cookie') };
};

test('seven days from joining; members from before the trial keep their announced date; no join date is no end', () => {
  assert.equal(trialEnd('2026-12-01T09:30:00Z').toISOString(), '2026-12-08T09:30:00.000Z');
  assert.equal(trialEnd('2026-09-01T09:30:00Z').toISOString(), '2026-10-08T20:59:00.000Z');
  assert.equal(trialEnd(null), null);
  assert.equal(trialEnd('soon'), null);
});

test('a session from before this feature is looked up once, and then carries the end', async () => {
  const joined = new Date(Date.now() - 5 * DAY).toISOString();
  let asked = 0;
  const member = async () => { asked++; return { roles: [ROLES.trial], joined_at: joined }; };
  const first = await me({}, member);
  assert.equal(asked, 1);
  assert.equal(first.body.trialEnds, new Date(Date.parse(joined) + 7 * DAY).toISOString());
  const kept = verify(/crux_session=([^;]+)/.exec(first.set)[1]);
  assert.equal(kept.trialEnds, first.body.trialEnds);
  await me({ trialEnds: kept.trialEnds }, member);
  assert.equal(asked, 1);
});

test('no join date is asked for once, not on every request', async () => {
  const { set, body } = await me({}, async () => ({ roles: [ROLES.trial] }));
  assert.equal(body.trialEnds, null);
  let asked = 0;
  const kept = verify(/crux_session=([^;]+)/.exec(set)[1]);
  await me({ trialEnds: kept.trialEnds }, async () => { asked++; return null; });
  assert.equal(asked, 0);
});

test('paying members never hear about a trial', async () => {
  const { body } = await me({ tier: 'basic', trialEnds: new Date().toISOString() }, async () => { throw new Error('not asked'); });
  assert.equal('trialEnds' in body, false);
});

test('the notice: quiet until 3 days are left, by Nairobi day', () => {
  const now = Date.parse('2026-12-20T18:00:00Z'); // 21:00 in Nairobi
  const user = (ends) => ({ tier: 'trial', trialEnds: ends });
  assert.deepEqual(trialView(user('2026-12-25T09:00:00Z'), now), { days: 5, when: 'Friday 25 December', soon: false });
  assert.deepEqual(trialView(user('2026-12-23T09:00:00Z'), now), { days: 3, when: 'Wednesday 23 December', soon: true });
  assert.equal(trialView(user('2026-12-20T21:30:00Z'), now).days, 1); // after midnight in Nairobi: tomorrow
  assert.equal(trialView(user('2026-12-20T20:00:00Z'), now).days, 0);
  assert.equal(trialView(user('2026-12-19T09:00:00Z'), now).days, 0); // over, access not yet removed: still "today"
  assert.equal(trialView({ tier: 'premium', trialEnds: '2026-12-21T00:00:00Z' }, now), null);
  assert.equal(trialView({ tier: 'trial', trialEnds: null }, now), null);
});
