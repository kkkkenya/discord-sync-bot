// Discord Interactions endpoint: the "I've paid" button, the payment form, staff Approve/Reject, the #to-sort
// Sort buttons, and every slash command (/find, /group, /streak... see lib/commands.js).
// Set as the app's Interactions Endpoint URL: https://<project>.vercel.app/api/interactions
import { api, dm, isValidSignature, isoDay } from '../lib/discord.js';
import { APP_ID, CHANNELS, GUILD_ID, MPESA, PRICES, ROLES, WHATSAPP } from '../lib/config.js';
import { canSort, forwardTo, partsOf, postsFor } from '../lib/sorting.js';
import { handleCommand, handleComponent } from '../lib/commands.js';
import { handleLogAutocomplete } from '../lib/logbook.js';
import { planFromForm, planName, rolesFor } from '../lib/plans.js';
import { waitUntil } from '../lib/wait-until.js';

const ADMINISTRATOR = 1n << 3n;
const MANAGE_ROLES = 1n << 28n;
const json = (obj) => new Response(JSON.stringify(obj), { headers: { 'Content-Type': 'application/json' } });
const ephemeral = (content) => json({ type: 4, data: { content, flags: 64, allowed_mentions: { parse: [] } } });

const CLAIMS_PER_DAY = 5;

const paymentForm = {
  type: 9, // MODAL
  data: {
    custom_id: 'pay:form',
    title: 'Confirm your M-Pesa payment',
    components: [
      { type: 1, components: [{ type: 4, custom_id: 'code', label: 'M-Pesa code (start of the SMS)', style: 1, min_length: 8, max_length: 12, placeholder: 'e.g. TJK4ABC12D', required: true }] },
      { type: 1, components: [{ type: 4, custom_id: 'sender', label: 'Name the money was sent from', style: 1, max_length: 60, placeholder: 'As it appears on M-Pesa', required: true }] },
      { type: 1, components: [{ type: 4, custom_id: 'plan', label: 'Plan: Gacrux, Mimosa, Acrux or Upgrade', style: 1, value: 'Gacrux', max_length: 20, required: true }] },
    ],
  },
};

const premiumGuide = [
  '',
  '**How to find things in Mimosa:**',
  '• **Unit forums:** open the forum for your course and year (e.g. `mech-year-3`, `civil-year-2`, `ecu-year-1`). Each unit has its own post with its notes, past papers and slides. Search the unit code (e.g. EMM 305) to jump to it.',
  '• **Common units:** first-year ECU and university-wide UCU units are in `ecu-year-1`, `ecu-year-2`, `ecu-upper-years` and `ucu-university-common`.',
  '• **Book shelves:** textbooks are grouped by topic (Thermodynamics, Fluid Mechanics, Engineering Mathematics and more). Browse a shelf when you want a book, not a single unit.',
  '• **#pdf-library:** general files that don\'t belong to one unit.',
  `Can't find a unit? Message us on WhatsApp and we'll add it: ${WHATSAPP}`,
  '',
];

const receipt = (plan) => [
  `✅ **Payment confirmed: ${planName(plan)}** (KES ${PRICES[plan]})`,
  plan === 'vvip' ? 'You now have Acrux, with everything in Mimosa and all the unit libraries, for this semester (120 days).'
    : plan === 'vvipup' ? 'You now have Acrux until your Mimosa semester ends (a full semester if your Mimosa is for life).'
      : plan === 'premium' ? 'You now have Mimosa and all the unit libraries for this semester (120 days).'
        : plan === 'upgrade' ? 'You now have Mimosa until your Gacrux semester ends.'
          : 'You now have full access to the unit libraries for this semester.',
  ...(plan === 'vvip' || plan === 'vvipup' ? ['In Crux: 80 AI actions a day, and every model in the desktop app at any effort.'] : []),
  ...(plan !== 'basic' ? premiumGuide : []),
  'Thanks for supporting Engineering Study Hub. Good luck with your CATs!',
].join('\n');

const rejection = [
  'We couldn\'t match your M-Pesa payment yet.',
  `Check that you sent it to **${MPESA.number} (${MPESA.name})** and that the code is right, then press **I've paid** again.`,
  `Still stuck? Message us on WhatsApp: ${WHATSAPP}`,
].join('\n');

