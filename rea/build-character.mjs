/**
 * Builds the "Dipanjan Datta — character sheet â†’ reel" demo from the supplied character sheet.
 *
 * Every portrait on screen is a real crop of public/assets/character-sheet.jpg: one shared image asset
 * (`project.assets['asset-sheet']`) sliced with `layer.crop` — the crop feature the editor, the exported
 * player and the RML export all understand. Panels, type, dots, bars, keyframes, the view model and the
 * state machine are generated here.
 *
 * Output: public/demo/dipanjan-reel.json   (open in the editor: /editor?project=/demo/dipanjan-reel.json)
 *         public/demo/dipanjan-reel.html   (standalone player export, same runtime as "Export â†’ Player")
 *         public/demo/dipanjan-reel.png    (poster frame, rendered here)
 * Run:    node rea/build-character.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAnimation, createImage, createInitialProject, createShape, createText, normalizeProject, validateProject, checkTracksSample } from '../src/editor/model.js';
import { buildPlayerHtml } from '../src/editor/player.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const sheetBytes = readFileSync(resolve(root, 'public/assets/character-sheet.jpg'));
const dataUrl = `data:image/jpeg;base64,${sheetBytes.toString('base64')}`;
const ASSET = 'asset-sheet';

const W = 640; const H = 360;
const C = {
  orange: '#FF6D38', purple: '#7A78FF', lime: '#C7FF69', cream: '#FDF9F0',
  ink: '#141414', yellow: '#FFC412', green: '#00A652', blue: '#478BFF',
};

/* Crop boxes measured from the 1536Ã—1024 sheet: [x, y, w, h] in source pixels. */
const BOX = {
  hero: [6, 10, 498, 430],
  front: [515, 48, 138, 355], threeQ: [664, 48, 126, 355], side: [808, 48, 88, 355], back: [910, 48, 126, 355],
  e1: [1062, 56, 98, 137], e2: [1178, 56, 94, 137], e3: [1286, 56, 94, 137], e4: [1398, 56, 94, 137],
  e5: [1062, 231, 98, 144], e6: [1178, 231, 94, 144], e7: [1286, 231, 94, 144], e8: [1398, 231, 94, 144],
  p1: [278, 486, 266, 208], p2: [545, 486, 266, 208], p3: [813, 486, 264, 208],
  p4: [278, 748, 255, 216], p5: [542, 748, 288, 216], p6: [833, 748, 245, 216],
  k1: [20, 490, 158, 66], k2: [20, 582, 158, 65], k3: [20, 673, 158, 68],
  k4: [20, 767, 158, 60], k5: [20, 853, 158, 60], k6: [20, 938, 158, 56],
};

/* ---------- layer builders ---------- */
/** Cropped image layer. `box` is [x,y,w,h] in sheet pixels, drawn at cx,cy with size wÃ—h on the artboard. */
function img(id, name, box, cx, cy, w, h, extra = {}) {
  const [x, y, cw, ch] = box;
  const layer = createImage(cx, cy, w, h, null, name, { id, radius: 0, imageFrom: ASSET, crop: { x, y, w: cw, h: ch }, ...extra });
  delete layer.imageData;
  return layer;
}
function shape(id, name, kind, cx, cy, w, h, fill, extra = {}) {
  return createShape(kind, cx, cy, w, h, fill, { id, name, ...extra });
}
function text(id, name, cx, cy, str, size, fill, extra = {}) {
  const w = extra.w || Math.ceil(str.length * size * 0.8);
  return createText(cx, cy, str, { id, name, w, h: Math.ceil(size * 1.6), fontSize: size, fill, ...extra });
}

/* View-model props the demo binds to (ids are stable so bindings below can name them). */
const VM = { id: 'vm-brand', name: 'Brand', props: [
  { id: 'bp-accent', name: 'accent', type: 'string', value: C.lime },
  { id: 'bp-glow', name: 'haloSize', type: 'number', value: 296 },
  { id: 'bp-caption', name: 'caption', type: 'string', value: 'SHEET TO REEL · EVERY PORTRAIT IS A REAL CROP OF THE SHEET' },
  { id: 'bp-badge', name: 'showBadge', type: 'boolean', value: true },
] };
const bind = (prop, propId) => ({ prop, vmId: VM.id, propId });

/* ---------- layers, topmost first (layers[0] is painted last) ---------- */
const L = [];
const add = (...ls) => { ls.forEach((l) => L.push(l)); };

