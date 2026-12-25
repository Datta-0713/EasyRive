// Deterministic frame renderer for the reel / puppet demos (review + poster helper, not part of the app).
// Bundled with esbuild and served next to project.json; renders selected (animation, t) frames through the
// editor's real drawScene so what is reviewed is what the editor draws.
// Query: ?project=<file> (default project.json) · ?poster=1&anim=<id>&t=<0..1>[&bones=0] · ?frames=id:t,id:t,...
import { drawScene, computeView } from '../src/editor/render.js';

const DEFAULT_FRAMES = [
  ['anim-hero', 0.1], ['anim-hero', 0.3], ['anim-hero', 0.62],
  ['anim-turn', 0.14], ['anim-turn', 0.4], ['anim-turn', 0.85],
  ['anim-expr', 0.14], ['anim-expr', 0.34], ['anim-expr', 0.62],
  ['anim-actions', 0.14], ['anim-actions', 0.36], ['anim-actions', 0.5], ['anim-actions', 0.64], ['anim-actions', 0.9],
  ['anim-outro', 0.12], ['anim-outro', 0.3], ['anim-outro', 0.65],
  ['anim-exit', 0.5],
];

async function main() {
  const params = new URLSearchParams(location.search);
  const project = await (await fetch('./' + (params.get('project') || 'project.json'))).json();
  const images = new Map();
  for (const a of Object.values(project.assets || {})) { if (!a?.dataUrl || images.has(a.dataUrl)) continue; const im = new Image(); im.src = a.dataUrl; await im.decode(); images.set(a.dataUrl, im); }
  for (const l of project.layers || []) { if (l.type === 'image' && l.imageData && !images.has(l.imageData)) { const im = new Image(); im.src = l.imageData; await im.decode(); images.set(l.imageData, im); } }

  const render = (animId, t, cw, ch, dpr, zoom, showBones) => {
    const c = document.createElement('canvas'); c.width = Math.round(cw * dpr); c.height = Math.round(ch * dpr); c.style.width = `${cw}px`; c.style.height = `${ch}px`;
    const anim = project.animations.find((a) => a.id === animId) || project.animations[0];
    drawScene(c.getContext('2d'), { cw, ch, dpr, project, selectedId: null, playheadMs: t * anim.duration, zoom: zoom || 1, images, mode: 'design', animId: anim.id, playing: false, showBones: !!showBones });
    return c;
  };

  if (params.get('poster')) {
    // raw artboard crop → exact 1280×720 poster
    document.body.className = 'poster';
    const t = Number(params.get('t') || 0.62); const animId = params.get('anim') || 'anim-hero';
    const CW = 1040; const CH = 640; const DPR = 2;
    const src = render(animId, t, CW, CH, DPR, 1, params.get('bones') !== '0');
    const ab = project.artboard; const view = computeView(CW, CH, ab.width, ab.height, 1);
    const out = document.createElement('canvas'); out.width = 1280; out.height = 720;
    out.getContext('2d').drawImage(src, view.ox * DPR, view.oy * DPR, ab.width * view.scale * DPR, ab.height * view.scale * DPR, 0, 0, 1280, 720);
    document.body.appendChild(out);
    document.title = 'poster ready';
    return;
  }

  const spec = params.get('frames');
  const frames = spec ? spec.split(',').map((s) => { const [id, t] = s.split(':'); return [id, Number(t)]; }) : DEFAULT_FRAMES;
  const bones = params.get('bones') === '1';
  const grid = document.createElement('div'); grid.className = 'grid'; document.body.appendChild(grid);
  frames.forEach(([animId, t], i) => {
    const anim = project.animations.find((a) => a.id === animId) || project.animations[0];
    const cell = document.createElement('figure');
    const c = render(anim.id, t, 640, 360, 2, 1, bones);
    const cap = document.createElement('figcaption');
    cap.textContent = `${i + 1}. ${anim.name} · t=${t} · ${Math.round(t * anim.duration)}ms`;
    cell.appendChild(c); cell.appendChild(cap); grid.appendChild(cell);
  });
  document.title = 'frames ready';
}
main().catch((e) => { document.body.textContent = 'harness error: ' + e.message; document.title = 'harness error'; });
