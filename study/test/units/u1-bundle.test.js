// fixplan-j U1: the tutor bundle builds, stays server-safe, and exports the contract (§3.1, §3.2, D2, D10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STUDY = fileURLToPath(new URL('../../', import.meta.url));
const DIST = `${STUDY}tutor/dist/server.js`;

test('npm run build bundles the tutor first', () => {
  const pkg = JSON.parse(readFileSync(`${STUDY}package.json`, 'utf8'));
  assert.match(pkg.scripts.build, /^node tools\/build-tutor\.js && vite build$/);
});

test('the bundle builds and stays under 10 MB', () => {
  execFileSync(process.execPath, ['tools/build-tutor.js'], { cwd: STUDY, stdio: 'pipe' });
  assert.ok(existsSync(DIST), 'tutor/dist/server.js was not written');
  const mb = statSync(DIST).size / 1048576;
  assert.ok(mb < 10, `bundle is ${mb.toFixed(1)} MB`);
});

test('the bundle carries none of the laptop-only code (D10)', () => {
  const src = readFileSync(DIST, 'utf8');
  for (const name of ['puppeteer-core', '@resvg/resvg-js', 'photon-node', 'pdfjs-dist', 'electron-updater', '@modelcontextprotocol/sdk', 'micropython', 'from "electron"', 'require("electron")', 'claude-code/']) {
    assert.ok(!src.includes(name), `bundle mentions ${name}`);
  }
});

test('the bundle exports U1\'s part of the contract', async () => {
  const m = await import(pathToFileURL(DIST).href);
  for (const k of ['agentFor', 'fauxEngine', 'MemoryChatStore']) assert.equal(typeof m[k], 'function', `missing export ${k}`);
});

test('the AGPL files are in place (D11)', () => {
  assert.match(readFileSync(`${STUDY}tutor/LICENSE`, 'utf8'), /GNU AFFERO GENERAL PUBLIC LICENSE/);
  assert.match(readFileSync(`${STUDY}tutor/NOTICE`, 'utf8'), /LearnHarness/);
});

test('the build output is git-ignored', () => {
  const out = execFileSync('git', ['check-ignore', 'tutor/dist/server.js'], { cwd: STUDY, encoding: 'utf8' });
  assert.match(out, /tutor\/dist\/server\.js/);
});
