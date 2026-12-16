// Live testing 2026-12-11: every hub PDF read on Vercel came back with no text and 0 pages (425 rows in
// crux_file_text, done/none), so scans were never sent to OCR either. pdf.js on Node loads ./pdf.worker.mjs through
// a dynamic import that Vercel's bundler can't see, so the file isn't in the function and getDocument throws
// "Setting up fake worker failed". The fix registers the worker with a static import. These tests also cover
// reading those empty rows again, and Discord rate limits (116 rows failed with "Discord message 429").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STUDY = fileURLToPath(new URL('..', import.meta.url));

// A one-page PDF with a text layer, built here so no binary fixture is kept in git.
function textPdf() {
  const text = 'BT /F1 12 Tf 20 150 Td (QUESTION ONE) Tj 0 -20 Td (Calculate the tension in the cable. \\(5 marks\\)) Tj ET';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n';
  const at = objs.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

test('loading extract.js registers the pdf.js worker on globalThis (no file lookup at run time)', async () => {
  await import('../server/extract.js');
  assert.equal(typeof globalThis.pdfjsWorker?.WorkerMessageHandler, 'function');
});

test('pdf.js reads a PDF even when pdf.worker.mjs is missing beside it (as in the Vercel bundle)', async () => {
  await import('../server/extract.js');
  // a copy of pdf.mjs alone in a folder: the worker file is not next to it
  const dir = mkdtempSync(join(tmpdir(), 'crux-pdfjs-'));
  copyFileSync(join(STUDY, 'node_modules/pdfjs-dist/legacy/build/pdf.mjs'), join(dir, 'pdf.mjs'));
  const pdfjs = await import(pathToFileURL(join(dir, 'pdf.mjs')).href);
  const pdf = textPdf();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf), isEvalSupported: false, verbosity: 0 }).promise;
  assert.ok(doc.numPages >= 1);
  await doc.destroy();
});

test('extract() reads a PDF with a text layer', async () => {
  const { extract } = await import('../server/extract.js');
  const r = await extract(textPdf(), 'paper.pdf');
  assert.ok(r.pages >= 1, 'pages');
  assert.match(r.text, /Calculate the tension/);
});

test('extract() logs why a PDF could not be read instead of hiding it', async () => {
  const { extract } = await import('../server/extract.js');
  const seen = [];
  const warn = console.warn;
  console.warn = (...a) => seen.push(a.join(' '));
  try { await extract(Buffer.from('%PDF-1.4 not really a pdf'), 'broken.pdf'); } finally { console.warn = warn; }
  assert.ok(seen.some((l) => /broken\.pdf/.test(l)), 'one warning names the file');
});

test('a PDF saved with no text and no page count is read again (the broken-worker rows)', async () => {
  const { needsReading } = await import('../server/ingest.js');
  const at = new Date().toISOString();
  assert.equal(needsReading({ id: '1', name: 'ECU_101_CAT_1.pdf' }, { status: 'done', method: 'none', text: '', pages: 0, at }), true);
  // read properly: a real scan has its page count, and is not read again on every pass
  assert.equal(needsReading({ id: '2', name: 'scan.pdf' }, { status: 'done', method: 'none', text: '', pages: 4, at, pageStarts: [0] }), false);
  // Word files and split archives are not PDFs: nothing new to try
  assert.equal(needsReading({ id: '3', name: 'ECU_101_physics.doc.001' }, { status: 'done', method: 'none', text: '', pages: 0, at }), false);
});

test('a file that hit a Discord rate limit is tried again within minutes, not after a day', async () => {
  const { needsReading } = await import('../server/ingest.js');
  const ago = (ms) => new Date(Date.now() - ms).toISOString();
  assert.equal(needsReading({ id: '4', name: 'a.pdf' }, { status: 'retry', text: '', pages: 0, at: ago(5 * 60e3) }), true);
  assert.equal(needsReading({ id: '4', name: 'a.pdf' }, { status: 'retry', text: '', pages: 0, at: ago(20e3) }), false);
});

test('a Discord 429 is a retryable error that carries how long to wait', async () => {
  const { messageFor } = await import('../server/ingest.js');
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ retry_after: 2.5 }), { status: 429, headers: { 'content-type': 'application/json' } });
  try {
    await assert.rejects(messageFor('1', '2'), (e) => e.retryable === true && e.retryAfterMs === 2500);
  } finally { globalThis.fetch = real; }
});
