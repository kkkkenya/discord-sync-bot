// Messages that reach send.js while the reader is off. WhatsApp delivers them once, to whoever is connected, so
// send.js writes them to data/inbox.json and the reader takes them at its next start.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { BufferJSON } from 'baileys';

export const readInbox = (file) => { try { return JSON.parse(readFileSync(file, 'utf8'), BufferJSON.reviver); } catch { return []; } };
const write = (file, list) => { writeFileSync(`${file}.tmp`, JSON.stringify(list, BufferJSON.replacer)); renameSync(`${file}.tmp`, file); };
export const addToInbox = (file, messages) => write(file, [...readInbox(file), ...messages].slice(-2000));
export const clearInbox = (file) => write(file, []);
