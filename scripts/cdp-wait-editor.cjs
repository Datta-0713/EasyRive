const { chromium } = require('D:/REA/node_modules/playwright-core');
const fs = require('fs');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const p = b.contexts().flatMap(c=>c.pages()).find(x=>x.url().includes('editor.rive.app'));
  for (let i=1;i<=24;i++) {
    await p.waitForTimeout(5000);
    const info = await p.evaluate(() => ({ title: document.title, url: location.href, canvases: [...document.querySelectorAll('canvas')].map(c=>c.width+'x'+c.height), host: (document.querySelector('flt-semantics-host')?.textContent||'').slice(0,120), ph: !!document.querySelector('flt-semantics-placeholder') }));
    console.log('t='+(i*5), JSON.stringify(info));
    if (info.url.includes('/file/') && info.host.includes('Agent')) break;
  }
  await p.evaluate(()=>{const ph=document.querySelector('flt-semantics-placeholder'); if(ph && !document.querySelector('flt-semantics-host')?.textContent) ph.click();}).catch(()=>{});
  await p.waitForTimeout(1500);
  await p.screenshot({ path: 'rea/editor-live/recovered.png' });
  const aria = await p.locator('body').ariaSnapshot().catch(e=>'aria err: '+e.message);
  fs.writeFileSync('rea/editor-live/aria-recovered.txt', aria);
  console.log('aria bytes', aria.length, 'url', p.url());
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
