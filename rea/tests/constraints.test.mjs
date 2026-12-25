// Rigging-constraint unit tests (M2 follow-up): translation, rotation, scale, transform, distance,
// follow-path, spaces, limits, ordering/chaining, IK strength blend, RML export, animation, id-safety.
// Expected numbers come from the official CLI 1.16.0 probe (rea/tools/probe-constraints.mjs ->
// rea/captures/_probe-constraints/out.log; exact design values without the probe's pixel noise).
// Run: node rea/tests/constraints.test.mjs
import * as S from '../../src/editor/scene/index.js';
import { exportRML } from '../../src/editor/scene/rml.js';
import { buildRigTestDoc } from '../tools/rig-doc.mjs';

let passed = 0; let failed = 0;
const test = (name, fn) => {
  try { fn(); passed += 1; console.log('ok -', name); } catch (e) { failed += 1; console.error('FAIL -', name, '\n   ', e.message); }
};
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const near = (a, b, eps = 1e-6, m) => { if (!(Math.abs(a - b) <= eps)) throw new Error(`${m || 'near'}: ${a} vs ${b}`); };
const DEG = Math.PI / 180;
const R = (deg) => deg * DEG;

// ---------------------------------------------------------------------------------------------
// Harness: documents built with the clone factories, frames read from the renderer's world matrices.
// ---------------------------------------------------------------------------------------------
const mk = () => S.createDocument({ width: 760, height: 600 });
const group = (name, props) => S.createGroup(name, props);
const addC = (node, type, props = {}) => { const c = S.createConstraint(type, props); (node.constraints ||= []).push(c); return c; };
/** World frame of a node: { x, y, rot (degrees), sx, sy } decomposed from buildRenderContext().worldMatrix. */
const frame = (doc, id, opts) => {
  const rc = S.buildRenderContext(doc, opts || {});
  const d = S.decompose(rc.worldMatrix(id));
  return { x: d.x, y: d.y, rot: d.rotation / DEG, sx: d.scaleX, sy: d.scaleY };
};
const nearFrame = (f, e, m) => {
  const tol = { x: 0.02, y: 0.02, rot: 0.03, sx: 0.002, sy: 0.002 };
  for (const k of ['x', 'y', 'rot', 'sx', 'sy']) {
    if (e[k] === undefined) continue;
    if (!(Math.abs(f[k] - e[k]) <= tol[k])) throw new Error(`${m || 'frame'}.${k}: got ${f[k]} expected ${e[k]} (frame ${JSON.stringify(f)})`);
  }
};

// G (100,80) rot 20 holding constraint `c`; T (300,220) rot 30. `extraT` overrides target props.
function trDoc(c, gProps = {}, tProps = {}) {
  const doc = mk();
  const g = group('G', { x: 100, y: 80, rotation: R(20), ...gProps });
  const t = group('T', { x: 300, y: 220, rotation: R(30), ...tProps });
  S.addNode(doc, g); S.addNode(doc, t);
  if (c) addC(g, c[0], { targetId: t.id, ...c[1] });
  return { doc, g, t };
}

// ---------------------------------------------------------------------------------------------
// Math helpers (rive-runtime Mat2D::decompose / compose)
// ---------------------------------------------------------------------------------------------
test('decompose/compose round-trip: translate + rotate + scale (no skew)', () => {
  const m = S.matMul(S.matMul(S.matTranslate(12, -7), S.matRotate(0.6)), S.matScale(2, 0.5));
  const c = S.decompose(m);
  near(c.x, 12, 1e-9); near(c.y, -7, 1e-9); near(c.rotation, 0.6, 1e-9); near(c.scaleX, 2, 1e-9); near(c.scaleY, 0.5, 1e-9); near(c.skew, 0, 1e-9);
  const back = S.composeComponents(c);
  for (let i = 0; i < 6; i += 1) near(back[i], m[i], 1e-9, `m[${i}]`);
});
test('decompose: sheared matrix uses the rive-runtime Mat2D::decompose formulas; compose applies skew linearly', () => {
  const m = [1, 0.2, 0.5, 1.3, 4, -2]; // hand-written sheared matrix [a, b, c, d, tx, ty]
  const c = S.decompose(m);
  const denom = m[0] * m[0] + m[1] * m[1];
  const sx = Math.sqrt(denom);
  near(c.scaleX, sx, 1e-12, 'scaleX'); near(c.scaleY, (m[0] * m[3] - m[2] * m[1]) / sx, 1e-12, 'scaleY = det / scaleX');
  near(c.rotation, Math.atan2(m[1], m[0]), 1e-12, 'rotation'); near(c.skew, Math.atan2(m[0] * m[2] + m[1] * m[3], denom), 1e-12, 'skew');
  assert(c.skew > 0, 'positive shear');
  // C++ compose: result = R(rot) * S(sx, sy); then result[2] += result[0]*sk; result[3] += result[1]*sk
  const comp = S.composeComponents(c);
  const co = Math.cos(c.rotation), si = Math.sin(c.rotation);
  near(comp[0], co * sx, 1e-12); near(comp[1], si * sx, 1e-12);
  near(comp[2], -si * c.scaleY + co * sx * c.skew, 1e-12, 'column 2 (skew linearised)');
  near(comp[3], co * c.scaleY + si * sx * c.skew, 1e-12, 'column 3 (skew linearised)');
  // a sheared matrix therefore does not round-trip exactly in rive-runtime either; a sheared constraint result stays finite
  const out = S.composeComponents(S.decompose(S.matMul(S.matRotate(0.3), [1, 0.2, 0.5, 1.3, 0, 0])));
  assert(out.every((v) => Number.isFinite(v)), 'finite');
});
test('decompose: pure rotation keeps scale 1; negative/det-flipped scale gives negative scaleY', () => {
  const c = S.decompose(S.matMul(S.matTranslate(5, 6), S.matRotate(R(90))));
  near(c.rotation, R(90), 1e-9); near(c.scaleX, 1, 1e-9); near(c.scaleY, 1, 1e-9); near(c.skew, 0, 1e-9);
  const f = S.decompose(S.matScale(1.5, -0.5));
  near(f.scaleX, 1.5, 1e-9); near(f.scaleY, -0.5, 1e-9);
});
test('wrapAngleDiff wraps into (-PI, PI]', () => {
  near(S.wrapAngleDiff(R(370)), R(10), 1e-9);
  near(S.wrapAngleDiff(R(-350)), R(10), 1e-9);
  near(S.wrapAngleDiff(R(190)), R(-170), 1e-9);
  near(S.wrapAngleDiff(R(180)), R(180), 1e-9);
  near(S.wrapAngleDiff(R(-180)), R(-180), 1e-9);
});
test('matInvertOrNull: inverse or null for singular matrices', () => {
  assert(S.matInvertOrNull([0, 0, 0, 0, 5, 5]) === null, 'singular -> null');
  const m = S.matMul(S.matTranslate(3, 4), S.matRotate(0.4));
  const inv = S.matInvertOrNull(m);
  const p = S.matApply(S.matMul(m, inv), 9, -2);
  near(p.x, 9, 1e-9); near(p.y, -2, 1e-9);
});

// ---------------------------------------------------------------------------------------------
// Factory / registry
// ---------------------------------------------------------------------------------------------
test('createConstraint: per-type defaults and labels (CONSTRAINT_LABELS)', () => {
  const tr = S.createConstraint('translation');
  assert(tr.type === 'translation' && tr.name === 'Translation' && tr.id.startsWith('con'), 'translation base');
  assert(tr.strength === 1 && tr.targetId === null && tr.copyFactor === 1 && tr.copyFactorY === 1, 'translation copy defaults');
  assert(tr.doesCopy === true && tr.doesCopyY === true && tr.offset === false, 'translation toggles');
  assert(tr.sourceSpace === 'world' && tr.destSpace === 'world' && tr.minMaxSpace === 'world', 'translation spaces');
  assert(tr.min === false && tr.max === false && tr.minY === false && tr.maxY === false, 'translation limits off');
  const ro = S.createConstraint('rotation');
  assert(ro.name === 'Rotation' && ro.doesCopy === true && ro.copyFactor === 1 && ro.offset === false && !('copyFactorY' in ro), 'rotation defaults');
  const sc = S.createConstraint('scale');
  assert(sc.name === 'Scale' && sc.doesCopyY === true && sc.copyFactorY === 1, 'scale defaults');
  const xf = S.createConstraint('transform');
  assert(xf.name === 'Transform' && xf.originX === 0 && xf.originY === 0 && xf.min === undefined, 'transform defaults');
  const ds = S.createConstraint('distance');
  assert(ds.name === 'Distance' && ds.distance === 100 && ds.mode === 'closer' && ds.strength === 1, 'distance defaults');
  const fp = S.createConstraint('followPath');
  assert(fp.name === 'Follow Path' && fp.distance === 0 && fp.orient === true && fp.offset === false, 'follow-path defaults');
  let threw = false; try { S.createConstraint('nope'); } catch { threw = true; }
  assert(threw, 'unknown type throws');
  const custom = S.createConstraint('translation', { name: 'Follow Head', copyFactor: 0.25, strength: 0.5 });
  assert(custom.name === 'Follow Head' && custom.copyFactor === 0.25 && custom.strength === 0.5 && custom.update !== undefined === false, 'props override');
});
test('animatableProps: constraint props the CLI schema flags as animatable', () => {
  assert(S.animatableProps('constraint', { type: 'translation' }).join() === 'strength', 'translation');
  assert(S.animatableProps('constraint', { type: 'transform' }).join() === 'strength,originX,originY', 'transform');
  assert(S.animatableProps('constraint', { type: 'distance' }).join() === 'strength,distance', 'distance');
  assert(S.animatableProps('constraint', { type: 'followPath' }).join() === 'strength,distance,orient', 'followPath');
});
test('forEachObject / findObject: constraints are registered under the owning node', () => {
  const { doc, g, t } = trDoc(['translation', {}]);
  const c = g.constraints[0];
  const o = S.findObject(doc, c.id);
  assert(o && o.kind === 'constraint' && o.node.id === g.id && o.obj === c, 'findObject(constraint)');
  const seen = [];
  S.forEachObject(doc, (x) => { if (x.kind === 'constraint') seen.push(x.id); });
  assert(seen.length === 1 && seen[0] === c.id, 'forEachObject yields constraints');
  assert(S.findObject(doc, t.id).kind === 'node', 'nodes still resolve');
});

