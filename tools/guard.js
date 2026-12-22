// Commit guard. This repo is public, so a commit is refused when it adds a secret, a private file or a very big file.
//   node tools/guard.js            checks what is staged (.githooks/pre-commit runs it)
//   node tools/guard.js --install  turns the hook on for this clone
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const MAX_MB = 5;
const PRIVATE = [
  [/(^|\/)\.env(\.(?!example$)[^/]*)?$/, 'keys file'],
  [/(^|\/)data\//, 'data folder'],
  [/\.log$/i, 'log'],
  [/\.(pem|key|p12|pfx|jks|keystore)$/i, 'signing key'],
  [/credentials[^/]*\.json$/i, 'credentials'],
  [/^(archive\/|PLAN\.md$|fixplan[^/]*\.md$|not-built\.md$|handover[^/]*\.md$|BUILD\.md$|resume\.md$)/i, 'private plan'],
];
const SECRETS = [
  [/AIza[0-9A-Za-z_-]{35}/, 'Google key'],
  [/\bsk-[A-Za-z0-9_-]{24,}/, 'AI provider key'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'GitHub token'],
  [/\bsb_secret_[A-Za-z0-9_-]{20,}/, 'Supabase secret key'],
  [/\beyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, 'signed token'],
  [/\b[MNO][A-Za-z\d_-]{23,27}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,}/, 'Discord bot token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
];

/** Problems with a commit: files is [{ path, bytes }], diff is `git diff --cached -U0`. Never repeats the secret. */
export function problems(files, diff) {
  const out = [];
  for (const { path, bytes } of files) {
    const hit = PRIVATE.find(([re]) => re.test(path));
    if (hit) out.push(`${path}: ${hit[1]}, must stay on this PC`);
    if (bytes > MAX_MB * 1024 * 1024) out.push(`${path}: ${(bytes / 1048576).toFixed(1)} MB, over the ${MAX_MB} MB limit`);
  }
  let path = '';
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) path = line.slice(6).trim();
    else if (line.startsWith('+')) {
      const hit = SECRETS.find(([re]) => re.test(line));
      if (hit) out.push(`${path}: looks like it holds a ${hit[1]}`);
    }
  }
  return [...new Set(out)];
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--install')) {
    git('config', 'core.hooksPath', '.githooks');
    console.log('Commit guard is on for this clone.');
  } else {
    const paths = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean);
    const files = paths.map((path) => ({ path, bytes: Number(git('cat-file', '-s', `:${path}`)) }));
    const found = problems(files, git('diff', '--cached', '-U0', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/'));
    if (found.length) {
      console.error(`Commit stopped:\n${found.map((p) => `  ${p}`).join('\n')}\nUnstage with: git restore --staged <file>`);
      process.exit(1);
    }
  }
}
