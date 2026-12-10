// Figure coverage for every unit in the hub (lib/units.json, all years): which diagrams each unit needs, which Crux
// draws, and which drawers are missing, ranked by how many units want them. Writes docs/FIGURE-COVERAGE.md.
//   node tools/unit-coverage.js
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { coverage } from '../server/figure-coverage.js';

const units = JSON.parse(readFileSync(fileURLToPath(new URL('../../lib/units.json', import.meta.url)), 'utf8'));
const { rows, ranked, unmatched } = coverage(units);

const lines = [
  '# Figure coverage by unit',
  '',
  `Made by \`node tools/unit-coverage.js\` from the hub's ${rows.length} units. The needs come from each unit's title, so treat a row as a lead, not a verdict.`,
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
  ...rows.filter((r) => r.covered.length || r.missing.length).map((r) => `| ${r.code} | ${r.title} | ${[...new Set(r.covered.map((c) => c.drawer))].join(', ') || '—'} | ${r.missing.join('; ') || '—'} |`),
  '',
  `## No diagram need found (${unmatched.length})`,
  '',
  unmatched.join(', '),
  '',
];
writeFileSync(fileURLToPath(new URL('../docs/FIGURE-COVERAGE.md', import.meta.url)), lines.join('\n'));
console.log(`${rows.length} units. Missing drawers:`);
for (const g of ranked) console.log(`  ${String(g.units).padStart(3)}  ${g.need}`);
console.log(`  ${unmatched.length} units with no diagram need found. Report: docs/FIGURE-COVERAGE.md`);
