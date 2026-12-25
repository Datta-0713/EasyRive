/**
 * Builds "Dipanjan" as a rigged, fully-vector Rive-style character from the supplied sheet.
 *
 * Style: one illustration language for the whole figure — bold warm-ink outlines, flat cells, a few
 * highlights — drawn from the sheet's turnaround: big dark curly hair, beard, headphones around the
 * neck, oversized orange hoodie with magenta lining/cuffs/hem, black tee, charcoal cargo pants, lime
 * sneakers. Nothing is pasted from the raster sheet; every part is a vector layer parented to a bone.
 *
 * - Skeleton: 19 bones (Hip → Spine → Chest → Neck → Head, two arm chains, two leg chains, plus HairL /
 *   HairR secondary bones).
 * - Expressions: neutral eyes/brows/mouth vs. happy (closed-arc eyes, open laugh) on the Head bone,
 *   swapped with short opacity pops.
 * - Animations: Idle (loop), Wave, Walk (marching in place), Jump.
 * - State machine: click the character to wave (pointerDown); triggers wave / walk / jump; onComplete → Idle.
 * - View model "Character": hoodieColor is bound to the hoodie, hood, sleeves and their highlights.
 *
 * Design space: hip pivot at (0,0), +y down, hair top ≈ -178, soles ≈ +172.
 * Artboard: 640×360, hip at (320, 196), design → px scale 0.86 (see rea/lib/puppet-art.mjs).
 *
 * Output: public/demo/dipanjan-puppet.json   (editor: /editor?project=/demo/dipanjan-puppet.json)
 *         public/demo/dipanjan-puppet.html   (exported player, same runtime as Export → Player)
 * Run:    node rea/build-puppet.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createAnimation, createBone, createInitialProject, createShape, normalizeProject, validateProject, checkTracksSample,
} from '../src/editor/model.js';
import { buildPlayerHtml } from '../src/editor/player.js';
import { S, AX, AY, dx, dy, sl, C, smooth, curve, blob, shift, mirrorX, pathLayer, shapeLayer } from './lib/puppet-art.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

const OUT = 2.6;   // main ink outline (design units)
const OUT2 = 2.1;  // detail outline

/* ---------- painting list: back → front. Each entry {layer, to} where `to` is the target array ---------- */
const paint = []; // world-level painted later
const parts = []; // bone-parented layers, recorded in painting order
const add = (layer) => parts.push(layer);

/* ---------- skeleton ---------- */
const bone = (id, name, lx, ly, len, rot, parentId) => createBone(sl(lx), sl(ly), sl(len), rot, { id, name, parentId: parentId || null, fill: '#8b5cf6' });
const B = {
  hip: createBone(dx(0), dy(0), sl(18), 0, { id: 'b-hip', name: 'Hip', fill: '#8b5cf6' }),
  spine: bone('b-spine', 'Spine', 0, -8, 18, 0, 'b-hip'),
  chest: bone('b-chest', 'Chest', 0, -18, 34, 0, 'b-spine'),
  neck: bone('b-neck', 'Neck', 0, -36, 12, 0, 'b-chest'),
  head: bone('b-head', 'Head', 0, -10, 32, 0, 'b-neck'),
  hairL: bone('b-hairl', 'Hair L', -34, -56, 24, 160, 'b-head'),
  hairR: bone('b-hairr', 'Hair R', 34, -56, 24, 20, 'b-head'),
  armLU: bone('b-armlu', 'Arm L · upper', -42, -26, 48, 102, 'b-chest'),
  armLF: bone('b-armlf', 'Arm L · fore', 48, 0, 46, 0, 'b-armlu'),
  handL: bone('b-handl', 'Hand L', 46, 0, 12, 0, 'b-armlf'),
  armRU: bone('b-armru', 'Arm R · upper', 42, -26, 48, 78, 'b-chest'),
  armRF: bone('b-armrf', 'Arm R · fore', 48, 0, 46, 0, 'b-armru'),
  handR: bone('b-handr', 'Hand R', 46, 0, 12, 0, 'b-armrf'),
  thighL: bone('b-thighl', 'Thigh L', -19, 10, 60, 90, 'b-hip'),
  shinL: bone('b-shinl', 'Shin L', 60, 0, 58, 0, 'b-thighl'),
  footL: bone('b-footl', 'Foot L', 58, 0, 26, 90, 'b-shinl'),
  thighR: bone('b-thighr', 'Thigh R', 19, 10, 60, 90, 'b-hip'),
  shinR: bone('b-shinr', 'Shin R', 60, 0, 58, 0, 'b-thighr'),
  footR: bone('b-footr', 'Foot R', 58, 0, 26, -90, 'b-shinr'),
};
const BONE_IDS = Object.values(B).map((b) => b.id);

/* ---------- helpers ---------- */
const P = (id, name, parentId, pts, opts) => add(pathLayer(id, name, parentId, pts, opts));
const Sh = (id, name, kind, parentId, lx, ly, w, h, fill, extra = {}) => add(shapeLayer(createShape, id, name, kind, parentId, lx, ly, w, h, fill, extra));
/** Add a layer wearing the hoodie colour binding (fill driven by view-model prop hoodieColor). */
const hoodieLayers = [];
function hoodie(id, name, kind, parentId, lx, ly, w, h, fill, extra = {}) { Sh(id, name, kind, parentId, lx, ly, w, h, fill, extra); hoodieLayers.push(id); }

