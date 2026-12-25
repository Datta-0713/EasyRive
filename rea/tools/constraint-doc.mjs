// Constraint oracle documents (M2 follow-up): each doc is rendered by the official Rive CLI (via RML
// export) and by the clone's own renderer, then pixel-compared (rea/tools/constraint-oracle.mjs).
//   basic  : Translation / Rotation / Scale / Transform / Distance constraints + a constrained parent and
//            a chained constraint, all following one animated target (position, rotation and scale keyed).
//   follow : FollowPath on a closed ellipse (rotating with its parent = world-space measuring), on an open
//            cubic points path, with orient on/off, strength < 1 and an `offset`-free start.
//   ik     : the rig test arm with animated IK strength (keyed on the IKConstraint) + keyed invertDirection
//            and an animated look-at strength.
//   binds  : constraints whose strength / copyFactor / distance / orient / origin are bound to view model
//            properties (default instance values on both sides; clone rendered through the machine harness).
//   node rea/tools/constraint-doc.mjs [outDir=rea/oracle] [projRoot=rea/oracle]   (writes every doc + project)
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../../src/editor/scene/index.js';
import { writeProject } from './export-rml.mjs';
import { buildRigTestDoc } from './rig-doc.mjs';

const R = (deg) => (deg * Math.PI) / 180;
const addTrack = (anim, objectId, property, keys) => anim.tracks.push({
  objectId, property,
  keyframes: keys.map(([frame, value, interp, ease]) => ({ frame, value, interp: interp || 'linear', ...(ease ? { ease } : {}) })),
});
const baseDoc = (name) => {
  const doc = S.createDocument({ name, width: 640, height: 640, fill: '#1d1d1d' });
  const anim = doc.animations[0];
  anim.name = 'Main'; anim.loop = 'loop'; anim.duration = 60; anim.fps = 60;
  return { doc, anim };
};
const EASE = () => S.EASE_PRESETS.easeInOut;

// ---------------------------------------------------------------------------------------------
// basic: one animated target + every point-based constraint type
// ---------------------------------------------------------------------------------------------
export function buildConstraintBasicDoc() {
  const { doc, anim } = baseDoc('Constraint Basic');
  const T1 = S.createShape('ellipse', 380, 190, 26, 26, { name: 'T1 Target', color: '#ffd166' });
  S.addNode(doc, T1, null, 10);
  // target keys: x 380 -> 330 -> 380, y 190 -> 300 -> 190 (eased), rotation 0 -> 1.1 -> 0, scale 1 -> 1.5 -> 1
  addTrack(anim, T1.id, 'x', [[0, 380, 'cubic', EASE()], [30, 330, 'cubic', EASE()], [60, 380, 'cubic', EASE()]]);
  addTrack(anim, T1.id, 'y', [[0, 190, 'cubic', EASE()], [30, 300, 'cubic', EASE()], [60, 190, 'cubic', EASE()]]);
  addTrack(anim, T1.id, 'rotation', [[0, 0], [30, 1.1], [60, 0]]);
  addTrack(anim, T1.id, 'scaleX', [[0, 1, 'cubic', EASE()], [30, 1.5, 'cubic', EASE()], [60, 1, 'cubic', EASE()]]);
  addTrack(anim, T1.id, 'scaleY', [[0, 1, 'cubic', EASE()], [30, 1.5, 'cubic', EASE()], [60, 1, 'cubic', EASE()]]);

  // A: translation, copyFactor 0.4 + offset (own local 40,420 added in world axes)
  const A = S.createShape('ellipse', 40, 420, 44, 44, { name: 'A Translate', color: '#ff6b6b' });
  S.addNode(doc, A, null, 0);
  A.constraints = [S.createConstraint('translation', { name: 'Follow 0.4', targetId: T1.id, copyFactor: 0.4, offset: true })];

  // B: rotation (copyFactor 1) of a 90x22 bar whose own rotation is 0.5
  const B = S.createShape('rect', 110, 330, 90, 22, { name: 'B Rotate', color: '#57a5e0', rotation: 0.5 });
  S.addNode(doc, B, null, 1);
  B.constraints = [S.createConstraint('rotation', { targetId: T1.id })];

  // C: scale with strength 0.8 (target scale 1..1.5)
  const C = S.createShape('ellipse', 150, 130, 50, 50, { name: 'C Scale', color: '#7bd389' });
  S.addNode(doc, C, null, 2);
  C.constraints = [S.createConstraint('scale', { targetId: T1.id, strength: 0.8 })];

  // D: full transform constraint at strength 0.6
  const D = S.createShape('rect', 110, 470, 70, 20, { name: 'D Transform', color: '#c792ea' });
  S.addNode(doc, D, null, 3);
  D.constraints = [S.createConstraint('transform', { targetId: T1.id, strength: 0.6 })];

  // E: distance constraint (closer, 90)
  const E = S.createShape('ellipse', 250, 120, 36, 36, { name: 'E Distance', color: '#ff9f1c' });
  S.addNode(doc, E, null, 4);
  E.constraints = [S.createConstraint('distance', { targetId: T1.id, distance: 90, mode: 'closer' })];

  // Chained: G rides 36px to the right of a parent P that is translation-constrained to T1.
  const P = S.createGroup('P (constrained parent)', { x: 520, y: 480 });
  S.addNode(doc, P, null, 5);
  P.constraints = [S.createConstraint('translation', { targetId: T1.id })];
  const G = S.createShape('ellipse', 36, 0, 28, 28, { name: 'G Child of P', color: '#e0e0e0' });
  S.addNode(doc, G, P.id, 0);

  // Ordering: M follows T1 fully; H blends 0.5 from its own (560,60) to M.
  const M = S.createGroup('M', { x: 560, y: 110 });
  S.addNode(doc, M, null, 6);
  M.constraints = [S.createConstraint('translation', { targetId: T1.id })];
  const H = S.createShape('ellipse', 560, 60, 24, 24, { name: 'H Chained 0.5', color: '#f78fb3' });
  S.addNode(doc, H, null, 7);
  H.constraints = [S.createConstraint('translation', { targetId: M.id, strength: 0.5 })];

  return doc;
}

