// Messages typed for the tutor that have not reached Crux yet, kept on this device per session. Each keeps one
// turn id, so sending it again can't run it twice (the server replays a turn it has already saved).
const KEY = (id) => `crux-tutor-wait:${id}`;

export const newWait = (text, turnId = crypto.randomUUID()) => ({ text, turnId });
export function readWait(id) {
  try {
    const list = JSON.parse(localStorage.getItem(KEY(id)));
    if (!Array.isArray(list)) return [];
    const out = list.map((w) => (typeof w === 'string' ? newWait(w) : w));
    if (list.some((w) => typeof w === 'string')) saveWait(id, out); // entries saved by an older version get their id once
    return out;
  } catch { return []; }
}
export function saveWait(id, list) {
  try { if (list.length) localStorage.setItem(KEY(id), JSON.stringify(list)); else localStorage.removeItem(KEY(id)); } catch { /* private window */ }
}

// After sending: 'sent' (it reached Crux), 'later' (try again shortly), 'hold' (try when the screen is opened again or
// the connection returns), 'refused' (it will never be accepted).
export function outcome(error) {
  if (!error || (error.status === 0 && error.dropped)) return 'sent';
  if ([400, 404, 413, 422].includes(error.status)) return 'refused';
  return [401, 403, 429].includes(error.status) ? 'hold' : 'later';
}
