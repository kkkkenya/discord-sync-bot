// Runs every test suite in the repo and prints one line for each. Exit code 1 if anything fails.
//   node tools/check.js          all suites, two at a time
//   node tools/check.js pc ops   only these
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const SUITES = {
  root: ['.', 'test/*.test.js', 'tools/test/*.test.js'],
  pc: ['pc', 'test/*.test.js'],
  community: ['community', 'test/*.test.js'],
  whatsapp: ['whatsapp', 'test/*.test.js'],
  ops: ['ops', 'test/*.test.js'],
  study: ['study', 'test/*.test.js', 'test/units/*.test.js', 'server/*.test.js'],
};

const asked = process.argv.slice(2);
const wrong = asked.filter((n) => !SUITES[n]);
if (wrong.length) { console.error(`No suite called ${wrong.join(', ')}. Suites: ${Object.keys(SUITES).join(', ')}`); process.exit(1); }

function run(name) {
  const [dir, ...globs] = SUITES[name];
  return new Promise((done) => {
    const child = spawn(process.execPath, ['--test', '--test-reporter=tap', ...globs], { cwd: `${root}${dir}`, windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => {
      const n = (k) => Number(out.match(new RegExp(`^# ${k} (\\d+)`, 'm'))?.[1] ?? 0);
      const ok = code === 0 && n('pass') > 0; // no tests found is a failure, not a pass
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(10)} ${n('pass')} pass, ${n('fail')} fail, ${n('skipped')} skipped`);
      if (!ok) console.log(out.split('\n').filter((l) => /^\s*not ok/.test(l)).map((l) => `       ${l.trim()}`).join('\n') || out.slice(-1500));
      done(ok);
    });
  });
}

const queue = asked.length ? asked : Object.keys(SUITES);
const results = [];
await Promise.all([0, 1].map(async () => { while (queue.length) results.push(await run(queue.shift())); }));
process.exit(results.every(Boolean) ? 0 : 1);