/* ===== Scene 6 · exit (top of stack) ===== */
add(
  text('L-exit-t', 'Exit message', 320, 160, 'Thanks for watching', 22, C.cream, { w: 400 }),
  text('L-exit-s', 'Exit hint', 320, 190, 'Dipanjan Datta · character sheet reel', 10, C.lime, { fontWeight: 500, w: 360 }),
  shape('L-exit-panel', 'Exit panel', 'rect', 320, 166, 420, 104, C.purple, { radius: 24 }),
);

/* ===== Scene 5 · outro ===== */
add(
  shape('L-outro-star1', 'Outro star A', 'star', 96, 92, 26, 26, C.yellow),
  shape('L-outro-star2', 'Outro star B', 'star', 556, 262, 20, 20, C.orange),
  shape('L-outro-star3', 'Outro star C', 'star', 552, 76, 14, 14, C.lime),
  img('L-outro-img', 'Outro portrait', BOX.hero, 320, 108, 150, 130, { radius: 16 }),
  text('L-outro-t1', 'Outro line 1', 320, 200, "LET'S BUILD", 26, C.cream, { letterSpacing: 2, w: 420 }),
  text('L-outro-t2', 'Outro line 2', 320, 228, 'something worth shipping.', 12, C.lime, { fontWeight: 500, w: 340 }),
  shape('L-outro-bar', 'Outro accent bar', 'rect', 320, 250, 56, 4, C.lime, { radius: 2 }),
  text('L-outro-sign', 'Outro sign', 320, 272, 'Dipanjan Datta · Developer · Builder · Freelancer', 9, C.cream, { letterSpacing: 1, fontWeight: 500, w: 480 }),
);

/* ===== Scene 4 · actions + key details ===== */
// top â†’ bottom: title, labels, pose cards, key strip, then the lime panel behind everything
add(text('L-act-title', 'Actions title', 320, 24, 'ACTION / POSE REFERENCES', 15, C.ink, { letterSpacing: 3, w: 460 }));
const POSES = [
  ['p1', 'WORKING · CODING', 128, 106, 128, 100], ['p2', 'THINKING · LEARNING', 320, 106, 128, 100], ['p3', 'FREELANCING · SHIPPING', 512, 106, 127, 100],
  ['p4', 'SALES · FIRST JOB', 128, 226, 118, 100], ['p5', 'BUILDING · DEBUGGING', 320, 226, 133, 100], ['p6', 'NEXT CHAPTER', 512, 226, 113, 100],
];
POSES.forEach(([k, label, x, y, w, h], i) => {
  add(
    text(`L-act-l${i + 1}`, `Pose label ${i + 1}`, x, y + 62, label, 7.5, C.ink, { letterSpacing: 0.8, w: 160 }),
    img(`L-act-p${i + 1}`, `Pose ${i + 1}·${label}`, BOX[k], x, y, w, h, { radius: 12 }),
  );
});
add(text('L-key-head', 'Key heading', 320, 303, 'KEY DETAILS — WHAT MAKES THE CHARACTER READ', 7.5, C.ink, { letterSpacing: 1.2, w: 520 }));
['k1', 'k2', 'k3', 'k4', 'k5', 'k6'].forEach((k, i) => {
  add(img(`L-key-${i + 1}`, `Key detail ${i + 1}`, BOX[k], 75 + i * 98, 327, 84, 35, { radius: 6 }));
});
add(shape('L-act-panel', 'Actions panel', 'rect', 320, 202, 612, 300, C.lime, { radius: 26 }));

/* ===== Scene 3 · expressions ===== */
add(text('L-ex-title', 'Expressions title', 320, 28, 'EXPRESSIONS & EMOTIONS', 15, C.ink, { letterSpacing: 3, w: 440 }));
const EX = [
  ['e1', 'NEUTRAL', 176, 140], ['e2', 'THINKING', 272, 140], ['e3', 'FOCUSED', 368, 140], ['e4', 'SURPRISED', 464, 140],
  ['e5', 'HAPPY', 176, 264], ['e6', 'CONFIDENT', 272, 264], ['e7', 'TIRED', 368, 264], ['e8', 'CELEBRATING', 464, 264],
];
EX.forEach(([k, label, x, y], i) => {
  add(
    text(`L-ex-l${i + 1}`, `Label ${label}`, x, y + 54, label, 8, C.cream, { letterSpacing: 1, w: 112, fontWeight: 800 }),
    img(`L-ex-h${i + 1}`, `Head ${i + 1}·${label}`, BOX[k], x, y, 62, 87, { radius: 10 }),
  );
});
add(shape('L-ex-panel', 'Expressions panel', 'rect', 320, 200, 592, 288, C.purple, { radius: 26 }));