// Acknowledge a button press within Discord's 3 seconds, then finish. work(message) gets the message as it is now and
// is skipped when its buttons are already gone (a double press, or someone else was first).
async function later(i, work) {
  const job = (async () => {
    const now = await api('GET', `/channels/${i.channel_id}/messages/${i.message.id}`).catch(() => null);
    const message = now?.content != null ? now : i.message;
    if (message.components && !message.components.length) return;
    await work(message);
  })().catch(async (e) => {
    console.error(e);
    await api('POST', `/webhooks/${APP_ID}/${i.token}`, { content: 'That didn’t go through. Check the message and try again.', flags: 64 }).catch(() => {});
  });
  if (!waitUntil(job)) await job;
  return json({ type: 6 }); // DEFERRED_UPDATE_MESSAGE: the message is edited with the bot's own rights
}
const edit = (i, content, components) => api('PATCH', `/channels/${i.channel_id}/messages/${i.message.id}`, { content, components, allowed_mentions: { parse: [] } });

async function handleSort(i, user) {
  if (!(await canSort(i.member))) return ephemeral('Only reps and admins can sort files.');
  const [, action, fileMsgId] = i.data.custom_id.split(':');
  // the buttons go first (so a second press finds nothing to do), then every part of a split book, in order
  const sortInto = (ids, line) => later(i, async (note) => {
    const parts = partsOf(note.content, fileMsgId);
    await edit(i, note.content, []);
    const sent = await Promise.allSettled(ids.map(async (id) => { for (const p of parts) await forwardTo(id, p, i.channel_id); }));
    const failed = sent.find((r) => r.status === 'rejected');
    if (failed) {
      console.error(failed.reason);
      return edit(i, `${note.content}\n\n⚠️ Sorting failed part way. Check where it landed before trying again.`, note.components);
    }
    return edit(i, `${note.content}\n\n${line}`, []);
  });

  if (i.type === 3 && action === 'start') {
    return json({ type: 9, data: {
      custom_id: `sort:form:${fileMsgId}`,
      title: 'Sort into a unit',
      components: [{ type: 1, components: [{ type: 4, custom_id: 'code', label: 'Unit code (e.g. EMM 305 or ECU107)', style: 1, min_length: 6, max_length: 9, required: true }] }],
    } });
  }
  if (i.type === 3 && action === 'library') {
    return sortInto([CHANNELS.library], `📚 Sent to #pdf-library by <@${user.id}> on ${isoDay(new Date())}`);
  }
  if (i.type === 5 && action === 'form') {
    const raw = i.data.components[0].components[0].value.toUpperCase();
    const m = raw.match(/([A-Z]{3})\s*-?\s*(\d{3})/);
    if (!m) return ephemeral(`"${raw}" doesn't look like a unit code. Use three letters and three numbers, like EMM 305.`);
    const code = `${m[1]} ${m[2]}`;
    const posts = await postsFor(code);
    if (!posts.length) return ephemeral(`There's no post for ${code} yet. Rename the file with its code and drop it in again; the bot creates the post.`);
    return sortInto(posts.map((p) => p.id), `✅ Sorted into **${posts[0].name}**${posts.length > 1 ? ` (and its other-year post)` : ''} by <@${user.id}> on ${isoDay(new Date())}`);
  }
  return ephemeral('Unknown sort action.');
}

export async function POST(request) {
  const signature = request.headers.get('x-signature-ed25519');
  const timestamp = request.headers.get('x-signature-timestamp');
  const body = await request.text();
  if (!signature || !timestamp || !isValidSignature(signature, timestamp, body)) {
    return new Response('invalid request signature', { status: 401 });
  }
  return handle(JSON.parse(body));
}

