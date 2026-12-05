// The pure parts of the WhatsApp reader: which messages to take, what to call the files, where they go.
// Tested in whatsapp/test/plan.test.js.
import { extname, join } from 'node:path';

const EXT = {
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/zip': '.zip',
  'application/x-rar-compressed': '.rar',
  'application/vnd.rar': '.rar',
  'text/plain': '.txt',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};
const UNIT = /\b([A-Z]{3})[\s_-]?(\d{3})\b/i; // "EMM 302", "emm302", "ECU-203"

// What to take from a message: 'doc', 'photo', or null (skip). Documents are always taken except audio and video
// sent as files; photos only for groups where you said yes. Voice notes, videos and stickers are never taken.
export function wanted(msg, { photos = false, maxMB = 200 } = {}) {
  if (!msg.hasMedia) return null;
  const size = msg.size || 0;
  if (size > maxMB * 1024 * 1024) return null;
  if (msg.type === 'document') return /^(audio|video)\//.test(msg.mimetype || '') ? null : 'doc';
  if (msg.type === 'image' && photos) return 'photo';
  return null;
}

// A name Windows and Discord both accept.
export function safe(name, max = 150) {
  const clean = String(name || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[.\s]+|[.\s]+$/g, '').replace(/\s+(\.\w+)$/, '$1');
  if (clean.length <= max) return clean;
  const ext = extname(clean);
  return clean.slice(0, max - ext.length).trim() + ext;
}

// "2026-11-27 09-14" in Nairobi time (no dot: it would look like a file extension)
export function stamp(seconds) {
  const d = new Date(seconds * 1000);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}-${p.minute}`;
}

const firstLine = (text, max = 60) => safe(String(text || '').split(/\r?\n/)[0], max);

// The file's name. Documents keep their own name; a unit code in the caption ("EMM 302 cat 1") is put in front
// when the name doesn't have one, because the drive dumper sorts by the code. Photos get the caption (or
// "Photo"), the time sent and a short id, so two photos never share a name.
export function fileName(msg, kind) {
  const ext = EXT[(msg.mimetype || '').split(';')[0]] || '';
  const caption = msg.caption || '';
  if (kind === 'photo') {
    const id = String(msg.id || '').replace(/[^a-z0-9]/gi, '').slice(-6);
    return safe(`${firstLine(caption) || 'Photo'} ${stamp(msg.timestamp)} ${id}${ext || '.jpg'}`);
  }
  let name = safe(msg.filename || '') || `${firstLine(caption) || 'Document'} ${stamp(msg.timestamp)}`;
  if (!extname(name) && ext) name += ext;
  const code = caption.match(UNIT);
  if (code && !UNIT.test(name)) name = safe(`${code[1].toUpperCase()} ${code[2]} - ${name}`);
  return name;
}

// Drop\WhatsApp\<group label>\
export const destDir = (drop, label) => join(drop, 'WhatsApp', safe(label, 80) || 'Group');

// "name.pdf", or "name (2).pdf" when that's taken
export function freePath(dir, name, exists) {
  const ext = extname(name), stem = name.slice(0, name.length - ext.length);
  for (let n = 1; ; n++) {
    const p = join(dir, n === 1 ? name : `${stem} (${n})${ext}`);
    if (!exists(p)) return p;
  }
}

// "1, 3, 5-7" → [1, 3, 5, 6, 7], only numbers from 1 to max. Anything else is ignored.
export function parsePick(text, max) {
  const out = new Set();
  for (const part of String(text).split(/[\s,]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) continue;
    const a = Number(m[1]), b = Number(m[2] || m[1]);
    for (let n = Math.min(a, b); n <= Math.max(a, b); n++) if (n >= 1 && n <= max) out.add(n);
  }
  return [...out].sort((x, y) => x - y);
}

// The messages to fetch this run: newer than the last one seen in this group, not done yet, oldest first.
// done[id]: 'ok' (copied), 'gone' (WhatsApp no longer has the file), or a number of failed tries.
export function todo(msgs, { lastTs = 0, done = {}, tries = 3 } = {}) {
  return msgs
    .filter((m) => (m.timestamp >= lastTs || typeof done[m.id] === 'number') && !(done[m.id] === 'ok' || done[m.id] === 'gone' || done[m.id] >= tries))
    .sort((a, b) => a.timestamp - b.timestamp);
}
