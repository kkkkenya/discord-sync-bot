// Build "<unit> figure index.md" for each unit folder of Hub PDFs (server/figure-index.js does the reading).
//   node tools/figure-index.js [hub folder] [--out <folder>]
// The hub folder holds one folder per unit (default: Documents\Crux\Hub, or OneDrive\Documents\Crux\Hub). Each index
// is written into its unit folder, or into --out. Needs pdftotext (poppler) on PATH. Prints a count per unit.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { figuresOnPages, indexMarkdown } from '../server/figure-index.js';

const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const outDir = outAt >= 0 ? args[outAt + 1] : null;
const home = process.env.USERPROFILE || process.env.HOME || '';
const root = args.find((a, i) => !a.startsWith('--') && i !== outAt + 1)
  || [join(home, 'Documents', 'Crux', 'Hub'), join(home, 'OneDrive', 'Documents', 'Crux', 'Hub')].find(existsSync);
if (!root || !existsSync(root)) { console.error('No Hub folder found. Pass it: node tools/figure-index.js <folder>'); process.exit(1); }

const pdfsIn = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? pdfsIn(p) : /\.pdf$/i.test(n) ? [p] : [];
});

function pageTexts(file) {
  try {
    // pdftotext puts a form feed between pages
    const text = execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], { maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8');
    return text.split('\f').slice(0, -1);
  } catch {
    return null;
  }
}

let total = 0;
for (const unit of readdirSync(root).filter((n) => statSync(join(root, n)).isDirectory())) {
  const files = [];
  for (const pdf of pdfsIn(join(root, unit))) {
    const pages = pageTexts(pdf);
    if (!pages) { console.log(`  could not read ${basename(pdf)}`); continue; }
    files.push({ name: basename(pdf), ...figuresOnPages(pages) });
  }
  if (!files.length) continue;
  const dest = outDir || join(root, unit);
  mkdirSync(dest, { recursive: true });
  writeFileSync(join(dest, `${unit} figure index.md`), indexMarkdown(unit, files));
  const n = files.reduce((a, f) => a + f.figures.length, 0);
  const scanned = files.reduce((a, f) => a + f.scanned.length, 0);
  total += n;
  console.log(`${unit}: ${files.length} PDFs, ${n} figures indexed, ${scanned} scanned pages with no text`);
}
console.log(`${total} figures in all.`);
