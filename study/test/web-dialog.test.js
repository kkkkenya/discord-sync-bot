// Stacked dialogs: only the top one answers Escape and holds Tab (audit 5: M10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layer, tabTarget } from '../web/src/dialog.js';

test('only the newest open layer is on top', () => {
  const under = layer();
  const over = layer();
  assert.equal(under.top(), false);
  assert.equal(over.top(), true);
  over.remove();
  assert.equal(under.top(), true);
  under.remove();
});

test('Tab goes round inside the dialog', () => {
  const items = ['a', 'b', 'c'];
  assert.equal(tabTarget(items, 'c', false), 'a');
  assert.equal(tabTarget(items, 'a', true), 'c');
  assert.equal(tabTarget(items, 'b', false), null);
  assert.equal(tabTarget(items, 'outside', false), 'a');
  assert.equal(tabTarget([], 'x', false), null);
});