// ---------------------------------------------------------------------------------------------
// follow: closed ellipse track (under a rotating parent) + open cubic wave
// ---------------------------------------------------------------------------------------------
export function buildConstraintFollowDoc() {
  const { doc, anim } = baseDoc('Constraint Follow');
  // Carousel rotates a full turn: the ellipse track is measured in WORLD space, so it turns with it.
  const carousel = S.createGroup('Carousel', { x: 320, y: 320 });
  S.addNode(doc, carousel, null, 0);
  addTrack(anim, carousel.id, 'rotation', [[0, 0], [60, Math.PI * 2]]);
  const track = S.createShape('ellipse', 0, 0, 400, 280, { name: 'Track', noFill: true, stroke: '#3a4a5a', strokeWidth: 4 });
  S.addNode(doc, track, carousel.id, 0);

  // open cubic wave (S curve) low on the artboard
  const curve = S.createShape('points', 480, 592, 0, 0, {
    name: 'S Curve', noFill: true, stroke: '#3a4a5a', strokeWidth: 4, closed: false,
    vertices: [
      { type: 'mirrored', x: -140, y: 8, rotation: R(-50), distance: 55 },
      { type: 'mirrored', x: 0, y: -22, rotation: 0, distance: 75 },
      { type: 'mirrored', x: 140, y: 8, rotation: R(50), distance: 55 },
    ],
  });
  S.addNode(doc, curve, null, 1);

  // F1: arrow bar riding the ellipse (orient true, strength 1), one full lap
  const F1 = S.createShape('rect', 30, 30, 60, 16, { name: 'F1 Arrow', color: '#ffd166' });
  S.addNode(doc, F1, null, 2);
  F1.constraints = [S.createConstraint('followPath', { targetId: track.id, distance: 0, orient: true })];
  addTrack(anim, F1.constraints[0].id, 'distance', [[0, 0], [60, 1]]);

  // F3: bar that keeps its own rotation (orient false, strength 0.6), half-ish lap
  const F3 = S.createShape('rect', 30, 600, 64, 14, { name: 'F3 NoOrient', color: '#c792ea', rotation: 0.5 });
  S.addNode(doc, F3, null, 3);
  F3.constraints = [S.createConstraint('followPath', { targetId: track.id, orient: false, strength: 0.6 })];
  addTrack(anim, F3.constraints[0].id, 'distance', [[0, 0], [60, 1]]);

  // F2: dot riding the S curve (orient true, strength 0.75)
  const F2 = S.createShape('ellipse', 60, 60, 28, 28, { name: 'F2 Wave', color: '#7bd389' });
  S.addNode(doc, F2, null, 4);
  F2.constraints = [S.createConstraint('followPath', { targetId: curve.id, distance: 0.05, orient: true, strength: 0.75 })];
  addTrack(anim, F2.constraints[0].id, 'distance', [[0, 0.05], [60, 0.95]]);

  // F4: dot riding the ellipse at a different speed (orient true, strength 1)
  const F4 = S.createShape('ellipse', 600, 30, 30, 30, { name: 'F4 Slow', color: '#ff6b6b' });
  S.addNode(doc, F4, null, 5);
  F4.constraints = [S.createConstraint('followPath', { targetId: track.id, orient: true })];
  addTrack(anim, F4.constraints[0].id, 'distance', [[0, 0.1], [60, 0.6]]);
  return doc;
}

