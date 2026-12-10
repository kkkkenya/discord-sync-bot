// Audit recorded tutor lessons from any unit (server/lesson-audit.js does the checking).
//   node tools/lesson-audit.js                 every Harness lesson on this laptop (%APPDATA%/Crux/data/chats)
//   node tools/lesson-audit.js <file|dir> ...  chat JSON files, or folders of them
//   node tools/lesson-audit.js --since 2026-12-10   only lessons changed on or after that day
// Prints each lesson's step-by-step shape and what a student would see broken, then a count by kind.
// Exit 1 when anything is broken, so it can gate a release.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { auditLesson } from '../server/lesson-audit.js';

const args = process.argv.slice(2);
const sinceAt = args.indexOf('--since');
const since = sinceAt >= 0 ? new Date(args[sinceAt + 1]).getTime() : 0;
const paths = args.filter((a, i) => !a.startsWith('--') && (sinceAt < 0 || i !== sinceAt + 1));
const roots = paths.length ? paths : [join(process.env.APPDATA || '', 'Crux', 'data', 'chats')];

const files = roots.flatMap((p) => {
  if (!existsSync(p)) return [];
  return statSync(p).isDirectory() ? readdirSync(p).filter((n) => n.endsWith('.json')).map((n) => join(p, n)) : [p];
}).filter((f) => statSync(f).mtimeMs >= since);

const totals = {};
let broken = 0;
for (const f of files) {
  let chat;
  try { chat = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
  const messages = chat.messages || chat.view?.messages || [];
  if (!messages.length) continue;
  const { findings, shape } = auditLesson(messages);
  const title = (chat.title || f).replace(/\s+/g, ' ').slice(0, 70);
  const steps = `${shape.questions} questions, ${shape.probedFirst ? 'probed first' : 'no probe first'}, ${shape.plan ? 'plan drawn' : 'no plan'}, ${shape.figures} figures`;
  console.log(`\n${title}\n  ${steps}`);
  for (const x of findings) {
    totals[x.kind] = (totals[x.kind] || 0) + 1;
    console.log(`  ${x.kind.padEnd(16)} ${x.where}: ${x.detail}`);
  }
  if (findings.length) broken += 1;
}
console.log(`\n${files.length} lessons read, ${broken} with problems.`);
for (const [k, n] of Object.entries(totals).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${n}`);
process.exit(broken ? 1 : 0);
