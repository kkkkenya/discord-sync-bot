// fixplan-j Phase 0: the recorded tutor streams U3 builds the screens against, made by the real U1 bundle with the
// faux engine (no network), so their shape is the Harness's own. Run by the orchestrator once U1 is ticked:
//   node test/fixtures/tutor/make-fixtures.js
// Writes <name>.sse (what POST /api/tutor/turn streams) and <name>.view.json (GET /api/tutor/sessions/:id after it).
// Tool arguments are taken from the two real Harness records next to this file, so they pass the tools' checks.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = fileURLToPath(new URL('./', import.meta.url));
const T = await import(pathToFileURL(fileURLToPath(new URL('../../../tutor/dist/server.js', import.meta.url))).href);
const now = '2026-12-02T09:00:00.000Z';
const teach = JSON.parse(readFileSync(`${HERE}teach.record.json`, 'utf8'));
const practice = JSON.parse(readFileSync(`${HERE}practice.record.json`, 'utf8'));
const argsOf = (record, name) => record.messages.flatMap((m) => (m.role === 'assistant' ? m.content || [] : [])).find((c) => c.type === 'toolCall' && c.name === name)?.arguments;
const BEAM = '{"kind":"beam","length":6,"unit":"m","force_unit":"kN","loads":[{"type":"point","x":2,"value":12}]}';
const empty = (extra = {}) => ({ id: 'chat_fixture', title: 'Shear force', createdAt: now, updatedAt: now, messages: [], ...extra });

const SCENES = [
  { name: 'teach-figure', record: empty(), input: { type: 'text', text: 'can you give me diagrams to help visualize' },
    steps: [{ text: `Here is the beam with its shear and bending moment diagrams:\n\n\`\`\`fbd\n${BEAM}\n\`\`\`\n\nAnd the cut at $x = 3$ m:\n\n\`\`\`\n A====|====B\n      cut\n\`\`\`\n\n\`\`\`mermaid\nflowchart LR\n  A[Cut at x] --> B[Left part] --> C[Sum of forces]\n\`\`\`` }] },
  { name: 'probe-question', record: empty(), input: { type: 'text', text: 'Teach me shear force' },
    steps: [{ tool: { name: 'probe', args: argsOf(teach, 'probe') } }] },
  { name: 'practice-problem', record: empty({ kind: 'practice' }), input: { type: 'text', text: 'Give me a beam problem' },
    steps: [{ tool: { name: 'problem', args: argsOf(practice, 'problem') } }] },
  { name: 'error', record: empty(), input: { type: 'text', text: 'hello' }, steps: [{ error: 'upstream failed' }] },
];

for (const s of SCENES) {
  const store = new T.MemoryChatStore(structuredClone(s.record));
  const frames = [];
  const out = await T.runTurn({ store, chatId: s.record.id, input: s.input, engine: T.fauxEngine(s.steps), onEvent: (e) => frames.push(`data: ${JSON.stringify(e)}\n\n`) });
  frames.push('data: {"type":"turn-settled"}\n\n', 'data: [DONE]\n\n');
  writeFileSync(`${HERE}${s.name}.sse`, frames.join(''));
  const r = store.record;
  writeFileSync(`${HERE}${s.name}.view.json`, `${JSON.stringify({ id: 'fixture', kind: r.kind === 'practice' ? 'practice' : 'teach', title: r.title, messages: r.messages, tree: r.tree ?? null, running: false, answersLeft: 14 }, null, 2)}\n`);
  console.log(`${s.name}: ${out.status}, ${out.calls} call(s), ${frames.length} frames`);
}
