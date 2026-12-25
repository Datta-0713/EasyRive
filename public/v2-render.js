// Dev harness: render a v2 document at exact artboard pixels (1:1) for one animation frame.
// Used to compare the clone's own renderer with the official Rive CLI output for the same doc.
//   /public/v2-render.html?doc=/v2-kiko.json&anim=Idle&frame=24[&scale=1]
// Serve the project root with rea/static-serve.mjs (e.g. port 4183).
import { drawArtboard, artboardFill } from '/src/editor/scene/index.js';

const q = new URLSearchParams(location.search);
const docUrl = q.get('doc') || '/v2-kiko.json';
const animName = q.get('anim');
const frame = Number(q.get('frame') || 0);
const scale = Math.max(0.25, Math.min(4, Number(q.get('scale') || 1)));
const canvas = document.getElementById('c');

async function main() {
  const doc = await (await fetch(docUrl)).json();
  const ab = doc.artboard;
  canvas.width = Math.round(ab.width * scale);
  canvas.height = Math.round(ab.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  // artboard background (no machine runtime runs here, so only the authored fill applies)
  ctx.fillStyle = artboardFill(doc) || '#000000';
  ctx.fillRect(0, 0, ab.width, ab.height);
  let animationId;
  if (animName) {
    const a = doc.animations.find((x) => x.name === animName || x.id === animName) || doc.animations[Number(animName) || 0];
    animationId = a && a.id;
  }
  drawArtboard(ctx, doc, { animationId, frame });
  window.__rendered = { w: canvas.width, h: canvas.height, frame, anim: animName || null };
}
main().catch((e) => { window.__rendered = { error: String(e && e.stack ? e.stack : e) }; });
