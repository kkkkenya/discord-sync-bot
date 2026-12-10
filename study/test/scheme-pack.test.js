// The "Marking scheme" goal (owner, 2026-12-10): a prompt the student takes to their own AI (Gemini, ChatGPT…) with
// photos of 2-4 questions, plus the unit's pack. The AI writes the whole scheme, figures included; Crux is not revisited.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GOALS, buildPack, defaultGoal } from '../server/context-pack.js';

const base = {
  unit: { code: 'EMM 301', title: 'Theory of Machines I' },
  cohort: { name: 'Mechanical', year: 3, sem: 1 },
  stage: 'one-week',
  topic: null,
  subtopics: [{ name: 'Velocity diagrams', kind: 'method', audit: 'stuck' }],
  weak: [{ name: 'Velocity diagrams', reason: 'stuck' }],
  errors: [{ id: 'units', label: 'Units', n: 2 }],
  hints: [{ text: 'relative velocity method will come', kind: 'focus', at: '2026-12-01T08:00:00Z' }],
  questions: [{ source: 'EMM 301 CAT 2 2025', number: 1, marks: 15, year: 2025, text: 'The crank OA rotates at 300 rpm, as shown.' }],
  files: [
    { name: 'EMM 301 notes.pdf', paper: false, text: 'velocity of a point relative to another '.repeat(50) },
    { name: 'EMM 301 CAT 2 2024 marking scheme.pdf', paper: true, text: 'Q1 (a) v_A = omega r [1]' },
    { name: 'EMM 301 Exam 2023 scan.pdf', paper: true, text: '' },
  ],
  unitTopics: ['Mechanisms', 'Velocity analysis', 'Acceleration analysis'],
  today: '2026-12-10',
  goal: 'scheme',
};

test('the scheme goal is offered and never picked on its own', () => {
  assert.ok(GOALS.scheme?.name);
  for (const st of ['adequate', 'one-week', 'last-minute', 'exam-eve']) assert.notEqual(defaultGoal(st), 'scheme');
  assert.equal(buildPack({ ...base, goal: 'scheme' }).goal, 'scheme');
});

test("the scheme prompt carries the owner's format rules", () => {
  const { prompt } = buildPack(base);
  assert.match(prompt, /EMM 301/);
  assert.match(prompt, /marking scheme/i);
  assert.match(prompt, /2 to 4 questions/);
  assert.match(prompt, /one reply/i);
  assert.match(prompt, /\*\*\[1\]\*\*/, 'marks in bold brackets');
  assert.match(prompt, /add up to the marks printed/i);
  assert.match(prompt, /at most 3 columns/i, 'tables readable on a phone');
  assert.match(prompt, /at least 8 points/i, 'graphs plotted from enough points');
  assert.match(prompt, /never plot from only 3/i);
  assert.match(prompt, /Each step that earns marks is one line/i, "marks sit beside the working");
  assert.match(prompt, /no title or header/i);
  assert.match(prompt, /no summary/i);
  assert.match(prompt, /no examiner'?s notes/i);
  assert.match(prompt, /no pre-solving audit/i);
  assert.match(prompt, /check it a second way/i, 'answers verified');
  assert.match(prompt, /same depth and layout for every question/i, 'consistent quality');
  assert.match(prompt, /running Python with matplotlib/, 'the AI draws the figures itself');
  assert.match(prompt, /figsize/, 'figures sized for a phone');
  assert.match(prompt, /velocity and acceleration diagrams: draw the vector polygon to scale/i);
  assert.match(prompt, /Don't copy out the question text/, 'the reply stays short enough to finish');
  assert.match(prompt, /relative velocity method will come/, "the lecturer's words go in");
  assert.match(prompt, /Velocity analysis/, 'the unit topics go in');
});

test('the scheme prompt drops the tutoring parts', () => {
  const { prompt } = buildPack(base);
  assert.doesNotMatch(prompt, /## My weakspots/);
  assert.doesNotMatch(prompt, /Finish by testing me/);
  assert.doesNotMatch(prompt, /Checkpoint n/);
  assert.doesNotMatch(prompt, /ask for it before solving/i, 'no back-and-forth');
});

test('the checklist says what to attach: the pack, the question photos, the hub marking schemes', () => {
  const { checklist, filename, md } = buildPack(base);
  const all = checklist.join('\n');
  assert.match(all, new RegExp(filename.replace(/[.]/g, '\\.')));
  assert.match(all, /photo/i);
  assert.match(all, /EMM 301 CAT 2 2024 marking scheme\.pdf/);
  assert.doesNotMatch(all, /paste it in Crux|back to Crux/i, 'the student does not come back to Crux');
  assert.match(all, /PDF/, 'how to keep a PDF from Gemini');
  assert.match(filename, /EMM-301-.*scheme/i);
  assert.match(md, /velocity of a point relative/, 'the pack holds the unit notes');
  assert.doesNotMatch(md, /My weakspot profile/);
});

test('other goals keep their tutoring prompt', () => {
  const { prompt } = buildPack({ ...base, goal: 'breakdown' });
  assert.match(prompt, /## My weakspots/);
  assert.doesNotMatch(prompt, /no pre-solving audit/i);
});
