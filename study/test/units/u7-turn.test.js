// fixplan-j U7 (§2, §3.4, §3.5, §3.8): one tutor turn per POST on the server. Lock, write-ahead save, the Harness
// event stream, replay of a repeated turn id, the 6-call limit, a released lock after a failure, the relay purposes,
// Breakpoint evidence, and the router taking tutor paths before it loads the student document.
//
// Contract:
//   tutor/dist/server.js
//     runTurn({ store, chatId, input, engine, maxCalls = 6, onEvent }) -> { status: 'done'|'stopped'|'error', calls }
//     relayEngine({ user, call }) -> a pi engine whose calls go to call(purpose, body) (relayCall in production):
//       the first model call of the engine is 'answer', every later one 'step'. Build one engine per turn.
//     evidenceFrom(messages, { unit, topic }) -> [{ unit, topic, correct: boolean }]
//   server/tutor-routes.js
//     makeTutorRoutes({ store, engineFor, allowance, waitUntil }) -> handle({ method, path, body }, user) -> Response
//       engineFor({ user, session }) -> pi engine;  allowance.left(user) -> Promise<number>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STUDY = fileURLToPath(new URL('../../', import.meta.url));
const T = await import(pathToFileURL(`${STUDY}tutor/dist/server.js`).href);
const { makeTutorRoutes } = await import('../../server/tutor-routes.js');

const user = { id: 'u1', tier: 'basic' };
const now = '2026-12-02T09:00:00.000Z';

// the U2 interface over memory, with a call log
function memStore() {
  const rows = new Map();
  let n = 0;
  const log = [];
  return {
    rows, log,
    async create(uid, { kind, title, unit, topic, record }) { const id = `s${++n}`; rows.set(id, { id, uid, kind, title: title || 'Untitled session', unit, topic, record, turnIds: [], lock: null }); return { id }; },
    async list(uid) { return [...rows.values()].filter((r) => r.uid === uid).map(({ id, kind, title, unit, topic, lock }) => ({ id, kind, title, unit, topic, updatedAt: now, running: !!lock })); },
    async get(uid, id) { const r = rows.get(id); return r && r.uid === uid ? { ...structuredClone(r), running: !!r.lock } : null; },
    async save(uid, id, { record, title, turnId }) { log.push(['save', turnId]); const r = rows.get(id); r.record = structuredClone(record); if (title) r.title = title; if (turnId && !r.turnIds.includes(turnId)) r.turnIds.push(turnId); return true; },
    async remove(uid, id) { return rows.delete(id); },
    async claim(uid, id, turnId) { log.push(['claim', turnId]); const r = rows.get(id); if (!r || r.uid !== uid || r.lock) return false; r.lock = turnId; return true; },
    async release(uid, id, turnId) { log.push(['release', turnId]); const r = rows.get(id); if (r?.lock !== turnId) return false; r.lock = null; return true; },
  };
}

const sse = async (res) => (await res.text()).split('\n\n').map((b) => b.replace(/^data: /, '').trim()).filter(Boolean).map((d) => (d === '[DONE]' ? { type: '[DONE]' } : JSON.parse(d)));
function routes({ steps = [{ text: 'Hi! What do you already know about beams?' }], left = 10 } = {}) {
  const store = memStore();
  const waits = [];
  const engines = [];
  const handle = makeTutorRoutes({
    store,
    engineFor: () => { const e = T.fauxEngine(steps); engines.push(e); return e; },
    allowance: { left: async () => left },
    waitUntil: (p) => waits.push(p),
  });
  const call = (method, path, body) => handle({ method, path, body }, user);
  return { store, waits, engines, call };
}
const newSession = async (call, extra = {}) => (await (await call('POST', '/api/tutor/sessions', { kind: 'teach', title: 'Beams', unit: 'EMM 302', topic: 'Shear force', ...extra })).json()).id;
const turn = (call, sessionId, input, turnId = crypto.randomUUID()) => call('POST', '/api/tutor/turn', { sessionId, turnId, input });

test('create, list and open a session', async () => {
  const { call } = routes();
  const id = await newSession(call);
  const list = await (await call('GET', '/api/tutor/sessions')).json();
  assert.equal(list[0].id, id);
  const one = await (await call('GET', `/api/tutor/sessions/${id}`)).json();
  assert.deepEqual(one.messages, []);
  assert.equal(one.running, false);
});

test('a text turn streams the Harness events, saves the record and releases the lock', async () => {
  const { call, store } = routes();
  const id = await newSession(call);
  const res = await turn(call, id, { type: 'text', text: 'Teach me shear force' }, 'turn-1');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  const events = await sse(res);
  const types = events.map((e) => e.type);
  assert.equal(types[0], 'agent_start');
  assert.ok(types.includes('message_update'));
  assert.ok(types.includes('agent_end'));
  assert.deepEqual(types.slice(-2), ['turn-settled', '[DONE]']);
  const update = events.find((e) => e.type === 'message_update');
  assert.ok(update.message && !('assistantMessageEvent' in update), 'not the slim message_update');
  const row = store.rows.get(id);
  assert.equal(row.lock, null, 'lock still held');
  assert.deepEqual(row.turnIds, ['turn-1']);
  const roles = row.record.messages.map((m) => m.role);
  assert.deepEqual(roles, ['user', 'assistant']);
  const first = store.log.findIndex((l) => l[0] === 'save');
  const claim = store.log.findIndex((l) => l[0] === 'claim');
  assert.ok(claim < first, 'saved before the lock was taken');
  assert.ok(store.log.filter((l) => l[0] === 'save').length >= 2, 'no write-ahead save of the input');
});

