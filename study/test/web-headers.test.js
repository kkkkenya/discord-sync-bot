// Security headers on the web app (audit 5: M9). The CSP is report-only until the reports are clean.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const all = JSON.parse(read('../vercel.json')).headers?.find((h) => h.source === '/(.*)')?.headers || [];
const value = (key) => all.find((h) => h.key === key)?.value || '';
const hash = (code) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`;

test('the safe headers are set', () => {
  assert.equal(value('X-Content-Type-Options'), 'nosniff');
  assert.equal(value('Content-Security-Policy'), "frame-ancestors 'none'");
  assert.equal(value('Referrer-Policy'), 'strict-origin-when-cross-origin');
  assert.match(value('Permissions-Policy'), /microphone=\(self\)/);
  assert.match(value('Permissions-Policy'), /camera=\(self\)/);
});

test('the report-only policy allows what the app loads, and its inline scripts by hash', () => {
  const csp = value('Content-Security-Policy-Report-Only');
  for (const part of ["'wasm-unsafe-eval'", 'https://*.supabase.co', 'https://cdn.discordapp.com', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com', "worker-src 'self' blob:"]) assert.ok(csp.includes(part), part);
  const page = read('../web/public/404.html').replace(/\r\n/g, '\n');
  assert.ok(csp.includes(hash(/<script>([\s\S]*?)<\/script>/.exec(page)[1])), '404 script');
  const print = /<script>(.*?)<\\\/script>/.exec(read('../web/src/Kit.jsx'))[1];
  assert.ok(csp.includes(hash(print)), 'print script');
});
