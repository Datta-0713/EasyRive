// Rig unit tests (M2): weights packing, IK solvers, skinning deformation, auto-weights, bind/unbind/audit.
// Run: node rea/tests/rig.test.mjs
import * as S from '../../src/editor/scene/index.js';

let passed = 0; let failed = 0;
const test = (name, fn) => {
  try { fn(); passed += 1; console.log('ok -', name); } catch (e) { failed += 1; console.error('FAIL -', name, '\n   ', e.message); }
};
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const near = (a, b, eps = 1e-6, m) => { if (Math.abs(a - b) > eps) throw new Error(`${m || 'near'}: ${a} vs ${b}`); };
const nearPt = (p, q, eps = 1e-5, m) => { near(p.x, q.x, eps, `${m || 'pt'}.x`); near(p.y, q.y, eps, `${m || 'pt'}.y`); };
const apply = (m, x, y) => S.matApply(m, x, y);

// ---------------------------------------------------------------------------------------------
// Weight packing (docs/rigging.md)
// ---------------------------------------------------------------------------------------------
test('packWeights: half/half is indices 513 values 32640 (docs example)', () => {
  const p = S.packWeights([{ tendon: 0, weight: 0.5 }, { tendon: 1, weight: 0.5 }]);
  assert(p.indices === 513, `indices ${p.indices}`);
  assert(p.values === 32640, `values ${p.values}`);
  const p2 = S.packWeights([{ tendon: 0, weight: 1 }]);
  assert(p2.indices === 1 && p2.values === 255, `single influence ${JSON.stringify(p2)}`);
});
test('packWeights: values always total 255 across 1..4 influences', () => {
  for (const n of [1, 2, 3, 4]) {
    const ws = Array.from({ length: n }, (_, i) => ({ tendon: i, weight: 1 / n }));
    const p = S.packWeights(ws);
    let sum = 0; for (let i = 0; i < 4; i += 1) sum += (p.values >>> (8 * i)) & 255;
    assert(sum === 255, `${n} influences sum ${sum}`);
    for (let i = 0; i < n; i += 1) assert(((p.indices >>> (8 * i)) & 255) === i + 1, `slot ${i} index`);
  }
});
test('packWeights: zero weights -> null, >4 influences truncated, uneven weights get rounding remainder', () => {
  assert(S.packWeights([]) === null, 'empty');
  assert(S.packWeights([{ tendon: 0, weight: 0 }]) === null, 'zero');
  const five = S.packWeights([0, 1, 2, 3, 4].map((t) => ({ tendon: t, weight: 1 })));
  assert(((five.indices >>> 24) & 255) === 4, 'only first four tendons kept');
  const thirds = S.packWeights([0, 1, 2].map((t) => ({ tendon: t, weight: 1 / 3 })));
  const vals = [0, 1, 2].map((i) => (thirds.values >>> (8 * i)) & 255);
  assert(vals.reduce((s, v) => s + v, 0) === 255 && Math.max(...vals) - Math.min(...vals) <= 1, `thirds ${vals}`);
});
test('unpackWeights: round-trips a packed weight list', () => {
  const u = S.unpackWeights(513, 32640);
  assert(u.length === 2 && u[0].tendon === 0 && u[1].tendon === 1, JSON.stringify(u));
  near(u[0].weight, 128 / 255, 1e-9); near(u[1].weight, 127 / 255, 1e-9);
});

// ---------------------------------------------------------------------------------------------
// Bind matrices
// ---------------------------------------------------------------------------------------------
test('matToAttrs / matFromAttrs: x unit vector is (xx, xy) for a +90 deg rotated bind', () => {
  const m = S.matMul(S.matTranslate(40, 60), S.matRotate(Math.PI / 2));
  const a = S.matToAttrs(m);
  near(a.xx, 0, 1e-5); near(a.xy, 1, 1e-5); near(a.yx, -1, 1e-5); near(a.yy, 0, 1e-5); near(a.tx, 40); near(a.ty, 60);
  const back = S.matFromAttrs(a);
  for (let i = 0; i < 6; i += 1) near(back[i], m[i], 1e-4, `m[${i}]`);
  near(S.matRotation(m), Math.PI / 2, 1e-6);
});

