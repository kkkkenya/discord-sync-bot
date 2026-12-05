// The Drive switch (owner, 2026-12-05): pc/.env edits keep every other line, WATCH_DIRS gains the old Sources once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addWatchDir, updateEnvText } from '../switch-drive.js';

test('updateEnvText replaces one value, keeps the rest, adds what is missing', () => {
  const text = '# keys\r\nDISCORD_TOKEN=abc\r\nDUMPER_DIR=G:\\My Drive\\Hub Dumper\r\nWATCH_DIRS=G:\\a\r\n';
  const out = updateEnvText(text, { DUMPER_DIR: 'H:\\My Drive\\Hub Dumper', NEW_ONE: 'x' });
  assert.equal(out, '# keys\r\nDISCORD_TOKEN=abc\r\nDUMPER_DIR=H:\\My Drive\\Hub Dumper\r\nWATCH_DIRS=G:\\a\r\nNEW_ONE=x\r\n');
});

test('addWatchDir adds a folder once', () => {
  assert.equal(addWatchDir('G:\\a ; G:\\b', 'G:\\Hub\\Sources'), 'G:\\a;G:\\b;G:\\Hub\\Sources');
  assert.equal(addWatchDir('G:\\hub\\sources\\', 'G:\\Hub\\Sources'), 'G:\\hub\\sources\\');
  assert.equal(addWatchDir('', 'G:\\S'), 'G:\\S');
});
