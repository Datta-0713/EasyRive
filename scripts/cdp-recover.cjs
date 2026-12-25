const { chromium } = require('D:/REA/node_modules/playwright-core');
const fs = require('fs');
const path = require('path');

(async () => {
  const out = path.resolve('rea/editor-live');
  const b = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const p = b.contexts().flatMap((c) => c.pages()).find((x) => x.url().includes('editor.rive.app'));
  if (!p) throw new Error('editor page missing');
  await p.bringToFront().catch(() => {});
  await p.goto('https://editor.rive.app/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  let ready = false;
  for (let i = 1; i <= 18; i++) {
    await p.waitForTimeout(5000);
    const info = await p.evaluate(() => ({
      title: document.title,
      url: location.href,
      canvases: [...document.querySelectorAll('canvas')].map((c) => ({ id: c.id, w: c.width, h: c.height })),
      semanticNodes: document.querySelectorAll('flt-semantics').length,
      hasAgentTab: (document.querySelector('flt-semantics-host')?.textContent || '').includes('Agent'),
    })).catch((e) => ({ error: e.message }));
    console.log('t=' + i * 5, JSON.stringify(info));
    if (info.title && info.title.includes('Editor') && info.canvases && info.canvases.length > 0) { ready = true; break; }
  }
  if (ready) {
    await p.evaluate(() => { const ph = document.querySelector('flt-semantics-placeholder'); if (ph) { ph.click(); return true; } return false; }).catch(() => {});
    await p.waitForTimeout(2000);
  }
  await p.screenshot({ path: path.join(out, 'recovered.png') });
  const aria = await p.locator('body').ariaSnapshot().catch((e) => 'aria err: ' + e.message);
  fs.writeFileSync(path.join(out, 'aria-recovered.txt'), aria);
  console.log('ready', ready, 'aria bytes', aria.length, 'url', p.url());
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
