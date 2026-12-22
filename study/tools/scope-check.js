// fixplan-j scope check: did a unit touch only its own files?
// Nothing is committed during the port, so "changed" means: different from the baseline snapshot of file hashes
// taken when the wave started (tools/scope-baseline.json, local only).
//   node tools/scope-check.js --baseline        snapshot both repos now (the orchestrator, at the start of a wave)
//   node tools/scope-check.js U3                 fail if anything changed outside U3's files (or in test/units/)
//   node tools/scope-check.js U1 U4              a wave: anything outside both units fails
//   node tools/scope-check.js all                every unit's files allowed (the final gate)
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HUB = fileURLToPath(new URL('../../', import.meta.url)); // discord-sync-bot/
const LH = process.env.LEARNHARNESS_DIR || 'C:/Users/grego/Downloads/Projects & Dev/LearnHarness/learnharness';
const BASELINE = fileURLToPath(new URL('scope-baseline.json', import.meta.url));

// Unit file globs (fixplan-j §5). `lh:` = the learnharness repo. Checks in study/test/units/ belong to no unit.
export const UNITS = {
  U1: ['study/tutor/**', 'study/tools/sync-tutor.js', 'study/tools/build-tutor.js', 'study/package.json', 'study/package-lock.json', '.gitignore'],
  U2: ['study/server/tutor-store.js', 'supabase/crux.sql'],
  U3: ['study/web/src/session/**', 'study/web/src/md/**', 'study/web/src/styles.css', 'study/tools/tutor-e2e.js', 'study/package.json', 'study/package-lock.json'],
  U4: ['study/web/src/Nav.jsx', 'study/web/src/App.jsx', 'study/web/src/route.js', 'study/web/src/icons.jsx', 'study/web/src/nav-items.js', 'study/web/src/MoreSheet.jsx', 'study/web/src/StartStudying.jsx', 'study/web/src/styles.css'],
  U5: ['study/server/intake.js', 'study/server/routes.js', 'study/server/defs.js', 'study/web/src/Intake.jsx', 'study/web/src/StudyPlan.jsx', 'study/web/src/PlanPages.jsx', 'study/web/src/Today.jsx'],
  U6: ['lh:src/agent/prompts/shared/**', 'lh:src/agent/prompt-segments.ts', 'lh:components/**', 'lh:app/globals.css', 'lh:electron/main.cjs'],
  U7: ['study/server/tutor-routes.js', 'study/server/ai-relay.js', 'study/api/router.js', 'study/tutor/web/**', 'study/vercel.json', 'study/AGENTS.md', 'study/package.json', 'study/package-lock.json'],
  U8: ['study/web/src/session/**', 'study/web/src/StartStudying.jsx', 'study/web/src/StudyPlan.jsx', 'study/web/src/Settings.jsx', 'study/web/src/styles.css', 'study/server/index.js', 'study/server/tutor-routes.js', 'study/server/tutor-memory-store.js', 'study/tools/tutor-e2e.js', 'study/docs/versions/**', 'study/package.json'],
  W1: ['study/web/src/study/**', 'study/web/src/session/**', 'study/web/src/App.jsx', 'study/web/src/Nav.jsx', 'study/web/src/nav-items.js', 'study/web/src/StartStudying.jsx', 'study/web/src/StudyPlan.jsx', 'study/web/src/PlanPages.jsx', 'study/web/src/icons.jsx', 'study/web/src/styles.css', 'study/tools/tutor-e2e.js', 'study/package.json', 'study/package-lock.json'],
  W2: ['study/server/tutor-routes.js', 'study/server/weak-spots.js', 'study/server/ai-relay.js', 'study/server/ai.js', 'study/server/index.js', 'study/server/defs.js', 'study/tutor/web/**', 'study/AGENTS.md'],
  D1: ['study/web/src/**', 'study/tools/tutor-e2e.js', 'study/shots/**'],
  F1: ['study/web/src/hub/**', 'study/web/src/study/**', 'study/web/src/AddToHub.jsx', 'study/web/src/App.jsx', 'study/web/src/nav-items.js', 'study/web/src/UnitNotes.jsx', 'study/web/src/styles.css', 'study/web/src/icons.jsx', 'study/tools/tutor-e2e.js', 'study/shots/**'],
};
const ORCHESTRATOR_ONLY = ['study/test/units/**', 'study/test/fixtures/tutor/**', 'study/tools/scope-check.js', 'lh:tests/web-port-*.test.ts', 'lh:tests/web-port-*.test.tsx'];
// never compared: build output, logs, local data, the baseline itself
const IGNORE = ['study/tutor/dist/**', 'study/tools/scope-baseline.json', 'study/shots/**', '**/node_modules/**'];

export function globRe(glob) {
  const re = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*');
  return new RegExp(`^${re}$`);
}
const matches = (globs, file) => globs.some((g) => globRe(g).test(file));

function listFiles(root, prefix) {
  if (!existsSync(root)) return [];
  const out = execFileSync('git', ['-C', root, 'ls-files', '-co', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 64 << 20 });
  return out.split('\n').filter(Boolean).map((f) => ({ key: prefix + f, path: join(root, f) }));
}

function snapshot() {
  const files = [...listFiles(HUB, ''), ...listFiles(LH, 'lh:')].filter((f) => !matches(IGNORE, f.key));
  const map = {};
  for (const f of files) {
    try { map[f.key] = createHash('sha1').update(readFileSync(f.path)).digest('hex'); } catch { /* deleted between listing and reading */ }
  }
  return map;
}

export function changed(before, now) {
  const keys = new Set([...Object.keys(before), ...Object.keys(now)]);
  return [...keys].filter((k) => before[k] !== now[k]).sort();
}

export function judge(files, units) {
  const allowed = units.flatMap((u) => UNITS[u]);
  const bad = [];
  for (const f of files) {
    if (matches(ORCHESTRATOR_ONLY, f)) bad.push(`${f} (a check: only the orchestrator edits these)`);
    else if (!matches(allowed, f)) {
      const owner = Object.keys(UNITS).filter((u) => matches(UNITS[u], f));
      bad.push(owner.length ? `${f} (belongs to ${owner.join(', ')})` : `${f} (in no unit)`);
    }
  }
  return bad;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  if (args[0] === '--baseline') {
    writeFileSync(BASELINE, JSON.stringify(snapshot()));
    console.log('Baseline saved.');
  } else {
    if (!args.length) { console.error('Usage: node tools/scope-check.js --baseline | U1 [U4] | all'); process.exit(2); }
    const units = args[0] === 'all' ? Object.keys(UNITS) : args;
    const unknown = units.filter((u) => !UNITS[u]);
    if (unknown.length) { console.error(`Unknown unit: ${unknown.join(', ')}`); process.exit(2); }
    if (!existsSync(BASELINE)) { console.error('No baseline. The orchestrator runs --baseline at the start of the wave.'); process.exit(2); }
    const files = changed(JSON.parse(readFileSync(BASELINE, 'utf8')), snapshot());
    const bad = judge(files, units);
    console.log(`${files.length} file(s) changed since the baseline.`);
    if (bad.length) { console.error(`Outside ${units.join(' + ')}:\n  ${bad.join('\n  ')}`); process.exit(1); }
    console.log(`All inside ${units.join(' + ')}.`);
  }
}
