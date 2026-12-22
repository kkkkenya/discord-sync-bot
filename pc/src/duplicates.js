// What fix-duplicates.js may touch. Pure, so it can be tested: the script itself deletes and posts.
import { fingerprint } from './uploader/existing.js';

const byId = (a, b) => (BigInt(a.message_id) < BigInt(b.message_id) ? -1 : 1);

// Later copies of a file, each with the oldest one to keep. Size and type alone aren't proof here (two different
// papers can match to the byte count), so the name must match too.
export function copyCandidates(rows, when, since) {
  const byFile = new Map();
  for (const r of rows) {
    if (!r.size) continue;
    const key = `${fingerprint(r.size, r.name)}|${r.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    if (!byFile.has(key)) byFile.set(key, []);
    byFile.get(key).push(r);
  }
  const out = new Map();
  for (const list of byFile.values()) {
    const msgs = [...new Map(list.map((r) => [r.message_id, r])).values()].sort(byId);
    for (const r of msgs.slice(1)) if (when(r.message_id) >= since) out.set(r.message_id, { row: r, keep: msgs[0] });
  }
  return [...out.values()];
}

// Files in #to-sort (newest first, as Discord lists them) that no note is about. A sorted note has lost its buttons
// but still covers its file: by its reply, its "Parts:" list, or else being posted right after it.
export function withoutNote(recent, me) {
  const mine = recent.filter((m) => m.author.id === me);
  const isFile = (m) => m.attachments?.length;
  const covered = new Set();
  mine.forEach((note, i) => {
    const buttons = JSON.stringify(note.components || []).match(/sort:start:(\d+)/g) || [];
    if (isFile(note) || (!buttons.length && !/Couldn't place this file|Sorted into/.test(note.content || ''))) return;
    const ids = [...buttons.map((b) => b.split(':')[2]), ...((note.content || '').match(/Parts: ([\d ]+)/)?.[1].trim().split(' ') || [])];
    if (note.message_reference?.message_id) ids.push(note.message_reference.message_id);
    if (!ids.length) ids.push(mine.slice(i + 1).find(isFile)?.id);
    for (const id of ids) covered.add(id);
  });
  return mine.filter((m) => isFile(m) && !/· (?:part|piece) (?!1 )\d+ of /.test(m.content || '') && !covered.has(m.id));
}
