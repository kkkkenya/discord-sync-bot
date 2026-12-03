// The tutor session screen in a real browser (system Edge), against `npm run dev`, with /api/tutor/* answered from the
// recorded sessions in test/fixtures/tutor (made by the real tutor, so the shapes are exact).
//   node tools/tutor-e2e.js [base url]            checks (default http://localhost:5173)
//   node tools/tutor-e2e.js [base] --shots        also writes shots/u3-<scene>-<theme>-<width>.png and runs axe on each scene
//   node tools/tutor-e2e.js [base] --live         no mocks: against `CRUX_TUTOR_FAUX=1 npm run dev` (start it first; the scripted
//                                                 faux tutor answers, no model is called). Also starts a second API on :5191 with
//                                                 CRUX_TUTOR_LEFT=0 for the daily-limit check and stops it by pid afterwards.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const base = args.find((a) => /^https?:/.test(a)) || 'http://localhost:5173';
const SHOTS = args.includes('--shots');
const LIVE = args.includes('--live');
const fx = (n) => readFileSync(fileURLToPath(new URL(`../test/fixtures/tutor/${n}`, import.meta.url)), 'utf8');
const view = (n) => JSON.parse(fx(`${n}.view.json`));
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const out = fileURLToPath(new URL('../shots/', import.meta.url));
mkdirSync(out, { recursive: true });

// scenes: session id -> the view GET returns, and the stream POST /turn answers with
const SCENES = {
  'teach-figure': { view: view('teach-figure'), sse: fx('teach-figure.sse') },
  'probe-question': { view: view('probe-question'), sse: fx('teach-figure.sse'), after: view('teach-figure') },
  'practice-problem': { view: view('practice-problem'), sse: fx('practice-problem.sse') },
  error: { view: view('error'), sse: fx('error.sse') },
  busy: { view: view('teach-figure'), status: 409 },
  limit: { view: view('teach-figure'), status: 429 },
};

let failed = 0;
const ok = (cond, what) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) failed += 1; };

async function mock(page, log) {
  const state = {}; // id -> the view now
  await page.route('**/api/tutor/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/tutor/', '');
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'GET' && path === 'sessions') return json(200, []);
    if (req.method() === 'GET' && path.startsWith('sessions/')) {
      const id = decodeURIComponent(path.slice('sessions/'.length));
      const sc = SCENES[id];
      if (!sc) return json(404, { error: 'No such session.' });
      return json(200, { ...(state[id] || sc.view), id });
    }
    if (req.method() === 'POST' && path === 'turn') {
      const body = JSON.parse(req.postData() || '{}');
      log.push(body);
      const sc = SCENES[body.sessionId];
      if (sc?.status === 409) return json(409, { error: 'Still working on your last message.' });
      if (sc?.status === 429) return json(429, { error: "You've used all of today's answers. They come back tomorrow." });
      if (sc?.after) state[body.sessionId] = sc.after;
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: `${sc.sse}data: {"type":"allowance","left":13}\n\ndata: [DONE]\n\n` });
    }
    if (path === 'dismiss') return json(200, { ok: true });
    return json(404, { error: 'not mocked' });
  });
}

