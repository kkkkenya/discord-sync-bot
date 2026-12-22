// What this device holds for the signed-in student, and clearing it: on sign out, and when another account signs in.
const USER = 'crux-user';
const OUTBOX = 'crux-outbox';
// how the device looks and behaves: not the student's data, so it stays
const DEVICE = new Set(['crux-wp', 'crux-motion', 'crux-theme', 'crux-keep', 'crux-version', 'crux-notes-folded', 'crux-qnav-folded', 'crux-install-note', 'crux-hub-sort', 'crux-study-sort']);
// typed work that only its owner can open (by session id, or by the account id in the key): kept when accounts switch
const PRIVATE = /^crux-(tutor-wait|mock):/;

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const names = () => { try { return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)); } catch { return []; } };
const queued = () => { try { const list = JSON.parse(read(OUTBOX)); return Array.isArray(list) ? list : []; } catch { return []; } };
const saveQueued = (list) => { try { if (list.length) localStorage.setItem(OUTBOX, JSON.stringify(list)); else localStorage.removeItem(OUTBOX); } catch { /* private window */ } };

export const currentUser = () => read(USER) || '';

const dropCaches = async () => {
  try { for (const k of await caches.keys()) await caches.delete(k); } catch { /* no cache */ }
};
const wipe = (keepPrivate) => {
  for (const k of names()) {
    if (!/^(crux|study)-/.test(k) || k === OUTBOX || DEVICE.has(k) || (keepPrivate && PRIVATE.test(k))) continue;
    try { localStorage.removeItem(k); } catch { /* private window */ }
  }
};

// Sign out: everything of this student goes, including changes not sent yet (the screen asks first). Another
// account's unsent changes stay: only that account can send them.
export async function clearStudent() {
  const me = currentUser();
  saveQueued(queued().filter((x) => x.uid && x.uid !== me));
  wipe(false);
  await dropCaches();
}

// The signed-in account. True when a different one used this device before: its data is cleared, and the page
// should reload so nothing of it stays in memory.
export async function claimDevice(id) {
  if (!id) return false;
  const before = currentUser();
  if (before === String(id)) return false;
  saveQueued(queued().map((x) => (x.uid ? x : { ...x, uid: before || String(id) })));
  if (before) { wipe(true); await dropCaches(); }
  try { localStorage.setItem(USER, String(id)); } catch { /* private window */ }
  return Boolean(before);
}

// queued changes of this account, plus tutor messages still waiting: signing out would delete them
export function unsent() {
  const me = currentUser();
  const waits = names().filter((k) => k.startsWith('crux-tutor-wait:')).reduce((n, k) => { try { return n + JSON.parse(read(k)).length; } catch { return n; } }, 0);
  return queued().filter((x) => !x.uid || x.uid === me).length + waits;
}

export async function signOut(e) {
  e?.preventDefault();
  const n = unsent();
  if (n && !window.confirm(`${n} thing${n === 1 ? " hasn't" : "s haven't"} been sent yet. Signing out deletes ${n === 1 ? 'it' : 'them'}.`)) return;
  await clearStudent();
  window.location.assign('/auth/logout');
}
