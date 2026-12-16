const MASTERY = { green: ['good', 'Strong'], amber: ['warn', 'Getting there'], red: ['bad', 'Weak'] };

/** Pure: [tone, label] for a topic's mastery chip, or null when there is no mastery entry. */
export function topicChip(m) {
  if (!m) return null;
  if (!m.tried && !m.manual) return ['', 'Not started'];
  return MASTERY[m.status] || null;
}

/** Pure: one-line legend explaining "Expected" chips when any suggestion came from general course knowledge. */
export function picksLegend(items) {
  if (!items?.some((x) => x.from === 'general')) return null;
  return 'Expected: not in your outline or past papers, but usually part of a course like this.';
}
