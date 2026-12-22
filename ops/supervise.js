// Runs both PC bots hidden, restarts them, and keeps their logs. Started by Task Scheduler (install-task.ps1).
// Node built-ins only, so it runs before `npm install` and never breaks on a package update.
//   node ops/supervise.js                         the bots in ops/bots.json
//   node ops/supervise.js --config <file.json>    another list (ops/test/crashy.json tests the crash alert)
// Logs: <bot dir>/data/logs/YYYY-MM-DD.log (everything, repeats collapsed) and restarts.log (one line per event).
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { claim } from '../lib/one-copy.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DELAYS = [10, 30, 120, 300]; // seconds between tries while a bot keeps dying fast
const STEADY_MS = 10 * 60e3;       // up this long → the backoff starts over
const REPEAT_MS = 60e3;            // identical lines within this window collapse
const KEEP_DAYS = 14;
const TICK_MS = 15e3;
const SLEPT_MS = 90e3;             // a timer gap this long means the laptop slept
const LOOP = { count: 5, windowMs: 15 * 60e3, quietMs: 60 * 60e3 }; // crash-loop alert, at most hourly per bot
const DAILY = 12;                  // more restarts than this in 24 h is reported too, once a day
const STOP_MS = 12e3;              // how long a bot gets to finish after its stdin closes, before it is killed
const GUARD = pathToFileURL(join(ROOT, 'ops/child-guard.js')).href; // ends each bot when this process is gone

export const nairobiDay = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
const nairobiHour = (d = new Date()) => Number(d.toLocaleTimeString('en-GB', { timeZone: 'Africa/Nairobi', hour12: false }).slice(0, 2));
const stamp = (t = Date.now()) => new Date(t).toISOString();
const mins = (ms) => Math.round(ms / 60e3);

// The wait before the next start: escalates while a bot dies within a minute, resets once it stayed up.
export function nextDelay(attempt, uptimeMs, delays = DELAYS) {
  if (uptimeMs >= STEADY_MS) attempt = 0;
  const wait = uptimeMs < 60e3 ? delays[Math.min(attempt, delays.length - 1)] : delays[0];
  return { wait, attempt: uptimeMs < 60e3 ? attempt + 1 : 0 };
}

// Which restart alert is due: 'loop' (dying fast), 'day' (dying every few minutes all day), or null.
export function restartAlert(restarts, now, last) {
  if (restarts.filter((t) => now - t < LOOP.windowMs).length >= LOOP.count) return now - (last.loop || 0) > LOOP.quietMs ? 'loop' : null;
  return restarts.filter((t) => now - t < 24 * 3600e3).length > DAILY && now - (last.day || 0) > 24 * 3600e3 ? 'day' : null;
}

