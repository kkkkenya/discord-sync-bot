// Local metrics: Hub uploads (the Drop folder and Supabase) and the builders' progress (fixplan-j, both repos).
//   node ops/metrics/server.js   then open http://localhost:4700   (read-only; nothing is written anywhere)
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { isLocalHost } from '../dashboard/util.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const LH = 'C:/Users/grego/Downloads/Projects & Dev/LearnHarness/learnharness';
// the Hub Dumper folder: DUMPER_DIR in pc/.env (it moved to another Drive account on 2026-12-05)
const HUB = (() => { try { return parseEnv(readFileSync(join(ROOT, 'pc/.env'), 'utf8')).DUMPER_DIR || 'G:/My Drive/Hub Dumper'; } catch { return 'G:/My Drive/Hub Dumper'; } })();
const SKIP = new Set(['From Crux', 'WhatsApp']);
const PORT = Number(process.env.PORT) || 4700;

function walk(dir, top = true) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    if (top && SKIP.has(d.name)) return [];
    const p = join(dir, d.name);
    return d.isDirectory() ? walk(p, false) : [{ path: p, name: d.name, mtime: statSync(p).mtimeMs }];
  });
}

const samples = []; // [time, filesLeftInDrop]
function uploads() {
  const drop = walk(join(HUB, 'Drop'));
  const done = walk(join(HUB, 'Done'));
  const problems = walk(join(HUB, 'Problems'));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const doneToday = done.filter((f) => f.mtime >= today.getTime());
  const now = Date.now();
  samples.push([now, drop.length]);
  while (samples.length && now - samples[0][0] > 30 * 60e3) samples.shift();
  const [t0, n0] = samples[0];
  const perMin = now - t0 > 60e3 ? Math.max(0, (n0 - drop.length) / ((now - t0) / 60e3)) : null;
  const byFolder = {};
  for (const f of drop) { const k = f.path.slice(join(HUB, 'Drop').length + 1).split(/[\\/]/)[0]; byFolder[k] = (byFolder[k] || 0) + 1; }
  return {
    left: drop.length, doneToday: doneToday.length, problems: problems.length, perMin,
    etaMin: perMin ? Math.round(drop.length / perMin) : null,
    waiting: Object.entries(byFolder).sort((a, b) => b[1] - a[1]),
    recent: doneToday.sort((a, b) => b.mtime - a.mtime).slice(0, 12).map((f) => ({ name: f.name, at: f.mtime })),
  };
}

async function supabase() {
  const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: key } = process.env;
  if (!url || !key) return { note: 'No Supabase keys in study/.env' };
  const since = new Date(Date.now() - 864e5).toISOString();
  const r = await fetch(`${url}/rest/v1/files?select=unit_code,name,created_at&created_at=gte.${since}&order=created_at.desc&limit=500`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!r.ok) return { note: `Supabase ${r.status}` };
  const rows = await r.json();
  const byUnit = {};
  for (const x of rows) byUnit[x.unit_code || '?'] = (byUnit[x.unit_code || '?'] || 0) + 1;
  return { total: rows.length, byUnit: Object.entries(byUnit).sort((a, b) => b[1] - a[1]) };
}

