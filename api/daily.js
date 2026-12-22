// Called once a day by Vercel Cron (see vercel.json). Vercel sends "Authorization: Bearer <CRON_SECRET>".
import { runDaily } from '../lib/daily.js';
import { db } from '../lib/db.js';
import { isoDay } from '../lib/discord.js';

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('unauthorized', { status: 401 });
  }
  // Vercel can deliver a cron twice: one run per Nairobi day (?force=1 runs it again by hand)
  const key = `daily:${isoDay(new Date())}`;
  if (new URL(request.url).searchParams.get('force') !== '1') {
    // if the mark can't be written, run anyway: reminders and expiries matter more than a rare double
    const mark = await db.insert('community_state', [{ key, value: true }], { ignoreDuplicates: true }).catch(() => null);
    if (mark && !mark.length) return Response.json({ skipped: true, reason: 'already ran today' });
  }
  const report = await runDaily().catch(async (e) => {
    await db.remove('community_state', `key=eq.${key}`).catch(() => {}); // failed outright: let it be run again
    throw e;
  });
  console.log(JSON.stringify(report));
  return Response.json(report);
}
