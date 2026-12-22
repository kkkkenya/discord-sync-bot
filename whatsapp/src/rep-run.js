// Runs the class-rep watcher inside the reader (node src/index.js --watch --rep): one WhatsApp login, so it shares
// the reader's connection. Batches new messages from the watched groups, asks the local model every few minutes,
// and posts by the rules in rep.js. State in data/rep-state.json; settings in data/rep.json (git-ignored).
// Pause: create data/rep-paused, or send "rep pause" to yourself on WhatsApp ("rep resume", "rep status").
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { jidNormalizedUser, normalizeMessageContent } from 'baileys';
import { decide, dayLabel, extract, formatDigest, formatPost, hubLinks, keyOf, MAX_POSTS_A_DAY, textOf, todayOf, worthReading } from './rep.js';
import { findChat } from './target.js';

const DEFAULT_WATCH = ['MECH ENGINEERING Communication', 'MechEs Engineering Hub', 'MECHANICAL DEPT CLASSREPS', 'KU S.E.T CLASS REPS FORUM'];
const TICK_MS = 5 * 60000;
const BATCH = 1; // one message per model call: a small model mixes messages up when given several
const num = (v) => (v && typeof v === 'object' ? (v.high || 0) * 2 ** 32 + (v.low >>> 0) : Number(v || 0));

