// Files students add in Crux (study/server/hub-uploads.js) come into Drop and are sorted like any other:
//   Drop\From Crux\<unit> <first file of the batch> (from <student>)\<file>
// The unit code in the folder name places it; photos sent together become one PDF (dropconvert.js); the post says who
// shared it (index.js reads "(from …)"). The stored copy is deleted once it's on this PC. Every 2 minutes.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { db, enc } from '../../../lib/db.js';
import { dm } from '../../../lib/discord.js';
import { REWARD, creditsQuery, earned } from '../../../lib/rewards.js';
import { save, saveNow, state } from '../state.js';

const BUCKET = 'crux-uploads';
export const TEST_PREFIX = 'Crux upload check';
const clean = (s, n) => String(s || '').replace(/[\\/:*?"<>|()]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const stem = (name) => clean(String(name).slice(0, String(name).length - extname(String(name)).length), 50);

// the batch's folder: the same for every file in it, whichever poll it arrives in
export const batchFolder = (row, first) => `${row.unit_code} ${stem(first || row.name)} (from ${clean(row.user_name, 40) || 'a student'})`;

function storage(method, path) {
  return fetch(`${process.env.SUPABASE_URL}/storage/v1/object/${BUCKET}/${path.split('/').map(enc).join('/')}`, {
    method, headers: { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, apikey: process.env.SUPABASE_SERVICE_KEY },
  });
}

let quietUntil = 0; // the table isn't there yet (supabase/crux.sql not run): ask again in half an hour
let busy = false;   // a slow line can take longer than the 2 minutes between polls
const warned = new Set(); // uploads already reported in #bot-log while they wait for another try
const GONE = [400, 404, 410]; // Storage answers that no later try will change

export async function collectFromCrux(dumper, log = console.log) {
  if (busy) return 0;
  busy = true;
  try { return await collect(dumper, log); } finally { busy = false; }
}

async function collect(dumper, log) {
  if (!process.env.SUPABASE_URL) return 0;
  await retryMarks(log);
  if (Date.now() < quietUntil || !existsSync(dumper.drop)) return 0;
  let rows;
  // study/shots/upload-e2e.mjs names its test files "Crux upload check …": never collected, so never posted
  // (one was, on 2026-11-20, before its row was cleaned up).
  try { rows = await db.select('crux_uploads', `status=eq.new&name=not.like.${enc(`${TEST_PREFIX}*`)}&order=id.asc&limit=25&select=*`); } catch (e) {
    const noTable = /-> 404|PGRST205/.test(e.message);
    if (noTable) quietUntil = Date.now() + 30 * 60e3;
    console.error(`files from Crux: ${e.message}${e.cause?.code ? ` (${e.cause.code})` : ''}${noTable ? ' (is crux_uploads made? supabase/crux.sql)' : ': trying again in 2 minutes'}`);
    return 0;
  }
  const firsts = new Map();
  for (const r of rows) {
    try {
      if (!firsts.has(r.batch)) firsts.set(r.batch, (await db.select('crux_uploads', `batch=eq.${enc(r.batch)}&order=id.asc&limit=1&select=name`))[0]?.name);
      const dir = join(dumper.drop, 'From Crux', batchFolder(r, firsts.get(r.batch)));
      if (!onThisPC(dir, r.id)) {
        const res = await storage('GET', r.path);
        if (!res.ok) throw Object.assign(new Error(`storage answered ${res.status}`), { status: res.status });
        mkdirSync(dir, { recursive: true });
        // no leading "." or "~$": the scanner would pass the file over
        let file = join(dir, clean(r.name, 120).replace(/^(?:\.|~\$|\s)+/, '') || `file${extname(r.name)}`);
        for (let n = 2; existsSync(file); n++) file = file.replace(/(\.[^.]+)?$/, ` (${n})$1`);
        writeFileSync(file, Buffer.from(await res.arrayBuffer()));
        const batch = ((state.fromCrux ||= {})[dir] ||= { user_id: r.user_id, user_name: r.user_name, files: {} });
        batch.files[basename(file)] = r.id; // so the post can be credited to this upload (markPosted)
        saveNow();
      }
      await db.update('crux_uploads', `id=eq.${r.id}`, { status: 'received', updated_at: new Date().toISOString() });
      await storage('DELETE', r.path).catch(() => {}); // it's on this PC now; Drop keeps it until it's posted
      console.log(`↓ from Crux: ${r.name} (${r.unit_code}, ${r.user_name})`);
    } catch (e) {
      const gone = GONE.includes(e.status);
      if (gone) await db.update('crux_uploads', `id=eq.${r.id}`, { status: 'failed', note: e.message.slice(0, 200), updated_at: new Date().toISOString() }).catch(() => {});
      const line = `⚠️ A file from Crux couldn't be collected (${r.name}, ${r.unit_code}): ${e.message}${gone ? '' : '. Trying again every 2 minutes.'}`;
      if (gone || !warned.has(r.id)) log(line); else console.error(line);
      warned.add(r.id);
    }
  }
  return rows.length;
}

// Already downloaded on an earlier run whose "received" update didn't get through: not fetched a second time.
function onThisPC(dir, id) {
  const batch = state.fromCrux?.[dir];
  if (!batch) return false;
  if (Object.values(batch.made || {}).some((ids) => ids.includes(id))) return true;
  return Object.entries(batch.files).some(([name, v]) => v === id && (existsSync(join(dir, name)) || batch.pending?.[name]));
}

// dropconvert.js made `out` from these files: remembered, so the PDF's post is credited to the right uploads even
// when it had to be saved as "name (2).pdf".
export function noteMade(from, out) {
  const batch = state.fromCrux?.[dirname(from[0])];
  const ids = from.map((f) => batch?.files[basename(f)]).filter(Boolean);
  if (!ids.length) return;
  (batch.made ||= {})[basename(out)] = ids;
  save();
}

// Status updates that didn't get through last time.
export async function retryMarks(log = console.log, deps) {
  for (const [dir, batch] of Object.entries(state.fromCrux || {})) {
    for (const [name, outcome] of Object.entries(batch.pending || {})) {
      await markPosted(join(dir, name), outcome, log, deps).catch((e) => console.error('credit:', e.message));
    }
  }
}

// After the uploader is done with a file from Crux: its upload(s) marked posted (one credit), merged (photos that
// became one PDF with another), duplicate (the hub had it: no credit) or failed. Reaching the goal sends the
// congratulations. An update that fails is kept in state and tried again (retryMarks).
export async function markPosted(path, outcome, log = console.log, { update = db.update, select = db.select, tell = dm, today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' }) } = {}) {
  const batch = state.fromCrux?.[dirname(path)];
  if (!batch || !outcome) return;
  const name = basename(path);
  const stemOf = (n) => n.slice(0, n.length - extname(n).length);
  const ids = batch.made?.[name] ? batch.made[name]
    : batch.files[name] ? [batch.files[name]]
      : name === `${basename(dirname(path))}.pdf` ? Object.entries(batch.files).filter(([n]) => /\.(jpe?g|png)$/i.test(n)).map(([, id]) => id) // the folder's photos as one PDF
        : Object.entries(batch.files).filter(([n]) => stemOf(n) === stemOf(name)).map(([, id]) => id); // a PowerPoint or Word file as a PDF
  if (!ids.length) return;
  (batch.pending ||= {})[name] = outcome;
  save();
  const now = new Date().toISOString();
  if (outcome === 'posted') {
    await update('crux_uploads', `id=eq.${ids[0]}`, { status: 'posted', updated_at: now });
    if (ids.length > 1) await update('crux_uploads', `id=in.(${ids.slice(1).join(',')})`, { status: 'merged', updated_at: now });
  } else if (outcome === 'failed') await update('crux_uploads', `id=in.(${ids.join(',')})&status=neq.posted`, { status: 'failed', note: "The hub couldn't post this file.", updated_at: now });
  else await update('crux_uploads', `id=in.(${ids.join(',')})`, { status: 'duplicate', updated_at: now });
  delete batch.pending[name];
  delete batch.made?.[name];
  for (const [n, id] of Object.entries(batch.files)) if (ids.includes(id)) delete batch.files[n];
  if (!Object.keys(batch.files).length) delete state.fromCrux[dirname(path)];
  save();
  if (outcome !== 'posted') return;
  const count = (await select('crux_uploads', creditsQuery(batch.user_id))).length;
  if (count === REWARD.goal && earned(count, today)) {
    const until = new Date(`${REWARD.end}T12:00:00+03:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Nairobi' });
    await tell(batch.user_id, `🎉 **${REWARD.goal} files added to the hub!** Thank you, ${batch.user_name || 'you'}. You now have **Mimosa in Crux until ${until}** and a contributor medal: 40 AI actions a day and unlimited downloads. It's already on: open Crux.`);
    log(`🏆 **${batch.user_name}** has added ${REWARD.goal} files from Crux this semester and earned Mimosa in Crux until ${until}.`);
  }
}
