// fixplan-k F0.4/F0.9 on the web: the bundled tutor (tutor/dist/server.js, no disk at run time) has the figure_spec
// tool and its guides, and a session's unit preloads that unit's figure guides into the prompt.
//   agentFor({ record, unit? }) — unit is the session row's unit code ("EMM 302"); the bundle looks up the title.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STUDY = fileURLToPath(new URL('../../', import.meta.url));
const load = () => import(pathToFileURL(`${STUDY}tutor/dist/server.js`).href);
const now = '2026-12-10T09:00:00.000Z';
const base = { id: 'chat_fig', title: 'Beams', createdAt: now, updatedAt: now, messages: [] };
const RECORDS = {
  prober: base,
  teacher: JSON.parse(readFileSync(new URL('../fixtures/tutor/teach.record.json', import.meta.url), 'utf8')),
  practice: { ...base, kind: 'practice' },
};
const textOf = (r) => JSON.stringify(r);

test('every web agent has figure_spec', async () => {
  const { agentFor } = await load();
  for (const [kind, record] of Object.entries(RECORDS)) assert.ok(agentFor({ record }).tools.includes('figure_spec'), kind);
});

test('figure_spec returns the beam guide from the bundle (no disk), and the catalog for an unknown kind', async () => {
  const { agentFor } = await load();
  const { agent } = agentFor({ record: RECORDS.teacher });
  const tool = agent.state.tools.find((t) => t.name === 'figure_spec');
  assert.ok(tool, 'figure_spec not on the live agent');
  const beam = textOf(await tool.execute('t1', { kind: 'beam' }));
  assert.match(beam, /```fbd/);
  assert.match(beam, /claimed/);
  const cat = textOf(await tool.execute('t2', { kind: 'nope' }));
  for (const k of ['beam', 'circuit', 'mechanism']) assert.match(cat, new RegExp(k));
});

test('a session unit preloads its guides; no unit, no guides', async () => {
  const { agentFor } = await load();
  for (const [kind, record] of Object.entries(RECORDS)) {
    const withUnit = agentFor({ record, unit: 'EMM 302' }).systemPrompt;
    assert.match(withUnit, /Figure guides for EMM 302 Solid and Structural Mechanics I/, kind);
    assert.ok(!/Figure guides for/.test(agentFor({ record }).systemPrompt), `${kind} without a unit`);
  }
});

test('the turn route passes the session row\'s unit to the turn', () => {
  const src = readFileSync(`${STUDY}server/tutor-routes.js`, 'utf8');
  assert.match(src, /runTurn\(\{[^}]*unit: row\.unit/);
  const turn = readFileSync(`${STUDY}tutor/web/turn.ts`, 'utf8');
  assert.match(turn, /agentFor\(\{[^}]*unit/);
});

test('figure slider labels wrap instead of being cut off ("Compression ratio r" must stay readable)', () => {
  const css = readFileSync(`${STUDY}web/src/styles.css`, 'utf8');
  const rule = css.match(/\.md-fbd-label\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.ok(rule, 'the .md-fbd-label rule exists');
  assert.doesNotMatch(rule, /ellipsis|nowrap/);
});
