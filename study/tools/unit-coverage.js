// Figure coverage for every unit in the hub (lib/units.json, all years): which diagrams each unit needs, which Crux
// draws, and which drawers are missing, ranked by how many units want them. Writes docs/FIGURE-COVERAGE.md.
//   node tools/unit-coverage.js
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { coverage } from '../server/figure-coverage.js';
import { KINDS } from '../tutor/src/lib/mechanics/index.ts';

const units = JSON.parse(readFileSync(fileURLToPath(new URL('../../lib/units.json', import.meta.url)), 'utf8'));
const { rows, ranked, unmatched, byDept } = coverage(units, KINDS);
const built = new Set(KINDS);
const drawnOf = (r) => [...new Set(r.covered.flatMap((c) => c.kinds.filter((k) => k === 'mermaid' || built.has(k))))].join(', ') || '—';
const topMissing = (missing, limit = 4) => Object.entries(missing)
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  .slice(0, limit)
  .map(([need, count]) => `${need} (${count})`)
  .join('; ') || '—';
const deptEntries = Object.entries(byDept).sort((a, b) => a[0].localeCompare(b[0]));

const lines = [
  '# Figure coverage by unit',
  '',
  `Made by \`node tools/unit-coverage.js\` from the hub's ${rows.length} units. The needs come from each unit's title, so treat a row as a lead, not a verdict.`,
  '',
  '## By department',
  '',
  '| Dept | Units | Matched | Unmatched | Top missing needs |',
  '|---|---|---|---|---|',
  ...deptEntries.map(([dept, d]) => `| ${dept} | ${d.units} | ${d.matched} | ${d.unmatched.join(', ') || '—'} | ${topMissing(d.missing)} |`),
  '',
  '## Missing drawers, by how many units need them',
  '',
  '| Diagram | Units | Some of them |',
  '|---|---|---|',
  ...ranked.map((g) => `| ${g.need} | ${g.units} | ${g.codes.slice(0, 6).join(', ')}${g.codes.length > 6 ? ', …' : ''} |`),
  '',
  '## Each unit',
  '',
  '| Unit | Title | Drawn now | Not drawn yet |',
  '|---|---|---|---|',
  ...rows.filter((r) => r.covered.length || r.missing.length).map((r) => `| ${r.code} | ${r.title} | ${drawnOf(r)} | ${r.missing.join('; ') || '—'} |`),
  '',
  `## No diagram need found (${unmatched.length})`,
  '',
  unmatched.join(', '),
  '',
];
writeFileSync(fileURLToPath(new URL('../docs/FIGURE-COVERAGE.md', import.meta.url)), lines.join('\n'));
console.log('By department:');
console.log('  Dept  Units  Matched  Unmatched | Top missing needs');
for (const [dept, d] of deptEntries) {
  const unm = d.unmatched.join(', ') || '—';
  console.log(`  ${dept.padEnd(4)}  ${String(d.units).padStart(5)}  ${String(d.matched).padStart(7)}  ${unm} | ${topMissing(d.missing)}`);
}
console.log('');
console.log(`${rows.length} units. Missing drawers:`);
for (const g of ranked) console.log(`  ${String(g.units).padStart(3)}  ${g.need}`);
console.log(`  ${unmatched.length} units with no diagram need found. Report: docs/FIGURE-COVERAGE.md`);
