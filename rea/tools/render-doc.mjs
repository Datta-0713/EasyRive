// Render a v2 document frame with the clone's OWN scene renderer at exact artboard pixels, using
// the /public/v2-render.html harness (served from the project root, e.g. rea/static-serve.mjs 4183).
//   node rea/tools/render-doc.mjs <docUrl> <anim|-> <frame> <out.png> [--scale=1] [--root=http://127.0.0.1:4183]
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHROME, loadPlaywright } from '../v2-drive.mjs';

export async function renderDocFrames({ docUrl, jobs, scale = 1, root = 'http://127.0.0.1:4183' }) {
  // jobs: [{ anim, frame, out }] -> rendered in one browser session
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const results = [];
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    for (const job of jobs) {
      const url = `${root}/public/v2-render.html?doc=${encodeURIComponent(docUrl)}&anim=${encodeURIComponent(job.anim || '')}&frame=${job.frame}&scale=${scale}`;
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__rendered, null, { timeout: 15000 });
      const info = await page.evaluate(() => window.__rendered);
      if (info.error) throw new Error(info.error);
      const canvas = await page.$('#c');
      mkdirSync(dirname(resolve(job.out)), { recursive: true });
      await canvas.screenshot({ path: resolve(job.out) });
      results.push({ ...info, out: resolve(job.out) });
    }
    if (errors.length) console.error('render harness errors:', errors.slice(0, 5).join(' | '));
    return results;
  } finally { await browser.close(); }
}

export async function renderDocFrame(opts) {
  const [r] = await renderDocFrames({ ...opts, jobs: [{ anim: opts.anim || '', frame: opts.frame || 0, out: opts.out }] });
  return r;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  // single: node render-doc.mjs <docUrl> <anim|-> <frame> <out.png> [--scale=1]
  // batch : node render-doc.mjs <docUrl> <anim> <f1,f2,...> <outDir|prefix> [--scale=1]
  const [, , docUrl, anim, frameArg, out, ...rest] = process.argv;
  if (!docUrl || !out) { console.error('usage: node rea/tools/render-doc.mjs <docUrl> <anim|-> <frame|f1,f2,..> <out.png|outDir> [--scale=1] [--root=...]'); process.exit(2); }
  const scale = Number((rest.find((r) => r.startsWith('--scale=')) || '--scale=1').split('=')[1]);
  const rootArg = rest.find((r) => r.startsWith('--root='));
  const root = rootArg ? rootArg.split('=')[1] : 'http://127.0.0.1:4183';
  const frames = String(frameArg).split(',').map(Number);
  const jobs = frames.map((f) => ({ anim: anim === '-' ? '' : anim, frame: f, out: frames.length === 1 ? out : `${out.replace(/[\\/]+$/, '')}/${anim}-f${String(f).padStart(3, '0')}.png` }));
  const results = await renderDocFrames({ docUrl, jobs, scale, root });
  for (const r of results) console.log(`rendered ${r.w}x${r.h} ${r.anim}@${r.frame} -> ${r.out}`);
}
