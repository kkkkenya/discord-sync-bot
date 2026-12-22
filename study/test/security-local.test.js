// The local server has no sign-in, so other websites must not reach it (audit M10).
import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { startServer } from './helpers.js';

test('a foreign Origin or Host is refused; this computer is let in; a bad path does not stop the server', async () => {
  const port = 5950 + Math.floor(Math.random() * 40);
  const srv = await startServer('legacy-study.json', { PORT: String(port) });
  const ask = (path, headers = {}, method = 'GET', body) => new Promise((ok, fail) => {
    const r = request({ host: '127.0.0.1', port, path, method, headers }, (res) => { res.resume(); res.on('end', () => ok(res.statusCode)); });
    r.on('error', fail);
    r.end(body);
  });
  try {
    assert.equal(await ask('/api/state'), 200);
    assert.equal(await ask('/api/state', { origin: 'http://localhost:5173' }), 200, 'the Vite dev server in front');
    assert.equal(await ask('/api/settings', { origin: 'https://evil.example', 'content-type': 'text/plain' }, 'POST', '{"stage":"one-week"}'), 403);
    assert.equal(await ask('/api/state', { origin: 'null' }), 403);
    assert.equal(await ask('/api/export', { host: 'evil.example' }), 403, 'DNS rebinding');
    assert.equal(await ask('/%'), 400);
    assert.equal(await ask('/api/state', { host: `localhost:${port}` }), 200);
  } finally { srv.stop(); }
});