test('a second turn while one runs is refused with 409', async () => {
  const { call, store } = routes();
  const id = await newSession(call);
  await store.claim('u1', id, 'someone-else');
  const res = await turn(call, id, { type: 'text', text: 'hello' });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).code, 'turn_running');
});

test('the same turn id twice runs the model once', async () => {
  const { call, engines } = routes();
  const id = await newSession(call);
  await (await turn(call, id, { type: 'text', text: 'hello' }, 'dup')).text();
  const again = await turn(call, id, { type: 'text', text: 'hello' }, 'dup');
  assert.equal(again.status, 200);
  assert.deepEqual(await again.json(), { replay: true });
  assert.equal(engines.length, 1);
});

test('no allowance left: refused before the lock or the model', async () => {
  const { call, store, engines } = routes({ left: 0 });
  const id = await newSession(call);
  const res = await turn(call, id, { type: 'text', text: 'hello' });
  assert.equal(res.status, 429);
  assert.equal(engines.length, 0);
  assert.ok(!store.log.some((l) => l[0] === 'claim'));
});

test('an answer with no question waiting is a 400', async () => {
  const { call } = routes();
  const id = await newSession(call);
  const res = await turn(call, id, { type: 'answer', toolCallId: 'nope', answer: { kind: 'choice', selected: [0] } });
  assert.equal(res.status, 400);
});

test('a turn stops after 6 model calls, says so, and keeps what it has', async () => {
  const loop = Array.from({ length: 9 }, (_, i) => ({ tool: { name: 'no_such_tool', args: { i } } }));
  const { call, store } = routes({ steps: loop });
  const id = await newSession(call);
  const events = await sse(await turn(call, id, { type: 'text', text: 'hello' }));
  assert.ok(JSON.stringify(events).includes('That step took too long'), 'no plain stop line');
  assert.equal(store.rows.get(id).lock, null);
});

test('a failing model still releases the lock and keeps the student\'s message', async () => {
  const { call, store } = routes({ steps: [{ error: 'upstream exploded' }] });
  const id = await newSession(call);
  const events = await sse(await turn(call, id, { type: 'text', text: 'Teach me torsion' }));
  assert.ok(events.some((e) => e.type === 'error' || (e.type === 'message_end' && e.message?.stopReason === 'error')));
  assert.equal(store.rows.get(id).lock, null);
  assert.equal(store.rows.get(id).record.messages[0].role, 'user');
  assert.doesNotMatch(JSON.stringify(events), /upstream exploded/, 'raw error reached the student');
});

test('runTurn returns its status and call count', async () => {
  const store = new T.MemoryChatStore({ id: 'c', title: 't', createdAt: now, updatedAt: now, messages: [] });
  const out = await T.runTurn({ store, chatId: 'c', input: { type: 'text', text: 'hi' }, engine: T.fauxEngine([{ text: 'Hello' }]), onEvent: () => {} });
  assert.deepEqual(out, { status: 'done', calls: 1 });
});

test('relayEngine: the first call is the answer, the rest are steps', async () => {
  const purposes = [];
  const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'deepseek-flash', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  const toolReply = (i) => chunk({ role: 'assistant', tool_calls: [{ index: 0, id: `c${i}`, type: 'function', function: { name: 'no_such_tool', arguments: '{}' } }] }) + chunk({}, 'tool_calls') + 'data: [DONE]\n\n';
  const textReply = chunk({ role: 'assistant', content: 'Done.' }) + chunk({}, 'stop') + 'data: [DONE]\n\n';
  const replies = [toolReply(1), toolReply(2), textReply];
  const call = async (purpose) => { purposes.push(purpose); return new Response(replies.shift(), { headers: { 'content-type': 'text/event-stream' } }); };
  const store = new T.MemoryChatStore({ id: 'c', title: 't', createdAt: now, updatedAt: now, messages: [] });
  const out = await T.runTurn({ store, chatId: 'c', input: { type: 'text', text: 'hi' }, engine: T.relayEngine({ user, call }), onEvent: () => {} });
  assert.equal(out.status, 'done');
  assert.deepEqual(purposes, ['answer', 'step', 'step']);
});

test('graded checks in a real teach record become Breakpoint attempts', () => {
  const record = JSON.parse(readFileSync(new URL('../fixtures/tutor/teach.record.json', import.meta.url), 'utf8'));
  const attempts = T.evidenceFrom(record.messages, { unit: 'EMM 302', topic: 'Shear force' });
  assert.ok(attempts.length >= 1, 'no attempts from a record with answered quizzes');
  for (const a of attempts) { assert.equal(a.unit, 'EMM 302'); assert.equal(typeof a.correct, 'boolean'); }
  assert.deepEqual(T.evidenceFrom(record.messages, {}), [], 'evidence without a unit or topic');
});

test('the router takes tutor paths before it loads the student document', () => {
  const router = readFileSync(new URL('../../api/router.js', import.meta.url), 'utf8');
  const tutor = router.indexOf('TUTOR_PATHS.test(path)');
  assert.ok(tutor > 0, 'no TUTOR_PATHS in the router');
  assert.ok(tutor < router.indexOf('withSavedDoc('), 'tutor paths come after the document load');
});

test('AGENTS.md records the structured() exception for study/tutor (D8)', () => {
  const agents = readFileSync(new URL('../../AGENTS.md', import.meta.url), 'utf8');
  assert.match(agents, /study\/tutor[\s\S]{0,200}relayCall/);
});
