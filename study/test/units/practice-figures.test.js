// A figure in a question must not hold its own answer, and a truss can be cut by the student (method of sections).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cuttable, renderMarkdown } from '../../web/src/md/render.js';

const fence = (o) => `\`\`\`fbd\n${JSON.stringify(o)}\n\`\`\``;
const incline = { kind: 'incline', angle: 30, mass: 5, mu_s: 0.4, mu_k: 0.3 };
const truss = { kind: 'truss', nodes: { A: [0, 0], B: [4, 0], C: [8, 0], D: [12, 0], E: [4, 3], F: [8, 3] }, members: ['AB', 'BC', 'CD', 'AE', 'BE', 'EF', 'BF', 'CF', 'DF'], supports: { A: 'pin', D: 'roller' }, loads: [{ node: 'B', Fy: -20 }, { node: 'C', Fy: -10 }] };
const page = (html) => html.replace(/data-spec="[^"]*"/g, '');

test('a practice figure shows the given values only, with a way to see the rest', () => {
  assert.match(page(renderMarkdown(fence(incline))), /42\.5/);
  const html = page(renderMarkdown(fence({ ...incline, practice: true })));
  assert.ok(!/42\.5|Crux check/.test(html), html.slice(0, 400));
  assert.match(html, /Show the values/);
  assert.match(html, /30°/);
});

test('a practice truss is drawn without a single force in it', () => {
  const html = page(renderMarkdown(fence({ ...truss, practice: true, find: 'BC' })));
  assert.ok(!/\((T|C)\)|Ay = \d|Crux check/.test(html));
  assert.match(html, /20 kN/);
});

test('only a truss that statics can solve can be cut', () => {
  assert.equal(cuttable(JSON.stringify(truss))?.kind, 'truss');
  assert.equal(cuttable(JSON.stringify(incline)), null);
  assert.equal(cuttable(JSON.stringify({ ...truss, members: [...truss.members, 'CE'] })), null);
  assert.equal(cuttable('{'), null);
});
