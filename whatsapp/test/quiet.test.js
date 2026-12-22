// libsignal prints whole session objects, private keys included, and a stack trace for every message it can't read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { quiet } from '../src/quiet.js';

const fake = () => { const out = []; const put = (...a) => out.push(a); return { out, info: put, warn: put, error: put, log: put }; };

test('session objects never reach the log', () => {
  const c = fake(); quiet(c);
  const session = { currentRatchet: { ephemeralKeyPair: { privKey: 'SECRET' }, rootKey: 'SECRET' } };
  c.info('Closing session:', session); c.info('Opening session:', session); c.info('Removing old closed session:', session); c.warn('Session already closed', session);
  assert.doesNotMatch(JSON.stringify(c.out), /SECRET|privKey/);
  assert.deepEqual(c.out[0], ['Closing session']);
});

test('an unreadable message is one short line, not a stack', () => {
  const c = fake(); quiet(c);
  c.error('Session error:Error: Bad MAC', 'Error: Bad MAC\n    at Object.verifyMAC (crypto.js:87:15)');
  assert.deepEqual(c.out, [['Session error:Error: Bad MAC']]);
});

test('everything else is printed as it was', () => {
  const c = fake(); quiet(c);
  const e = new Error('disk full');
  c.error('copy failed:', e); c.log('Opening session:', 1); c.warn({ a: 1 });
  assert.deepEqual(c.out, [['copy failed:', e], ['Opening session:', 1], [{ a: 1 }]]);
});
