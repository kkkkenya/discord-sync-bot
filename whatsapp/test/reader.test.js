// The real reader and sender, run from a temp copy against a fake Baileys: nothing here touches WhatsApp or data/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = fileURLToPath(new URL('../..', import.meta.url));

// FAKE (env) says what WhatsApp does: close: a status code for the first socket; inbound: a message arrives.
const BAILEYS = `
import { EventEmitter } from 'node:events';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const FAKE = JSON.parse(process.env.FAKE || '{}');
const log = (s) => appendFileSync(process.env.FAKE_LOG, s + '\\n');
let sockets = 0;
export default function makeWASocket(config) {
  const n = ++sockets;
  log('socket ' + n + (config.msgRetryCounterCache ? ' retry-cache' : ''));
  const ev = new EventEmitter();
  let closed = false;
  const sock = {
    ev, user: { id: '1@s.whatsapp.net' },
    end: async () => { if (closed) return; closed = true; log('end ' + n); ev.emit('connection.update', { connection: 'close', lastDisconnect: {} }); },
    groupFetchAllParticipating: async () => ({ 'g@g.us': { id: 'g@g.us', subject: 'Unit group', participants: [] } }),
    sendMessage: async () => { log('sent'); return { key: { id: 'out' } }; },
  };
  setTimeout(() => {
    if (FAKE.close && n === 1) { closed = true; return ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: FAKE.close } } } }); }
    ev.emit('connection.update', { connection: 'open' });
    log('open ' + n);
    if (FAKE.inbound) ev.emit('messages.upsert', { messages: [FAKE.inbound] });
    setTimeout(() => ev.emit('connection.update', { receivedPendingNotifications: true }), 200);
  }, 50);
  return sock;
}
export const Browsers = { windows: () => [] };
export const BufferJSON = { replacer: undefined, reviver: undefined };
export const DisconnectReason = { loggedOut: 401, connectionReplaced: 440, restartRequired: 515 };
export const downloadMediaMessage = async () => Buffer.alloc(0);
export const fetchLatestWaWebVersion = async () => ({});
export const isJidGroup = (j) => j.endsWith('@g.us');
export const normalizeMessageContent = (m) => m;
export const jidNormalizedUser = (j) => j;
export const initAuthCreds = () => ({});
export const proto = {};
export const useMultiFileAuthState = async (dir) => {
  let creds = {};
  try { creds = JSON.parse(readFileSync(join(dir, 'creds.json'), 'utf8')); } catch {}
  return { state: { creds, keys: {} }, saveCreds: async () => writeFileSync(join(dir, 'creds.json'), JSON.stringify(creds)) };
};
`;

const DOC = { key: { remoteJid: 'g@g.us', id: 'm1' }, messageTimestamp: 1, message: { documentMessage: { fileName: 'notes.pdf', mimetype: 'application/pdf' } } };

function copy() {
  const root = mkdtempSync(join(tmpdir(), 'reader-'));
  writeFileSync(join(root, 'package.json'), '{"type":"module"}');
  cpSync(join(REPO, 'lib', 'one-copy.js'), join(root, 'lib', 'one-copy.js'));
  cpSync(join(REPO, 'whatsapp', 'src'), join(root, 'whatsapp', 'src'), { recursive: true });
  const fake = (name, code) => {
    const dir = join(root, 'whatsapp', 'node_modules', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), '{"type":"module","main":"index.js"}');
    writeFileSync(join(dir, 'index.js'), code);
  };
  fake('baileys', BAILEYS);
  fake('pino', 'export default () => ({});');
  fake('qrcode', 'export default { toDataURL: async () => "" };');
  fake('qrcode-terminal', 'export default { generate() {} };');
  const data = join(root, 'whatsapp', 'data');
  mkdirSync(join(data, 'auth'), { recursive: true });
  writeFileSync(join(data, 'auth', 'creds.json'), JSON.stringify({ me: { id: '1@s.whatsapp.net' }, account: {}, registered: false }));
  return { root, data, log: join(root, 'fake.log') };
}

function run(c, script, args, fake, { supervised = false } = {}) {
  const guard = pathToFileURL(join(REPO, 'ops', 'child-guard.js')).href;
  const child = spawn(process.execPath, [...(supervised ? ['--import', guard] : []), join(c.root, 'whatsapp', 'src', script), ...args], {
    env: { ...process.env, FAKE: JSON.stringify(fake), FAKE_LOG: c.log, SUPERVISED: supervised ? '1' : '' }, stdio: ['pipe', 'ignore', 'pipe'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const done = once(child, 'exit').then(([code]) => ({ code, err }));
  const timer = setTimeout(() => child.kill('SIGKILL'), 20000);
  child.on('exit', () => clearTimeout(timer));
  return { child, done };
}

const logged = (c) => (existsSync(c.log) ? readFileSync(c.log, 'utf8') : '');
async function until(cond) { for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 50)); assert.ok(cond(), 'timed out'); }

test('401 on a QR-linked session: the login is set aside (not deleted) and the reader stops', async () => {
  const c = copy();
  const { code } = await run(c, 'index.js', ['--watch'], { close: 401 }).done;
  assert.equal(code, 1);
  assert.equal(existsSync(join(c.data, 'auth')), false);
  const aside = readdirSync(c.data).find((f) => f.startsWith('auth-loggedout-'));
  assert.ok(existsSync(join(c.data, aside, 'creds.json')));
});

test('440: the reader stops, keeps the login and does not open a second socket', async () => {
  const c = copy();
  const { code } = await run(c, 'index.js', ['--watch'], { close: 440 }).done;
  assert.equal(code, 1);
  assert.ok(existsSync(join(c.data, 'auth', 'creds.json')));
  assert.equal(logged(c).match(/socket/g).length, 1);
});

test('the supervisor closing stdin: the socket is closed first, the store is saved, exit 0', async () => {
  const c = copy();
  const r = run(c, 'index.js', ['--watch'], { close: 515, inbound: DOC }, { supervised: true });
  await until(() => logged(c).includes('open 2'));
  r.child.stdin.end();
  assert.equal((await r.done).code, 0);
  assert.match(logged(c), /socket 1 retry-cache/);
  assert.match(logged(c), /end 2/);
  assert.equal(logged(c).includes('socket 3'), false, 'no reconnect while stopping');
  assert.ok(JSON.parse(readFileSync(join(c.data, 'messages.json'), 'utf8'))['g@g.us'].m1);
});

test('a message that arrives while send.js is connected is kept for the reader', async () => {
  const c = copy();
  const sent = await run(c, 'send.js', ['--to', 'Unit group', '--text', 'hi', '--yes'], { inbound: DOC }).done;
  assert.equal(sent.code, 0, sent.err);
  const r = run(c, 'index.js', ['--watch'], {}, { supervised: true });
  await until(() => logged(c).includes('open 1\n') && existsSync(join(c.data, 'messages.json')));
  r.child.stdin.end();
  await r.done;
  assert.ok(JSON.parse(readFileSync(join(c.data, 'messages.json'), 'utf8'))['g@g.us'].m1);
  assert.deepEqual(JSON.parse(readFileSync(join(c.data, 'inbox.json'), 'utf8')), [], 'taken once');
});