/* =========================================================================================
 * 1. GROUND SHADOW (static, world layer)
 * ======================================================================================= */
const shadow = createShape('ellipse', dx(0), dy(172), sl(176), sl(15), C.ink, { id: 'p-shadow', name: 'Ground shadow', opacity: 0.18 });

/* =========================================================================================
 * 2. LEGS — baggy cargo pants + lime sneakers (painted back → front: thighs, shins, shoes, pelvis)
 * ======================================================================================= */
for (const side of ['L', 'R']) {
  const thigh = `b-thigh${side.toLowerCase()}`; const shin = `b-shin${side.toLowerCase()}`; const foot = `b-foot${side.toLowerCase()}`;
  const outer = side === 'R' ? -1 : 1; // lateral side in thigh/shin local y (local +y points to the viewer's left)
  // thigh: baggy leg, flare at the knee
  Sh(`p-thigh-${side}`, `Cargo · thigh ${side}`, 'rect', thigh, 29, 0, 63, 47, C.pants, { radius: 17, stroke: C.ink, sw: OUT });
  // cargo pocket on the outer thigh + flap seam
  Sh(`p-cargo-${side}`, `Cargo pocket ${side}`, 'rect', thigh, 35, outer * 14, 24, 24, C.pantsLight, { radius: 6, stroke: C.ink, sw: OUT2 });
  P(`p-cargo-seam-${side}`, `Cargo seam ${side}`, thigh, curve([[23.5, outer * 4], [24.6, outer * 14], [25.2, outer * 24]], 4), { stroke: C.ink, sw: OUT2, closed: false });
  // shin: still baggy, darker hem band at the ankle
  Sh(`p-shin-${side}`, `Cargo · shin ${side}`, 'rect', shin, 28, 0, 62, 46, C.pants, { radius: 16, stroke: C.ink, sw: OUT });
  Sh(`p-hem-${side}`, `Cargo hem ${side}`, 'rect', shin, 51, 0, 12, 44, C.pantsShade, { radius: 5, stroke: C.ink, sw: OUT2 });
}

/**
 * Sneaker on the foot bone. `m` maps a "toe points right, y down" coordinate to the bone's local space:
 * right foot (world 0°) → (x, y); left foot (world 180°) → (−x, −y) so the left sneaker points left and
 * still sits upright under its ankle.
 */
function sneaker(side) {
  const id = side.toLowerCase(); const foot = `b-foot${id}`; const m = side === 'R' ? (x, y) => [x, y] : (x, y) => [-x, -y];
  const at = (x, y, w, h, fill, extra = {}) => { const [lx, ly] = m(x, y); Sh(`p-shoe-${side}-${extra.key}`, extra.name, extra.kind || 'rect', foot, lx, ly, w, h, fill, extra); };
  // upper
  at(9.5, 19, 45, 34, C.lime, { key: 'upper', name: `Sneaker upper ${side}`, radius: 15, stroke: C.ink, sw: OUT });
  // toe cap
  at(23.5, 26.5, 19, 17, C.sole, { key: 'toe', name: `Toe cap ${side}`, kind: 'ellipse', stroke: C.ink, sw: OUT2 });
  // laces: two short strokes across the upper
  const lace = (x, name) => { const pts = [[x, 6], [x + 2, 13], [x + 1, 19]].map(([px, py]) => m(px, py)); P(`p-shoe-${side}-${name}`, `Laces ${side}`, foot, curve(pts, 6), { stroke: C.ink, sw: 2.2, closed: false }); };
  lace(1, 'lace1'); lace(7, 'lace2');
  // sole
  at(9.5, 38.5, 47, 9.5, C.sole, { key: 'sole', name: `Sole ${side}`, radius: 4.7, stroke: C.ink, sw: OUT });
}
sneaker('L'); sneaker('R');

// pelvis block bridges the two legs (over the thigh tops)
Sh('p-pelvis', 'Cargo · pelvis', 'rect', 'b-hip', 0, 10, 88, 36, C.pants, { radius: 13, stroke: C.ink, sw: OUT });

/* =========================================================================================
 * 3. TORSO — hood, oversized hoodie, tee, pockets, hem, strings, headphones (all on the Chest bone)
 *    abs design y → chest-local y = abs y + 26
 * ======================================================================================= */
