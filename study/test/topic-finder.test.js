// The topic finder (owner, 2026-12-15): a student who doesn't know unit codes types "I want to study integration by
// parts". Crux finds the unit and the hub files that may help and offers them before the session starts. Ranking is
// code (server/topic-finder.js), no model call. The card's words come from web/src/study/finder.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findMaterial, topicOf } from '../server/topic-finder.js';
import { finderCopy } from '../web/src/study/finder.js';
import { HINTS } from '../web/src/study/hints.js';

const units = [
  { code: 'ECU 102', codes: ['ECU 102'], title: 'Engineering Mathematics II' },
  { code: 'ECU 101', codes: ['ECU 101'], title: 'Physics for Engineers I' },
  { code: 'EMM 201', codes: ['EMM 201', 'EAR 201'], title: 'Engineering Mechanics: Dynamics' },
  { code: 'EMM 302', codes: ['EMM 302'], title: 'Solid Mechanics' },
  { code: 'SMA 101', codes: ['SMA 101'], title: 'Integral Calculus' },
];
const topicLists = {
  'ECU 102': [{ name: 'Techniques of integration', subtopics: ['Integration by parts', 'Partial fractions'] }, { name: 'Series' }],
  'EMM 302': [{ name: "Mohr's circle" }, { name: 'Torsion' }],
};
const files = [
  { id: '1', name: 'ECU_102_Past_Paper_2022.pdf', unit: 'ECU 102', pages: 3, text: 'Evaluate using integration by parts the integral of x e^x dx (5 marks)' },
  { id: '2', name: 'ECU_102_Notes.pdf', unit: 'ECU 102', pages: 40, text: 'Chapter 3 Integration by parts. Integration by parts follows from the product rule.' },
  { id: '3', name: 'EMM_201_Kinematics_notes.pdf', unit: 'EMM 201', pages: 22, text: 'Relative motion analysis using translating axes. Relative motion of two particles A and B.' },
  { id: '4', name: 'EMM_201_CAT1.pdf', unit: 'EMM 201', pages: 2, text: 'Using relative motion analysis find the velocity of B relative to A (10 marks)' },
  { id: '5', name: 'ECU_101_CAT2.pdf', unit: 'ECU 101', pages: 2, text: 'What is meant by centripetal acceleration?' },
  { id: '6', name: 'SMA_101_outline.pdf', unit: 'SMA 101', pages: 1, text: 'Integration: substitution, integration by parts, improper integrals.' },
];
const data = { units, topicLists, files };

test('the topic is what is left after "I want to study" and the like', () => {
  assert.equal(topicOf('I want to study integration by parts'), 'integration by parts');
  assert.equal(topicOf('help me with Relative Motion Analysis please'), 'relative motion analysis');
  assert.equal(topicOf('teach me torsion'), 'torsion');
  assert.equal(topicOf("Mohr's circle"), "mohr's circle");
});

test('integration by parts: the unit whose class list has it comes first, then its files', () => {
  const r = findMaterial('I want to study integration by parts', data);
  assert.equal(r.units[0].code, 'ECU 102');
  assert.equal(r.units[0].title, 'Engineering Mathematics II');
  assert.match(r.units[0].why, /topic list/);
  assert.ok(r.units.some((u) => u.code === 'SMA 101'), 'a second unit that covers it is offered too');
  assert.deepEqual(r.files.slice(0, 2).map((f) => f.id).sort(), ['1', '2']);
  assert.ok(r.files.every((f) => typeof f.why === 'string' && f.why.length > 0));
});

test('relative motion analysis: found in the files\' text, so its unit is found too', () => {
  const r = findMaterial('relative motion analysis', data);
  assert.equal(r.units[0].code, 'EMM 201');
  assert.deepEqual(r.files.slice(0, 2).map((f) => f.id).sort(), ['3', '4']);
  assert.ok(!r.files.some((f) => f.id === '5'), 'a file that only shares "motion"-free words is left out');
});

test('a short form is understood (IBP) and words fold case, accents and plurals', () => {
  assert.equal(findMaterial('IBP', data).units[0].code, 'ECU 102');
  assert.equal(findMaterial('Mohr circles', data).units[0].code, 'EMM 302');
});

test('at most 3 units and 5 files (the Hub pick limit)', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, name: `Torsion_${i}.pdf`, unit: 'EMM 302', pages: 1, text: 'torsion of shafts' }));
  const r = findMaterial('torsion', { ...data, files: [...files, ...many] });
  assert.ok(r.units.length <= 3);
  assert.equal(r.files.length, 5);
});

test('nothing found, or an empty question: empty lists, no guesses', () => {
  assert.deepEqual(findMaterial('quantum chromodynamics', data), { units: [], files: [] });
  assert.deepEqual(findMaterial('I want to study', data), { units: [], files: [] });
  assert.deepEqual(findMaterial('', data), { units: [], files: [] });
});

test('the card says the unit by name, lists the files and names its two buttons', () => {
  const r = findMaterial('integration by parts', data);
  const c = finderCopy(r);
  assert.match(c.heading, /^This is usually taught in Engineering Mathematics II/);
  assert.match(c.heading, /or Integral Calculus\.$/);
  assert.equal(c.add(2), 'Add 2 files and start');
  assert.equal(c.add(1), 'Add 1 file and start');
  assert.equal(c.skip, 'Start without files');
  assert.equal(finderCopy({ units: [], files: [] }), null);
  // a unit found with no files yet still helps
  const bare = finderCopy({ units: [{ code: 'ECU 102', title: 'Engineering Mathematics II', why: 'in its topic list' }], files: [] });
  assert.match(bare.heading, /Engineering Mathematics II/);
  assert.match(bare.empty, /No hub files on this yet/);
});

test('the session screen has a hint about it', () => {
  assert.ok(HINTS.some((h) => /no unit code needed/i.test(h) && /integration by parts/.test(h)));
});
