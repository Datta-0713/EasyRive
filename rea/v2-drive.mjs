// UI driver for the v2 editor: real mouse/keyboard events through playwright-core (shipped with
// the packaged rea-agents CLI) against headless Chrome. Used by rea/v2-tests/*.mjs for genuine
// editor interaction tests (drag-draw shapes, pen clicks, inspector edits, timeline keys).
//
// Usage:
//   import { openEditor } from '../v2-drive.mjs';
//   const ui = await openEditor({ name: 'smoke' });
//   await ui.drag(x1, y1, x2, y2);       // real pointer drag in CSS px (viewport coordinates)
//   await ui.shot('after-drag');         // saves rea/captures/v2-<name>/<after-drag>.png
//   await ui.done();                     // prints console errors / page errors, closes browser
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, '..');

export function loadPlaywright() {
  const npmRoot = execSync('npm root -g', { encoding: 'utf8' }).trim().split(/\r?\n/).pop();
  const req = createRequire(join(npmRoot, 'rea-agents', 'package.json'));
  return req('playwright-core');
}

export const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
export const BASE = process.env.V2_BASE || 'http://127.0.0.1:4182';

export async function openEditor({ name = 'run', url = '/editor?fresh=1', width = 1600, height = 960, doc = null } = {}) {
  const { chromium } = loadPlaywright();
  const outDir = join(ROOT, 'rea', 'captures', `v2-${name}`);
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC', colorScheme: 'dark', reducedMotion: 'no-preference',
  });
  const page = await ctx.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const requestFailures = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(String(e && e.stack ? e.stack : e)));
  page.on('requestfailed', (r) => { const u = r.url(); if (u.startsWith(BASE)) requestFailures.push(`${r.method()} ${u} ${r.failure()?.errorText || ''}`); });

  const target = url.startsWith('http') ? url : BASE + url;
  await page.goto(target, { waitUntil: 'load', timeout: 30000 });
  await page.waitForSelector('#v2-canvas', { timeout: 15000 });
  // give fonts + fit a moment
  await page.waitForTimeout(900);
  if (doc) {
    await page.evaluate((d) => { if (window.__editor) window.__editor.replaceDoc(d); }, doc);
    await page.waitForTimeout(300);
  }

  const focused = () => page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.className || document.activeElement.tagName));

  async function shot(tag) {
    const file = join(outDir, `${tag}.png`);
    await page.screenshot({ path: file });
    return file;
  }
  async function move(x, y) { await page.mouse.move(x, y); await page.waitForTimeout(30); }
  async function click(x, y, opts = {}) { await page.mouse.move(x, y); await page.mouse.down(opts); await page.waitForTimeout(25); await page.mouse.up(opts); await page.waitForTimeout(60); }
  async function drag(x1, y1, x2, y2, { steps = 12, hold = 0, button = 'left' } = {}) {
    await page.mouse.move(x1, y1);
    await page.mouse.down({ button });
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      await page.mouse.move(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
      await page.waitForTimeout(12);
    }
    if (hold) await page.waitForTimeout(hold);
    await page.mouse.up({ button });
    await page.waitForTimeout(70);
  }
  /** Click an element by CSS selector (real mouse click at its visible centre). */
  async function clickSel(sel, opts = {}) {
    const box = await page.evaluate((s) => {
      const el = document.querySelector(s); if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
    }, sel);
    if (!box) throw new Error(`clickSel: not found ${sel}`);
    await click(box.x + (opts.dx || 0), box.y + (opts.dy || 0));
    return box;
  }
  /** Type into an input found by selector: click, select all, type, blur (commit). */
  async function fillSel(sel, text, { blur = true } = {}) {
    await clickSel(sel);
    await page.keyboard.press('Control+A');
    await page.keyboard.type(String(text));
    if (blur) { await page.keyboard.press('Enter'); }
    await page.waitForTimeout(60);
  }
  async function key(k) { await page.keyboard.press(k); await page.waitForTimeout(80); }
  async function type(text) { await page.keyboard.type(text); await page.waitForTimeout(60); }
  async function wait(ms) { await page.waitForTimeout(ms); }

  /** Artboard point -> viewport (page) coordinates. */
  async function artToPage(ax, ay) {
    return page.evaluate(([x, y]) => {
      const c = document.getElementById('v2-canvas'); const r = c.getBoundingClientRect();
      const p = window.__stage && window.__stage.view && window.__stage.view.toScreen ? window.__stage.view.toScreen(x, y) : null;
      if (!p) return null;
      return { x: r.left + p.x, y: r.top + p.y };
    }, [ax, ay]);
  }
  /** Current editor state snapshot (serialisable). */
  async function state() { return page.evaluate(() => { const s = window.__editor.state; return { sel: s.sel, tool: s.tool, mode: s.mode, frame: s.frame, playing: s.playing, animId: s.animId, keySel: s.keySel, doc: s.doc }; }); }
  async function canvasRect() { return page.evaluate(() => { const r = document.getElementById('v2-canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }); }

  async function done({ expectClean = true } = {}) {
    // filter out benign font/CDN failures (no network in sandbox) - only same-origin app errors count
    const report = { name, consoleErrors, pageErrors, requestFailures };
    writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
    await browser.close();
    const bad = consoleErrors.filter((t) => !/fonts\.googleapis|fonts\.gstatic|ERR_NAME_NOT_RESOLVED|net::ERR/.test(t));
    const summary = `v2-${name}: console=${consoleErrors.length} pageErrors=${pageErrors.length} reqFail=${requestFailures.length}`;
    console.log(summary);
    if (pageErrors.length) console.log('PAGE ERRORS:\n' + pageErrors.join('\n'));
    if (consoleErrors.length) console.log('CONSOLE ERRORS:\n' + consoleErrors.slice(0, 12).join('\n'));
    if (requestFailures.length) console.log('REQ FAILURES:\n' + requestFailures.slice(0, 12).join('\n'));
    if (expectClean && (pageErrors.length || bad.length)) process.exitCode = 1;
    return report;
  }
  return { page, browser, ctx, outDir, shot, move, click, drag, clickSel, fillSel, key, type, wait, artToPage, state, canvasRect, focused, done, consoleErrors, pageErrors, requestFailures };
}

export { pathToFileURL };
