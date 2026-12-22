// Offline queue, sign-out and the tutor's waiting messages (audit 5: H1, H2, M1, M2, M3, L4).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  key: (i) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};
const events = [];
globalThis.window = Object.assign(new EventTarget(), {});
window.addEventListener('crux-outbox-note', (e) => events.push(e.detail));

const { api, flushOutbox, outbox, editQueued } = await import('../web/src/api.js');
const { claimDevice, clearStudent } = await import('../web/src/device.js');
const { readWait, saveWait, outcome } = await import('../web/src/session/wait.js');

const reply = (status, body = {}) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const offline = async () => { throw new TypeError('Failed to fetch'); };
const queue = async (path = 'stickies', body = { text: 'a' }) => { globalThis.fetch = offline; return api('POST', path, body); };
beforeEach(() => { store.clear(); events.length = 0; });

test('a saved change stays on 401, 403, 409, 429 and 5xx, and the student is told', async () => {
  for (const status of [401, 403, 409, 429, 500, 503]) {
    store.clear(); events.length = 0;
    await queue();
    globalThis.fetch = reply(status, { error: 'no' });
    assert.equal(await flushOutbox(), 0);
    assert.equal(outbox().length, 1, `kept on ${status}`);
    assert.equal(events.length, 1, `told on ${status}`);
  }
});

test('an HTML error page keeps the change too', async () => {
  await queue();
  globalThis.fetch = reply(502, '<html>bad gateway</html>');
  await flushOutbox();
  assert.equal(outbox().length, 1);
});

test('a definite refusal drops only that change and says so', async () => {
  await queue(); await queue('marks', { id: 'new-1' });
  let n = 0;
  globalThis.fetch = async (...a) => (n++ === 0 ? reply(400, { error: 'Write something first.' })(...a) : reply(200)(...a));
  assert.equal(await flushOutbox(), 1);
  assert.equal(outbox().length, 0);
  assert.match(events[0], /Write something first/);
});

test('AI calls are never queued', async () => {
  globalThis.fetch = offline;
  await assert.rejects(api('POST', 'materials/make', {}), /Couldn't reach Crux/);
  await assert.rejects(api('POST', 'topics/suggest', {}), /Couldn't reach Crux/);
  assert.equal(outbox().length, 0);
  assert.deepEqual(await api('PATCH', 'topics/t1', {}), { queued: true });
});

test('a server error that is not JSON keeps its status and is not treated as offline', async () => {
  globalThis.fetch = reply(502, '<html>');
  await assert.rejects(api('POST', 'stickies', { text: 'a' }), (e) => e.status === 502);
  assert.equal(outbox().length, 0);
});

test('a queued change is never sent to another account', async () => {
  await claimDevice('alice');
  await queue();
  await claimDevice('bob');
  let sent = 0;
  globalThis.fetch = async (...a) => { sent++; return reply(200)(...a); };
  await flushOutbox();
  assert.equal(sent, 0);
  assert.equal(outbox().length, 0, 'bob does not see it');
  await claimDevice('alice');
  assert.equal(outbox().length, 1, 'alice still has it');
});

test('signing out removes the student data and keeps how the device looks', async () => {
  await claimDevice('alice');
  await queue();
  for (const k of ['crux-inbox', 'crux-file-links', 'crux-open-files', 'crux-sync-at', 'crux-focus', 'crux-tutor-wait:s1', 'study-unit']) localStorage.setItem(k, '1');
  localStorage.setItem('crux-theme', 'dark');
  await clearStudent();
  assert.deepEqual([...store.keys()], ['crux-theme']);
});

test('an edit or delete of a note still waiting to be sent changes what will be sent', async () => {
  await queue('stickies', { id: 'new-1', text: 'a' });
  assert.equal(editQueued('stickies', 'new-1', { text: 'b' }), true);
  assert.equal(outbox()[0].body.text, 'b');
  assert.equal(editQueued('stickies', 'new-1', null), true);
  assert.equal(outbox().length, 0);
  assert.equal(editQueued('stickies', 'new-9', null), false);
});

test('a waiting message keeps its turn id, and old plain-text entries still load', () => {
  localStorage.setItem('crux-tutor-wait:s1', JSON.stringify(['old', { text: 'new', turnId: 't2' }]));
  const list = readWait('s1');
  assert.equal(list[0].text, 'old');
  assert.ok(list[0].turnId);
  assert.deepEqual(list[1], { text: 'new', turnId: 't2' });
  saveWait('s1', []);
  assert.equal(localStorage.getItem('crux-tutor-wait:s1'), null);
});

test('what happens to a waiting message after a send', () => {
  assert.equal(outcome(null), 'sent');
  assert.equal(outcome({ status: 0, dropped: true }), 'sent'); // the turn carries on on the server
  for (const status of [0, 409, 500, 503]) assert.equal(outcome({ status }), 'later', String(status));
  for (const status of [401, 403, 429]) assert.equal(outcome({ status }), 'hold', String(status));
  for (const status of [400, 404, 413, 422]) assert.equal(outcome({ status }), 'refused', String(status));
});

test('an edit or delete made while a new item is still on its way is applied to the saved one (M4)', async () => {
  const { tracker } = await import('../web/src/temp-ids.js');
  const t = tracker();
  t.change('new-1', { text: 'b' });
  t.change('new-1', { order: 2 });
  assert.deepEqual(t.take('new-1'), { gone: false, fields: { text: 'b', order: 2 } });
  assert.equal(t.take('new-1'), null);
  t.remove('new-2');
  assert.equal(t.take('new-2').gone, true);
});

test('the sign-out warning counts changes and tutor messages that have not been sent', async () => {
  const { unsent } = await import('../web/src/device.js');
  await claimDevice('alice');
  assert.equal(unsent(), 0);
  await queue();
  saveWait('s1', [{ text: 'a', turnId: 't1' }, { text: 'b', turnId: 't2' }]);
  assert.equal(unsent(), 3);
});
