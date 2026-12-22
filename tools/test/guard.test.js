import assert from 'node:assert/strict';
import { test } from 'node:test';
import { problems } from '../guard.js';

const small = (path) => ({ path, bytes: 10 });
const added = (line, path = 'lib/a.js') => `+++ b/${path}\n+${line}\n`;

test('private files are refused', () => {
  for (const p of ['.env', 'pc/.env', 'study/.env.local', 'pc/data/state.json', 'community/data/logs/a.txt', 'x/run.log', 'key.pem', 'chatgpt-credentials.json', 'PLAN.md', 'fixplan-k.md', 'not-built.md', 'handover-opus-5.6.md', 'archive/x.md']) {
    assert.equal(problems([small(p)], '').length, 1, p);
  }
});

test('ordinary files and .env.example are allowed', () => {
  for (const p of ['pc/.env.example', 'lib/units.json', 'study/docs/archive/README.md', 'study/server/store.js', 'lib/database.js']) {
    assert.deepEqual(problems([small(p)], ''), [], p);
  }
});

test('added secrets are refused and never printed', () => {
  const secrets = [`AIza${'a'.repeat(35)}`, `sk-${'b'.repeat(40)}`, `ghp_${'c'.repeat(36)}`, `sb_secret_${'d'.repeat(24)}`, `-----BEGIN ${'PRIVATE'} KEY-----`];
  for (const s of secrets) {
    const found = problems([], added(`const k = '${s}';`));
    assert.equal(found.length, 1, s.slice(0, 6));
    assert.ok(!found[0].includes(s));
    assert.match(found[0], /^lib\/a\.js/);
  }
});

test('a removed secret does not block the commit that removes it', () => {
  assert.deepEqual(problems([], `+++ b/lib/a.js\n-const k = 'AIza${'a'.repeat(35)}';\n+const k = process.env.K;\n`), []);
});

test('very big files are refused', () => {
  assert.equal(problems([{ path: 'video.mp4', bytes: 6 * 1024 * 1024 }], '').length, 1);
});
