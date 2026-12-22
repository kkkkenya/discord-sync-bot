// One copy of a program at a time. The lock is a named pipe that Windows closes when its owner ends, however it ends
// (crash, kill, power cut), so nothing stale is left behind. The lock file only says which process has it: a process
// id on its own proves nothing, because Windows gives old ids to new programs (that kept the bots off on 21 Dec 2026).
// Node built-ins only: ops/supervise.js runs before npm install.
import { createHash } from 'node:crypto';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const pipeOf = (lock) => {
  const id = `engineering-hub-${createHash('sha1').update(resolve(lock).toLowerCase()).digest('hex').slice(0, 16)}`;
  return process.platform === 'win32' ? `\\\\.\\pipe\\${id}` : join(tmpdir(), `${id}.sock`);
};

// Is a copy running now?
export const isHeld = (lock) => new Promise((done, fail) => {
  const socket = connect(pipeOf(lock));
  socket.once('connect', () => { socket.destroy(); done(true); });
  socket.once('error', (e) => (['ENOENT', 'ECONNREFUSED'].includes(e.code) ? done(false) : e.code === 'EBUSY' ? done(true) : fail(e)));
});

// The process id in the lock file, for messages (0 when there is none).
export const holderPid = (lock) => { try { return Number(readFileSync(lock, 'utf8')) || 0; } catch { return 0; } };

// Takes the lock until this process ends. False when another copy has it.
export async function claim(lock) {
  const pipe = pipeOf(lock);
  if (process.platform !== 'win32' && !(await isHeld(lock))) try { unlinkSync(pipe); } catch { /* none left */ }
  const got = await new Promise((done, fail) => {
    const server = createServer((socket) => { socket.on('error', () => {}); socket.end(); });
    server.once('error', (e) => (e.code === 'EADDRINUSE' ? done(false) : fail(e)));
    server.listen(pipe, () => { server.unref(); done(true); });
  });
  if (!got) return false;
  writeFileSync(lock, String(process.pid));
  process.on('exit', () => { try { if (holderPid(lock) === process.pid) unlinkSync(lock); } catch { /* gone already */ } });
  return true;
}
