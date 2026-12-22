// Small local state kept on this PC in pc/data/state.json: last activity per member (for nudges),
// when each member was last nudged, and which revision-pack DMs went out. Not synced anywhere.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { DATA as DIR } from './data-dir.js';

const FILE = new URL('state.json', DIR);
mkdirSync(DIR, { recursive: true });

const empty = { lastActive: {}, lastNudged: {}, examPushed: {}, seeded: false };
export const state = (() => {
  try { return { ...empty, ...JSON.parse(readFileSync(FILE, 'utf8')) }; } catch { return { ...empty }; }
})();

let timer = null;
function write() {
  const tmp = new URL('state.json.tmp', DIR);
  writeFileSync(tmp, JSON.stringify(state));
  renameSync(tmp, FILE); // write-then-rename so a crash never leaves half a file
}
export function save() {
  clearTimeout(timer);
  timer = setTimeout(write, 2000);
}
// For what must survive a crash in the next second (a message just sent): written before returning. A loop that
// calls save() more often than every 2 seconds would otherwise never get to the write.
export function saveNow() {
  clearTimeout(timer);
  write();
}

export function touch(userId) {
  state.lastActive[userId] = Date.now();
  save();
}