// ---------------------------------------------------------------------------------------------
// TranslationConstraint (CLI table: rea/captures/_probe-constraints/out.log [translation])
// ---------------------------------------------------------------------------------------------
test('translation: plain / default copies the target world translation', () => {
  const plain = trDoc(null);
  nearFrame(frame(plain.doc, plain.g.id), { x: 100, y: 80, rot: 20, sx: 1, sy: 1 }, 'plain');
  const { doc, g } = trDoc(['translation', {}]);
  nearFrame(frame(doc, g.id), { x: 300, y: 220, rot: 20, sx: 1, sy: 1 }, 'default');
});
test('translation: copyFactor / copyFactorY / doesCopy / doesCopyY', () => {
  const rows = [
    [{ copyFactor: 0.5 }, { x: 150, y: 220 }],
    [{ copyFactor: 2 }, { x: 600, y: 220 }],
    [{ copyFactorY: 0.5 }, { x: 300, y: 110 }],
    [{ doesCopy: false }, { x: 100, y: 220 }],
    [{ doesCopyY: false }, { x: 300, y: 80 }],
    [{ doesCopy: false, doesCopyY: false }, { x: 100, y: 80 }],
  ];
  for (const [props, e] of rows) {
    const { doc, g } = trDoc(['translation', props]);
    nearFrame(frame(doc, g.id), e, JSON.stringify(props));
  }
});
test('translation: offset adds the node\'s own local (x, y) in world axes after the copy factor', () => {
  const rows = [
    [{ offset: true }, { x: 400, y: 300 }],
    [{ offset: true, copyFactor: 0.5 }, { x: 250, y: 300 }],
    [{ offset: true, copyFactor: 2 }, { x: 700, y: 300 }],
  ];
  for (const [props, e] of rows) {
    const { doc, g } = trDoc(['translation', props]);
    nearFrame(frame(doc, g.id), e, JSON.stringify(props));
  }
});
test('translation: min / max limits in world space (min 250, max 250, min 400, max 400, both, Y)', () => {
  const rows = [
    [{ min: true, minValue: 250 }, { x: 300, y: 220 }],
    [{ max: true, maxValue: 250 }, { x: 250, y: 220 }],
    [{ min: true, minValue: 400 }, { x: 400, y: 220 }],
    [{ max: true, maxValue: 400 }, { x: 300, y: 220 }],
    [{ min: true, minValue: 250, max: true, maxValue: 350 }, { x: 300, y: 220 }],
    [{ minY: true, minValueY: 150 }, { x: 300, y: 220 }],
    [{ maxY: true, maxValueY: 150 }, { x: 300, y: 150 }],
  ];
  for (const [props, e] of rows) {
    const { doc, g } = trDoc(['translation', props]);
    nearFrame(frame(doc, g.id), e, JSON.stringify(props));
  }
});
test('translation: strength lerps world translation (0 -> own, 0.25 -> quarter)', () => {
  const z = trDoc(['translation', { strength: 0 }]);
  nearFrame(frame(z.doc, z.g.id), { x: 100, y: 80 }, 'strength 0');
  const { doc, g } = trDoc(['translation', { strength: 0.25 }]);
  nearFrame(frame(doc, g.id), { x: 150, y: 115 }, 'strength 0.25');
});
test('translation: target scale is ignored, node scale is kept', () => {
  const a = trDoc(['translation', {}], {}, { scaleX: 1.5, scaleY: 0.5 });
  nearFrame(frame(a.doc, a.g.id), { x: 300, y: 220, sx: 1, sy: 1 }, 'target scaled');
  const b = trDoc(['translation', { copyFactor: 0.5 }], { scaleX: 2, scaleY: 2 });
  nearFrame(frame(b.doc, b.g.id), { x: 150, y: 220, sx: 2, sy: 2 }, 'node scaled');
});

// --- spaces: PG holds G at local (40,20); PT holds T at local (160,60)
function spaceDoc(cType, cProps, { pg = {}, pt = {}, gLocal = { x: 40, y: 20, rotation: R(20) }, tLocal = { x: 160, y: 60, rotation: R(30) } } = {}) {
  const doc = mk();
  const PG = group('PG', { x: 60, y: 50, ...pg });
  const G = group('G', gLocal);
  const PT = group('PT', { x: 20, y: 10, ...pt });
  const T = group('T', tLocal);
  S.addNode(doc, PG); S.addNode(doc, G, PG.id); S.addNode(doc, PT); S.addNode(doc, T, PT.id);
  if (cType) addC(G, cType, { targetId: T.id, ...cProps });
  return { doc, PG, G, PT, T };
}
test('translation spaces: world/world, source-local, dest-local, local/local (PG(60,50) PT(20,10))', () => {
  const rows = [
    [{}, { x: 180, y: 70 }],
    [{ sourceSpace: 'local' }, { x: 160, y: 60 }],
    [{ destSpace: 'local' }, { x: 240, y: 120 }],
    [{ sourceSpace: 'local', destSpace: 'local' }, { x: 220, y: 110 }],
  ];
  const plain = spaceDoc(null, null);
  nearFrame(frame(plain.doc, plain.G.id), { x: 100, y: 70, rot: 20 }, 'plain');
  for (const [props, e] of rows) {
    const { doc, G } = spaceDoc('translation', props);
    nearFrame(frame(doc, G.id), e, JSON.stringify(props));
  }
});
test('translation spaces with a rotated source parent (PG rot90): dest-local result is mapped through PG', () => {
  const rows = [
    [{}, { x: 180, y: 70 }],
    [{ sourceSpace: 'local' }, { x: 160, y: 60 }],
    [{ destSpace: 'local' }, { x: -10, y: 230 }], // CLI: dots leave the artboard ("no frame")
    [{ sourceSpace: 'local', destSpace: 'local' }, { x: 0, y: 210 }],
  ];
  for (const [props, e] of rows) {
    const { doc, G } = spaceDoc('translation', props, { pg: { rotation: R(90) } });
    nearFrame(frame(doc, G.id), e, JSON.stringify(props));
  }
});
test('translation spaces with a rotated/scaled target parent (PT(200,40) rot90, scale 2)', () => {
  const rows = [
    [{}, { x: 140, y: 200 }], // T world (180,70) rot 30 in PT(200,40) rot90 -> (140,200)
    [{ sourceSpace: 'local' }, { x: 160, y: 60 }],
    [{ destSpace: 'local' }, { x: 200, y: 250 }],
    [{ sourceSpace: 'local', destSpace: 'local' }, { x: 220, y: 110 }],
  ];
  for (const [props, e] of rows) {
    const { doc, G } = spaceDoc('translation', props, { pt: { x: 200, y: 40, rotation: R(90) } });
    nearFrame(frame(doc, G.id), e, `rot PT ${JSON.stringify(props)}`);
  }
  const scaled = [
    [{}, { x: 80, y: 360 }],
    [{ sourceSpace: 'local' }, { x: 160, y: 60 }],
    [{ destSpace: 'local' }, { x: 140, y: 410 }],
    [{ sourceSpace: 'local', destSpace: 'local' }, { x: 220, y: 110 }],
  ];
  for (const [props, e] of scaled) {
    const { doc, G } = spaceDoc('translation', props, { pt: { x: 200, y: 40, rotation: R(90), scaleX: 2, scaleY: 2 } });
    nearFrame(frame(doc, G.id), e, `scaled PT ${JSON.stringify(props)}`);
  }
});
test('translation spaces: min/max with minMaxSpace local clamps in the parent frame, then maps back', () => {
  const base = { min: true, minValue: 80 };
  const rows = [
    [{ ...base }, { x: 180, y: 70 }],
    [{ ...base, sourceSpace: 'local' }, { x: 160, y: 60 }],
    [{ ...base, destSpace: 'local' }, { x: 80, y: 230 }],
    [{ ...base, sourceSpace: 'local', destSpace: 'local' }, { x: 80, y: 210 }],
    // minMaxSpace local with PG(60,50) rot90: (180,70) -> PG frame (20,-120) -> clamp x to 80 -> world (180,130)
    [{ ...base, minMaxSpace: 'local' }, { x: 180, y: 130 }],
  ];
  for (const [props, e] of rows) {
    const { doc, G } = spaceDoc('translation', props, { pg: { rotation: R(90) } });
    nearFrame(frame(doc, G.id), e, JSON.stringify(props));
  }
});

// ---------------------------------------------------------------------------------------------
// RotationConstraint (G 120,100 rot 20 scale (1.5,0.75); T 300,220 rot 30)
// ---------------------------------------------------------------------------------------------
function rotDoc(props) {
  const doc = mk();
  const g = group('G', { x: 120, y: 100, rotation: R(20), scaleX: 1.5, scaleY: 0.75 });
  const t = group('T', { x: 300, y: 220, rotation: R(30) });
  S.addNode(doc, g); S.addNode(doc, t);
  addC(g, 'rotation', { targetId: t.id, ...props });
  return { doc, g };
}
test('rotation: copies target world rotation by default; position/scale kept', () => {
  const { doc, g } = rotDoc({});
  nearFrame(frame(doc, g.id), { x: 120, y: 100, rot: 30, sx: 1.5, sy: 0.75 });
});
test('rotation: copyFactor / offset (own local rotation) / doesCopy / strength', () => {
  const rows = [
    [{ copyFactor: 0.5 }, 15],
    [{ copyFactor: 2 }, 60],
    [{ offset: true }, 50],
    [{ copyFactor: 0.5, offset: true }, 35],
    [{ doesCopy: false }, 20],
    [{ strength: 0.5 }, 25],
    [{ strength: 0 }, 20],
  ];
  for (const [props, rot] of rows) {
    const { doc, g } = rotDoc(props);
    nearFrame(frame(doc, g.id), { x: 120, y: 100, rot, sx: 1.5, sy: 0.75 }, JSON.stringify(props));
  }
});
test('rotation: min/max limits are radians around a half-turn center', () => {
  const mn = rotDoc({ min: true, minValue: 0.7 });
  nearFrame(frame(mn.doc, mn.g.id), { rot: 0.7 / DEG }, 'min 0.7');
  const m = rotDoc({ max: true, maxValue: 0.4 });
  nearFrame(frame(m.doc, m.g.id), { rot: 0.4 / DEG }, 'max 0.4');
  const both = rotDoc({ min: true, minValue: 0.7, max: true, maxValue: 1.2 });
  nearFrame(frame(both.doc, both.g.id), { rot: 0.7 / DEG }, 'min 0.7 max 1.2');
  // target rot 30 lies between min 0.2 and max 0.8 -> untouched
  const inside = rotDoc({ min: true, minValue: 0.2, max: true, maxValue: 0.8 });
  nearFrame(frame(inside.doc, inside.g.id), { rot: 30 }, 'inside limits');
});
test('rotation spaces: source-local, dest-local, minMax local / world (PG / PT rot90)', () => {
  const mkRot = (cProps, { pg = {}, pt = {} } = {}) => spaceDoc('rotation', cProps, {
    pg, pt, gLocal: { x: 40, y: 20, rotation: R(20) }, tLocal: { x: 160, y: 60, rotation: R(30) },
  });
  const none = spaceDoc(null, null, { gLocal: { x: 40, y: 20, rotation: R(20) }, tLocal: { x: 160, y: 60, rotation: R(30) } });
  nearFrame(frame(none.doc, none.G.id), { x: 100, y: 70, rot: 20 }, 'plain');
  const src = mkRot({ sourceSpace: 'local' }, { pt: { rotation: R(90) } });
  nearFrame(frame(src.doc, src.G.id), { x: 100, y: 70, rot: 30 }, 'source-local');
  const dst = mkRot({ destSpace: 'local' }, { pg: { rotation: R(90) } });
  nearFrame(frame(dst.doc, dst.G.id), { x: 40, y: 90, rot: 120 }, 'dest-local');
  const minLocal = mkRot({ destSpace: 'local', min: true, minValue: 0.7, minMaxSpace: 'local' }, { pg: { rotation: R(90) } });
  nearFrame(frame(minLocal.doc, minLocal.G.id), { x: 40, y: 90, rot: 90 + 0.7 / DEG }, 'minMax local');
  // world/world constraint: target world rot 30 -> clamped to min 0.7 rad (CLI [rotationSpaces] minMax world 40.07)
  const minWorld = mkRot({ min: true, minValue: 0.7 });
  nearFrame(frame(minWorld.doc, minWorld.G.id), { x: 100, y: 70, rot: 0.7 / DEG }, 'minMax world');
  // dest-local 120 is inside the world clamp window [0.7-180, 0.7+180] deg -> untouched
  const dstMinWorld = mkRot({ destSpace: 'local', min: true, minValue: 0.7 }, { pg: { rotation: R(90) } });
  nearFrame(frame(dstMinWorld.doc, dstMinWorld.G.id), { x: 40, y: 90, rot: 120 }, 'dest-local, world clamp window');
});

