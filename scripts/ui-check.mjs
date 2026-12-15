// Headless click-through of the interface, in Chromium.
//
// 1. Every level with its reference build (`?level=ID&unlock&ref`), at each size:
//    no console or page errors, no page scroll, wiring hit pads >= 44 px, Run
//    passes. At the first size Run must play the scope back (the playhead moves),
//    the debrief must wait for its button, and the debrief is walked (experiment
//    with a wrong prediction, then the notebook statements, a wrong blank first).
// 2. Every level on a fresh save (no ?unlock, no ?ref) opens without errors.
// 3. A locked next job: the debrief names what opens it instead of offering it.
// 4. Map and notebook at each size (and the flashcard export once).
// 5. A stale save: renamed levels, unknown parts, a broken build.
// 6. First run: Begin opens the first job, its cue line shows, "?" opens Help.
// 7. A real mouse-driven build on the proof level, at each size: Add cell and
//    drag a part in, wire by click-click, a refused wire by drag (inline status
//    line), Move and inspect (the inspector agrees with the scope), Run (the
//    playhead moves), Attempts, scrub/step/replay (no new attempt, no new run);
//    with reduced motion Run lands paused at the end. On 1-1, an armed wire completes
//    on a click where its lead has snapped (just outside the cell's hit pad).
//
// usage: node scripts/ui-check.mjs [--mock | --dev] [--only 3-4] [--proof 3-4] [--big] [--size 960x470]
//   sizes  laptop 960x470 (the primary size) and standard 1366x768 by default;
//   --big  adds large 1920x1080 (the full run)
//   --size WxH  just this one size
//   --mock use the development mock (src/ui/dev-mock.js)
//   --dev  real modules plus the smoke-test levels R-1, R-2
// Screenshots go to shots/ui-*.png. Exit code 1 if anything failed.
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';

const BASE = 'http://firetogether-495004.localhost:8771/index.html';
const argv = process.argv.slice(2);
const flag = (k) => argv.includes(k);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const MOCK = (flag('--mock') ? '&mock' : '') + (flag('--dev') ? '&dev' : '');
const ALL_SIZES = { laptop: [960, 470], standard: [1366, 768], large: [1920, 1080] };
const SIZES = opt('--size') ? { [opt('--size')]: opt('--size').split('x').map(Number) }
  : flag('--big') ? ALL_SIZES : { laptop: ALL_SIZES.laptop, standard: ALL_SIZES.standard };
const SIZE_NAMES = Object.keys(SIZES);
const PRIMARY = SIZE_NAMES[0];
const MIN_HIT = 44; // CSS px: smallest wiring target allowed
mkdirSync('shots', { recursive: true });

