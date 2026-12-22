// WhatsApp reader: copies files from the WhatsApp groups you pick into Hub Dumper\Drop\WhatsApp\<group>\. The drive
// dumper (pc/) already watches Drop: it reads the unit code from the name, folder or first page, posts the file
// to that unit's post (or #to-sort), skips anything already on the server, and moves it to Done.
//
// It links as one of your WhatsApp "Linked devices" (Baileys, no browser) and only reads: it never sends, reacts
// or marks chats read, and only downloads from the groups you picked, one file at a time with a pause between.
// When it first links, your phone sends it the recent history; files in that history are copied too.
//   npm start                  log in if needed (QR), then copy new files from your groups and stop
//   npm run groups             pick the groups again
//   npm run dry-run            list what would be copied, copy nothing
//   node src/index.js --code 2547XXXXXXXX   log in with a code typed on the phone instead of a QR
//   node src/index.js --watch  keep running and copy new files as they arrive
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import makeWASocket, { Browsers, BufferJSON, DisconnectReason, downloadMediaMessage, fetchLatestWaWebVersion, isJidGroup, normalizeMessageContent } from 'baileys';
import pino from 'pino';
import { exec } from 'node:child_process';
import QRCode from 'qrcode';
import qrcode from 'qrcode-terminal';
import { destDir, fileName, freePath, parsePick, todo, wanted } from './plan.js';
import { startRep } from './rep-run.js';
import { claim, holderPid } from '../../lib/one-copy.js';
import { quiet } from './quiet.js';
import { flushAuth, retryCache, useAtomicAuthState } from './auth.js';
import { closeAction, isLinked, setAsideAuth } from './connection.js';
import { clearInbox, readInbox } from './inbox.js';