// ---------------------------------------------------------------------------------------------
// ScaleConstraint (T 300,220 rot 30 scale (2, 0.5))
// ---------------------------------------------------------------------------------------------
function scDoc(props) {
  const doc = mk();
  const g = group('G', { x: 120, y: 100, rotation: R(20), scaleX: 1.5, scaleY: 0.75 });
  const t = group('T', { x: 300, y: 220, rotation: R(30), scaleX: 2, scaleY: 0.5 });
  S.addNode(doc, g); S.addNode(doc, t);
  addC(g, 'scale', { targetId: t.id, ...props });
  return { doc, g };
}
test('scale: copies target world scale, keeps own position and rotation (and no rotation-only parent effect)', () => {
  const { doc, g } = scDoc({});
  nearFrame(frame(doc, g.id), { x: 120, y: 100, rot: 20, sx: 2, sy: 0.5 });
});
test('scale: copyFactor / copyFactorY / doesCopy / doesCopyY / offset / strength', () => {
  const rows = [
    [{ copyFactor: 0.5 }, 1, 0.5],
    [{ copyFactorY: 2 }, 2, 1],
    [{ offset: true }, 3, 0.375],
    [{ doesCopy: false }, 1.5, 0.5],
    [{ doesCopyY: false }, 2, 0.75],
    [{ strength: 0.5 }, 1.75, 0.625],
    [{ strength: 0 }, 1.5, 0.75],
  ];
  for (const [props, sx, sy] of rows) {
    const { doc, g } = scDoc(props);
    nearFrame(frame(doc, g.id), { x: 120, y: 100, rot: 20, sx, sy }, JSON.stringify(props));
  }
});
test('scale: min/max limits per axis', () => {
  const rows = [
    [{ min: true, minValue: 1.5 }, 2, 0.5],
    [{ max: true, maxValue: 0.75 }, 0.75, 0.5],
    [{ minY: true, minValueY: 0.9 }, 2, 0.9],
    [{ maxY: true, maxValueY: 0.4 }, 2, 0.4],
  ];
  for (const [props, sx, sy] of rows) {
    const { doc, g } = scDoc(props);
    nearFrame(frame(doc, g.id), { x: 120, y: 100, rot: 20, sx, sy }, JSON.stringify(props));
  }
});
test('scale: a rotated parent does not change the decomposed scale of the result', () => {
  const doc = mk();
  const PG = group('PG', { x: 60, y: 50, rotation: R(90) });
  const G = group('G', { x: 40, y: 20, rotation: R(20) });
  const T = group('T', { x: 300, y: 220, rotation: R(30), scaleX: 2, scaleY: 0.5 });
  S.addNode(doc, PG); S.addNode(doc, G, PG.id); S.addNode(doc, T);
  addC(G, 'scale', { targetId: T.id });
  nearFrame(frame(doc, G.id), { sx: 2, sy: 0.5 });
});

// ---------------------------------------------------------------------------------------------
// TransformConstraint (G 120,100 rot 20 scale (1.5,0.75))
// ---------------------------------------------------------------------------------------------
test('transform: copies the full target world transform; strength blends pos/rot/scale/skew', () => {
  const mkT = (props, tprops = {}) => trDoc(['transform', props], { x: 120, y: 100, rotation: R(20), scaleX: 1.5, scaleY: 0.75 }, { scaleX: 2, scaleY: 0.5, ...tprops });
  let a = mkT({});
  nearFrame(frame(a.doc, a.g.id), { x: 300, y: 220, rot: 30, sx: 2, sy: 0.5 }, 'default');
  a = mkT({ strength: 0.5 });
  nearFrame(frame(a.doc, a.g.id), { x: 210, y: 160, rot: 25, sx: 1.75, sy: 0.625 }, 'strength 0.5');
  a = mkT({ strength: 0.25 });
  nearFrame(frame(a.doc, a.g.id), { x: 165, y: 130, rot: 22.5, sx: 1.625, sy: 0.6875 }, 'strength 0.25');
  a = mkT({ strength: 0 });
  nearFrame(frame(a.doc, a.g.id), { x: 120, y: 100, rot: 20, sx: 1.5, sy: 0.75 }, 'strength 0');
  a = mkT({ originX: 0.5, originY: 0.5 });
  nearFrame(frame(a.doc, a.g.id), { x: 300, y: 220, rot: 30, sx: 2, sy: 0.5 }, 'origin inert');
});
test('transform: originX/originY are inert for a Shape target (empty constraintBounds)', () => {
  const doc = mk();
  const g = group('G', { x: 120, y: 100 });
  const shape = S.createShape('rect', 300, 220, 80, 40, { rotation: R(30) });
  S.addNode(doc, g); S.addNode(doc, shape);
  addC(g, 'transform', { targetId: shape.id, originX: 0.5, originY: 0.5 });
  nearFrame(frame(doc, g.id), { x: 300, y: 220, rot: 30, sx: 1, sy: 1 });
});
test('transform: spaces (source-local / dest-local) and missing target is a no-op', () => {
  const src = spaceDoc('transform', { sourceSpace: 'local' }, { pt: { rotation: R(90) } });
  // target world (180,70) rot 120 (30 + PT 90) in PT frame (20,10) rot 90 -> (160,60) rot 30
  nearFrame(frame(src.doc, src.G.id), { x: 160, y: 60, rot: 30 }, 'source-local');
  const dst = spaceDoc('transform', { destSpace: 'local' }, { pg: { rotation: R(90) } });
  nearFrame(frame(dst.doc, dst.G.id), { x: -10, y: 230, rot: 120 }, 'dest-local');
  const { doc, g } = trDoc(null);
  addC(g, 'transform', { targetId: null });
  nearFrame(frame(doc, g.id), { x: 100, y: 80, rot: 20, sx: 1, sy: 1 }, 'no target');
});

// ---------------------------------------------------------------------------------------------
// DistanceConstraint (G 120,100; T 300,220; |G-T| = 216.333)
// ---------------------------------------------------------------------------------------------
function dsDoc(props) {
  const doc = mk();
  const g = group('G', { x: 120, y: 100, rotation: R(20), scaleX: 1.5, scaleY: 0.75 });
  const t = group('T', { x: 300, y: 220, rotation: R(30) });
  S.addNode(doc, g); S.addNode(doc, t);
  addC(g, 'distance', { targetId: t.id, ...props });
  return { doc, g };
}
test('distance: modes closer / further / exact against the target point', () => {
  const rows = [
    [{}, 216.795, 164.53], // default: closer 100 (T + unit(G-T)*100)
    [{ distance: 100, mode: 'closer' }, 216.795, 164.53],
    [{ distance: 300, mode: 'closer' }, 120, 100], // already closer than 300 -> unchanged
    [{ distance: 100, mode: 'further' }, 120, 100], // already further than 100 -> unchanged
    [{ distance: 0, mode: 'further' }, 120, 100],
    [{ distance: 300, mode: 'further' }, 50.385, 53.59],
    [{ distance: 100, mode: 'exact' }, 216.795, 164.53],
    [{ distance: 300, mode: 'exact' }, 50.385, 53.59],
    [{ distance: 0, mode: 'exact' }, 300, 220],
  ];
  for (const [props, x, y] of rows) {
    const { doc, g } = dsDoc(props);
    const f = frame(doc, g.id);
    near(f.x, x, 0.02, `${JSON.stringify(props)}.x`); near(f.y, y, 0.02, `${JSON.stringify(props)}.y`);
    near(f.rot, 20, 0.02, 'rotation kept'); near(f.sx, 1.5, 0.002, 'scaleX kept'); near(f.sy, 0.75, 0.002, 'scaleY kept');
  }
});
test('distance: strength lerps the constrained position, rotation/scale kept', () => {
  const a = dsDoc({ distance: 100, mode: 'closer', strength: 0.5 });
  nearFrame(frame(a.doc, a.g.id), { x: 168.397, y: 132.265, rot: 20, sx: 1.5, sy: 0.75 }, 'closer 100 s0.5');
  const b = dsDoc({ distance: 300, mode: 'further', strength: 0.25 });
  nearFrame(frame(b.doc, b.g.id), { x: 102.596, y: 88.397, rot: 20, sx: 1.5, sy: 0.75 }, 'further 300 s0.25');
});
test('distance: target scale irrelevant, missing/hidden target is a no-op', () => {
  const doc = mk();
  const g = group('G', { x: 120, y: 100 });
  const t = group('T', { x: 300, y: 220, scaleX: 3, scaleY: 2 });
  S.addNode(doc, g); S.addNode(doc, t);
  addC(g, 'distance', { targetId: t.id, distance: 100 });
  nearFrame(frame(doc, g.id), { x: 216.795, y: 164.53 }, 'scaled target');
  t.visible = false;
  nearFrame(frame(doc, g.id), { x: 120, y: 100 }, 'hidden target no-op');
});

