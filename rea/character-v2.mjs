// Kiko the Fox — a v2 character document built with the scene-core document model (the same
// factories the v2 editor store uses: createDocument / createShape / createGroup / createPaint /
// createSource / createAnimation / createVertex + addNode). Every layer is a real vector shape or
// group with standard v2 animations (tracks of keyframes), so the editor opens it, edits it,
// plays it and exports it to RML for the official Rive CLI.
//
//   node rea/character-v2.mjs            -> writes public/v2-kiko.json (+ dist copy if dist exists)
//   import { buildKiko, KIKO }           -> KIKO holds ids/track names for tests
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../src/editor/scene/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

const EI = S.EASE_PRESETS.easeInOut;
const EO = S.EASE_PRESETS.easeOut;
const EASE = { x1: 0.45, y1: 0, x2: 0.55, y2: 1 };
const SOFT_IN = { x1: 0.55, y1: 0, x2: 0.9, y2: 0.6 };

// ---------------------------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------------------------
/** Closed smooth blob: n mirrored bezier vertices on an ellipse (angles clockwise from the top). */
function blob(rx, ry, n = 8, { phase = -Math.PI / 2, k = 0.5523, mods = {} } = {}) {
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const a = phase + (i * 2 * Math.PI) / n;
    const b = a + (2 * Math.PI) / n;
    let px = Math.cos(a) * rx; let py = Math.sin(a) * ry;
    const qx = Math.cos(b) * rx; const qy = Math.sin(b) * ry;
    const tx = -rx * Math.sin(a); const ty = ry * Math.cos(a);
    let rot = Math.atan2(ty, tx);
    let d = Math.hypot(qx - px, qy - py) * k;
    const m = mods[i] || {};
    if (m.sx) px *= m.sx; if (m.sy) py *= m.sy; if (m.dx) px += m.dx; if (m.dy) py += m.dy;
    if (m.d) d *= m.d;
    out.push({ type: 'mirrored', x: px, y: py, rotation: rot + (m.dr || 0), distance: Number(d.toFixed(2)) });
  }
  return out;
}
/** Rotate + translate a vertex list (keeps bezier handle directions consistent). */
function place(verts, { rot = 0, dx = 0, dy = 0 } = {}) {
  const c = Math.cos(rot); const s = Math.sin(rot);
  return verts.map((v) => ({ ...v, x: v.x * c - v.y * s + dx, y: v.x * s + v.y * c + dy, rotation: (v.rotation || 0) + rot }));
}
function straight(x, y, radius = 0) { return { type: 'straight', x, y, radius }; }
function mirrored(x, y, rotation = 0, distance = 16) { return { type: 'mirrored', x, y, rotation, distance }; }

const lin = (cfg) => S.createSource('linear', cfg);
const rad = (cfg) => S.createSource('radial', cfg);
const fill = (source) => S.createPaint('fill', { source });
const stroke = (source, thickness, extra = {}) => S.createPaint('stroke', { source, thickness, cap: 'round', join: 'round', ...extra });

/** Shape node with explicit vertices + paints. */
function pathShape({ name, x = 0, y = 0, rotation = 0, verts, closed = true, paints, opacity, scaleX, scaleY }) {
  const node = S.createShape('points', x, y, 0, 0, { name, noFill: true });
  const path = node.paths[0];
  path.closed = closed;
  path.vertices = verts.map((v) => ({ id: S.newId('v'), ...v }));
  node.rotation = rotation;
  if (opacity !== undefined) node.opacity = opacity;
  if (scaleX !== undefined) node.scaleX = scaleX;
  if (scaleY !== undefined) node.scaleY = scaleY;
  node.paints = paints;
  return node;
}
/** Ellipse shape node with explicit paints. */
function ellipse({ name, x = 0, y = 0, w, h, rotation = 0, paints, opacity }) {
  const node = S.createShape('ellipse', x, y, w, h, { name, noFill: true, geometry: { width: w, height: h } });
  node.rotation = rotation;
  if (opacity !== undefined) node.opacity = opacity;
  node.paints = paints;
  return node;
}
function rect({ name, x = 0, y = 0, w, h, paints }) {
  const node = S.createShape('rect', x, y, w, h, { name, noFill: true, geometry: { width: w, height: h } });
  node.paints = paints;
  return node;
}
function group(name, x = 0, y = 0, rotation = 0) {
  const g = S.createGroup(name, { x, y, rotation });
  return g;
}
/** addNode with index 0 = front: adding back-to-front keeps the last added in front. */
function add(doc, node, parent = null) { return S.addNode(doc, node, parent, 0); }

