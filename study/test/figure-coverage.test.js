import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitNeeds, coverage } from '../server/figure-coverage.js';

test('strength of materials: beams and shafts are drawn, Mohr\'s circle is not yet', () => {
  const n = unitNeeds('Strength of Materials');
  assert.deepEqual(n.covered.map((c) => c.drawer), ['beam', 'shaft']);
  assert.ok(n.missing.includes("Mohr's circle and stress transformation"));
});

test('mechanics of machines needs velocity diagrams, which Crux cannot draw yet', () => {
  assert.ok(unitNeeds('Mechanics of Machines').missing.includes('velocity and acceleration diagrams of linkages'));
});

test('a 5th-year aerospace structures unit is matched too', () => {
  const n = unitNeeds('Aerospace Structures II');
  assert.ok(n.missing.includes('thin-walled sections and shear flow'));
});

test('coverage ranks the missing drawers by how many units need them and lists unmatched units', () => {
  const r = coverage([
    { codes: ['EMM 302'], title: 'Strength of Materials' },
    { codes: ['EAR 307'], title: 'Mechanics of Machines' },
    { codes: ['EAR 500'], title: 'Engineering Ethics' },
  ]);
  assert.equal(r.ranked[0].units >= 1, true);
  assert.deepEqual(r.unmatched, ['EAR 500']);
});

test('control units: Bode and block diagrams are drawn, root locus and step response are not yet', () => {
  const n = unitNeeds('Aerospace Vibration and Control');
  assert.ok(n.covered.some((c) => c.drawer === 'bode') && n.covered.some((c) => c.drawer === 'mermaid'));
  assert.ok(n.missing.includes('root locus, Nyquist, pole-zero and step-response plots'));
});
