import { extOf } from './files.js';

// What a student can add to a session, and how each kind is read. The browser reads text, Word and PDFs that
// have real text; photos and scanned PDFs go to the server's reader (POST /api/tutor/read).
const IMAGE = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'bmp'];

export function kindOf({ name, type }) {
  const e = extOf(name);
  const t = String(type || '').toLowerCase();
  if (t.startsWith('image/') || IMAGE.includes(e)) return 'image';
  if (t === 'application/pdf' || e === 'pdf') return 'pdf';
  if (e === 'docx' || t === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (e === 'txt' || e === 'md' || e === 'markdown' || t === 'text/plain' || t === 'text/markdown') return 'text';
  return 'unsupported';
}

export const ACCEPT = '.pdf,.docx,.txt,.md,image/*';
const MAX_BYTES = 12 * 1024 * 1024;
const MIN_PDF_TEXT = 40; // characters per page below which a PDF counts as a scan

const b64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

async function readRemote(api, body) {
  try {
    const r = await api('POST', 'tutor/read', body);
    const text = String(r?.text || '').trim();
    if (!text) throw new Error('Crux could not find any text in that file. A clearer photo may help.');
    return text;
  } catch (e) {
    if (e.status === 429) throw new Error(e.message || 'You have used today’s reading allowance. It comes back tomorrow.');
    if (e.status === 413) throw new Error('That file is too big. Try a smaller one, or fewer pages.');
    if (e.status === 400) throw new Error(e.message || 'Crux could not read that file.');
    throw e;
  }
}

async function pdfText(bytes) {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  let out = '';
  const pages = Math.min(doc.numPages, 80);
  for (let i = 1; i <= pages; i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    out += `${c.items.map((x) => x.str).join(' ')}\n`;
  }
  return out.replace(/\s+/g, ' ').trim().length >= MIN_PDF_TEXT * pages ? out.trim() : '';
}

// Reads one picked file into { name, text }. `api` is the app's api(method, path, body); throws an Error with a plain sentence.
export async function readFile(file, api, { photoData }) {
  const kind = kindOf(file);
  if (kind === 'unsupported') throw new Error('Crux reads PDF, Word, text and photos. That file is none of these.');
  if (file.size > MAX_BYTES) throw new Error('That file is over 12 MB. Try a smaller one.');
  if (kind === 'text') return { name: file.name, text: (await file.text()).trim() };
  if (kind === 'docx') {
    const mammoth = await import('mammoth');
    const r = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return { name: file.name, text: r.value.trim() };
  }
  if (kind === 'pdf') {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let text = '';
    try { text = await pdfText(bytes); } catch { /* unreadable here: the server reads it */ }
    if (text) return { name: file.name, text };
    return { name: file.name, text: await readRemote(api, { name: file.name, mime: 'application/pdf', data: b64(bytes) }) };
  }
  let photo;
  try { photo = await photoData(file, 1600); } catch {
    if (file.size > 6 * 1024 * 1024) throw new Error('This browser cannot open that photo. Try a JPEG or PNG.');
    photo = { mime: file.type || 'image/jpeg', data: b64(new Uint8Array(await file.arrayBuffer())) };
  }
  return { name: file.name, text: await readRemote(api, { name: file.name, mime: photo.mime, data: photo.data }) };
}
