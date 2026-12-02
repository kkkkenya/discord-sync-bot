// The tutor's session store in memory, same interface as tutor-store.js. For `npm run dev` without live data and the
// end-to-end check: nothing is written to disk, a restart starts empty.
export function tutorMemoryStore({ now = () => Date.now() } = {}) {
  const rows = new Map();
  let n = 0;
  const iso = () => new Date(now()).toISOString();
  const mine = (uid, id) => { const r = rows.get(id); return r && r.uid === uid ? r : null; };
  const running = (r) => !!r.lockTurn;

  return {
    async create(uid, { kind = 'teach', title, unit, topic, record }) {
      const id = `m${++n}-${crypto.randomUUID().slice(0, 8)}`;
      rows.set(id, { id, uid, kind, title: title || 'Untitled session', unit: unit ?? null, topic: topic ?? null, record: structuredClone(record), turnIds: [], lockTurn: null, updatedAt: iso() });
      return { id };
    },
    async list(uid) {
      return [...rows.values()].filter((r) => r.uid === uid).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 50)
        .map((r) => ({ id: r.id, kind: r.kind, title: r.title, unit: r.unit, topic: r.topic, updatedAt: r.updatedAt, running: running(r) }));
    },
    async get(uid, id) {
      const r = mine(uid, id);
      return r ? { id: r.id, kind: r.kind, title: r.title, unit: r.unit, topic: r.topic, record: structuredClone(r.record), turnIds: [...r.turnIds], running: running(r) } : null;
    },
    async save(uid, id, { record, title, turnId }) {
      const r = mine(uid, id);
      if (!r) return false;
      r.record = structuredClone(record);
      if (title) r.title = title;
      if (turnId && !r.turnIds.includes(turnId)) r.turnIds.push(turnId);
      r.updatedAt = iso();
      return true;
    },
    async rename(uid, id, title) { const r = mine(uid, id); if (!r) return false; r.title = title; return true; },
    async remove(uid, id) { return mine(uid, id) ? rows.delete(id) : false; },
    async claim(uid, id, turnId) {
      const r = mine(uid, id);
      if (!r || r.lockTurn) return false;
      r.lockTurn = turnId;
      return true;
    },
    async release(uid, id, turnId) {
      const r = mine(uid, id);
      if (!r || r.lockTurn !== turnId) return false;
      r.lockTurn = null;
      return true;
    },
  };
}
