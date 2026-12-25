const { chromium } = require('D:/REA/node_modules/playwright-core');
const fs = require('fs');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const p = b.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('editor.rive.app'));
  const res = await p.evaluate(() => { const ph = document.querySelector('flt-semantics-placeholder'); if (!ph) return 'none'; ph.click(); return 'clicked'; });
  console.log('click via js:', res);
  await p.waitForTimeout(3000);
  const aria = await p.locator('body').ariaSnapshot().catch(e=>'aria err '+e.message);
  fs.writeFileSync('rea/editor-live/aria3.txt', aria);
  console.log('aria bytes', aria.length);
  console.log(aria.slice(0,5000));
  await p.screenshot({ path: 'rea/editor-live/auth-a11y.png' });
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
