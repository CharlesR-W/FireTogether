// Quick look: open a URL in headless Chromium, print console errors, save a screenshot.
// usage: node scripts/shot.mjs <url> <out.png> [js-to-eval-after-load] [waitMs]
import { chromium } from 'playwright-core';
const [url, out, js, wait] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', headless: true });
const page = await browser.newPage({ viewport: { width: +(process.env.W || 1366), height: +(process.env.H || 768) } });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}]`, m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(url);
await page.waitForTimeout(800);
if (js) { const r = await page.evaluate(js); if (r !== undefined) console.log('eval:', JSON.stringify(r)); }
await page.waitForTimeout(+(wait || 400));
await page.screenshot({ path: out });
await browser.close();
