// Headless click-through of the interface. For every level: open it with the
// reference build, run the tests, require a pass, no console errors and no page
// scroll; screenshot. Then the map and notebook at two sizes, and one real
// mouse-driven build on the proof level (place a cell, draw a synapse, choose a
// receptor, run).
//
// usage: node scripts/ui-check.mjs [--mock | --dev] [--only 3-4] [--proof 3-4] [--big]
//   --mock   use the development mock (src/ui/dev-mock.js)
//   --dev    real modules plus the smoke-test levels R-1, R-2
//   --big    also screenshot every level at 1920x1080
// Screenshots go to shots/ui-*.png. Exit code 1 if anything failed.
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';

const BASE = 'http://firetogether-495004.localhost:8771/index.html';
const argv = process.argv.slice(2);
const flag = (k) => argv.includes(k);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const MOCK = (flag('--mock') ? '&mock' : '') + (flag('--dev') ? '&dev' : '');
const SIZES = { small: [1366, 768], big: [1920, 1080] };
mkdirSync('shots', { recursive: true });

const exe = ['/home/crw/.local/bin/chromium', '/usr/bin/chromium'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true });
const context = await browser.newContext({ acceptDownloads: true }); // one context, so the save carries from page to page
const problems = [];
const fail = (what) => { problems.push(what); console.log(`  FAIL ${what}`); };

