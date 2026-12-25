const { chromium } = require('D:/REA/node_modules/playwright-core');
const fs = require('fs');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const p = b.contexts().flatMap(c=>c.pages()).find(x=>x.url().includes('editor.rive.app'));
  await p.bringToFront().catch(()=>{});
  // close welcome tooltip by clicking Next? Not needed. Click Untitled recent card.
  await p.mouse.click(352, 192);
  for (let i=1;i<=10;i++) {
    await p.waitForTimeout(2000);
    const info = await p.evaluate(() => ({ url: location.href, host: (document.querySelector('flt-semantics-host')?.textContent||'').slice(0,80), can: [...document.querySelectorAll('canvas')].map(c=>c.width+'x'+c.height) }));
    console.log(i, JSON.stringify(info));
    if (info.url.includes('/file/')) break;
  }
  await p.waitForTimeout(3000);
  await p.screenshot({ path: 'rea/editor-live/file-open.png' });
  const aria = await p.locator('body').ariaSnapshot().catch(e=>'aria err: '+e.message);
  fs.writeFileSync('rea/editor-live/aria-file.txt', aria);
  console.log('url', p.url(), 'aria bytes', aria.length);
  console.log(aria.slice(0,1600));
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
