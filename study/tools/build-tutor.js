// fixplan-j D2: bundle the Harness tutor (tutor/src, TypeScript) plus our glue (tutor/web) into
// tutor/dist/server.js with esbuild, so Crux's plain-JS server can import it.
// The laptop-only code (D10) never reaches the bundle: modules that need the file system, a browser, sub-agents or
// the desktop bridges are replaced by stubs in tutor/web/stubs/ (STUBS below), and prompt files are inlined.
import { build } from 'esbuild';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const STUDY = fileURLToPath(new URL('../', import.meta.url));
const SRC = join(STUDY, 'tutor', 'src');
const WEB = join(STUDY, 'tutor', 'web');
const OUT = join(STUDY, 'tutor', 'dist', 'server.js');

// Module (path under tutor/src, no extension) -> stub file under tutor/web/stubs. Applies to synced files that exist
// (prompt-segments reads the disk) and to ones the copy leaves out on purpose.
export const STUBS = {
  'src/agent/prompt-segments': 'prompt-segments.ts',
  'src/agent/models': 'models.ts',
  'src/agent/provider-events': 'provider-events.ts',
  'src/agent/narration-guard': 'narration-guard.ts',
  'src/agent/tools/send-to-user': 'send-to-user.ts',
  'src/agent/chatgpt-request-cycle': 'request-cycle.ts',
  'src/agent/subscription-request-cycle': 'request-cycle.ts',
  'src/agent/tools/read': 'laptop-tools.ts',
  'src/agent/tools/ls': 'laptop-tools.ts',
  'src/agent/tools/find': 'laptop-tools.ts',
  'src/agent/tools/grep': 'laptop-tools.ts',
  'src/agent/tools/run-code': 'laptop-tools.ts',
  'src/agent/tools/jobs': 'laptop-tools.ts',
  'src/agent/tools/graph': 'laptop-tools.ts',
  'src/agent/tools/hub': 'laptop-tools.ts',
  'src/agent/tools/solution': 'laptop-tools.ts',
  'src/agent/tools/show-image': 'laptop-tools.ts',
  'src/agent/crux-bridge': 'laptop-tools.ts',
  'src/agent/subagents/headless': 'laptop-tools.ts',
  'src/agent/subagents/extraction': 'laptop-tools.ts',
  'config': 'config.ts',
};

const norm = (p) => p.split(String.fromCharCode(92)).join('/');

/** Every prompt file, as {path: text}, read at build time so the bundle needs no disk at run time. */
function promptFiles() {
  const root = join(SRC, 'src', 'agent');
  const out = { 'system-prompt.md': readFileSync(join(root, 'system-prompt.md'), 'utf8') };
  const dir = join(root, 'prompts');
  for (const sub of readdirSync(dir)) {
    const full = join(dir, sub);
    if (!statSync(full).isDirectory()) continue;
    for (const f of readdirSync(full)) out[`${sub}/${f}`] = readFileSync(join(full, f), 'utf8');
  }
  return out;
}

export function tutorPlugin(missing) {
  return {
    name: 'tutor',
    setup(b) {
      b.onResolve({ filter: /^\.\.?\// }, (args) => {
        if (!norm(args.importer).startsWith(norm(SRC))) return null;
        const abs = resolve(args.resolveDir, args.path);
        const rel = norm(relative(join(SRC), abs)).replace(/\.(ts|js)$/, '');
        const relNoRoot = rel.replace(/^src\//, 'src/');
        const key = Object.keys(STUBS).find((k) => rel === k || rel === `src/${k}` || rel === `${k}` );
        if (key) return { path: join(WEB, 'stubs', STUBS[key]) };
        const file = [abs, `${abs}.ts`, join(abs, 'index.ts')].find((f) => existsSync(f) && statSync(f).isFile());
        if (file) return { path: file };
        missing.add(`${norm(relative(SRC, args.importer))} -> ${args.path}`);
        return { path: join(WEB, 'stubs', 'missing.ts') };
      });
      b.onResolve({ filter: /^virtual:tutor-prompts$/ }, () => ({ path: 'virtual:tutor-prompts', namespace: 'tutor-virtual' }));
      b.onLoad({ filter: /.*/, namespace: 'tutor-virtual' }, () => ({ contents: `export default ${JSON.stringify(promptFiles())};`, loader: 'js' }));
    },
  };
}

export async function buildTutor() {
  const missing = new Set();
  const result = await build({
    entryPoints: [join(WEB, 'server.ts')],
    outfile: OUT,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    legalComments: 'none',
    metafile: true,
    logLevel: 'warning',
    plugins: [tutorPlugin(missing)],
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  });
  if (missing.size) console.warn(`Unresolved imports (stubbed as empty):\n  ${[...missing].join('\n  ')}`);
  return result;
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const r = await buildTutor();
  const kb = Math.round(statSync(OUT).size / 1024);
  console.log(`tutor/dist/server.js ${kb} KB (${Object.keys(r.metafile.inputs).length} inputs)`);
}