// ---------------------------------------------------------------------------------------------
// ik: rig test doc with animated IK strength / invertDirection / look-at strength
// ---------------------------------------------------------------------------------------------
export function buildConstraintIkDoc() {
  const doc = buildRigTestDoc();
  S.ensureIds(doc);
  const anim = doc.animations[0];
  const fore = Object.values(doc.nodes).find((n) => n.name === 'Fore');
  const aim = Object.values(doc.nodes).find((n) => n.name === 'Aim');
  // IK strength: full solve -> FK -> full solve (linear); invertDirection flips mid-way (hold)
  addTrack(anim, fore.ik.id, 'strength', [[0, 1], [15, 1], [45, 0], [60, 1]]);
  addTrack(anim, fore.ik.id, 'invertDirection', [[0, false, 'hold'], [15, true, 'hold'], [45, false, 'hold']]);
  addTrack(anim, aim.ik.id, 'strength', [[0, 1], [30, 0.25], [60, 1]]);
  return doc;
}

// ---------------------------------------------------------------------------------------------
// binds: constraint properties driven by view model data binds. The CLI uses the view model's default instance
// values (no --data); the clone runtime uses the same defaults. Keys: strength 172, copyFactor 182,
// distance 177 (Distance) / 363 (FollowPath), orient 364, originX/Y 372/373 (inert on shape targets).
// Rendered by the clone through the state-machine harness so the binds are applied (machine: true).
// ---------------------------------------------------------------------------------------------
export function buildConstraintBindsDoc() {
  const { doc, anim } = baseDoc('Constraint Binds');
  const vm = S.createViewModel('Binds');
  const add = (type, name, dflt) => { const p = S.createVmProperty(type, name); vm.properties.push(p); vm.instances[0].values[p.id] = dflt; return p; };
  const ps = add('number', 'strength', 0.5);
  const pc = add('number', 'copy', 0.6);
  const pd = add('number', 'dist', 0.3);
  const po = add('number', 'origin', 0.25);
  const pb = add('boolean', 'orient', true);
  doc.viewModels = [vm]; doc.artboard.viewModelId = vm.id; doc.artboard.viewModelInstanceId = vm.instances[0].id;
  const bind = (prop, p) => S.createBind(prop, vm.id, p.id);
  // trivial state machine: Entry -> Main (the CLI applies binds while this machine runs)
  const sm = S.createStateMachine('SM'); doc.stateMachines = [sm];
  const st = S.createMachineState('animation', { animationId: anim.id });
  sm.layers[0].states.push(st); sm.layers[0].entry.transitions.push(S.createMachineTransition(st.id));

  const T = S.createShape('ellipse', 360, 200, 30, 30, { name: 'T Target', color: '#ffd166' });
  S.addNode(doc, T, null, 10);
  addTrack(anim, T.id, 'x', [[0, 360, 'cubic', EASE()], [30, 300, 'cubic', EASE()], [60, 360, 'cubic', EASE()]]);
  addTrack(anim, T.id, 'y', [[0, 200, 'cubic', EASE()], [30, 320, 'cubic', EASE()], [60, 200, 'cubic', EASE()]]);

  // A: translation, strength 0.5 + copyFactor 0.6 bound -> (T.x*0.6, T.y) blended halfway from its own (90, 400)
  const A = S.createShape('ellipse', 90, 400, 44, 44, { name: 'A Bound XY', color: '#ff6b6b' });
  S.addNode(doc, A, null, 0);
  A.constraints = [S.createConstraint('translation', { name: 'Bound XY', targetId: T.id, binds: [bind('strength', ps), bind('copyFactor', pc)] })];

  // B: rotation, strength bound
  const B = S.createShape('rect', 120, 150, 90, 22, { name: 'B Bound Rot', color: '#57a5e0', rotation: 0.4 });
  S.addNode(doc, B, null, 1);
  B.constraints = [S.createConstraint('rotation', { targetId: T.id, binds: [bind('strength', ps)] })];

  // C: distance constraint with bound strength + distance (0.3 px -> pulled right next to the target)
  const C = S.createShape('ellipse', 520, 500, 36, 36, { name: 'C Bound Dist', color: '#7bd389' });
  S.addNode(doc, C, null, 2);
  C.constraints = [S.createConstraint('distance', { targetId: T.id, binds: [bind('strength', ps), bind('distance', pd)] })];

  // D: followPath with bound distance (0.3), orient (true) and strength (0.5) on a closed ellipse track
  const track = S.createShape('ellipse', 320, 500, 360, 180, { name: 'Track', noFill: true, stroke: '#3a4a5a', strokeWidth: 4 });
  S.addNode(doc, track, null, 3);
  const D = S.createShape('ellipse', 320, 590, 26, 26, { name: 'D Bound Path', color: '#c792ea' });
  S.addNode(doc, D, null, 4);
  D.constraints = [S.createConstraint('followPath', { targetId: track.id, binds: [bind('distance', pd), bind('orient', pb), bind('strength', ps)] })];

  // E: transform constraint with bound strength + originX/originY (shapes have empty constraint bounds -> origin inert)
  const E = S.createShape('rect', 560, 90, 60, 18, { name: 'E Bound Transform', color: '#f78fb3' });
  S.addNode(doc, E, null, 5);
  E.constraints = [S.createConstraint('transform', { targetId: T.id, binds: [bind('strength', ps), bind('originX', po), bind('originY', po)] })];
  // F: Distance in `exact` mode (modeValue="exact", CLI schema 178 = 2): always projects onto the circle of
  // radius 140 around the target, whether the layer starts inside or outside it.
  const F = S.createShape('ellipse', 540, 380, 24, 24, { name: 'F Exact Distance', color: '#4ecdc4' });
  S.addNode(doc, F, null, 6);
  F.constraints = [S.createConstraint('distance', { targetId: T.id, distance: 140, mode: 'exact' })];
  return doc;
}

