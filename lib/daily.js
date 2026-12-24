// The once-a-day job: ends free trials, sends reminders, handles Basic's and Premium's semester renewals, and runs
// Study Hub Milestones: today's tasks in #daily-logs, streak-saver DMs, and the recap on Sundays.
// Every reminder belongs to one Nairobi date, so a job that runs once a day sends each exactly once, whatever the hour.
// runDaily(now, { dry: true }) reports what it would do without changing anything.
import { api, dm, fmtDay, isoDay, sleep } from './discord.js';
import { morningPost, streakSavers, weeklyRecap } from './logbook.js';
import { diffDays } from './milestones.js';
import { APPROVED, access } from './plans.js';
import { trialEnd } from './trial.js';
import {
  APP_ID, CHANNELS, EXISTING, GUILD_ID, MPESA, PRICES, REMIND_DAYS_BEFORE, RENEW_REMIND_DAYS_BEFORE, ROLES,
} from './config.js';

const DAY = 24 * 3600 * 1000;
const daysUntil = (due, now) => diffDays(isoDay(now), isoDay(due));
const howToPay = `Send **KES ${PRICES.basic}** by M-Pesa to **${MPESA.number} (${MPESA.name})**, then press **I've paid** in #plans.`;

const MSG = {
  trialReminder: (name, end) => `Hi ${name}, your free week on Engineering Study Hub ends on **${fmtDay(end)}**.\nTo keep access to the unit libraries (past papers, CATs, notes), it's **KES ${PRICES.basic} for the whole semester**.\n${howToPay}`,
  trialEnded: (name) => `Hi ${name}, your 7-day free trial on Engineering Study Hub has ended.\nYou can still chat in the community channels and see every unit in your department's library.\nTo open the libraries again: ${howToPay}`,
  existingReminder: (role) => `<@&${role}> Reminder: free access to the unit libraries ends on **${fmtDay(EXISTING.deadline)}**, in 2 days.\n${howToPay}`,
  renewReminder: (name, due) => `Hi ${name}, your Engineering Study Hub semester access ends on **${fmtDay(due)}**.\nRenew for KES ${PRICES.basic}: ${howToPay}`,
  renewEnded: (name) => `Hi ${name}, your semester access to the unit libraries has ended.\nRenew any time: ${howToPay}`,
  premiumReminder: (name, due) => `Hi ${name}, your Mimosa plan ends on **${fmtDay(due)}**.\nKeep it next semester: send **KES ${PRICES.premium}** by M-Pesa to **${MPESA.number} (${MPESA.name})**, then press **I've paid** in #plans and pick Mimosa.`,
  vvipReminder: (name, due) => `Hi ${name}, your Acrux plan ends on **${fmtDay(due)}**.
Keep it next semester: send **KES ${PRICES.vvip}** by M-Pesa to **${MPESA.number} (${MPESA.name})**, then press **I've paid** in #plans and pick Acrux.`,
  vvipEnded: (name, keepsMimosa) => `Hi ${name}, your Acrux plan for this semester has ended.${keepsMimosa ? ' You still have Mimosa.' : ''}
Acrux is **KES ${PRICES.vvip} a semester**, or **KES ${PRICES.vvipup}** to upgrade if you have Mimosa. Send it by M-Pesa to **${MPESA.number} (${MPESA.name})**, then press **I've paid** in #plans.`,
  premiumEnded: (name) => `Hi ${name}, your Mimosa plan for this semester has ended.\nMimosa is **KES ${PRICES.premium} a semester**, or **KES ${PRICES.upgrade}** to upgrade if you have Gacrux. Send it by M-Pesa to **${MPESA.number} (${MPESA.name})**, then press **I've paid** in #plans.`,
};

async function allMembers() {
  const out = [];
  for (let after = '0'; ;) {
    const page = await api('GET', `/guilds/${GUILD_ID}/members?limit=1000&after=${after}`);
    out.push(...page);
    if (page.length < 1000) return out;
    after = page[page.length - 1].user.id;
  }
}

