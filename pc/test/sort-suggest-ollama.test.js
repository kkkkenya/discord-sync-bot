// Ollama as the model behind sort-suggest (owner, 2026-12-05): a local model on the Hub PC suggests units for #to-sort
// files for free, without a Gemini key. Written before the code.
//
// Contract (pc/sort-suggest.js):
//   modelPass(input, backend, opts)   backend = { type: 'ollama', url, model } | { type: 'gemini', key } | a Gemini key
//     Ollama: POST <url>/api/chat with { model, stream: false, format: <JSON schema>, options: { temperature: 0, num_ctx >= 8192 },
//     messages: [{ role: 'user', content: <the same prompt> }] }; the answer is message.content, checked by validateModel
//   pickBackend(env, { probe }) -> the backend to use: Ollama when its server answers (OLLAMA_URL, default
//     http://localhost:11434; OLLAMA_MODEL, default qwen2.5:3b) and has that model, else Gemini when GEMINI_API_KEY is
//     set, else null (code pass only)
//   guardedFetch lets a POST through only to the Gemini host or the Ollama URL's host; Discord and Supabase writes
//     stay refused
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardedFetch, modelPass, pickBackend } from '../sort-suggest.js';

const input = { name: 'EEE 304 Lecture 2.pdf', path: '3.1 Resources/MATERIALS', text: 'Electrical properties of materials: conductivity, resistivity', hints: { year: 3, sem: 1 } };

test('Ollama: one chat call with a JSON schema, the answer checked against the catalogue', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify({ unit: 'EEE 304', library: false, topic: 'Electrical properties', confidence: 'high', why: 'Materials notes on conductivity' }) } }), { status: 200 });
  };
  const r = await modelPass(input, { type: 'ollama', url: 'http://localhost:11434', model: 'qwen2.5:3b' }, { fetchImpl });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, 'http://localhost:11434/api/chat');
  const b = seen[0].body;
  assert.equal(b.model, 'qwen2.5:3b');
  assert.equal(b.stream, false);
  assert.equal(b.format.type, 'object');
  assert.ok(b.format.properties.unit && b.format.required.includes('confidence'));
  assert.equal(b.options.temperature, 0);
  assert.ok(b.options.num_ctx >= 8192);
  assert.match(b.messages[0].content, /EEE 304 Lecture 2\.pdf/);
  assert.match(b.messages[0].content, /EEE 304 Electrical Engineering Materials/, 'the catalogue is in the prompt');
  assert.equal(r.unit, 'EEE 304');
  assert.equal(r.confidence, 'high');
  assert.equal(r.source, 'model');
});

test('Ollama: an answer naming a unit that does not exist is thrown away', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ message: { content: JSON.stringify({ unit: 'XYZ 999', library: false, topic: 't', confidence: 'high', why: 'w' }) } }), { status: 200 });
  assert.equal(await modelPass(input, { type: 'ollama', url: 'http://localhost:11434', model: 'm' }, { fetchImpl }), null);
});

test('Gemini still works, with the key passed as before', async () => {
  const seen = [];
  const fetchImpl = async (url) => { seen.push(url); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ unit: 'EEE 304', library: false, topic: 't', confidence: 'medium', why: 'w' }) }] } }] }), { status: 200 }); };
  const r = await modelPass(input, 'gemini-key', { fetchImpl });
  assert.match(String(seen[0]), /generativelanguage\.googleapis\.com/);
  assert.equal(r.unit, 'EEE 304');
});

test('pickBackend prefers a running Ollama with the model, then Gemini, then nothing', async () => {
  const up = async () => ({ ok: true, models: ['qwen2.5:3b', 'llama3.2:3b'] });
  const down = async () => ({ ok: false, models: [] });
  assert.deepEqual(await pickBackend({}, { probe: up }), { type: 'ollama', url: 'http://localhost:11434', model: 'qwen2.5:3b' });
  assert.deepEqual(await pickBackend({ OLLAMA_URL: 'http://127.0.0.1:11500', OLLAMA_MODEL: 'llama3.2:3b' }, { probe: up }), { type: 'ollama', url: 'http://127.0.0.1:11500', model: 'llama3.2:3b' });
  assert.deepEqual(await pickBackend({ GEMINI_API_KEY: 'k', OLLAMA_MODEL: 'missing:7b' }, { probe: up }), { type: 'gemini', key: 'k' }, 'Ollama without the model falls back');
  assert.deepEqual(await pickBackend({ GEMINI_API_KEY: 'k' }, { probe: down }), { type: 'gemini', key: 'k' });
  assert.equal(await pickBackend({}, { probe: down }), null);
});

test('the write guard lets only the model calls through', async () => {
  const ok = async () => new Response('{}');
  const g = guardedFetch(ok, { allowWrites: false, modelHosts: ['localhost:11434'] });
  await g('http://localhost:11434/api/chat', { method: 'POST' });
  await g('https://generativelanguage.googleapis.com/v1beta/models/x:generateContent', { method: 'POST' });
  assert.throws(() => g('https://discord.com/api/v10/channels/1/messages', { method: 'POST' }), /refused/);
  assert.throws(() => g('https://x.supabase.co/rest/v1/files', { method: 'PATCH' }), /refused/);
});
