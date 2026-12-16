// Wrong data seen in live testing on 2026-12-11: "99999 left today" for the owner, "Weak" on topics nobody has tried,
// "Expected" chips with no word on what they mean, and the tutor answering in Spanish.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { answersLeft } from '../server/ai-relay.js';
import { picksLegend, topicChip } from '../web/src/topic-chip.js';
import { PROMPT_OVERRIDES } from '../tutor/web/prompt-overrides.ts';

const store = (answers) => ({ select: async () => [{ answers, gemini_failed_at: null }] });

test('the owner has no daily count: answersLeft is null, so nothing shows', async () => {
  assert.equal(await answersLeft({ id: 'o', tier: 'owner' }, { store: store(1) }), null);
});

test('a student still sees what is left', async () => {
  assert.equal(await answersLeft({ id: 's', tier: 'basic' }, { store: store(4) }), 11);
});

test('a topic nobody has tried says Not started, not Weak', () => {
  assert.deepEqual(topicChip({ status: 'red', tried: false, manual: false }), ['', 'Not started']);
  assert.deepEqual(topicChip({ status: 'red', tried: true, manual: false }), ['bad', 'Weak']);
  assert.deepEqual(topicChip({ status: 'amber', tried: true }), ['warn', 'Getting there']);
  assert.deepEqual(topicChip({ status: 'green', tried: true }), ['good', 'Strong']);
  // marked by the student: shown as they set it
  assert.deepEqual(topicChip({ status: 'red', tried: false, manual: true }), ['bad', 'Weak']);
  assert.equal(topicChip(undefined), null);
});

test('suggestions marked Expected come with one line saying what that means', () => {
  assert.equal(picksLegend([{ name: 'Kinematics', from: 'outline' }]), null);
  const line = picksLegend([{ name: 'Kinematics', from: 'outline' }, { name: 'Optics', from: 'general' }]);
  assert.match(line, /^Expected:/);
  assert.match(line, /not in .*outline or past papers/i);
});

test('the sub-topic list does not use a name only the topic list declares (noOutline)', () => {
  const src = readFileSync(new URL('../web/src/UnitTopics.jsx', import.meta.url), 'utf8');
  const topic = src.slice(src.indexOf('function Topic('), src.indexOf('export default function UnitTopics'));
  assert.ok(topic.length > 100);
  assert.doesNotMatch(topic, /\bnoOutline\b/);
});

test('the web tutor writes in English unless the student writes whole sentences in another language', () => {
  const file = 'shared/10-voice.md';
  const original = readFileSync(new URL(`../tutor/src/src/agent/prompts/${file}`, import.meta.url), 'utf8');
  const edit = PROMPT_OVERRIDES[file];
  assert.equal(typeof edit, 'function');
  const text = edit(original);
  assert.doesNotMatch(text, /No switching to English/);
  assert.match(text, /Write in English/);
  assert.match(text, /whole sentence/);
  // the rest of the voice rules stay
  assert.match(text, /No enthusiasm, praise/);
});
