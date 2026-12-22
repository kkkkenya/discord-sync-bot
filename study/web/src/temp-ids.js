// Edits and deletes of an item whose POST has not come back yet (it only has a temporary id), kept until it does.
export function tracker() {
  const later = new Map();
  const at = (id) => later.get(id) || later.set(id, { gone: false, fields: {} }).get(id);
  return {
    change: (id, fields) => Object.assign(at(id).fields, fields),
    remove: (id) => { at(id).gone = true; },
    take: (id) => { const x = later.get(id) || null; later.delete(id); return x; },
  };
}