// hood rolled behind the neck: outer shell + shadowed lining
Sh('p-hood', 'Hood', 'rect', 'b-chest', 0, -40, 92, 46, C.orangeShade, { radius: 22, stroke: C.ink, sw: OUT });
Sh('p-hood-lining', 'Hood lining', 'rect', 'b-chest', 0, -43, 64, 26, C.liningDark, { radius: 13, stroke: C.ink, sw: OUT2 });
// hoodie body
hoodie('p-hoodie', 'Hoodie body', 'rect', 'b-chest', 0, 11, 112, 94, C.orange, { radius: 30, stroke: C.ink, sw: OUT });
// soft highlight along the left shoulder
hoodie('p-hoodie-hi', 'Hoodie highlight', 'rect', 'b-chest', -36, -14, 12, 32, C.orangeLight, { radius: 6, rotation: 12 });
// ribbed magenta hem
Sh('p-hem', 'Hoodie hem', 'rect', 'b-chest', 0, 50, 104, 15, C.lining, { radius: 7, stroke: C.ink, sw: OUT });
// black tee showing through the open zip
const teeAbs = [[-17, -65], [17, -65], [13, -32], [9, 12], [0, 19], [-9, 12], [-13, -32]];
P('p-tee', 'Tee', 'b-chest', shift(smooth(teeAbs, 8), 0, 26), { fill: C.tee, stroke: C.ink, sw: OUT });
// chest zip pockets
Sh('p-pocket-l', 'Chest zip L', 'rect', 'b-chest', -31, 8, 21, 6.5, C.orangeShade, { radius: 3.2, rotation: 8, stroke: C.ink, sw: OUT2 });
Sh('p-pocket-r', 'Chest zip R', 'rect', 'b-chest', 31, 8, 21, 6.5, C.orangeShade, { radius: 3.2, rotation: -8, stroke: C.ink, sw: OUT2 });
// slanted lower pockets with magenta welts
Sh('p-welt-l', 'Pocket welt L', 'rect', 'b-chest', -32, 38, 26, 8, C.lining, { radius: 4, rotation: 24, stroke: C.ink, sw: OUT2 });
Sh('p-welt-r', 'Pocket welt R', 'rect', 'b-chest', 32, 38, 26, 8, C.lining, { radius: 4, rotation: -24, stroke: C.ink, sw: OUT2 });
// drawstrings
for (const s of [-1, 1]) {
  P(`p-string-${s < 0 ? 'l' : 'r'}`, `Hoodie string ${s < 0 ? 'L' : 'R'}`, 'b-chest', curve([[s * 7, -37], [s * 8.5, -24], [s * 9.5, -9]], 8), { stroke: C.cream, sw: 2.8, closed: false });
}
// headphones resting around the neck: band (ink underlay + cream stroke) + two cups with purple accents
P('p-ph-band-ink', 'Headphones band outline', 'b-chest', curve([[-22, -22], [-11, -12], [0, -9], [11, -12], [22, -22]], 8), { stroke: C.ink, sw: 8.5, closed: false });
P('p-ph-band', 'Headphones band', 'b-chest', curve([[-22, -22], [-11, -12], [0, -9], [11, -12], [22, -22]], 8), { stroke: C.cream, sw: 4.6, closed: false });
for (const s of [-1, 1]) {
  const sd = s < 0 ? 'l' : 'r';
  Sh(`p-ph-cup-${sd}`, `Headphone cup ${sd.toUpperCase()}`, 'rect', 'b-chest', s * 21, -20, 19, 24, C.cream, { radius: 9, stroke: C.ink, sw: OUT });
  Sh(`p-ph-pad-${sd}`, `Headphone pad ${sd.toUpperCase()}`, 'ellipse', 'b-chest', s * 20, -20, 9, 13, C.purple, { stroke: C.ink, sw: OUT2 });
}

/* =========================================================================================
 * 4. ARMS — sleeves on the upper-arm bones, fore-sleeves + cuffs on the forearm bones, hands on hand bones
 * ======================================================================================= */
for (const side of ['L', 'R']) {
  const id = side.toLowerCase(); const inner = side === 'R' ? -1 : 1; // side of the thumb facing the body
  const upper = `b-arm${id}u`; const fore = `b-arm${id}f`; const hand = `b-hand${id}`;
  hoodie(`p-sleeve-${side}-u`, `Sleeve ${side} · upper`, 'rect', upper, 25, 0, 56, 32, C.orange, { radius: 15, stroke: C.ink, sw: OUT });
  hoodie(`p-sleeve-${side}-f`, `Sleeve ${side} · fore`, 'rect', fore, 22, 0, 50, 29, C.orange, { radius: 13, stroke: C.ink, sw: OUT });
  // cuff band
  Sh(`p-cuff-${side}`, `Cuff ${side}`, 'rect', fore, 42, 0, 12, 26, C.lining, { radius: 6, stroke: C.ink, sw: OUT2 });
  // mitten hand + thumb
  Sh(`p-thumb-${side}`, `Thumb ${side}`, 'ellipse', hand, 2, inner * 11, 10, 13, C.skin, { stroke: C.ink, sw: OUT2 });
  Sh(`p-hand-${side}`, `Palm ${side}`, 'rect', hand, 8, 0, 20, 25, C.skin, { radius: 10, stroke: C.ink, sw: OUT });
}

/* =========================================================================================
 * 5. HEAD — back hair, face, beard, features, front curls (all on the Head bone;
 *    head pivot = design (0,-72), so head-local = abs + (0, 72))
 * ======================================================================================= */
const HY = 72; // abs → head-local offset