export async function startRep(getSock, { data, root }) {
  const STATE = join(data, 'rep-state.json');
  const PAUSED = join(data, 'rep-paused');
  const read = (p, f) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return f; } };
  const settings = read(join(data, 'rep.json'), {});
  const classGroup = settings.classGroup || (existsSync(join(data, 'class-group.txt')) ? readFileSync(join(data, 'class-group.txt'), 'utf8').trim() : '');
  const titles = read(join(root, 'lib', 'timetable.json'), {}).titles || {};
  const units = Object.entries(titles).filter(([c]) => (settings.units || ['EMM 3']).some((p) => c.startsWith(p)))
    .map(([c, t]) => ({ codes: [c], title: t, aliases: c === 'EMM 314' ? ['Work Study'] : c === 'EMM 302' ? ['Strength of Materials', 'Solid Mechanics'] : [] }));
  let env = {};
  try { env = parseEnv(readFileSync(join(root, 'pc', '.env'), 'utf8')); } catch { /* no pc/.env: Ollama only */ }
  const geminiKey = process.env.GEMINI_API_KEY || env.GEMINI_API_KEY;
  const backends = [
    ...(geminiKey ? [{ type: 'gemini', key: geminiKey, model: settings.geminiModel || 'gemini-3.5-flash-lite' }] : []),
    { type: 'ollama', url: process.env.OLLAMA_URL || env.OLLAMA_URL || settings.ollamaUrl || 'http://localhost:11434', model: process.env.OLLAMA_MODEL || env.OLLAMA_MODEL || settings.model || 'qwen2.5:3b' },
  ];
  const model = backends.map((b) => `${b.type} ${b.model}`).join(', then ');

  // each unit's Hub thread (lib/threads.json), for the revise-on-the-Hub link when a CAT or exam is announced
  const { GUILD_ID } = await import(pathToFileURL(join(root, 'lib', 'config.js')).href);
  const threads = read(join(root, 'lib', 'threads.json'), {});
  const links = Object.fromEntries(units.filter((u) => threads[u.codes[0]]?.[0]?.id).map((u) => [u.codes[0], `https://discord.com/channels/${GUILD_ID}/${threads[u.codes[0]][0].id}`]));
  const unitNames = Object.fromEntries(units.map((u) => [u.codes[0], u.title]));
  const state = { linked: {}, buffer: [], events: [], sent: [], selfSent: [], held: [], posts: { date: '', count: 0 }, digest: { date: '', keys: [] }, paused: false, ...read(STATE, {}) };
  const save = () => { writeFileSync(STATE + '.tmp', JSON.stringify(state, null, 1)); renameSync(STATE + '.tmp', STATE); };

  const groups = Object.values(await getSock().groupFetchAllParticipating()).map((g) => ({ id: g.id, name: g.subject || '' }));
  const watch = new Map();
  for (const name of settings.watch || DEFAULT_WATCH) {
    const r = findChat(groups, name);
    if (r.chat) watch.set(r.chat.id, r.chat.name); else console.log(`[rep] can't find group "${name}": ${r.error}`);
  }
  const cls = findChat(groups, classGroup).chat;
  if (!cls) { console.log(`[rep] no class group ("${classGroup}"): the watcher is off. Put its name in whatsapp/data/class-group.txt.`); return async () => {}; }
  const me = getSock().user;
  const selves = new Set([me?.id, me?.lid].filter(Boolean).map((j) => jidNormalizedUser(j)));
  const self = jidNormalizedUser(me.id);
  console.log(`[rep] watching ${[...watch.values()].join(', ')}; posting to ${cls.name}; model ${model}`);

  const paused = () => state.paused || existsSync(PAUSED);
  const send = async (jid, text) => {
    try { await getSock().sendMessage(jid, { text }); console.log(`[rep] sent to ${jid === cls.id ? cls.name : 'you'}:\n${text}`); return true; }
    catch (e) { console.log(`[rep] couldn't send: ${e.message}`); return false; }
  };
  const remember = (item) => {
    const k = keyOf(item);
    if (item.date && !state.events.some((e) => keyOf(e) === k)) state.events.push({ ...item, source: { group: item.source.group, groupId: item.source.groupId, time: item.source.time } });
  };
  const postItems = async (items, now) => {
    if (!items.length) return true;
    if (!await send(cls.id, formatPost(items))) return false;
    for (const i of items) { state.sent.push(keyOf(i)); remember(i); }
    state.posts = { date: todayOf(now), count: (state.posts.date === todayOf(now) ? state.posts.count : 0) + 1 };
    return true;
  };
  const hold = (item) => { state.held.push(item); state.sent.push(keyOf(item)); };

  let busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const now = Date.now();
      const today = todayOf(now);
      if (state.posts.date !== today) state.posts = { date: today, count: 0 };
      state.events = state.events.filter((e) => e.date >= today);
      state.sent = state.sent.slice(-500);
      state.selfSent = state.selfSent.slice(-500);
      const ctx = () => ({ now, classId: cls.id, sent: new Set(state.sent), selfSent: new Set(state.selfSent), postsToday: state.posts.count, paused: paused() });

      // 1. new messages -> items
      while (state.buffer.length) {
        const batch = state.buffer.slice(0, BATCH);
        const items = await extract(batch, { backends, now, units, log: (m) => console.log(`[rep] ${m}`) });
        if (!items) { console.log('[rep] the local model did not answer; trying again in 5 minutes'); break; }
        state.buffer = state.buffer.slice(batch.length);
        const post = [], notes = [];
        for (const item of items) {
          const what = decide(item, ctx());
          console.log(`[rep] ${what}: ${item.kind} ${item.unit || '?'} ${item.date || item.when || '?'} "${item.title}" (${item.source.group})`);
          if (what === 'post' && !post.some((p) => keyOf(p) === keyOf(item))) post.push(item);
          else if (what === 'hold') hold(item);
          else if (what === 'remember') { remember(item); state.sent.push(keyOf(item)); }
          else if (what === 'self') { notes.push(item); state.selfSent.push(keyOf(item)); }
        }
        if (!await postItems(post, now)) post.forEach(hold); // couldn't send: tried again from the held list
        const hour0 = new Date(now + 3 * 3600000).getUTCHours();
        const hub = hubLinks(items, { links, linked: state.linked, now, titles: unitNames });
        if (hub && !paused() && state.posts.count < MAX_POSTS_A_DAY && hour0 >= 7 && hour0 < 22 && await send(cls.id, hub.text)) {
          for (const u of hub.units) state.linked[u] = now;
          state.posts.count += 1;
        }
        if (notes.length) {
          await send(self, `Heads-up (not posted to ${cls.name}):\n${notes.map((n) => `• ${n.title}${n.unit ? ` (${n.unit})` : ''}${n.date ? `, ${dayLabel(n.date)}` : n.when ? `, ${n.when}` : ''}\n  "${n.source.text.slice(0, 160)}" (${n.source.group})`).join('\n')}`);
        }
        save();
      }

      // 2. held overnight (or not sent) -> the morning, or the next tick
      const hour = new Date(now + 3 * 3600000).getUTCHours();
      if (state.held.length && hour >= 7 && hour < 22 && !paused()) {
        state.held = state.held.filter((i) => !i.date || i.date >= today);
        const due = state.held.slice(0, 5); // the rest wait their turn
        if (state.posts.count < MAX_POSTS_A_DAY && await postItems(due, now)) state.held = state.held.filter((i) => !due.includes(i));
        save();
      }

      // 3. the evening summary, when something in it is new or happens tomorrow
      if (hour >= 19 && hour < 22 && state.digest.date !== today && !paused()) {
        const text = formatDigest(state.events, now);
        const keys = state.events.map(keyOf);
        const tomorrow = todayOf(now + 86400000);
        if (text && (keys.some((k) => !state.digest.keys.includes(k)) || state.events.some((e) => e.date === tomorrow))) {
          if (await send(cls.id, text)) state.digest = { date: today, keys };
        } else state.digest = { date: today, keys: state.digest.keys };
        save();
      }
    } catch (e) {
      console.log(`[rep] tick failed: ${e.message}`);
    } finally { busy = false; }
  }
  setInterval(tick, TICK_MS);
  setTimeout(tick, 30000);

  // each new message: commands from you, or text from a watched group into the batch
  return async function onMessage(raw) {
    const jid = raw?.key?.remoteJid;
    if (!jid || !raw.message) return;
    const text = textOf(normalizeMessageContent(raw.message));
    const sentAt = num(raw.messageTimestamp) * 1000;
    if (raw.key.fromMe && selves.has(jidNormalizedUser(jid))) {
      const cmd = text.toLowerCase().match(/^rep (pause|resume|status)$/)?.[1];
      if (!cmd) return;
      if (cmd === 'pause') state.paused = true;
      if (cmd === 'resume') state.paused = false;
      save();
      await send(self, `Class-rep watcher: ${paused() ? 'paused' : 'on'}. ${state.posts.count} posts today, ${state.buffer.length} messages waiting, ${state.events.length} dates coming up.`);
      return;
    }
    if (!watch.has(jid) || raw.key.fromMe || !worthReading(text)) return;
    if (Date.now() - sentAt > 2 * 86400000) return; // old history: not news any more
    state.buffer.push({ group: watch.get(jid), groupId: jid, sender: raw.pushName || '', time: sentAt || Date.now(), text });
    if (state.buffer.length > 200) state.buffer = state.buffer.slice(-200);
    save();
    tick();
  };
}
