// Turns files into PDFs and merges them, so everything on the hub opens in Crux's viewer:
//   photos (JPG, PNG) → one page each, fitted to A4 (landscape when the photo is wide)
//   PowerPoint and Word (.pptx .ppt .docx .doc) → PDF through Microsoft Office on this PC (PowerShell COM)
//   PDFs → merged as they are
// Used by the Drop folder (dropconvert.js) and by "Make PDF" on the desktop (make-pdf.js).
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { runPowerShell } from './powershell.js';

export const IMAGE = /\.(jpe?g|png)$/i;
export const OFFICE = /\.(pptx?|docx?)$/i;
export const CAN = /\.(jpe?g|png|pdf|pptx?|docx?)$/i;
const A4 = [595.28, 841.89];
const MARGIN = 18;

// "page 10.jpg" after "page 9.jpg": names compared with their numbers as numbers
export const naturally = (a, b) => basename(a).localeCompare(basename(b), undefined, { numeric: true, sensitivity: 'base' });

// The Discord attachment for each recorded file, in the same order. Phones name every photo image.jpg, so name and
// size together are tried first, then either alone, and an attachment is never used twice.
export function matchAttachments(files, atts) {
  const left = [...atts];
  const out = files.map(() => undefined);
  const sameName = (f, a) => a.filename === f.name || a.filename === f.name.replace(/ /g, '_');
  const sameSize = (f, a) => a.size === f.size;
  for (const fits of [(f, a) => sameName(f, a) && sameSize(f, a), sameName, sameSize]) {
    files.forEach((f, i) => {
      if (out[i]) return;
      const at = left.findIndex((a) => fits(f, a));
      if (at >= 0) [out[i]] = left.splice(at, 1);
    });
  }
  return out;
}

// Office → PDF, by asking PowerPoint or Word to save a copy (they stay hidden). Resolves the PDF's path.
// Macros are off (AutomationSecurity 3): these are other people's files. PowerPoint only ever runs once, so it may be
// the window the owner has open: its setting is put back and it's closed only when nothing else is open in it.
// The made-up password makes a protected Word file fail at once instead of waiting for someone to type one.
const POWERPOINT = '$a = New-Object -ComObject PowerPoint.Application; $old = $a.AutomationSecurity; try { $a.AutomationSecurity = 3; $p = $a.Presentations.Open($env:HUB_IN, $true, $false, $false); $p.SaveAs($env:HUB_OUT, 32); $p.Close() } finally { $a.AutomationSecurity = $old; if ($a.Presentations.Count -eq 0) { $a.Quit() } }';
const WORD = "$w = New-Object -ComObject Word.Application; $w.Visible = $false; try { $w.AutomationSecurity = 3; $d = $w.Documents.Open($env:HUB_IN, $false, $true, $false, 'no-password'); $d.SaveAs2($env:HUB_OUT, 17); $d.Close(0) } finally { $w.Quit() }";

export function officeToPdf(input, outDir, run) {
  const out = join(outDir, `${basename(input, extname(input))}.pdf`);
  return new Promise((ok, fail) => runPowerShell(/\.pptx?$/i.test(input) ? POWERPOINT : WORD, { HUB_IN: input, HUB_OUT: out }, { timeout: 180000 },
    (e, stdout, stderr) => (e ? fail(new Error(`Office couldn't convert ${basename(input)}: ${String(stderr || e.message).trim().slice(0, 200)}`)) : ok(out)), run));
}

async function addImage(pdf, bytes, name) {
  const img = /\.png$/i.test(name) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  const wide = img.width > img.height;
  const [w, h] = wide ? [A4[1], A4[0]] : A4;
  const scale = Math.min((w - 2 * MARGIN) / img.width, (h - 2 * MARGIN) / img.height);
  const page = pdf.addPage([w, h]);
  page.drawImage(img, { x: (w - img.width * scale) / 2, y: (h - img.height * scale) / 2, width: img.width * scale, height: img.height * scale });
}

// Any mix of photos, PDFs and Office files, in the order given, as one PDF (bytes). skipped: files it couldn't use
// (skippedPaths: the same files, as paths).
export async function makePdf(paths, { office = officeToPdf } = {}) {
  const pdf = await PDFDocument.create();
  const skipped = [];
  const skippedPaths = [];
  const skip = (path, why) => { skipped.push(`${basename(path)} (${why})`); skippedPaths.push(path); };
  const work = mkdtempSync(join(tmpdir(), 'make-pdf-'));
  try {
    for (const path of paths) {
      try {
        if (IMAGE.test(path)) await addImage(pdf, readFileSync(path), path);
        else if (/\.pdf$/i.test(path) || OFFICE.test(path)) {
          const src = await PDFDocument.load(readFileSync(OFFICE.test(path) ? await office(path, work) : path), { ignoreEncryption: true });
          for (const p of await pdf.copyPages(src, src.getPageIndices())) pdf.addPage(p);
        } else skip(path, 'not a photo, PDF or Office file');
      } catch (e) {
        skip(path, e.message);
      }
    }
    if (!pdf.getPageCount()) throw new Error(`Nothing could be turned into a PDF${skipped.length ? `: ${skipped.join('; ')}` : ''}.`);
    return { bytes: await pdf.save(), pages: pdf.getPageCount(), skipped, skippedPaths };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
