// fixplan-j D1: copy the Harness tutor files into study/tutor/src/ and record what was copied in study/tutor/PIN.json.
// Copies from the learnharness working tree (nothing is committed during the port), so PIN.json keeps the commit,
// whether the tree had uncommitted changes, and a hash of every copied file.
//   node tools/sync-tutor.js           copy SYNC_LIST, write PIN.json
//   node tools/sync-tutor.js --check   exit 1 if study/tutor/src differs from PIN.json (or, when the learnharness
//                                      checkout is here, from its files)
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const STUDY = fileURLToPath(new URL('../', import.meta.url));
export const LH = process.env.LEARNHARNESS_DIR || 'C:/Users/grego/Downloads/Projects & Dev/LearnHarness/learnharness';
export const DEST = join(STUDY, 'tutor', 'src');
export const PIN = join(STUDY, 'tutor', 'PIN.json');

// fixplan-j §3.2. Folders copy whole. U1 may add a file here when an import needs it, and says so in its report.
export const SYNC_LIST = [
  'src/core/contracts.ts', 'src/core/contracts', 'src/core/content-reader.ts', 'src/core/native-messages.ts', 'src/core/input-events.ts',
  'src/core/phases.ts', 'src/core/plan-tree.ts', 'src/core/plan-blocks.ts', 'src/core/question-core.ts',
  'src/core/answer-presentation.ts', 'src/core/argument-heal.ts', 'src/core/math-delims.ts', 'src/core/pending.ts',
  'src/core/settings.ts', 'src/core/tool-parts.ts', 'src/core/view.ts',
  'src/agent/teacher-agent.ts', 'src/agent/tools.ts', 'src/agent/tool-execute.ts', 'src/agent/prompt-segments.ts',
  'src/agent/source-documents.ts', 'src/agent/system-prompt.md', 'src/agent/prompts',
  'src/agent/tools/plan.ts', 'src/agent/tools/probe.ts', 'src/agent/tools/practice.ts', 'src/agent/tools/heal.ts',
  'src/agent/tools/mermaid-plan.ts', 'src/agent/tools/figure-spec.ts',
  'src/server/turn-service.ts', 'src/server/pi/ui-stream.ts', 'src/server/pi/call-ids.ts',
  'lib/mechanics', 'lib/slider', 'components/lesson-slider.tsx', 'components/truss-cut.tsx', 'components/figure-check.tsx', 'lib/skills', 'components/skill-chart.tsx', 'lib/pdf-view', 'lib/crux-trial.ts',
  // Added by U1: imports the copy needs (pure, no fs).
  'src/core/chains.ts', 'src/core/value-debris.ts', 'src/core/calibration.ts', 'src/core/compaction.ts', 'lib/code/cases.ts',
  // The context sidebar's reference matching (pure).
  'lib/document-refs.ts',
];

// The copy is text. Git may give it Windows or Unix line endings, so they never count as a difference.
const sha = (buf) => createHash('sha1').update(buf.toString('latin1').replaceAll('\r\n', '\n'), 'latin1').digest('hex');
function walk(root, rel) {
  const full = join(root, rel);
  if (!existsSync(full)) return [];
  if (!statSync(full).isDirectory()) return [rel];
  return readdirSync(full).flatMap((n) => walk(root, `${rel}/${n}`));
}
export const expand = (root) => SYNC_LIST.flatMap((p) => walk(root, p)).sort();

export function hashTree(root) {
  return Object.fromEntries(expand(root).map((f) => [f, sha(readFileSync(join(root, f)))]));
}

/** Differences between two {file: hash} maps, as readable lines. */
export function diffHashes(want, have) {
  const out = [];
  for (const f of Object.keys(want)) if (!(f in have)) out.push(`missing ${f}`); else if (want[f] !== have[f]) out.push(`changed ${f}`);
  for (const f of Object.keys(have)) if (!(f in want)) out.push(`extra ${f}`);
  return out;
}

function sync() {
  if (!existsSync(LH)) throw new Error(`No learnharness checkout at ${LH} (set LEARNHARNESS_DIR).`);
  const missing = SYNC_LIST.filter((p) => !existsSync(join(LH, p)));
  if (missing.length) throw new Error(`Not in learnharness: ${missing.join(', ')}`);
  rmSync(DEST, { recursive: true, force: true });
  for (const f of expand(LH)) {
    mkdirSync(dirname(join(DEST, f)), { recursive: true });
    cpSync(join(LH, f), join(DEST, f));
  }
  const commit = execFileSync('git', ['-C', LH, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const dirty = execFileSync('git', ['-C', LH, 'status', '--porcelain', '--', ...SYNC_LIST], { encoding: 'utf8' }).trim() !== '';
  writeFileSync(PIN, `${JSON.stringify({ commit, dirty, syncedAt: new Date().toISOString(), files: hashTree(DEST) }, null, 2)}\n`);
  console.log(`Copied ${expand(DEST).length} files from ${commit.slice(0, 8)}${dirty ? ' (with uncommitted changes)' : ''}.`);
}

function check() {
  if (!existsSync(PIN)) { console.error('No tutor/PIN.json: run node tools/sync-tutor.js'); return 1; }
  const pin = JSON.parse(readFileSync(PIN, 'utf8'));
  const problems = diffHashes(pin.files, hashTree(DEST)).map((l) => `study/tutor/src vs PIN: ${l}`);
  if (existsSync(LH)) problems.push(...diffHashes(pin.files, hashTree(LH)).map((l) => `learnharness vs PIN: ${l}`));
  if (problems.length) { console.error(problems.join('\n')); return 1; }
  console.log(`study/tutor/src matches PIN (${Object.keys(pin.files).length} files${existsSync(LH) ? ', and learnharness' : ''}).`);
  return 0;
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  if (process.argv.includes('--check')) process.exit(check());
  sync();
}
