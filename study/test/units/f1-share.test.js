// fixplan-j §14 F1: Add to the Hub can post to any unit (a picker over the whole unit catalogue), and a student who
// adds their own notes in Study is invited, once and politely, to share them to the Hub for the free upgrade.
//
// Contract:
//   web/src/hub/units.js
//     matchUnits(all, mine, query) -> [{ code, title, mine }]: the student's units first, then the rest A–Z by code;
//       query matches code or title, case-insensitive, spaces ignored in codes ("emm302" finds "EMM 302"); no duplicates
//   web/src/study/share-prompt.js
//     SNOOZE_DAYS = 3
//     shouldPrompt({ addedOwnFile, premium, snoozedUntil, shownThisSession, now }) -> boolean
//       only after the student added their own file (photo, PDF, Word...), never for Premium, never while snoozed,
//       at most once per session
//     snoozeUntil(now) -> now + SNOOZE_DAYS days (ms)
//     promptText({ count, goal }) -> one or two short sentences naming the goal and the student's count
//   The screens: an "add-to-hub" page in App.jsx with AddToHub and its unit picker; AddToHub shows the unit with a
//   "Change unit" control; Study shows the prompt with "Add to the Hub" and "Ask me later" and a close button.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchUnits } from '../../web/src/hub/units.js';
import { promptText, shouldPrompt, SNOOZE_DAYS, snoozeUntil } from '../../web/src/study/share-prompt.js';

const src = (f) => readFileSync(new URL(`../../web/src/${f}`, import.meta.url), 'utf8');
const ALL = [
  { code: 'EMM 314', title: 'Manufacturing Work Study' }, { code: 'ABC 100', title: 'Anything' },
  { code: 'EMM 302', title: 'Strength of Materials' }, { code: 'ECE 301', title: 'Circuit Theory' },
];

test('the whole catalogue, your units first, then A–Z', () => {
  const r = matchUnits(ALL, ['EMM 314'], '');
  assert.deepEqual(r.map((u) => u.code), ['EMM 314', 'ABC 100', 'ECE 301', 'EMM 302']);
  assert.equal(r[0].mine, true);
  assert.equal(r[1].mine, false);
});

test('search by code or title, spaces optional', () => {
  assert.deepEqual(matchUnits(ALL, [], 'emm302').map((u) => u.code), ['EMM 302']);
  assert.deepEqual(matchUnits(ALL, [], 'circuit').map((u) => u.code), ['ECE 301']);
  assert.deepEqual(matchUnits([...ALL, ALL[0]], [], 'EMM 314').length, 1, 'duplicates');
});

test('the share prompt: only after own files, never for Premium, snoozed, once a session', () => {
  const now = Date.parse('2026-12-03T08:00:00Z');
  const base = { addedOwnFile: true, premium: false, snoozedUntil: 0, shownThisSession: false, now };
  assert.equal(shouldPrompt(base), true);
  assert.equal(shouldPrompt({ ...base, addedOwnFile: false }), false);
  assert.equal(shouldPrompt({ ...base, premium: true }), false);
  assert.equal(shouldPrompt({ ...base, snoozedUntil: now + 1000 }), false);
  assert.equal(shouldPrompt({ ...base, snoozedUntil: now - 1000 }), true);
  assert.equal(shouldPrompt({ ...base, shownThisSession: true }), false);
  assert.equal(SNOOZE_DAYS, 3);
  assert.equal(snoozeUntil(now), now + 3 * 864e5);
});

test('the prompt names the goal and the count, briefly', () => {
  const t = promptText({ count: 3, goal: 10 });
  assert.match(t, /10/);
  assert.match(t, /3/);
  assert.ok(t.length <= 220, t);
});

test('the screens', () => {
  assert.match(src('App.jsx'), /page === 'add-to-hub'/);
  assert.match(src('AddToHub.jsx'), /Change unit/);
  const study = src('study/Study.jsx') + (() => { try { return src('study/SharePrompt.jsx'); } catch { return ''; } })();
  for (const label of ['Add to the Hub', 'Ask me later']) assert.ok(study.includes(label), `no "${label}"`);
  assert.match(study, /aria-label="Close"/);
});
