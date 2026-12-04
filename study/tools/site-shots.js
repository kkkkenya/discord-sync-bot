// Screenshots of Crux in use, for the /crux/ page on engineeringhub.site: real screens with content on them (a book
// question, a worked solution with its free body diagram, a study guide, the notes bar), light and dark, laptop and
// phone, into study/shots/site/ (git-ignored). Run against local Crux on your own data:
//   start "Crux (local).bat" (or CRUX_LIVE_DATA=1 node server/index.js), then
//   node tools/site-shots.js http://localhost:5180
// Two notes are added for the notes bar and deleted at the end. Then, in the website repo: cd tools && npm run crux-shots
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const base = process.argv[2] || 'http://localhost:5180';
const out = fileURLToPath(new URL('../shots/site/', import.meta.url));
mkdirSync(out, { recursive: true });
const call = (method, path, body) => fetch(`${base}/api/${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).then((r) => r.json());

const UNIT = process.env.SHOT_UNIT || 'ECU 300'; // a unit still being studied (a passed unit is not shown in Practise)
const GUIDE_UNIT = 'EMM 302';
const qs = (await call('GET', `predict?unit=${encodeURIComponent(UNIT)}`)).questions;
const bookQ = qs.find((q) => /FUNDAMENTALS OF STRENGTH/i.test(q.source) && q.label === 'Example 1.1') || qs.find((q) => q.type === 'Book') || qs[0];
const solved = qs.find((q) => q.id === '1797-2' && q.explain) || qs.find((q) => q.explain) || qs[1] || qs[0];
const topic = (await call('GET', 'state')).data.topics.find((t) => t.unit === GUIDE_UNIT && t.guide);
const notes = [
  await call('POST', 'stickies', { unit: UNIT, from: `${UNIT} · Stress and Strain`, text: "Hooke's law: $\\sigma = E\\varepsilon$, with $E \\approx 200$ GPa for steel" }),
  await call('POST', 'stickies', { unit: UNIT, from: `${UNIT} · Shear`, text: 'Double shear: $\\tau = \\dfrac{P}{2A}$' }),
];

// the screens: [name, route, set up the page (optional), what to scroll to the top (optional)]
// Practise lists questions as buttons (the old dropdown is gone): open one by its label, its groups unfolded first
async function openQuestion(p, q) {
  const all = p.locator('.qnav-all');
  if (await all.isVisible().catch(() => false)) await all.click(); // a question is open: back to the full list
  await p.waitForTimeout(400);
  // click in the page: the list may sit in a folded rail that Playwright counts as hidden
  const hit = await p.evaluate((label) => {
    document.querySelectorAll('.qgroup').forEach((d) => { d.open = true; });
    const items = [...document.querySelectorAll('.qitem')];
    const b = items.find((x) => label && x.textContent.includes(label)) || items[0];
    if (b) b.click();
    return b ? b.textContent.trim().slice(0, 60) : null;
  }, q?.label || '');
  if (!hit) throw new Error('no question to open');
  await p.waitForTimeout(800);
}
const scenes = [
  ['today', 'today'],
  ['question', 'practise', async (p) => { await openQuestion(p, bookQ); }, '.qbox'],
  ['solution', 'practise', async (p) => {
    await openQuestion(p, solved);
    await p.getByRole('button', { name: /full solution/i }).first().click();
    await p.locator('.fbd').waitFor();
  }, '.solution'],
  ['guide', 'unit/EMM-302/topics', async (p) => {
    await p.locator('#learn select').selectOption(topic.id);
    await p.locator('.guide').waitFor();
    await p.locator('.guide details').first().evaluate((d) => { d.open = true; });
  }, '#learn'],
  ['focus', 'focus'],
  ['study', 'study'], // the chat-first Study screen (fixplan-j §12–13)
];

const browser = await chromium.launch({ channel: 'msedge' });
try {
  for (const theme of ['light', 'dark']) {
    for (const [device, viewport, scale] of [['laptop', { width: 1280, height: 800 }, 1.5], ['phone', { width: 390, height: 844 }, 2]]) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: scale, colorScheme: theme });
      await page.addInitScript((unit) => { localStorage.setItem('study-unit', unit); }, UNIT);
      for (const [name, route, setup, top] of scenes) {
        if (device === 'phone' && !['today', 'question', 'solution', 'guide', 'study'].includes(name)) continue;
        await page.goto(`${base}/#/${route}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(600);
        if (setup) await setup(page);
        await page.waitForLoadState('networkidle');
        if (top) await page.locator(top).first().evaluate((el) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -88); });
        await page.waitForTimeout(700); // maths and the wallpaper settle
        const file = `${out}${name}-${device}-${theme}.png`;
        await page.screenshot({ path: file });
        console.log(file);
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
  for (const n of notes) if (n?.id) await call('DELETE', `stickies/${n.id}`);
}