const exe = [process.env.CHROMIUM, '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true });
const context = await browser.newContext({ acceptDownloads: true }); // one context, so the save carries from page to page
const problems = [];
const fail = (what) => { problems.push(what); console.log(`  FAIL ${what}`); };
const T0 = Date.now();

async function openPage(query, [w, h] = SIZES[PRIMARY], ctx = context) {
  const page = await ctx.newPage();
  await page.setViewportSize({ width: w, height: h });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}?${query}${MOCK}`);
  await page.waitForFunction(() => window.FT?.ready, null, { timeout: 15000 });
  return { page, errors };
}

// strict: the document never scrolls
const scrollState = (page) => page.evaluate(() => {
  const d = document.scrollingElement;
  return { ok: d.scrollHeight <= innerHeight && d.scrollWidth <= innerWidth, h: d.scrollHeight, w: d.scrollWidth, ih: innerHeight, iw: innerWidth };
});
async function checkNoScroll(page, tag) {
  const s = await scrollState(page);
  if (!s.ok) fail(`${tag}: the page scrolls (${s.w}x${s.h} in ${s.iw}x${s.ih})`);
}
// the smallest wiring hit pad on the bench, in CSS px (null if there are no cells)
const minHit = (page) => page.$$eval('svg.canvas g.node .hit', (els) => {
  if (!els.length) return null;
  return Math.min(...els.map((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height); }));
});
const frame = (page) => page.evaluate(() => FT.frame?.() ?? null);
const runOut = (page) => page.waitForFunction(() => FT.state().out, null, { timeout: 120000 });

// pointer and state helpers
async function centre(page, sel) {
  const b = await (await page.$(sel)).boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
const nodeAt = (page, id) => centre(page, `svg.canvas g.node[data-id="${id}"] .hit`);
async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let k = 1; k <= 12; k++) await page.mouse.move(from.x + ((to.x - from.x) * k) / 12, from.y + ((to.y - from.y) * k) / 12);
  await page.mouse.up();
  await page.waitForTimeout(120);
}
async function click(page, at) { await page.mouse.click(at.x, at.y); await page.waitForTimeout(100); }
const statusLine = (page) => page.$eval('.bench .status', (x) => (x.hidden ? '' : x.textContent.trim())).catch(() => '');
const toolOn = (page, t) => page.$eval(`[data-tool=${t}]`, (b) => b.getAttribute('aria-pressed') === 'true').catch(() => false);
const attemptsSaved = (page) => page.evaluate(() => FT.state().save.levels[FT.state().level]?.attempts?.length || 0);
async function escapeAll(page) { for (let k = 0; k < 3; k++) { await page.keyboard.press('Escape'); await page.waitForTimeout(60); } }


// ---------- every level with its reference build ----------
const { page: p0 } = await openPage('reset');
const levels = await p0.evaluate(() => FT.levels());
const usingMock = await p0.evaluate(() => FT.state().mock);
const hasFrame = await p0.evaluate(() => typeof FT.frame === 'function');
await p0.close();
console.log(`${levels.length} levels${usingMock ? ' (mock data)' : ''}; sizes ${SIZE_NAMES.map((k) => `${k} ${SIZES[k].join('x')}`).join(', ')}`);
if (usingMock && !MOCK) {
  // The page fell back to stand-ins because a real module failed to load: say why and stop.
  for (const f of ['../src/levels/index.js', '../src/game/run.js', '../src/engine/index.js']) {
    try { await import(f); } catch (e) { console.error(`cannot import ${f}:\n  ${e.stack?.split('\n').slice(0, 4).join('\n  ')}`); }
  }
  console.error('The page is showing mock data although --mock was not given: a module failed to load (see above).');
  process.exit(1);
}
if (!hasFrame) fail('FT.frame() is missing: the playback checks cannot read the clock');
const only = opt('--only');
const proofId = opt('--proof', levels.some((l) => l.id === '3-4') ? '3-4' : levels.find((l) => l.engine === 'spiking')?.id);

if (only && !levels.some((l) => l.id === only)) fail(`--only ${only}: no such level (have ${levels.map((l) => l.id).join(', ')})`);
for (const lv of levels.filter((l) => !only || l.id === only)) {
  for (const size of SIZE_NAMES) {
    try { await checkLevel(lv, size); } catch (e) { fail(`${lv.id} [${size}]: the check itself broke: ${e.message.split('\n')[0]}`); }
  }
}

async function checkLevel(lv, size) {
  const { page, errors } = await openPage(`level=${lv.id}&unlock&ref`, SIZES[size]);
  const tag = `${lv.id} [${size}]`;
  if (await page.$('.screen-error')) fail(`${tag}: the level screen could not be drawn`);
  await page.waitForTimeout(150);
  await checkNoScroll(page, `${tag} before a run`);
  const hit = await minHit(page);
  if (hit != null && hit < MIN_HIT) fail(`${tag}: a wiring hit pad is ${hit.toFixed(1)} px, under ${MIN_HIT}`);

  const t0 = Date.now();
  await page.click('[data-act=run]');
  await runOut(page);
  const ms = Date.now() - t0;
  const out = await page.evaluate(() => {
    const o = FT.state().out;
    return { pass: o.pass, errors: o.errors?.map((e) => e.text) || [], tests: o.tests.map((t) => ({ name: t.name, pass: t.pass, fail: t.fail?.text })) };
  });
  const line = out.pass ? 'pass' : out.errors[0] || out.tests.filter((t) => !t.pass).map((t) => `${t.name}: ${t.fail}`).join('; ');
  console.log(`${tag} ${line} (${ms} ms${hit != null ? `, hit pads >= ${Math.round(hit)} px` : ''})`);
  if (!out.pass) fail(`${lv.id}: reference build does not pass: ${line}`);

  if (size === PRIMARY && hasFrame) {
    // Run plays the result back: the playhead starts at the left and moves
    const f1 = await frame(page);
    await page.waitForTimeout(450);
    const f2 = await frame(page);
    if (!f1 || !(f1.hi > f1.lo)) fail(`${tag}: after Run the scope has no playback window (${JSON.stringify(f1)})`);
    else if (!(f2.t > f1.t) && !(f1.playing || f2.playing)) fail(`${tag}: after Run the playhead does not move (t ${f1.t} -> ${f2.t}, playing ${f1.playing}/${f2.playing})`);
  }
  if (out.pass) {
    const visible = await page.$eval('[data-act=debrief]', (b) => !b.hidden && b.offsetParent !== null).catch(() => false);
    if (!visible) fail(`${tag}: after a pass there is no Debrief button`);
    await page.waitForTimeout(300);
    if (await page.$('.modal')) fail(`${tag}: a sheet opened by itself after the pass`);
  }
  await page.waitForTimeout(lv.view ? 1500 : 200);
  const shot = `shots/ui-${lv.id}${size === 'laptop' ? '' : `-${size}`}.png`;
  await page.screenshot({ path: shot });
  if (size === PRIMARY && lv.id === proofId) await scopeAgreement(page, `${tag} reference`);
  if (size === PRIMARY && out.pass) {
    await page.click('[data-act=debrief]');
    if (!(await page.waitForSelector('.modal', { timeout: 3000 }).catch(() => null))) fail(`${tag}: the Debrief button did not open the debrief`);
    else {
      await page.screenshot({ path: `shots/ui-${lv.id}-reveal.png` });
      await checkNoScroll(page, `${tag} debrief`);
      await debrief(page, lv.id, { next: levels[levels.indexOf(lv) + 1]?.id });
    }
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  await checkNoScroll(page, `${tag} after a run`);
  for (const e of errors) fail(`${tag} console: ${e}`);
  await page.close();
}

// Walk the debrief: wrong answers first (must not count), then the right ones.
// expect.locked: the next job is locked, so the way on must be the map, with the reason shown.
async function debrief(page, id, expect = {}) {
  const stmts = await page.evaluate(() => FT.level().notebook || []);
  const exp = await page.evaluate(() => { const x = FT.level().experiment; return x ? { id: x.id, answer: x.answer, n: x.options?.length || 0 } : null; });
  const done = await page.evaluate(() => Object.keys(FT.state().save.notebook));
  const todo = stmts.filter((s) => !done.includes(s.id));
  const expTodo = exp && !done.includes(exp.id) && (await page.evaluate(() => !!(FT.level().reference && FT.level().experiment.build)));
  const go = await page.$('.modal .btn.go');
  const goText = (await go?.textContent()) || '';
  const want = expTodo ? /Experiment/ : todo.length ? /Notebook/ : /Next|map/;
  if (!go || !want.test(goText)) { fail(`${id}: the debrief's first action reads "${goText}", expected ${want}`); return; }
  await go.click();
  if (expTodo) await experiment(page, id, exp);
  for (const [i, st] of todo.entries()) {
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
    if (i === 0 && !expect.locked) await page.screenshot({ path: `shots/ui-${id}-debrief.png` });
    const next = await page.$('.modal .btn.go');
    if (await next.isDisabled()) { fail(`${id}: statement ${st.id} not accepted with the right answers`); return; }
    if (i + 1 < todo.length) await next.click();
  }
  // the last page: its way on
  const last = (await page.$eval('.modal .btn.go', (b) => b.textContent).catch(() => '')) || '';
  const lockNote = await page.$eval('.modal .next-lock', (x) => x.textContent).catch(() => null);
  const offers = await page.$$eval('.modal button', (bs) => bs.map((b) => b.textContent));
  if (expect.locked) {
    if (offers.some((t) => /^Next ·|Skip to next job/.test(t))) fail(`${id}: the debrief offers the next job although it is locked (${offers.join(' | ')})`);
    else if (!/map/.test(last)) fail(`${id}: with the next job locked, the way on reads "${last}"`);
    else if (!lockNote) fail(`${id}: with the next job locked, the debrief does not say what opens it`);
    else console.log(`  locked next: "${last}", "${lockNote}"`);
    await page.screenshot({ path: `shots/ui-${id}-debrief-locked.png` });
  } else if (expect.next && !last.startsWith(`Next · ${expect.next}`)) fail(`${id}: the debrief's last action reads "${last}", expected Next · ${expect.next}`);
  const saved = await page.evaluate(() => Object.keys(FT.state().save.notebook));
  const missing = todo.filter((s) => !saved.includes(s.id)).map((s) => s.id);
  if (missing.length) fail(`${id}: notebook is missing ${missing.join(', ')}`);
  else if (todo.length) console.log(`  debrief: ${todo.length} statements saved`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400); // let the debounced save land
}

