// A beam spec with "cut" draws the left-hand part alone, with V and M on the cut face (owner, 2026-12-10:
// the tutor drew section FBDs as text art because the figure code had no way to draw them).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runFbd } from '../tutor/src/lib/mechanics/index.ts';

const spec = (extra) => JSON.stringify({
  kind: 'beam', length: 6, unit: 'm', force_unit: 'kN',
  loads: [{ type: 'point', x: 2, value: 20 }, { type: 'udl', from: 3, to: 6, w: 10 }],
  ...extra,
});

test('a cut at x = 4 m gives the solved V and M on the face', () => {
  const r = runFbd(spec({ cut: 4 }));
  assert.equal(r.ok, true, r.error);
  assert.ok(Math.abs(r.solution.values.V_cut - (-9.1667)) < 1e-3);
  assert.ok(Math.abs(r.solution.values.M_cut - 38.333) < 1e-3);
  assert.match(r.figure.svg, /V = -9\.17 kN/);
  assert.match(r.figure.svg, /M = 38\.3 kN·m/);
  assert.match(r.figure.svg, /Left part, cut at x = 4 m/);
  // the reaction at A and the 20 kN load are on the part; B (at 6 m) is not
  assert.match(r.figure.svg, /Aᵧ = 20\.8 kN/);
  assert.doesNotMatch(r.figure.svg, /Bᵧ/);
  assert.match(r.figure.svg, /over 1 m/);
});

test('in practice (diagrams false) the face shows V and M without values', () => {
  const r = runFbd(spec({ cut: 4, diagrams: false }));
  assert.equal(r.ok, true, r.error);
  assert.match(r.figure.svg, />V</);
  assert.match(r.figure.svg, />M</);
  assert.doesNotMatch(r.figure.svg, /V = -9/);
  assert.ok(!r.solution.lines.some((l) => /cut/.test(l)));
});

test('a cut outside the beam is refused with a plain message', () => {
  const r = runFbd(spec({ cut: 7 }));
  assert.equal(r.ok, false);
  assert.match(r.error, /cut/);
});

test('claimed V_cut is checked against the solver', () => {
  const r = runFbd(JSON.stringify({ ...JSON.parse(spec({ cut: 4 })), claimed: { V_cut: -9.17, M_cut: 40 } }));
  assert.deepEqual(r.mismatches.map((m) => m.key), ['M_cut']);
});

test('without a cut the full beam and its diagrams are drawn as before', () => {
  const r = runFbd(spec({}));
  assert.match(r.figure.svg, /max \|M\| = 42\.5/);
  assert.match(r.figure.svg, /Bᵧ = 29\.2 kN/);
});