/* ===== Scene 2 · turnaround ===== */
add(
  text('L-turn-title', 'Turnaround title', 320, 28, 'CHARACTER TURNAROUND', 15, C.ink, { letterSpacing: 3, w: 440 }),
  text('L-turn-sub', 'Turnaround subtitle', 320, 50, 'one character · four angles', 10, C.purple, { fontWeight: 500, w: 300 }),
  img('L-turn-f1', 'Turn · front', BOX.front, 122, 182, 78, 200, { radius: 12 }),
  img('L-turn-f2', 'Turn · three-quarter', BOX.threeQ, 252, 182, 71, 200, { radius: 12 }),
  img('L-turn-f3', 'Turn · side', BOX.side, 382, 182, 50, 200, { radius: 12 }),
  img('L-turn-f4', 'Turn · back', BOX.back, 512, 182, 71, 200, { radius: 12 }),
  shape('L-turn-sh1', 'Shadow · front', 'ellipse', 122, 290, 74, 8, C.ink),
  shape('L-turn-sh2', 'Shadow · 3/4', 'ellipse', 252, 290, 68, 8, C.ink),
  shape('L-turn-sh3', 'Shadow · side', 'ellipse', 382, 290, 48, 8, C.ink),
  shape('L-turn-sh4', 'Shadow · back', 'ellipse', 512, 290, 68, 8, C.ink),
  text('L-turn-c1', 'Caption · front', 122, 312, 'FRONT', 8.5, C.cream, { letterSpacing: 2, w: 100 }),
  text('L-turn-c2', 'Caption · 3/4', 252, 312, '3/4 VIEW', 8.5, C.cream, { letterSpacing: 2, w: 100 }),
  text('L-turn-c3', 'Caption · side', 382, 312, 'SIDE', 8.5, C.cream, { letterSpacing: 2, w: 100 }),
  text('L-turn-c4', 'Caption · back', 512, 312, 'BACK', 8.5, C.cream, { letterSpacing: 2, w: 100 }),
);
add(shape('L-turn-panel', 'Turnaround panel', 'rect', 320, 204, 624, 276, C.purple, { radius: 26 }));

/* ===== backdrops (cover the hero when opaque; sit above the hero group, below scenes 2â€“5) ===== */
add(
  shape('L-bg-dark', 'Dark backdrop', 'rect', 320, 180, W, H, C.ink, { radius: 0 }),
  shape('L-bg-purple', 'Purple backdrop', 'rect', 320, 180, W, H, C.purple, { radius: 0 }),
);

/* ===== Scene 1 · hero (bottom of the stack) ===== */
add(
  text('L-badge-text', 'Badge text', 462, 240, 'OPEN TO WORK · AVAILABLE', 9, C.cream, { letterSpacing: 1.4, fontWeight: 800, w: 184, bindings: [bind('visible', 'bp-badge')] }),
  shape('L-badge-bg', 'Badge pill', 'rect', 462, 240, 184, 26, C.ink, { radius: 13, bindings: [bind('visible', 'bp-badge')] }),
  text('L-hero-sub', 'Hero subtitle', 462, 198, 'Developer · Builder · Freelancer', 11, C.ink, { fontWeight: 500, w: 240 }),
  text('L-hero-line2', 'Hero line 2', 462, 160, 'DATTA', 42, C.ink, { letterSpacing: -1, w: 300 }),
  text('L-hero-line1', 'Hero line 1', 462, 114, 'DIPANJAN', 42, C.ink, { letterSpacing: -1, w: 320 }),
  shape('L-hero-star', 'Accent star', 'star', 592, 80, 44, 44, C.lime, { stroke: C.ink, strokeWidth: 2.5, bindings: [bind('fill', 'bp-accent')] }),
  shape('L-hero-dot4', 'Dot · yellow', 'ellipse', 476, 300, 10, 10, C.yellow),
  shape('L-hero-dot3', 'Dot · lime', 'ellipse', 452, 282, 14, 14, C.lime),
  shape('L-hero-dot2', 'Dot · purple', 'ellipse', 426, 300, 12, 12, C.purple),
  shape('L-hero-dot1', 'Dot · orange', 'ellipse', 398, 284, 18, 18, C.orange),
  img('L-hero-img', 'Hero portrait', BOX.hero, 170, 184, 280, 242, { radius: 20 }),
  shape('L-hero-bar', 'Accent bar', 'rect', 138, 326, 72, 5, C.lime, { radius: 2.5 }),
  shape('L-hero-halo', 'Halo (width = Brand.haloSize)', 'ellipse', 170, 178, 296, 296, C.purple, { bindings: [bind('w', 'bp-glow')] }),
  text('L-caption', 'Caption (text = Brand.caption)', 320, 344, 'SHEET TO REEL', 8, '#6b6558', { letterSpacing: 1.4, fontWeight: 600, w: 480, bindings: [bind('text', 'bp-caption')] }),
);

