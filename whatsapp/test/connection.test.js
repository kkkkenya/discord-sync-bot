// What the reader does when WhatsApp closes the connection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeAction, isLinked, setAsideAuth } from '../src/connection.js';

// A QR-linked session: me and account are set, registered stays false (only pairing-code login sets it).
const QR = { me: { id: '1:2@s.whatsapp.net' }, account: {}, registered: false };

test('a QR-linked session counts as linked; a half-done pairing code does not', () => {
  assert.equal(isLinked(QR), true);
  assert.equal(isLinked({ me: { id: 'x' }, registered: true }), true);
  assert.equal(isLinked({ me: { id: 'x', name: '~' } }), false);
  assert.equal(isLinked({}), false);
});

test('401 on a linked session means logged out; only 401 does', () => {
  assert.equal(closeAction({ code: 401, linked: true }).action, 'loggedOut');
  for (const code of [403, 408, 411, 428, 440, 500, 503, 515, undefined])
    assert.notEqual(closeAction({ code, linked: true }).action, 'loggedOut', String(code));
  assert.notEqual(closeAction({ code: 401, linked: false }).action, 'loggedOut');
});

test('a linked session reconnects however many times it is disconnected', () => {
  let unscanned = 0, r;
  for (let i = 0; i < 20; i++) { r = closeAction({ code: 428, linked: true, unscanned, watch: true, started: true }); unscanned = r.unscanned; assert.equal(r.action, 'reconnect'); }
  assert.equal(unscanned, 0);
});

test('an unlinked one gives up after 8 closes (nobody is scanning)', () => {
  let unscanned = 0;
  const actions = [];
  for (let i = 0; i < 9; i++) { const r = closeAction({ code: 428, linked: false, unscanned, watch: true }); unscanned = r.unscanned; actions.push(r.action); }
  assert.deepEqual(actions, [...Array(8).fill('reconnect'), 'noScan']);
});

test('440 (another copy took the connection) stops instead of fighting it', () => {
  assert.equal(closeAction({ code: 440, linked: true, watch: true, started: true }).action, 'replaced');
});

test('515 reconnects at once; a finished one-off run does nothing', () => {
  assert.deepEqual(closeAction({ code: 515, linked: true }), { action: 'reconnect', delayMs: 0, unscanned: 0 });
  assert.equal(closeAction({ code: 428, linked: true, started: true, watch: false }).action, 'none');
});

test('a logged-out login is renamed aside, never deleted', () => {
  const data = mkdtempSync(join(tmpdir(), 'auth-'));
  const auth = join(data, 'auth');
  mkdirSync(auth);
  writeFileSync(join(auth, 'creds.json'), 'old');
  const aside = setAsideAuth(auth, Date.UTC(2026, 11, 22));
  assert.equal(existsSync(auth), false);
  assert.equal(readFileSync(join(aside, 'creds.json'), 'utf8'), 'old');
  assert.equal(readdirSync(data).length, 1);
});