// ---------------------------------------------------------------------------------------------
// ikmirror: IK under a MIRRORED parent bone (scaleX = -1) next to its normal twin. rive-runtime solves IK
// in the upper bone's PARENT space (IKConstraint::solve2/solve1), so the bend, and the one-bone look-at,
// mirror together with the parent. Rows:
//   top    (y=110) two-bone IK, invertDirection true   |  RootCa (x150, normal)  vs  RootCb (x480, scaleX -1)
//   bottom (y=420) two-bone IK, invertDirection false  |  RootAa (x150, normal)  vs  RootAb (x480, scaleX -1)
//   bottom (y=590) one-bone look-at (parentBoneCount 0) |  RootEa (x150, normal)  vs  RootEb (x480, scaleX -1)
// The mirrored twin repeats the normal twin's LOCAL target coordinates: Tb.x = RxB - (Ta.x - RxA), Tb.y = Ta.y
// (RxA / RxB = the two root bones' x). Each chain carries two dots (elbow on the upper bone's tip, hand on the
// constrained bone's tip) so the pose shows up in the pixels.
// ---------------------------------------------------------------------------------------------
export function buildConstraintIkMirrorDoc() {
  const { doc, anim } = baseDoc('Constraint IK Mirror');
  const dot = (parent, x, y, size, color, name) => {
    const d = S.createShape('ellipse', x, y, size, size, { name, color });
    S.addNode(doc, d, parent.id, 0);
    return d;
  };
  // two-bone chain: RootBone -> Upper (child) -> Fore (child, IK with parentBoneCount 1)
  const arm = (tag, rootX, rootY, rootScaleX, invert) => {
    const root = S.createBone(rootX, rootY, 40, 0, { name: `Root${tag}`, scaleX: rootScaleX });
    S.addNode(doc, root, null, 0);
    const upper = S.createBone(40, 0, 110, R(-70), { name: `Upper${tag}` });
    S.addNode(doc, upper, root.id, 0);
    const fore = S.createBone(110, 0, 90, R(40), { name: `Fore${tag}` });
    S.addNode(doc, fore, upper.id, 0);
    dot(upper, 110, 0, 30, invert ? '#ff9f1c' : '#ff6b6b', `Elbow${tag}`);
    dot(fore, 90, 0, 26, invert ? '#4ecdc4' : '#ffd166', `Hand${tag}`);
    return { root, upper, fore };
  };
  // one-bone look-at: RootBone -> Aim (child, IK with parentBoneCount 0)
  const aim = (tag, rootX, rootY, rootScaleX) => {
    const root = S.createBone(rootX, rootY, 40, 0, { name: `Root${tag}`, scaleX: rootScaleX });
    S.addNode(doc, root, null, 0);
    const bone = S.createBone(40, 0, 80, R(20), { name: `Aim${tag}` });
    S.addNode(doc, bone, root.id, 0);
    dot(bone, 80, 0, 28, rootScaleX < 0 ? '#c792ea' : '#57a5e0', `AimDot${tag}`);
    return { root, bone };
  };
  const track2 = (id, keys) => {
    addTrack(anim, id, 'x', keys.map(([f, x]) => [f, x]));
    addTrack(anim, id, 'y', keys.map(([f, , y]) => [f, y]));
  };
  // normal / mirrored pair of two-bone arms sharing one key list (Tb = local mirror of Ta in the root frame)
  const armPair = (tag, y, invert, keys, zA, zB) => {
    const RxA = 150; const RxB = 480;
    const A = arm(`${tag}a`, RxA, y, 1, invert); const B = arm(`${tag}b`, RxB, y, -1, invert);
    const T1 = S.createShape('ellipse', keys[0][1], keys[0][2], 18, 18, { name: `T${tag}a`, color: '#f2f2f2' });
    S.addNode(doc, T1, null, zA);
    const T2 = S.createShape('ellipse', RxB - (keys[0][1] - RxA), keys[0][2], 18, 18, { name: `T${tag}b`, color: '#f2f2f2' });
    S.addNode(doc, T2, null, zB);
    A.fore.ik = { targetId: T1.id, parentBoneCount: 1, invertDirection: invert };
    B.fore.ik = { targetId: T2.id, parentBoneCount: 1, invertDirection: invert };
    track2(T1.id, keys);
    track2(T2.id, keys.map(([f, x, yy]) => [f, RxB - (x - RxA), yy]));
  };
  armPair('A', 420, false, [[0, 300, 340], [30, 160, 260], [60, 300, 340]], 10, 11);
  armPair('C', 110, true, [[0, 300, 180], [30, 170, 50], [60, 300, 180]], 12, 13);
  // look-at pair
  {
    const RxA = 150; const RxB = 480; const y = 590;
    const Ea = aim('Ea', RxA, y, 1); const Eb = aim('Eb', RxB, y, -1);
    const keys = [[0, 260, 620], [30, 120, 560], [60, 260, 620]];
    const T5 = S.createShape('ellipse', keys[0][1], keys[0][2], 18, 18, { name: 'TEa', color: '#f2f2f2' });
    S.addNode(doc, T5, null, 14);
    const T6 = S.createShape('ellipse', RxB - (keys[0][1] - RxA), keys[0][2], 18, 18, { name: 'TEb', color: '#f2f2f2' });
    S.addNode(doc, T6, null, 15);
    Ea.bone.ik = { targetId: T5.id, parentBoneCount: 0, invertDirection: false };
    Eb.bone.ik = { targetId: T6.id, parentBoneCount: 0, invertDirection: false };
    track2(T5.id, keys);
    track2(T6.id, keys.map(([f, x, yy]) => [f, RxB - (x - RxA), yy]));
  }
  S.ensureIds(doc);
  return doc;
}