async function openPage(query, [w, h] = SIZES.small) {
  const page = await context.newPage();
  await page.setViewportSize({ width: w, height: h });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}?${query}${MOCK}`);
  await page.waitForFunction(() => window.FT?.ready, null, { timeout: 15000 });
  return { page, errors };
}

const noScroll = (page) => page.evaluate(() => {
  const d = document.scrollingElement;
  return d.scrollHeight <= innerHeight + 1 && d.scrollWidth <= innerWidth + 1;
});

// ---------- every level with its reference build ----------
const { page: p0 } = await openPage('reset');
const levels = await p0.evaluate(() => FT.levels());
const usingMock = await p0.evaluate(() => FT.state().mock);
await p0.close();
console.log(`${levels.length} levels${usingMock ? ' (mock data)' : ''}`);
const only = opt('--only');

for (const lv of levels.filter((l) => !only || l.id === only)) {
  const sizes = flag('--big') ? ['small', 'big'] : ['small'];
  for (const size of sizes) {
    const { page, errors } = await openPage(`level=${lv.id}&unlock&ref`, SIZES[size]);
    const t0 = Date.now();
    await page.click('[data-act=run]');
    await page.waitForFunction(() => FT.state().out, null, { timeout: 120000 });
    const ms = Date.now() - t0;
    const out = await page.evaluate(() => {
      const o = FT.state().out;
      return { pass: o.pass, errors: o.errors?.map((e) => e.text) || [], tests: o.tests.map((t) => ({ name: t.name, pass: t.pass, fail: t.fail?.text })) };
    });
    if (out.pass) await page.waitForSelector('.modal', { timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(lv.view ? 1500 : 300);
    const tag = `${lv.id}${size === 'big' ? '-big' : ''}`;
    if (size === 'small' && out.pass && (await page.$('.modal'))) {
      await page.screenshot({ path: `shots/ui-${tag}-reveal.png` });
      await debrief(page, lv.id);
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await page.screenshot({ path: `shots/ui-${tag}.png` });
    const line = out.pass ? 'pass' : out.errors[0] || out.tests.filter((t) => !t.pass).map((t) => `${t.name}: ${t.fail}`).join('; ');
    console.log(`${lv.id} [${size}] ${line} (${ms} ms)`);
    if (!out.pass) fail(`${lv.id}: reference build does not pass: ${line}`);
    if (!(await noScroll(page))) fail(`${lv.id} [${size}]: the page scrolls`);
    for (const e of errors) fail(`${lv.id} [${size}] console: ${e}`);
    await page.close();
  }
}

// Walk the debrief: wrong answer first (must not count), then the right ones.
async function debrief(page, id) {
  const stmts = await page.evaluate(() => FT.level().notebook || []);
  const go = await page.$('.modal .btn.go');
  if (!stmts.length || !go || !/Debrief/.test(await go.textContent())) return;
  await go.click();
  for (const [i, st] of stmts.entries()) {
    await page.waitForSelector('.modal select.blank');
    for (const [k, b] of st.blanks.entries()) {
      const wrong = b.options.find((o) => o !== b.answer);
      const sel = `.modal select.blank[data-blank="${k}"]`;
      if (i === 0 && k === 0 && wrong) {
        await page.selectOption(sel, wrong);
        if (await page.$eval(sel, (x) => x.disabled)) fail(`${id}: a wrong debrief answer was accepted`);
      }
      await page.selectOption(sel, b.answer);
    }
    if (i === 0) await page.screenshot({ path: `shots/ui-${id}-debrief.png` });
    const next = await page.$('.modal .btn.go');
    if (await next.isDisabled()) { fail(`${id}: statement ${st.id} not accepted with the right answers`); return; }
    if (i + 1 < stmts.length) await next.click();
  }
  const saved = await page.evaluate(() => Object.keys(FT.state().save.notebook));
  const missing = stmts.filter((s) => !saved.includes(s.id)).map((s) => s.id);
  if (missing.length) fail(`${id}: notebook is missing ${missing.join(', ')}`);
  else console.log(`  debrief: ${stmts.length} statements saved`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400); // let the debounced save land
}

// ---------- map and notebook ----------
for (const [size, wh] of Object.entries(SIZES)) {
  for (const [name, q] of [['map', 'unlock'], ['notebook', 'notebook&unlock']]) {
    const { page, errors } = await openPage(q, wh);
    await page.waitForTimeout(200);
    await page.screenshot({ path: `shots/ui-${name}-${size}.png` });
    if (name === 'notebook' && size === 'small') {
      const want = await page.evaluate(() => Object.keys(FT.state().save.notebook).length);
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Export flashcards')]);
      const tsv = readFileSync(await dl.path(), 'utf8');
      const rows = tsv.split('\n').filter((l) => l && !l.startsWith('#'));
      if (rows.length !== want || rows.some((r) => r.split('\t').length !== 3)) fail(`flashcards: ${rows.length} rows for ${want} statements, or not 3 columns`);
      else console.log(`flashcards: ${rows.length} cards, e.g. ${rows[0]?.slice(0, 90)}`);
    }
    for (const e of errors) fail(`${name} [${size}] console: ${e}`);
    await page.close();
  }
}

// ---------- one real mouse-driven build ----------
const proofId = opt('--proof', levels.some((l) => l.id === '3-4') ? '3-4' : levels.find((l) => l.engine === 'spiking')?.id);
if (proofId && (!only || only === proofId)) await mouseBuild(proofId);

async function centre(page, sel) {
  const b = await (await page.$(sel)).boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let k = 1; k <= 12; k++) await page.mouse.move(from.x + ((to.x - from.x) * k) / 12, from.y + ((to.y - from.y) * k) / 12);
  await page.mouse.up();
  await page.waitForTimeout(120);
}

async function mouseBuild(id) {
  console.log(`mouse build on ${id}`);
  const { page, errors } = await openPage(`level=${id}&unlock&reset`);
  const nodes0 = (await page.evaluate(() => FT.getBuild().nodes)).map((n) => n.id);
  // 1. drag the first placeable cell onto the emptiest spot of the canvas
  const part = await page.$('.part.drag[data-part]');
  if (!part) return fail(`${id}: no placeable part in the palette`);
  const spot = await page.evaluate(() => {
    const svg = document.querySelector('svg.canvas'), b = FT.getBuild();
    let best = null;
    for (let x = 80; x <= 680; x += 40) for (let y = 60; y <= 300; y += 40) {
      const d = Math.min(...b.nodes.map((n) => Math.hypot(n.x - x, n.y - y)), 1e9);
      if (!best || d > best.d) best = { x, y, d };
    }
    const pt = svg.createSVGPoint(); pt.x = best.x; pt.y = best.y;
    const c = pt.matrixTransform(svg.getScreenCTM());
    return { x: c.x, y: c.y };
  });
  await drag(page, await centre(page, '.part.drag[data-part]'), spot);
  const added = (await page.evaluate(() => FT.getBuild().nodes)).find((n) => !nodes0.includes(n.id));
  if (!added) return fail(`${id}: placing a cell by drag did nothing`);
  console.log(`  placed ${added.type} as ${added.id}`);

  // 2. draw a synapse: try senders (inputs first, then the new cell) until a popover offers a receptor
  const b = await page.evaluate(() => FT.getBuild());
  const pairs = [...b.nodes.filter((n) => n.id !== added.id).map((n) => [n.id, added.id]), ...b.nodes.filter((n) => n.id !== added.id).map((n) => [added.id, n.id])];
  let wired = false;
  for (const [from, to] of pairs) {
    const fc = await centre(page, `g.node[data-id="${from}"] .hit`);
    await page.mouse.move(fc.x, fc.y);
    await page.waitForTimeout(150);
    await drag(page, await centre(page, `g.node[data-id="${from}"] .handle`), await centre(page, `g.node[data-id="${to}"] .hit`));
    if (!(await page.$('.popover'))) continue;
    const chips = await page.$$('.popover .row:first-of-type .chip, .popover .chip');
    if (await page.$eval('.popover .btn.go', (x) => x.disabled) && chips.length) await chips[0].click();
    if (await page.$eval('.popover .btn.go', (x) => x.disabled)) { await page.keyboard.press('Escape'); continue; }
    const e0 = b.edges.length;
    await page.screenshot({ path: 'shots/ui-popover.png' });
    await page.click('.popover .btn.go');
    await page.waitForTimeout(150);
    const e1 = (await page.evaluate(() => FT.getBuild().edges)).length;
    if (e1 > e0) { console.log(`  wired ${from} -> ${to}`); wired = true; break; }
    const toast = await page.$eval('#toast', (x) => x.textContent).catch(() => '');
    console.log(`  ${from} -> ${to} refused: ${toast}`);
  }
  if (!wired) fail(`${id}: could not draw any synapse with the mouse`);

  // a refused action names the house rule: wire the new cell into an input line
  const inp = (await page.evaluate(() => FT.getBuild().nodes)).find((n) => n.type === 'input');
  if (inp) {
    await page.mouse.move((await centre(page, `g.node[data-id="${added.id}"] .hit`)).x, (await centre(page, `g.node[data-id="${added.id}"] .hit`)).y);
    await page.waitForTimeout(150);
    await drag(page, await centre(page, `g.node[data-id="${added.id}"] .handle`), await centre(page, `g.node[data-id="${inp.id}"] .hit`));
    if (await page.$('.popover')) {
      if (await page.$eval('.popover .btn.go', (x) => x.disabled)) await (await page.$('.popover .chip')).click();
      await page.click('.popover .btn.go');
      await page.waitForTimeout(150);
    }
    const toast = await page.$eval('#toast', (x) => x.textContent).catch(() => '');
    if (!/Refused/.test(toast)) fail(`${id}: wiring into an input line was not refused with a message (toast: "${toast}")`);
    else console.log(`  refusal: ${toast}`);
    await page.keyboard.press('Escape');
  }
  await page.keyboard.press('Escape');
  const nc = await centre(page, `g.node[data-id="${added.id}"] .hit`);
  await page.mouse.click(nc.x, nc.y);
  await page.waitForTimeout(150);
  if (!(await page.$('.inspector'))) fail(`${id}: clicking a cell did not open the inspector`);
  await page.screenshot({ path: 'shots/ui-inspector.png' });
  await page.keyboard.press('Escape');

  // 3. run with the button
  await page.click('[data-act=run]');
  await page.waitForFunction(() => FT.state().out, null, { timeout: 120000 });
  await page.keyboard.press('Escape');
  const atts = await page.$$eval('.attempts .att', (x) => x.map((a) => a.textContent));
  if (atts.length !== 1) fail(`${id}: expected one attempt after a run, saw ${atts.length}`);
  else console.log(`  attempt recorded: ${atts[0]}`);
  await page.screenshot({ path: 'shots/ui-mouse-run.png' });
  for (const e of errors) fail(`${id} mouse build console: ${e}`);
  await page.close();
}

await browser.close();
console.log(problems.length ? `\n${problems.length} problem(s)` : '\nall good');
process.exit(problems.length ? 1 : 0);
