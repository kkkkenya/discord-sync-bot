// The money ledger for paid models (BUILD.md unit `cost`): what each student's calls cost per Nairobi day and per month,
// and one global total, in crux_ai_spend (supabase/crux.sql). The global total is the rows of user_id '*'.
//
// Caps (env, set on Vercel):
//   CRUX_MONTHLY_USD_CAP     hard stop for all students together. Unset or 0 = paid models are off (fail closed).
//   CRUX_STUDENT_DAILY_USD   per student per Nairobi day. Default 1.
// A cap only stops calls that would go to a paid model; DeepSeek and Gemini carry on. A call that is already running
// finishes, so the last one can pass the cap by its own cost. While it runs its likely worst cost is held (on this
// instance), so calls sent together can't all fit under the same remainder.
export const GLOBAL = '*';
export const DEFAULT_STUDENT_DAILY_USD = 1;

const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const enc = encodeURIComponent;
const sum = (rows) => (rows || []).reduce((t, r) => t + Number(r.usd || 0), 0);

/** Pure: the two caps from the environment. */
export const capsFrom = (env = {}) => ({ monthly: num(env.CRUX_MONTHLY_USD_CAP), daily: num(env.CRUX_STUDENT_DAILY_USD) || DEFAULT_STUDENT_DAILY_USD });

/** Pure: the first day of the next month, for a `YYYY-MM` string. */
const nextMonth = (month) => { const [y, m] = month.split('-').map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; };

/** USD this student (or GLOBAL) spent on `day`. */
export async function spentToday(store, userId, day) {
  return sum(await store.select('crux_ai_spend', `user_id=eq.${enc(userId)}&day=eq.${day}&select=usd`));
}

/** USD this student (or GLOBAL) spent in `month` (`YYYY-MM`). */
export async function spentMonth(store, userId, month) {
  return sum(await store.select('crux_ai_spend', `user_id=eq.${enc(userId)}&day=gte.${month}-01&day=lt.${nextMonth(month)}&select=usd`));
}

const holds = new Set(); // paid calls still running: { userId, usd, until }
const HOLD_MS = 10 * 60e3; // a call whose stream was dropped never reports its cost: its hold lapses
const running = (userId) => {
  let mine = 0, all = 0;
  for (const h of holds) {
    if (h.until < Date.now()) { holds.delete(h); continue; }
    all += h.usd;
    if (h.userId === userId) mine += h.usd;
  }
  return { mine, all };
};

/** capReached and, when the call may go ahead, a hold of `usd` on it until release(): { why, release }. */
export async function holdSpend(store, userId, day, env, usd) {
  const caps = capsFrom(env);
  const [mine, all] = await Promise.all([spentToday(store, userId, day), spentMonth(store, GLOBAL, day.slice(0, 7))]);
  const held = running(userId); // no await between this and the hold, so two calls can't both take the last of it
  const why = caps.monthly && all + held.all >= caps.monthly ? 'month' : mine + held.mine >= caps.daily ? 'day' : null;
  if (why) return { why, release: () => {} };
  const hold = { userId, usd, until: Date.now() + HOLD_MS };
  holds.add(hold);
  return { why: null, release: () => holds.delete(hold) };
}

/** Add one call's cost to the student's day and the global month (one SQL function, so two calls at once both count). */
export const record = (store, userId, day, usd, background = false) => store.rpc('crux_ai_spend_add', { p_user: userId, p_day: day, p_usd: usd, p_background: !!background });

export const CAP_SAY = {
  month: "Crux's Claude and ChatGPT models are paused until next month. Pick DeepSeek or Gemini in the model list.",
  day: "You've used today's allowance for Claude and ChatGPT. Pick DeepSeek or Gemini in the model list, or try again after midnight, Nairobi time.",
};
