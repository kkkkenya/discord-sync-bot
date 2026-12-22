// Engineering Study Hub community bot, the conversation half (runs on the PC; starts with Windows).
// The daily posts are sent by GitHub Actions (scheduler.js), so they go out even when this isn't running.
//   npm start      chat          npm run try     also send any of today's posts not sent yet, right now
import { config } from 'dotenv';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client, Events, GatewayIntentBits } from 'discord.js';
import { CHANNEL } from './config.js';
import { onMessage } from './talk.js';
import { claim, holderPid } from '../../lib/one-copy.js';

config({ path: new URL('../.env', import.meta.url), quiet: true });
for (const key of ['COMMUNITY_DISCORD_TOKEN', 'GEMINI_API_KEY']) {
  if (!process.env[key]) { console.error(`Missing ${key} in community/.env. Double-click setup.bat to add it.`); process.exit(1); }
}

// one copy at a time
const LOCK = fileURLToPath(new URL('../data/bot.lock', import.meta.url));
if (!await claim(LOCK)) { console.error(`Already running (process ${holderPid(LOCK)}).`); process.exit(2); } // 2: start-bot.bat stops looping

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent], // MessageContent: on in the Developer Portal
});

client.once(Events.ClientReady, async () => {
  const channel = await client.channels.fetch(CHANNEL).catch((e) => console.error(`can't open #general-chat: ${e.message}`));
  console.log(`Signed in as ${client.user.tag}: chatting in #${channel?.name ?? CHANNEL}, its threads, and wherever it's mentioned.`);
  let posting = false; // never two scheduler runs at once
  const runPosts = (args) => {
    if (posting) return;
    posting = true;
    execFile(process.execPath, ['scheduler.js', ...args], { cwd: new URL('..', import.meta.url), timeout: 14 * 60e3 }, (e, out, err) => { posting = false; console.log(`posts: ${out}${err}`.trim()); });
  };
  if (process.argv.includes('--post-now')) runPosts(['--now']);
  // GitHub Actions sends the posts too, but often hours late; whichever runs first sends, the other skips.
  setInterval(() => runPosts([]), 15 * 60e3);
});

client.on(Events.MessageCreate, (msg) => onMessage(msg, client).catch((e) => console.error('message:', e.message)));
client.on(Events.Error, (e) => console.error('Discord error:', e.message));
process.on('unhandledRejection', (e) => console.error('Unhandled:', e));
client.login(process.env.COMMUNITY_DISCORD_TOKEN);