/* ----- 5a. hair back + side hair chunks (secondary bones) + ears ----- */
// big cloud of hair behind the face
P('p-hair-back', 'Hair · back', 'b-head', blob(0, -140 + HY, 51, 44, { amp: 0.075, k: 9, phase: 0.4, amp2: 0.035, k2: 5, phase2: 2.1 }), { fill: C.hair, stroke: C.ink, sw: OUT });
// side chunks (on HairL / HairR bones; pivots at abs (∓34,-128))
P('p-hair-side-l', 'Hair · side L', 'b-hairl', shift(blob(-35, -126, 17, 23, { n: 48, amp: 0.1, k: 5, phase: 1.0, amp2: 0.05, k2: 3, phase2: 0.3 }), 34, 128), { fill: C.hair, stroke: C.ink, sw: OUT2 });
P('p-hair-side-r', 'Hair · side R', 'b-hairr', shift(blob(35, -126, 17, 23, { n: 48, amp: 0.1, k: 5, phase: 2.0, amp2: 0.05, k2: 3, phase2: 1.3 }), -34, 128), { fill: C.hair, stroke: C.ink, sw: OUT2 });
// warm highlight curls on the side chunks
P('p-hair-side-l-hi', 'Hair highlight L', 'b-hairl', shift(curve([[-44, -134], [-40, -142], [-33, -143], [-30, -138]], 6), 34, 128), { stroke: C.hairHi, sw: 2.6, closed: false });
P('p-hair-side-r-hi', 'Hair highlight R', 'b-hairr', shift(curve([[44, -134], [40, -142], [33, -143], [30, -138]], 6), -34, 128), { stroke: C.hairHi, sw: 2.6, closed: false });
// ears peeking below the hair
for (const s of [-1, 1]) {
  P(`p-ear-${s < 0 ? 'l' : 'r'}`, `Ear ${s < 0 ? 'L' : 'R'}`, 'b-head', blob(s * 25, -111 + HY, 5.5, 8.5, { n: 28, amp: 0.02, k: 3 }), { fill: C.skin, stroke: C.ink, sw: OUT2 });
}

/* ----- 5b. face ----- */
const faceAbs = [
  [0, -148], [12, -146], [20, -138], [24, -124], [24.5, -110], [22, -96], [15, -84], [7, -78], [0, -76],
  [-7, -78], [-15, -84], [-22, -96], [-24.5, -110], [-24, -124], [-20, -138], [-12, -146],
];
P('p-face', 'Face', 'b-head', shift(smooth(faceAbs, 10), 0, HY), { fill: C.skin, stroke: C.ink, sw: OUT });
// warm shadow under the fringe
P('p-face-shade', 'Face · fringe shadow', 'b-head', shift(smooth([[-21, -136], [-10, -143], [4, -143], [18, -137], [11, -134], [-2, -137], [-13, -134]], 8), 0, HY), { fill: C.skinShade, stroke: 'none' });

/* ----- 5c. beard, moustache, mouth ----- */
const beardAbs = [
  [-25, -106], [-24.5, -93], [-20, -84], [-13, -77], [-6, -73], [0, -71.5], [6, -73], [13, -77], [20, -84], [24.5, -93], [25, -106],
  [21, -103], [15, -99], [8, -96.5], [0, -96], [-8, -96.5], [-15, -99], [-21, -103],
];
P('p-beard', 'Beard', 'b-head', shift(smooth(beardAbs, 8), 0, HY), { fill: C.beard, stroke: C.ink, sw: OUT2 });
// beard highlights: two short warm strokes on the jaw
P('p-beard-hi', 'Beard highlight', 'b-head', shift(curve([[-15, -92], [-12, -87], [-8, -84]], 6), 0, HY), { stroke: C.hairHi, sw: 2.2, closed: false });
// moustache (two lobes meeting under the nose)
P('p-stache-l', 'Moustache L', 'b-head', shift(curve([[-1.5, -97.5], [-6, -99.5], [-11, -97.5], [-13.5, -94.5]], 6), 0, HY), { stroke: C.beard, sw: 6.2, closed: false });
P('p-stache-r', 'Moustache R', 'b-head', shift(curve([[1.5, -97.5], [6, -99.5], [11, -97.5], [13.5, -94.5]], 6), 0, HY), { stroke: C.beard, sw: 6.2, closed: false });

/* ----- 5d. nose ----- */
P('p-nose', 'Nose', 'b-head', shift(curve([[-4.5, -99], [-3.2, -93.5], [0, -91.8], [3.2, -93.5], [4.5, -99]], 6), 0, HY), { stroke: C.ink, sw: 2.4, closed: false });
P('p-nose-hi', 'Nose highlight', 'b-head', shift(curve([[-0.5, -104], [-1.2, -99]], 4), 0, HY), { stroke: C.skinLight, sw: 2.4, closed: false });

/* ----- 5e. NEUTRAL expression group (eyes, brows, closed smile) ----- */
P('p-e-neutral', 'Eyes · neutral', 'b-head', blob(-10.5, -113 + HY, 3.3, 4.3, { n: 24, amp: 0, k: 1 }), { fill: C.ink, stroke: 'none', key: 'eye-l' });
P('p-e-neutral-r', 'Eyes · neutral R', 'b-head', blob(10.5, -113 + HY, 3.3, 4.3, { n: 24, amp: 0, k: 1 }), { fill: C.ink, stroke: 'none', key: 'eye-r' });
Sh('p-e-glint-l', 'Eye glint L', 'ellipse', 'b-head', -11.5, -114.8, 2.4, 2.4, '#FFFFFF');
Sh('p-e-glint-r', 'Eye glint R', 'ellipse', 'b-head', 9.5, -114.8, 2.4, 2.4, '#FFFFFF');
P('p-brow-l', 'Brow L', 'b-head', shift(curve([[-16.5, -121.5], [-11, -124], [-4.5, -122.8]], 6), 0, HY), { stroke: C.hair, sw: 3.8, closed: false });
P('p-brow-r', 'Brow R', 'b-head', shift(curve([[16.5, -121.5], [11, -124], [4.5, -122.8]], 6), 0, HY), { stroke: C.hair, sw: 3.8, closed: false });
// closed smile: lip shape + smile line
Sh('p-mouth', 'Mouth · neutral', 'rect', 'b-head', 0, -87.5, 12, 4, C.skinShade, { radius: 2, stroke: C.ink, sw: 1.8 });

