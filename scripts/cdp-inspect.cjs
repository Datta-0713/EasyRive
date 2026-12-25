const { chromium } = require('D:/REA/node_modules/playwright-core');
const fs = require('fs');
const path = require('path');

(async () => {
  const out = path.resolve('rea/editor-live');
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const pages = browser.contexts().flatMap((c) => c.pages());
  const page = pages.find((p) => p.url().includes('editor.rive.app'));
  if (!page) throw new Error('editor page not found');
  await page.bringToFront().catch(() => {});
  console.log('url', page.url(), 'title', await page.title());
  const before = await page.evaluate(() => ({
    viewport: [innerWidth, innerHeight, devicePixelRatio],
    canvases: [...document.querySelectorAll('canvas')].map((c) => ({ id: c.id, w: c.width, h: c.height, cls: c.className })),
    buttons: [...document.querySelectorAll('button')].map((b) => (b.textContent || '').trim()).filter(Boolean).slice(0, 50),
    htmlClass: document.documentElement.className,
    bodyChildren: [...document.body.children].map((e) => `${e.tagName}.${e.className || ''}`).slice(0, 20),
  }));
  console.log('before', JSON.stringify(before, null, 2));
  await page.screenshot({ path: path.join(out, 'auth-before.png') });

  const enable = page.locator('button', { hasText: 'Enable accessibility' }).first();
  if (await enable.count().catch(() => 0)) {
    console.log('enabling Flutter accessibility');
    await enable.click({ timeout: 5000 }).catch((e) => console.log('click failed', e.message));
    await page.waitForTimeout(2500);
  }
  await page.screenshot({ path: path.join(out, 'auth.png') });
  const aria = await page.locator('body').ariaSnapshot().catch((e) => 'aria failed: ' + e.message);
  fs.writeFileSync(path.join(out, 'aria.txt'), aria);
  const text = await page.evaluate(() => (document.body.innerText || '').replace(/\r/g, ''));
  fs.writeFileSync(path.join(out, 'body.txt'), text);
  console.log('aria bytes', aria.length, 'body text bytes', text.length);
  console.log(text.slice(0, 3000));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
