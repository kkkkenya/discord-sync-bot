// Baileys' useMultiFileAuthState, with the same file names and contents, but: every file is written to <file>.tmp and
// renamed over the old one (a killed process can't leave half a key), writes can be waited for before exit, and a
// creds.json that exists but can't be read is an error instead of a new, empty login.
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BufferJSON, initAuthCreds, proto } from 'baileys';

const queues = new Map(); // file -> the last thing queued for it, so one file is never read and written at once
let queued = 0; // counts every write and delete ever queued

function inOrder(file, job) {
  const next = (queues.get(file) || Promise.resolve()).catch(() => {}).then(job);
  queues.set(file, next);
  next.catch(() => {}).then(() => { if (queues.get(file) === next) queues.delete(file); });
  return next;
}

// Resolves once every write is on disk and none has been added for settleMs, or after timeoutMs.
export async function flushAuth({ settleMs = 500, timeoutMs = 8000 } = {}) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const before = queued;
    await Promise.allSettled([...queues.values()]);
    await new Promise((r) => setTimeout(r, settleMs));
    if (queued === before && !queues.size) return true;
  }
  return false;
}

async function writeAtomic(file, text) {
  await writeFile(`${file}.tmp`, text);
  for (let attempt = 1; ; attempt++) {
    try { return await rename(`${file}.tmp`, file); }
    catch (e) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      if (attempt === 5) return writeFile(file, text); // something (antivirus) holds it: write it the old way
      await new Promise((r) => setTimeout(r, 50 * attempt));
    }
  }
}

export async function useAtomicAuthState(folder) {
  await mkdir(folder, { recursive: true });
  const pathOf = (name) => join(folder, name.replace(/\//g, '__').replace(/:/g, '-'));
  const read = (name) => inOrder(pathOf(name), async () => JSON.parse(await readFile(pathOf(name), 'utf8'), BufferJSON.reviver));
  const write = (name, data) => { queued++; const text = JSON.stringify(data, BufferJSON.replacer); return inOrder(pathOf(name), () => writeAtomic(pathOf(name), text)); };
  const remove = (name) => { queued++; return inOrder(pathOf(name), () => unlink(pathOf(name)).catch(() => {})); };

  const creds = await read('creds.json').catch((e) => {
    if (e.code === 'ENOENT') return initAuthCreds();
    throw new Error(`can't read ${join(folder, 'creds.json')}: ${e.code || 'it is damaged'}`);
  });
  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => Object.fromEntries(await Promise.all(ids.map(async (id) => {
          let value = await read(`${type}-${id}.json`).catch(() => null);
          if (type === 'app-state-sync-key' && value) value = proto.Message.AppStateSyncKeyData.fromObject(value);
          return [id, value];
        }))),
        set: async (data) => {
          const tasks = [];
          for (const category in data) {
            for (const id in data[category]) {
              const value = data[category][id];
              tasks.push(value ? write(`${category}-${id}.json`, value) : remove(`${category}-${id}.json`));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: () => write('creds.json', creds),
  };
}

// Baileys' msgRetryCounterCache (how often each unreadable message was asked for again), kept across restarts so a
// broken session isn't retried from zero each time. Entries last an hour, as in Baileys' own cache.
export function retryCache(file, { ttlMs = 3600000, now = Date.now } = {}) {
  let map = new Map();
  try { map = new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8')))); } catch { /* none yet */ }
  let dirty = false;
  return {
    get: (key) => { const hit = map.get(key); return hit && hit.until > now() ? hit.value : undefined; },
    set: (key, value) => { map.set(key, { value, until: now() + ttlMs }); dirty = true; },
    del: (key) => { dirty = map.delete(key) || dirty; },
    flushAll: () => { map.clear(); dirty = true; },
    save: () => {
      if (!dirty) return;
      for (const [k, v] of map) if (v.until <= now()) map.delete(k);
      try { writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(map))); renameSync(`${file}.tmp`, file); dirty = false; }
      catch { /* next time */ }
    },
  };
}
