const { chromium } = require('D:/REA/node_modules/playwright-core');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const pages = b.contexts().flatMap(c => c.pages());
  for (const p of pages) console.log(JSON.stringify({ url: p.url(), title: await p.title().catch(()=>'') }));
  for (const p of pages) {
    if (p.url().startsWith('http://clone/')) { console.log('closing junk', p.url()); await p.close().catch(()=>{}); }
  }
  const ed = pages.find(p => p.url().includes('editor.rive.app'));
  if (ed) {
    await ed.bringToFront().catch(()=>{});
    await ed.screenshot({ path: 'rea/editor-live/attached.png' }).catch(e => console.log('shot err', e.message));
    console.log('editor title', await ed.title(), 'url', ed.url());
  }
  await b.close().catch(()=>{});
})().catch(e => { console.error(e); process.exit(1); });
