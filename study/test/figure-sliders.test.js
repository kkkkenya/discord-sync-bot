// The sliders under figures come from the Harness (tutor/src): same lessons, marks and results on both apps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { showFbd } from '../web/src/md/render.js';

const incline = JSON.stringify({ kind: 'incline', angle: 30, mass: 5, mu_s: 0.4, mu_k: 0.3 });

test('a figure brings its slider lessons and its results', () => {
  const f = showFbd(incline);
  assert.match(f.controls[0].try, /Lower the slope angle/);
  assert.equal(f.controls[0].marks[0].label, 'Just holds');
  assert.deepEqual(f.watch.map((w) => w.name), ['Normal force N', 'Friction', 'Acceleration']);
});

test('marks follow the other sliders, and results keep the starting value', () => {
  const f = showFbd(incline, { mu: 0.6 });
  assert.ok(Math.abs(f.controls[0].marks[0].at - 30.96) < 0.01);
  const a = f.watch.find((w) => w.key === 'a');
  assert.equal(a.now, 0);
  assert.ok(Math.abs(a.was - 2.36) < 0.01);
});

test('there is one slider, not a second copy for the web', () => {
  const md = readFileSync(new URL('../web/src/md/Markdown.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(md, /type="range"/);
  const web = readFileSync(new URL('../web/src/md/FigureSliders.jsx', import.meta.url), 'utf8');
  assert.match(web, /tutor\/src\/components\/lesson-slider\.tsx/);
});

test('"Show the values" on a practice figure brings its sliders, and they are taken away with the message', () => {
  const md = readFileSync(new URL('../web/src/md/Markdown.jsx', import.meta.url), 'utf8');
  const reveal = md.match(/\nfunction reveal\(fig\) \{[\s\S]*?\n\}/)[0];
  assert.match(reveal, /delete fig\.dataset\.asked;[\s\S]*addSliders\(fig\);/, 'after the figure stops being a practice one');
  assert.match(md, /return \(\) => \{[^}]*removeSliders/, 'the message\'s clean-up covers sliders added later');
});