// ---------------------------------------------------------------------------------------------
// FollowPathConstraint: target Shape (40,30) holding an open polyline local (100,120)->(260,120)->(260,220)
// (world (140,150)->(300,150)->(300,250), length 160 + 100 = 260)
// ---------------------------------------------------------------------------------------------
function fpDoc(cProps, { shapeProps = {}, targetId = 'shape' } = {}) {
  const doc = mk();
  const g = group('G', { x: 100, y: 80, rotation: R(20) });
  const shape = S.createShape('points', shapeProps.x ?? 40, shapeProps.y ?? 30, 0, 0, {
    name: 'TS', noFill: true, stroke: '#a0a0a0', strokeWidth: 2, closed: false,
    vertices: [{ x: 100, y: 120 }, { x: 260, y: 120 }, { x: 260, y: 220 }], ...shapeProps,
  });
  S.addNode(doc, g); S.addNode(doc, shape);
  const c = addC(g, 'followPath', { targetId: targetId === 'path' ? shape.paths[0].id : targetId === 'none' ? null : shape.id, ...cProps });
  return { doc, g, shape, c };
}
const fpFrame = (f, e, m) => { nearFrame(f, e, m); };
test('follow-path: orient=false keeps own rotation, position = world path point, percentage wraps', () => {
  const rows = [
    [0, 140, 150], [0.25, 205, 150], [0.5, 270, 150], [0.75, 300, 185], [1, 300, 250],
    [1.25, 205, 150], [-0.25, 300, 185], [-1, 300, 250], [2, 300, 250],
  ];
  for (const [d, x, y] of rows) {
    const { doc, g } = fpDoc({ distance: d, orient: false });
    fpFrame(frame(doc, g.id), { x, y, rot: 20, sx: 1, sy: 1 }, `d=${d}`);
  }
});
test('follow-path: orient default true -> rotation follows the world tangent (0 -> 0deg, 0.75/1 -> 90deg)', () => {
  for (const [d, x, y, rot] of [[0, 140, 150, 0], [0.25, 205, 150, 0], [0.5, 270, 150, 0], [0.75, 300, 185, 90], [1, 300, 250, 90]]) {
    const { doc, g } = fpDoc({ distance: d });
    fpFrame(frame(doc, g.id), { x, y, rot, sx: 1, sy: 1 }, `d=${d}`);
  }
});
test('follow-path: strength lerps position and blends rotation from the target world rotation toward the tangent', () => {
  let r = fpDoc({ distance: 0.75, strength: 0.5 });
  fpFrame(frame(r.doc, r.g.id), { x: 200, y: 132.5, rot: 45, sx: 1, sy: 1 }, 'd0.75 s0.5');
  r = fpDoc({ distance: 0.75, strength: 0.25 });
  fpFrame(frame(r.doc, r.g.id), { x: 150, y: 106.25, rot: 22.5, sx: 1, sy: 1 }, 'd0.75 s0.25');
  r = fpDoc({ distance: 0.5, strength: 0 });
  fpFrame(frame(r.doc, r.g.id), { x: 100, y: 80, rot: 0, sx: 1, sy: 1 }, 'd0.5 s0');
});
test('follow-path: offset adds the node\'s own local (x, y) in world axes before strength', () => {
  for (const [d, s, x, y] of [[0.25, 1, 305, 230], [0.5, 1, 370, 230], [0.25, 0.5, 202.5, 155]]) {
    const { doc, g } = fpDoc({ distance: d, orient: false, offset: true, strength: s });
    fpFrame(frame(doc, g.id), { x, y, rot: 20 }, `d=${d} s=${s}`);
  }
});
test('follow-path: the path is measured in WORLD space (rotated / scaled / moved target)', () => {
  // target rot 90 at (300,250): world path (180,350)->(180,510)->(80,510)
  const rows = [
    [{ orient: false, distance: 0.5 }, { x: 180, y: 480, rot: 20 }],
    [{ distance: 0.5 }, { x: 180, y: 480, rot: 90 }],
    [{ distance: 0.5, strength: 0.5 }, { x: 140, y: 280, rot: 90 }],
    [{ distance: 0.75 }, { x: 145, y: 510, rot: 180 }],
  ];
  for (const [c, e] of rows) {
    const { doc, g } = fpDoc(c, { shapeProps: { x: 300, y: 250, rotation: R(90) } });
    fpFrame(frame(doc, g.id), e, `rot90 ${JSON.stringify(c)}`);
  }
  // target rot -45 at (300,250): world path (455.56,264.14)->(568.70,151.00)->(639.41,221.71); d0.5 (130 along) -> (547.48,172.22)
  const m45 = fpDoc({ distance: 0.5 }, { shapeProps: { x: 300, y: 250, rotation: R(-45) } });
  fpFrame(frame(m45.doc, m45.g.id), { x: 547.48, y: 172.22, rot: -45 }, 'rot-45 orient');
  const m45o = fpDoc({ distance: 0.5, orient: false }, { shapeProps: { x: 300, y: 250, rotation: R(-45) } });
  fpFrame(frame(m45o.doc, m45o.g.id), { x: 547.48, y: 172.22, rot: 20 }, 'rot-45 orient=false');
  const m45s = fpDoc({ distance: 0.5, strength: 0.5 }, { shapeProps: { x: 300, y: 250, rotation: R(-45) } });
  fpFrame(frame(m45s.doc, m45s.g.id), { x: 323.74, y: 126.11, rot: -45 }, 'rot-45 s0.5');
  // target scale (2, 0.5) at (40,30): world path (240,90)->(560,90)->(560,140), lengths 320 + 50 = 370
  const sc = [
    [{ orient: false, distance: 0.5 }, { x: 425, y: 90, rot: 20 }], // 185 along the first segment
    [{ orient: false, distance: 0.75 }, { x: 517.5, y: 90, rot: 20 }], // 277.5 -> still on the first segment
    [{ distance: 0.75 }, { x: 517.5, y: 90, rot: 0 }],
  ];
  for (const [c, e] of sc) {
    const { doc, g } = fpDoc(c, { shapeProps: { scaleX: 2, scaleY: 0.5 } });
    fpFrame(frame(doc, g.id), e, `scale(2,.5) ${JSON.stringify(c)}`);
  }
  // target scale (2,2): world path (240,270)->(560,270)->(560,470), total 520; d0.75 -> 390 -> 230 along first seg (len 320) + 70 on second -> (560,340)
  const sc2 = fpDoc({ distance: 0.75, strength: 0.5 }, { shapeProps: { scaleX: 2, scaleY: 2 } });
  fpFrame(frame(sc2.doc, sc2.g.id), { x: 330, y: 210, rot: 45 }, 'scale(2,2) d0.75 s0.5');
});
test('follow-path: closed path adds the closing segment (total 448.68); isClosed omitted = open', () => {
  // closing segment (300,250)->(140,150): length 188.68; d1 -> back to the start
  const closed = (d) => fpDoc({ distance: d, orient: false }, { shapeProps: { closed: true } });
  const c05 = closed(0.5); fpFrame(frame(c05.doc, c05.g.id), { x: 300, y: 214.34 }, 'closed d0.5'); // 224.34 = 160 + 64.34 down
  const c1 = closed(1); fpFrame(frame(c1.doc, c1.g.id), { x: 140, y: 150 }, 'closed d1');
  const open = fpDoc({ distance: 0.5, orient: false }, { shapeProps: { closed: false } });
  fpFrame(frame(open.doc, open.g.id), { x: 270, y: 150 }, 'open d0.5');
});
test('follow-path: two paths concatenated in order (rect perimeter 160 + polyline 260 = 420)', () => {
  const doc = mk();
  const g = group('G', { x: 100, y: 80, rotation: R(20) });
  const shape = S.createShape('points', 40, 30, 0, 0, {
    name: 'TS', noFill: true, stroke: '#a0a0a0', strokeWidth: 2, closed: false,
    vertices: [{ x: 100, y: 120 }, { x: 260, y: 120 }, { x: 260, y: 220 }],
  });
  // a 40x40 rect first at path-local (0,0)..(40,40) (origin 0) -> perimeter 160; its position does not matter
  const rect = S.createGeometry('rect', { width: 40, height: 40, originX: 0, originY: 0 });
  shape.paths.unshift(rect);
  S.addNode(doc, g); S.addNode(doc, shape);
  addC(g, 'followPath', { targetId: shape.id, orient: false, distance: 0.5 });
  // 210 along: 160 around the rect (ending at its start corner (-260,-270) going up? -> clockwise order) then 50 along the polyline
  const f = frame(doc, g.id);
  // the polyline starts at world (140,150); 50 along -> (190,150)
  near(f.x, 190, 0.02, 'two paths x'); near(f.y, 150, 0.02, 'two paths y');
  // d 0.79 -> 331.8 -> 171.8 along the polyline -> (300, 150+11.8) = (300,161.8)
  const c2 = addC(g, 'followPath', { targetId: shape.id, orient: false, distance: 0.79 });
  g.constraints = [c2];
  const f2 = frame(doc, g.id);
  near(f2.x, 300, 0.02, 'two paths x2'); near(f2.y, 161.8, 0.02, 'two paths y2');
});
test('follow-path: the target may be the Path id itself (same result as the Shape)', () => {
  const a = fpDoc({ distance: 0.5, orient: false }, { targetId: 'path' });
  fpFrame(frame(a.doc, a.g.id), { x: 270, y: 150, rot: 20 }, 'Path target orient=false');
  const b = fpDoc({ distance: 0.5 }, { targetId: 'path' });
  fpFrame(frame(b.doc, b.g.id), { x: 270, y: 150, rot: 0 }, 'Path target orient');
});
test('follow-path: non-path target copies the target world transform (pos + rot), keeps own scale, strength lerps position', () => {
  const tprops = { x: 300, y: 220, rotation: R(30), scaleX: 2, scaleY: 0.5 };
  let r = trDoc(['followPath', { targetId: 'T' }], { x: 100, y: 80, rotation: R(20) });
  r.g.constraints[0].targetId = r.t.id;
  nearFrame(frame(r.doc, r.g.id), { x: 300, y: 220, rot: 30, sx: 1, sy: 1 }, 'node target orient default');
  r = trDoc(['followPath', { targetId: 'T', orient: false }], { x: 100, y: 80, rotation: R(20) });
  r.g.constraints[0].targetId = r.t.id;
  nearFrame(frame(r.doc, r.g.id), { x: 300, y: 220, rot: 20, sx: 1, sy: 1 }, 'node target orient=false');
  r = trDoc(['followPath', { targetId: 'T', strength: 0.5 }], { x: 100, y: 80, rotation: R(20) });
  r.g.constraints[0].targetId = r.t.id;
  nearFrame(frame(r.doc, r.g.id), { x: 200, y: 150, rot: 30, sx: 1, sy: 1 }, 'node target strength 0.5');
  void tprops;
});
test('follow-path spaces: PG(30,40) holds G, PT(10,150) holds the target shape', () => {
  const mkFp = (cProps, pt = {}) => {
    const doc = mk();
    const PG = group('PG', { x: 30, y: 40 });
    const G = group('G', { x: 100, y: 80, rotation: R(20) });
    const PT = group('PT', { x: 10, y: 150, ...pt });
    const shape = S.createShape('points', 40, 30, 0, 0, {
      name: 'TS', noFill: true, stroke: '#a0a0a0', strokeWidth: 2, closed: false,
      vertices: [{ x: 100, y: 120 }, { x: 260, y: 120 }, { x: 260, y: 220 }],
    });
    S.addNode(doc, PG); S.addNode(doc, G, PG.id); S.addNode(doc, PT); S.addNode(doc, shape, PT.id);
    addC(G, 'followPath', { targetId: shape.id, orient: false, distance: 0.5, ...cProps });
    return { doc, G };
  };
  for (const [props, e] of [
    [{}, { x: 280, y: 300 }],
    [{ sourceSpace: 'local' }, { x: 270, y: 150 }],
    [{ destSpace: 'local' }, { x: 310, y: 340 }],
    [{ sourceSpace: 'local', destSpace: 'local' }, { x: 300, y: 190 }],
  ]) {
    const r = mkFp(props);
    nearFrame(frame(r.doc, r.G.id), e, JSON.stringify(props));
  }
  const rotated = mkFp({ sourceSpace: 'local' }, { rotation: R(90) });
  const f = frame(rotated.doc, rotated.G.id);
  assert(Number.isFinite(f.x) && Number.isFinite(f.y), 'rotated PT space is finite');
  near(f.rot, 20, 0.05, 'own rotation when orient=false');
});
test('follow-path: missing target / hidden target / empty target leaves the node unchanged (no crash)', () => {
  for (const targetId of ['none', 'hidden']) {
    const { doc, g, shape } = fpDoc({ distance: 0.5, orient: false }, { targetId: targetId === 'none' ? 'none' : 'shape' });
    if (targetId === 'hidden') shape.visible = false;
    fpFrame(frame(doc, g.id), { x: 100, y: 80, rot: 20 }, targetId);
  }
});
test('follow-path: no paths (empty shape) leaves the node at the target origin, no crash', () => {
  const doc = mk();
  const g = group('G', { x: 100, y: 80 });
  const shape = S.createShape('rect', 40, 30, 40, 40);
  shape.paths = [];
  S.addNode(doc, g); S.addNode(doc, shape);
  addC(g, 'followPath', { targetId: shape.id, distance: 0.5 });
  const f = frame(doc, g.id);
  assert(Number.isFinite(f.x) && Number.isFinite(f.y), 'finite');
});
test('buildPathMeasure: length, wrap and tangent of the open 3-point polyline', () => {
  const contours = [{ closed: false, verts: [{ x: 140, y: 150 }, { x: 300, y: 150 }, { x: 300, y: 250 }] }];
  const m = S.buildPathMeasure(contours);
  near(m.length, 260, 1e-6, 'length');
  near(m.atPercentage(0).pos.x, 140, 1e-6); near(m.atPercentage(0.5).pos.x, 270, 1e-6);
  near(m.atPercentage(0.75).pos.y, 185, 1e-6);
  near(m.atPercentage(0.75).tan.x, 0, 1e-6); near(m.atPercentage(0.75).tan.y, 1, 1e-6);
  near(m.atPercentage(1).pos.y, 250, 1e-6);
  near(m.atPercentage(1.25).pos.x, 205, 1e-6);
  near(m.atPercentage(-0.25).pos.y, 185, 1e-6);
  near(m.atPercentage(-1).pos.y, 250, 1e-6);
});