// The experiment: predict wrongly on purpose, both scopes must draw, the
// observation must still land in the notebook, then go on to the statements.
async function experiment(page, id, exp) {
  if (!(await page.waitForSelector('.modal .exp-opt', { timeout: 3000 }).catch(() => null))) return fail(`${id}: the level has an experiment but the debrief did not show it`);
  const pick = exp.n > 1 ? (exp.answer + 1) % exp.n : 0;
  const t0 = Date.now();
  await page.click(`.modal .exp-opt[data-opt="${pick}"]`);
  const drawn = await page.waitForFunction(() => document.querySelectorAll('.modal .exp-plot svg').length >= 2 || document.querySelectorAll('.modal .exp-plot .empty').length, null, { timeout: 120000 }).catch(() => null);
  await page.waitForTimeout(200);
  await page.screenshot({ path: `shots/ui-${id}-experiment.png` });
  await checkNoScroll(page, `${id} experiment`);
  const st = await page.evaluate((x) => ({ svgs: document.querySelectorAll('.modal .exp-plot svg').length, empty: [...document.querySelectorAll('.modal .exp-plot .empty')].map((e) => e.textContent),
    saved: !!FT.state().save.notebook[x.id], rec: FT.state().save.levels[FT.state().level]?.experiment }), exp);
  if (!drawn || st.svgs < 2) fail(`${id}: experiment ${exp.id} did not draw both scopes${st.empty.length ? ': ' + st.empty.join('; ') : ''}`);
  if (!st.saved) fail(`${id}: experiment ${exp.id} is not in the notebook after a wrong prediction`);
  else if (st.rec?.right !== (pick === exp.answer)) fail(`${id}: experiment ${exp.id} recorded the prediction wrongly (${JSON.stringify(st.rec)})`);
  else console.log(`  experiment ${exp.id}: both versions shown, saved (${Date.now() - t0} ms)`);
  const next = await page.$('.modal .btn.go');
  if (!next || (await next.isDisabled())) return fail(`${id}: no way on from the experiment`);
  await next.click();
  await page.waitForTimeout(150);
}