// The latest approval of each plan per member, read from the #payments log written by /api/interactions.
// unsure: members with an approval line that can't be trusted (not written by the bot) or read; their roles stay.
async function approvals() {
  const latest = new Map(); // userId -> { basic, premium, upgrade, vvip, vvipup } (dates)
  const unsure = new Set();
  for (let before = ''; ;) {
    const page = await api('GET', `/channels/${CHANNELS.payments}/messages?limit=100${before ? `&before=${before}` : ''}`);
    for (const m of page) {
      const who = m.content.match(/from <@(\d+)>/);
      if (!who || !/^✅ \*\*Approved/m.test(m.content)) continue;
      const ok = m.content.match(APPROVED);
      const date = ok ? new Date(`${ok[2]}T12:00:00+03:00`) : null;
      if (m.author?.id !== APP_ID || !date || Number.isNaN(date.getTime())) {
        unsure.add(who[1]);
        continue;
      }
      const rec = latest.get(who[1]) || {};
      if (!rec[ok[1]] || rec[ok[1]] < date) {
        rec[ok[1]] = date;
        if (ok[1] === 'vvip') rec.vvipHadMimosa = /^Has Mimosa now: yes/m.test(m.content); // keeps a lifetime Mimosa
      }
      latest.set(who[1], rec);
    }
    if (page.length < 100) return { latest, unsure };
    before = page[page.length - 1].id;
  }
}

