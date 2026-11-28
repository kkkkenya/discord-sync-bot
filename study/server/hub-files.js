// The Hub files page (web/src/HubFiles.jsx): search every file the hub holds, by words in its name or its unit code.
// Pure: builds the Supabase query and groups the rows by unit. The query itself runs in library.js (searchFiles).

export const SEARCH_LIMIT = 60;

// "ecu 105 cat" -> every word must be in the file's name or its unit code. Words are cut to letters and digits, so
// nothing a student types can reach PostgREST's own syntax (commas, brackets, stars). null when there is nothing to find.
export function searchParams(q) {
  const words = [...new Set(String(q || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))].slice(0, 6);
  if (!words.length || words.join('').length < 2) return null;
  const each = words.map((w) => `or(name.ilike.*${w}*,unit_code.ilike.*${w}*)`).join(',');
  return `select=id,name,kind,size,unit_code,channel_id,message_id,created_at&and=(${each})&order=unit_code,name&limit=${SEARCH_LIMIT}`;
}

// Rows -> [{ unit, title, files }], units in code order, files kept in the order given. A file with no unit goes last.
export function groupByUnit(files, titleOf = () => '') {
  const groups = new Map();
  for (const f of files) {
    const unit = f.unit || '';
    if (!groups.has(unit)) groups.set(unit, { unit, title: unit ? titleOf(unit) || '' : '', files: [] });
    groups.get(unit).files.push(f);
  }
  return [...groups.values()].sort((a, b) => (!a.unit) - (!b.unit) || a.unit.localeCompare(b.unit));
}