// ---------------------------------------------------------------------------------------------
// IK
// ---------------------------------------------------------------------------------------------
function armDoc({ L1 = 100, L2 = 100, ux = 0, uy = 0, tx = 100, ty = 100, invert = false, pbc = 1, rot = 0 } = {}) {
  const doc = S.createDocument({ name: 'IK', width: 400, height: 400 });
  const upper = S.createBone(ux, uy, L1, rot, { name: 'Upper' });
  S.addNode(doc, upper, null, 0);
  const fore = S.createBone(L1, 0, L2, 0, { name: 'Fore' });
  S.addNode(doc, fore, upper.id, 0);
  const tipBone = S.createBone(L2, 0, 20, 0, { name: 'Tip' });
  S.addNode(doc, tipBone, fore.id, 0);
  const target = S.createGroup('Target', { x: tx, y: ty });
  S.addNode(doc, target, null, 1);
  fore.ik = { targetId: target.id, parentBoneCount: pbc, invertDirection: invert };
  return { doc, upper, fore, tipBone, target };
}
const tipOf = (doc, tipBone) => { const rc = S.buildRenderContext(doc, {}); return apply(rc.worldMatrix(tipBone.id), 0, 0); };
const elbowOf = (doc, tipBone) => { const rc = S.buildRenderContext(doc, {}); return apply(rc.worldMatrix(tipBone.id), 0, 0); };

