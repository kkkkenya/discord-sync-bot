// A weak spot the student says out loud to the tutor ("I'm weak on torsion in EMM 302") becomes a Breakpoint
// self-rating (fixplan-j section 12): the matching sub-topic gets audit = level, or the closest topic gets a new
// sub-topic carrying it. No model, no second score. Pure: the caller passes add() and the time.

const norm = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
const LEVELS = new Set(['shaky', 'stuck']);

// exact first, then one name containing the other (a very short name never counts as contained)
function best(rows, name) {
  const exact = rows.find((r) => norm(r.name) === name);
  if (exact) return exact;
  return rows.find((r) => {
    const n = norm(r.name);
    return n.length >= 3 && (n.includes(name) || name.includes(n));
  });
}

/** placeWeakSpot(data, { unit, topic, level }, { add, now }) -> { placed: 'subtopic' | 'new-subtopic' | null, id? } */
export function placeWeakSpot(data, { unit, topic, level }, { add, now = new Date().toISOString() } = {}) {
  const name = norm(topic);
  if (!name || !LEVELS.has(level)) return { placed: null };
  const sub = best((data.subtopics || []).filter((s) => s.unit === unit), name);
  if (sub) {
    Object.assign(sub, { audit: level, auditAt: now, auditFrom: 'tutor' });
    return { placed: 'subtopic', id: sub.id };
  }
  const parent = best((data.topics || []).filter((t) => t.unit === unit), name);
  if (!parent) return { placed: null };
  const order = Math.max(0, ...(data.subtopics || []).filter((s) => s.topicId === parent.id).map((s) => s.order || 0));
  const row = add({ name: String(topic).trim().slice(0, 80), kind: 'concept', unit, topicId: parent.id, order: order + 1, audit: level, auditAt: now, auditFrom: 'tutor' });
  return { placed: 'new-subtopic', id: row.id };
}
