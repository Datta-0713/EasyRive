const { chromium } = require('D:/REA/node_modules/playwright-core');
const fs = require('fs');
const path = require('path');

(async () => {
  const out = path.resolve('rea/editor-live');
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  const page = await ctx.newPage();
  const failed = [];
  page.on('requestfailed', (r) => failed.push({ url: r.url(), err: r.failure()?.errorText }));
  page.on('response', (r) => { if (r.status() >= 400) failed.push({ url: r.url(), status: r.status() }); });
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 200)); });
  console.log('goto...');
  await page.goto('https://editor.rive.app/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 1; i <= 8; i++) {
    await page.waitForTimeout(8000);
    const shot = path.join(out, `t${i * 8}s.png`);
    await page.screenshot({ path: shot });
    const info = await page.evaluate(() => ({
      title: document.title,
      canvases: [...document.querySelectorAll('canvas')].map((c) => ({ w: c.width, h: c.height, id: c.id, cls: c.className })),
      buttons: [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter(Boolean),
      bodyText: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 400),
      flutterView: document.querySelectorAll('flutter-view, flt-glass-pane').length,
    }));
    console.log('t=' + i * 8 + 's', JSON.stringify(info));
  }
  const enable = page.locator('button', { hasText: 'Enable accessibility' }).first();
  if (await enable.count().catch(() => 0)) {
    console.log('clicking enable accessibility');
    await enable.click({ timeout: 5000 }).catch((e) => console.log('click failed', e.message));
    await page.waitForTimeout(3000);
  }
  await page.screenshot({ path: path.join(out, 'final.png') });
  const snap = await page.locator('body').ariaSnapshot().catch((e) => 'ariaSnapshot failed: ' + e.message);
  fs.writeFileSync(path.join(out, 'aria.txt'), snap);
  fs.writeFileSync(path.join(out, 'failed.json'), JSON.stringify(failed, null, 2));
  console.log('failed requests', JSON.stringify(failed.slice(0, 10), null, 2));
  console.log('done');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