// ---------- every level on a fresh save opens (no ?unlock, no ?ref) ----------
if (!MOCK) {
  const fresh = await browser.newContext();
  let opened = 0;
  for (const lv of levels.filter((l) => !only || l.id === only)) {
    const { page, errors } = await openPage(`level=${lv.id}`, SIZES[PRIMARY], fresh);
    await page.waitForTimeout(200);
    const st = await page.evaluate(() => ({ screen: FT.state().screen, level: FT.state().level, broken: !!document.querySelector('.screen-error') }));
    if (st.screen !== 'level' || st.level !== lv.id || st.broken) fail(`${lv.id} fresh save: did not open (${JSON.stringify(st)})`);
    else opened++;
    for (const e of errors) fail(`${lv.id} fresh save console: ${e}`);
    await page.close();
  }
  console.log(`fresh save: ${opened} levels open without errors`);

  // ---------- a locked next job ----------
  // solve the last job of a chapter on a fresh save: the next chapter is still shut
  const status = await (async () => {
    const { page } = await openPage('', SIZES[PRIMARY], fresh);
    const r = await page.evaluate(() => FT.levels());
    await page.close();
    return r;
  })();
  const byCh = {};
  for (const l of status) (byCh[l.chapter] ??= []).push(l);
  const ch = Object.keys(byCh).map(Number).filter((n) => n > 0 && byCh[n + 1] && byCh[n].length >= 3).sort((a, b) => a - b)[0];
  if (ch != null && (!only || only === byCh[ch].at(-1).id)) try {
    const lv = byCh[ch].at(-1);
    const { page, errors } = await openPage(`level=${lv.id}&ref`, SIZES[PRIMARY], fresh);
    await page.click('[data-act=run]');
    await runOut(page);
    if (!(await page.evaluate(() => FT.state().out.pass))) fail(`${lv.id} (fresh save, ref): did not pass, so the locked-next check did not run`);
    else {
      await page.click('[data-act=debrief]');
      await page.waitForSelector('.modal', { timeout: 3000 });
      await debrief(page, lv.id, { locked: true });
    }
    for (const e of errors) fail(`${lv.id} locked-next console: ${e}`);
    await page.close();
  } catch (e) { fail(`locked next: the check itself broke: ${e.message.split('\n')[0]}`); }
  await fresh.close();
}

