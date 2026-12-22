// Daily limits per member on actions that post in public, kept in community_state (no table of their own). Each use
// takes a numbered slot: the primary key makes that atomic, so presses at the same moment can't share one.
import { db, enc } from './db.js';
import { isoDay } from './discord.js';

export async function takeSlot(kind, userId, limit, { store = db, now = new Date() } = {}) {
  const prefix = `limit:${kind}:${userId}:${isoDay(now)}:`;
  const taken = (await store.select('community_state', `key=like.${enc(prefix)}*&select=key`)).length;
  for (let n = taken; n < limit; n++) {
    const added = await store.insert('community_state', [{ key: `${prefix}${n}`, value: true }], { ignoreDuplicates: true });
    if (added.length) return true;
  }
  return false;
}
