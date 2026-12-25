const { chromium } = require('D:/REA/node_modules/playwright-core');
const fs = require('fs');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const p = b.contexts().flatMap(c=>c.pages()).find(x=>x.url().includes('editor.rive.app'));
  await p.bringToFront().catch(()=>{});
  await p.waitForTimeout(1000);
  const aria = await p.locator('body').ariaSnapshot().catch(e=>'aria err: '+e.message);
  fs.writeFileSync('rea/editor-live/aria-home.txt', aria);
  await p.screenshot({ path: 'rea/editor-live/home.png' });
  console.log('url', p.url(), 'aria bytes', aria.length);
  console.log(aria.slice(0,2500));
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
