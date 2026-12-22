// Moves the Hub Dumper folder to another Google Drive account (owner, 2026-12-05: the old Drive is full).
//   node ops/switch-drive.js H              show what would happen (nothing changes)
//   node ops/switch-drive.js H --yes        do it
// What it does with --yes:
//   1. stops the PC bots (supervisor and children) so nothing writes to Drop while files move,
//   2. makes <H>:\My Drive\Hub Dumper with Drop, Done, Problems, Sources,
//   3. moves what's waiting in the old Drop and Problems there (copy, check the size, then delete the old copy),
//   4. points DUMPER_DIR in pc/.env at the new folder and adds the old Sources folder to WATCH_DIRS, so the shared
//      folders shortcut there are still read (reading takes no space on the full Drive),
//   5. starts the bots again (Task Scheduler task 'Engineering Hub bots').
// Done (files already posted) stays on the old Drive: it's an archive, and copying it would fill the new one.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { holderPid, isHeld } from '../lib/one-copy.js';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

/** pc/.env text with some values replaced or added; every other line kept as it is. */
export function updateEnvText(text, changes) {
  const left = new Map(Object.entries(changes));
  const lines = text.split(/\r?\n/).map((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (!m || !left.has(m[1])) return line;
    const v = left.get(m[1]); left.delete(m[1]);
    return `${m[1]}=${v}`;
  });
  while (lines.length && lines.at(-1) === '') lines.pop();
  for (const [k, v] of left) lines.push(`${k}=${v}`);
  return lines.join('\r\n') + '\r\n';
}

/** WATCH_DIRS with one more folder, unless it's already there (any case, any trailing slash). */
export function addWatchDir(watch, dir) {
  const list = String(watch || '').split(';').map((d) => d.trim()).filter(Boolean);
  const norm = (d) => d.replace(/[\\/]+$/, '').toLowerCase();
  return list.some((d) => norm(d) === norm(dir)) ? list.join(';') : [...list, dir].join(';');
}

function files(dir) {
  const out = [];
  const walk = (d) => { let l = []; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of l) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.isFile()) out.push(p); } };
  walk(dir);
  return out;
}
const gb = (n) => `${(n / 1073741824).toFixed(2)} GB`;

function moveTree(from, to) {
  let moved = 0, failed = 0;
  for (const src of files(from)) {
    if (src.endsWith('.part')) continue;
    let dest = path.join(to, path.relative(from, src));
    for (let n = 2; fs.existsSync(dest); n++) dest = path.join(to, path.relative(from, src)).replace(/(\.[^.\\]+)?$/, (e) => ` (${n})${e || ''}`);
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, `${dest}.part`);
      if (fs.statSync(`${dest}.part`).size !== fs.statSync(src).size) throw new Error('size differs after copying');
      fs.renameSync(`${dest}.part`, dest);
      fs.rmSync(src);
      moved++;
    } catch (e) {
      fs.rmSync(`${dest}.part`, { force: true });
      console.log(`  couldn't move ${path.relative(from, src)}: ${e.message} (left where it was)`);
      failed++;
    }
  }
  return { moved, failed };
}

async function main() {
  const letter = (process.argv[2] || '').replace(/[:\\/]+$/, '').toUpperCase();
  const yes = process.argv.includes('--yes');
  if (!/^[D-Z]$/.test(letter)) { console.log('Say which drive the new account is on, e.g.: node ops/switch-drive.js H'); process.exit(1); }
  const envFile = path.join(ROOT, 'pc', '.env');
  const envText = fs.readFileSync(envFile, 'utf8');
  const env = parseEnv(envText);
  const oldHome = env.DUMPER_DIR || 'G:\\My Drive\\Hub Dumper';
  const newHome = `${letter}:\\My Drive\\Hub Dumper`;
  if (!fs.existsSync(`${letter}:\\My Drive`)) { console.log(`${letter}:\\My Drive isn't there. Is the new account signed in to Google Drive, on ${letter}:?`); process.exit(1); }
  if (path.resolve(oldHome).toLowerCase() === path.resolve(newHome).toLowerCase()) { console.log(`DUMPER_DIR is already ${newHome}. Nothing to do.`); return; }
  const oldSources = path.join(oldHome, 'Sources');
  const waiting = ['Drop', 'Problems'].map((f) => ({ f, list: files(path.join(oldHome, f)).filter((p) => !p.endsWith('.part')) }));
  console.log(`From: ${oldHome}\nTo:   ${newHome}`);
  for (const w of waiting) console.log(`  ${w.f}: ${w.list.length} files, ${gb(w.list.reduce((n, p) => n + fs.statSync(p).size, 0))} to move`);
  console.log(`  Done stays on the old Drive (already posted).\n  pc/.env: DUMPER_DIR=${newHome}; WATCH_DIRS gets ${fs.existsSync(oldSources) ? oldSources : '(no old Sources folder)'}`);
  if (!yes) { console.log('\nNothing changed. Run again with --yes to do it.'); return; }

  // 1. stop the bots
  const lock = path.join(ROOT, 'ops', 'data', 'supervise.lock');
  const pid = await isHeld(lock) ? String(holderPid(lock)) : ''; // a stale lock may name another program: never kill that
  if (pid) { try { execFileSync('taskkill', ['/PID', pid, '/T', '/F'], { stdio: 'ignore' }); console.log('Stopped the PC bots.'); } catch { console.log('The bots were not running.'); } }
  // 2. the new folders
  for (const f of ['Drop', 'Done', 'Problems', 'Sources']) fs.mkdirSync(path.join(newHome, f), { recursive: true });
  const readme = path.join(oldHome, 'README.txt');
  if (fs.existsSync(readme) && !fs.existsSync(path.join(newHome, 'README.txt'))) fs.copyFileSync(readme, path.join(newHome, 'README.txt'));
  // 3. move what's waiting
  for (const w of waiting) {
    const r = moveTree(path.join(oldHome, w.f), path.join(newHome, w.f));
    console.log(`${w.f}: moved ${r.moved}${r.failed ? `, ${r.failed} left behind` : ''}.`);
  }
  // 4. pc/.env
  const changes = { DUMPER_DIR: newHome };
  if (fs.existsSync(oldSources)) changes.WATCH_DIRS = addWatchDir(env.WATCH_DIRS, oldSources);
  fs.writeFileSync(`${envFile}.bak`, envText);
  fs.writeFileSync(envFile, updateEnvText(envText, changes));
  console.log('pc/.env updated (the old one is pc/.env.bak).');
  // 5. start the bots again
  try { execFileSync('powershell', ['-NoProfile', '-Command', "Start-ScheduledTask -TaskName 'Engineering Hub bots'"], { stdio: 'ignore' }); console.log('Started the PC bots again.'); }
  catch { console.log("Couldn't start the bots: run  powershell -File ops/install-task.ps1  or restart the PC."); }
}

if (import.meta.main) main().catch((e) => { console.error(e.message); process.exit(1); });