/* ---------- animations ---------- */
const anims = {};
function anim(id, name, duration) { anims[id] = createAnimation(name, duration, id); return anims[id]; }
function key(animId, layerId, prop, keys) {
  const a = anims[animId];
  if (!a.tracks[layerId]) a.tracks[layerId] = {};
  a.tracks[layerId][prop] = keys.map(([t, value, ease]) => ({ t: Math.round(t * 1000) / 1000, value, ease: ease || 'easeInOut', mode: ease === 'linear' ? 'linear' : 'bezier' }));
}
const A_HERO = 'anim-hero'; const A_TURN = 'anim-turn'; const A_EXPR = 'anim-expr'; const A_ACT = 'anim-actions'; const A_OUTRO = 'anim-outro'; const A_EXIT = 'anim-exit';
anim(A_HERO, '1 · Hero', 4000);
anim(A_TURN, '2 · Turnaround', 4600);
anim(A_EXPR, '3 · Expressions', 5200);
anim(A_ACT, '4 · Action poses', 5200);
anim(A_OUTRO, '5 · Outro', 4400);
anim(A_EXIT, '6 · Exit', 2000);

/* ===== Hero: card settles in, title slides, star spins, dots bounce ===== */
// the hero opens composed (so frame 0 in the editor already reads) and settles into place
key(A_HERO, 'L-hero-img', 'opacity', [[0, 1, 'linear']]);
key(A_HERO, 'L-hero-img', 'x', [[0, 150], [0.14, 170, 'backOut']]);
key(A_HERO, 'L-hero-img', 'y', [[0, 200], [0.14, 184, 'backOut'], [0.55, 178], [1, 184]]);
key(A_HERO, 'L-hero-img', 'rotation', [[0, -7], [0.16, 0, 'backOut']]);
key(A_HERO, 'L-hero-img', 'scaleX', [[0, 0.92], [0.16, 1, 'backOut']]);
key(A_HERO, 'L-hero-img', 'scaleY', [[0, 0.92], [0.16, 1, 'backOut']]);
key(A_HERO, 'L-hero-halo', 'opacity', [[0, 1, 'linear']]);
key(A_HERO, 'L-hero-halo', 'scaleX', [[0, 0.9], [0.14, 1, 'backOut'], [0.5, 1.05], [0.75, 0.99], [1, 1]]);
key(A_HERO, 'L-hero-halo', 'scaleY', [[0, 0.9], [0.14, 1, 'backOut'], [0.5, 1.05], [0.75, 0.99], [1, 1]]);
key(A_HERO, 'L-hero-bar', 'opacity', [[0, 1, 'linear']]);
key(A_HERO, 'L-hero-bar', 'scaleX', [[0, 0.2], [0.26, 1, 'backOut']]);
key(A_HERO, 'L-hero-bar', 'y', [[0.26, 326], [0.6, 322], [1, 326]]);
key(A_HERO, 'L-hero-star', 'opacity', [[0, 1, 'linear']]);
key(A_HERO, 'L-hero-star', 'scaleX', [[0, 0.7], [0.26, 1, 'backOut']]);
key(A_HERO, 'L-hero-star', 'scaleY', [[0, 0.7], [0.26, 1, 'backOut']]);
key(A_HERO, 'L-hero-star', 'rotation', [[0.06, -50], [0.34, 10, 'backOut'], [0.6, -6], [0.85, 8], [1, -4]]);
key(A_HERO, 'L-hero-star', 'y', [[0.26, 84], [0.5, 74], [0.8, 82], [1, 80]]);
key(A_HERO, 'L-hero-line1', 'opacity', [[0, 1, 'linear']]);
key(A_HERO, 'L-hero-line1', 'x', [[0.04, 432], [0.26, 462, 'backOut']]);
key(A_HERO, 'L-hero-line2', 'opacity', [[0, 1, 'linear']]);
key(A_HERO, 'L-hero-line2', 'x', [[0.1, 500], [0.32, 462, 'backOut']]);
key(A_HERO, 'L-hero-sub', 'opacity', [[0, 1, 'linear']]);
key(A_HERO, 'L-hero-sub', 'y', [[0.16, 208], [0.36, 198, 'backOut']]);
for (const id of ['L-badge-bg', 'L-badge-text']) {
  key(A_HERO, id, 'opacity', [[0, 1, 'linear']]);
  key(A_HERO, id, 'scaleX', [[0.2, 0.7], [0.44, 1, 'backOut']]);
  key(A_HERO, id, 'scaleY', [[0.2, 0.7], [0.44, 1, 'backOut']]);
}
key(A_HERO, 'L-caption', 'opacity', [[0, 1, 'linear']]);
[['L-hero-dot1', 0.44, 284], ['L-hero-dot2', 0.48, 300], ['L-hero-dot3', 0.52, 282], ['L-hero-dot4', 0.56, 300]].forEach(([id, t0, y0]) => {
  key(A_HERO, id, 'opacity', [[0, 1, 'linear']]);
  key(A_HERO, id, 'scaleX', [[t0, 0.5], [t0 + 0.12, 1, 'backOut']]);
  key(A_HERO, id, 'scaleY', [[t0, 0.5], [t0 + 0.12, 1, 'backOut']]);
  key(A_HERO, id, 'y', [[t0 + 0.12, y0], [t0 + 0.22, y0 - 9], [t0 + 0.32, y0], [t0 + 0.42, y0 - 5], [Math.min(1, t0 + 0.5), y0]]);
});