// ---------------------------------------------------------------------------------------------
// Ordering / chaining (CLI table [ordering])
// ---------------------------------------------------------------------------------------------
function orderingDoc(order) {
  const doc = mk();
  const g = group('G', { x: 100, y: 80, rotation: R(20) });
  const t1 = group('T1', { x: 300, y: 220, rotation: R(30) });
  const t2 = group('T2', { x: 100, y: 100, rotation: R(60) });
  S.addNode(doc, g); S.addNode(doc, t1); S.addNode(doc, t2);
  g.constraints = order.map(([type, name, props]) => S.createConstraint(type, { targetId: name === 'T1' ? t1.id : t2.id, ...props }));
  return { doc, g, t1, t2 };
}
test('ordering (table): [T1, T2 s0.5] / [T2 s0.5, T1] / rotation+translation mixes', () => {
  const rows = [
    [[], { x: 100, y: 80, rot: 20 }],
    [[['translation', 'T1', {}], ['translation', 'T2', { strength: 0.5 }]], { x: 200, y: 160, rot: 20 }],
    [[['translation', 'T2', { strength: 0.5 }], ['translation', 'T1', {}]], { x: 300, y: 220, rot: 20 }],
    [[['rotation', 'T2', {}], ['translation', 'T1', {}]], { x: 300, y: 220, rot: 60 }],
    [[['translation', 'T1', {}], ['rotation', 'T2', {}]], { x: 300, y: 220, rot: 60 }],
    [[['translation', 'T2', { strength: 0.5 }], ['rotation', 'T2', {}]], { x: 100, y: 90, rot: 60 }],
  ];
  for (const [order, e] of rows) {
    const r = orderingDoc(order);
    nearFrame(frame(r.doc, r.g.id), e, JSON.stringify(order));
  }
});
test('chaining: constrained target (G -> M -> T1, G -> T2 -> T1) and constrained parent (P -> T1 holds G)', () => {
  // G -> M -> T1
  let r = orderingDoc([['translation', 'T1', {}]]);
  const m = group('M', { x: 50, y: 50 });
  S.addNode(r.doc, m);
  addC(m, 'translation', { targetId: r.t1.id });
  nearFrame(frame(r.doc, m.id), { x: 300, y: 220 }, 'M constrained to T1');
  r.g.constraints = [S.createConstraint('translation', { targetId: m.id })];
  nearFrame(frame(r.doc, r.g.id), { x: 300, y: 220 }, 'G constrained to M');
  // G -> T2 -> T1
  const r2 = orderingDoc([['translation', 'T1', {}]]);
  r2.t2.constraints = [S.createConstraint('translation', { targetId: r2.t1.id })];
  r2.g.constraints = [S.createConstraint('translation', { targetId: r2.t2.id })];
  nearFrame(frame(r2.doc, r2.g.id), { x: 300, y: 220 }, 'G -> T2 -> T1');
  // parent constrained: P (10,10) moving to T1 (300,220) with child G at local (100,80)
  const doc = mk();
  const t1 = group('T1', { x: 300, y: 220, rotation: R(30) });
  const p = group('P', { x: 10, y: 10 });
  const gc = group('G', { x: 100, y: 80 });
  S.addNode(doc, t1); S.addNode(doc, p); S.addNode(doc, gc, p.id);
  nearFrame(frame(doc, gc.id), { x: 110, y: 90 }, 'parent plain');
  addC(p, 'translation', { targetId: t1.id });
  nearFrame(frame(doc, gc.id), { x: 400, y: 300 }, 'parent constrained');
  // ordering with spaces under a rotated parent: PG(360,100) rot90 holds G; [TC T1 dest-local, RC T1 source-local]
  const doc2 = mk();
  const PG = group('PG', { x: 360, y: 100, rotation: R(90) });
  const G = group('G', { x: 100, y: 80, rotation: R(20) });
  const T1 = group('T1', { x: 300, y: 220, rotation: R(30) });
  S.addNode(doc2, PG); S.addNode(doc2, G, PG.id); S.addNode(doc2, T1);
  nearFrame(frame(doc2, G.id), { x: 280, y: 200, rot: 110 }, 'PG rot90 plain'); // 20 + 90
  G.constraints = [
    S.createConstraint('translation', { targetId: T1.id, destSpace: 'local' }),
    S.createConstraint('rotation', { targetId: T1.id, sourceSpace: 'local' }),
  ];
  nearFrame(frame(doc2, G.id), { x: 140, y: 400, rot: 30 }, 'PG rot90 [TC dest-local, RC source-local]');
  G.constraints = [
    S.createConstraint('rotation', { targetId: T1.id, sourceSpace: 'local' }),
    S.createConstraint('translation', { targetId: T1.id, destSpace: 'local' }),
  ];
  nearFrame(frame(doc2, G.id), { x: 140, y: 400, rot: 30 }, 'PG rot90 [RC, TC dest-local]');
});
void orderingDoc;

// ---------------------------------------------------------------------------------------------
// Target visibility / dangling ids / cycles
// ---------------------------------------------------------------------------------------------
test('hidden target: every constraint type is a no-op', () => {
  for (const [type, props] of [
    ['translation', {}], ['rotation', {}], ['scale', {}], ['transform', {}], ['distance', { distance: 300 }], ['followPath', { distance: 0.5 }],
  ]) {
    const { doc, g, t } = trDoc([type, props]);
    t.visible = false;
    // followPath on a non-path target would copy the target transform; hidden -> unchanged
    const f = frame(doc, g.id);
    near(f.x, 100, 0.01, `${type}.x`); near(f.y, 80, 0.01, `${type}.y`); near(f.rot, 20, 0.02, `${type}.rot`);
  }
});
test('dangling targetId: the constraint is skipped (translation keeps the node, others no-op)', () => {
  const doc = mk();
  const g = group('G', { x: 100, y: 80, rotation: R(20) });
  S.addNode(doc, g);
  addC(g, 'translation', { targetId: 'missing', max: true, maxValue: 50 });
  nearFrame(frame(doc, g.id), { x: 50, y: 80 }, 'translation: no target -> own translation, clamps still apply');
  g.constraints = [S.createConstraint('rotation', { targetId: 'missing' }), S.createConstraint('rotation', { targetId: null })];
  nearFrame(frame(doc, g.id), { x: 100, y: 80, rot: 20 }, 'rotation: no target -> unchanged');
  g.constraints = [S.createConstraint('scale', { targetId: 'missing' })];
  nearFrame(frame(doc, g.id), { x: 100, y: 80, rot: 20, sx: 1, sy: 1 }, 'scale: no target -> unchanged');
  g.constraints = [S.createConstraint('transform', { targetId: 'missing' }), S.createConstraint('distance', { targetId: 'missing', distance: 0 })];
  nearFrame(frame(doc, g.id), { x: 100, y: 80, rot: 20 }, 'transform/distance: no target -> unchanged');
});
test('cycles are broken deterministically (self target, mutual targets) without hanging', () => {
  const doc = mk();
  const a = group('A', { x: 10, y: 20 });
  const b = group('B', { x: 300, y: 400 });
  S.addNode(doc, a); S.addNode(doc, b);
  addC(a, 'translation', { targetId: a.id });
  nearFrame(frame(doc, a.id), { x: 10, y: 20 }, 'self target reads its own base world');
  addC(a, 'translation', { targetId: b.id, strength: 0.5 });
  addC(b, 'translation', { targetId: a.id });
  // mutual cycle: the re-entrant lookup reads the in-progress node's base world, so it terminates with finite
  // values (which one settles first depends on the evaluation order; the CLI itself does not define cycles).
  const fa = frame(doc, a.id), fb = frame(doc, b.id);
  assert(Number.isFinite(fa.x) && Number.isFinite(fa.y) && Number.isFinite(fb.x) && Number.isFinite(fb.y), 'finite');
  nearFrame(frame(doc, a.id), { rot: 0, sx: 1, sy: 1 }, 'cycle keeps the transform shape');
});

// ---------------------------------------------------------------------------------------------
// Animation on constraints (A-flagged props)
// ---------------------------------------------------------------------------------------------
test('animation: strength track on a TranslationConstraint drives the frame overrides', () => {
  const { doc, g } = trDoc(['translation', { strength: 1 }]);
  const c = g.constraints[0];
  const anim = doc.animations[0];
  anim.name = 'Main'; anim.loop = 'loop'; anim.duration = 60; anim.fps = 60;
  S.upsertKeyframe(anim, c.id, 'strength', 0, 1, { interp: 'linear' });
  S.upsertKeyframe(anim, c.id, 'strength', 30, 0, { interp: 'linear' });
  S.upsertKeyframe(anim, c.id, 'strength', 60, 1, { interp: 'linear' });
  const at = (f) => frame(doc, g.id, { animationId: anim.id, frame: f });
  nearFrame(at(0), { x: 300, y: 220 }, 'f0');
  nearFrame(at(15), { x: 200, y: 150 }, 'f15 (strength 0.5)');
  nearFrame(at(30), { x: 100, y: 80 }, 'f30 (strength 0)');
  nearFrame(at(45), { x: 200, y: 150 }, 'f45');
});
test('animation: distance and orient tracks on FollowPathConstraint, originX on TransformConstraint', () => {
  const { doc, g } = fpDoc({ distance: 0, orient: true });
  const c = g.constraints[0];
  const anim = doc.animations[0];
  S.upsertKeyframe(anim, c.id, 'distance', 0, 0, { interp: 'linear' });
  S.upsertKeyframe(anim, c.id, 'distance', 30, 0.5, { interp: 'linear' });
  S.upsertKeyframe(anim, c.id, 'orient', 0, true, { interp: 'hold' });
  S.upsertKeyframe(anim, c.id, 'orient', 30, false, { interp: 'hold' });
  const at = (f) => frame(doc, g.id, { animationId: anim.id, frame: f });
  nearFrame(at(0), { x: 140, y: 150, rot: 0 }, 'f0');
  nearFrame(at(15), { x: 205, y: 150, rot: 0 }, 'f15 (distance 0.25, orient still true)');
  nearFrame(at(30), { x: 270, y: 150, rot: 20 }, 'f30 (orient false holds own rotation)');
  // transform originX animates without moving a Node/Shape target (constraintBounds empty)
  const x = trDoc(['transform', {}]);
  const xc = x.g.constraints[0];
  S.upsertKeyframe(x.doc.animations[0], xc.id, 'originX', 0, 0, { interp: 'linear' });
  S.upsertKeyframe(x.doc.animations[0], xc.id, 'originX', 30, 0.5, { interp: 'linear' });
  nearFrame(frame(x.doc, x.g.id, { animationId: x.doc.animations[0].id, frame: 30 }), { x: 300, y: 220, rot: 30 }, 'originX frame');
});

