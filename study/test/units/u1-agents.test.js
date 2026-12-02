// fixplan-j U1: the three Harness agents build on the server from a saved record, with the web's tool set (D10)
// and a system prompt that draws figures in every session (D13) and names no tool the agent lacks.
//
// Contract (exports of tutor/dist/server.js):
//   agentFor({ record, engine?, hub? }) -> { kind: 'prober'|'teacher'|'practice', tools: string[], systemPrompt: string }
//   fauxEngine(steps) -> a pi engine (pi-ai's faux core) that replies with the given steps, no network
//   new MemoryChatStore(record) -> the Harness ChatStore port over one in-memory record (D4); .record, .dirty
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STUDY = fileURLToPath(new URL('../../', import.meta.url));
const DIST = pathToFileURL(`${STUDY}tutor/dist/server.js`).href;
const now = '2026-12-02T09:00:00.000Z';
const base = { id: 'chat_test', title: 'Beams', createdAt: now, updatedAt: now, messages: [] };
const RECORDS = {
  prober: base,
  teacher: JSON.parse(readFileSync(new URL('../fixtures/tutor/teach.record.json', import.meta.url), 'utf8')),
  practice: { ...base, kind: 'practice' },
};
const WEB_ABSENT = ['run_code', 'read', 'ls', 'find', 'grep', 'visual', 'demo', 'research', 'pdf', 'solution_page', 'show_image', 'hub_files', 'hub_download'];
const MUST_HAVE = { prober: ['probe', 'ask_user_question', 'probe_done'], teacher: ['quiz', 'ask_user_question', 'plan_init'], practice: ['problem', 'conclude'] };

const load = () => import(DIST);

test('each record builds the right agent', async () => {
  const { agentFor } = await load();
  for (const kind of Object.keys(RECORDS)) assert.equal(agentFor({ record: RECORDS[kind] }).kind, kind);
});

test('the web tool sets: the Harness tools minus the laptop-only ones', async () => {
  const { agentFor } = await load();
  for (const [kind, record] of Object.entries(RECORDS)) {
    const { tools } = agentFor({ record });
    for (const t of MUST_HAVE[kind]) assert.ok(tools.includes(t), `${kind} lacks ${t}`);
    for (const t of WEB_ABSENT) assert.ok(!tools.includes(t), `${kind} still has ${t}`);
  }
});

test('every agent is told to draw figures and never to deny it (D13)', async () => {
  const { agentFor } = await load();
  for (const [kind, record] of Object.entries(RECORDS)) {
    const { systemPrompt } = agentFor({ record });
    assert.ok(systemPrompt.includes('```fbd'), `${kind} prompt has no fbd authoring section`);
    assert.match(systemPrompt, /"kind":"beam"/, `${kind} prompt has no beam example`);
    assert.match(systemPrompt, /never say you (can't|cannot) draw/i, `${kind} prompt lacks the never-deny rule`);
  }
});

test('no prompt names a tool its agent does not have', async () => {
  const { agentFor } = await load();
  for (const [kind, record] of Object.entries(RECORDS)) {
    const { systemPrompt, tools } = agentFor({ record });
    for (const t of WEB_ABSENT) if (!tools.includes(t)) assert.ok(!systemPrompt.includes(`\`${t}\``), `${kind} prompt mentions \`${t}\``);
  }
});

test('prompts are inside the bundle, not read from disk at run time', () => {
  const code = `import(${JSON.stringify(DIST)}).then((m) => { const a = m.agentFor({ record: { id: 'x', title: 't', createdAt: '${now}', updatedAt: '${now}', messages: [] } }); console.log(a.systemPrompt.length); })`;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: tmpdir(), env: { ...process.env, LEARNHARNESS_DIR: 'Z:/nowhere' }, encoding: 'utf8' });
  assert.ok(Number(out.trim()) > 2000, `prompt only ${out.trim()} characters`);
});

test('the memory store holds one record and marks it changed (D4)', async () => {
  const { MemoryChatStore } = await load();
  const store = new MemoryChatStore(structuredClone(base));
  assert.equal(store.getChat('chat_test').title, 'Beams');
  assert.equal(store.getChat('other'), null);
  assert.equal(store.dirty, false);
  store.saveMessages('chat_test', [{ id: 'm1', role: 'user', content: 'hi', timestamp: 1 }]);
  assert.equal(store.dirty, true);
  assert.equal(store.record.messages.length, 1);
});

test('the faux engine answers without a network', async () => {
  const { fauxEngine } = await load();
  const engine = fauxEngine([{ text: 'Hello' }]);
  assert.ok(engine.model && typeof engine.streamFn === 'function');
});
