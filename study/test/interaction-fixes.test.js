// Interaction bugs seen in live testing on 2026-12-11. Each has a pure helper the screens use:
//   - Practice: working sent against a problem stayed in the input box (Session.jsx cleared only { type: 'text' }).
//   - Enter: one rule for the Study box and the session box. Enter sends when the device has a mouse or trackpad
//     (any fine pointer); Shift+Enter is a new line; a phone with only touch keeps Enter as a new line.
//   - The first tap on "Add 12" near the bottom did nothing: on a phone, leaving a text field brought the tab bar back
//     60 ms later, in the middle of the tap, and the button moved under the finger. The bars now wait for the tap.
//   - Making a problem or a study guide showed only "Writing a problem" for 30–40 s.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearsDraft, enterSends } from '../web/src/session/composer.js';
import { typingBars } from '../web/src/typing-bars.js';
import { writingLine } from '../web/src/session/writing.js';

test('sending working against a problem clears the box, like a plain message', () => {
  assert.equal(clearsDraft({ type: 'text', text: 'hi' }), true);
  assert.equal(clearsDraft({ type: 'thinking', problemCallId: 'p1', text: 'F = ma so a = 2' }), true);
  assert.equal(clearsDraft({ type: 'answer', toolCallId: 'q1', answer: {} }), false);
});

test('Enter sends with a mouse or trackpad; Shift+Enter and touch-only keep a new line', () => {
  const key = (o = {}) => ({ key: 'Enter', shiftKey: false, isComposing: false, ...o });
  assert.equal(enterSends(key(), { anyFine: true }), true);
  assert.equal(enterSends(key({ shiftKey: true }), { anyFine: true }), false);
  assert.equal(enterSends(key({ isComposing: true }), { anyFine: true }), false);
  assert.equal(enterSends(key(), { anyFine: false }), false);
  assert.equal(enterSends(key({ key: 'a' }), { anyFine: true }), false);
});

// a fake clock: later(fn, ms) queues; run(ms) moves time on
function clock() {
  let now = 0; const q = [];
  return { later: (fn, ms) => q.push({ at: now + ms, fn }), run(ms) { now += ms; for (const j of q.filter((x) => x.at <= now)) { q.splice(q.indexOf(j), 1); j.fn(); } } };
}

test('leaving a text field during a tap keeps the bars hidden until the tap is over', () => {
  const c = clock();
  let typing = false;
  let active = null;
  const bars = typingBars({ isField: (el) => el === 'input', active: () => active, setTyping: (v) => { typing = v; }, later: c.later });
  active = 'input'; bars.focusin('input');
  assert.equal(typing, true);
  bars.pointerdown();
  active = 'button'; bars.focusout(); // the tap moves focus to the Add button
  c.run(200); // a slow tap: longer than the old 60 ms
  assert.equal(typing, true, 'the bars stay away while the finger is down');
  bars.pointerup();
  assert.equal(typing, true, 'and until the click has landed');
  c.run(400);
  assert.equal(typing, false, 'then they come back');
});

test('leaving a text field with no tap brings the bars back as before', () => {
  const c = clock();
  let typing = false; let active = 'input';
  const bars = typingBars({ isField: (el) => el === 'input', active: () => active, setTyping: (v) => { typing = v; }, later: c.later });
  bars.focusin('input');
  active = null; bars.focusout();
  c.run(100);
  assert.equal(typing, false);
});

test('while a problem is being written, the line shows the time and the text so far', () => {
  assert.deepEqual(writingLine({ type: 'tool-problem', input: {} }, 3200), { label: 'Writing a problem', seconds: 3, preview: '' });
  const p = writingLine({ type: 'tool-problem', input: { statement: 'A 2 kg block slides down a 30° incline' } }, 12900);
  assert.equal(p.seconds, 12);
  assert.equal(p.preview, 'A 2 kg block slides down a 30° incline');
  assert.equal(writingLine({ type: 'tool-question', input: {} }, 0).label, 'Writing a question');
  assert.equal(writingLine({ type: 'tool-study_guide', input: {} }, 0).label, 'Writing a study guide');
});
