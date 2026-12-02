// fixplan-j §4: the scope check itself (this one passes from Phase 0 on).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changed, globRe, judge } from '../../tools/scope-check.js';

test('globs: ** spans folders, * stays inside one', () => {
  assert.ok(globRe('study/tutor/**').test('study/tutor/src/agent/tools.ts'));
  assert.ok(globRe('study/web/src/*.jsx').test('study/web/src/Nav.jsx'));
  assert.ok(!globRe('study/web/src/*.jsx').test('study/web/src/session/Card.jsx'));
  assert.ok(globRe('lh:src/agent/prompts/shared/**').test('lh:src/agent/prompts/shared/34-figures.md'));
});

test('changed files are the ones whose hash moved, appeared or went', () => {
  assert.deepEqual(changed({ a: '1', b: '2', c: '3' }, { a: '1', b: '9', d: '4' }), ['b', 'c', 'd']);
});

test('a unit may touch only its files, never a check', () => {
  assert.deepEqual(judge(['study/tutor/web/turn.ts'], ['U1']), []);
  assert.match(judge(['study/server/tutor-routes.js'], ['U1'])[0], /belongs to U7/);
  assert.match(judge(['study/test/units/u1-bundle.test.js'], ['U1'])[0], /only the orchestrator/);
  assert.match(judge(['README.md'], ['U1'])[0], /in no unit/);
  assert.deepEqual(judge(['study/web/src/Nav.jsx', 'lh:electron/main.cjs'], ['U4', 'U6']), []);
});