test('two-bone IK: fore tip reaches the target; middle joint bends to the clockwise side by default', () => {
  const { doc, tipBone } = armDoc({ tx: 100, ty: 100 });
  const tip = tipOf(doc, tipBone);
  near(tip.x, 100, 1e-6, 'tip.x'); near(tip.y, 100, 1e-6, 'tip.y');
  // elbow (tip of the upper bone = base of Fore) sits on the clockwise side: (0,100) for target (100,100)
  const elbow = elbowOf(doc, { id: doc.nodes[Object.keys(doc.nodes).find((k) => doc.nodes[k].name === 'Fore')].id });
  near(elbow.x, 0, 1e-6, 'elbow.x'); near(elbow.y, 100, 1e-6, 'elbow.y');
});
test('two-bone IK: invertDirection bends the middle joint the other way', () => {
  const { doc, tipBone } = armDoc({ tx: 100, ty: 100, invert: true });
  const tip = tipOf(doc, tipBone);
  near(tip.x, 100, 1e-6); near(tip.y, 100, 1e-6);
  const foreId = Object.keys(doc.nodes).find((k) => doc.nodes[k].name === 'Fore');
  const elbow = elbowOf(doc, { id: foreId });
  near(elbow.x, 100, 1e-6, 'elbow.x'); near(elbow.y, 0, 1e-6, 'elbow.y');
});
test('two-bone IK: a rotated root bone (0.5 rad) still lands the tip on the target (bent elbow)', () => {
  const { doc, tipBone } = armDoc({ L1: 120, L2: 100, ux: 150, uy: 150, tx: 250, ty: 330, rot: 0.5 });
  const tip = tipOf(doc, tipBone);
  near(tip.x, 250, 1e-6, 'tip.x'); near(tip.y, 330, 1e-6, 'tip.y');
});
test('two-bone IK: unreachable target stretches straight toward it (clamped at L1+L2)', () => {
  const { doc, tipBone } = armDoc({ tx: 300, ty: 400 });
  const tip = tipOf(doc, tipBone);
  const d = Math.hypot(tip.x, tip.y);
  near(d, 200, 2e-3, 'reach');
  near(tip.x / d, 0.6, 2e-3); near(tip.y / d, 0.8, 2e-3);
});
test('two-bone IK: works when the chain hangs inside a non-bone parent with an offset', () => {
  const doc = S.createDocument({ name: 'IK2', width: 400, height: 400 });
  const grp = S.createGroup('Body', { x: 50, y: 20, rotation: 0 });
  S.addNode(doc, grp, null, 0);
  const upper = S.createBone(100, 100, 80, 0, { name: 'Upper' });
  S.addNode(doc, upper, grp.id, 0);
  const fore = S.createBone(80, 0, 80, 0, { name: 'Fore' });
  S.addNode(doc, fore, upper.id, 0);
  const target = S.createGroup('Target', { x: 230, y: 220 });
  S.addNode(doc, target, null, 1);
  fore.ik = { targetId: target.id, parentBoneCount: 1 };
  const rc = S.buildRenderContext(doc, {});
  const tip = apply(rc.worldMatrix(fore.id), 80, 0); // Fore's tip
  near(tip.x, 230, 1e-6, 'tip.x'); near(tip.y, 220, 1e-6, 'tip.y');
});
test('look-at IK (parentBoneCount 0): the bone aims at the target from its base', () => {
  const doc = S.createDocument({ name: 'LookAt', width: 400, height: 400 });
  const aim = S.createBone(200, 200, 90, 0.3, { name: 'Aim' });
  S.addNode(doc, aim, null, 0);
  const target = S.createGroup('T', { x: 200, y: 400 });
  S.addNode(doc, target, null, 1);
  aim.ik = { targetId: target.id, parentBoneCount: 0 };
  const rc = S.buildRenderContext(doc, {});
  const tip = apply(rc.worldMatrix(aim.id), 90, 0);
  near(tip.x, 200, 1e-6, 'tip.x'); near(tip.y, 290, 1e-6, 'tip.y');
  // an animated target moves the solved rotation
  const an = doc.animations[0]; an.duration = 60;
  an.tracks.push({ objectId: target.id, property: 'x', keyframes: [{ frame: 0, value: 200, interp: 'linear' }, { frame: 60, value: 110, interp: 'linear' }] });
  const rc2 = S.buildRenderContext(doc, { animationId: an.id, frame: 60 });
  const tip2 = apply(rc2.worldMatrix(aim.id), 90, 0);
  const r = Math.hypot(tip2.x - 200, tip2.y - 200);
  near(r, 90, 1e-5, 'length preserved');
  near((tip2.x - 200) / r, -90 / Math.hypot(90, 200), 1e-5, 'aim direction x');
});
test('IK-solved bone rotation overrides keyed rotation of the constrained bones', () => {
  const { doc, tipBone, fore } = armDoc({ tx: 100, ty: 100 });
  const an = doc.animations[0]; an.duration = 60;
  an.tracks.push({ objectId: fore.id, property: 'rotation', keyframes: [{ frame: 0, value: 2.5, interp: 'linear' }, { frame: 60, value: -2.5, interp: 'linear' }] });
  const rc = S.buildRenderContext(doc, { animationId: an.id, frame: 30 });
  const tip = apply(rc.worldMatrix(tipBone.id), 0, 0);
  near(tip.x, 100, 1e-6); near(tip.y, 100, 1e-6);
});

