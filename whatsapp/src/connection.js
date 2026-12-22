// What to do about the WhatsApp connection, kept pure so it can be tested (test/connection.test.js).
import { renameSync } from 'node:fs';

const LOGGED_OUT = 401, REPLACED = 440, RESTART_REQUIRED = 515;

// Linked = this PC has finished linking. A QR login leaves creds.registered false for good (only pairing-code login
// sets it), so it can't be the test. creds.me alone isn't either: asking for a pairing code sets it before linking.
export const isLinked = (creds) => Boolean(creds?.me && (creds.account || creds.registered));

// { action, delayMs, unscanned } for a closed connection.
//   loggedOut  WhatsApp removed this device (401 only): set the login aside and stop
//   replaced   another copy opened the same login (440): stop, don't fight it
//   noScan     not linked and the QRs keep expiring: stop
//   reconnect  everything else
//   none       a one-off run that already finished
export function closeAction({ code, linked, unscanned = 0, watch = false, started = false }) {
  if (code === LOGGED_OUT && linked) return { action: 'loggedOut', unscanned };
  if (code === REPLACED) return { action: 'replaced', unscanned };
  if (started && !watch) return { action: 'none', unscanned };
  const tries = linked ? 0 : unscanned + 1;
  if (tries > 8) return { action: 'noScan', unscanned: tries };
  return { action: 'reconnect', delayMs: code === RESTART_REQUIRED ? 0 : 10000, unscanned: tries };
}

// A logged-out login is moved out of the way (data/auth-loggedout-<time>), never deleted.
export function setAsideAuth(auth, now = Date.now()) {
  const aside = `${auth}-loggedout-${new Date(now).toISOString().replace(/[:.]/g, '-')}`;
  renameSync(auth, aside);
  return aside;
}
