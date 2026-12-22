// The auth store: same files as Baileys' own, but written atomically and waitable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BufferJSON, useMultiFileAuthState } from 'baileys';
import { flushAuth, retryCache, useAtomicAuthState } from '../src/auth.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'auth-'));

test('same files and contents as Baileys, both ways', async () => {
  const dir = tmp();
  const theirs = await useMultiFileAuthState(dir);
  await theirs.saveCreds();
  await theirs.state.keys.set({ session: { '254:1.0': Buffer.from([1, 2, 3]) } });
  const ours = await useAtomicAuthState(dir);
  assert.deepEqual(ours.state.creds, (await useMultiFileAuthState(dir)).state.creds);
  assert.deepEqual((await ours.state.keys.get('session', ['254:1.0']))['254:1.0'], Buffer.from([1, 2, 3]));
  await ours.state.keys.set({ 'sender-key': { 'a/b:2': Buffer.from([9]) }, session: { '254:1.0': null } });
  await ours.saveCreds();
  const back = await useMultiFileAuthState(dir);
  assert.deepEqual((await back.state.keys.get('sender-key', ['a/b:2']))['a/b:2'], Buffer.from([9]));
  assert.equal((await back.state.keys.get('session', ['254:1.0']))['254:1.0'], null);
  assert.deepEqual(readdirSync(dir).sort(), ['creds.json', 'sender-key-a__b-2.json']);
});

test('flushAuth waits for writes that have not been awaited', async () => {
  const dir = tmp();
  const { state } = await useAtomicAuthState(dir);
  state.keys.set({ session: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`p${i}`, Buffer.alloc(20000, i)])) });
  await flushAuth({ settleMs: 20 });
  for (let i = 0; i < 50; i++) JSON.parse(readFileSync(join(dir, `session-p${i}.json`), 'utf8'), BufferJSON.reviver);
});

test('a process killed while writing leaves a whole key file, old or new', async () => {
  const dir = tmp();
  const mod = new URL('../src/auth.js', import.meta.url).href;
  const code = `const { useAtomicAuthState } = await import(${JSON.stringify(mod)});
    const { state } = await useAtomicAuthState(${JSON.stringify(dir)});
    await state.keys.set({ session: { a: Buffer.alloc(3e6, 1) } });
    console.log('ready');
    for (let n = 2; ; n++) await state.keys.set({ session: { a: Buffer.alloc(3e6, n % 250) } });`;
  for (let round = 0; round < 5; round++) {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: ['ignore', 'pipe', 'inherit'] });
    await once(child.stdout, 'data');
    await new Promise((r) => setTimeout(r, 37 * round + 11));
    child.kill('SIGKILL');
    await once(child, 'exit');
    const value = JSON.parse(readFileSync(join(dir, 'session-a.json'), 'utf8'), BufferJSON.reviver);
    assert.equal(value.length, 3e6);
  }
});

test('an unreadable creds.json is an error, never silently replaced with a new login', async () => {
  const dir = tmp();
  writeFileSync(join(dir, 'creds.json'), '{"noise');
  await assert.rejects(useAtomicAuthState(dir), /creds\.json/);
  assert.equal(readFileSync(join(dir, 'creds.json'), 'utf8'), '{"noise');
});

test('the retry counter cache survives a restart and forgets after an hour', () => {
  const file = join(tmp(), 'retries.json');
  let now = 1000;
  const a = retryCache(file, { now: () => now });
  a.set('m1', 3);
  a.set('m2', 1);
  a.del('m2');
  a.save();
  const b = retryCache(file, { now: () => now });
  assert.equal(b.get('m1'), 3);
  assert.equal(b.get('m2'), undefined);
  now += 3600001;
  assert.equal(b.get('m1'), undefined);
});
