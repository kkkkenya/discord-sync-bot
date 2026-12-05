// The class-rep watcher (owner, 2026-12-05): reads the class groups, picks out CATs, deadlines and class changes with
// the local model (Ollama), and posts updates to the class group by itself, no approval step. Written before the code.
//
// Contract (src/rep.js), all pure except extract():
//   textOf(message)                     the words of a WhatsApp message (text, caption), '' for none
//   resolveWhen(whenText, now)          'tomorrow', 'Wednesday', 'next wednesday', '16th', '9/12' -> 'YYYY-MM-DD' (Nairobi), else null
//   unitOf(text, units)                 a unit code from a code or a title in the text ('metrology' -> 'EMM 305'), else null
//   parseItems(raw, batch, ctx)         the model's JSON -> checked items { kind, unit, title, date, when, urgent, confidence, source }
//   decide(item, ctx)                   'post' | 'hold' | 'self' | 'remember' | 'skip'
//   formatPost(items) / formatDigest(events, now)   the text that goes to the group
//   extract(batch, { url, model, fetchImpl, now, units })   one Ollama call -> items
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, extract, formatDigest, formatPost, keyOf, parseItems, resolveWhen, textOf, unitOf } from '../src/rep.js';

// Saturday 5 Dec 2026, 18:00 in Nairobi (15:00 UTC)
const NOW = Date.UTC(2026, 11, 5, 15, 0);
const UNITS = [
  { codes: ['EMM 301'], title: 'Mechanics of Machines I' },
  { codes: ['EMM 305'], title: 'Metrology' },
  { codes: ['EMM 314'], title: 'Manufacturing Work Study', aliases: ['Work Study'] },
  { codes: ['EMM 318'], title: 'Principles of Engineering Design' },
];
const batch = [
  { group: 'MECHANICAL DEPT CLASSREPS', groupId: 'reps@g.us', sender: 'Rep', time: NOW - 60000, text: 'Metrology CAT 1 for 3rd years on Tuesday 9am, room ENG 2' },
  { group: 'MECH ENGINEERING Communication', groupId: 'class@g.us', sender: 'Joy', time: NOW - 30000, text: 'EMM 318 postponed to next wednesday afternoon' },
];

test('textOf reads text, long text and captions', () => {
  assert.equal(textOf({ conversation: 'hi' }), 'hi');
  assert.equal(textOf({ extendedTextMessage: { text: 'link here' } }), 'link here');
  assert.equal(textOf({ imageMessage: { caption: 'Cat 2' } }), 'Cat 2');
  assert.equal(textOf({ documentMessage: { caption: '', fileName: 'x.pdf' } }), '');
  assert.equal(textOf(null), '');
});

test('resolveWhen turns everyday words into a Nairobi date', () => {
  assert.equal(resolveWhen('tomorrow', NOW), '2026-12-06');
  assert.equal(resolveWhen('today 2pm', NOW), '2026-12-05');
  assert.equal(resolveWhen('Tuesday 9am', NOW), '2026-12-08');
  assert.equal(resolveWhen('next wednesday afternoon', NOW), '2026-12-09', 'the coming Wednesday, as the class uses it');
  assert.equal(resolveWhen('on Saturday', NOW), '2026-12-12', 'a weekday that is today means next week');
  assert.equal(resolveWhen('16th', NOW), '2026-12-16');
  assert.equal(resolveWhen('3rd', NOW), '2027-01-03', 'a day already past is next month');
  assert.equal(resolveWhen('9/12', NOW), '2026-12-09');
  assert.equal(resolveWhen('jumanne', NOW), '2026-12-08', 'Swahili weekday');
  assert.equal(resolveWhen('next week', NOW), null, 'too vague to be a date');
  assert.equal(resolveWhen('', NOW), null);
});

test('unitOf finds a unit by code or by title, and nothing from a guess', () => {
  assert.equal(unitOf('EMM318 presentation', UNITS), 'EMM 318');
  assert.equal(unitOf('metrology cat', UNITS), 'EMM 305');
  assert.equal(unitOf('work study notes', UNITS), 'EMM 314');
  assert.equal(unitOf('kabecha cat', UNITS), null);
});

const raw = JSON.stringify({ items: [
  { kind: 'cat', unit: 'Metrology', title: 'Metrology CAT 1', when: 'Tuesday 9am', place: 'ENG 2', urgent: false, confidence: 'high', source: 1 },
  { kind: 'class_change', unit: 'EMM 318', title: 'EMM 318 class moved', when: 'next wednesday afternoon', urgent: false, confidence: 'high', source: 2 },
  { kind: 'cat', unit: 'kabecha', title: 'Kabecha CAT', when: 'next week', urgent: false, confidence: 'medium', source: 1 },
  { kind: 'party', title: 'x', source: 1 },
  { kind: 'cat', title: 'made up', when: 'tomorrow', confidence: 'high', source: 9 },
] });