const git = (dir, args) => { try { return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim(); } catch { return ''; } };
function builders() {
  const plan = existsSync(join(ROOT, 'fixplan-j.md')) ? readFileSync(join(ROOT, 'fixplan-j.md'), 'utf8') : '';
  const units = [...plan.matchAll(/^\| (\d+) \| ([^|]+) \| [^|]* \| ([^|]+) \|$/gm)].map((m) => ({ wave: m[1], units: m[2].trim(), status: m[3].trim() }));
  const repo = (dir, name) => ({
    name,
    commitsToday: git(dir, ['log', '--since=midnight', '--oneline']).split('\n').filter(Boolean),
    uncommitted: git(dir, ['status', '--short']).split('\n').filter(Boolean).length,
    branch: git(dir, ['rev-parse', '--abbrev-ref', 'HEAD']),
  });
  return { units, repos: [repo(ROOT, 'discord-sync-bot (web)'), repo(LH, 'learnharness (desktop)')] };
}

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Crux metrics</title>
<style>
:root{--bg:#0f1114;--card:#181b20;--line:#262a31;--text:#e9eaec;--dim:#9aa0aa;--accent:#f2c200;--good:#58bf86;--bad:#e3726d;font-family:Manrope,system-ui,sans-serif}
body{margin:0;background:var(--bg);color:var(--text)}main{max-width:1100px;margin:auto;padding:24px;display:grid;gap:16px}
h1{font:600 28px Georgia,serif;margin:0}h2{font-size:15px;margin:0 0 10px;color:var(--dim);font-weight:600}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px}.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px}
.big{display:flex;gap:24px;flex-wrap:wrap}.big div{display:grid}.big b{font-size:34px}.big span{color:var(--dim);font-size:13px}
.bar{height:8px;background:var(--line);border-radius:4px;overflow:hidden;margin:12px 0}.bar i{display:block;height:100%;background:var(--accent)}
table{width:100%;border-collapse:collapse;font-size:14px}td{padding:5px 0;border-bottom:1px solid var(--line)}td:last-child{text-align:right;color:var(--dim)}
.ok{color:var(--good)}.todo{color:var(--dim)}small{color:var(--dim)}</style>
<main><h1>Crux metrics</h1><small id="at"></small>
<section class="card"><h2>Hub uploads · Drop folder</h2><div class="big" id="up"></div><div class="bar"><i id="pct"></i></div><div class="grid"><table id="waiting"></table><table id="recent"></table></div></section>
<div class="grid"><section class="card"><h2>Posted to the Hub · last 24 h (Supabase)</h2><table id="units"></table></section>
<section class="card"><h2>Builders · fixplan-j waves</h2><table id="waves"></table></section></div>
<section class="card"><h2>Repos</h2><div class="grid" id="repos"></div></section></main>
<script>
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const rows=(el,list)=>{document.getElementById(el).innerHTML=list.length?list.map(([a,b])=>'<tr><td>'+esc(a)+'</td><td>'+esc(b)+'</td></tr>').join(''):'<tr><td class=todo>Nothing yet</td><td></td></tr>'};
let start=null;
async function tick(){const d=await (await fetch('/api')).json();const u=d.uploads;start??=u.left+u.doneToday;
document.getElementById('at').textContent='Updated '+new Date().toLocaleTimeString();
document.getElementById('up').innerHTML=[[u.left,'left in Drop'],[u.doneToday,'posted today'],[u.problems,'in Problems'],[u.perMin==null?'…':u.perMin.toFixed(1),'files a minute'],[u.etaMin==null?'…':(u.etaMin>90?(u.etaMin/60).toFixed(1)+' h':u.etaMin+' min'),'to finish']].map(([b,s])=>'<div><b>'+b+'</b><span>'+s+'</span></div>').join('');
document.getElementById('pct').style.width=(start?Math.round(100*(1-u.left/start)):0)+'%';
rows('waiting',u.waiting.map(([k,n])=>[k,n+' waiting']));rows('recent',u.recent.map(f=>[f.name,new Date(f.at).toLocaleTimeString()]));
rows('units',d.supabase.byUnit||[[d.supabase.note||'',''] ]);
document.getElementById('waves').innerHTML=d.builders.units.map(w=>'<tr><td>Wave '+esc(w.wave)+': '+esc(w.units)+'</td><td class="'+(/☑/.test(w.status)&&!/☐/.test(w.status)?'ok':'todo')+'">'+esc(w.status.slice(0,70))+'</td></tr>').join('');
document.getElementById('repos').innerHTML=d.builders.repos.map(r=>'<div><b>'+esc(r.name)+'</b> <small>'+esc(r.branch)+' · '+r.uncommitted+' uncommitted</small><table>'+(r.commitsToday.map(c=>'<tr><td>'+esc(c.slice(c.indexOf(' ')+1,c.indexOf(' ')+90))+'</td><td>'+esc(c.slice(0,c.indexOf(' ')))+'</td></tr>').join('')||'<tr><td class=todo>No commits today</td><td></td></tr>')+'</table></div>').join('');}
tick();setInterval(tick,15000);
</script></html>`;

const panels = async () => ({ uploads: uploads(), supabase: await supabase().catch((e) => ({ note: e.message })), builders: builders() });

export async function handler(req, res, { port = PORT, data = panels } = {}) {
  // by this computer's own name only, so a page that points its domain at 127.0.0.1 can't read the figures
  if (!isLocalHost(req.headers.host, port)) return res.writeHead(403).end('Local only.');
  if (req.url === '/api') {
    let body;
    try { body = await data(); } catch (e) { return res.writeHead(500).end(e.message); } // Drive away, a locked file
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
  } else res.writeHead(200, { 'Content-Type': 'text/html' }).end(PAGE);
}

if (import.meta.main) {
  try { process.loadEnvFile(join(ROOT, 'study/.env')); } catch { /* Supabase panel stays empty */ }
  createServer((req, res) => handler(req, res)).listen(PORT, '127.0.0.1', () => console.log(`Crux metrics: http://localhost:${PORT}`));
}