export async function runDaily(now = new Date(), { dry = false } = {}) {
  const report = { now: now.toISOString(), dry, trialReminders: [], trialsEnded: [], existingReminder: false, renewalReminders: [], renewalsEnded: [], held: [], errors: [] };
  // one failed call (a member who just left, a role above the bot's) is reported and the job carries on
  const guard = async (what, fn) => {
    try { await fn(); } catch (e) { report.errors.push(`${what}: ${String(e.message).slice(0, 200)}`); }
  };
  const roles = await api('GET', `/guilds/${GUILD_ID}/roles`);
  const staff = new Set(roles.filter((r) => BigInt(r.permissions) & (1n << 3n)).map((r) => r.id));
  const members = await allMembers();
  const name = (m) => m.nick || m.user.global_name || m.user.username;
  const isPaid = (m) => m.roles.some((r) => r === ROLES.paid || r === ROLES.premium || r === ROLES.vvip || staff.has(r));

  // 1. free trials
  for (const m of members) {
    if (m.user.bot || !m.roles.includes(ROLES.trial) || isPaid(m)) continue;
    await guard(`trial: ${name(m)}`, async () => {
      const existing = new Date(m.joined_at) < EXISTING.cutoff;
      const end = trialEnd(m.joined_at);
      if (!end) { report.held.push(`${name(m)}: Discord gave no join date, so the trial's end is unknown; role left as it is`); return; }
      const left = end - now;
      if (left <= 0) {
        if (existing && !EXISTING.announced) return;
        report.trialsEnded.push(name(m));
        if (dry) return;
        await api('DELETE', `/guilds/${GUILD_ID}/members/${m.user.id}/roles/${ROLES.trial}`);
        if (!existing) await dm(m.user.id, MSG.trialEnded(name(m))); // existing members were told in #announcements
        await sleep(300);
      } else if (!existing && daysUntil(end, now) === REMIND_DAYS_BEFORE - 1) {
        report.trialReminders.push(name(m));
        if (!dry) await dm(m.user.id, MSG.trialReminder(name(m), end));
      }
    });
  }

  // 2. one reminder in #announcements for the members who had free access before the trial existed
  const remindFrom = EXISTING.deadline.getTime() - (REMIND_DAYS_BEFORE + 1) * DAY;
  if (EXISTING.announced && now >= remindFrom && now < remindFrom + DAY) {
    report.existingReminder = true;
    if (!dry) {
      await guard('announcement reminder', async () => {
        const chans = await api('GET', `/guilds/${GUILD_ID}/channels`);
        const ann = chans.find((c) => c.name === 'announcements');
        if (ann) await api('POST', `/channels/${ann.id}/messages`, { content: MSG.existingReminder(ROLES.trial), allowed_mentions: { roles: [ROLES.trial] } });
      });
    }
  }

  // 3. Basic and Premium last a semester from approval (the upgrade until the Basic semester ends). Premium bought
  //    before the price switch, or given by hand, never ends (lib/plans.js).
  const byId = new Map(members.map((m) => [m.user.id, m]));
  const windowOf = (due) => (due <= now ? 'ended' : daysUntil(due, now) === RENEW_REMIND_DAYS_BEFORE - 1 ? 'remind' : null);
  let latest = new Map(), unsure = new Set(); // unread #payments means nobody's role is touched
  await guard('reading #payments', async () => ({ latest, unsure } = await approvals()));
  for (const uid of unsure) report.held.push(`${byId.has(uid) ? name(byId.get(uid)) : uid}: an approval line in #payments can't be trusted or read; roles left as they are`);
  for (const [uid, rec] of latest) {
    const m = byId.get(uid);
    if (!m || unsure.has(uid) || m.roles.some((r) => staff.has(r))) continue;
    await guard(`renewal: ${name(m)}`, async () => {
      const a = access(rec, { premiumRole: m.roles.includes(ROLES.premium) });
      // Acrux ends first or on the same day as Mimosa (Acrux includes Mimosa, lib/plans.js)
      const vvip = a.vvipDue && m.roles.includes(ROLES.vvip) ? windowOf(a.vvipDue) : null;
      const vvipWithPremium = a.vvipDue && a.premiumDue && a.vvipDue.getTime() === a.premiumDue.getTime();
      if (vvip === 'ended' && (a.lifetime || !vvipWithPremium || !m.roles.includes(ROLES.premium))) {
        report.renewalsEnded.push(`${name(m)} (Acrux)`);
        if (dry) return;
        const keepsMimosa = m.roles.includes(ROLES.premium);
        await api('DELETE', `/guilds/${GUILD_ID}/members/${uid}/roles/${ROLES.vvip}`);
        if (!keepsMimosa && !a.lifetime && a.paidDue && a.paidDue <= now && m.roles.includes(ROLES.paid)) {
          await api('DELETE', `/guilds/${GUILD_ID}/members/${uid}/roles/${ROLES.paid}`);
        }
        await dm(uid, MSG.vvipEnded(name(m), keepsMimosa));
        await sleep(300);
        return;
      }
      if (vvip === 'remind') {
        report.renewalReminders.push(`${name(m)} (Acrux)`);
        if (!dry) await dm(uid, MSG.vvipReminder(name(m), a.vvipDue));
      }
      if (a.lifetime) return;
      const premium = a.premiumDue && m.roles.includes(ROLES.premium) ? windowOf(a.premiumDue) : null;
      const paid = a.paidDue && m.roles.includes(ROLES.paid) ? windowOf(a.paidDue) : null;
      // one message when Premium and the libraries end on the same day: Premium's
      const sameDay = a.premiumDue && a.paidDue && a.premiumDue.getTime() === a.paidDue.getTime();
      if (premium === 'ended') {
        const wasVvip = vvip === 'ended';
        report.renewalsEnded.push(`${name(m)} (${wasVvip ? 'Acrux' : 'Mimosa'})`);
        if (dry) return;
        if (wasVvip) await api('DELETE', `/guilds/${GUILD_ID}/members/${uid}/roles/${ROLES.vvip}`);
        await api('DELETE', `/guilds/${GUILD_ID}/members/${uid}/roles/${ROLES.premium}`);
        if (paid === 'ended') await api('DELETE', `/guilds/${GUILD_ID}/members/${uid}/roles/${ROLES.paid}`);
        await dm(uid, wasVvip ? MSG.vvipEnded(name(m), false) : MSG.premiumEnded(name(m)));
        await sleep(300);
        return;
      }
      if (vvip === 'remind') { if (sameDay) return; } // one reminder a day: the Acrux one covers Mimosa
      else if (premium === 'remind') {
        report.renewalReminders.push(`${name(m)} (Mimosa)`);
        if (!dry) await dm(uid, MSG.premiumReminder(name(m), a.premiumDue));
        if (sameDay) return;
      }
      if (paid === 'ended') {
        report.renewalsEnded.push(name(m));
        if (dry) return;
        await api('DELETE', `/guilds/${GUILD_ID}/members/${uid}/roles/${ROLES.paid}`);
        await dm(uid, MSG.renewEnded(name(m)));
        await sleep(300);
      } else if (paid === 'remind' && !sameDay) {
        report.renewalReminders.push(name(m));
        if (!dry) await dm(uid, MSG.renewReminder(name(m), a.paidDue));
      }
    });
  }

  // 4. Study Hub Milestones: streak-saver DMs every day, and the Sunday recap of the week in #daily-logs
  report.morningPost = await morningPost(isoDay(now), { dry }).catch((e) => ({ error: String(e.message).slice(0, 200) }));
  report.streakSavers = await streakSavers(isoDay(now), { dry }).catch((e) => ({ error: String(e.message).slice(0, 200) }));
  if (now.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Africa/Nairobi' }) === 'Sunday') {
    report.milestonesRecap = await weeklyRecap(isoDay(now), { dry }).catch((e) => ({ error: String(e.message).slice(0, 200) }));
  }
  return report;
}
