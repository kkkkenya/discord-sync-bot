// Pure display logic for a unit's hub files: row status chip, in-app viewer button, and header count.
const PDF = /\.pdf$/i;
const SCANNABLE = /\.(pdf|jpe?g|png|webp|heic)$/i;

export const canView = (name) => PDF.test(String(name || ''));

export function fileStatus(f) {
  if (!f?.synced) return { tone: null, label: 'Not read yet', readable: false };
  if ((f.chars || 0) > 0) return { tone: 'good', label: 'Read', readable: true };
  if (SCANNABLE.test(String(f.name || ''))) return { tone: 'warn', label: "Scan, can't read yet", readable: false };
  return { tone: null, label: "Can't preview, open in Discord", readable: false };
}

export function readableLine(files) {
  if (!files?.length) return 'No files yet';
  const n = files.filter((f) => fileStatus(f).readable).length;
  return `${n} of ${files.length} readable`;
}