// ---------------------------------------------------------------------------------------------
// Skinning
// ---------------------------------------------------------------------------------------------
function skinDoc() {
  const doc = S.createDocument({ name: 'Skin', width: 400, height: 400 });
  // horizontal bones: A from (100,200) to (200,200); B from (200,200) to (300,200)
  const a = S.createBone(100, 200, 100, 0, { name: 'A' });
  S.addNode(doc, a, null, 0);
  const b = S.createBone(100, 0, 100, 0, { name: 'B' });
  S.addNode(doc, b, a.id, 0);
  // a 4-vertex quad in the shape's local space; shape sits at artboard origin with no rotation for simplicity
  const shape = S.createShape('points', 0, 0, 0, 0, {
    name: 'Strip', color: '#ffffff', closed: true,
    vertices: [{ type: 'straight', x: 100, y: 180 }, { type: 'straight', x: 200, y: 180 }, { type: 'straight', x: 300, y: 180 }, { type: 'straight', x: 300, y: 220 }, { type: 'straight', x: 200, y: 220 }, { type: 'straight', x: 100, y: 220 }],
  });
  S.addNode(doc, shape, null, 1);
  const rc = S.buildRenderContext(doc, {});
  const path = shape.paths[0];
  path.skin = {
    name: 'Skin', bind: S.matToAttrs(rc.worldMatrix(shape.id)),
    tendons: [
      { id: 't0', boneId: a.id, name: 'A', bind: S.matToAttrs(rc.worldMatrix(a.id)) },
      { id: 't1', boneId: b.id, name: 'B', bind: S.matToAttrs(rc.worldMatrix(b.id)) },
    ],
  };
  // vertices 0,5 -> A only; 1,4 -> 50/50; 2,3 -> B only
  path.vertices.forEach((v, i) => {
    v.weights = i === 0 || i === 5 ? [{ tendon: 0, weight: 1 }] : i === 2 || i === 3 ? [{ tendon: 1, weight: 1 }] : [{ tendon: 0, weight: 0.5 }, { tendon: 1, weight: 0.5 }];
  });
  return { doc, a, b, shape, path, rc };
}
const skinnedPts = (doc, shape, opts = {}) => {
  const rc = S.buildRenderContext(doc, opts);
  const wc = S.shapeSkinnedWorldContours(shape, rc);
  return wc[0].verts.map((v) => ({ x: v.x, y: v.y }));
};
test('skinning: rest pose reproduces the bound artwork exactly', () => {
  const { doc, shape } = skinDoc();
  const pts = skinnedPts(doc, shape);
  nearPt(pts[0], { x: 100, y: 180 }); nearPt(pts[2], { x: 300, y: 180 }); nearPt(pts[3], { x: 300, y: 220 }); nearPt(pts[4], { x: 200, y: 220 });
});
test('skinning: rotating bone B (child at parent tip) moves B-weighted vertices around the joint, A stays put', () => {
  const { doc, b, shape } = skinDoc();
  b.rotation = Math.PI / 2; // rotate B clockwise 90deg about the joint (200,200): (300,200) -> (200,300)
  const pts = skinnedPts(doc, shape);
  nearPt(pts[0], { x: 100, y: 180 }, 1e-5, 'A-only vertex');
  nearPt(pts[2], { x: 220, y: 300 }, 1e-5, 'B-only vertex (300,180) about (200,200)');
  nearPt(pts[3], { x: 180, y: 300 }, 1e-5, 'B-only vertex (300,220)');
  // blended vertex (200,180): A gives (200,180), B gives (220,200) -> midpoint (210,190)
  nearPt(pts[1], { x: 210, y: 190 }, 1e-5, '50/50 vertex');
});
test('skinning: a vertex with no weights holds its bind position (RML index-0 identity slot)', () => {
  const { doc, b, shape, path } = skinDoc();
  path.vertices[2].weights = [];
  b.rotation = Math.PI / 2;
  const pts = skinnedPts(doc, shape);
  nearPt(pts[2], { x: 300, y: 180 }, 1e-5, 'unweighted vertex stays at bind');
});
test('skinning: rotated shape + rotated bone bind matrices (non-identity) deform correctly', () => {
  const doc = S.createDocument({ name: 'SkinRot', width: 400, height: 400 });
  const bone = S.createBone(120, 120, 100, 0.4, { name: 'Arm' });
  S.addNode(doc, bone, null, 0);
  const shape = S.createShape('points', 150, 160, 0, 0, { name: 'Arm', rotation: -0.3, color: '#fff', vertices: [{ type: 'straight', x: 0, y: 0 }, { type: 'straight', x: 100, y: 0 }, { type: 'straight', x: 100, y: 20 }, { type: 'straight', x: 0, y: 20 }] });
  S.addNode(doc, shape, null, 1);
  const rc0 = S.buildRenderContext(doc, {});
  const path = shape.paths[0];
  path.skin = { name: 'Skin', bind: S.matToAttrs(rc0.worldMatrix(shape.id)), tendons: [{ id: 't', boneId: bone.id, name: 'Arm', bind: S.matToAttrs(rc0.worldMatrix(bone.id)) }] };
  path.vertices.forEach((v) => { v.weights = [{ tendon: 0, weight: 1 }]; });
  // rest: skinned world == plain world contour
  const plain = S.shapeWorldContours(doc, shape.id, rc0)[0].verts;
  const sk = skinnedPts(doc, shape);
  for (let i = 0; i < 4; i += 1) nearPt(sk[i], { x: plain[i].x, y: plain[i].y }, 1e-4, `rest vertex ${i}`);
  // rotate the bone by 0.7: the vertex must rotate about the bone's base (120,120) the same way
  bone.rotation = 0.4 + 0.7;
  const pts = skinnedPts(doc, shape);
  const c = Math.cos(0.7); const s = Math.sin(0.7);
  for (let i = 0; i < 4; i += 1) {
    const dx = plain[i].x - 120; const dy = plain[i].y - 120;
    nearPt(pts[i], { x: 120 + dx * c - dy * s, y: 120 + dx * s + dy * c }, 1e-4, `rotated vertex ${i}`);
  }
});