/* ----- 5f. HAPPY expression group (closed-arc eyes, raised brows, open laugh) ----- */
// happy eyes: upward arcs with a tiny lash flick
P('p-e-happy-l', 'Eyes · happy L', 'b-head', shift(curve([[-15.5, -111.5], [-12, -116.5], [-8, -118.2], [-4.5, -115.5], [-3.5, -112.5]], 6), 0, HY), { stroke: C.ink, sw: 3.0, closed: false });
P('p-e-happy-r', 'Eyes · happy R', 'b-head', shift(curve([[15.5, -111.5], [12, -116.5], [8, -118.2], [4.5, -115.5], [3.5, -112.5]], 6), 0, HY), { stroke: C.ink, sw: 3.0, closed: false });
P('p-brow-happy-l', 'Brow happy L', 'b-head', shift(curve([[-17, -124.5], [-11.5, -128], [-4.5, -126.5]], 6), 0, HY), { stroke: C.hair, sw: 3.8, closed: false });
P('p-brow-happy-r', 'Brow happy R', 'b-head', shift(curve([[17, -124.5], [11.5, -128], [4.5, -126.5]], 6), 0, HY), { stroke: C.hair, sw: 3.8, closed: false });
// open laugh: mouth cavity, teeth, tongue
const laughAbs = [[-11.5, -91.5], [-6, -93.5], [0, -94], [6, -93.5], [11.5, -91.5], [10.5, -85], [5.5, -79.5], [0, -78.5], [-5.5, -79.5], [-10.5, -85]];
P('p-laugh', 'Mouth · laugh', 'b-head', shift(smooth(laughAbs, 8), 0, HY), { fill: C.mouth, stroke: C.ink, sw: OUT2 });
Sh('p-teeth', 'Teeth', 'rect', 'b-head', 0, -90.6, 15, 4.6, C.teeth, { radius: 2 });
Sh('p-tongue', 'Tongue', 'ellipse', 'b-head', 0, -83.2, 9, 5.5, C.tongue);
const NEG_EXPR = ['p-e-neutral', 'p-e-neutral-r', 'p-e-glint-l', 'p-e-glint-r', 'p-brow-l', 'p-brow-r', 'p-mouth'];
const POS_EXPR_EXTRA = ['p-e-happy-l', 'p-e-happy-r', 'p-brow-happy-l', 'p-brow-happy-r', 'p-laugh', 'p-teeth', 'p-tongue'];

/* ----- 5g. front hair: fringe, forehead curl, top highlights ----- */
P('p-hair-fringe', 'Hair · fringe', 'b-head', blob(0, -152 + HY, 41, 21, { amp: 0.07, k: 6, phase: 0.9, amp2: 0.035, k2: 4, phase2: 0.4 }), { fill: C.hair, stroke: C.ink, sw: OUT });
// a loose curl falling over the forehead
P('p-hair-curl', 'Hair · forehead curl', 'b-head', blob(-7, -136 + HY, 14, 9, { n: 40, amp: 0.08, k: 4, phase: 0.6, amp2: 0.03, k2: 3, phase2: 1.1 }), { fill: C.hair, stroke: C.ink, sw: OUT2 });
// warm strand highlights on the crown
P('p-hair-hi-1', 'Hair highlight crown A', 'b-head', shift(curve([[-30, -160], [-19, -169], [-5, -171], [4, -167]], 8), 0, HY), { stroke: C.hairHi, sw: 3.2, closed: false });
P('p-hair-hi-2', 'Hair highlight crown B', 'b-head', shift(curve([[10, -166], [19, -164], [27, -157]], 8), 0, HY), { stroke: C.hairHi, sw: 2.6, closed: false });
P('p-hair-hi-3', 'Hair highlight curl', 'b-head', shift(curve([[-11, -138], [-6, -141.5], [0, -140]], 6), 0, HY), { stroke: C.hairHi2, sw: 2.4, closed: false });

/* =========================================================================================
 * ASSEMBLE LAYERS — index 0 is topmost (painted last), so the painter list is reversed.
 * Bones go first (top, editor-only); then painted parts back → front.
 * ======================================================================================= */
const layerOrder = [...parts].reverse();
const L = [...Object.values(B), ...layerOrder, shadow];

/* ---------- animations ---------- */
const anims = {};
function anim(id, name, duration) { anims[id] = createAnimation(name, duration, id); return anims[id]; }
function key(animId, layerId, prop, keys) {
  const a = anims[animId];
  if (!a.tracks[layerId]) a.tracks[layerId] = {};
  a.tracks[layerId][prop] = keys.map(([t, value, ease]) => ({ t: Math.round(t * 1000) / 1000, value, ease: ease || 'easeInOut', mode: ease === 'linear' ? 'linear' : 'bezier' }));
}
/** Sample a periodic function at n steps over the whole loop (first and last values equal → cycles cleanly). */
function sampled(fn, n = 16) {
  const keys = [];
  for (let i = 0; i <= n; i += 1) { const t = i / n; keys.push([t, +fn(t).toFixed(3), 'easeInOut']); }
  return keys;
}
const TAU = Math.PI * 2;

const A_IDLE = 'anim-idle'; const A_WAVE = 'anim-wave'; const A_WALK = 'anim-walk'; const A_JUMP = 'anim-jump';
anim(A_IDLE, 'Idle', 3200);
anim(A_WAVE, 'Wave', 2400);
anim(A_WALK, 'Walk', 2000);
anim(A_JUMP, 'Jump', 1200);