// A verified interaction (exported for tests).
export async function handle(i) {
  if (i.type === 1) return json({ type: 1 }); // PING (Discord checks the endpoint with this)

  const user = i.member?.user || i.user;
  try {
    // ── #to-sort: files the upload bot couldn't place ──
    if (i.data?.custom_id?.startsWith('sort:')) return await handleSort(i, user);

    // ── community: slash commands, daily-problem and group buttons (lib/commands.js) ──
    if (i.type === 4) return await handleLogAutocomplete(i, user); // only /milestone uses autocomplete
    if (i.type === 2) return await handleCommand(i, user);
    if (/^(dp|grp):/.test(i.data?.custom_id || '')) return await handleComponent(i, user);

    // ── buttons ──
    if (i.type === 3) {
      const [ns, action, uid, plan] = i.data.custom_id.split(':');
      if (ns !== 'pay') return ephemeral('Unknown button.');
      if (action === 'start') return json(paymentForm);

      const perms = BigInt(i.member?.permissions || '0');
      if (!(perms & (ADMINISTRATOR | MANAGE_ROLES))) return ephemeral('Only staff can do that.');
      if (action === 'approve') {
        return later(i, async (claim) => {
          const line = `✅ **Approved ${plan}** by <@${user.id}> on ${isoDay(new Date())}`;
          const write = (note, buttons = []) => edit(i, `${claim.content}\n\n${line}${note}`, buttons);
          // the record goes in first: the daily job takes back roles that have no approval behind them
          await write('');
          try {
            for (const r of rolesFor(plan, ROLES)) await api('PUT', `/guilds/${GUILD_ID}/members/${uid}/roles/${r}`);
          } catch (e) {
            console.error(e);
            return write('\n⚠️ Giving the roles failed. Press Approve again, or add them by hand.', claim.components);
          }
          await api('DELETE', `/guilds/${GUILD_ID}/members/${uid}/roles/${ROLES.trial}`).catch(() => {});
          if (!(await dm(uid, receipt(plan)))) await write(' (receipt DM failed: their DMs are closed)');
        });
      }
      if (action === 'reject') {
        return later(i, async (claim) => {
          const sent = await dm(uid, rejection);
          await edit(i, `${claim.content}\n\n❌ **Rejected** by <@${user.id}> on ${isoDay(new Date())}${sent ? '' : ' (DM failed: their DMs are closed)'}`, []);
        });
      }
      return ephemeral('Unknown button.');
    }

    // ── payment form submitted ──
    if (i.type === 5 && i.data.custom_id === 'pay:form') {
      const v = Object.fromEntries(i.data.components.flatMap((row) => row.components).map((c) => [c.custom_id, (c.value || '').trim()]));
      const code = v.code.toUpperCase().replace(/\s+/g, '');
      if (!/^[A-Z0-9]{8,12}$/.test(code)) {
        return ephemeral('That doesn\'t look like an M-Pesa code. It\'s the letters and numbers at the very start of the M-Pesa SMS, like `TJK4ABC12D`. Press **I\'ve paid** and try again.');
      }
      const held = i.member?.roles || [];
      const plan = planFromForm(v.plan, held, { premiumRole: ROLES.premium, vvipRole: ROLES.vvip });
      const hasBasic = held.includes(ROLES.paid);
      const hasPremium = held.includes(ROLES.premium);
      // flag a code that was already claimed (same SMS used twice)
      const recent = await api('GET', `/channels/${CHANNELS.payments}/messages?limit=100`);
      const reused = recent.find((m) => m.content.includes(`\`${code}\``));
      const today = isoDay(new Date());
      const mine = recent.filter((m) => m.content.startsWith('💰') && m.content.includes(`from <@${user.id}>`) && isoDay(new Date(m.timestamp)) === today);
      if (mine.length >= CLAIMS_PER_DAY) return ephemeral(`You've already sent ${mine.length} payment claims today. Staff can see them all; if something is wrong, message us on WhatsApp: ${WHATSAPP}`);
      await api('POST', `/channels/${CHANNELS.payments}/messages`, {
        content: [
          `💰 **Payment claim** from <@${user.id}> (${user.username})`,
          `Plan: **${planName(plan)}** (KES ${PRICES[plan]})`,
          ...(plan === 'upgrade' ? [hasBasic ? 'Has Gacrux now: yes' : '⚠️ Has Gacrux now: **no**. The upgrade price is for Gacrux members; ask for the rest of the Mimosa price.'] : []),
          ...(plan === 'vvipup' ? [hasPremium ? 'Has Mimosa now: yes' : '⚠️ Has Mimosa now: **no**. The Acrux upgrade price is for Mimosa members; ask for the rest of the Acrux price.'] : []),
          ...(plan === 'vvip' && hasPremium ? ['Has Mimosa now: yes'] : []),
          ...((plan === 'vvip' || plan === 'vvipup') && held.includes(ROLES.vvip) ? ['Has Acrux now: yes, so this renews it. Check the amount (KES 999 for a new semester).'] : []),
          `M-Pesa code: \`${code}\``,
          // one line, no markdown or mention characters: this is the only free text in an approval record
          `Sent from: ${v.sender.replace(/\s+/g, ' ').replace(/[*<>`]/g, '').replace(/[[\]]/g, '\\$&')}`,
          reused ? `⚠️ This code was already claimed: ${reused.content.split('\n')[0]}` : `Check M-Pesa (${MPESA.number}) for this code and amount, then approve.`,
        ].join('\n'),
        components: [{ type: 1, components: [
          { type: 2, style: 3, label: `Approve ${planName(plan)}`, custom_id: `pay:approve:${user.id}:${plan}` },
          { type: 2, style: 4, label: 'Reject', custom_id: `pay:reject:${user.id}` },
        ] }],
        allowed_mentions: { parse: [] },
      });
      return ephemeral(`Thanks! We've got your M-Pesa code \`${code}\` for **${planName(plan)}**. You'll get access as soon as it's confirmed, usually within a few minutes, and we'll DM you when it's done.`);
    }
  } catch (e) {
    console.error(e);
    return ephemeral(`Something went wrong on our side. Message us on WhatsApp and we'll sort it out: ${WHATSAPP}`);
  }
  return ephemeral('Unknown action.');
}