function track(anim, objectId, property, keys) {
  anim.tracks.push({ objectId, property, keyframes: keys.map(([frame, value, interp, ease]) => ({ frame, value, interp: interp || 'linear', ...(ease ? { ease } : {}) })) });
}

// ---------------------------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------------------------
export const KIKO_COLORS = {
  furTop: '#ffa552', furMid: '#f97c34', furLow: '#ea5a22', furDeep: '#d8481c',
  creamTop: '#fffaf2', creamLow: '#ffe0bd', creamTip: '#ffd3a6',
  ink: '#2a1730', eyeTop: '#35213f', eyeLow: '#170d1c', earInnerTop: '#3d1b36', earInnerLow: '#6b2f4d',
  skyTop: '#2e4a94', skyMid: '#182650', skyLow: '#0b1020',
};

// ---------------------------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------------------------
export function buildKiko() {
  const C = KIKO_COLORS;
  const doc = S.createDocument({ name: 'Kiko the Fox', width: 800, height: 800, fill: '#0b1020' });
  const idle = doc.animations[0];
  idle.name = 'Idle'; idle.loop = 'loop'; idle.duration = 120; idle.fps = 60;
  const wave = S.createAnimation('Wave', 90, { loop: 'oneShot', fps: 60 });
  doc.animations.push(wave);

  // ---------------------------------------------------------------- backdrop
  const sky = rect({ name: 'Sky', x: 400, y: 400, w: 800, h: 800, paints: [fill(rad({ startX: 0, startY: -70, endX: 0, endY: 600, stops: [{ position: 0, color: C.skyTop }, { position: 0.55, color: C.skyMid }, { position: 1, color: C.skyLow }] }))] });
  add(doc, sky);

  const bubbles = group('Bubbles', 0, 0);
  add(doc, bubbles);
  const bubbleDefs = [[126, 168, 44, 0.2], [688, 232, 28, 0.14], [652, 566, 60, 0.12], [92, 498, 22, 0.16], [232, 96, 14, 0.18]];
  const bubbleNodes = bubbleDefs.map(([bx, by, r, a], i) => {
    const b = ellipse({
      name: `Bubble ${i + 1}`, x: bx, y: by, w: r * 2, h: r * 2,
      paints: [fill(rad({ startX: 0, startY: 0, endX: r, endY: 0, stops: [{ position: 0, color: `#ffffff${Math.round(a * 255).toString(16).padStart(2, '0')}` }, { position: 0.7, color: `#ffffff${Math.round(a * 90).toString(16).padStart(2, '0')}` }, { position: 1, color: '#ffffff00' }] }))],
    });
    add(doc, b, bubbles.id);
    return b;
  });

  const floor = ellipse({
    name: 'Floor glow', x: 400, y: 680, w: 500, h: 130,
    paints: [Object.assign(fill(S.createSource('solid', { color: '#4f72e0b8' })), { feather: S.createFeather({ strength: 90 }), fillRule: 'clockwise' })],
  });
  add(doc, floor);

  // ---------------------------------------------------------------- shadow (feathered fill, as Rive needs fillRule clockwise)
  const shadow = ellipse({ name: 'Shadow', x: 404, y: 712, w: 330, h: 60, paints: [fill(S.createSource('solid', { color: '#000000b8' })), ] });
  shadow.paints[0].feather = S.createFeather({ strength: 16 });
  shadow.paints[0].fillRule = 'clockwise';
  add(doc, shadow);

  // ---------------------------------------------------------------- tail
  const tail = group('Tail', 480, 648, -0.08);
  add(doc, tail);
  const tailVerts = place(blob(126, 46, 8, { mods: { 1: { sy: 0.86 }, 2: { d: 0.62 }, 3: { sy: 0.94 }, 6: { sy: 0.86 }, 7: { sy: 0.84 } } }), { rot: -0.58, dx: 92, dy: -56 });
  const tailShape = pathShape({
    name: 'Tail shape', x: 0, y: 0, verts: tailVerts,
    paints: [fill(lin({ startX: -14, startY: 52, endX: 190, endY: -150, stops: [{ position: 0, color: '#d8481c' }, { position: 0.45, color: '#f97c34' }, { position: 0.74, color: '#ff9a4a' }, { position: 0.9, color: '#ffd0a0' }, { position: 1, color: '#fff3e3' }] }))],
  });
  add(doc, tailShape, tail.id);

  // ---------------------------------------------------------------- rig: 3-bone tail chain + skinned tail
  // The bones hang under the Tail group, so the existing tail-group swing carries the whole chain; the
  // skin (auto-weighted at the authored rest pose) bends the tail shape smoothly between them.
  // Chain axis in Tail-group space: the blob centre sits at local (92,-56), i.e. along -0.56 rad from the
  // group origin; the drawn tail tip is ~228 px out along that axis, so three 76 px bones reach it.
  const tailBase = S.createBone(0, 0, 76, -0.56, { name: 'Tail 1' });
  add(doc, tailBase, tail.id);
  const tailMid = S.createBone(76, 0, 76, 0, { name: 'Tail 2' });
  add(doc, tailMid, tailBase.id);
  const tailTip = S.createBone(76, 0, 76, 0, { name: 'Tail 3' });
  add(doc, tailTip, tailMid.id);
  const restRc = S.buildRenderContext(doc, {});
  const tailBind = S.bindSkin(doc, [tailShape.id], [tailBase.id, tailMid.id, tailTip.id], restRc, { maxInfluences: 2 });
  if (tailBind.bound.length !== 1) throw new Error('tail skin bind failed');

  // ---------------------------------------------------------------- body
  const body = group('Body', 400, 556, 0);
  add(doc, body);
  const bodyShape = pathShape({
    name: 'Body shape', x: 0, y: 0,
    verts: blob(112, 122, 8, { mods: { 3: { sx: 1.06, dy: 3 }, 5: { sx: 1.06, dy: 3 }, 4: { sy: 0.985 }, 0: { sy: 0.97 } } }),
    paints: [fill(lin({ startX: 0, startY: -136, endX: 0, endY: 134, stops: [{ position: 0, color: C.furTop }, { position: 0.52, color: C.furMid }, { position: 1, color: C.furLow }] }))],
  });
  add(doc, bodyShape, body.id);
  const belly = pathShape({
    name: 'Belly', x: 0, y: 32,
    verts: blob(64, 82, 8, { mods: { 0: { sy: 0.86 }, 3: { sx: 1.03 }, 5: { sx: 1.03 }, 4: { sy: 1.01 } } }),
    paints: [fill(lin({ startX: 0, startY: -80, endX: 0, endY: 88, stops: [{ position: 0, color: C.creamTop }, { position: 1, color: C.creamLow }] }))],
  });
  add(doc, belly, body.id);

  // ---------------------------------------------------------------- arms
  // Arm pivot = shoulder (group origin at the top of the arm) so a rotation swings the whole arm
  // through a real arc instead of spinning it around its own middle.
  const ARM_DROP = 50; // shape centre sits this far below the shoulder pivot
  const armPaints = () => [fill(lin({ startX: 0, startY: -12, endX: 0, endY: 160, stops: [{ position: 0, color: '#ef6528' }, { position: 0.55, color: '#ff9848' }, { position: 0.82, color: '#ffd9ad' }, { position: 1, color: '#ffe7c8' }] }))];
  const armVerts = () => blob(26, 60, 8, { mods: { 3: { sx: 1.06 }, 5: { sx: 1.06 } } }).map((p) => ({ ...p, y: p.y + ARM_DROP }));
  const armL = group('ArmL', 304, 486, 0.3);
  add(doc, armL);
  add(doc, pathShape({ name: 'ArmL shape', x: 0, y: 0, verts: armVerts(), paints: armPaints() }), armL.id);

  const armR = group('ArmR', 496, 486, -0.3);
  add(doc, armR);
  add(doc, pathShape({ name: 'ArmR shape', x: 0, y: 0, verts: armVerts(), paints: armPaints() }), armR.id);

  // ---------------------------------------------------------------- head
  const head = group('Head', 400, 318, 0);
  add(doc, head);

  // ears (behind the head shape)
  const earPaints = () => [fill(lin({ startX: 20, startY: -124, endX: -10, endY: 20, stops: [{ position: 0, color: '#e24c1c' }, { position: 1, color: '#f26a2c' }] }))];
  const innerPaints = () => [fill(lin({ startX: 0, startY: -96, endX: 0, endY: 8, stops: [{ position: 0, color: C.earInnerTop }, { position: 1, color: C.earInnerLow }] }))];
  const earL = group('EarL', -106, -76, 0);
  add(doc, earL, head.id);
  add(doc, pathShape({ name: 'EarL shape', x: 0, y: 0, verts: [straight(-26, 22, 6), straight(-50, -122, 14), straight(58, -22, 6)], paints: earPaints() }), earL.id);
  add(doc, pathShape({ name: 'EarL inner', x: 0, y: 0, verts: [straight(-18, 6, 5), straight(-40, -94, 8), straight(40, -24, 5)], paints: innerPaints() }), earL.id);
  const earR = group('EarR', 106, -76, 0);
  add(doc, earR, head.id);
  add(doc, pathShape({ name: 'EarR shape', x: 0, y: 0, verts: [straight(26, 22, 6), straight(50, -122, 14), straight(-58, -22, 6)], paints: [fill(lin({ startX: -20, startY: -124, endX: 10, endY: 20, stops: [{ position: 0, color: '#e24c1c' }, { position: 1, color: '#f26a2c' }] }))] }), earR.id);
  add(doc, pathShape({ name: 'EarR inner', x: 0, y: 0, verts: [straight(18, 6, 5), straight(40, -94, 8), straight(-40, -24, 5)], paints: innerPaints() }), earR.id);

  // head shape
  const headShape = pathShape({
    name: 'Head shape', x: 0, y: 0,
    verts: blob(144, 120, 8, { mods: { 3: { sx: 1.09, dy: 4 }, 5: { sx: 1.09, dy: 4 }, 4: { sy: 0.98 }, 0: { sy: 0.98 } } }),
    paints: [fill(lin({ startX: 0, startY: -132, endX: 0, endY: 126, stops: [{ position: 0, color: C.furTop }, { position: 0.5, color: C.furMid }, { position: 1, color: C.furLow }] }))],
  });
  add(doc, headShape, head.id);

  // forehead highlight
  const brow = ellipse({ name: 'Forehead light', x: -44, y: -66, w: 132, h: 58, rotation: -0.3, paints: [fill(rad({ startX: 0, startY: 0, endX: 0, endY: 66, stops: [{ position: 0, color: '#ffffff33' }, { position: 1, color: '#ffffff00' }] }))] });
  add(doc, brow, head.id);

  // muzzle patch
  const muzzle = pathShape({
    name: 'Muzzle', x: 0, y: 48,
    verts: blob(62, 43, 8, { mods: { 0: { sy: 0.82 }, 1: { sx: 1.04 }, 7: { sx: 1.04 }, 3: { sx: 1.03 }, 5: { sx: 1.03 }, 4: { sy: 1.01 } } }),
    paints: [fill(lin({ startX: 0, startY: -42, endX: 0, endY: 44, stops: [{ position: 0, color: C.creamTop }, { position: 0.65, color: '#ffe9cc' }, { position: 1, color: '#ffdcb0' }] }))],
  });
  add(doc, muzzle, head.id);

  // mouth (two-arc "w") + philtrum
  const ink = S.createSource('solid', { color: C.ink });
  const mouth = pathShape({
    name: 'Mouth', x: 0, y: 0, closed: false,
    verts: [straight(-30, 54), mirrored(-13, 68, 0, 11), straight(0, 56), mirrored(13, 68, 0, 11), straight(30, 54)],
    paints: [stroke(ink, 5)],
  });
  add(doc, mouth, head.id);
  const philtrum = pathShape({ name: 'Philtrum', x: 0, y: 0, closed: false, verts: [straight(0, 38), straight(0, 56)], paints: [stroke(S.createSource('solid', { color: C.ink }), 5)] });
  add(doc, philtrum, head.id);

  // nose
  const nose = pathShape({
    name: 'Nose', x: 0, y: 25,
    verts: blob(21, 15, 6, { phase: -Math.PI / 2, k: 0.5, mods: { 3: { sx: 0.32 }, 2: { sx: 0.86 }, 4: { sx: 0.86 }, 0: { sy: 0.72 } } }),
    paints: [fill(lin({ startX: 0, startY: -14, endX: 0, endY: 14, stops: [{ position: 0, color: '#43264b' }, { position: 1, color: '#1c0f22' }] }))],
  });
  add(doc, nose, head.id);

  // eyes (group so a blink is one scaleY track)
  const eyes = group('Eyes', 0, -8, 0);
  add(doc, eyes, head.id);
  const eyePaints = () => [fill(lin({ startX: 0, startY: -26, endX: 0, endY: 26, stops: [{ position: 0, color: C.eyeTop }, { position: 0.6, color: '#201327' }, { position: 1, color: C.eyeLow }] }))];
  const eyeL = ellipse({ name: 'EyeL', x: -60, y: 0, w: 44, h: 54, paints: eyePaints() });
  const eyeR = ellipse({ name: 'EyeR', x: 60, y: 0, w: 44, h: 54, paints: eyePaints() });
  add(doc, eyeL, eyes.id); add(doc, eyeR, eyes.id);
  const white = S.createSource('solid', { color: '#ffffff' });
  const glints = [
    ellipse({ name: 'GlintL1', x: -69, y: -11, w: 16, h: 17, paints: [fill(S.createSource('solid', { color: '#ffffff' }))] }),
    ellipse({ name: 'GlintL2', x: -49, y: 12, w: 7, h: 7, paints: [fill(S.createSource('solid', { color: '#ffffffcc' }))] }),
    ellipse({ name: 'GlintR1', x: 51, y: -11, w: 16, h: 17, paints: [fill(S.createSource('solid', { color: '#ffffff' }))] }),
    ellipse({ name: 'GlintR2', x: 71, y: 12, w: 7, h: 7, paints: [fill(S.createSource('solid', { color: '#ffffffcc' }))] }),
  ];
  for (const g of glints) add(doc, g, eyes.id);
  void white;

  // ---------------------------------------------------------------- IDLE (120 f loop)
  track(idle, body.id, 'x', [[0, 400], [120, 400]]);
  track(idle, body.id, 'y', [[0, 556, 'cubic', EI], [30, 552.5, 'cubic', EI], [60, 556, 'cubic', EI], [90, 552.5, 'cubic', EI], [120, 556]]);
  track(idle, body.id, 'scaleY', [[0, 1, 'cubic', EI], [30, 1.03, 'cubic', EI], [60, 1, 'cubic', EI], [90, 1.03, 'cubic', EI], [120, 1]]);
  track(idle, body.id, 'scaleX', [[0, 1, 'cubic', EI], [30, 0.985, 'cubic', EI], [60, 1, 'cubic', EI], [90, 0.985, 'cubic', EI], [120, 1]]);

  track(idle, head.id, 'x', [[0, 400], [120, 400]]);
  track(idle, head.id, 'y', [[0, 318, 'cubic', EI], [30, 315, 'cubic', EI], [60, 318, 'cubic', EI], [90, 315, 'cubic', EI], [120, 318]]);
  track(idle, head.id, 'rotation', [[0, -0.035, 'cubic', EI], [40, 0.032, 'cubic', EI], [80, -0.02, 'cubic', EI], [120, -0.035]]);

  track(idle, tail.id, 'rotation', [[0, 0.2, 'cubic', EI], [60, -0.16, 'cubic', EI], [120, 0.2]]);

  // ear twitches: left around frame 12, right around frame 66 (elastic overshoot + settle)
  track(idle, earL.id, 'rotation', [[0, 0, 'cubic', EASE], [10, 0.02, 'elastic', { easingValue: 'easeOut', amplitude: 0.5, period: 0.42 }], [30, 0], [120, 0]]);
  track(idle, earR.id, 'rotation', [[0, 0, 'cubic', EASE], [64, 0.02, 'elastic', { easingValue: 'easeOut', amplitude: 0.5, period: 0.42 }], [84, 0], [120, 0]]);

  // blink around frame 88
  track(idle, eyes.id, 'scaleY', [[0, 1, 'cubic', EASE], [86, 1, 'cubic', SOFT_IN], [91, 0.07, 'cubic', EO], [97, 1], [120, 1]]);
  track(idle, eyes.id, 'scaleX', [[0, 1, 'cubic', EASE], [86, 1, 'cubic', SOFT_IN], [91, 1.08, 'cubic', EO], [97, 1], [120, 1]]);

  track(idle, armL.id, 'rotation', [[0, 0.3, 'cubic', EI], [30, 0.38, 'cubic', EI], [60, 0.3, 'cubic', EI], [90, 0.38, 'cubic', EI], [120, 0.3]]);
  track(idle, armR.id, 'rotation', [[0, -0.3, 'cubic', EI], [30, -0.38, 'cubic', EI], [60, -0.3, 'cubic', EI], [90, -0.38, 'cubic', EI], [120, -0.3]]);

  track(idle, shadow.id, 'scaleX', [[0, 1, 'cubic', EI], [30, 1.05, 'cubic', EI], [60, 1, 'cubic', EI], [90, 1.05, 'cubic', EI], [120, 1]]);
  track(idle, shadow.id, 'opacity', [[0, 1, 'cubic', EI], [30, 0.86, 'cubic', EI], [60, 1, 'cubic', EI], [90, 0.86, 'cubic', EI], [120, 1]]);

  bubbleNodes.forEach((b, i) => {
    const y0 = b.y; const amp = 10 + i * 3; const a = i * 17;
    track(idle, b.id, 'y', [[0, y0, 'cubic', EI], [a + 40, y0 - amp, 'cubic', EI], [a + 82, y0 + amp * 0.4, 'cubic', EI], [120, y0]]);
    track(idle, b.id, 'x', [[0, b.x, 'cubic', EI], [a + 46, b.x + 6, 'cubic', EI], [120, b.x]]);
  });
  // tail follow-through: the skinned tail bends through the bone chain (the shape's own rotation no longer
  // applies once it is skinned — the skin's world geometry comes from the tendons)
  track(idle, tailMid.id, 'rotation', [[0, 0.04, 'cubic', EI], [30, 0.09, 'cubic', EI], [60, -0.06, 'cubic', EI], [90, 0.02, 'cubic', EI], [120, 0.04]]);
  track(idle, tailTip.id, 'rotation', [[0, -0.05, 'cubic', EI], [30, 0.1, 'cubic', EI], [60, -0.09, 'cubic', EI], [90, 0.03, 'cubic', EI], [120, -0.05]]);

  // ---------------------------------------------------------------- WAVE (90 f one-shot)
  const EL = (amp = 0.42, period = 0.5) => ({ easingValue: 'easeOut', amplitude: amp, period });
  track(wave, armR.id, 'rotation', [
    [0, -0.3, 'cubic', EI],
    [20, -2.15, 'elastic', EL(0.38, 0.55)],
    [30, -1.9, 'cubic', EI],
    [40, -2.45, 'cubic', EI],
    [50, -1.9, 'cubic', EI],
    [60, -2.45, 'cubic', EI],
    [70, -1.9, 'cubic', EI],
    [82, -0.3, 'cubic', EI],
    [90, -0.3],
  ]);
  track(wave, armR.id, 'scaleY', [[0, 1, 'cubic', EI], [20, 1.06], [82, 1], [90, 1]]);
  track(wave, armL.id, 'rotation', [[0, 0.3, 'cubic', EI], [24, 0.44, 'cubic', EI], [60, 0.38, 'cubic', EI], [90, 0.3]]);
  track(wave, head.id, 'rotation', [[0, -0.035, 'cubic', EI], [22, 0.085, 'cubic', EI], [66, 0.05, 'cubic', EI], [90, -0.035]]);
  track(wave, head.id, 'y', [[0, 318, 'cubic', EI], [22, 310, 'cubic', EI], [62, 312, 'cubic', EI], [90, 318]]);
  track(wave, head.id, 'x', [[0, 400, 'cubic', EI], [24, 408, 'cubic', EI], [70, 404, 'cubic', EI], [90, 400]]);
  track(wave, body.id, 'rotation', [[0, 0, 'cubic', EI], [24, 0.045, 'cubic', EI], [66, 0.03, 'cubic', EI], [90, 0]]);
  track(wave, body.id, 'y', [[0, 556, 'cubic', EI], [22, 550, 'cubic', EI], [90, 556]]);
  track(wave, body.id, 'scaleY', [[0, 1, 'cubic', EI], [22, 1.04, 'cubic', EI], [90, 1]]);
  track(wave, tail.id, 'rotation', [[0, 0.2, 'cubic', EI], [16, -0.22, 'cubic', EI], [32, 0.24, 'cubic', EI], [48, -0.22, 'cubic', EI], [64, 0.24, 'cubic', EI], [90, 0.06]]);
  // the wag whips the tail chain with a lagging follow-through
  track(wave, tailMid.id, 'rotation', [[0, 0.04, 'cubic', EI], [22, -0.12, 'cubic', EI], [38, 0.14, 'cubic', EI], [54, -0.14, 'cubic', EI], [70, 0.12, 'cubic', EI], [90, 0.04]]);
  track(wave, tailTip.id, 'rotation', [[0, -0.05, 'cubic', EI], [12, -0.1, 'cubic', EI], [28, 0.17, 'cubic', EI], [44, -0.19, 'cubic', EI], [60, 0.19, 'cubic', EI], [76, -0.12, 'cubic', EI], [90, -0.05]]);
  track(wave, earL.id, 'rotation', [[0, 0, 'cubic', EASE], [16, 0.16, 'cubic', EASE], [70, 0.12, 'cubic', EI], [90, 0]]);
  track(wave, earR.id, 'rotation', [[0, 0, 'cubic', EASE], [16, -0.16, 'cubic', EASE], [70, -0.12, 'cubic', EI], [90, 0]]);
  // happy squint: eyes flatten, glints stay (they squash with the group)
  track(wave, eyes.id, 'scaleY', [[0, 1, 'cubic', EI], [18, 0.5, 'cubic', EI], [70, 0.52, 'cubic', EI], [88, 1], [90, 1]]);
  track(wave, eyes.id, 'scaleX', [[0, 1, 'cubic', EI], [18, 1.06, 'cubic', EI], [70, 1.06, 'cubic', EI], [88, 1], [90, 1]]);
  track(wave, shadow.id, 'scaleX', [[0, 1, 'cubic', EI], [22, 1.04, 'cubic', EI], [90, 1]]);
  track(wave, armR.id, 'y', [[0, 486], [20, 478, 'cubic', EO], [82, 486], [90, 486]]);

  return doc;
}

export const KIKO = {
  artboard: { width: 800, height: 800 },
  animations: ['Idle', 'Wave'],
};

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const doc = buildKiko();
  const json = JSON.stringify(doc, null, 1);
  const targets = [join(root, 'public', 'v2-kiko.json')];
  if (existsSync(join(root, 'dist'))) targets.push(join(root, 'dist', 'v2-kiko.json'));
  for (const t of targets) writeFileSync(t, json, 'utf8');
  const shapes = Object.values(doc.nodes).filter((n) => n.type === 'shape').length;
  const groups = Object.values(doc.nodes).filter((n) => n.type === 'node').length;
  console.log(`Kiko: ${shapes} shapes, ${groups} groups, animations: ${doc.animations.map((a) => `${a.name}(${a.duration}f, ${a.tracks.length} tracks)`).join(', ')} -> ${targets.join(', ')}`);
}