/* ===== Turnaround: purple sweeps up, four views pop in one by one and bob ===== */
key(A_TURN, 'L-bg-purple', 'opacity', [[0, 0, 'easeOut'], [0.06, 1]]);
key(A_TURN, 'L-turn-title', 'opacity', [[0.04, 0], [0.12, 1]]);
key(A_TURN, 'L-turn-title', 'y', [[0.04, 16], [0.14, 28, 'backOut']]);
key(A_TURN, 'L-turn-sub', 'opacity', [[0.08, 0], [0.16, 1]]);
key(A_TURN, 'L-turn-panel', 'opacity', [[0.02, 0], [0.1, 1]]);
key(A_TURN, 'L-turn-panel', 'scaleY', [[0.02, 0.9], [0.14, 1, 'easeOut']]);
const TURN = [['L-turn-f1', 'L-turn-sh1', 'L-turn-c1', 0.1, 122], ['L-turn-f2', 'L-turn-sh2', 'L-turn-c2', 0.24, 252], ['L-turn-f3', 'L-turn-sh3', 'L-turn-c3', 0.38, 382], ['L-turn-f4', 'L-turn-sh4', 'L-turn-c4', 0.52, 512]];
TURN.forEach(([fid, sid, cid, t0, x]) => {
  key(A_TURN, fid, 'opacity', [[t0, 0], [t0 + 0.04, 1]]);
  key(A_TURN, fid, 'scaleX', [[t0, 0], [t0 + 0.08, 1.08], [t0 + 0.15, 1]]);
  key(A_TURN, fid, 'scaleY', [[t0, 0], [t0 + 0.08, 1.08], [t0 + 0.15, 1]]);
  key(A_TURN, fid, 'rotation', [[t0, -7], [t0 + 0.15, 0, 'backOut']]);
  key(A_TURN, fid, 'y', [[t0 + 0.15, 182], [t0 + 0.26, 172], [t0 + 0.38, 182], [Math.min(1, t0 + 0.5), 178], [Math.min(1, t0 + 0.62), 182]]);
  key(A_TURN, sid, 'opacity', [[t0 + 0.04, 0], [t0 + 0.14, 0.28]]);
  key(A_TURN, sid, 'scaleX', [[t0 + 0.04, 0.4], [t0 + 0.18, 1, 'easeOut']]);
  key(A_TURN, cid, 'opacity', [[t0 + 0.08, 0], [t0 + 0.18, 1]]);
  key(A_TURN, cid, 'y', [[t0 + 0.08, 322], [t0 + 0.2, 312, 'backOut']]);
  key(A_TURN, cid, 'x', [[t0 + 0.08, x - 8], [t0 + 0.2, x]]);
});