// Anything that looks like a key never leaves the PC in an alert, including key bytes a library printed.
export const redact = (s) => s
  .replace(/\b(\w*(?:priv|root|chain|mac|cipher|noise|secret|identity|ephemeral|signed)\w*Key\w*|privKey)\b["']?\s*[:=].*/gi, '$1: [redacted]')
  .replace(/<Buffer[^>\n]*>?/g, '[redacted]')
  .replace(/\b(?:[0-9a-f]{2} ){7,}[0-9a-f]{2}\b/gi, '[redacted]') // hex bytes
  .replace(/(?:\b\d{1,3},[ \t]*){7,}(?:\d{1,3}\b)?/g, '[redacted]') // byte arrays
  .replace(/[\w-]{20,}\.[\w-]{6,}\.[\w-]{20,}/g, '[redacted]') // Discord tokens, JWTs
  .replace(/\b(AIza|sk-|github_pat_|gh[pousr]_)[\w-]{10,}/g, '[redacted]')
  .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '[redacted]');

// Collapses runs of the same line: the first is written, the rest become "… repeated N times".
export class Collapser {
  constructor(write) { this.write = write; this.last = null; this.since = 0; this.count = 0; }
  line(text, t = Date.now()) {
    if (text === this.last && t - this.since < REPEAT_MS) { this.count++; return; }
    this.flush();
    this.write(text, t);
    this.last = text; this.since = t;
  }
  flush(t) {
    if (this.count && (t === undefined || t - this.since >= REPEAT_MS)) {
      this.write(`… repeated ${this.count} times`, Date.now());
      this.count = 0; this.last = null;
    }
  }
}

// --- Discord (#bot-log), with the PC bot's token ------------------------------------------------------------
const pcEnv = (() => { try { return parseEnv(readFileSync(join(ROOT, 'pc/.env'), 'utf8')); } catch { return {}; } })();
let botLogId;
async function toBotLog(content) {
  const token = pcEnv.DISCORD_TOKEN;
  if (!token) return;
  const call = (path, init = {}) => fetch(`https://discord.com/api/v10${path}`, { ...init, headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' } });
  try {
    if (!botLogId) {
      const { GUILD_ID } = await import('../lib/config.js');
      botLogId = (await (await call(`/guilds/${GUILD_ID}/channels`)).json()).find((c) => c.name === 'bot-log')?.id;
    }
    if (botLogId) await call(`/channels/${botLogId}/messages`, { method: 'POST', body: JSON.stringify({ content: content.slice(0, 1990), allowed_mentions: { parse: [] } }) });
  } catch { /* offline: the logs on disk still have it */ }
}

// --- One bot ------------------------------------------------------------------------------------------------
class Bot {
  constructor({ name, dir, args, delays }) {
    Object.assign(this, { name, args, delays: delays || DELAYS, cwd: join(ROOT, dir), attempt: 0, child: null, startedAt: 0 });
    this.logs = join(this.cwd, 'data', 'logs');
    mkdirSync(this.logs, { recursive: true });
    this.collapse = new Collapser((text, t) => this.append(`${nairobiDay(new Date(t))}.log`, `${stamp(t)} ${text}`));
    this.recent = [];   // last lines, for alerts
    this.restarts = []; // times of exits
    this.errors = new Map(); // error line → count, since the last health report
    this.alerted = {};
    this.onlineMs = 0; this.awakeMs = 0;
  }
  append(file, line) { try { appendFileSync(join(this.logs, file), line + '\n'); } catch { /* disk busy: drop one line */ } }
  event(text) { this.append('restarts.log', `${stamp()} ${text}`); this.collapse.line(`[supervisor] ${text}`); }
  line(text, isError) {
    this.collapse.line(isError ? `ERROR ${text}` : text);
    this.recent.push(text); if (this.recent.length > 15) this.recent.shift();
    if (isError || /\b(error|failed|crashed)\b/i.test(text)) {
      const key = redact(text).replace(/\d+/g, '#').slice(0, 120); // before the digits go: redact needs them
      this.errors.set(key, (this.errors.get(key) || 0) + 1);
    }
  }
  start() {
    this.startedAt = Date.now();
    this.child = spawn(process.execPath, ['--import', GUARD, ...this.args], { cwd: this.cwd, windowsHide: true, env: { ...process.env, SUPERVISED: '1' } });
    this.event(`start pid ${this.child.pid}`);
    this.child.stdin.on('error', () => {}); // it may already be gone when we close it
    createInterface({ input: this.child.stdout }).on('line', (l) => this.line(l, false));
    createInterface({ input: this.child.stderr }).on('line', (l) => this.line(l, true));
    this.child.on('error', (e) => this.line(`spawn failed: ${e.message}`, true));
    this.child.on('exit', (code, signal) => this.exited(code, signal));
  }
  // Asks the bot to finish (child-guard.js hears its stdin close); kills it if it hasn't after STOP_MS.
  stop() {
    const { child } = this;
    if (!child) return;
    child.stdin.end();
    setTimeout(() => { if (this.child === child) child.kill(); }, STOP_MS).unref();
  }
  restart() { if (this.child) { this.restarting = true; this.event('restart asked for'); this.stop(); } }
  exited(code, signal) {
    clearTimeout(this.next);
    const up = Date.now() - this.startedAt;
    this.child = null;
    const lastError = [...this.recent].reverse().find((l) => /error|fail|missing|crash/i.test(l)) || '';
    this.event(`exit ${signal || `code ${code}`} after ${Math.round(up / 1000)}s${lastError ? ` | last error: ${lastError.slice(0, 200)}` : ''}`);
    if (stopping) return;
    if (this.restarting) { this.restarting = false; this.next = setTimeout(() => this.start(), 1000); return; }
    const now = Date.now();
    this.restarts = [...this.restarts.filter((t) => now - t < 24 * 3600e3), now];
    const { wait, attempt } = nextDelay(this.attempt, up, this.delays);
    this.attempt = attempt;
    const due = restartAlert(this.restarts, now, this.alerted);
    if (due) {
      this.alerted[due] = now;
      const what = due === 'loop' ? `keeps crashing: ${this.restarts.filter((t) => now - t < LOOP.windowMs).length} restarts in 15 min` : `has restarted ${this.restarts.length} times in 24 h`;
      toBotLog(redact(`⚠️ **${this.name}** ${what}. Last lines:\n\`\`\`\n${this.recent.map(redact).join('\n').slice(-1700)}\n\`\`\``));
    }
    setTimeout(() => { if (!stopping) this.start(); }, wait * 1000);
  }
  health() {
    const day = Date.now() - 24 * 3600e3;
    const top = [...this.errors].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([l, n]) => `  ${n}× ${l}`);
    const online = this.awakeMs ? `${Math.round((100 * this.onlineMs) / this.awakeMs)}% of ${Math.round(this.awakeMs / 3600e3)} h awake` : 'no awake time logged';
    const text = `**${this.name}**: ${this.restarts.filter((t) => t > day).length} restarts in 24 h, online ${online}${top.length ? `\n${top.join('\n')}` : ', no errors'}`;
    this.errors.clear(); this.onlineMs = 0; this.awakeMs = 0;
    return redact(text);
  }
  prune() {
    const cutoff = Date.now() - KEEP_DAYS * 864e5;
    try {
      for (const f of readdirSync(this.logs)) {
        if (/^\d{4}-\d{2}-\d{2}\.log$/.test(f) && statSync(join(this.logs, f)).mtimeMs < cutoff) unlinkSync(join(this.logs, f));
      }
    } catch (e) { this.event(`couldn't prune old logs: ${e.code || e.message}`); } // a locked file: try again tomorrow
  }
}

// --- Main ---------------------------------------------------------------------------------------------------
let stopping = false;
if (import.meta.main) {
  const at = process.argv.indexOf('--config');
  const configFile = at > 0 ? process.argv[at + 1] : join(ROOT, 'ops/bots.json');
  const DATA = join(ROOT, 'ops/data');
  mkdirSync(DATA, { recursive: true });

  // One supervisor at a time (Task Scheduler re-runs it every 15 minutes as a watchdog).
  const LOCK = join(DATA, at > 0 ? 'supervise-test.lock' : 'supervise.lock');
  if (!await claim(LOCK)) process.exit(0);

  const STATE = join(DATA, 'state.json');
  const state = (() => { try { return JSON.parse(readFileSync(STATE, 'utf8')); } catch { return {}; } })();
  const bots = JSON.parse(readFileSync(configFile, 'utf8')).map((b) => new Bot(b));
  for (const b of bots) { b.prune(); b.start(); }

  let last = Date.now();
  setInterval(() => {
    const now = Date.now(), gap = now - last;
    last = now;
    for (const b of bots) b.collapse.flush(now);
    if (gap > SLEPT_MS) { for (const b of bots) b.event(`woke after ${mins(gap)} min`); return; }
    for (const b of bots) { b.awakeMs += gap; if (b.child) b.onlineMs += gap; }
    const today = nairobiDay();
    if (at < 0 && nairobiHour() >= 8 && state.healthDay !== today) {
      state.healthDay = today;
      try { writeFileSync(STATE, JSON.stringify(state)); } catch (e) { for (const b of bots) b.event(`couldn't save state.json: ${e.code}`); }
      toBotLog(`🩺 Daily health\n${bots.map((b) => b.health()).join('\n')}`);
      for (const b of bots) b.prune();
    }
  }, TICK_MS);

  // the dashboard's "restart the bots": it drops a file here, so they can finish their writes instead of being killed
  const RESTART = join(DATA, at > 0 ? 'restart-request-test' : 'restart-request');
  const takeRequest = () => { try { unlinkSync(RESTART); return true; } catch { return false; } };
  takeRequest(); // one left from before this start means nothing now
  setInterval(() => {
    if (!stopping && existsSync(RESTART) && takeRequest()) for (const b of bots) if (b.name !== 'dashboard') b.restart();
  }, 1000);

  const stop = () => {
    stopping = true;
    for (const b of bots) { b.collapse.flush(); b.event('supervisor stopping'); b.stop(); }
    setInterval(() => { if (bots.every((b) => !b.child)) process.exit(0); }, 200);
    setTimeout(() => process.exit(0), STOP_MS + 1000);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('SIGBREAK', stop);
}