export const CONSTRAINT_DOCS = {
  basic: { build: buildConstraintBasicDoc, frames: [0, 8, 15, 23, 30, 38, 45, 53, 60] },
  follow: { build: buildConstraintFollowDoc, frames: [0, 6, 12, 18, 24, 30, 36, 42, 48, 54, 60] },
  ik: { build: buildConstraintIkDoc, frames: [0, 8, 15, 22, 30, 38, 45, 52, 60] },
  ikmirror: { build: buildConstraintIkMirrorDoc, frames: [0, 10, 20, 30, 40, 50, 60] },
  // machine: true -> the clone renders through public/v2-machine-render.html so data binds are applied
  binds: { build: buildConstraintBindsDoc, frames: [0, 10, 20, 30, 40, 50, 60], machine: true },
};

/** Write every oracle doc JSON + RML project. Returns { name: { jsonPath, projDir, frames } }. */
export function writeConstraintDocs(outDir = resolve('rea/oracle'), projRoot = outDir) {
  const out = {};
  for (const [name, def] of Object.entries(CONSTRAINT_DOCS)) {
    const doc = def.build();
    const jsonPath = resolve(outDir, `con-${name}.json`);
    mkdirSync(dirname(jsonPath), { recursive: true });
    writeFileSync(jsonPath, JSON.stringify(doc), 'utf8');
    const projDir = resolve(projRoot, `con-${name}`);
    const xml = writeProject(projDir, doc, `con_${name}`);
    out[name] = { jsonPath, projDir, frames: def.frames, rmlBytes: xml.length };
  }
  return out;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const out = writeConstraintDocs(resolve(process.argv[2] || 'rea/oracle'), resolve(process.argv[3] || process.argv[2] || 'rea/oracle'));
  for (const [name, info] of Object.entries(out)) console.log(`${name}: ${info.jsonPath} (${info.rmlBytes} bytes RML) -> ${info.projDir}`);
}