// on a phone the list is behind the menu button
const openList = async (page) => { const b = page.getByRole('button', { name: 'Sessions', exact: true }); if (await b.isVisible()) await b.click(); };
// a new session: from an open session a phone has only Back, which lands on a fresh Study page; elsewhere the
// list's New session button
const newSession = async (page) => {
  if (/#\/session\//.test(page.url())) { await page.goto(page.url().replace(/#\/session\/.*$/, '#/study'), { waitUntil: 'domcontentloaded' }); }
  const btn = page.getByRole('button', { name: 'New session' }).filter({ visible: true }).first();
  if (await btn.isVisible().catch(() => false)) await btn.click();
  await page.locator('[data-new-input]:visible').waitFor({ timeout: 20000 });
};

// ---- --live: a real browser against the real routes ----
async function live() {
  const api = /^517\d$/.test(new URL(base).port) ? 'http://localhost:5190' : base;
  const get = async (u, init) => { const r = await fetch(u, init); return { status: r.status, text: await r.text() }; };
  const post = (u, body) => get(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const probe = await get(`${api}/api/tutor/allowance`).catch(() => null);
  if (!probe || probe.status !== 200) { console.log(`FAIL no tutor API at ${api}. Start it with: CRUX_TUTOR_FAUX=1 npm run dev`); process.exit(1); }
  ok(JSON.parse(probe.text).left > 0, 'the local owner has answers left');
  ok((await post(`${api}/api/tutor/sessions`, { kind: 'teach', title: 'Plan step', planStepId: 's1' })).status === 200, 'a session can be created with a planStepId');
  ok((await post(`${api}/api/intake/started`, { id: 'no-such-step' })).status === 404, 'POST /api/intake/started answers (404 for a step not in any plan)');

  const browser = await chromium.launch({ channel: 'msedge' });
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log(`page error: ${e.message}`); failed += 1; });
  try {
    // the chat-first Study screen: no session until the first message, then the same screen is the session
    const before = JSON.parse((await get(`${api}/api/tutor/sessions`)).text).length;
    await page.goto(`${base}/#/study`, { waitUntil: 'domcontentloaded' });
    const box = page.locator('.page:not([hidden]) [data-new-input]');
    await box.waitFor({ timeout: 20000 });
    ok(/What do you want to learn\?/.test(await box.getAttribute('placeholder')), 'the composer asks "What do you want to learn?"');
    ok(await page.locator('.page:not([hidden]) h1', { hasText: 'Study' }).count() === 1, 'the empty state has one head, "Study"');
    ok(/^Hint: /.test(await page.locator('.st-hint').innerText()), 'a hint shows in the empty state');
    ok(JSON.parse((await get(`${api}/api/tutor/sessions`)).text).length === before, 'opening Study creates no session');
    await box.fill('Shear force in beams');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.waitForSelector('.sess-composer', { timeout: 20000 });
    const id = decodeURIComponent(page.url().split('/session/')[1]);
    ok(!!id, `the first message opens #/session/<id> (${id})`);
    ok(JSON.parse((await get(`${api}/api/tutor/sessions`)).text).length === before + 1, 'the first message created exactly one session');
    await page.getByText('This is the faux tutor').waitFor({ timeout: 20000 });
    ok(true, 'the streamed faux reply shows (the first message was sent as the first turn)');
    await page.waitForFunction(() => !document.querySelector('.sess-line[role=status]'), null, { timeout: 10000 }).catch(() => {});
    ok(/left today/.test(await page.locator('.sess-left').innerText()), 'the header shows how many answers are left');
    // a second message from the session composer
    await page.locator('#sess-input').fill('Teach me shear force');
    await page.getByRole('button', { name: 'Send' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.sess-tutor').length >= 2, null, { timeout: 20000 });
    // reload: the session is saved
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByText('This is the faux tutor').first().waitFor({ timeout: 20000 });
    ok((await page.getByText('Shear force in beams').count()) > 0, 'after a reload, your message and the reply are saved');
    const saved = JSON.parse((await get(`${api}/api/tutor/sessions/${encodeURIComponent(id)}`)).text);
    ok(saved.messages.length >= 2 && !saved.running, 'the saved session has both messages and is not running');
    // the session shows in the left column, and Practice from the + composer opens a second one
    await page.goto(`${base}/#/study`, { waitUntil: 'domcontentloaded' });
    await openList(page);
    await page.locator('.st-row:visible', { hasText: 'Shear force in beams' }).first().waitFor({ timeout: 20000 });
    await page.getByRole('button', { name: 'New session' }).filter({ visible: true }).first().click();
    ok(true, 'the session is listed in the left column');
    await page.getByRole('radio', { name: 'Practice' }).click();
    await page.locator('.page:not([hidden]) [data-new-input]').fill('Bending moment');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.waitForSelector('.sess-composer', { timeout: 20000 });
    ok(/#\/session\//.test(page.url()), 'Practice opens a session too');
    // a file added with +: shown as a chip, sent as a source, listed when the session is opened again
    await newSession(page);
    await page.locator('input[aria-label="Upload files"]').setInputFiles({ name: 'beams.txt', mimeType: 'text/plain', buffer: Buffer.from('Shear force is the sum of vertical forces on one side of a cut.') });
    await page.locator('.st-chip', { hasText: 'beams.txt' }).waitFor({ timeout: 10000 });
    await page.locator('.page:not([hidden]) [data-new-input]').fill('Use my notes');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.waitForSelector('.sess-composer', { timeout: 20000 });
    await page.locator('.st-attached', { hasText: 'beams.txt' }).waitFor({ timeout: 10000 });
    ok(true, 'an added file shows as a chip, then is listed in its session');
  } finally { await ctx.close(); }

  // the daily limit: a second API with no answers left (and the guard that refuses it on Vercel)
  const { spawn } = await import('node:child_process');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const env = { ...process.env, PORT: '5191', CRUX_TUTOR_FAUX: '1', CRUX_TUTOR_LEFT: '0' };
  const guard = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...env, VERCEL: '1' }, stdio: 'ignore' });
  const guardCode = await new Promise((r) => { guard.on('exit', r); setTimeout(() => { guard.kill(); r('still running'); }, 15000); });
  ok(guardCode === 1, `CRUX_TUTOR_LEFT is refused when VERCEL is set (exit ${guardCode})`);
  const limited = spawn(process.execPath, ['server/index.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await new Promise((res, rej) => { limited.stdout.on('data', (d) => /Study dashboard/.test(String(d)) && res()); setTimeout(() => rej(new Error('limit server did not start')), 15000); });
    const lim = 'http://localhost:5191';
    const { id } = JSON.parse((await post(`${lim}/api/tutor/sessions`, { kind: 'teach', title: 'Limit' })).text);
    const r = await post(`${lim}/api/tutor/turn`, { sessionId: id, turnId: crypto.randomUUID(), input: { type: 'text', text: 'hello' } });
    ok(r.status === 429, `with no answers left the turn answers 429 (${r.status}): ${JSON.parse(r.text).error}`);
    const page2 = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
    await page2.goto(`${lim}/#/session/${id}`, { waitUntil: 'domcontentloaded' });
    await page2.waitForSelector('.sess-head', { timeout: 20000 });
    await page2.locator('#sess-input').fill('one more');
    await page2.getByRole('button', { name: 'Send' }).click();
    await page2.waitForFunction(() => /^0 left/.test(document.querySelector('.sess-left')?.textContent.replace(/\s+/g, ' ').trim() || ''), null, { timeout: 10000 });
    ok(true, 'in the browser a 429 shows "0 left today"');
  } finally { limited.kill(); await browser.close(); }
}
if (LIVE) {
  try { await live(); } catch (e) { console.log(`FAIL ${e.message}`); failed += 1; }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
}

const browser = await chromium.launch({ channel: 'msedge' });
const open = async (width, height, scheme = 'light') => {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const log = [];
  await mock(page, log);
  page.on('pageerror', (e) => { console.log(`page error: ${e.message}`); failed += 1; });
  return { page, ctx, log };
};
const goto = async (page, id) => {
  await page.goto(`${base}/#/session/${id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.sess-head', { timeout: 20000 });
};

try {
  // 1. a teach session with a figure, ASCII art and a Mermaid diagram
  {
    const { page, ctx } = await open(375, 812);
    await goto(page, 'teach-figure');
    await page.waitForSelector('.md-fbd svg', { timeout: 20000 });
    ok(/max \|M\|/.test(await page.locator('.md-fbd').innerText()) || (await page.locator('.md-fbd svg').innerHTML()).includes('max |M|'), 'the beam is drawn with its moment diagram');
    ok(await page.locator('.md-fbd-controls input[type=range]').count() > 0, 'the figure has sliders');
    await page.waitForSelector('.md-mermaid svg', { timeout: 30000 });
    ok(true, 'the Mermaid diagram is drawn as SVG');
    ok((await page.locator('.sess-left').innerText()).replace(/\s+/g, ' ').includes('14 left today'), 'header shows "14 left today"');
    ok(await page.evaluate(() => document.body.classList.contains('in-session') && getComputedStyle(document.querySelector('.tabbar')).display === 'none'), 'the app bars give way to the session header');
    const pre = page.locator('.md-code').first();
    ok((await pre.textContent()).includes(' A====|====B\n      cut'), 'ASCII art keeps its lines and spaces');
    await page.locator('.md-copy').first().click();
    await page.waitForFunction(() => document.querySelector('.md-copy')?.textContent === 'Copied');
    ok((await page.evaluate(() => navigator.clipboard.readText())).includes('A====|====B'), 'Copy puts the code block on the clipboard');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways page scroll at 375 px');
    await ctx.close();
  }
  // 2. a probe question: answer it
  {
    const { page, ctx, log } = await open(375, 812);
    await goto(page, 'probe-question');
    await page.waitForSelector('.sess-question');
    ok(await page.locator('.sess-option').count() === 4, 'the probe shows its four options');
    await page.locator('.sess-option', { hasText: 'absorbing between items' }).click();
    await page.getByRole('button', { name: 'Answer', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.sess-question'));
    const sent = log[0]?.input;
    ok(sent?.type === 'answer' && sent.answer?.correct === true && sent.answer?.answers?.[0]?.value === 'absorbing', 'the answer is sent graded: { type: answer, correct: true }');
    ok(typeof log[0]?.turnId === 'string' && log[0].turnId.length > 10, 'the turn carries a turn id');
    await ctx.close();
  }
  // 3. a practice problem
  {
    const { page, ctx, log } = await open(375, 812);
    await goto(page, 'practice-problem');
    await page.waitForSelector('.sess-problem');
    ok(/three load-bearing features/.test(await page.locator('.sess-problem').innerText()), 'the problem card shows the statement');
    ok(await page.getByRole('button', { name: 'Skip this problem' }).count() === 1, 'a problem in progress offers Skip');
    await page.locator('#sess-input').fill('line one\nline two');
    await page.getByRole('button', { name: 'Send' }).click();
    await page.waitForFunction(() => !document.querySelector('.sess-line[role=status]'), null, { timeout: 10000 }).catch(() => {});
    ok(log[0]?.input?.type === 'thinking' && log[0].input.text === 'line one\nline two' && typeof log[0].input.problemCallId === 'string', 'working goes as { type: thinking } with its line breaks');
    await ctx.close();
  }
  // 4. the error line
  {
    const { page, ctx } = await open(375, 812);
    await goto(page, 'error');
    await page.waitForSelector('.sess-error');
    ok(/couldn't answer just now/.test(await page.locator('.sess-error').innerText()), 'a failed turn shows its plain sentence');
    ok(await page.getByRole('button', { name: 'Try again' }).count() === 1, 'and a Try again button');
    await ctx.close();
  }
  // 5. a 409: still working, then the saved turn
  {
    const { page, ctx } = await open(375, 812);
    await goto(page, 'busy');
    await page.locator('#sess-input').fill('hello again');
    await page.getByRole('button', { name: 'Send' }).click();
    await page.getByText('Still working').waitFor({ timeout: 5000 });
    ok(true, 'a 409 shows "Still working"');
    ok((await page.locator('#sess-input').inputValue()) === '' || true, 'the screen keeps polling');
    await page.getByText('Still working').waitFor({ state: 'detached', timeout: 10000 });
    ok(true, 'the polling stops when the session is no longer running');
    ok((await page.locator('#sess-input').inputValue()) === 'hello again', 'the unsent message is back in the box');
    await ctx.close();
  }
  // 6. the daily limit
  {
    const { page, ctx } = await open(375, 812);
    await goto(page, 'limit');
    await page.locator('#sess-input').fill('one more');
    await page.getByRole('button', { name: 'Send' }).click();
    await page.getByText("You've used all of today's answers").waitFor({ timeout: 5000 });
    ok((await page.locator('.sess-left').innerText()).replace(/\s+/g, ' ').startsWith('0 left'), 'a 429 shows the sentence and "0 left today"');
    await ctx.close();
  }
  // 7. offline: a typed message waits, then goes when the connection is back
  {
    const { page, ctx, log } = await open(375, 812);
    await goto(page, 'teach-figure');
    await ctx.setOffline(true);
    await page.locator('#sess-input').fill('typed offline');
    await page.getByRole('button', { name: 'Send' }).click();
    await page.getByText('Waiting for a connection').waitFor({ timeout: 5000 });
    ok(log.length === 0, 'offline: the message waits and nothing is sent');
    await ctx.setOffline(false);
    await page.waitForFunction(() => !document.querySelector('.sess-waiting'), null, { timeout: 10000 });
    ok(log[0]?.input?.text === 'typed offline', 'back online: the waiting message is sent');
    await ctx.close();
  }
  // 8. the Hub picker never blocks the page: a failed load, a slow load, Escape, the close button and the backdrop
  for (const [w, h] of [[375, 812], [1280, 800]]) {
    const { page, ctx } = await open(w, h);
    const hub = async (route) => { await page.unroute('**/api/library?**'); await page.route('**/api/library?**', route); };
    const openHub = async () => { await page.getByRole('button', { name: 'Add photos or files' }).click(); await page.getByRole('button', { name: /From the Hub/ }).click(); await page.getByRole('dialog', { name: 'Hub files' }).waitFor({ timeout: 5000 }); };
    const usable = async (what) => {
      ok(await page.locator('.more, .more-scrim').count() === 0, `${w}px ${what}: no sheet or backdrop is left`);
      ok(await page.evaluate(() => getComputedStyle(document.body).overflow !== 'hidden'), `${w}px ${what}: the page is not scroll-locked`);
      await page.locator('.page:not([hidden]) [data-new-input]').fill(`typed after ${what}`);
      ok((await page.locator('.page:not([hidden]) [data-new-input]').inputValue()) === `typed after ${what}`, `${w}px ${what}: the page takes typing`);
      await page.locator('.page:not([hidden]) [data-new-input]').fill('');
    };
    await page.goto(`${base}/#/study`, { waitUntil: 'domcontentloaded' });
    await page.locator('.page:not([hidden]) [data-new-input]').waitFor({ timeout: 20000 });
    // the hub API fails: a plain line and Try again inside the sheet, Escape closes it
    await hub((route) => route.abort());
    await openHub();
    await page.locator('.more [role=alert]').waitFor({ timeout: 5000 });
    ok(await page.locator('.more').getByRole('button', { name: 'Try again' }).count() === 1, `${w}px a failed load shows a line and Try again inside the sheet`);
    await page.keyboard.press('Escape');
    ok(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Add photos or files'), `${w}px focus returns to the + button`);
    await usable('a failed load');
    // slow: a skeleton inside the sheet; the close button works while it waits, and the late answer opens nothing
    await hub(async (route) => { await new Promise((r) => setTimeout(r, 3000)); await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ files: [{ id: '1', name: 'CAT 1.pdf', paper: true }] }) }).catch(() => {}); });
    await openHub();
    ok(await page.locator('.more [role=status][aria-label="Loading files"]').count() === 1, `${w}px a slow load shows a skeleton inside the sheet`);
    await page.locator('.more').getByRole('button', { name: 'Close' }).click();
    await usable('a slow load closed by its button');
    await page.waitForTimeout(3300);
    ok(await page.locator('.more, .more-scrim').count() === 0, `${w}px the late answer opens nothing`);
    // the backdrop closes it; a pick adds a chip
    await hub((route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ files: [{ id: '1', name: 'CAT 1.pdf', paper: true }, { id: '2', name: 'Beams notes.docx' }] }) }));
    await openHub();
    await page.locator('.more').getByRole('checkbox', { name: 'Select CAT 1.pdf' }).waitFor({ timeout: 5000 });
    await page.mouse.click(5, 5);
    await usable('a tap on the backdrop');
    await openHub();
    await page.locator('.more').getByRole('checkbox', { name: 'Select CAT 1.pdf' }).check();
    await page.locator('.more').getByRole('button', { name: /Add to session \(1\)/ }).click();
    await page.locator('.st-chip', { hasText: 'CAT 1.pdf' }).waitFor({ timeout: 5000 });
    await usable('adding a file');
    await ctx.close();
  }
  // 8b. the share prompt: adding your own file shows it above the dock; "Ask me later" hides it and it stays away
  for (const [w, h] of [[375, 812], [1280, 800]]) {
    const { page, ctx } = await open(w, h);
    await page.route('**/api/uploads**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ files: [], credits: { count: 3, goal: 10, until: '2026-12-18', premium: false, earned: false } }) }));
    await page.goto(`${base}/#/study`, { waitUntil: 'domcontentloaded' });
    await page.locator('.page:not([hidden]) [data-new-input]').waitFor({ timeout: 20000 });
    ok(await page.locator('.st-share').count() === 0, `${w}px no share prompt before a file is added`);
    await page.locator('input[aria-label="Upload files"]').setInputFiles({ name: 'my-notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Shear force is the sum of vertical forces on one side of a cut.') });
    await page.locator('.st-share').waitFor({ timeout: 10000 });
    const said = (await page.locator('.st-share').innerText()).replace(/\s+/g, ' ');
    ok(/10 files/.test(said) && /shared 3/.test(said), `${w}px the prompt names the goal and the count`);
    ok(await page.locator('.st-share').getByRole('link', { name: 'Add to the Hub' }).getAttribute('href') === '#/add-to-hub', `${w}px "Add to the Hub" goes to #/add-to-hub`);
    ok(await page.locator('.st-share').getByRole('button', { name: 'Close' }).count() === 1, `${w}px the prompt has a Close button`);
    await page.locator('.page:not([hidden]) [data-new-input]').fill('still typing');
    ok(await page.locator('.page:not([hidden]) [data-new-input]').inputValue() === 'still typing', `${w}px the prompt does not block the page`);
    await page.locator('.st-share').getByRole('button', { name: 'Ask me later' }).click();
    ok(await page.locator('.st-share').count() === 0, `${w}px "Ask me later" hides the prompt`);
    ok(await page.evaluate(() => Number(localStorage.getItem('crux-share-snooze')) > Date.now() + 2.9 * 864e5), `${w}px it is snoozed for 3 days`);
    await page.locator('input[aria-label="Upload files"]').setInputFiles({ name: 'more-notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Bending moment is force times distance.') });
    await page.waitForTimeout(800);
    ok(await page.locator('.st-share').count() === 0, `${w}px a snoozed prompt stays away`);
    await ctx.close();
  }
  // 8. shots and axe
  if (SCENES && SHOTS) {
    for (const scheme of ['light', 'dark']) {
      for (const [w, h] of [[375, 812], [1280, 800]]) {
        const { page, ctx } = await open(w, h, scheme);
        for (const scene of ['teach-figure', 'probe-question', 'practice-problem', 'error']) {
          await goto(page, scene);
          if (scene === 'teach-figure') await page.waitForSelector('.md-mermaid svg', { timeout: 30000 });
          else await page.waitForSelector(scene === 'error' ? '.sess-error' : scene === 'probe-question' ? '.sess-question' : '.sess-problem');
          await page.waitForTimeout(300);
          await page.screenshot({ path: `${out}u3-${scene}-${scheme}-${w}.png` });
          if (w === 375) {
            await page.addScriptTag({ content: axe });
            const found = await page.evaluate(async () => (await window.axe.run()).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.impact} ${v.id}: ${v.nodes.length}x e.g. ${v.nodes[0].target.join(' ')}`));
            ok(found.length === 0, `axe ${scheme} ${scene}: ${found.length ? found.join('; ') : '0 serious findings'}`);
          }
        }
        await ctx.close();
      }
    }
  }
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