test('parseItems keeps only checked items, with the unit and date worked out by code', () => {
  const items = parseItems(raw, batch, { now: NOW, units: UNITS });
  assert.equal(items.length, 3, 'an unknown kind and a source outside the batch are dropped');
  const [m, d, k] = items;
  assert.deepEqual([m.unit, m.date, m.place, m.source.group], ['EMM 305', '2026-12-08', 'ENG 2', 'MECHANICAL DEPT CLASSREPS']);
  assert.deepEqual([d.unit, d.date], ['EMM 318', '2026-12-09']);
  assert.deepEqual([k.unit, k.date], [null, null]);
  assert.equal(parseItems('not json', batch, { now: NOW, units: UNITS }).length, 0);
});

test('decide: clear news from another group is posted; vague news only reaches the owner', () => {
  const [m, d, k] = parseItems(raw, batch, { now: NOW, units: UNITS });
  const ctx = { now: NOW, classId: 'class@g.us', sent: new Set(), postsToday: 0, paused: false };
  assert.equal(decide(m, ctx), 'post');
  assert.equal(decide(d, ctx), 'remember', 'said in the class group already: only the evening summary');
  assert.equal(decide(k, ctx), 'self', 'no unit or no date');
  assert.equal(decide(m, { ...ctx, sent: new Set([keyOf(m)]) }), 'skip', 'never announced twice');
  assert.equal(decide(m, { ...ctx, postsToday: 3 }), 'self', 'at most 3 posts a day');
  assert.equal(decide(m, { ...ctx, paused: true }), 'self');
  const late = Date.UTC(2026, 11, 5, 20, 0); // 23:00 Nairobi
  assert.equal(decide(m, { ...ctx, now: late }), 'hold', 'quiet hours: posted in the morning');
  assert.equal(decide({ ...m, date: '2026-12-06', urgent: true }, { ...ctx, now: late }), 'post', 'urgent and tomorrow goes out anyway');
  const past = { ...m, date: '2026-12-01' };
  assert.equal(decide(past, ctx), 'skip', 'already over');
});

test('formatPost and formatDigest are short, dated and name the source', () => {
  const [m] = parseItems(raw, batch, { now: NOW, units: UNITS });
  const post = formatPost([m]);
  assert.match(post, /Metrology CAT 1/);
  assert.match(post, /Tue 8 Dec/);
  assert.match(post, /ENG 2/);
  assert.match(post, /MECHANICAL DEPT CLASSREPS/);
  assert.ok(post.length < 600);
  const digest = formatDigest([m, { ...m, title: 'Old', date: '2026-12-01' }, { ...m, title: 'Far', date: '2027-02-01' }], NOW);
  assert.match(digest, /Metrology CAT 1/);
  assert.doesNotMatch(digest, /Old|Far/, 'only the next 7 days');
  assert.equal(formatDigest([], NOW), null, 'nothing coming up: no message');
});

test('extract: one Ollama chat call with a JSON schema; a failed call gives null so the batch is kept', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push({ url, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ message: { content: raw } }), { status: 200 }); };
  const items = await extract(batch, { url: 'http://localhost:11434', model: 'qwen2.5:3b', fetchImpl, now: NOW, units: UNITS });
  assert.equal(items.length, 3);
  assert.equal(seen[0].url, 'http://localhost:11434/api/chat');
  assert.equal(seen[0].body.stream, false);
  assert.equal(seen[0].body.format.type, 'object');
  assert.match(seen[0].body.messages.at(-1).content, /1\. \[MECHANICAL DEPT CLASSREPS\] Rep: Metrology CAT 1/);
  assert.match(seen[0].body.messages[0].content, /Saturday 5 December 2026/, 'the model is told what day it is');
  const down = async () => { throw new Error('ECONNREFUSED'); };
  assert.equal(await extract(batch, { url: 'http://localhost:11434', model: 'm', fetchImpl: down, now: NOW, units: UNITS }), null);
});

test('worthReading lets class news through and keeps chat out', async () => {
  const { worthReading } = await import('../src/rep.js');
  for (const t of ['So next week we have kabecha cat , metrology cat , and radings cat .', 'EMM 318 postponed to next wednesday afternoon', 'next class on 16th Wednesday', 'Submit by Monday', 'hakuna class leo'])
    assert.ok(worthReading(t), t);
  for (const t of ['Kimemiah *', 'whatever', 'Hamjai Acha kupendana nyi wawili😂😂', 'Who said this doesn\'t exist😂💀', 'https://esa-elections.eliteflex.app'])
    assert.ok(!worthReading(t), t);
});

