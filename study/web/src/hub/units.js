// The unit picker's list: the student's units first, then the rest A–Z by code. The query matches a code or a title,
// ignoring case, and spaces in codes ("emm302" finds "EMM 302"). One row per code.
const squash = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');

export function matchUnits(all, mine, query) {
  const own = new Set((mine || []).map(squash));
  const seen = new Set();
  const rows = [];
  for (const u of all || []) {
    const key = squash(u.code);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    rows.push({ code: u.code, title: u.title || '', mine: own.has(key) });
  }
  const needle = squash(query);
  const words = String(query || '').trim().toLowerCase();
  const hit = (u) => !needle || squash(u.code).includes(needle) || u.title.toLowerCase().includes(words);
  const order = (a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
  const keep = rows.filter(hit);
  return [...keep.filter((u) => u.mine).sort(order), ...keep.filter((u) => !u.mine).sort(order)];
}