/* ===== Expressions: mat, eight heads + labels pop in sequence, group waves ===== */
key(A_EXPR, 'L-bg-purple', 'opacity', [[0, 1, 'easeOut'], [0.05, 0]]);
key(A_EXPR, 'L-ex-title', 'opacity', [[0, 0], [0.05, 1]]);
key(A_EXPR, 'L-ex-title', 'y', [[0, 14], [0.07, 28, 'backOut']]);
key(A_EXPR, 'L-ex-panel', 'opacity', [[0, 0], [0.05, 1]]);
key(A_EXPR, 'L-ex-panel', 'scaleY', [[0, 0.86], [0.08, 1, 'easeOut']]);
EX.forEach(([, , x, y], i) => {
  const t0 = 0.06 + i * 0.055;
  const hid = `L-ex-h${i + 1}`; const lid = `L-ex-l${i + 1}`;
  key(A_EXPR, hid, 'opacity', [[t0, 0], [t0 + 0.03, 1]]);
  key(A_EXPR, hid, 'scaleX', [[t0, 0], [t0 + 0.06, 1.14], [t0 + 0.1, 1]]);
  key(A_EXPR, hid, 'scaleY', [[t0, 0], [t0 + 0.06, 1.14], [t0 + 0.1, 1]]);
  key(A_EXPR, hid, 'rotation', [[t0, i % 2 ? 8 : -8], [t0 + 0.1, 0, 'backOut']]);
  key(A_EXPR, hid, 'y', [[t0, y + 8], [t0 + 0.1, y, 'backOut'], [t0 + 0.2, y - 6], [t0 + 0.3, y]]);
  key(A_EXPR, lid, 'opacity', [[t0 + 0.03, 0], [t0 + 0.08, 1]]);
  key(A_EXPR, lid, 'x', [[t0 + 0.03, x - 10], [t0 + 0.1, x, 'backOut']]);
});
// group beat: every head bounces once together around t=0.52, then a wave crosses the grid
EX.forEach(([, , x, y], i) => {
  const hid = `L-ex-h${i + 1}`;
  const wave = 0.54 + (i % 4) * 0.03 + (i > 3 ? 0.06 : 0);
  key(A_EXPR, hid, 'y', [[wave - 0.05, y], [wave, y - 12], [wave + 0.05, y], [1, y]]);
  key(A_EXPR, hid, 'rotation', [[wave - 0.05, 0], [wave, i % 2 ? 5 : -5], [wave + 0.06, 0], [1, 0]]);
});

/* ===== Actions: six pose cards pop (3+3), then key-detail strip slides in ===== */
key(A_ACT, 'L-bg-purple', 'opacity', [[0, 0]]);
key(A_ACT, 'L-act-title', 'opacity', [[0, 0], [0.05, 1]]);
key(A_ACT, 'L-act-title', 'y', [[0, 10], [0.07, 24, 'backOut']]);
key(A_ACT, 'L-act-panel', 'opacity', [[0, 0], [0.05, 1]]);
key(A_ACT, 'L-act-panel', 'scaleY', [[0, 0.86], [0.08, 1, 'easeOut']]);
POSES.forEach(([, , x, y], i) => {
  const t0 = 0.08 + i * 0.035 + (i > 2 ? 0.06 : 0);
  const pid = `L-act-p${i + 1}`; const lid = `L-act-l${i + 1}`;
  key(A_ACT, pid, 'opacity', [[t0, 0], [t0 + 0.03, 1]]);
  key(A_ACT, pid, 'scaleX', [[t0, 0.3], [t0 + 0.07, 1.07], [t0 + 0.12, 1]]);
  key(A_ACT, pid, 'scaleY', [[t0, 0.3], [t0 + 0.07, 1.07], [t0 + 0.12, 1]]);
  key(A_ACT, pid, 'rotation', [[t0, i % 2 ? 5 : -5], [t0 + 0.12, 0, 'backOut']]);
  key(A_ACT, pid, 'y', [[t0, y + 14], [t0 + 0.12, y, 'backOut'], [t0 + 0.2, y - 5], [t0 + 0.28, y]]);
  key(A_ACT, lid, 'opacity', [[t0 + 0.04, 0], [t0 + 0.1, 1]]);
});
key(A_ACT, 'L-key-head', 'opacity', [[0.44, 0], [0.5, 1]]);
key(A_ACT, 'L-key-head', 'x', [[0.44, 300], [0.52, 320, 'backOut']]);
for (let i = 0; i < 6; i += 1) {
  const id = `L-key-${i + 1}`; const x = 75 + i * 98; const t0 = 0.5 + i * 0.03;
  key(A_ACT, id, 'opacity', [[t0, 0], [t0 + 0.03, 1]]);
  key(A_ACT, id, 'y', [[t0, 342], [t0 + 0.08, 325, 'backOut']]);
  key(A_ACT, id, 'rotation', [[t0, i % 2 ? 6 : -6], [t0 + 0.1, 0, 'backOut']]);
  key(A_ACT, id, 'scaleX', [[t0, 0.6], [t0 + 0.08, 1, 'backOut']]);
  key(A_ACT, id, 'scaleY', [[t0, 0.6], [t0 + 0.08, 1, 'backOut']]);
  key(A_ACT, id, 'x', [[t0, x + (i < 3 ? -6 : 6)], [t0 + 0.1, x]]);
}

