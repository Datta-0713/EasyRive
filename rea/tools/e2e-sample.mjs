// End-to-end comparison helper: sample pixel colours and dominant colours from the real Rive editor
// screenshots (rea/captures/desktop/rea-e2e-*.png) and the clone's replay (rea/captures/v2-e2e/*.png).
// Usage: node rea/tools/e2e-sample.mjs <label>=<file> [<label>=<file> ...]
// For each image prints, for a few named regions, the most common colour and its share; region names differ
// per image kind, so the caller passes the points inline: label=file@x,y;x,y;...
import { readPng, hexAt, px } from './png.mjs';

const args = process.argv.slice(2);
for (const a of args) {
  const [label, rest] = a.split('=');
  const [file, ptsRaw] = rest.split('@');
  const img = readPng(file);
  const pts = (ptsRaw || '').split(';').filter(Boolean).map((s) => s.split(',').map(Number));
  console.log(`${label}  ${img.width}x${img.height}  ${file}`);
  // dominant colours (quantised to 4-bit per channel buckets -> report the exact mode inside the bucket)
  const counts = new Map();
  for (let i = 0; i < img.data.length; i += 4) {
    const k = ((img.data[i] >> 3) << 10) | ((img.data[i + 1] >> 3) << 5) | (img.data[i + 2] >> 3);
    let e = counts.get(k); if (!e) { e = { n: 0, r: 0, g: 0, b: 0 }; counts.set(k, e); }
    e.n++; e.r += img.data[i]; e.g += img.data[i + 1]; e.b += img.data[i + 2];
  }
  const total = img.width * img.height;
  const top = [...counts.values()].sort((x, y) => y.n - x.n).slice(0, 8);
  console.log('   dominant: ' + top.map((e) => { const h = '#' + [e.r / e.n, e.g / e.n, e.b / e.n].map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''); return `${h} ${(100 * e.n / total).toFixed(1)}%`; }).join('  '));
  for (const [x, y] of pts) console.log(`   (${x},${y}) = ${hexAt(img, x, y)}  rgb(${px(img, x, y).slice(0, 3).join(',')})`);
}
