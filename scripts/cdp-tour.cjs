const { chromium } = require('D:/REA/node_modules/playwright-core');
const fs = require('fs');
const path = require('path');

(async () => {
  const out = path.resolve('rea/editor-live');
  const b = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const p = b.contexts().flatMap((c) => c.pages()).find((x) => x.url().includes('editor.rive.app'));
  if (!p) throw new Error('editor page missing');
  await p.bringToFront().catch(() => {});
  const shot = async (name) => { await p.waitForTimeout(700); await p.screenshot({ path: path.join(out, name + '.png') }); };
  const click = async (x, y) => { await p.mouse.click(x, y); };

  // Design mode
  await click(1144, 54); await shot('design');
  // Assets tab
  await click(33, 620); await shot('assets');
  // Animations tab
  await click(45, 652); await shot('animations');
  // Agent tab
  await click(33, 680); await shot('agent');
  // Data tab
  await click(30, 589); await shot('data');
  // back to Animate
  await click(1316, 54); await shot('animate-again');
  console.log('done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