// ---------------------------------------------------------------------------------------------
// Auto weights, bind / unbind / audit
// ---------------------------------------------------------------------------------------------
test('autoWeightsForPath: nearer bone dominates, weights normalised, max influences respected', () => {
  const doc = S.createDocument({ name: 'Auto', width: 400, height: 400 });
  const a = S.createBone(100, 100, 100, 0, { name: 'A' });
  S.addNode(doc, a, null, 0);
  const b = S.createBone(100, 0, 100, 0, { name: 'B' });
  S.addNode(doc, b, a.id, 0);
  const shape = S.createShape('points', 0, 0, 0, 0, { name: 'Strip', vertices: [{ type: 'straight', x: 110, y: 100 }, { type: 'straight', x: 200, y: 100 }, { type: 'straight', x: 290, y: 100 }] });
  S.addNode(doc, shape, null, 1);
  const rc = S.buildRenderContext(doc, {});
  const w = S.autoWeightsForPath(doc, shape.paths[0], (x, y) => apply(rc.worldMatrix(shape.id), x, y), [a.id, b.id], rc, { maxInfluences: 2 });
  assert(w.length === 3, 'one weight list per vertex');
  for (const list of w) { near(list.reduce((s, x) => s + x.weight, 0), 1, 1e-3, 'sum'); assert(list.length <= 2, 'max 2'); }
  const top = (list) => [...list].sort((x, y) => y.weight - x.weight)[0].tendon;
  assert(top(w[0]) === 0, 'x=110 follows A'); assert(top(w[2]) === 1, 'x=290 follows B');
  assert(w[1].length === 2 && Math.abs(w[1][0].weight - 0.5) < 1e-3, 'mid joint is a 50/50 blend');
});
test('bindSkin: adds skin + weights, keeps the rest pose, audit passes; unbindSkin removes it all', () => {
  const doc = S.createDocument({ name: 'Bind', width: 400, height: 400 });
  const a = S.createBone(100, 100, 100, 0, { name: 'A' });
  S.addNode(doc, a, null, 0);
  const b = S.createBone(100, 0, 100, 0, { name: 'B' });
  S.addNode(doc, b, a.id, 0);
  const shape = S.createShape('points', 0, 0, 0, 0, { name: 'Strip', color: '#ffffff', vertices: [{ type: 'straight', x: 100, y: 90 }, { type: 'straight', x: 150, y: 90 }, { type: 'straight', x: 200, y: 90 }, { type: 'straight', x: 250, y: 90 }, { type: 'straight', x: 300, y: 90 }, { type: 'straight', x: 300, y: 110 }, { type: 'straight', x: 250, y: 110 }, { type: 'straight', x: 200, y: 110 }, { type: 'straight', x: 150, y: 110 }, { type: 'straight', x: 100, y: 110 }] });
  S.addNode(doc, shape, null, 1);
  const rc = S.buildRenderContext(doc, {});
  const before = S.shapeWorldContours(doc, shape.id, rc)[0].verts.map((v) => ({ x: v.x, y: v.y }));
  const res = S.bindSkin(doc, [shape.id], [a.id, b.id], rc, { maxInfluences: 2 });
  assert(res.bound.length === 1 && res.skipped.length === 0, JSON.stringify(res));
  const path = shape.paths[0];
  assert(path.skin && path.skin.tendons.length === 2, 'skin with 2 tendons');
  assert(S.auditSkin(doc, path).length === 0, `audit: ${S.auditSkin(doc, path).join('; ')}`);
  // rest pose unchanged
  const after = skinnedPts(doc, shape);
  for (let i = 0; i < before.length; i += 1) nearPt(after[i], before[i], 1e-4, `vertex ${i}`);
  // bone B rotates -> the far vertices move, near ones stay
  b.rotation = -0.5;
  const moved = skinnedPts(doc, shape);
  near(moved[0].x, before[0].x, 1e-3, 'base vertex stays'); assert(Math.hypot(moved[4].x - before[4].x, moved[4].y - before[4].y) > 10, 'tip vertex moves');
  const n = S.unbindSkin(doc, [shape.id]);
  assert(n === 1 && !path.skin && !path.vertices.some((v) => v.weights), 'unbind clears skin and weights');
});
test('bindSkin skips non-points shapes; auditSkin reports dangling tendons and bad sums', () => {
  const doc = S.createDocument({ name: 'Audit', width: 400, height: 400 });
  const a = S.createBone(100, 100, 100, 0, { name: 'A' });
  S.addNode(doc, a, null, 0);
  const rect = S.createShape('rect', 50, 50, 60, 60, { name: 'Rect' });
  S.addNode(doc, rect, null, 1);
  const rc = S.buildRenderContext(doc, {});
  const res = S.bindSkin(doc, [rect.id], [a.id], rc);
  assert(res.bound.length === 0 && res.skipped[0] === rect.id, 'rect is skipped');
  const path = { vertices: [{ weights: [{ tendon: 0, weight: 0.5 }] }, { weights: [{ tendon: 3, weight: 1 }] }], skin: { tendons: [{ boneId: a.id, name: 'A', bind: {} }] } };
  const probs = S.auditSkin(doc, path);
  assert(probs.some((p) => /sum/.test(p)), 'sum problem'); assert(probs.some((p) => /does not exist/.test(p)), 'missing tendon problem');
});