quiet();

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = join(HERE, '..', 'data');
const AUTH = join(DATA, 'auth');
const GROUPS = join(DATA, 'groups.json');
const STATE = join(DATA, 'state.json');
const STORE = join(DATA, 'messages.json');
const LOCK = join(DATA, 'run.lock');
const INBOX = join(DATA, 'inbox.json'); // what send.js received while this was off
mkdirSync(DATA, { recursive: true });

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const DRY = flag('--dry-run');
const WATCH = flag('--watch');
const REP = flag('--rep'); // the class-rep watcher (src/rep-run.js); only with --watch
const PER_RUN = Number(value('--max') || 150); // files per run, so a first run on a busy group doesn't go on for hours
const PAUSE_MS = 2000; // between downloads
const QUIET_MS = 45000; // the history sync is finished once nothing new has come in for this long
const logger = pino({ level: process.env.LOG_LEVEL || 'silent' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (p, fallback, reviver) => { try { return JSON.parse(readFileSync(p, 'utf8'), reviver); } catch { return fallback; } };
const writeJson = (p, v, replacer) => { writeFileSync(p + '.tmp', JSON.stringify(v, replacer)); renameSync(p + '.tmp', p); };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Same Drop folder the drive dumper watches (DUMPER_DIR in pc/.env, or its default).
function dropDir() {
  let env = {};
  try { env = parseEnv(readFileSync(join(HERE, '..', '..', 'pc', '.env'), 'utf8')); } catch { /* no pc/.env: use the default */ }
  return join(env.DUMPER_DIR || 'G:\\My Drive\\Hub Dumper', 'Drop');
}

// One run at a time: two would share the same WhatsApp login.
async function lock() {
  if (!await claim(LOCK)) { console.error(`Already running (process ${holderPid(LOCK)}). Close that window first.`); process.exit(1); }
}

// The file messages seen in groups, kept between runs (group jid → message id → message). Only documents and
// photos are kept, without their thumbnails: that's all a later download needs.
const store = readJson(STORE, {}, BufferJSON.reviver);
let lastNew = Date.now();
let dirty = false;
function remember(msg) {
  const jid = msg.key?.remoteJid;
  if (!jid || !isJidGroup(jid) || !msg.message) return;
  const c = normalizeMessageContent(msg.message);
  const media = c?.documentMessage || c?.imageMessage;
  if (!media) return;
  const copy = JSON.parse(JSON.stringify({ key: msg.key, messageTimestamp: msg.messageTimestamp, message: c }, BufferJSON.replacer), BufferJSON.reviver);
  delete (copy.message.documentMessage || copy.message.imageMessage).jpegThumbnail;
  (store[jid] ||= {})[msg.key.id] ||= copy;
  lastNew = Date.now();
  dirty = true;
}
const saveStore = () => { if (dirty) { writeJson(STORE, store, BufferJSON.replacer); dirty = false; } };
const retries = retryCache(join(DATA, 'retries.json'));
setInterval(() => { saveStore(); retries.save(); }, 10000).unref();

// Protobuf numbers come back as Long objects ({ low, high }) once saved and read back.
const num = (v) => (v && typeof v === 'object' ? (v.high || 0) * 2 ** 32 + (v.low >>> 0) : Number(v || 0));

// The fields plan.js needs.
function plain(msg) {
  const c = msg.message;
  const d = c.documentMessage, i = c.imageMessage;
  const m = d || i;
  return {
    id: msg.key.id, type: d ? 'document' : 'image', hasMedia: true, timestamp: num(msg.messageTimestamp),
    mimetype: m.mimetype, size: num(m.fileLength), filename: d?.fileName, caption: m.caption || '',
  };
}

async function pickGroups(sock) {
  const old = readJson(GROUPS, []);
  const all = Object.values(await sock.groupFetchAllParticipating()).sort((a, b) => (a.subject || '').localeCompare(b.subject || ''));
  if (!all.length) { console.log('No groups found on this WhatsApp account.'); return old; }
  console.log('\nYour WhatsApp groups (* = picked now; files = files seen so far):');
  all.forEach((g, i) => console.log(`${String(i + 1).padStart(3)}. ${old.some((o) => o.id === g.id) ? '*' : ' '} ${g.subject}  (${Object.keys(store[g.id] || {}).length} files)`));
  // --pick "20-23, 26": no questions; the folder is the unit code in the group's name, else the name; no photos
  const given = value('--pick');
  if (given) {
    const picked = parsePick(given, all.length).map((n) => all[n - 1]).map((g) => {
      const code = (g.subject || '').match(/\b([A-Z]{3})[\s_-]?(\d{3})\b/i);
      return { id: g.id, name: g.subject, label: code ? `${code[1].toUpperCase()} ${code[2]}` : g.subject, photos: flag('--photos') };
    });
    writeJson(GROUPS, picked);
    console.log(`
Picked: ${picked.map((g) => `${g.name} → ${g.label}`).join('; ')}`);
    return picked;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question('\nNumbers of the groups to copy files from (e.g. 1, 4, 7-9). Enter keeps the * ones: ');
    if (!answer.trim()) return old;
    const picked = [];
    for (const n of parsePick(answer, all.length)) {
      const g = all[n - 1];
      const before = old.find((o) => o.id === g.id);
      console.log(`\n${g.subject}`);
      const label = (await rl.question(`  Folder name (put the unit code here if the group is for one unit, e.g. EMM 302). Enter = "${before?.label || g.subject}": `)).trim() || before?.label || g.subject;
      const photos = /^y/i.test((await rl.question(`  Copy photos too, not just documents? y/N${before?.photos ? ' (now: yes)' : ''}: `)).trim() || (before?.photos ? 'y' : 'n'));
      picked.push({ id: g.id, name: g.subject, label, photos });
    }
    writeJson(GROUPS, picked);
    console.log(`\nSaved ${plural(picked.length, 'group')} to whatsapp/data/groups.json.`);
    return picked;
  } finally {
    rl.close();
  }
}

// WhatsApp drops files from its servers after a while (HTTP 404/410); the phone can send them again. Baileys has
// this built in, but it reads error.status, which its own Boom errors don't set, so the re-upload never happened.
async function fetchMedia(sock, msg) {
  // History-sync messages carry their keys as base64 text; the re-upload request needs bytes ("unable to
  // authenticate data" otherwise).
  const m = msg.message.documentMessage || msg.message.imageMessage;
  for (const f of ['mediaKey', 'fileSha256', 'fileEncSha256']) if (typeof m[f] === 'string') m[f] = Buffer.from(m[f], 'base64');
  try {
    return await downloadMediaMessage(msg, 'buffer', {});
  } catch (e) {
    const status = e?.output?.statusCode ?? e?.status;
    if (![404, 410].includes(status)) throw e;
    // asks your phone to upload it again; the phone has to be online, and may no longer have the file
    const fresh = await Promise.race([sock.updateMediaMessage(msg),
      sleep(45000).then(() => { throw new Error('expired, and your phone did not send it again within 45 seconds'); })]);
    const c = fresh.message.documentMessage || fresh.message.imageMessage;
    if (c?.directPath) { m.directPath = c.directPath; m.url = c.url; dirty = true; } // keep the new address
    return downloadMediaMessage(fresh, 'buffer', {});
  }
}

async function copyOne(sock, msg, item, group, drop, state) {
  const name = fileName(item, item.kind);
  if (DRY) { console.log(`  would copy ${name}`); return true; }
  // reuploadRequest: for an old file WhatsApp has dropped from its servers, ask the phone to send it again
  const data = await Promise.race([fetchMedia(sock, msg), sleep(120000).then(() => { throw new Error('no answer in 2 minutes'); })]).catch((e) => { console.error(`  couldn't download ${name}: ${e.message.slice(0, 120)}`); return null; });
  if (!data?.length) {
    const tries = (typeof state.done[item.id] === 'number' ? state.done[item.id] : 0) + 1;
    state.done[item.id] = tries >= 3 ? 'gone' : tries;
    console.log(`  ${name}: not available${tries >= 3 ? ' (3 tries: skipped from now on)' : ', tried again next run'}`);
    return false;
  }
  const dir = destDir(drop, group.label);
  mkdirSync(dir, { recursive: true });
  const dest = freePath(dir, name, existsSync);
  writeFileSync(dest + '.part', data); // the dumper skips .part files
  renameSync(dest + '.part', dest);
  state.done[item.id] = 'ok';
  console.log(`  copied ${relative(drop, dest)}`);
  return true;
}

async function copyAll(sock, groups, drop) {
  const state = readJson(STATE, { done: {} });
  let left = PER_RUN, total = 0;
  for (const g of groups) {
    const msgs = store[g.id] || {};
    const items = todo(Object.values(msgs).map(plain).map((m) => ({ ...m, kind: wanted(m, { photos: g.photos }) })).filter((m) => m.kind), { done: state.done });
    console.log(`\n${g.name} → Drop\\WhatsApp\\${g.label}: ${plural(items.length, 'new file')}`);
    for (const item of items.slice(0, Math.max(left, 0))) {
      if (await copyOne(sock, msgs[item.id], item, g, drop, state)) { total++; left--; }
      if (!DRY) { writeJson(STATE, state); await sleep(PAUSE_MS); }
    }
    if (items.length > left && left <= 0) console.log(`  The rest next run (at most ${PER_RUN} files a run).`);
  }
  console.log(`\n${DRY ? 'Dry run: nothing copied.' : `Copied ${plural(total, 'file')} to ${drop}\\WhatsApp. The drive dumper posts them within a few minutes.`}`);
  return state;
}

let started = false;
async function main(sock) {
  if (started) return;
  started = true;
  console.log('Connected. Waiting for WhatsApp to finish sending recent messages (this takes longer the first time)...');
  while (Date.now() - lastNew < QUIET_MS) await sleep(5000);
  saveStore();
  const seen = Object.values(store).reduce((n, g) => n + Object.keys(g).length, 0);
  console.log(`Seen ${plural(seen, 'file')} across ${plural(Object.keys(store).length, 'group')}.`);

  let groups = readJson(GROUPS, []);
  if (flag('--groups') || value('--pick') || !groups.length) groups = await pickGroups(sock);
  if (!groups.length) { console.log('No groups picked. Run: npm run groups'); return; }
  const drop = dropDir();
  if (!existsSync(dirname(drop))) {
    console.error(`${dirname(drop)} isn't there. Is Google Drive running?`);
    if (!WATCH) return;
    while (!existsSync(dirname(drop))) await sleep(60000); // files are still remembered meanwhile, and copied once it's back
  }
  const state = await copyAll(sock, groups, drop);

  if (WATCH && !DRY) {
    watching = { ids: new Map(groups.map((g) => [g.id, g])), drop, state };
    console.log('Watching for new files (Ctrl+C to stop).');
  }
}

// New messages: remembered always; while watching, files in your groups are copied straight away.
let watching = null;
let rep = null; // the class-rep watcher's message handler, once it runs
// A download cut off mid-stream (slow wifi) surfaces as an unhandled stream error; while watching, one lost file
// must not take the reader down. Anything else still ends the process, and the supervisor restarts it.
if (WATCH) process.on('uncaughtException', (e) => {
  const text = `${e?.message} ${e?.cause?.code || e?.code || ''}`;
  if (/terminated|ERR_HTTP2|ECONNRESET|ETIMEDOUT|socket hang up|aborted/i.test(text)) { console.error(`  network error, carrying on: ${text.slice(0, 120)}`); return; }
  console.error(e);
  shutdown(1);
});
let currentSock = null; // the newest connection: the watcher sends on it

// Stopping: close the socket, then wait until the keys are on disk. A process ended halfway through saving a key
// leaves that contact's messages unreadable ("Bad MAC").
let stopping = false;
async function shutdown(code) {
  if (stopping) return;
  stopping = true;
  setTimeout(() => process.exit(code), 9000).unref();
  try {
    await currentSock?.end(undefined);
    saveStore();
    retries.save();
    await flushAuth();
  } catch (e) { console.error(`  while stopping: ${e.message}`); }
  process.exit(code);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'supervisor-gone']) process.on(signal, () => shutdown(0));
async function onNew(sock, messages) {
  for (const raw of messages) {
    remember(raw);
    if (rep) await rep(raw).catch((e) => console.error(`  rep: ${e.message}`));
    const g = watching?.ids.get(raw.key?.remoteJid);
    const msg = g && store[g.id]?.[raw.key.id];
    if (!msg || watching.state.done[raw.key.id] === 'ok') continue;
    const item = plain(msg);
    item.kind = wanted(item, { photos: g.photos });
    if (!item.kind) continue;
    console.log(`
${g.name}:`);
    await copyOne(sock, msg, item, g, watching.drop, watching.state).catch((e) => console.error(`  failed: ${e.message}`));
    writeJson(STATE, watching.state);
  }
}

let unscanned = 0;
let repStarting = false;

// The terminal QR is too wide to scan on some screens: the same QR as a big image in the browser, which reloads
// itself every 3 seconds because WhatsApp swaps the QR every 20 seconds or so.
const QR_PAGE = join(DATA, 'qr.html');
let qrShown = false;
async function showQr(qr) {
  const img = await QRCode.toDataURL(qr, { width: 520, margin: 3 });
  writeFileSync(QR_PAGE, `<meta charset="utf-8"><meta http-equiv="refresh" content="3"><title>WhatsApp QR</title>
<body style="font:20px sans-serif;text-align:center;padding:30px">
<p>WhatsApp on your phone: Settings, Linked devices, Link a device. Then point the camera here.</p><img src="${img}"></body>`);
  if (!qrShown) { qrShown = true; exec(`start "" "${QR_PAGE}"`); }
}
async function connect() {
  if (currentSock) { // the old one is finished with, and its writes are on disk, before the login is read again
    await currentSock.end(undefined);
    await flushAuth();
  }
  if (stopping) return;
  const { state, saveCreds } = await useAtomicAuthState(AUTH);
  if (process.env.SUPERVISED && !state.creds.me) {
    // under ops/supervise.js nobody is at the screen to scan: say so once and wait, instead of opening QR pages on every restart
    console.error('WhatsApp is not linked on this PC. Double-click whatsapp\\start.bat and scan the QR; the supervisor picks it up after a restart.');
    setInterval(() => {}, 3600000);
    return;
  }
  const phone = value('--code')?.replace(/\D/g, '');
  // The WhatsApp Web version built into Baileys goes stale and WhatsApp then refuses the connection (428).
  const { version } = await fetchLatestWaWebVersion({}).catch(() => ({}));
  const sock = makeWASocket({
    auth: state, logger, ...(version ? { version } : {}),
    browser: Browsers.windows('Chrome'), // shows as Chrome on Windows under Linked devices
    syncFullHistory: true, // ask the phone for as much past history as it will share when linking
    markOnlineOnConnect: false, // so your phone keeps getting notifications while this runs
    shouldSyncHistoryMessage: () => true,
    msgRetryCounterCache: retries,
  });
  currentSock = sock;
  sock.ev.on('creds.update', () => saveCreds().catch((e) => console.error(`  couldn't save the login: ${e.message}`)));
  sock.ev.on('messaging-history.set', ({ messages }) => messages.forEach(remember));
  sock.ev.on('messages.upsert', ({ messages }) => onNew(sock, messages).catch((e) => console.error(`  message: ${e.message}`)));
  let asked = false;
  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (stopping || sock !== currentSock) return;
    if (qr && !phone) {
      console.log('\nScan this with WhatsApp on your phone: Settings → Linked devices → Link a device.');
      qrcode.generate(qr, { small: true });
      showQr(qr);
    }
    if (qr && phone && !asked) {
      asked = true;
      const code = await sock.requestPairingCode(phone);
      console.log(`\nOn your phone: WhatsApp → Linked devices → Link a device → Link with phone number instead, then type ${code}`);
    }
    if (connection === 'open') {
      unscanned = 0;
      if (qrShown) writeFileSync(QR_PAGE, '<meta charset="utf-8"><body style="font:24px sans-serif;text-align:center;padding:80px">Linked. You can close this tab.</body>');
      if (WATCH && REP && !DRY && !rep && !repStarting) { // first: the watcher shouldn't wait for the file copying
        repStarting = true; // a reconnect while it starts must not start a second one
        try { rep = await startRep(() => currentSock, { data: DATA, root: join(HERE, '..', '..') }); } catch (e) { console.error(`rep: couldn't start: ${e.message}`); }
        repStarting = false;
        if (rep) await takeInbox();
      }
      try { await main(sock); } catch (e) { console.error(e); }
      if (!WATCH || DRY) await shutdown(0);
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const next = closeAction({ code, linked: isLinked(state.creds), unscanned, watch: WATCH, started });
      unscanned = next.unscanned;
      if (next.action === 'none') return;
      if (next.action === 'loggedOut') {
        stopping = true; // nothing more is saved into the old login
        await flushAuth();
        try { console.error(`WhatsApp logged this device out. The old login is kept in ${setAsideAuth(AUTH)}. Run again to scan a new QR.`); }
        catch (e) { console.error(`WhatsApp logged this device out, and data\\auth couldn't be renamed (${e.code}). Rename it by hand, then run again.`); }
        process.exit(1);
      }
      if (next.action === 'replaced') { console.error('Another copy opened this WhatsApp login (440). Stopping this one.'); return shutdown(1); }
      if (next.action === 'noScan') { console.error('No QR scanned for a while, stopping. Double-click whatsapp\\start.bat when your phone is ready.'); return shutdown(1); }
      console.log(code === DisconnectReason.restartRequired ? 'Linked. Reconnecting...' : `Connection closed (${code || lastDisconnect?.error?.message}). Reconnecting in 10 seconds...`);
      await sleep(next.delayMs);
      start();
    }
  });
}
const start = () => connect().catch((e) => { console.error(`Couldn't connect: ${e.message}`); return shutdown(1); });

// What send.js received while this was off. Kept until the class-rep watcher has seen it too.
const missed = [];
async function takeInbox() {
  for (const m of missed.splice(0)) if (rep) await rep(m).catch((e) => console.error(`  rep: ${e.message}`));
  clearInbox(INBOX);
}

await lock();
missed.push(...readInbox(INBOX));
if (missed.length) {
  missed.forEach(remember);
  saveStore();
  if (!REP) takeInbox();
}
console.log('Connecting to WhatsApp...');
start();