// ---------- map and notebook ----------
for (const [size, wh] of Object.entries(SIZES)) {
  for (const [name, q] of [['map', 'unlock'], ['notebook', 'notebook&unlock']]) {
    const { page, errors } = await openPage(q, wh);
    await page.waitForTimeout(200);
    await page.screenshot({ path: `shots/ui-${name}-${size}.png` });
    await checkNoScroll(page, `${name} [${size}]`);
    const first = size === PRIMARY;
    const want0 = name === 'notebook' && first ? await page.evaluate(() => { const ids = new Set(FT.levelEntries()); return Object.keys(FT.state().save.notebook).filter((k) => ids.has(k)).length; }) : 0;
    if (name === 'notebook' && first && !want0) console.log('flashcards: notebook empty, export not checked');
    if (name === 'notebook' && first && want0) {
      // every notebook entry of a level that still exists (statements and experiments) is a card
      // told statements stay out of the export by default
      const want = await page.evaluate(() => { const ids = new Set(FT.levelEntries()), told = new Set(FT.toldEntries()); return Object.keys(FT.state().save.notebook).filter((k) => ids.has(k) && !told.has(k)).length; });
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
console.log(`map and notebook: ${SIZE_NAMES.length} sizes`);

// ---------- a stale save: renamed levels, unknown parts, a broken build ----------
if (!only) {
  const { page, errors } = await openPage('unlock');
  const first = levels.find((l) => !l.id.startsWith('M-') && !l.id.startsWith('R-')) || levels[0];
  await page.evaluate((id) => {
    const sv = JSON.parse(localStorage.getItem('firetogether.v1') || '{}');
    sv.levels = sv.levels || {}; sv.notebook = sv.notebook || {};
    sv.levels['9-9-gone'] = { solved: true, build: { nodes: [{ id: 'x', type: 'nothing' }] } };
    sv.notebook['9-9-gone-a'] = true;
    sv.levels[id] = { ...(sv.levels[id] || {}), build: { nodes: [{ id: 'zz', type: 'no-such-part', x: 10, y: 10 }, { id: 'fixedlost', type: 'pyr' }], edges: [{ id: 'q', from: 'zz', to: 'nowhere', receptor: 'nope' }] } };
    localStorage.setItem('firetogether.v1', JSON.stringify(sv));
  }, first.id);
  for (const q of [`unlock`, `notebook&unlock`, `level=${first.id}&unlock`, `level=no-such-level&unlock`]) {
    await page.goto(`${BASE}?${q}${MOCK}`);
    await page.waitForFunction(() => window.FT?.ready, null, { timeout: 15000 }).catch(() => fail(`stale save: ${q} never became ready`));
    await page.waitForTimeout(150);
  }
  await page.goto(`${BASE}?level=${first.id}&unlock${MOCK}`);
  await page.waitForFunction(() => window.FT?.ready, null, { timeout: 15000 });
  await page.click('[data-act=run]');
  await runOut(page).catch(() => fail(`stale save: ${first.id} could not run`));
  await page.screenshot({ path: 'shots/ui-stale-save.png' });
  for (const e of errors) fail(`stale save console: ${e}`);
  if (!errors.length) console.log(`stale save: map, notebook, ${first.id} and a missing level all open`);
  // leave the save clean for the next pages
  await page.evaluate((id) => { const sv = JSON.parse(localStorage.getItem('firetogether.v1')); delete sv.levels['9-9-gone']; delete sv.notebook['9-9-gone-a']; delete sv.levels[id].build; localStorage.setItem('firetogether.v1', JSON.stringify(sv)); }, first.id);
  await page.close();
}

// ---------- first run: Begin, the cue line on the bench, and Help ----------
if (!only) {
  const ctx2 = await browser.newContext(); // a fresh save
  const { page, errors } = await openPage('', SIZES[PRIMARY], ctx2);
  await page.click('[data-act=begin]');
  await page.waitForFunction(() => FT.state().screen === 'level', null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  const st = await page.evaluate(() => ({ screen: FT.state().screen, level: FT.state().level, tour: !!document.querySelector('.tour'),
    wiring: (FT.level()?.palette?.receptors || []).length > 0, cue: /Click a cell, then another|Connect .+: click /.test(document.querySelector('svg.canvas')?.textContent || '') }));
  if (st.screen !== 'level') fail(`first run: Begin did not open a job (${st.screen})`);
  if (st.tour) fail('first run: the retired tour still shows');
  if (st.wiring && !st.cue) fail(`first run: ${st.level} needs synapses but the bench shows no wiring cue line`);
  await page.screenshot({ path: 'shots/ui-first-run.png' });
  await checkNoScroll(page, 'first run');
  await page.keyboard.press('?');
  const help = await page.waitForSelector('.helpcard', { timeout: 3000 }).then(() => true, () => false);
  if (!help) fail('first run: "?" did not open the help card');
  else {
    const text = await page.$eval('.helpcard', (x) => x.textContent);
    for (const w of ['Wire', 'Move']) if (!text.includes(w)) fail(`first run: Help does not explain ${w}`);
    await page.screenshot({ path: 'shots/ui-help.png' });
    await checkNoScroll(page, 'help');
    await page.keyboard.press('Escape');
  }
  if (st.screen === 'level' && help) console.log(`first run: Begin opens ${st.level}${st.cue ? ' with its cue line' : ''}, no tour; Help opens`);
  for (const e of errors) fail(`first run console: ${e}`);
  await ctx2.close();
}

// ---------- one real mouse-driven build ----------
async function mouseBuild(id, size) {
  const tag = `${id} mouse build [${size}]`;
  console.log(tag);
  const ctx = await browser.newContext(); // its own save: starts from the job's parts
  const { page, errors } = await openPage(`level=${id}&unlock`, SIZES[size], ctx);
  const shot = (name) => page.screenshot({ path: `shots/ui-${name}${size === 'laptop' ? '' : `-${size}`}.png` });
  const nodes0 = (await page.evaluate(() => FT.getBuild().nodes)).map((n) => n.id);
  if (!(await toolOn(page, 'wire'))) fail(`${tag}: a wiring level does not start in the Wire tool`);

  // 1. Add cell opens the parts list in the rail; drag the first part onto the emptiest spot of the bench
  const addBtn = page.locator('.tools button', { hasText: 'Add cell' });
  if (!(await addBtn.count())) { fail(`${tag}: no Add cell button`); return ctx.close(); }
  await addBtn.click();
  const part = await page.waitForSelector('.rail .part.drag[data-part]', { timeout: 2000 }).catch(() => null);
  if (!part) { fail(`${tag}: Add cell did not open a parts list in the rail`); return ctx.close(); }
  await shot('add-cell');
  await checkNoScroll(page, `${tag} parts rail`);
  const spot = await page.evaluate(() => {
    const r = document.querySelector('svg.canvas').getBoundingClientRect();
    const cs = [...document.querySelectorAll('svg.canvas g.node .hit')].map((e) => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
    const labels = [...document.querySelectorAll('svg.canvas text')].map((e) => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
    let best = null;
    for (let x = r.left + 50; x <= r.right - 50; x += 12) for (let y = r.top + 45; y <= r.bottom - 45; y += 12) {
      const d = Math.min(...cs.map((c) => Math.hypot(c.x - x, c.y - y)), ...labels.map((c) => Math.hypot(c.x - x, c.y - y) + 25), 1e9);
      if (!best || d > best.d) best = { x, y, d };
    }
    return best;
  });
  await drag(page, await centre(page, '.rail .part.drag[data-part]'), spot);
  const added = (await page.evaluate(() => FT.getBuild().nodes)).find((n) => !nodes0.includes(n.id));
  if (!added) { fail(`${tag}: dragging a part onto the bench did nothing`); return ctx.close(); }
  console.log(`  placed ${added.type} as ${added.id}`);
  await escapeAll(page);
  if (await page.$('.rail:not([hidden])')) fail(`${tag}: Escape did not close the rail`);

  // 2. wire by click-click: try senders until the synapse editor offers a receptor
  const b = await page.evaluate(() => FT.getBuild());
  const others = b.nodes.filter((n) => n.id !== added.id);
  const pairs = [...others.map((n) => [n.id, added.id]), ...others.filter((n) => n.type !== 'input').map((n) => [added.id, n.id])];
  let wired = false;
  for (const [from, to] of pairs) {
    await click(page, await nodeAt(page, from));
    await click(page, await nodeAt(page, to));
    const pop = await page.$('.rail .popover');
    if (!pop) { console.log(`  ${from} -> ${to} refused: ${await statusLine(page)}`); continue; }
    if (await page.$eval('.popover .btn.go', (x) => x.disabled)) await (await page.$('.popover .chip'))?.click();
    if (await page.$eval('.popover .btn.go', (x) => x.disabled)) { await escapeAll(page); continue; }
    const e0 = (await page.evaluate(() => FT.getBuild().edges)).length;
    await shot('synapse');
    await checkNoScroll(page, `${tag} synapse editor`);
    await page.click('.popover .btn.go');
    await page.waitForTimeout(150);
    const e1 = (await page.evaluate(() => FT.getBuild().edges)).length;
    if (e1 > e0) { console.log(`  wired ${from} -> ${to} by click-click`); wired = true; break; }
    console.log(`  ${from} -> ${to} not added: ${await statusLine(page)}`);
  }
  if (!wired) fail(`${tag}: could not wire any synapse by clicking two cells`);
  await escapeAll(page);

  // 3. a refused wire, by drag: the new cell into an input line. The status line names the rule; no editor opens
  const inp = (await page.evaluate(() => FT.getBuild().nodes)).find((n) => n.type === 'input');
  if (inp) {
    const e0 = (await page.evaluate(() => FT.getBuild().edges)).length;
    await drag(page, await nodeAt(page, added.id), await nodeAt(page, inp.id));
    const text = await statusLine(page);
    const pop = !!(await page.$('.rail .popover'));
    const e1 = (await page.evaluate(() => FT.getBuild().edges)).length;
    const toast = await page.$eval('#toast', (x) => x.offsetParent !== null && x.textContent.trim()).catch(() => '');
    if (pop || e1 !== e0) fail(`${tag}: wiring into an input line was not refused (editor ${pop}, synapses ${e0} -> ${e1})`);
    else if (!/^(Refused · )?[A-Z][\w ’'-]*: \S/.test(text)) fail(`${tag}: a refused wire shows no inline reason naming the rule (status: "${text}")`);
    else console.log(`  refusal: ${text}`);
    if (toast) fail(`${tag}: the refusal also showed a toast: "${toast}"`);
    await shot('refusal');
    // the next gesture starts clean: the refusal does not linger into it
    await click(page, await nodeAt(page, added.id));
    const after = await statusLine(page);
    if (after) fail(`${tag}: a refusal stayed up into the next gesture ("${after}")`);
    await escapeAll(page);
  }

  // 4. Move tool, inspect the new cell: the rail's title is the cell's name, said once
  await page.click('[data-tool=move]');
  if (!(await toolOn(page, 'move'))) fail(`${tag}: the Move button did not choose Move`);
  await click(page, await nodeAt(page, added.id));
  if (!(await page.$('.rail .inspector'))) fail(`${tag}: clicking a cell in Move did not open the inspector`);
  else {
    const t = await page.evaluate(() => ({ rail: document.querySelector('.rail-head h2')?.textContent.trim(), own: !!document.querySelector('.rail .inspector > .title') }));
    if (t.rail === 'Selected' || t.own) fail(`${tag}: the inspector's heading is doubled or generic (rail "${t.rail}", own title ${t.own})`);
    await shot('inspector');
    await checkNoScroll(page, `${tag} inspector`);
  }
  await escapeAll(page);
  await page.keyboard.press('w');
  if (!(await toolOn(page, 'wire'))) fail(`${tag}: the W key did not choose Wire`);

  // 5. Run with the button: the playhead plays forward, one attempt is recorded
  await page.click('[data-act=run]');
  await runOut(page);
  const f1 = await frame(page);
  await page.waitForTimeout(500);
  const f2 = await frame(page);
  if (!f1 || !(f2?.t > f1.t)) fail(`${tag}: after Run the playhead does not move (${JSON.stringify(f1)} -> ${JSON.stringify(f2)})`);
  else console.log(`  playback: t ${f1.t.toFixed(0)} -> ${f2.t.toFixed(0)} ms of ${f1.lo}-${f1.hi}`);
  await shot('mouse-run');
  await checkNoScroll(page, `${tag} after run`);
  await page.locator('button', { hasText: /^Attempts$/ }).first().click();
  await page.waitForSelector('.rail .attempts', { timeout: 2000 }).catch(() => {});
  const atts = await page.$$eval('.attempts .att', (x) => x.map((a) => a.textContent));
  if (atts.length !== 1) fail(`${tag}: expected one attempt in the Attempts rail after a run, saw ${atts.length}`);
  else console.log(`  attempt recorded: ${atts[0].replace(/\s+/g, ' ').slice(0, 80)}`);
  await shot('attempts');
  await escapeAll(page);

  // 6. scrub, step, rewind and replay: the clock moves, nothing re-runs, no attempt is added
  const n0 = await attemptsSaved(page);
  await page.evaluate(() => { FT.state().out.__uiCheck = 1; });
  const area = await (await page.$('.sig-area')).boundingBox();
  const fx = (q) => ({ x: area.x + area.width * q, y: area.y + area.height / 2 });
  await click(page, fx(0.3));
  const fa = await frame(page);
  await drag(page, fx(0.3), fx(0.7));
  const fb = await frame(page);
  const want = (q) => fa.lo + q * (fa.hi - fa.lo);
  if (fa.playing || Math.abs(fa.t - want(0.3)) > 0.05 * (fa.hi - fa.lo)) fail(`${tag}: a click on the scope did not seek there (t ${fa.t}, wanted about ${want(0.3)}, playing ${fa.playing})`);
  if (Math.abs(fb.t - want(0.7)) > 0.05 * (fa.hi - fa.lo)) fail(`${tag}: scrubbing did not move the playhead (t ${fb.t}, wanted about ${want(0.7)})`);
  for (const act of ['next', 'prev', 'rewind']) { await page.click(`.sig [data-act=${act}]`); await page.waitForTimeout(80); }
  const fc = await frame(page);
  if (Math.abs(fc.t - fc.lo) > 1e-6) fail(`${tag}: "Back to start" left t at ${fc.t}, not ${fc.lo}`);
  await page.click('.sig [data-act=toggle]');
  await page.waitForTimeout(400);
  const fd = await frame(page);
  if (!(fd.t > fc.t)) fail(`${tag}: Play after rewinding did not move the playhead`);
  await page.click('.sig [data-act=toggle]');
  const same = await page.evaluate(() => FT.state().out?.__uiCheck === 1);
  const n1 = await attemptsSaved(page);
  if (!same) fail(`${tag}: scrubbing or replaying ran the simulation again`);
  if (n1 !== n0) fail(`${tag}: scrubbing or replaying recorded an attempt (${n0} -> ${n1})`);
  if (same && n1 === n0) console.log('  scrub, step, rewind, replay: no new run, no new attempt');

  // 7. the inspector's scope button agrees with the scope's rows, before and after a toggle
  await scopeAgreement(page, tag);

  for (const e of errors) fail(`${tag} console: ${e}`);
  await ctx.close();
}

// A click that lands where the lead has visibly snapped: on 1-1, arm the input with a
// click, then click just outside the cell's hit pad but inside the snap allowance. The
// cell must show as the snap target and the click must open the synapse editor, as a
// drag released at the same point does.
async function nearClick(id, size) {
  const tag = `${id} armed click near a cell [${size}]`;
  const ctx = await browser.newContext();
  const { page, errors } = await openPage(`level=${id}&unlock`, SIZES[size], ctx);
  const nodes = await page.evaluate(() => FT.getBuild().nodes);
  const from = nodes.find((n) => n.type === 'input'), to = nodes.find((n) => n.type !== 'input');
  if (!from || !to) { fail(`${tag}: expected an input and a cell`); return ctx.close(); }
  // the bench fits itself a frame after the page opens; a pad has no box until then
  await page.waitForFunction(() => [...document.querySelectorAll('svg.canvas g.node .hit')].every((c) => c.getBoundingClientRect().width > 0), null, { timeout: 3000 });
  const a = await nodeAt(page, from.id), z = await nodeAt(page, to.id);
  const pad = await page.$eval(`svg.canvas g.node[data-id="${to.id}"] .hit`, (c) => c.getBoundingClientRect().width / 2);
  const off = pad + 6;   // outside the pad, inside the 12 px snap allowance
  const ux = Math.sign(a.x - z.x) || -1;
  const p = { x: z.x + ux * off, y: z.y };
  await click(page, a);
  for (let k = 1; k <= 8; k++) await page.mouse.move(a.x + ((p.x - a.x) * k) / 8, a.y + ((p.y - a.y) * k) / 8);
  await page.waitForTimeout(80);
  const snapped = await page.$eval(`svg.canvas g.node[data-id="${to.id}"]`, (g) => g.classList.contains('snap'));
  if (!snapped) fail(`${tag}: the lead did not snap to the cell ${off.toFixed(0)} px from its centre`);
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(150);
  if (!(await page.$('.rail .popover'))) fail(`${tag}: a click where the lead had snapped dropped the wire (status: "${await statusLine(page)}")`);
  else console.log(`${tag}: the click ${off.toFixed(0)} px from the centre opens the synapse editor`);
  await page.screenshot({ path: `shots/ui-near-click${size === 'laptop' ? '' : `-${size}`}.png` });
  for (const e of errors) fail(`${tag} console: ${e}`);
  await ctx.close();
}

// In Move, inspect each cell after a run: the inspector's scope button (on, off,
// or kept on by the test) must match whether the scope draws a row for the cell.
async function scopeAgreement(page, tag) {
  await page.click('[data-tool=move]').catch(() => {});
  const ids = (await page.evaluate(() => FT.getBuild().nodes)).filter((n) => n.type !== 'input').map((n) => n.id);
  let agreed = 0, toggled = false, pinned = 0;
  const check = async (nid, when) => {
    const s = await page.evaluate((x) => {
      const b = document.querySelector('.rail .inspector .scope-toggle');
      return { button: b ? b.getAttribute('aria-pressed') === 'true' : null, disabled: !!b?.disabled, row: !!document.querySelector(`.sig-lanes [data-id="${CSS.escape(x)}"]`) };
    }, nid);
    if (s.button === null) return s;
    if (s.button !== s.row) fail(`${tag}: ${nid} ${when}: the inspector says ${s.button ? 'on' : 'off'} the scope but the scope ${s.row ? 'shows' : 'does not show'} it`);
    else agreed++;
    return s;
  };
  for (const nid of ids) {
    await click(page, await nodeAt(page, nid));
    if (!(await page.$('.rail .inspector'))) continue;
    const s = await check(nid, 'before');
    if (s.disabled) pinned++;
    if (s.button !== null && !s.disabled && !toggled) {
      for (const when of ['after a toggle', 'after toggling back']) {
        await page.click('.rail .inspector .scope-toggle');
        await page.waitForTimeout(200);
        await check(nid, when);
      }
      toggled = true;
    }
    await escapeAll(page);
  }
  if (!agreed) fail(`${tag}: no inspector showed a scope button to compare`);
  else console.log(`  inspector and scope agree (${agreed} comparisons${toggled ? ', with a toggle' : ''}${pinned ? `, ${pinned} kept on by the test` : ''})`);
}

// With reduced motion, Run lands paused at the end instead of playing.
async function reducedMotion(id) {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const { page, errors } = await openPage(`level=${id}&unlock&ref`, SIZES[PRIMARY], ctx);
  await page.click('[data-act=run]');
  await runOut(page);
  await page.waitForTimeout(300);
  const f = await frame(page);
  if (!f || f.playing || Math.abs(f.t - f.hi) > 1e-6) fail(`${id} reduced motion: after Run the scope should rest paused at the end (${JSON.stringify(f)})`);
  else console.log(`${id} reduced motion: Run lands paused at the end`);
  for (const e of errors) fail(`${id} reduced motion console: ${e}`);
  await ctx.close();
}

if (proofId && (!only || only === proofId)) {
  for (const size of SIZE_NAMES) {
    try { await mouseBuild(proofId, size); } catch (e) { fail(`${proofId} mouse build [${size}]: the check itself broke: ${e.message.split('\n')[0]}`); }
    if (levels.some((l) => l.id === '1-1')) {
      try { await nearClick('1-1', size); } catch (e) { fail(`1-1 armed click [${size}]: the check itself broke: ${e.message.split('\n')[0]}`); }
    }
  }
  try { await reducedMotion(proofId); } catch (e) { fail(`${proofId} reduced motion: the check itself broke: ${e.message.split('\n')[0]}`); }
}

await browser.close();
console.log(`\n${Math.round((Date.now() - T0) / 1000)} s`);
console.log(problems.length ? `${problems.length} problem(s)` : 'all good');
process.exit(problems.length ? 1 : 0);