// ---------------------------------------------------------------------------------------------
// IK under mirrored parents. rive-runtime IKConstraint::solve2/solve1 map every point into the upper
// bone's PARENT space and output the bones' LOCAL rotations (src/constraints/ik_constraint.cpp), so a
// parent bone with negative scaleX/scaleY mirrors the bend and the look-at together with the parent.
// A world-space solve cannot see the mirror and bends the wrong way. Oracle: con-ikmirror.
// Twins: normal root at (150,420) vs mirrored root at (480,420, scaleX -1); the mirrored twin repeats
// the normal twin's LOCAL target coordinates, Tb = (630 - Ta.x, Ta.y).
// ---------------------------------------------------------------------------------------------
const localRotOf = (doc, rc, id) => S.decompose(S.matMul(S.matInvert(rc.worldMatrix(doc.nodes[id].parent)), rc.worldMatrix(id))).rotation;
function mirrorArmPair({ invert = false } = {}) {
  const doc = S.createDocument({ name: 'IK Mirror', width: 640, height: 640 });
  const mk = (tag, rootX, sx) => {
    const root = S.createBone(rootX, 420, 40, 0, { name: `Root${tag}`, scaleX: sx });
    S.addNode(doc, root, null, 0);
    const upper = S.createBone(40, 0, 110, (-70 * Math.PI) / 180, { name: `Upper${tag}` });
    S.addNode(doc, upper, root.id, 0);
    const fore = S.createBone(110, 0, 90, (40 * Math.PI) / 180, { name: `Fore${tag}` });
    S.addNode(doc, fore, upper.id, 0);
    return { root, upper, fore };
  };
  const A = mk('a', 150, 1); const B = mk('b', 480, -1);
  const T1 = S.createGroup('Ta', { x: 160, y: 260 }); S.addNode(doc, T1, null, 1);
  const T2 = S.createGroup('Tb', { x: 630 - 160, y: 260 }); S.addNode(doc, T2, null, 1);
  A.fore.ik = { targetId: T1.id, parentBoneCount: 1, invertDirection: invert };
  B.fore.ik = { targetId: T2.id, parentBoneCount: 1, invertDirection: invert };
  return { doc, A, B, T1, T2 };
}
const checkMirrorTwin = (doc, A, B, msg) => {
  const rc = S.buildRenderContext(doc, {});
  near(localRotOf(doc, rc, A.upper.id), localRotOf(doc, rc, B.upper.id), 1e-9, `${msg}: upper local rotation`);
  near(localRotOf(doc, rc, A.fore.id), localRotOf(doc, rc, B.fore.id), 1e-9, `${msg}: fore local rotation`);
  const wa = rc.worldMatrix(A.fore.id); const wb = rc.worldMatrix(B.fore.id);
  // S(-1,1) * [xx xy yx yy] = [-xx, xy, -yx, yy]
  near(wb[0], -wa[0], 1e-9, `${msg}: xx negated`); near(wb[1], wa[1], 1e-9, `${msg}: xy kept`);
  near(wb[2], -wa[2], 1e-9, `${msg}: yx negated`); near(wb[3], wa[3], 1e-9, `${msg}: yy kept`);
  near(wb[4], 630 - wa[4], 1e-6, `${msg}: tx mirrored about x=480`); near(wb[5], wa[5], 1e-6, `${msg}: ty equal`);
  return rc;
};
test('two-bone IK under a mirrored parent bone (scaleX -1): the twin takes the same local angles, its world pose is the mirror image, its tip reaches the target', () => {
  const { doc, A, B, T2 } = mirrorArmPair();
  const rc = checkMirrorTwin(doc, A, B, 'mirrored IK');
  const tipA = apply(rc.worldMatrix(A.fore.id), A.fore.w, 0); const tipB = apply(rc.worldMatrix(B.fore.id), B.fore.w, 0);
  near(tipA.x, 160, 1e-6, 'normal tip.x'); near(tipA.y, 260, 1e-6, 'normal tip.y');
  near(tipB.x, T2.x, 1e-6, 'mirrored tip.x'); near(tipB.y, T2.y, 1e-6, 'mirrored tip.y');
  // the bend is mirrored too: mirror the normal twin's elbow (upper tip) about x=480 and it lands on the mirrored elbow
  const elA = apply(rc.worldMatrix(A.upper.id), A.upper.w, 0); const elB = apply(rc.worldMatrix(B.upper.id), B.upper.w, 0);
  near(elB.x, 630 - elA.x, 1e-6, 'elbow mirrored x'); near(elB.y, elA.y, 1e-6, 'elbow y');
  assert(Math.abs(elA.y - 420) > 20, 'elbow really bends away from the root line');
  // ... and it is NOT the pose a world-space solve would give: the mirrored root's world rotation is PI, so a
  // world-space solver would store upper local = upperWorld - PI (a totally different angle than the normal twin's)
  near(localRotOf(doc, rc, A.upper.id), localRotOf(doc, rc, B.upper.id), 1e-9, 'parent-space solve: equal local upper angles');
});
/** Signed side of the elbow relative to the shoulder -> target line (sign only matters). */
const bendSide = (doc, rc, upper, shoulder, target) => {
  const el = apply(rc.worldMatrix(upper.id), upper.w, 0);
  return (target.x - shoulder.x) * (el.y - shoulder.y) - (target.y - shoulder.y) * (el.x - shoulder.x);
};
test('two-bone IK with invertDirection under a mirrored parent: same mirror-twin relation, bend on the other side', () => {
  // sanity on the classic arm: default elbow (0,100), inverted elbow (100,0) for a target at (100,100)
  const inv0 = armDoc({ tx: 100, ty: 100, invert: true });
  const el0 = elbowOf(inv0.doc, inv0.fore); // Fore's origin = the middle joint
  near(el0.x, 100, 1e-6, 'inverted elbow.x'); near(el0.y, 0, 1e-6, 'inverted elbow.y');
  const { doc, A, B, T2, T1 } = mirrorArmPair({ invert: true });
  const rc = checkMirrorTwin(doc, A, B, 'mirrored IK invert');
  const tipB = apply(rc.worldMatrix(B.fore.id), B.fore.w, 0);
  near(tipB.x, T2.x, 1e-6, 'mirrored tip.x'); near(tipB.y, T2.y, 1e-6, 'mirrored tip.y');
  // invertDirection puts the elbow on the other side of the shoulder->target line than the default pair
  const def = mirrorArmPair();
  const rcD = S.buildRenderContext(def.doc, {});
  const shoulder = { x: 190, y: 420 }; // normal twin: root (150,420) + 40 along x
  const sInv = bendSide(doc, rc, A.upper, shoulder, T1); const sDef = bendSide(def.doc, rcD, def.A.upper, shoulder, def.T1);
  assert(sInv * sDef < 0 && Math.abs(sInv) > 500, `invert flips the elbow side (side ${sInv.toFixed(0)} vs ${sDef.toFixed(0)})`);
});
test('one-bone look-at under a mirrored parent: same local angle as the normal twin, world pose mirrored, aims at its target', () => {
  const doc = S.createDocument({ name: 'Aim Mirror', width: 640, height: 640 });
  const mk = (tag, rootX, sx) => {
    const root = S.createBone(rootX, 590, 40, 0, { name: `Root${tag}`, scaleX: sx });
    S.addNode(doc, root, null, 0);
    const aim = S.createBone(40, 0, 80, (20 * Math.PI) / 180, { name: `Aim${tag}` });
    S.addNode(doc, aim, root.id, 0);
    return { root, aim };
  };
  const A = mk('a', 150, 1); const B = mk('b', 480, -1);
  const T1 = S.createGroup('Ta', { x: 260, y: 620 }); S.addNode(doc, T1, null, 1);
  const T2 = S.createGroup('Tb', { x: 630 - 260, y: 620 }); S.addNode(doc, T2, null, 1);
  A.aim.ik = { targetId: T1.id, parentBoneCount: 0, invertDirection: false };
  B.aim.ik = { targetId: T2.id, parentBoneCount: 0, invertDirection: false };
  const rc = S.buildRenderContext(doc, {});
  near(localRotOf(doc, rc, A.aim.id), localRotOf(doc, rc, B.aim.id), 1e-9, 'aim local rotation');
  const wa = rc.worldMatrix(A.aim.id); const wb = rc.worldMatrix(B.aim.id);
  near(wb[0], -wa[0], 1e-9, 'xx negated'); near(wb[1], wa[1], 1e-9, 'xy kept'); near(wb[2], -wa[2], 1e-9, 'yx negated'); near(wb[3], wa[3], 1e-9, 'yy kept');
  near(wb[4], 630 - wa[4], 1e-6, 'tx mirrored'); near(wb[5], wa[5], 1e-6, 'ty equal');
  // the bone's +x axis (its tip direction) passes through its target from its own origin on both sides
  const oB = apply(wb, 0, 0); const tipB = apply(wb, 80, 0);
  near(Math.atan2(T2.y - oB.y, T2.x - oB.x), Math.atan2(tipB.y - oB.y, tipB.x - oB.x), 1e-9, 'mirrored aim aims at T2');
});

console.log(`\nrig: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
