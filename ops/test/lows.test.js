import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lows-'));

const ask = (port, pathname, host) => new Promise((ok, no) => {
  http.get({ port, path: pathname, headers: { host } }, (res) => { res.resume(); res.on('end', () => ok(res.statusCode)); }).on('error', no);
});

test('metrics: refuses another host name, and a failing panel does not end the server', async () => {
  const { handler } = await import('../metrics/server.js');
  let server;
  await new Promise((ok) => { server = http.createServer((req, res) => handler(req, res, { port: server.address().port, data: async () => { throw new Error('boom'); } })).listen(0, '127.0.0.1', ok); });
  const { port } = server.address();
  try {
    assert.equal(await ask(port, '/', `evil.example:${port}`), 403);
    assert.equal(await ask(port, '/api', `localhost:${port}`), 500);
    assert.equal(await ask(port, '/', `127.0.0.1:${port}`), 200);
  } finally { server.close(); }
});

test('dashboard: ids are digits, and a handler that throws answers 500 instead of ending the process', async () => {
  const { isId, safely } = await import('../dashboard/util.js');
  assert.equal(isId('1300097451725819925'), true);
  for (const bad of [null, '', '..', '1/2', '123', 'abc']) assert.equal(isId(bad), false, String(bad));
  const out = [];
  await safely(async () => { new URL('http://['); })({}, { writeHead: (s) => out.push(s), end: () => {}, headersSent: false });
  assert.deepEqual(out, [500]);
});

test('two uploads of one name at once make two files', async () => {
  const { saveUpload } = await import('../dashboard/extra.js');
  const root = tmp();
  fs.mkdirSync(path.join(root, 'lib'));
  fs.writeFileSync(path.join(root, 'lib', 'units.json'), '[]');
  const drive = tmp();
  process.env.DUMPER_DIR = drive;
  const upload = (text) => {
    let release;
    const gate = new Promise((r) => { release = r; });
    const req = Readable.from((async function* () { await gate; yield Buffer.from(text); })());
    req.headers = {};
    return { done: saveUpload(root, req, new URLSearchParams({ name: 'notes.pdf' })), release };
  };
  const a = upload('first'), b = upload('second');
  await new Promise((r) => setTimeout(r, 100));
  a.release(); b.release();
  const saved = (await Promise.all([a.done, b.done])).map((r) => r.saved);
  assert.equal(new Set(saved).size, 2);
  assert.deepEqual(saved.map((s) => fs.readFileSync(path.join(drive, 'Drop', s), 'utf8')), ['first', 'second']);
});