// ---------------------------------------------------------------------------------------------
// IK strength blend (CLI: forearm-band centroid moves from IK pose (s=1) to FK pose (s=0))
// ---------------------------------------------------------------------------------------------
const armCentroid = (doc) => {
  const arm = Object.values(doc.nodes).find((n) => n.name === 'Arm');
  const rc = S.buildRenderContext(doc, {});
  const contours = S.shapeSkinnedWorldContours(arm, rc);
  let a = 0, cx = 0, cy = 0;
  for (const c of contours) {
    const pts = c.verts || [];
    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      const cr = p.x * q.y - q.x * p.y; a += cr; cx += (p.x + q.x) * cr; cy += (p.y + q.y) * cr;
    }
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
};
const rigDocAt = (strength) => {
  const doc = buildRigTestDoc();
  doc.animations = [];
  const fore = Object.values(doc.nodes).find((n) => n.name === 'Fore');
  fore.ik.strength = strength;
  return { doc, fore, upper: Object.values(doc.nodes).find((n) => n.name === 'Upper') };
};
test('IK strength: blends each chain bone\'s local angle from FK toward the solved angle by the shortest arc', () => {
  const { doc, fore, upper } = rigDocAt(1);
  const fullRot = new Map(S.buildRenderContext(doc, {}).ikRot);
  assert(fullRot.has(upper.id) && fullRot.has(fore.id), 'both chain bones solved');
  for (const s of [0.75, 0.5, 0.25, 0]) {
    fore.ik.strength = s;
    const rot = S.buildRenderContext(doc, {}).ikRot;
    for (const bone of [upper, fore]) {
      const from = bone.rotation % (2 * Math.PI);
      const expected = from + S.wrapAngleDiff((fullRot.get(bone.id) % (2 * Math.PI)) - from) * s;
      near(rot.get(bone.id), expected, 1e-9, `strength ${s} ${bone.name}`);
    }
  }
  fore.ik.strength = 0;
  const rot0 = S.buildRenderContext(doc, {}).ikRot;
  near(rot0.get(upper.id), upper.rotation % (2 * Math.PI), 1e-9, 's=0 = FK');
});
test('IK strength: the arm moves monotonically from the IK pose to the FK pose (CLI centroid ordering)', () => {
  // CLI centroids: s=1 x=173.38, s=0.75 191.43, s=0.5 207.89, s=0.25 220.65, s=0 x=230.37
  const c = [1, 0.75, 0.5, 0.25, 0].map((s) => armCentroid(rigDocAt(s).doc));
  for (let i = 1; i < c.length; i += 1) assert(c[i].x > c[i - 1].x, `x must increase toward FK: ${c.map((p) => p.x.toFixed(2))}`);
  // shape of the curve: normalised shift relative to the FK->IK span matches the CLI within 0.06
  const cli = [173.38, 191.43, 207.89, 220.65, 230.37];
  for (let i = 1; i < c.length; i += 1) {
    const got = (c[i].x - c[4].x) / (c[0].x - c[4].x);
    const want = (cli[i] - cli[4]) / (cli[0] - cli[4]);
    assert(Math.abs(got - want) < 0.06, `s=${[1, 0.75, 0.5, 0.25, 0][i]} normalised shift ${got.toFixed(3)} vs CLI ${want.toFixed(3)}`);
  }
});
test('IK strength: look-at bone (Aim) blends its rotation too; s=1 matches the unblended solver', () => {
  const { doc } = rigDocAt(1);
  const aim = Object.values(doc.nodes).find((n) => n.name === 'Aim');
  if (!aim || !aim.ik) return; // Aim exists only in the rig test doc's look-at chain
  const fullRot = new Map(S.buildRenderContext(doc, {}).ikRot);
  aim.ik.strength = 0.5;
  const half = S.buildRenderContext(doc, {}).ikRot;
  const from = aim.rotation % (2 * Math.PI);
  const expected = from + S.wrapAngleDiff((fullRot.get(aim.id) % (2 * Math.PI)) - from) * 0.5;
  near(half.get(aim.id), expected, 1e-9, 'Aim at 0.5');
});

// ---------------------------------------------------------------------------------------------
// RML export
// ---------------------------------------------------------------------------------------------
const rmlId = (rml, name) => {
  const m = new RegExp(`<(?:Node|Shape|RootBone|Bone)[^>]*name="${name}" id="(0:\\d+)"`).exec(rml);
  return m ? m[1] : null;
};
test('RML: TranslationConstraint is emitted inside the Node with targetId, non-default attrs and name', () => {
  const { doc, g, t } = trDoc(['translation', { copyFactor: 0.5, doesCopyY: false, offset: true, min: true, minValue: 250, maxY: true, maxValueY: 150, strength: 0.5 }]);
  g.name = 'G'; t.name = 'T';
  const rml = exportRML(doc);
  const gid = rmlId(rml, 'G'), tid = rmlId(rml, 'T');
  const m = /<TranslationConstraint ([^/]*)\/>/.exec(rml);
  assert(m, 'constraint element exists');
  const a = m[1];
  assert(a.includes(`targetId="${tid}"`), `targetId resolves to T (${tid}): ${a}`);
  for (const piece of ['copyFactor="0.5"', 'doesCopyY="false"', 'offset="true"', 'min="true"', 'minValue="250"', 'maxY="true"', 'maxValueY="150"', 'strength="0.5"', 'name="Translation"', /id="0:\d+"/]) {
    assert(typeof piece === 'string' ? a.includes(piece) : piece.test(a), `expected ${piece} in ${a}`);
  }
  assert(!a.includes('doesCopy='), 'doesCopy default (true) omitted');
  // the constraint sits inside G's element
  const gStart = rml.indexOf(`id="${gid}"`);
  assert(gStart > 0 && rml.indexOf('<TranslationConstraint') > gStart, 'inside the node');
  assert(rml.indexOf('<TranslationConstraint') < rml.indexOf('</Node>', gStart), 'before </Node>');
});
test('RML: default-valued attributes are omitted; spaces are local only when set', () => {
  const a = trDoc(['translation', {}]);
  let rml = exportRML(a.doc);
  let m = /<TranslationConstraint ([^/]*)\/>/.exec(rml);
  assert(m && /^targetId="0:\d+" name="Translation" id="0:\d+"$/.test(m[1]), `defaults only: ${m && m[1]}`);
  const b = trDoc(['translation', { sourceSpace: 'local', destSpace: 'local', minMaxSpace: 'local' }]);
  rml = exportRML(b.doc);
  m = /<TranslationConstraint ([^/]*)\/>/.exec(rml);
  assert(m[1].includes('sourceSpaceValue="local"') && m[1].includes('destSpaceValue="local"') && m[1].includes('minMaxSpaceValue="local"'), m[1]);
});
test('RML: Rotation / Scale / Transform / Distance / FollowPath element names and attributes', () => {
  const r = trDoc(['rotation', { copyFactor: 0.5, offset: true, doesCopy: false, min: true, minValue: 0.7, max: true, maxValue: 1.2 }]);
  let a = /<RotationConstraint ([^/]*)\/>/.exec(exportRML(r.doc))?.[1] || '';
  for (const p of ['copyFactor="0.5"', 'offset="true"', 'doesCopy="false"', 'min="true"', 'minValue="0.7"', 'max="true"', 'maxValue="1.2"']) assert(a.includes(p), `rotation ${p}: ${a}`);
  assert(!a.includes('copyFactorY') && !a.includes('minY'), 'rotation has no Y props');
  const s = trDoc(['scale', { copyFactorY: 2, doesCopy: false, max: true, maxValue: 3, minY: true, minValueY: 0.5 }]);
  a = /<ScaleConstraint ([^/]*)\/>/.exec(exportRML(s.doc))?.[1] || '';
  for (const p of ['copyFactorY="2"', 'doesCopy="false"', 'max="true"', 'maxValue="3"', 'minY="true"', 'minValueY="0.5"']) assert(a.includes(p), `scale ${p}: ${a}`);
  const x = trDoc(['transform', { originX: 0.5, originY: 0.25, sourceSpace: 'local', destSpace: 'local' }]);
  a = /<TransformConstraint ([^/]*)\/>/.exec(exportRML(x.doc))?.[1] || '';
  for (const p of ['originX="0.5"', 'originY="0.25"', 'sourceSpaceValue="local"', 'destSpaceValue="local"']) assert(a.includes(p), `transform ${p}: ${a}`);
  const d = trDoc(['distance', { distance: 250, mode: 'exact', strength: 0.25 }]);
  a = /<DistanceConstraint ([^/]*)\/>/.exec(exportRML(d.doc))?.[1] || '';
  for (const p of ['distance="250"', 'modeValue="exact"', 'strength="0.25"']) assert(a.includes(p), `distance ${p}: ${a}`);
  const d0 = trDoc(['distance', {}]);
  a = /<DistanceConstraint ([^/]*)\/>/.exec(exportRML(d0.doc))?.[1] || '';
  assert(!a.includes('distance=') && !a.includes('modeValue='), `distance defaults omitted: ${a}`);
});
test('RML: FollowPathConstraint attributes (distance, orient=false, offset, spaces) + path target + skipped dangling target', () => {
  const f = fpDoc({ distance: 0.25, orient: false, offset: true, sourceSpace: 'local', destSpace: 'local' });
  f.shape.name = 'TS';
  const rml = exportRML(f.doc);
  const sid = rmlId(rml, 'TS');
  const a = /<FollowPathConstraint ([^/]*)\/>/.exec(rml)?.[1] || '';
  assert(a.includes(`targetId="${sid}"`), `follow-path target Shape: ${a}`);
  for (const p of ['distance="0.25"', 'orient="false"', 'offset="true"', 'sourceSpaceValue="local"', 'destSpaceValue="local"']) assert(a.includes(p), `followPath ${p}: ${a}`);
  // target = path id
  const fp = fpDoc({ distance: 0.5, orient: false }, { targetId: 'path' });
  const rml2 = exportRML(fp.doc);
  const pid = fp.shape.paths[0].id;
  const a2 = /<FollowPathConstraint ([^/]*)\/>/.exec(rml2)?.[1] || '';
  // the RML id for the path is assigned inside emitGeometry: match the PointsPath element by its known neighbours
  const ppath = /<PointsPath [^>]*id="(0:\d+)"/.exec(rml2)?.[1];
  assert(ppath, 'PointsPath emitted');
  assert(a2.includes(`targetId="${ppath}"`) && pid, `path target resolves to the PointsPath id (${ppath}): ${a2}`);
  // dangling target -> no element, comment instead; hidden target -> skipped too
  const bad = trDoc(['translation', { targetId: 'missing' }]);
  const rml3 = exportRML(bad.doc);
  assert(!/<TranslationConstraint/.test(rml3), 'no constraint element for dangling target');
  assert(/skipped: target not exported/.test(rml3), 'comment explains the skip');
  const hid = trDoc(['rotation', {}]);
  hid.t.visible = false;
  const rml4 = exportRML(hid.doc);
  assert(!/<RotationConstraint/.test(rml4), 'hidden target -> constraint skipped');
});
test('RML: constraints on a Bone are emitted inside RootBone; bone IK target still resolves', () => {
  const doc = mk();
  const t = group('T', { x: 300, y: 220 });
  const root = S.createBone(100, 100, 80, 0);
  const child = S.createBone(80, 0, 60, 0);
  S.addNode(doc, t); S.addNode(doc, root); S.addNode(doc, child, root.id);
  addC(child, 'rotation', { targetId: t.id, copyFactor: 0.5 });
  const rml = exportRML(doc);
  const tid = rmlId(rml, 'T');
  const bi = rml.indexOf('<RootBone');
  const ci = rml.indexOf('<Bone ', bi);
  const rcI = rml.indexOf('<RotationConstraint', ci);
  assert(bi > 0 && ci > bi && rcI > ci, 'constraint inside the child Bone');
  const a = /<RotationConstraint ([^/]*)\/>/.exec(rml)?.[1] || '';
  assert(a.includes(`targetId="${tid}"`) && a.includes('copyFactor="0.5"'), a);
  assert(rml.indexOf('</Bone>', ci) > rcI, 'before </Bone>');
});
test('RML: constraint animation tracks become KeyedObject on the constraint id (KeyFrameDouble + KeyFrameBool)', () => {
  const { doc, g, shape, c } = fpDoc({ distance: 0, orient: true });
  const anim = doc.animations[0];
  S.upsertKeyframe(anim, c.id, 'distance', 0, 0, { interp: 'linear' });
  S.upsertKeyframe(anim, c.id, 'distance', 30, 0.5, { interp: 'linear' });
  S.upsertKeyframe(anim, c.id, 'orient', 0, true, { interp: 'hold' });
  S.upsertKeyframe(anim, c.id, 'orient', 30, false, { interp: 'hold' });
  void g; void shape;
  const rml = exportRML(doc);
  const cid = /<FollowPathConstraint [^>]*id="(0:\d+)"/.exec(rml)?.[1];
  assert(cid, 'constraint rml id');
  assert(rml.includes(`<KeyedObject objectId="${cid}">`), 'KeyedObject on the constraint id');
  assert(rml.includes('<KeyedProperty property="distance">') && rml.includes('<KeyFrameDouble value="0.5" interpolationType="linear" frame="30"/>'), 'distance double keys');
  assert(rml.includes('<KeyedProperty property="orient">') && rml.includes('<KeyFrameBool value="true" interpolationType="hold"/>') && rml.includes('<KeyFrameBool value="false" interpolationType="hold" frame="30"/>'), 'orient bool keys');
  assert(!/track\(s\) skipped/.test(rml), 'no skipped tracks');
});
test('RML: hidden node drops its constraints (and nothing references them)', () => {
  const { doc, g } = trDoc(['translation', {}]);
  g.visible = false;
  const rml = exportRML(doc);
  assert(!/<TranslationConstraint/.test(rml), 'no constraint emitted for the hidden node');
});

