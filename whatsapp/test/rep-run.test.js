// The class-rep watcher's glue, with a fake socket and temp folders: no WhatsApp, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startRep } from '../src/rep-run.js';

export function fixture(groups) {
  const root = mkdtempSync(join(tmpdir(), 'rep-'));
  const data = join(root, 'data');
  mkdirSync(data);
  mkdirSync(join(root, 'lib'));
  writeFileSync(join(root, 'lib', 'config.js'), "export const GUILD_ID = '1';\n");
  writeFileSync(join(root, 'lib', 'package.json'), '{"type":"module"}');
  const sock = {
    user: { id: '254700000000@s.whatsapp.net' },
    groupFetchAllParticipating: async () => Object.fromEntries(groups.map((g) => [g.id, g])),
    sendMessage: async () => {},
  };
  return { root, data, sock };
}

test('no class group: the handler still returns a promise, so the reader does not crash on a message', async () => {
  const { root, data, sock } = fixture([{ id: 'x@g.us', subject: 'Something else' }]);
  writeFileSync(join(data, 'rep.json'), JSON.stringify({ classGroup: 'Missing group', watch: [] }));
  const onMessage = await startRep(() => sock, { data, root });
  const result = onMessage({});
  assert.equal(typeof result?.catch, 'function');
  await result;
});

const CLASS = { id: 'class@g.us', subject: 'Class group' };
const REPS = { id: 'reps@g.us', subject: 'Reps forum' };
const NOON = Date.UTC(2026, 11, 5, 9, 0); // Sat 5 Dec 2026, 12:00 Nairobi

// A started watcher: `answer` is what the model returns for the next message, `up` whether sending works.
async function watcher(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: NOON });
  const { root, data, sock } = fixture([CLASS, REPS]);
  writeFileSync(join(root, 'lib', 'timetable.json'), JSON.stringify({ titles: { 'EMM 305': 'Metrology' } }));
  writeFileSync(join(data, 'rep.json'), JSON.stringify({ classGroup: CLASS.subject, watch: [REPS.subject] }));
  const w = { sent: [], up: true, confidence: 'high' };
  sock.sendMessage = async (jid, { text }) => { if (!w.up) throw new Error('offline'); w.sent.push({ jid, text }); };
  delete process.env.GEMINI_API_KEY;
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ message: { content: JSON.stringify({ items: [
    { kind: 'cat', unit: 'Metrology', title: 'x', when: '8/12', confidence: w.confidence, source: 1 }] }) } })));
  const onMessage = await startRep(() => sock, { data, root });
  w.settle = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); };
  w.say = async (text) => { await onMessage({ key: { remoteJid: REPS.id }, messageTimestamp: Date.now() / 1000, message: { conversation: text } }); await w.settle(); };
  w.later = async () => { t.mock.timers.tick(5 * 60000); await w.settle(); };
  w.toClass = () => w.sent.filter((s) => s.jid === CLASS.id && s.text.startsWith('Update'));
  return w;
}

test('a post that could not be sent is kept and sent later, once', async (t) => {
  const w = await watcher(t);
  w.up = false;
  await w.say('Metrology CAT on 8/12');
  assert.equal(w.toClass().length, 0);
  await w.later(); // still offline
  w.up = true;
  await w.later();
  await w.later();
  assert.equal(w.toClass().length, 1);
});

test('news sent only to the owner does not block a later clear confirmation to the class', async (t) => {
  const w = await watcher(t);
  w.confidence = 'medium';
  await w.say('Metrology CAT on 8/12 ama?');
  await w.say('Metrology CAT on 8/12 right?');
  assert.equal(w.sent.length, 1, 'the owner is told once');
  w.confidence = 'high';
  await w.say('Metrology CAT confirmed for 8/12');
  assert.equal(w.toClass().length, 1);
});

test('held items beyond the first five wait their turn instead of being dropped', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: NOON });
  const { root, data, sock } = fixture([CLASS]);
  writeFileSync(join(data, 'rep.json'), JSON.stringify({ classGroup: CLASS.subject, watch: [] }));
  const held = Array.from({ length: 7 }, (_, i) => ({ kind: 'cat', unit: `EMM 30${i}`, title: `EMM 30${i} CAT`, date: '2026-12-08', source: { group: 'G', text: 't' } }));
  writeFileSync(join(data, 'rep-state.json'), JSON.stringify({ held }));
  const sent = [];
  sock.sendMessage = async (_jid, { text }) => { sent.push(text); };
  await startRep(() => sock, { data, root });
  for (let n = 0; n < 2; n++) { t.mock.timers.tick(5 * 60000); for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); }
  for (let i = 0; i < 7; i++) assert.equal(sent.filter((s) => s.includes(`EMM 30${i}`)).length, 1, `EMM 30${i}`);
});
