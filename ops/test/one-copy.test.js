// The "one copy at a time" lock. On 21 Dec 2026 the PC restarted, Windows gave the supervisor's old process id to a
// svchost, and every watchdog run took that for a running supervisor and quit: the bots stayed off for a day.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { claim, isHeld } from '../../lib/one-copy.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const LIB = pathToFileURL(join(ROOT, 'lib/one-copy.js')).href;
const tmpLock = () => join(mkdtempSync(join(tmpdir(), 'one-copy-')), 'a.lock');

// another process that takes the lock, says so, and stays up
async function holder(lock) {
  const code = `const { claim } = await import(${JSON.stringify(LIB)}); console.log(await claim(${JSON.stringify(lock)})); setInterval(() => {}, 1000);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const [out] = await once(child.stdout, 'data');
  return { child, got: String(out).trim() };
}

test('a lock left by a dead copy is taken, even when its process id now belongs to another program', async () => {
  const lock = tmpLock();
  writeFileSync(lock, String(process.ppid)); // alive, and not a copy of us
  assert.equal(await isHeld(lock), false);
  assert.equal(await claim(lock), true);
  assert.equal(readFileSync(lock, 'utf8'), String(process.pid));
});

test('a second copy is refused while the first runs, and allowed once the first is killed', async () => {
  const lock = tmpLock();
  const { child, got } = await holder(lock);
  assert.equal(got, 'true');
  assert.equal(await isHeld(lock), true);
  assert.equal(await claim(lock), false);
  assert.equal(readFileSync(lock, 'utf8'), String(child.pid), 'the refused copy leaves the lock file alone');
  child.kill('SIGKILL'); // no exit handlers: like a power cut
  await once(child, 'exit');
  assert.equal(await claim(lock), true);
});

test('of several copies started together, one gets the lock', async () => {
  const lock = tmpLock();
  const all = await Promise.all([1, 2, 3, 4].map(() => holder(lock)));
  for (const { child } of all) child.kill();
  assert.equal(all.filter((h) => h.got === 'true').length, 1);
});

test('the supervisor starts its bots over a stale lock whose process id is in use', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'supervise-'));
  const config = join(dir, 'bots.json');
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
  const bot = `ops/test/data/stale-${process.pid}`;
  writeFileSync(config, JSON.stringify([{ name: 'probe', dir: bot, args: ['-e', "console.log('probe is up'); setInterval(() => {}, 1000)"] }]));
  mkdirSync(join(ROOT, 'ops/data'), { recursive: true }); // not in git: a fresh clone has none
  writeFileSync(join(ROOT, 'ops/data/supervise-test.lock'), String(process.ppid));
  const child = spawn(process.execPath, [join(ROOT, 'ops/supervise.js'), '--config', config], { stdio: 'ignore' });
  const log = join(ROOT, bot, 'data/logs', `${day}.log`);
  try {
    let text = '';
    for (let i = 0; i < 100 && !text.includes('probe is up'); i++) {
      await new Promise((r) => setTimeout(r, 100));
      try { text = readFileSync(log, 'utf8'); } catch { /* not started yet */ }
    }
    assert.match(text, /probe is up/);
  } finally {
    const pid = /start pid (\d+)/.exec((() => { try { return readFileSync(log, 'utf8'); } catch { return ''; } })())?.[1];
    child.kill();
    if (pid) try { process.kill(Number(pid)); } catch { /* gone with its parent */ }
    await new Promise((r) => setTimeout(r, 300));
    rmSync(join(ROOT, bot), { recursive: true, force: true, maxRetries: 5 });
    rmSync(dir, { recursive: true, force: true });
  }
});

test('no program decides "already running" from a process id alone', () => {
  const files = ['ops/supervise.js', 'ops/switch-drive.js', 'pc/src/index.js', 'community/src/index.js', ...readdirSync(join(ROOT, 'whatsapp/src')).map((f) => `whatsapp/src/${f}`)];
  for (const f of files) assert.doesNotMatch(readFileSync(join(ROOT, f), 'utf8'), /process\.kill\(\w+, 0\)/, f);
});

// Same file as the other supervisor test on purpose: they share the test lock, so they must not run at once.
async function supervised(run) {
  const dir = mkdtempSync(join(tmpdir(), 'supervise-'));
  const config = join(dir, 'bots.json');
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
  const bot = `ops/test/data/guard-${process.pid}`;
  // a bot that tidies up before it goes, and one that knows nothing about the supervisor
  const tidy = `process.on('supervisor-gone', () => { console.log('tidied up'); process.exit(0); }); console.log('tidy pid ' + process.pid); setInterval(() => {}, 1000)`;
  const plain = `console.log('plain pid ' + process.pid); setInterval(() => {}, 1000)`;
  writeFileSync(config, JSON.stringify([{ name: 'tidy', dir: bot, args: ['-e', tidy] }, { name: 'plain', dir: bot, args: ['-e', plain] }]));
  const child = spawn(process.execPath, [join(ROOT, 'ops/supervise.js'), '--config', config], { stdio: 'ignore' });
  const text = () => { try { return readFileSync(join(ROOT, bot, 'data/logs', `${day}.log`), 'utf8'); } catch { return ''; } };
  const until = async (cond) => { for (let i = 0; i < 150 && !cond(); i++) await new Promise((r) => setTimeout(r, 100)); return cond(); };
  const pids = () => [...text().matchAll(/(?:tidy|plain) pid (\d+)/g)].map((m) => Number(m[1]));
  const alive = (pid) => { try { return process.kill(pid, 0); } catch { return false; } };
  try {
    assert.ok(await until(() => pids().length === 2), 'both bots started');
    await run({ child, text, until, pids, alive });
  } finally {
    child.kill();
    for (const pid of pids()) try { process.kill(pid); } catch { /* gone */ }
    await new Promise((r) => setTimeout(r, 300));
    rmSync(join(ROOT, bot), { recursive: true, force: true, maxRetries: 5 });
    rmSync(dir, { recursive: true, force: true });
  }
}

test('killing the supervisor leaves no bot behind', () => supervised(async ({ child, until, pids, alive }) => {
  const started = pids();
  child.kill('SIGKILL');
  assert.ok(await until(() => !started.some(alive)), 'both bots ended with it');
}));

test('a restart request lets each bot tidy up, then starts it again', () => supervised(async ({ text, until, pids, alive }) => {
  const started = pids();
  writeFileSync(join(ROOT, 'ops/data/restart-request-test'), '');
  assert.ok(await until(() => pids().length === 4), 'both started again');
  assert.match(text(), /tidied up/);
  assert.ok(!started.some(alive));
}));
