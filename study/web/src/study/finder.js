// Plain words for the topic-finder card (web/src/study/FinderCard.jsx). Pure, no React.

export function finderCopy(result) {
  const units = result?.units || [];
  const files = result?.files || [];
  if (!units.length && !files.length) return null;

  const names = units.slice(0, 2).map((u) => String(u.title || '').trim() || u.code).filter(Boolean);
  const heading = names.length >= 2
    ? `This is usually taught in ${names[0]} or ${names[1]}.`
    : names.length === 1
      ? `This is usually taught in ${names[0]}.`
      : 'Hub files that may help.';

  return {
    heading,
    add: (n) => `Add ${n} ${n === 1 ? 'file' : 'files'} and start`,
    skip: 'Start without files',
    empty: 'No hub files on this yet. You can still learn it, and add your own notes with +.',
  };
}