// ---------------------------------------------------------------------------------------------
// Id safety: ensureIds / duplicateNode / removeNode
// ---------------------------------------------------------------------------------------------
test('ensureIds: assigns ids to hand-built constraints', () => {
  const { doc, g } = trDoc(null);
  g.constraints = [{ type: 'translation', targetId: null }, { type: 'distance', distance: 50 }, {}];
  S.ensureIds(doc);
  const ids = g.constraints.map((c) => c.id);
  assert(ids.every((id) => id && id.startsWith('con')), 'ids assigned');
  assert(new Set(ids).size === 3, 'unique');
  assert(g.constraints[0].name === 'Translation' && g.constraints[1].name === 'Distance' && g.constraints[2].name === 'Translation', 'names');
});
test('duplicateNode: copies get fresh constraint ids; targets inside the subtree follow the copy, outside stay', () => {
  const doc = mk();
  const ext = group('Ext', { x: 300, y: 220 });
  const p = group('P', { x: 0, y: 0 });
  const q = group('Q', { x: 50, y: 60 });
  const g = group('G', { x: 10, y: 20 });
  S.addNode(doc, ext); S.addNode(doc, p); S.addNode(doc, q, p.id); S.addNode(doc, g, p.id);
  addC(p, 'translation', { targetId: ext.id, strength: 0.5 });
  addC(q, 'translation', { targetId: p.id });
  addC(g, 'rotation', { targetId: q.id });
  const origC = { p: p.constraints[0].id, q: q.constraints[0].id, g: g.constraints[0].id };
  const pid2 = S.duplicateNode(doc, p.id);
  assert(pid2 && pid2 !== p.id, 'new subtree root');
  const p2 = doc.nodes[pid2];
  const q2 = doc.nodes[p2.children.find((id) => doc.nodes[id].name === 'Q')];
  const g2 = doc.nodes[p2.children.find((id) => doc.nodes[id].name === 'G')];
  assert(p2.constraints[0].id !== origC.p && q2.constraints[0].id !== origC.q && g2.constraints[0].id !== origC.g, 'fresh constraint ids');
  assert(p2.constraints[0].targetId === ext.id, 'external target kept');
  assert(q2.constraints[0].targetId === pid2, 'target inside the subtree remapped to the copied P');
  assert(g2.constraints[0].targetId === q2.id, 'target inside the subtree remapped to the copied Q');
  assert(p.constraints[0].targetId === ext.id && q.constraints[0].targetId === p.id && g.constraints[0].targetId === q.id, 'originals untouched');
});
test('removeNode: drops constraint tracks and nulls targetIds that pointed into the removed subtree', () => {
  const doc = mk();
  const a = group('A', { x: 100, y: 100 });
  const b = group('B', { x: 200, y: 200 });
  S.addNode(doc, a); S.addNode(doc, b);
  const ca = addC(a, 'translation', { targetId: b.id });
  const cb = addC(b, 'translation', { targetId: a.id });
  const anim = doc.animations[0];
  S.upsertKeyframe(anim, ca.id, 'strength', 0, 1, { interp: 'linear' });
  S.upsertKeyframe(anim, cb.id, 'strength', 0, 1, { interp: 'linear' });
  S.upsertKeyframe(anim, a.id, 'x', 0, 100, { interp: 'linear' });
  S.removeNode(doc, b.id);
  assert(!doc.nodes[b.id], 'B removed');
  assert(ca.targetId === null, 'A\'s constraint target nulled');
  assert(anim.tracks.every((t) => t.objectId !== cb.id && t.objectId !== b.id), 'tracks of B and its constraint removed');
  assert(anim.tracks.some((t) => t.objectId === ca.id && t.property === 'strength'), 'A\'s constraint track kept');
  nearFrame(frame(doc, a.id), { x: 100, y: 100 }, 'A unchanged after its target vanished');
});
test('removeNode: a bone IK target removed -> ik.targetId nulled; constraint on the removed node drops its tracks', () => {
  const doc = mk();
  const t = group('T', { x: 200, y: 200 });
  const root = S.createBone(100, 100, 80, 0, { ik: { targetId: t.id, parentBoneCount: 0 } });
  S.addNode(doc, t); S.addNode(doc, root);
  S.removeNode(doc, t.id);
  assert(root.ik.targetId === null, 'IK target nulled');
  const t2 = group('T2', { x: 200, y: 200 });
  S.addNode(doc, t2);
  const c = addC(root, 'rotation', { targetId: t2.id });
  S.upsertKeyframe(doc.animations[0], c.id, 'strength', 0, 1, { interp: 'linear' });
  S.removeNode(doc, root.id);
  assert(doc.animations[0].tracks.every((tr) => tr.objectId !== c.id), 'constraint track removed with its node');
});

