// Sign-in tokens are not interchangeable (audit H1, M1): only a session cookie opens the web app. No network.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.CRUX_STRICT = '1';
process.env.CRUX_SESSION_SECRET = 'test-secret';
const { currentUser, sign } = await import('../../lib/session.js');
const { makeRouter } = await import('../api/router.js');
const { emptyDoc } = await import('../server/store.js');
const { readSession, sessionCookie, signInState, stateOk } = await import('../server/auth.js');
const { aiToken } = await import('../server/ai-relay.js');

const docs = { load: async () => ({ rev: 0, doc: emptyDoc() }), save: async () => 1 };
const router = makeRouter(docs, { db: { upsert: async () => [] }, member: async () => { throw new Error('Discord member lookup failed (400)'); } });
const me = (token) => router(new Request('https://crux.test/api/router?path=me', { headers: { cookie: `crux_session=${token}` } }));
const req = (token) => new Request('https://crux.test/', { headers: { cookie: `crux_session=${token}` } });
const exp = () => Date.now() + 60e3;

test('the sign-in state from /auth/login is not a session', async () => {
  const r = await me(signInState());
  assert.equal(r.status, 401);
  assert.equal(r.headers.get('set-cookie'), null);
});

test('a relay key is not a session, so it cannot be renewed into a 30-day cookie', async () => {
  const r = await me(aiToken({ id: '1', tier: 'basic' }).token);
  assert.equal(r.status, 401);
});

test('a token with no id, another kind or an unknown tier is refused', () => {
  assert.equal(readSession(req(sign({ tier: 'basic', exp: exp() }))), null);
  assert.equal(readSession(req(sign({ kind: 'state', id: '1', tier: 'basic', exp: exp() }))), null);
  assert.equal(readSession(req(sign({ id: '1', tier: 'gold', exp: exp() }))), null);
  assert.equal(readSession(req(sign({ id: '1', exp: exp() }))), null);
});

test('cookies from before this change (an id, no kind) and new ones stay signed in', async () => {
  const old = sign({ id: '1', name: 'A', tier: 'basic', checked: Date.now(), exp: exp() });
  assert.equal((await me(old)).status, 200);
  const fresh = sessionCookie({ id: '1', name: 'A', tier: 'vvip' }).match(/crux_session=([^;]+)/)[1];
  assert.equal(readSession(req(fresh)).kind, 'session');
  assert.equal((await me(fresh)).status, 200);
});

test('the state check takes a state and nothing else', () => {
  assert.ok(stateOk(signInState()));
  assert.ok(!stateOk(sign({ n: 'x', exp: exp() })));
  assert.ok(!stateOk(sessionCookie({ id: '1', name: 'A', tier: 'basic' }).match(/crux_session=([^;]+)/)[1]));
});

test('the dashboard only takes its own cookie, not a Crux one signed with the same secret', () => {
  const dash = (t) => currentUser(new Request('https://d.test/', { headers: { cookie: `esh_session=${t}` } }));
  assert.equal(dash(sign({ uid: '9', name: 'S', exp: exp() })).uid, '9');
  assert.equal(dash(signInState()), null);
  assert.equal(dash(aiToken({ id: '1', tier: 'basic' }).token), null);
  assert.equal(dash(sign({ id: '1', tier: 'basic', exp: exp() })), null);
});