/* ===== Outro: dark sweep, portrait + text rise, accent bar grows ===== */
key(A_OUTRO, 'L-bg-dark', 'opacity', [[0, 0, 'easeOut'], [0.06, 1]]);
key(A_OUTRO, 'L-outro-img', 'opacity', [[0.04, 0], [0.1, 1]]);
key(A_OUTRO, 'L-outro-img', 'scaleX', [[0.04, 0.7], [0.16, 1, 'backOut']]);
key(A_OUTRO, 'L-outro-img', 'scaleY', [[0.04, 0.7], [0.16, 1, 'backOut']]);
key(A_OUTRO, 'L-outro-img', 'y', [[0.04, 128], [0.16, 108, 'backOut'], [0.5, 103], [0.8, 110], [1, 108]]);
key(A_OUTRO, 'L-outro-img', 'rotation', [[0.04, -6], [0.18, 0, 'backOut']]);
key(A_OUTRO, 'L-outro-t1', 'opacity', [[0.14, 0], [0.22, 1]]);
key(A_OUTRO, 'L-outro-t1', 'y', [[0.14, 220], [0.24, 200, 'backOut']]);
key(A_OUTRO, 'L-outro-t2', 'opacity', [[0.22, 0], [0.3, 1]]);
key(A_OUTRO, 'L-outro-t2', 'y', [[0.22, 244], [0.32, 228, 'backOut']]);
key(A_OUTRO, 'L-outro-bar', 'opacity', [[0.28, 0], [0.32, 1]]);
key(A_OUTRO, 'L-outro-bar', 'scaleX', [[0.28, 0], [0.42, 1, 'backOut']]);
key(A_OUTRO, 'L-outro-sign', 'opacity', [[0.34, 0], [0.44, 1]]);
[['L-outro-star1', 0.2, 92, 20], ['L-outro-star2', 0.3, 262, 16], ['L-outro-star3', 0.38, 76, 12]].forEach(([id, t0, y0, r]) => {
  key(A_OUTRO, id, 'opacity', [[t0, 0], [t0 + 0.04, 1]]);
  key(A_OUTRO, id, 'scaleX', [[t0, 0], [t0 + 0.14, 1, 'backOut']]);
  key(A_OUTRO, id, 'scaleY', [[t0, 0], [t0 + 0.14, 1, 'backOut']]);
  key(A_OUTRO, id, 'rotation', [[t0, -r], [t0 + 0.2, 0, 'backOut'], [0.8, r], [1, 0]]);
  key(A_OUTRO, id, 'y', [[t0, y0 + 10], [t0 + 0.14, y0, 'backOut'], [0.6, y0 - 8], [1, y0]]);
});

/* ===== Exit: dark background, card + message ===== */
key(A_EXIT, 'L-bg-dark', 'opacity', [[0, 1]]);
key(A_EXIT, 'L-exit-panel', 'opacity', [[0, 0], [0.06, 1]]);
key(A_EXIT, 'L-exit-panel', 'scaleX', [[0, 0.8], [0.16, 1, 'backOut']]);
key(A_EXIT, 'L-exit-panel', 'scaleY', [[0, 0.8], [0.16, 1, 'backOut']]);
key(A_EXIT, 'L-exit-t', 'opacity', [[0.06, 0], [0.16, 1]]);
key(A_EXIT, 'L-exit-t', 'y', [[0.06, 172], [0.2, 160, 'backOut']]);
key(A_EXIT, 'L-exit-s', 'opacity', [[0.14, 0], [0.24, 1]]);
key(A_EXIT, 'L-exit-s', 'y', [[0.14, 200], [0.26, 190, 'backOut']]);

/* ---------- scene isolation ----------
 * All six scenes share one artboard (like Rive timelines on one artboard), so a layer only shows while its
 * scene's animation is playing. Every animation therefore keys opacity 0 on every layer that is not part of it.
 */
