// File types, grouping and sorting for the Study screen and the Hub picker. Plain functions, no React.
export const TYPE_ORDER = ['PDF', 'Word', 'Slides', 'Images', 'Other'];
export const MAX_HUB_PICK = 5;

const EXT = {
  PDF: ['pdf'],
  Word: ['doc', 'docx', 'odt', 'rtf'],
  Slides: ['ppt', 'pptx', 'odp', 'key'],
  Images: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'bmp', 'svg'],
};

export const extOf = (name) => (/\.([a-z0-9]+)$/i.exec(String(name || '')) || [])[1]?.toLowerCase() || '';

export function typeOf(name) {
  const e = extOf(name);
  return TYPE_ORDER.find((t) => EXT[t]?.includes(e)) || 'Other';
}

// case-insensitive, numbers in order: "CAT 2" before "CAT 10"
const byText = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
const stamp = (x) => { const t = Date.parse(x); return Number.isNaN(t) ? 0 : t; };
const label = (x) => x.title ?? x.name ?? '';

const keyOf = {
  name: label,
  date: (x) => x.updatedAt ?? x.date ?? '',
  type: (x) => x.kind ?? typeOf(x.name ?? x.title),
};

// a new array, ordered by name (A–Z), date (newest first when dir is 'desc') or type
export function sortList(list, by = 'name', dir = 'asc') {
  const get = keyOf[by] || keyOf.name;
  const sign = dir === 'desc' ? -1 : 1;
  return list.map((x, i) => [x, i]).sort(([a, i], [b, j]) => {
    const c = by === 'date' ? stamp(get(a)) - stamp(get(b)) : byText(get(a), get(b));
    return c * sign || byText(label(a), label(b)) || i - j;
  }).map(([x]) => x);
}

// [{ type, files }] in TYPE_ORDER, empty groups left out, each group sorted inside
export function groupFiles(files, { by = 'name', dir = 'asc' } = {}) {
  return TYPE_ORDER
    .map((type) => ({ type, files: sortList(files.filter((f) => typeOf(f.name) === type), by === 'type' ? 'name' : by, dir) }))
    .filter((g) => g.files.length);
}
