// Render a state-machine scenario with the clone's OWN runtime + scene renderer at exact artboard pixels,
// using /public/v2-machine-render.html (served from the project root, e.g. rea/static-serve.mjs 4183).
//   node rea/tools/render-machine.mjs <docUrl> <script.json|inline JSON> <out.png> [--scale=1] [--root=...]
//   jobs: [{ script, out }] where script is an array of harness actions (see public/v2-machine-render.js)
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHROME, loadPlaywright } from '../v2-drive.mjs';

export async function renderMachineFrames({ docUrl, jobs, scale = 1, root = 'http://127.0.0.1:4183' }) {
  // jobs: [{ script, out, label? }] -> rendered in one browser session
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const results = [];
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    for (const job of jobs) {
      const script = typeof job.script === 'string' ? job.script : JSON.stringify(job.script || []);
      const url = `${root}/public/v2-machine-render.html?doc=${encodeURIComponent(docUrl)}&script=${encodeURIComponent(script)}&scale=${scale}`;
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__rendered, null, { timeout: 20000 });
      const info = await page.evaluate(() => window.__rendered);
      if (info.error) throw new Error(`machine harness: ${info.error}`);
      const canvas = await page.$('#c');
      mkdirSync(dirname(resolve(job.out)), { recursive: true });
      await canvas.screenshot({ path: resolve(job.out) });
      results.push({ ...info, out: resolve(job.out), label: job.label || '' });
    }
    if (errors.length) console.error('render harness errors:', errors.slice(0, 5).join(' | '));
    return results;
  } finally { await browser.close(); }
}

export async function renderMachineFrame(opts) {
  const [r] = await renderMachineFrames({ ...opts, jobs: [{ script: opts.script, out: opts.out }] });
  return r;
}

/** Resolve a script argument: inline JSON (starts with '[') or a path to a JSON file. */
export function parseScriptArg(arg) {
  const s = String(arg || '[]').trim();
  if (s.startsWith('[')) return JSON.parse(s);
  return JSON.parse(readFileSync(resolve(s), 'utf8'));
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  // node render-machine.mjs <docUrl> <script.json|'[...]'> <out.png> [--scale=1] [--root=...]
  const [, , docUrl, scriptArg, out, ...rest] = process.argv;
  if (!docUrl || !out) { console.error("usage: node rea/tools/render-machine.mjs <docUrl> <script.json|'[...]'> <out.png> [--scale=1] [--root=...]"); process.exit(2); }
  const scale = Number((rest.find((r) => r.startsWith('--scale=')) || '--scale=1').split('=')[1]);
  const rootArg = rest.find((r) => r.startsWith('--root='));
  const root = rootArg ? rootArg.split('=')[1] : 'http://127.0.0.1:4183';
  const script = parseScriptArg(scriptArg);
  const r = await renderMachineFrame({ docUrl, script, out, scale, root });
  console.log(`rendered ${r.w}x${r.h} -> ${r.out} state=${JSON.stringify(r.layers)} joysticks=${JSON.stringify(r.joysticks)}`);
}
