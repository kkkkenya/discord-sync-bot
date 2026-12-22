// The one way this bot runs PowerShell. Scripts are constants; file names and paths go in environment variables and
// are read as $env:NAME. A name is never written into a script: PowerShell treats ’ ‘ ‚ ‛ as quote marks too, so no
// amount of quoting by hand is safe.
import { execFile } from 'node:child_process';

export function runPowerShell(script, vars, options, done, run = execFile) {
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, ...options, env: { ...process.env, ...vars } }, done);
}
