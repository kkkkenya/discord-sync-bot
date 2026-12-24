// The whole Crux API as one Vercel function: /api/* and /auth/* are rewritten here (study/vercel.json).
// Each request loads the signed-in student's document, runs the route with it as `data`, and saves it once.
import { waitUntil as vercelWaitUntil } from '@vercel/functions';
import { db } from '../../lib/db.js';
import { authRoute, avatarOf, memberOf, readSession, RECHECK_MS, rememberUser, sessionCookie, tierFor, trialEndsOf } from '../server/auth.js';
import { runBackup, supabaseStorage } from '../server/backup.js';
import { docStore, withSavedDoc } from '../server/doc-store.js';
import { fileBytes } from '../server/file-bytes.js';
import { withReward } from '../server/rewards.js';
import { aiToken, relay } from '../server/ai-relay.js';
import { nairobiDay } from '../server/plan.js';
import { dispatch } from '../server/routes.js';
import { cleanRooms, ROOM_PATHS, roomsRoute } from '../server/rooms-routes.js';
import { HUB_PATHS, hubRoute } from '../server/hub-desk-routes.js';
import { evidenceRecorder, makeTutorRoutes, TUTOR_PATHS } from '../server/tutor-routes.js';
import { VERSION } from '../server/store.js';

// keeps a tutor turn alive after the phone drops (Vercel); a no-op where the package has no request context (local)
const waitUntil = (promise) => { try { vercelWaitUntil(promise); } catch { /* local */ } };
const MAX_BODY = 14 * 1024 * 1024; // photos of working and voice teach-backs come in as base64
const json = (body, status = 200) => Response.json(body ?? null, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (message, status) => Object.assign(new Error(message), { status });

// The tier rides in the cookie; once a day it's read again from the member's roles (joined, paid, or left).
async function recheck(session, { db, member }) {
  const old = session.tier === 'trial' && !('trialEnds' in session); // signed in before the session carried it
  if (!old && Date.now() - (session.checked || 0) < RECHECK_MS) return { user: session };
  let m;
  try { m = await member(session.id); } catch (e) { console.error('role check:', e.message); return { user: session }; } // Discord down: keep the tier, try again next request
  const user = { id: session.id, name: m?.nick || session.name, tier: tierFor(m, session.id), avatar: avatarOf(m?.user) || session.avatar, trialEnds: trialEndsOf(m) };
  await rememberUser(db, user).catch((e) => console.error('crux_users:', e.message));
  return { user, cookie: sessionCookie(user) };
}

export function makeRouter(docs, deps = { db, member: memberOf }) {
  const tutor = deps.tutor || makeTutorRoutes({ waitUntil, recordEvidence: evidenceRecorder(docs) });
  return async function handle(request) {
    const url = new URL(request.url);
    const auth = url.searchParams.get('auth');
    if (auth) return authRoute(auth, request, deps);
    const path = `/api/${url.searchParams.get('path') || ''}`;
    if (path === '/api/health') return json({ ok: true, version: VERSION });
    // hosted models for the desktop app: a relay key, not the session cookie (server/ai-relay.js)
    if (path.startsWith('/api/ai/v1/') || path === '/api/ai/usage') return relay(request, path);
    if (path === '/api/cron/backup') { // Vercel's daily cron (vercel.json) sends the CRON_SECRET
      if (!process.env.CRON_SECRET || request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return json({ error: 'Not allowed.' }, 401);
      const backup = await runBackup({ db: deps.db, storage: deps.storage || supabaseStorage });
      const rooms = await cleanRooms().catch((e) => ({ error: e.message })); // study rooms: end old ones, delete after 7 days
      return json({ ...backup, rooms });
    }
    try {
      const session = readSession(request);
      if (!session) throw fail('Sign in first.', 401);
      const { user: u, cookie } = await recheck(session, deps);
      const user = await withReward({ id: u.id, name: u.name, tier: u.tier }, nairobiDay()); // Premium earned by adding files to the hub
      const reply = (body, status) => { const r = json(body, status); if (cookie) r.headers.append('Set-Cookie', cookie); return r; };
      if (user.tier === 'none') return reply({ error: 'no-access' }, 403);
      if (path === '/api/me') return reply({ ...user, avatar: u.avatar || null, ...(user.tier === 'trial' && { trialEnds: u.trialEnds ?? null }) }); // the desktop app shows it on its rail
      if (path === '/api/ai/token') return reply(aiToken(user)); // the desktop app's key for hosted models (12 hours)
      // the PDF viewer's byte ranges: no document to load, and the bytes go back as they are
      if (path === '/api/files/bytes') { const r = await fileBytes(new URLSearchParams(url.searchParams)); if (cookie) r.headers.append('Set-Cookie', cookie); return r; }
      let body = null;
      if (['POST', 'PUT', 'PATCH'].includes(request.method)) {
        const text = await request.text();
        if (text.length > MAX_BODY) throw fail('That upload is too big.', 413);
        try { body = text ? JSON.parse(text) : {}; } catch { throw fail('That request was not valid JSON.', 400); }
      }
      const query = new URLSearchParams(url.searchParams);
      query.delete('path');
      // study rooms read only their own tables: no document to load or save (a full room polls every 20 s)
      if (ROOM_PATHS.test(path)) return reply(await roomsRoute(request.method, path, query, body, user));
      // the tutor: its own table and the relay, before any document load (a turn can run for minutes)
      if (TUTOR_PATHS.test(path)) { const r = await tutor({ method: request.method, path, body }, user); if (cookie) r.headers.append('Set-Cookie', cookie); return r; }
      if (HUB_PATHS.test(path)) return reply(await hubRoute(request.method, path, query, body, user)); // the Hub files desk: Discord and Supabase only
      const aiNotes = [];
      const result = await withSavedDoc(docs, user.id, (extra) => dispatch(request.method, path, query, body, { user, today: nairobiDay(), aiNotes, ...extra }));
      if (result instanceof Response) { // a file download (Anki export)
        if (cookie) result.headers.append('Set-Cookie', cookie);
        return result;
      }
      const r = reply(result);
      if (aiNotes.length) r.headers.set('X-Crux-Note', [...new Set(aiNotes)].join(' ')); // one note, however many calls switched
      return r;
    } catch (e) {
      if (!e.status) console.error(e);
      // no status = something broke inside: the message can carry table names and paths, so it stays in the log
      return json({ error: e.status ? e.message : 'Something went wrong on our side. Try again.', ...(e.resetsAt && { resetsAt: e.resetsAt }), ...(e.code && e.action && { code: e.code, action: e.action }), ...(e.waitSeconds != null && { waitSeconds: e.waitSeconds }) }, e.status || 500);
    }
  };
}

const handle = makeRouter(docStore(db));
export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
