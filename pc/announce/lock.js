// One sender of an announcement at a time, across processes (the dashboard and announce/send.js). A named pipe that
// is closed when the work ends, or by Windows when the process does, so nothing stale is left. (lib/one-copy.js holds
// its lock until the process exits, which would keep the long-running dashboard's forever.)
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function oneAtATime(key, work) {
  const id = `engineering-hub-send-${createHash('sha1').update(key.toLowerCase()).digest('hex').slice(0, 16)}`;
  const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\${id}` : join(tmpdir(), `${id}.sock`);
  const server = createServer((socket) => socket.destroy());
  await new Promise((ok, fail) => {
    server.once('error', (e) => fail(e.code === 'EADDRINUSE' ? Object.assign(new Error('This announcement is already sending (dashboard or send.js).'), { status: 409 }) : e));
    server.listen(pipe, ok);
  });
  try { return await work(); } finally { await new Promise((ok) => server.close(ok)); }
}
