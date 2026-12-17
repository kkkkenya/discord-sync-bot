// The "files need sorting" ping in #to-sort (owner, 2026-12-05: one ping per batch was spam once the WhatsApp
// reader started dropping files all day). Now: at most one ping a day, from 9:00 Nairobi, counting every file
// that went to #to-sort since the last ping. The files themselves still post straight away, without a ping.
const nairobi = (ms) => new Date(ms + 3 * 3600000);

/** Adds `count` new files; says whether to ping now and with what total. Returns the next state to keep. */
export function sortPing(prev, count, now = Date.now()) {
  const st = { day: '', pending: 0, ...prev };
  st.pending += count;
  const t = nairobi(now);
  const today = t.toISOString().slice(0, 10);
  if (st.pending > 0 && st.day !== today && t.getUTCHours() >= 9) {
    return { ping: true, total: st.pending, next: { day: today, pending: 0 } };
  }
  return { ping: false, total: 0, next: st };
}
