// Tutor sessions in Supabase (crux_sessions), one row each, with a turn lock. fixplan-j U2 (§3.3).
// Every query is scoped by user_id. The lock is one conditional PATCH, never a read then a write.
import { db as realDb, enc } from '../../lib/db.js';

const TABLE = 'crux_sessions';
export const LOCK_SECONDS = 330;
const LIST_COLUMNS = 'id,kind,title,unit,topic,updated_at,lock_until';
const GET_COLUMNS = 'id,kind,title,unit,topic,record,turn_ids,lock_until';
const iso = (ms) => new Date(ms).toISOString();

// Cut the oldest tool-result bodies to a one-line note until the record fits. Messages are never dropped.
export function cutRecord(record, maxBytes = 2 * 1024 * 1024) {
  let size = JSON.stringify(record).length;
  if (size <= maxBytes) return record;
  const messages = (record.messages || []).map((m) => m);
  const out = { ...record, messages };
  for (let i = 0; i < messages.length && size > maxBytes; i++) {
    const m = messages[i];
    if (m?.role !== 'toolResult') continue;
    const before = JSON.stringify(m).length;
    const note = `[Earlier tool result cut to save space (${before} bytes).]`;
    messages[i] = { ...m, content: [{ type: 'text', text: note }] };
    size += JSON.stringify(messages[i]).length - before;
  }
  return out;
}

// tutor/<user>/<session>/<snapshot>.jpg with plain ASCII only (Storage rejects other characters)
const plain = (s) => String(s).normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
export function imageKey(userId, sessionId, snapshotId) {
  return `tutor/${plain(userId)}/${plain(sessionId)}/${plain(snapshotId)}.jpg`;
}

export function tutorStore(db = realDb, { now = () => Date.now() } = {}) {
  const mine = (userId, id) => `id=eq.${enc(id)}&user_id=eq.${enc(userId)}`;
  const running = (row) => !!row.lock_until && Date.parse(row.lock_until) > now();

  return {
    async create(userId, { kind = 'teach', title, unit, topic, record }) {
      const t = iso(now());
      const [row] = await db.insert(TABLE, [{
        user_id: userId, kind, title: title || 'Untitled session', unit: unit ?? null, topic: topic ?? null,
        record: cutRecord(record), created_at: t, updated_at: t,
      }]);
      return { id: row.id };
    },

    async list(userId) {
      const rows = await db.select(TABLE, `user_id=eq.${enc(userId)}&select=${LIST_COLUMNS}&order=updated_at.desc&limit=50`);
      return rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, unit: r.unit, topic: r.topic, updatedAt: r.updated_at, running: running(r) }));
    },

    async get(userId, id) {
      const [r] = await db.select(TABLE, `${mine(userId, id)}&select=${GET_COLUMNS}&limit=1`);
      if (!r) return null;
      return { id: r.id, kind: r.kind, title: r.title, unit: r.unit, topic: r.topic, record: r.record, turnIds: r.turn_ids || [], running: running(r) };
    },

    async save(userId, id, { record, title, turnId }) {
      const patch = { record: cutRecord(record), updated_at: iso(now()) };
      if (title) patch.title = title;
      if (turnId) {
        const [cur] = await db.select(TABLE, `${mine(userId, id)}&select=turn_ids&limit=1`);
        const ids = cur?.turn_ids || [];
        patch.turn_ids = ids.includes(turnId) ? ids : [...ids, turnId];
      }
      const rows = await db.update(TABLE, `${mine(userId, id)}&select=id`, patch);
      return !!rows?.length;
    },

    // the title alone, so a rename can never write back an old record over a turn that just saved
    async rename(userId, id, title) {
      const rows = await db.update(TABLE, `${mine(userId, id)}&select=id`, { title, updated_at: iso(now()) });
      return !!rows?.length;
    },

    async remove(userId, id) {
      const rows = await db.remove(TABLE, `${mine(userId, id)}&select=id`);
      return !!rows?.length;
    },

    async claim(userId, id, turnId) {
      const t = now();
      const rows = await db.update(
        TABLE,
        `${mine(userId, id)}&or=(lock_until.is.null,lock_until.lt.${enc(iso(t))})&select=id`,
        { lock_until: iso(t + LOCK_SECONDS * 1000), lock_turn: turnId },
      );
      return !!rows?.length;
    },

    async release(userId, id, turnId) {
      const rows = await db.update(TABLE, `${mine(userId, id)}&lock_turn=eq.${enc(turnId)}&select=id`, { lock_until: null, lock_turn: null });
      return !!rows?.length;
    },
  };
}
