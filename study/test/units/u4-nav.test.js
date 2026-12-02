// fixplan-j U4 (§3.10): one labeled bottom bar (Study · Today · Units · More) and a More sheet whose grouped rows
// say what each place is for. Every page the app has today stays reachable.
//
// Contract (study/web/src/nav-items.js, plain data, no JSX):
//   BAR  = [{ id, label, to, icon }]                      exactly Study, Today, Units, More (More has no `to`)
//   MORE = [{ group, items: [{ id, label, desc, to, icon }] }]
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BAR, MORE } from '../../web/src/nav-items.js';

const src = (f) => readFileSync(new URL(`../../web/src/${f}`, import.meta.url), 'utf8');
const ICONS = new Set([...src('icons.jsx').matchAll(/^\s{2}([a-z][a-zA-Z]*):\s*</gm)].map((m) => m[1]));
const rows = MORE.flatMap((g) => g.items);
const targets = [...BAR.filter((b) => b.to), ...rows].map((x) => x.to);

test('the bar is Study, Today, Units, More, with labels', () => {
  assert.deepEqual(BAR.map((b) => b.label), ['Study', 'Today', 'Units', 'More']);
  assert.equal(BAR[0].to, '#/study');
  assert.equal(BAR[3].to, undefined, 'More opens the sheet, not a page');
});

test('the More sheet has the four groups in order', () => {
  assert.deepEqual(MORE.map((g) => g.group), ['Study', 'Your material', 'Progress', 'Account']);
});

test('every row says what it is for, in a short line', () => {
  for (const r of rows) {
    assert.ok(r.label && r.label.length <= 24, `label: ${r.label}`);
    assert.ok(r.desc && r.desc.length >= 12 && r.desc.length <= 60, `desc for ${r.label}: ${r.desc}`);
    assert.notEqual(r.desc.toLowerCase(), r.label.toLowerCase());
  }
});

test('ids are unique and every icon exists', () => {
  const ids = [...BAR, ...rows].map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate id');
  for (const x of [...BAR, ...rows]) assert.ok(ICONS.has(x.icon), `no icon named ${x.icon} (${x.label})`);
});

test('every page the app had is still reachable from the bar or the sheet', () => {
  const need = ['#/study', '#/today', '#/units', '#/files', '#/practise', '#/practise/explain', '#/deeper', '#/focus', '#/insights', '#/settings'];
  for (const to of need) assert.ok(targets.includes(to), `nothing opens ${to}`);
});

test('the app shows a page for #/study and the nav reads its items from nav-items.js', () => {
  assert.match(src('App.jsx'), /page === 'study'/);
  assert.match(src('Nav.jsx'), /from '\.\/nav-items\.js'/);
});