/* Expression pops: [t, opacity] keys for the neutral group (on) and the happy-only group (off). */
function expr(animId, happyRanges) {
  // happyRanges: array of [tOn, tOff] — neutral fades out over `pop` just before tOn and back in over `pop` after tOff
  const pop = 0.015;
  const nKeys = [[0, 1, 'linear']]; const pKeys = [[0, 0, 'linear']];
  for (const [on, off] of happyRanges) {
    nKeys.push([on - pop, 1, 'linear'], [on, 0, 'linear'], [off, 0, 'linear'], [off + pop, 1, 'linear']);
    pKeys.push([on - pop, 0, 'linear'], [on, 1, 'linear'], [off, 1, 'linear'], [off + pop, 0, 'linear']);
  }
  nKeys.push([1, nKeys[nKeys.length - 1][1], 'linear']); pKeys.push([1, pKeys[pKeys.length - 1][1], 'linear']);
  return { nKeys, pKeys };
}
function applyExpr(animId, happyRanges) {
  const { nKeys, pKeys } = expr(animId, happyRanges);
  for (const id of [...NEG_EXPR, ...POS_EXPR_EXTRA]) key(animId, id, 'opacity', id.includes('happy') || ['p-laugh', 'p-teeth', 'p-tongue'].includes(id) ? pKeys : nKeys);
}

/* ===== Idle — breathing chest, swaying head, lazy hair sway, weight shift on the hips ===== */
key(A_IDLE, 'b-hip', 'x', [[0, dx(0)], [0.25, dx(0) + 1.8], [0.75, dx(0) - 1.8], [1, dx(0)]]);
key(A_IDLE, 'b-hip', 'y', [[0, dy(0)], [0.5, dy(0) + 1.2], [1, dy(0)]]);
key(A_IDLE, 'b-spine', 'rotation', [[0, -1.2], [0.5, 1.4], [1, -1.2]]);
key(A_IDLE, 'b-chest', 'y', [[0, sl(-18)], [0.5, sl(-20), ], [1, sl(-18)]]);
key(A_IDLE, 'b-chest', 'scaleX', [[0, 1], [0.5, 1.025], [1, 1]]);
key(A_IDLE, 'b-chest', 'scaleY', [[0, 1], [0.5, 1.02], [1, 1]]);
key(A_IDLE, 'b-head', 'rotation', [[0, -3], [0.5, 2.5], [1, -3]]);
key(A_IDLE, 'b-hairl', 'rotation', sampled((t) => 160 + 4 * Math.sin(TAU * t + 0.4), 8));
key(A_IDLE, 'b-hairr', 'rotation', sampled((t) => 20 - 4 * Math.sin(TAU * t + 0.9), 8));
key(A_IDLE, 'b-armlu', 'rotation', sampled((t) => 102 + 2.6 * Math.sin(TAU * t), 8));
key(A_IDLE, 'b-armru', 'rotation', sampled((t) => 78 - 2.6 * Math.sin(TAU * t), 8));
key(A_IDLE, 'b-armlf', 'rotation', [[0, 2], [0.5, 6], [1, 2]]);
key(A_IDLE, 'b-armrf', 'rotation', [[0, -2], [0.5, -6], [1, -2]]);

/* ===== Wave — right upper arm lifts out to the side, forearm points up and swings beside the head;
 *        happy face pops on, hair swings, knees bounce. ===== */
key(A_WAVE, 'b-armru', 'rotation', [[0, 78], [0.16, -24, 'backOut'], [0.80, -24], [0.95, 78], [1, 78]]);
key(A_WAVE, 'b-armrf', 'rotation', [[0, 0, 'linear'], [0.16, -52, 'backOut'], [0.26, -76], [0.36, -30], [0.46, -76], [0.56, -30], [0.66, -76], [0.76, -52], [0.9, 0], [1, 0]]);
key(A_WAVE, 'b-handr', 'rotation', [[0, 0, 'linear'], [0.16, 0], [0.26, -12], [0.36, 12], [0.46, -12], [0.56, 12], [0.66, -12], [0.76, 0], [1, 0]]);
key(A_WAVE, 'b-chest', 'rotation', [[0, 0], [0.18, -4.5, 'easeOut'], [0.80, -4], [0.95, 0], [1, 0]]);
key(A_WAVE, 'b-head', 'rotation', [[0, 0], [0.2, 7, 'backOut'], [0.5, 3.5], [0.8, 7], [0.95, 0], [1, 0]]);
key(A_WAVE, 'b-hairl', 'rotation', [[0, 160, 'linear'], [0.2, 150, 'backOut'], [0.5, 156], [0.8, 150], [0.95, 160], [1, 160]]);
key(A_WAVE, 'b-hairr', 'rotation', [[0, 20, 'linear'], [0.2, 30, 'backOut'], [0.5, 24], [0.8, 30], [0.95, 20], [1, 20]]);
key(A_WAVE, 'b-armlu', 'rotation', [[0, 102], [0.18, 112, 'backOut'], [0.8, 111], [0.95, 102], [1, 102]]);
key(A_WAVE, 'b-armlf', 'rotation', [[0, 0], [0.18, -12], [0.8, -10], [0.95, 0], [1, 0]]);
key(A_WAVE, 'b-thighl', 'rotation', [[0, 90], [0.2, 94], [0.36, 90], [0.52, 94], [0.68, 90], [1, 90]]);
key(A_WAVE, 'b-shinl', 'rotation', [[0, 0], [0.2, -8], [0.36, 0], [0.52, -8], [0.68, 0], [1, 0]]);
key(A_WAVE, 'b-thighr', 'rotation', [[0, 90], [0.28, 94], [0.44, 90], [0.6, 94], [0.76, 90], [1, 90]]);
key(A_WAVE, 'b-shinr', 'rotation', [[0, 0], [0.28, -8], [0.44, 0], [0.6, -8], [0.76, 0], [1, 0]]);
key(A_WAVE, 'b-hip', 'y', sampled((t) => dy(0) + 1.6 * Math.sin(2 * TAU * t), 8));