const SCENES = { [A_HERO]: 'hero', [A_TURN]: 'turn', [A_EXPR]: 'expr', [A_ACT]: 'actions', [A_OUTRO]: 'outro', [A_EXIT]: 'exit' };
function scenesOf(layerId) {
  if (/^L-(hero|badge|caption)/.test(layerId)) return ['hero'];
  if (layerId === 'L-bg-purple') return ['turn', 'expr'];
  if (layerId === 'L-bg-dark') return ['outro', 'exit'];
  const m = /^L-([a-z]+)/.exec(layerId);
  const tag = m ? m[1] : '';
  if (tag === 'turn') return ['turn'];
  if (tag === 'ex') return ['expr'];
  if (tag === 'act' || tag === 'key') return ['actions'];
  if (tag === 'outro') return ['outro'];
  if (tag === 'exit') return ['exit'];
  return [];
}
for (const [animId, scene] of Object.entries(SCENES)) {
  for (const l of L) {
    if (scenesOf(l.id).includes(scene)) continue;
    key(animId, l.id, 'opacity', [[0, 0, 'hold'], [1, 0, 'hold']]);
  }
}

/* ---------- project ---------- */
const p = createInitialProject();
p.name = 'Dipanjan Datta — Character Reel';
p.artboard = { ...p.artboard, name: 'Character Reel', width: W, height: H, fill: C.cream, interpolation: 'easeInOut' };
p.assets = { [ASSET]: { name: 'character-sheet.jpg', dataUrl, width: 1536, height: 1024 } };
p.layers = L;
p.animations = Object.values(anims);
p.viewModels = [VM];
const tr = (id, from, to, condition, inputId = null) => ({ id: `tr-${id}`, from, to, condition, inputId });
p.stateMachine = {
  name: 'Reel State Machine',
  inputs: [
    { id: 'inp-next', name: 'next', type: 'trigger', value: false },
    { id: 'inp-home', name: 'home', type: 'trigger', value: false },
    { id: 'inp-restart', name: 'restart', type: 'trigger', value: false },
    { id: 'inp-express', name: 'express', type: 'boolean', value: false },
  ],
  transitions: [
    tr('entry', 'entry', A_HERO, 'always'),
    tr('hero-next', A_HERO, A_TURN, 'trigger', 'inp-next'),
    tr('hero-done', A_HERO, A_TURN, 'onComplete'),
    tr('turn-next', A_TURN, A_EXPR, 'trigger', 'inp-next'),
    tr('turn-done', A_TURN, A_EXPR, 'onComplete'),
    tr('expr-next', A_EXPR, A_ACT, 'trigger', 'inp-next'),
    tr('expr-done', A_EXPR, A_ACT, 'onComplete'),
    tr('act-next', A_ACT, A_OUTRO, 'trigger', 'inp-next'),
    tr('act-done', A_ACT, A_OUTRO, 'onComplete'),
    tr('outro-restart', A_OUTRO, A_HERO, 'trigger', 'inp-restart'),
    tr('outro-done', A_OUTRO, A_HERO, 'onComplete'),
    tr('any-home', 'any', A_HERO, 'trigger', 'inp-home'),
    tr('any-express', 'any', A_EXPR, 'bool', 'inp-express'),
  ],
};

/* ---------- checks + write ---------- */
const project = normalizeProject(JSON.parse(JSON.stringify(p)));
const issues = validateProject(project);
const errors = issues.filter((i) => i.level === 'error');
const warnings = issues.filter((i) => i.level === 'warning');
const samples = checkTracksSample(project);
const cropLayers = project.layers.filter((l) => l.crop);
const trackCount = project.animations.reduce((n, a) => n + Object.values(a.tracks).reduce((m, t) => m + Object.keys(t).length, 0), 0);
const json = JSON.stringify(project);

const outDir = resolve(root, 'public/demo');
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, 'dipanjan-reel.json'), json);
writeFileSync(resolve(outDir, 'dipanjan-reel.html'), buildPlayerHtml(project));

console.log(`layers ${project.layers.length} · crop layers ${cropLayers.length} · animations ${project.animations.length} · tracks ${trackCount} · transitions ${project.stateMachine.transitions.length}`);
console.log(`tracks sample: ${samples.tracks} tracks, ${samples.samples} samples, ${samples.bad} bad`);
console.log(`validate: ${errors.length} errors, ${warnings.length} warnings`);
issues.slice(0, 12).forEach((i) => console.log(`  [${i.level}] ${i.code}: ${i.msg}`));
console.log(`json ${(json.length / 1024).toFixed(0)} KB â†’ public/demo/dipanjan-reel.json, public/demo/dipanjan-reel.html`);
if (errors.length) process.exitCode = 1;
