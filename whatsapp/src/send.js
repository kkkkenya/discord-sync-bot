// WhatsApp sender: sends one text message from your own WhatsApp, using the login the reader already linked
// (data/auth). Nothing is sent without --yes; without it you see the chat it found and the message.
//   node src/send.js --list [part of a name]                 your groups, with their ids
//   node src/send.js --to "EMM 312" --file msg.txt           preview only
//   node src/send.js --to "EMM 312" --file msg.txt --yes     send
//   node src/send.js --phone 2547XXXXXXXX --text "hi" --yes  a person instead of a group
// Log in first with start.bat (the reader) if data/auth is empty.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import makeWASocket, { Browsers, fetchLatestWaWebVersion } from 'baileys';
import pino from 'pino';
import { findChat, phoneJid } from './target.js';
import { claim, holderPid } from '../../lib/one-copy.js';
import { quiet } from './quiet.js';
import { flushAuth, useAtomicAuthState } from './auth.js';
import { addToInbox } from './inbox.js';

quiet();

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = join(HERE, '..', 'data');
const AUTH = join(DATA, 'auth');
const LOCK = join(DATA, 'run.lock');
const INBOX = join(DATA, 'inbox.json');

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => { console.error(msg); process.exit(1); };

const LIST = flag('--list');
const SEND = flag('--yes');
const text = value('--file') ? readFileSync(value('--file'), 'utf8').replace(/^﻿/, '').trimEnd() : value('--text');
if (!LIST && !text) fail('Nothing to send: give --file <path> or --text "...".');
if (!LIST && !value('--to') && !value('--phone')) fail('No chat: give --to "<group name or id>" or --phone <number>.');

// Same lock as the reader: two programs on one WhatsApp login knock each other off.
if (!await claim(LOCK)) fail(`The WhatsApp reader is running (process ${holderPid(LOCK)}). Close it first.`);

// Always out through here once connected: the socket is closed and the keys are on disk first ("Bad MAC" otherwise).
let sock = null, leaving = false;
async function leave(code, message) {
  if (leaving) return;
  leaving = true;
  if (message) console.error(message);
  setTimeout(() => process.exit(code), 9000).unref();
  try { await sock?.end(undefined); await flushAuth(); } catch (e) { console.error(`While closing: ${e.message}`); }
  process.exit(code);
}
setTimeout(() => leave(1, 'Gave up after 2 minutes without finishing. Nothing more will be sent.'), 120000).unref();
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, () => leave(1, 'Stopped.'));

const { state, saveCreds } = await useAtomicAuthState(AUTH);
if (!state.creds.me) fail('This PC is not linked to WhatsApp yet. Double-click whatsapp\\start.bat and scan the QR first.');
const { version } = await fetchLatestWaWebVersion({}).catch(() => ({}));
sock = makeWASocket({
  auth: state, logger: pino({ level: process.env.LOG_LEVEL || 'silent' }), ...(version ? { version } : {}),
  browser: Browsers.windows('Chrome'), // must match the reader, or WhatsApp treats it as a new device
  markOnlineOnConnect: false,
  shouldSyncHistoryMessage: () => false,
});
sock.ev.on('creds.update', () => saveCreds().catch((e) => console.error(`Couldn't save the login: ${e.message}`)));
// messages waiting on WhatsApp come to this connection, and only once: keep them for the reader
sock.ev.on('messages.upsert', ({ messages }) => addToInbox(INBOX, messages));
let caughtUp = () => {};
const offlineDone = new Promise((r) => { caughtUp = r; });

async function run() {
  const groups = Object.values(await sock.groupFetchAllParticipating())
    .map((g) => ({ id: g.id, name: g.subject || '', size: g.participants?.length || 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const show = (g) => `  ${g.name}  (${g.size} people)  ${g.id}`;

  if (LIST) {
    const want = (value('--list') || '').toLowerCase();
    const shown = groups.filter((g) => !want || want.startsWith('--') || g.name.toLowerCase().includes(want));
    console.log(`${shown.length} of your ${groups.length} groups:\n${shown.map(show).join('\n')}`);
    return;
  }

  let chat;
  if (value('--phone')) {
    const jid = phoneJid(value('--phone'));
    if (!jid) throw new Error('That phone number looks too short. Use the full number with country code, e.g. 2547XXXXXXXX.');
    const [found] = await sock.onWhatsApp(jid);
    if (!found?.exists) throw new Error(`${value('--phone')} is not on WhatsApp.`);
    chat = { id: found.jid, name: `+${jid.split('@')[0]}` };
  } else {
    const r = findChat(groups, value('--to'));
    if (!r.chat) throw new Error(`${r.error}${r.matches.length ? `\n${r.matches.map(show).join('\n')}` : ''}\nNothing sent.`);
    chat = r.chat;
  }

  console.log(`To: ${chat.name}${chat.size ? ` (${chat.size} people)` : ''}  ${chat.id}\n----\n${text}\n----`);
  if (!SEND) { console.log('Preview only. Add --yes to send it.'); return; }
  const sent = await sock.sendMessage(chat.id, { text });
  await sleep(3000); // let it leave before the connection closes
  console.log(`Sent (message id ${sent?.key?.id}).`);
}

let done = false;
sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr, receivedPendingNotifications }) => {
  if (receivedPendingNotifications) caughtUp();
  if (qr) return leave(1, 'WhatsApp wants a new QR scan: this PC was unlinked. Double-click whatsapp\\start.bat to link again.');
  if (connection === 'open' && !done) {
    done = true;
    let code = 0;
    try { await run(); } catch (e) { console.error(`Failed: ${e.message}`); code = 1; }
    await Promise.race([offlineDone, sleep(20000)]); // until the waiting messages have all come in
    await leave(code);
  }
  if (connection === 'close' && !done) await leave(1, `WhatsApp closed the connection (${lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.message}). Nothing sent.`);
});
