// fixplan-k F0.6: which figure kinds each unit needs, for every department. A need lists the fbd kinds that serve it
// (built or planned); whether it is covered depends on the kinds the engine has, passed in (tools/unit-coverage.js
// passes the engine's KINDS), so the table never goes stale when a kind is added.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unitNeeds, coverage, NEEDS } from '../server/figure-coverage.js';

const BUILT = ['incline', 'beam', 'pulley', 'shaft', 'joint', 'phasor', 'waveform', 'power', 'bode', 'circuit', 'graph', 'mechanism'];
const units = JSON.parse(readFileSync(new URL('../../lib/units.json', import.meta.url), 'utf8'));
const kindsOf = (title) => new Set(unitNeeds(title, BUILT).needs.flatMap((n) => n.kinds));

test('every need names the kinds that serve it, and no row still uses the old drawer field', () => {
  for (const n of NEEDS) {
    assert.ok(Array.isArray(n.kinds) && n.kinds.length > 0, n.need);
    assert.equal(n.drawer, undefined, n.need);
  }
});

test('covered and missing follow the built list, not a hand-kept flag', () => {
  const before = unitNeeds('Mechanics of Machines', BUILT);
  assert.ok(before.covered.some((c) => c.kinds.includes('mechanism')), 'mechanism is built');
  assert.ok(before.missing.includes('gear trains and cam profiles'));
  const after = unitNeeds('Mechanics of Machines', [...BUILT, 'gears', 'cam']);
  assert.ok(!after.missing.includes('gear trains and cam profiles'));
  assert.ok(after.covered.some((c) => c.need === 'gear trains and cam profiles'));
});

test('flowcharts (mermaid) always count as built', () => {
  assert.ok(unitNeeds('Construction Management', []).covered.some((c) => c.kinds.includes('mermaid')));
});

test('civil units map to their planned kinds', () => {
  for (const k of ['frame', 'truss', 'influence']) assert.ok(kindsOf('Theory of Structures I').has(k), `structures: ${k}`);
  assert.ok(kindsOf('Surveying I').has('survey'));
  assert.ok(kindsOf('Surveying III').has('survey'));
  assert.ok(kindsOf('Hydraulics I').has('channel'));
  assert.ok(kindsOf('Soil Mechanics I').has('soil') && kindsOf('Soil Mechanics I').has('mohr'));
  assert.ok(kindsOf('Foundation Engineering I').has('soil'));
  assert.ok(kindsOf('Structural Design I (Studio)').has('rcsection'));
  assert.ok(kindsOf('Highway Engineering I').has('survey'));
  assert.ok(kindsOf('Strength of Materials I').has('mohr'));
});

test('electrical units map to their planned kinds', () => {
  assert.ok(kindsOf('Circuit Theory I').has('netlist'));
  assert.ok(kindsOf('Digital Electronics I').has('logic'));
  assert.ok(kindsOf('Microprocessor Systems and Applications').has('logic'));
  assert.ok(kindsOf('Power Systems II').has('powersys'));
  assert.ok(kindsOf('Power Systems Analysis').has('powersys'));
  assert.ok(kindsOf('Electrical Machines II').has('threephase'));
  assert.ok(kindsOf('Programmable Logic Controllers').has('ladder'));
  assert.ok(kindsOf('Electromagnetic Fields').has('field'));
  assert.ok(kindsOf('Control Systems I').has('control'));
});

test('other departments: thermo, turbomachines, aero, vectors', () => {
  assert.ok(kindsOf('Thermodynamics').has('cycle'));
  assert.ok(kindsOf('Fluid Mechanics I').has('triangle') || kindsOf('Fluid Mechanics I').has('channel'));
  assert.ok(kindsOf('Aircraft Structures II').has('thinwall'));
  assert.ok(kindsOf('Aerodynamics I').has('flight'));
  assert.ok(kindsOf('Vectors').has('vector') || kindsOf('Vector Analysis').has('vector'));
});

test('coverage groups by department; civil has at most 6 unmatched units, electrical at most 2', () => {
  const r = coverage(units, BUILT);
  assert.ok(r.byDept.ECV && r.byDept.EEE && r.byDept.EMM, Object.keys(r.byDept).join(','));
  assert.equal(r.byDept.ECV.units, 27);
  assert.ok(r.byDept.ECV.unmatched.length <= 6, `civil unmatched: ${r.byDept.ECV.unmatched.join(', ')}`);
  assert.ok(r.byDept.EEE.unmatched.length <= 2, `electrical unmatched: ${r.byDept.EEE.unmatched.join(', ')}`);
  assert.ok(r.ranked.length > 0 && r.ranked[0].units >= r.ranked.at(-1).units);
});

test('the old row shape still works for callers: covered items and missing need names', () => {
  const r = coverage([{ codes: ['EAR 500'], title: 'Engineering Ethics' }, { codes: ['EMM 302'], title: 'Strength of Materials' }], BUILT);
  assert.deepEqual(r.unmatched, ['EAR 500']);
  const row = r.rows.find((x) => x.code === 'EMM 302');
  assert.ok(row.covered.some((c) => c.kinds.includes('beam')));
  assert.ok(row.missing.includes("Mohr's circle and stress transformation"));
});

test('programming units do not ask for logic figures; computer organisation still does', () => {
  assert.ok(!unitNeeds('Computer Programming', ['logic']).needs.some((n) => n.kinds.includes('logic')));
  assert.ok(!unitNeeds('Computer Programming II', ['logic']).needs.some((n) => n.kinds.includes('logic')));
  assert.ok(unitNeeds('Digital Electronics', ['logic']).needs.some((n) => n.kinds.includes('logic')));
  assert.ok(unitNeeds('Computer Organisation and Architecture', ['logic']).needs.some((n) => n.kinds.includes('logic')));
});