/* ===== Walk — marching in place: 2 steps per leg per loop, arms counter-swing, chest bobs, hair trails ===== */
const stepPhase = (t, shiftT) => { const x = (t - shiftT) / 0.5; return x - Math.floor(x); };
const liftK = (p) => Math.sin(Math.PI * p) ** 2; // 0 at p=0 and p=1, 1 at p=0.5
function legWalk(side, shiftT) {
  key(A_WALK, `b-thigh${side}`, 'rotation', sampled((t) => 90 + 26 * liftK(stepPhase(t, shiftT))));
  key(A_WALK, `b-shin${side}`, 'rotation', sampled((t) => -54 * liftK(stepPhase(t, shiftT))));
  key(A_WALK, `b-foot${side}`, 'rotation', sampled((t) => (side === 'r' ? -90 : 90) + (side === 'r' ? 22 : -22) * liftK(stepPhase(t, shiftT))));
}
legWalk('l', 0); legWalk('r', 0.25);
key(A_WALK, 'b-armlu', 'rotation', sampled((t) => 102 + 15 * Math.sin(TAU * (t - 0.25))));
key(A_WALK, 'b-armlf', 'rotation', sampled((t) => 18 * Math.sin(TAU * (t - 0.25) + 0.9)));
key(A_WALK, 'b-armru', 'rotation', sampled((t) => 78 - 15 * Math.sin(TAU * (t - 0.25))));
key(A_WALK, 'b-armrf', 'rotation', sampled((t) => -18 * Math.sin(TAU * (t - 0.25) + 0.9)));
key(A_WALK, 'b-chest', 'y', sampled((t) => sl(-18) + 2.4 * Math.sin(2 * TAU * t)));
key(A_WALK, 'b-chest', 'rotation', sampled((t) => 3.2 * Math.sin(TAU * t)));
key(A_WALK, 'b-hip', 'y', sampled((t) => dy(0) + 1.6 * Math.sin(2 * TAU * t + Math.PI)));
key(A_WALK, 'b-head', 'rotation', sampled((t) => -4 * Math.sin(TAU * t)));
key(A_WALK, 'b-hairl', 'rotation', sampled((t) => 160 + 6 * Math.sin(TAU * t - 0.7)));
key(A_WALK, 'b-hairr', 'rotation', sampled((t) => 20 + 6 * Math.sin(TAU * t - 0.7)));

/* ===== Jump — crouch, launch (arms up, legs tucked, happy face), land with a squash, recover ===== */
key(A_JUMP, 'b-hip', 'y', [[0, dy(0)], [0.16, dy(0) + 10], [0.46, dy(0) - 44, 'easeOut'], [0.70, dy(0) + 10, 'easeIn'], [0.86, dy(0), 'easeOut'], [1, dy(0)]]);
key(A_JUMP, 'p-shadow', 'scaleX', [[0, 1], [0.16, 1.07], [0.46, 0.55, 'easeOut'], [0.70, 1.12, 'easeIn'], [0.86, 1], [1, 1]]);
key(A_JUMP, 'p-shadow', 'scaleY', [[0, 1], [0.16, 1.05], [0.46, 0.6, 'easeOut'], [0.70, 1.1, 'easeIn'], [0.86, 1], [1, 1]]);
key(A_JUMP, 'p-shadow', 'opacity', [[0, 0.18, 'linear'], [0.16, 0.24], [0.46, 0.07], [0.70, 0.27], [0.86, 0.18], [1, 0.18]]);
key(A_JUMP, 'b-thighl', 'rotation', [[0, 90], [0.16, 104], [0.36, 118, 'easeOut'], [0.62, 96], [0.70, 90], [1, 90]]);
key(A_JUMP, 'b-shinl', 'rotation', [[0, 0], [0.16, -18], [0.36, -56, 'easeOut'], [0.62, -10], [0.70, 0], [1, 0]]);
key(A_JUMP, 'b-footl', 'rotation', [[0, 90], [0.16, 90], [0.36, 78], [0.62, 90], [1, 90]]);
key(A_JUMP, 'b-thighr', 'rotation', [[0, 90], [0.16, 102], [0.36, 112, 'easeOut'], [0.62, 94], [0.70, 90], [1, 90]]);
key(A_JUMP, 'b-shinr', 'rotation', [[0, 0], [0.16, -16], [0.36, -42, 'easeOut'], [0.62, -6], [0.70, 0], [1, 0]]);
key(A_JUMP, 'b-footr', 'rotation', [[0, -90], [0.16, -90], [0.36, -82], [0.62, -90], [1, -90]]);
key(A_JUMP, 'b-armlu', 'rotation', [[0, 102], [0.16, 128], [0.46, 206, 'easeOut'], [0.70, 98, 'easeIn'], [0.86, 102], [1, 102]]);
key(A_JUMP, 'b-armlf', 'rotation', [[0, 0], [0.16, 18], [0.46, 14], [0.70, -6], [0.86, 0], [1, 0]]);
key(A_JUMP, 'b-armru', 'rotation', [[0, 78], [0.16, 52], [0.46, -26, 'easeOut'], [0.70, 82, 'easeIn'], [0.86, 78], [1, 78]]);
key(A_JUMP, 'b-armrf', 'rotation', [[0, 0], [0.16, -18], [0.46, -14], [0.70, 6], [0.86, 0], [1, 0]]);
key(A_JUMP, 'b-chest', 'rotation', [[0, 0], [0.16, 5], [0.36, -4], [0.70, 5], [0.86, 0], [1, 0]]);
key(A_JUMP, 'b-chest', 'y', [[0, sl(-18)], [0.16, sl(-14)], [0.46, sl(-20)], [0.70, sl(-14)], [0.86, sl(-18)], [1, sl(-18)]]);
key(A_JUMP, 'b-head', 'rotation', [[0, 0], [0.16, 8], [0.4, -8], [0.70, 7], [0.86, 0], [1, 0]]);
key(A_JUMP, 'b-hairl', 'rotation', [[0, 160], [0.16, 168], [0.46, 142, 'easeOut'], [0.70, 166], [0.86, 160], [1, 160]]);
key(A_JUMP, 'b-hairr', 'rotation', [[0, 20], [0.16, 12], [0.46, 38, 'easeOut'], [0.70, 14], [0.86, 20], [1, 20]]);