test('parseItems drops an item its message does not support, and fills unit and date from the message', () => {
  const one = [{ group: 'G', groupId: 'g@g.us', sender: 's', time: NOW, text: 'EMM 318 postponed to next wednesday afternoon' }];
  const raw2 = JSON.stringify({ items: [
    { kind: 'cat', title: 'CAT', when: '', confidence: 'high', source: 1 },
    { kind: 'class_change', unit: '', title: 'Design class moved', when: '', confidence: 'high', source: 1 },
  ] });
  const items = parseItems(raw2, one, { units: UNITS });
  assert.equal(items.length, 1, 'no CAT in the message: dropped');
  assert.deepEqual([items[0].unit, items[0].date], ['EMM 318', '2026-12-09']);
});

test('extract: Gemini first (its own schema format, key in a header), Ollama when Gemini fails', async () => {
  const seen = [];
  const answer = { items: [{ kind: 'cat', unit: 'Metrology', title: 'Metrology CAT 1', when: 'Tuesday 9am', confidence: 'high', source: 1 }] };
  const gemini = async (url, init) => {
    seen.push({ url, init, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }), { status: 200 });
  };
  const backends = [{ type: 'gemini', key: 'k', model: 'gemini-x' }, { type: 'ollama', url: 'http://localhost:11434', model: 'm' }];
  const items = await extract(batch.slice(0, 1), { backends, fetchImpl: gemini, now: NOW, units: UNITS });
  assert.equal(items.length, 1);
  assert.match(seen[0].url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-x:generateContent$/);
  assert.equal(seen[0].init.headers['x-goog-api-key'], 'k');
  assert.equal(seen[0].body.generationConfig.responseSchema.type, 'OBJECT');
  assert.equal(seen[0].body.generationConfig.responseSchema.properties.items.items.properties.source.type, 'INTEGER');
  assert.match(seen[0].body.systemInstruction.parts[0].text, /class rep/);

  const urls = [];
  const geminiDown = async (url) => {
    urls.push(url);
    if (url.includes('googleapis')) return new Response('quota', { status: 429 });
    return new Response(JSON.stringify({ message: { content: JSON.stringify(answer) } }), { status: 200 });
  };
  const viaOllama = await extract(batch.slice(0, 1), { backends, fetchImpl: geminiDown, now: NOW, units: UNITS });
  assert.equal(viaOllama.length, 1);
  assert.ok(urls.some((u) => u.includes('11434')), 'fell back to Ollama');
});

test('decide: vague news from the class group itself is dropped, not sent to the owner', () => {
  const vague = { kind: 'cat', unit: 'EMM 305', date: null, title: 'Metrology CAT', confidence: 'high', source: { groupId: 'class@g.us', group: 'C', text: 'metrology cat next week' } };
  assert.equal(decide(vague, { now: NOW, classId: 'class@g.us' }), 'skip');
  assert.equal(decide({ ...vague, source: { ...vague.source, groupId: 'reps@g.us' } }, { now: NOW, classId: 'class@g.us' }), 'self');
});

test('hubLinks: a CAT or exam for a unit brings that unit\'s Hub link, once a week per unit', async () => {
  const { hubLinks } = await import('../src/rep.js');
  const links = { 'EMM 305': 'https://discord.com/channels/1/305', 'EMM 318': 'https://discord.com/channels/1/318' };
  const cat = { kind: 'cat', unit: 'EMM 305', date: null, title: 'Metrology CAT', confidence: 'high', source: { groupId: 'class@g.us', group: 'C', text: 'metrology cat next week' } };
  const r = hubLinks([cat, { ...cat }, { ...cat, kind: 'class_change', unit: 'EMM 318' }, { ...cat, unit: null }], { links, linked: {}, now: NOW });
  assert.deepEqual(r.units, ['EMM 305'], 'one per unit; only CATs and exams; only units with a Hub link');
  assert.match(r.text, /Metrology/);
  assert.match(r.text, /https:\/\/discord\.com\/channels\/1\/305/);
  assert.equal(hubLinks([cat], { links, linked: { 'EMM 305': NOW - 3 * 86400000 }, now: NOW }), null, 'linked 3 days ago: not again');
  assert.ok(hubLinks([cat], { links, linked: { 'EMM 305': NOW - 8 * 86400000 }, now: NOW }), 'a week later: again');
  assert.equal(hubLinks([{ ...cat, confidence: 'low' }], { links, linked: {}, now: NOW }), null, 'not on a rumour');
  assert.equal(hubLinks([{ ...cat, date: '2026-12-01' }], { links, linked: {}, now: NOW }), null, 'not for a CAT already over');
});