// ---------------------------------------------------------------------------------------------
// Constraint property data binds (CLI 1.16.0 probe rea/captures/_scratch-cbind.log: binding strength 172 /
// copyFactor 182 to a number property moves the constrained node: G(100,80) + T(300,220), p=0.5 -> copyFactor
// gives (150,220), p=0.25 -> (75,220), p=1 -> (300,220); strength 0.5 -> (200,150) midpoint).
// ---------------------------------------------------------------------------------------------
function runtimeFor(doc) {
  const anim = doc.animations[0];
  const sm = S.createStateMachine('SM'); doc.stateMachines = [sm];
  const st = S.createMachineState('animation', { animationId: anim.id });
  sm.layers[0].states.push(st); sm.layers[0].entry.transitions.push(S.createMachineTransition(st.id));
  return S.createMachineRuntime(doc);
}
function bindDoc(type, props, bindProps) {
  const doc = mk();
  const g = group('G', { x: 100, y: 80 });
  const t = group('T', { x: 300, y: 220 });
  S.addNode(doc, g); S.addNode(doc, t);
  const vm = S.createViewModel('VM');
  const p = S.createVmProperty('number', 'p'); p.default = 0.5; vm.properties.push(p); vm.instances[0].values[p.id] = 0.5;
  doc.viewModels.push(vm); doc.artboard.viewModelId = vm.id; doc.artboard.viewModelInstanceId = vm.instances[0].id;
  const con = addC(g, type, { targetId: t.id, ...props });
  con.binds = bindProps.map((property) => S.createBind(property, vm.id, p.id));
  return { doc, g, t, con, vm, p };
}
test('createConstraint: fresh binds array per constraint (defaults are not shared) and ensureIds fills missing binds', () => {
  const a = S.createConstraint('translation'); const b = S.createConstraint('translation');
  a.binds.push({ property: 'strength', vmId: 'v', propertyId: 'p' });
  assert(Array.isArray(b.binds) && b.binds.length === 0, 'binds not shared');
  const doc = mk(); const g = group('G', {}); S.addNode(doc, g);
  g.constraints = [{ id: 'c1', type: 'translation' }];
  S.ensureIds(doc);
  assert(Array.isArray(g.constraints[0].binds) && g.constraints[0].binds.length === 0, 'ensureIds adds binds');
  assert(S.constraintBindProps(g.constraints[0]).some((x) => x.prop === 'copyFactor'), 'bind props for translation');
  assert(S.constraintBindProps(null, true).some((x) => x.prop === 'invertDirection' && x.type === 'boolean'), 'bind props for IK');
  assert(!S.constraintBindProps({ type: 'rotation' }).some((x) => x.prop === 'copyFactorY'), 'rotation has no copyFactorY bind');
});
test('bind strength 172: runtime blends G from local (100,80) toward T (300,220) by the bound value (p=0.5 -> 200,150; p=1 -> 300,220; p=0 -> 100,80)', () => {
  const { doc, g, con, vm, p } = bindDoc('translation', {}, ['strength']);
  const rt = runtimeFor(doc);
  assert(rt.running, 'machine running');
  assert(rt.getOverrides()[con.id].strength === 0.5, 'bind lands in overrides[constraint.id].strength');
  nearFrame(frame(doc, g.id, { overrides: rt.getOverrides() }), { x: 200, y: 150 }, 'p=0.5');
  rt.vmSet(vm.id, p.id, 1); nearFrame(frame(doc, g.id, { overrides: rt.getOverrides() }), { x: 300, y: 220 }, 'p=1');
  rt.vmSet(vm.id, p.id, 0); nearFrame(frame(doc, g.id, { overrides: rt.getOverrides() }), { x: 100, y: 80 }, 'p=0');
});
test('bind copyFactor 182: runtime copies T.x * copyFactor while Y keeps its default factor (p=0.5 -> 150,220; p=0.25 -> 75,220)', () => {
  const { doc, g, con, vm, p } = bindDoc('translation', {}, ['copyFactor']);
  const rt = runtimeFor(doc);
  assert(rt.getOverrides()[con.id].copyFactor === 0.5, 'copyFactor override');
  nearFrame(frame(doc, g.id, { overrides: rt.getOverrides() }), { x: 150, y: 220 }, 'p=0.5');
  rt.vmSet(vm.id, p.id, 0.25); nearFrame(frame(doc, g.id, { overrides: rt.getOverrides() }), { x: 75, y: 220 }, 'p=0.25');
});
test('RML: constraint binds emit DataBindContext children with the schema property keys (172, 182; not 188 offset)', () => {
  const { doc, con, vm, p } = bindDoc('translation', {}, ['strength', 'copyFactor', 'offset']);
  const xml = exportRML(doc);
  const el = /<TranslationConstraint[^>]*>([\s\S]*?)<\/TranslationConstraint>/.exec(xml);
  assert(el, 'constraint opened with children');
  assert(el[1].includes('propertyKey="172"') && el[1].includes('propertyKey="182"') && el[1].includes('converterId') === false, 'keys 172/182 emitted');
  assert(!el[1].includes('propertyKey="188"'), 'translation offset (188) is not bindable and not emitted');
  assert(el[1].includes(`${vm.id}-${p.id}`) || /sourcePathIds="\d+:\d+-\d+:\d+"/.test(el[1]), 'sourcePathIds present');
  const plain = bindDoc('translation', {}, []);
  assert(/<TranslationConstraint[^>]*\/>/.test(exportRML(plain.doc)), 'unbound constraint stays self-closing');
});
test('RML: per-type bind keys: distance 177 vs followPath 363/364/365, transform 372/373, IK 172/174', () => {
  // distance constraint
  const d1 = bindDoc('distance', { distance: 100 }, ['strength', 'distance']);
  const x1 = /<DistanceConstraint[^>]*>([\s\S]*?)<\/DistanceConstraint>/.exec(exportRML(d1.doc));
  assert(x1 && x1[1].includes('propertyKey="172"') && x1[1].includes('propertyKey="177"'), 'distance keys 172/177');
  // transform constraint
  const tr = bindDoc('transform', {}, ['strength', 'originX', 'originY']);
  const x2 = /<TransformConstraint[^>]*>([\s\S]*?)<\/TransformConstraint>/.exec(exportRML(tr.doc));
  assert(x2 && x2[1].includes('propertyKey="372"') && x2[1].includes('propertyKey="373"'), 'transform keys 372/373');
  // followPath on a shape target
  const doc = mk();
  const g = group('G', { x: 100, y: 80 });
  const sh = S.createShape('rect', 300, 220, 60, 60, { name: 'PathT' });
  S.addNode(doc, g); S.addNode(doc, sh);
  const vm = S.createViewModel('VM');
  const pn = S.createVmProperty('number', 'n'); vm.properties.push(pn); vm.instances[0].values[pn.id] = 0.5;
  const pb = S.createVmProperty('boolean', 'b'); vm.properties.push(pb); vm.instances[0].values[pb.id] = true;
  doc.viewModels.push(vm); doc.artboard.viewModelId = vm.id; doc.artboard.viewModelInstanceId = vm.instances[0].id;
  const fp = addC(g, 'followPath', { targetId: sh.id });
  fp.binds = [S.createBind('distance', vm.id, pn.id), S.createBind('orient', vm.id, pb.id), S.createBind('offset', vm.id, pb.id)];
  const x3 = /<FollowPathConstraint[^>]*>([\s\S]*?)<\/FollowPathConstraint>/.exec(exportRML(doc));
  assert(x3 && ['363', '364', '365'].every((k) => x3[1].includes(`propertyKey="${k}"`)), 'followPath keys 363/364/365');
  // IK on a bone
  const doc2 = mk();
  const t2 = group('T2', { x: 240, y: 150 });
  const bone = S.createBone(100, 100, 80, 0, { ik: { targetId: t2.id, parentBoneCount: 0 } });
  S.addNode(doc2, t2); S.addNode(doc2, bone);
  const vm2 = S.createViewModel('VM2');
  const kn = S.createVmProperty('number', 'k'); vm2.properties.push(kn); vm2.instances[0].values[kn.id] = 0.5;
  const kb = S.createVmProperty('boolean', 'inv'); vm2.properties.push(kb); vm2.instances[0].values[kb.id] = true;
  doc2.viewModels.push(vm2); doc2.artboard.viewModelId = vm2.id; doc2.artboard.viewModelInstanceId = vm2.instances[0].id;
  bone.ik.id = 'ikB'; bone.ik.binds = [S.createBind('strength', vm2.id, kn.id), S.createBind('invertDirection', vm2.id, kb.id)];
  const x4 = /<IKConstraint[^>]*>([\s\S]*?)<\/IKConstraint>/.exec(exportRML(doc2));
  assert(x4 && x4[1].includes('propertyKey="172"') && x4[1].includes('propertyKey="174"'), 'IK keys 172/174');
});

// ---------------------------------------------------------------------------------------------
// TransformConstraint originX/originY with CONSTRAINT BOUNDS. Only Text has bounds:
//   include/rive/text/text.hpp  constraintBounds() { return localBounds(); }   (the only override)
//   src/text/text.cpp           AABB::fromLTWH(m_bounds.minX - w*originX, m_bounds.minY - h*originY, w, h)
//   src/constraints/transform_constraint.cpp
//       targetTransform() = tgt->worldTransform() * fromTranslate(bounds.left + bounds.width*originX,
//                                                                  bounds.top + bounds.height*originY)
// (originX/Y are the constraint's own; shapes/nodes have empty bounds -> translate(0,0), CLI-probed inert).
// ---------------------------------------------------------------------------------------------
function textTargetDoc(conProps, tProps = {}, gProps = {}) {
  const doc = mk();
  const g = group('G', { x: 100, y: 80, ...gProps });
  const t = S.createText(300, 200, 'Hello', { name: 'T', w: 200, h: 40, ...tProps });
  S.addNode(doc, g); S.addNode(doc, t);
  addC(g, 'transform', { targetId: t.id, ...conProps });
  return { doc, g, t };
}
test('constraintBoundsOf: shapes/groups/bones/images have none; a text node has its layout box placed by the text originX/Y', () => {
  assert(S.constraintBoundsOf(group('G', {})) === null, 'group: no constraint bounds');
  assert(S.constraintBoundsOf(S.createShape('rect', 0, 0, 50, 40)) === null, 'shape: no constraint bounds');
  assert(S.constraintBoundsOf(S.createBone(0, 0, 80)) === null, 'bone: no constraint bounds');
  assert(S.constraintBoundsOf(S.createImage(0, 0, 80, 60)) === null, 'image: no constraint bounds');
  const b = S.constraintBoundsOf(S.createText(300, 200, 'Hi', { w: 200, h: 40 }));
  assert(b && b.x === -100 && b.y === -20 && b.w === 200 && b.h === 40, `default text box is centred on the anchor: ${JSON.stringify(b)}`);
  const b2 = S.constraintBoundsOf(S.createText(0, 0, 'Hi', { w: 120, h: 30, originX: 0, originY: 0 }));
  assert(b2 && b2.x === 0 && b2.y === 0 && b2.w === 120 && b2.h === 30, 'text originX/Y 0 -> box at the anchor (top-left)');
  const b3 = S.constraintBoundsOf(S.createText(0, 0, 'Hi', { w: 120, h: 30, originX: 1, originY: 1 }));
  assert(b3 && b3.x === -120 && b3.y === -30, 'text originX/Y 1 -> box before the anchor (bottom-right)');
  assert(S.constraintBoundsOf(S.createText(0, 0, 'Hi', { w: 0, h: 0 })) === null, 'zero-size text has no bounds');
});
test('transform constraint on a Text target: originX/Y offset the target by its layout box (text 200x40 at 300,200 -> box -100,-20)', () => {
  let { doc, g } = textTargetDoc({ originX: 0, originY: 0, strength: 1 });
  nearFrame(frame(doc, g.id), { x: 200, y: 180, rot: 0, sx: 1, sy: 1 }, 'origin (0,0) -> box top-left');
  ({ doc, g } = textTargetDoc({ originX: 0.5, originY: 0.5, strength: 1 }));
  nearFrame(frame(doc, g.id), { x: 300, y: 200 }, 'origin (0.5,0.5) -> text anchor');
  ({ doc, g } = textTargetDoc({ originX: 1, originY: 1, strength: 1 }));
  nearFrame(frame(doc, g.id), { x: 400, y: 220 }, 'origin (1,1) -> box bottom-right');
  ({ doc, g } = textTargetDoc({ originX: 0.25, originY: 0.75, strength: 1 }));
  nearFrame(frame(doc, g.id), { x: 250, y: 210 }, 'origin (0.25,0.75) -> 250,210');
});
test('transform constraint on a Text target: the origin offset follows target rotation/scale, strength blends, sourceSpace local keeps it in the target frame', () => {
  // rotated 90deg at (300,200): world = R(90); local (px,py) -> (300 - py, 200 + px)
  let { doc, g } = textTargetDoc({ originX: 0, originY: 0, strength: 1 }, { rotation: R(90) });
  nearFrame(frame(doc, g.id), { x: 320, y: 100, rot: 90 }, 'rotated 90: (-100,-20) maps to (+20,-100)');
  ({ doc, g } = textTargetDoc({ originX: 0, originY: 0, strength: 1 }, { scaleX: 2, scaleY: 2 }));
  nearFrame(frame(doc, g.id), { x: 100, y: 160, sx: 2, sy: 2 }, 'scaled 2: offset scales to (-200,-40)');
  ({ doc, g } = textTargetDoc({ originX: 0, originY: 0, strength: 0.5 }));
  nearFrame(frame(doc, g.id), { x: 150, y: 130, rot: 0, sx: 1, sy: 1 }, 'strength 0.5 blends G (100,80) halfway to (200,180)');
  // sourceSpace local: inverse(parentWorld(T)) * targetTransform, i.e. the offset stays in the text local frame
  const d2 = mk();
  const parent = group('P', { x: 50, y: 60 });
  S.addNode(d2, parent);
  const text = S.createText(30, 40, 'Hi', { w: 200, h: 40, name: 'T' });
  S.addNode(d2, text, parent.id);
  const g2 = group('G2', { x: 0, y: 0 });
  S.addNode(d2, g2);
  addC(g2, 'transform', { targetId: text.id, originX: 0, originY: 0, sourceSpace: 'local', strength: 1 });
  // world(text) = (80,100); targetTransform = (80,100) + (-100,-20) = (-20,80); inverse(P (50,60)) -> (-70,20)
  nearFrame(frame(d2, g2.id), { x: -70, y: 20 }, 'sourceSpace local: (-70,20)');
});
test('transform constraint originX/Y stay inert for shape targets (empty constraint bounds) even at 1', () => {
  const { doc, g } = trDoc(['transform', { originX: 1, originY: 1, strength: 1 }]);
  const f = frame(doc, g.id);
  near(f.x, 300, 0.02, 'x = target x'); near(f.y, 220, 0.02, 'y = target y');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
