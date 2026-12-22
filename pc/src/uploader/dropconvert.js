// The Drop folder turns photos and Office files into PDFs before they're posted, so they open in Crux's viewer:
//   a PowerPoint or Word file              → a PDF of the same name, next to it
//   photos in a folder ("EMM 302 CAT 2023") → one PDF named after the folder, in file-name order
//   a photo straight in Drop, WhatsApp\<group> or Dashboard\[unit] → a one-page PDF (those folders are filled by the
//     bots with unrelated photos); WhatsApp photos sent together under one caption → one PDF named after it
// A file is left until it hasn't changed for SETTLE ms (Google Drive may still be syncing it; a folder of photos
// may still be filling). The originals move to Done\Originals\YYYY-MM; the uploader posts the PDFs (it leaves
// photos and Office files in Drop to this). Runs every minute with the Drop scan. A conversion that fails, or leaves a
// photo out, is tried 3 times; what still can't be used goes to Problems with a note.
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { IMAGE, OFFICE, makePdf, naturally, officeToPdf } from '../convert.js';
import { markPosted, noteMade } from './fromcrux.js';
import { donePath, monthOf, skip } from './scanner.js';

export const SETTLE = 2 * 60e3;
export const converts = (path) => IMAGE.test(path) || OFFICE.test(path);

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (skip(p)) continue; // temp and hidden files, SKIP_FOLDERS: the same rules as the scanner
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

// fileName() in whatsapp/src/plan.js: "<caption or Photo> 2026-12-01 09-14 <id>"
const SENT = /^(.*\S) (\d{4}-\d{2}-\d{2}) (\d{2})-(\d{2}) [a-z0-9]{1,6}(?: \(\d+\))?$/i;
const TOGETHER = 10 * 60e3;

// Loose photos in one folder, grouped: those with the same caption sent within minutes of each other are one paper.
// Uncaptioned ones ("Photo …") can't be told apart, so each stays on its own.
function together(photos, mtime) {
  const groups = [];
  const open = new Map(); // caption -> the group still being added to
  const sent = photos.map((p) => {
    const m = basename(p, extname(p)).match(SENT);
    return m && !/^photo$/i.test(m[1]) ? { p, caption: m[1].toLowerCase(), at: Date.parse(`${m[2]}T${m[3]}:${m[4]}:00Z`), name: `${m[1]} ${m[2]} ${m[3]}-${m[4]}` } : { p };
  }).sort((a, b) => (a.at || 0) - (b.at || 0) || mtime(a.p) - mtime(b.p) || naturally(a.p, b.p));
  for (const x of sent) {
    const g = x.caption && open.get(x.caption);
    if (g && x.at - g.last <= TOGETHER) { g.from.push(x.p); g.last = x.at; continue; }
    const made = { from: [x.p], last: x.at, name: x.name };
    groups.push(made);
    if (x.caption) open.set(x.caption, made);
  }
  return groups.map((g) => ({ from: g.from, name: g.from.length > 1 ? g.name : basename(g.from[0], extname(g.from[0])) }));
}

// What to make, from the files in Drop now: [{ out, from: [paths] }]. Pure, so it can be tested.
export function plan(drop, files, mtime, now) {
  const jobs = [];
  const settled = (list) => list.every((f) => now - mtime(f) >= SETTLE);
  for (const f of files.filter((x) => OFFICE.test(x) && settled([x]))) jobs.push({ out: join(dirname(f), `${basename(f, extname(f))}.pdf`), from: [f] });
  const byFolder = new Map();
  for (const f of files.filter((x) => IMAGE.test(x))) byFolder.set(dirname(f), [...(byFolder.get(dirname(f)) || []), f]);
  for (const [folder, photos] of byFolder) {
    const [top, ...below] = relative(drop, folder).split(sep);
    const bot = ['whatsapp', 'dashboard'].includes(top.toLowerCase()) && below.length <= 1;
    if (!top || bot) {
      const groups = top.toLowerCase() === 'whatsapp' ? together(photos, mtime) : photos.map((p) => ({ from: [p], name: basename(p, extname(p)) }));
      for (const g of groups) if (settled(g.from)) jobs.push({ out: join(folder, `${g.name}.pdf`), from: g.from });
    } else if (settled(photos)) jobs.push({ out: join(folder, `${basename(folder)}.pdf`), from: photos.sort(naturally) });
  }
  return jobs;
}

const TRIES = 3;
const failures = new Map(); // a job's files -> times it has failed this run
const converted = new Set(); // already in a PDF, but the original couldn't be moved yet

export async function convertDrop(dumper, log = console.log, { make = makePdf, now = Date.now() } = {}) {
  if (!existsSync(dumper.drop)) return 0;
  const jobs = plan(dumper.drop, walk(dumper.drop), (f) => statSync(f).mtimeMs, now);
  const originals = (f) => donePath(join(dumper.done, 'Originals'), basename(f), monthOf());
  const move = (f, dest) => {
    try {
      mkdirSync(dirname(dest), { recursive: true });
      renameSync(f, dest);
      return true;
    } catch (e) {
      console.error(`couldn't move ${basename(f)} out of Drop: ${e.message}`);
      return false;
    }
  };
  const toProblems = async (f, why) => { // so it isn't tried every minute
    const dest = donePath(dumper.problems, basename(f), '');
    if (move(f, dest)) writeFileSync(`${dest}.txt`, `${basename(f)} couldn't be turned into a PDF: ${why}\r\n`);
    await markPosted(f, 'failed', log).catch((e) => console.error('credit:', e.message));
  };
  for (const job of jobs) {
    const left = job.from.filter((f) => !converted.has(f));
    for (const f of job.from) if (converted.has(f) && move(f, originals(f))) converted.delete(f);
    if (left.length < job.from.length) continue; // any new ones are planned on their own next time
    let out = job.out;
    for (let n = 2; existsSync(out); n++) out = job.out.replace(/\.pdf$/i, ` (${n}).pdf`);
    const key = job.from.join('|');
    const tried = (failures.get(key) || 0) + 1;
    try {
      const { bytes, skipped = [], skippedPaths = [] } = await make(job.from, { office: officeToPdf });
      // a photo that can't be read may only be still syncing: wait for it before making the PDF without it
      if (skippedPaths.length && tried < TRIES) throw new Error(`couldn't read ${skipped.join('; ')}`);
      writeFileSync(out, bytes);
      const good = job.from.filter((f) => !skippedPaths.includes(f));
      noteMade(good, out);
      for (const f of good) if (!move(f, originals(f))) converted.add(f);
      for (const f of skippedPaths) await toProblems(f, skipped.join('; '));
      if (skippedPaths.length) log(`⚠️ Left out of ${basename(out)} and moved to Problems: ${skipped.join('; ')}`);
      failures.delete(key);
      console.log(`↻ ${good.length} file${good.length === 1 ? '' : 's'} → ${basename(out)}`);
    } catch (e) {
      if (tried < TRIES) {
        failures.set(key, tried);
        console.error(`couldn't make ${basename(out)} (try ${tried} of ${TRIES}): ${e.message}`);
        continue;
      }
      failures.delete(key);
      log(`⚠️ Couldn't make ${basename(out)} from ${job.from.map((f) => basename(f)).join(', ')}: ${e.message}`);
      for (const f of job.from) await toProblems(f, e.message);
    }
  }
  return jobs.length;
}
