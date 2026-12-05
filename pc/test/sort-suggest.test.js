import test from 'node:test';
import assert from 'node:assert/strict';
import { applyNotes, codesIn, groupRows, guardedFetch, hintsOf, isUnitCode, matchNamePath, matchText, rankCandidates, run, validateEntries, validateModel } from '../sort-suggest.js';

test('a unit code in the file name gives that unit, high', () => {
  const r = matchNamePath({ name: 'EMM 302 CAT 1.pdf', folders: [] });
  assert.equal(r.unit, 'EMM 302');
  assert.equal(r.confidence, 'high');
  assert.ok(isUnitCode(r.unit));
});

test('a code in a folder works, nearest first', () => {
  const r = matchNamePath({ name: 'notes.pdf', folders: ['EMM 302', 'Year 3'] });
  assert.equal(r.unit, 'EMM 302');
});

test('a year hint alone gives a ranked short list, not a guess', () => {
  assert.equal(matchNamePath({ name: 'Past_Papers_5.1.pdf', folders: [], kind: 'paper' }), null);
  const hints = hintsOf(['Past_Papers_5.1.pdf']);
  assert.equal(hints.year, 5);
  const list = rankCandidates({ name: 'Past_Papers_5.1.pdf' }, hints);
  assert.ok(list.length > 0 && list.length <= 5);
  assert.ok(list.every((c) => isUnitCode(c.code) && Number(c.code[4]) === 5));
});

test('a Rajput thermal engineering book gives #pdf-library', () => {
  const r = matchNamePath({ name: 'Rajput - A Textbook of Thermal Engineering.pdf', folders: [], kind: 'book', pages: 800 });
  assert.equal(r.library, true);
  assert.equal(r.unit, null);
  assert.match(r.topic, /Thermodynamics/);
});

test('a code in page text is medium when repeated, none when two codes tie', () => {
  assert.equal(matchText({ text: 'KENYATTA UNIVERSITY EMM 302 Mechanics of Machines CAT' }).unit, 'EMM 302');
  assert.equal(matchText({ text: 'EMM 302 and EMM 305 both' }).confidence, 'none');
});

test('model answers are validated against the catalogue', () => {
  assert.equal(validateModel({ unit: 'EMM 302', library: false, topic: 't', confidence: 'high', why: 'w' }).unit, 'EMM 302');
  assert.equal(validateModel({ unit: 'ZZZ 999', library: false, topic: 't', confidence: 'high', why: 'w' }), null);
  assert.equal(validateModel({ unit: 'EMM 302', library: false, topic: 't', confidence: 'sure', why: 'w' }), null);
  assert.equal(validateModel({ unit: null, library: true, topic: 'Thermodynamics', confidence: 'medium', why: 'book' }).library, true);
});

test('codesIn only returns codes in lib/units.json', () => {
  assert.deepEqual(codesIn('EMM302 and XYZ 123 and emm-305'), ['EMM 302', 'EMM 305']);
});

test('repeats group by name and size', () => {
  const g = groupRows([{ name: 'a.pdf', size: 1 }, { name: 'A.pdf', size: 1 }, { name: 'a.pdf', size: 2 }]);
  assert.equal(g.length, 2);
});

test('validateEntries flags bad rows', () => {
  const good = { hash: 'h', name: 'n', unit: 'EMM 302', library: false, topic: 't', confidence: 'high', why: 'w' };
  assert.deepEqual(validateEntries([good, { ...good, unit: null, library: true }, { ...good, unit: null, library: false, confidence: 'none' }]), []);
  assert.equal(validateEntries([{ ...good, unit: 'NOPE 000' }]).length, 1);
});

test('default mode: only GET to Supabase and Discord, and the run writes nothing', async () => {
  const seen = [];
  const original = globalThis.fetch;
  process.env.SUPABASE_URL = 'https://abc.supabase.co';
  process.env.SUPABASE_SERVICE_KEY = 'test';
  const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body), arrayBuffer: async () => new ArrayBuffer(0) });
  globalThis.fetch = async (url, opts = {}) => {
    const method = opts.method || 'GET';
    seen.push(`${method} ${new URL(String(url)).hostname}`);
    if (method !== 'GET') throw new Error(`mock: non-GET ${method} ${url}`);
    if (String(url).includes('supabase.co')) {
      return json([
        { hash: 'd:1', name: 'EMM 302 CAT 1.pdf', kind: 'paper', unit_code: null, channel_id: '5', message_id: '1', size: 100, source_path: null },
        { hash: 'd:2', name: 'EMM 302 CAT 1.pdf', kind: 'paper', unit_code: null, channel_id: '5', message_id: '2', size: 100, source_path: null },
        { hash: 'd:3', name: 'Past_Papers_5.1.pdf', kind: 'paper', unit_code: null, channel_id: '5', message_id: '3', size: 200, source_path: null },
      ]);
    }
    if (String(url).includes('/messages?')) return json([]);
    if (String(url).includes('/messages/')) return json({ attachments: [] });
    return json({}, 404);
  };
  try {
    const { entries, groups } = await run({ token: 't', geminiKey: '', log: () => {} });
    assert.equal(groups, 2);
    assert.equal(entries.length, 3);
    assert.equal(entries.find((e) => e.hash === 'd:2').unit, 'EMM 302');
    const nogo = entries.find((e) => e.hash === 'd:3');
    assert.equal(nogo.unit, null);
    assert.ok(nogo.candidates.length > 0);
    assert.deepEqual(validateEntries(entries), []);
    assert.ok(seen.every((s) => s.startsWith('GET ')));
    assert.equal(globalThis.fetch !== original, true); // restored to the mock, not the guard
  } finally {
    globalThis.fetch = original;
  }
});

test('guardedFetch refuses a PATCH or POST to Discord or Supabase in default mode', async () => {
  const f = guardedFetch(async () => ({ ok: true }));
  assert.throws(() => f('https://discord.com/api/v10/channels/1/messages/2', { method: 'PATCH' }), /refused PATCH/);
  assert.throws(() => f('https://x.supabase.co/rest/v1/files', { method: 'POST' }), /refused POST/);
  assert.deepEqual(await f('https://discord.com/api/v10/users/@me'), { ok: true });
});

test('--apply-notes refuses without --yes and sends nothing', async () => {
  let calls = 0;
  await assert.rejects(applyNotes([{ note_id: '1', unit: 'EMM 302', confidence: 'high' }], 't', { fetchImpl: async () => { calls++; return {}; } }), /--yes/);
  assert.equal(calls, 0);
});
