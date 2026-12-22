// The code cell's stop timer starts once the engine has loaded, and the run can't reach the network (audit 5: H8, M8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWorker, lockDown } from '../web/src/code-run.js';

const fake = (script) => {
  const w = { terminated: false, terminate() { w.terminated = true; }, postMessage() { for (const [ms, data] of script) setTimeout(() => !w.terminated && w.onmessage({ data }), ms); } };
  return w;
};

test('a slow engine download is not reported as a loop', async () => {
  const w = fake([[60, { ready: true }], [70, { ok: true, result: { out: '1' } }]]);
  assert.deepEqual(await runWorker(w, {}, { limit: 30, loadLimit: 500 }), { out: '1' });
});

test('code that keeps running after the engine is ready is stopped', async () => {
  const w = fake([[5, { ready: true }]]);
  assert.deepEqual(await runWorker(w, {}, { limit: 20, loadLimit: 500 }), { stopped: true });
  assert.equal(w.terminated, true);
});

test('an engine that never arrives says so', async () => {
  const r = await runWorker(fake([]), {}, { limit: 500, loadLimit: 20 });
  assert.match(r.error.message, /didn't download/);
});

test('lockDown removes the ways to reach the network, also from the prototype', () => {
  const proto = { fetch() {}, importScripts() {} };
  const scope = Object.assign(Object.create(proto), { XMLHttpRequest: class {}, WebSocket: class {}, Worker: class {}, postMessage() {} });
  lockDown(scope);
  for (const name of ['fetch', 'importScripts', 'XMLHttpRequest', 'WebSocket', 'Worker']) assert.equal(scope[name], undefined, name);
  assert.equal(proto.fetch, undefined);
  assert.equal(typeof scope.postMessage, 'function');
});
