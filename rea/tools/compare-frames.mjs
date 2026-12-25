// Pixel-compare two folders of same-named PNG frames (clone renderer vs official Rive CLI).
//   node rea/tools/compare-frames.mjs <dirA> <prefixA> <dirB> <prefixB> <frames csv> [--diff=<outDir>]
// Frames: a = <dirA>/<prefixA><NNN>.png, b = <dirB>/<prefixB><NNN>.png.
// Reports mean absolute per-channel difference, % of pixels differing by > 24 on any channel, and the
// bounding box of the differing region. Optionally writes a red/blue diff image per frame.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng } from './png.mjs';

export function diffImages(a, b, { threshold = 24 } = {}) {
  const w = Math.min(a.width, b.width); const h = Math.min(a.height, b.height);
  let sum = 0; let over = 0; let n = 0;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * a.width + x) * 4; const j = (y * b.width + x) * 4;
      const dr = Math.abs(a.data[i] - b.data[j]); const dg = Math.abs(a.data[i + 1] - b.data[j + 1]); const db = Math.abs(a.data[i + 2] - b.data[j + 2]);
      const m = Math.max(dr, dg, db);
      sum += dr + dg + db; n += 3;
      if (m > threshold) { over += 1; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    }
  }
  return { w, h, mean: sum / n, pctOver: (over / (w * h)) * 100, over, bbox: x1 >= 0 ? [x0, y0, x1, y1] : null };
}

export function diffImage(a, b) {
  const w = Math.min(a.width, b.width); const h = Math.min(a.height, b.height);
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * a.width + x) * 4; const j = (y * b.width + x) * 4; const k = (y * w + x) * 4;
      const dr = Math.abs(a.data[i] - b.data[j]); const dg = Math.abs(a.data[i + 1] - b.data[j + 1]); const db = Math.abs(a.data[i + 2] - b.data[j + 2]);
      const m = Math.max(dr, dg, db);
      // base: dimmed clone frame; differences glow red by magnitude
      out[k] = Math.min(255, a.data[i] * 0.35 + m * 2.2); out[k + 1] = a.data[i + 1] * 0.35; out[k + 2] = a.data[i + 2] * 0.35 + (m > 24 ? 0 : 60); out[k + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

const isMain = process.argv[1] && /compare-frames\.mjs$/.test(process.argv[1]);
if (isMain) {
  const args = process.argv.slice(2);
  const diffArg = args.find((a) => a.startsWith('--diff='));
  const diffDir = diffArg ? diffArg.slice('--diff='.length) : null;
  const positional = args.filter((a) => !a.startsWith('--'));
  const [dirA, prefixA, dirB, prefixB, framesArg] = positional;
  if (!framesArg) { console.error('usage: node rea/tools/compare-frames.mjs <dirA> <prefixA> <dirB> <prefixB> <frames csv> [--diff=outDir]'); process.exit(2); }
  if (diffDir) mkdirSync(diffDir, { recursive: true });
  const frames = framesArg.split(',').map(Number);
  const rows = [];
  for (const f of frames) {
    const nn = String(f).padStart(3, '0');
    const fa = join(dirA, `${prefixA}${nn}.png`); const fb = join(dirB, `${prefixB}${nn}.png`);
    const a = readPng(fa); const b = readPng(fb);
    const d = diffImages(a, b);
    rows.push({ frame: f, ...d });
    console.log(`f${String(f).padStart(3)}  mean=${d.mean.toFixed(2)}  >24: ${d.pctOver.toFixed(2)}%  bbox=${d.bbox ? d.bbox.join(',') : 'identical'}`);
    if (diffDir) writePng(join(diffDir, `diff-f${nn}.png`), diffImage(a, b));
  }
  const avgMean = rows.reduce((s, r) => s + r.mean, 0) / rows.length;
  const avgOver = rows.reduce((s, r) => s + r.pctOver, 0) / rows.length;
  console.log(`AVERAGE over ${rows.length} frames: mean=${avgMean.toFixed(2)}  pixels>24=${avgOver.toFixed(2)}%`);
}