/* expression swaps — Idle keeps the neutral set on and hides the happy-only group */
applyExpr(A_IDLE, []);
applyExpr(A_WALK, []);
applyExpr(A_WAVE, [[0.08, 0.88]]);
applyExpr(A_JUMP, [[0.28, 0.68]]);

/* ---------- project ---------- */
const p = createInitialProject();
p.name = 'Dipanjan — Rive character';
p.artboard = { ...p.artboard, name: 'Stage', width: 640, height: 360, fill: C.bg, interpolation: 'easeInOut' };
p.layers = L;
p.animations = Object.values(anims);
p.viewModels = [{ id: 'vm-character', name: 'Character', props: [{ id: 'cp-hoodie', name: 'hoodieColor', type: 'string', value: C.orange }] }];
for (const id of hoodieLayers) {
  const layer = p.layers.find((l) => l.id === id);
  if (layer) layer.bindings = [{ prop: 'fill', vmId: 'vm-character', propId: 'cp-hoodie' }];
}

const tr = (id, from, to, condition, inputId = null) => ({ id: `tr-${id}`, from, to, condition, inputId });
p.stateMachine = {
  name: 'Character State Machine',
  inputs: [
    { id: 'inp-wave', name: 'wave', type: 'trigger', value: false },
    { id: 'inp-walk', name: 'walk', type: 'trigger', value: false },
    { id: 'inp-jump', name: 'jump', type: 'trigger', value: false },
  ],
  transitions: [
    tr('entry', 'entry', A_IDLE, 'always'),
    tr('idle-click', A_IDLE, A_WAVE, 'pointerDown'),
    tr('any-wave', 'any', A_WAVE, 'trigger', 'inp-wave'),
    tr('wave-done', A_WAVE, A_IDLE, 'onComplete'),
    tr('any-walk', 'any', A_WALK, 'trigger', 'inp-walk'),
    tr('walk-done', A_WALK, A_IDLE, 'onComplete'),
    tr('any-jump', 'any', A_JUMP, 'trigger', 'inp-jump'),
    tr('jump-done', A_JUMP, A_IDLE, 'onComplete'),
  ],
};

/* ---------- checks + write ---------- */
const project = normalizeProject(JSON.parse(JSON.stringify(p)));
const issues = validateProject(project);
const errors = issues.filter((i) => i.level === 'error');
const warnings = issues.filter((i) => i.level === 'warning');
const samples = checkTracksSample(project);
const bones = project.layers.filter((l) => l.type === 'bone');
const trackCount = project.animations.reduce((n, a) => n + Object.values(a.tracks).reduce((m, t) => m + Object.keys(t).length, 0), 0);
const json = JSON.stringify(project);

const outDir = resolve(root, 'public/demo');
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, 'dipanjan-puppet.json'), json);
writeFileSync(resolve(outDir, 'dipanjan-puppet.html'), buildPlayerHtml(project));

console.log(`layers ${project.layers.length} (bones ${bones.length}, vector paths ${project.layers.filter((l) => l.type === 'path').length}) · animations ${project.animations.length} · tracks ${trackCount} · transitions ${project.stateMachine.transitions.length}`);
console.log(`tracks sample: ${samples.tracks} tracks, ${samples.samples} samples, ${samples.bad} bad`);
console.log(`validate: ${errors.length} errors, ${warnings.length} warnings`);
issues.slice(0, 14).forEach((i) => console.log(`  [${i.level}] ${i.code}: ${i.msg}`));
console.log(`json ${(json.length / 1024).toFixed(0)} KB → public/demo/dipanjan-puppet.json, public/demo/dipanjan-puppet.html`);
if (errors.length) process.exitCode = 1;
