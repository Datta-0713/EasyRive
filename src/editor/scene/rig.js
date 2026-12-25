// Rig: bones, skinning and IK constraints (M2).
//
// Semantics follow the official Rive CLI docs (rigging.md):
//   - A bone is a transform whose base sits at its own origin (x, y) and whose tip is at
//     origin + (w, 0) in its local space. A child Bone hangs from its parent's tip, i.e. its local
//     position is (parent.w, 0) in the parent's space (the editor's "add child bone" does that).
//   - IKConstraint lives on the constrained bone (`bone.ik = { targetId, parentBoneCount, invertDirection }`).
//       parentBoneCount >= 1 : two-bone solve (this bone + its parent bone), the constrained bone's TIP reaches the target.
//       parentBoneCount == 0 : one-bone look-at, the bone aims at the target.
//     The middle joint bends to the clockwise side of the line (bone base -> target) unless invertDirection.
//     The solver is a port of rive-runtime IKConstraint::solve1/solve2: points are mapped into the upper
//     bone's PARENT space and the result is the bones' local rotations, so a mirrored parent (negative
//     scaleX/scaleY on an ancestor) mirrors the bend exactly like the runtime.
//   - Skinning: a points path may carry `path.skin = { name, bind: Mat2D, tendons: [{ id, boneId, name, bind: Mat2D }] }`
//     and every vertex `v.weights = [{ tendon: <index into skin.tendons>, weight: 0..1 }]` (max 4, normalised).
//     Mat2D is [xx, xy, yx, yy, tx, ty] (same layout as geometry matrices). `skin.bind` is the world transform of
//     the shape at binding time; `tendon.bind` is the world transform of the bone at binding time.
//     Deformed vertex = sum_j w_j * (BoneWorld_j * inverse(Tendon_j.bind)) * Skin.bind * vertexLocal
//     (a vertex with no weights keeps Skin.bind * vertexLocal, the RML "index 0 = identity" slot).
//     Handle points may carry `v.inWeights` / `v.outWeights`; they default to `v.weights` (RML CubicWeight).
import { matMul, matInvert, matApply, matIdentity } from './geometry.js';

export const MAX_INFLUENCES = 4;
const PI = Math.PI;
const TAU = PI * 2;

// ---------------------------------------------------------------------------------------------
// Matrices <-> RML
// ---------------------------------------------------------------------------------------------
export function matToAttrs(m) {
  const k = (v) => Math.round((Number(v) || 0) * 100000) / 100000;
  return { xx: k(m[0]), xy: k(m[1]), yx: k(m[2]), yy: k(m[3]), tx: k(m[4]), ty: k(m[5]) };
}
export function matFromAttrs(a) {
  return [Number(a.xx ?? 1), Number(a.xy ?? 0), Number(a.yx ?? 0), Number(a.yy ?? 1), Number(a.tx ?? 0), Number(a.ty ?? 0)];
}
export function matRotation(m) { return Math.atan2(m[1], m[0]); }

// ---------------------------------------------------------------------------------------------
// RML weight packing (docs/rigging.md)
// ---------------------------------------------------------------------------------------------
/**
 * Pack scene weights into Rive's Weight attributes.
 * weights: [{ tendon, weight }] (tendon index 0-based). Up to 4 slots; slot i byte = tendonIndex+1
 * (0 = identity influence), values bytes sum to exactly 255.
 */
export function packWeights(weights) {
  const list = (weights || []).filter((w) => w && Number(w.weight) > 0).slice(0, MAX_INFLUENCES);
  if (!list.length) return null;
  let total = list.reduce((s, w) => s + Number(w.weight), 0);
  if (!(total > 0)) return null;
  const bytes = list.map((w) => Math.floor((Number(w.weight) / total) * 255));
  let rest = 255 - bytes.reduce((s, b) => s + b, 0);
  // give the rounding remainder to the largest influence
  let big = 0; for (let i = 1; i < bytes.length; i += 1) if (bytes[i] > bytes[big]) big = i;
  bytes[big] += rest; rest = 0;
  let indices = 0; let values = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    indices |= ((Number(list[i].tendon) + 1) & 255) << (8 * i);
    values |= (bytes[i] & 255) << (8 * i);
  }
  return { indices: indices >>> 0, values: values >>> 0 };
}
/** Unpack Rive Weight attributes back to [{ tendon, weight }] (tendon 0-based; -1 = identity slot). */
export function unpackWeights(indices, values) {
  const out = [];
  for (let i = 0; i < 4; i += 1) {
    const idx = ((indices >>> (8 * i)) & 255); const val = ((values >>> (8 * i)) & 255);
    if (!idx && !val) continue;
    out.push({ tendon: idx - 1, weight: val / 255 });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// IK solving
// ---------------------------------------------------------------------------------------------
/**
 * Precompute IK rotation overrides for every bone with an `ik` constraint.
 * `evalWorld(id, tentIk)` returns the world matrix of a node using the tentative IK rotation map.
 * Returns Map(boneId -> local rotation in radians) for bones whose rotation the solver controls.
 * `getIk(bone, prop)` (optional) resolves an animated override for the bone's IK constraint
 * (`strength`, `invertDirection` keyed on `bone.ik.id`); when absent the authored `bone.ik[prop]` is used.
 */
export function solveIKChains(doc, parents, evalWorld, getIk) {
  const ikRot = new Map();
  const ikBones = Object.values(doc.nodes).filter((n) => n.type === 'bone' && n.ik && n.ik.targetId && doc.nodes[n.ik.targetId]);
  if (!ikBones.length) return ikRot;
  const ikVal = (bone, prop, fallback) => {
    if (getIk) { const v = getIk(bone, prop); if (v !== undefined) return v; }
    const v = bone.ik ? bone.ik[prop] : undefined;
    return v === undefined || v === null ? fallback : v;
  };
  for (const bone of ikBones) {
    const targetId = bone.ik.targetId;
    const pbc = Math.max(0, Math.min(8, Number(ikVal(bone, 'parentBoneCount', 0)) || 0));
    const invert = !!ikVal(bone, 'invertDirection', false);
    const chainIds = [];
    // up to 3 refinement rounds so targets parented to the chain settle
    for (let round = 0; round < 3; round += 1) {
      const prev = JSON.stringify([...ikRot.entries()]);
      const tw = evalWorld(targetId, ikRot);
      const T = matApply(tw, 0, 0);
      if (pbc >= 1) {
        const upperId = parents.get(bone.id);
        const upper = upperId ? doc.nodes[upperId] : null;
        if (!upper || upper.type !== 'bone') continue;
        const grandId = parents.get(upperId);
        const gm = grandId ? evalWorld(grandId, ikRot) : matIdentity(); // upper bone's parent space
        // Port of rive-runtime IKConstraint::solve2 (b2->parent() == b1, i.e. the plain two-bone chain the
        // editor authors): everything is solved in the UPPER bone's parent space - each point is mapped
        // through inverse(parentWorld(upper)) - and the two results are LOCAL rotations (r1 for the upper
        // bone, r2 for the constrained bone relative to it). Solving in parent space is what makes a
        // mirrored parent (negative scaleX or scaleY on the group / bone above the chain) mirror the bend
        // the way the runtime does; a world-space solve cannot see the mirror and bends the wrong way.
        const invGm = matInvert(gm);
        const lw = evalWorld(bone.id, ikRot); const uw = evalWorld(upperId, ikRot);
        // pA = b1 world translation, pC = pB's joint (first child = the constrained bone) world translation,
        // pB = b2 tip world translation, pBT = target - all mapped through inverse(parentWorld(b1)).
        const pA = matApply(invGm, uw[4], uw[5]);
        const pC = matApply(invGm, lw[4], lw[5]);
        const tipW = matApply(lw, bone.w || 0, 0);
        const pB = matApply(invGm, tipW.x, tipW.y);
        const pBT = matApply(invGm, T.x, T.y);
        const av = { x: pB.x - pC.x, y: pB.y - pC.y };
        const bv = { x: pC.x - pA.x, y: pC.y - pA.y };
        const cv = { x: pBT.x - pA.x, y: pBT.y - pA.y };
        const a = Math.hypot(av.x, av.y); const b = Math.hypot(bv.x, bv.y); const c = Math.hypot(cv.x, cv.y);
        // law of cosines; NaN (degenerate zero-length inputs) clamps to acos(1) = 0 like the C++ min/max chain
        const acosC = (v) => (Number.isFinite(v) ? Math.acos(Math.max(-1, Math.min(1, v))) : 0);
        const A = acosC((-a * a + b * b + c * c) / (2 * b * c));
        const C = acosC((a * a + b * b - c * c) / (2 * a * b));
        const base = Math.atan2(cv.y, cv.x);
        const r1 = base + (invert ? -A : A);
        const r2 = invert ? (-C + PI) : (C - PI);
        ikRot.set(upperId, r1);
        ikRot.set(bone.id, r2);
        chainIds.length = 0; chainIds.push(upperId, bone.id);
      } else {
        // one-bone look-at (IKConstraint::solve1): direction to the target in the bone's PARENT space,
        // atan2 of that = the bone's local rotation (mirrored parents included)
        const pid = parents.get(bone.id);
        const pw = pid ? evalWorld(pid, ikRot) : matIdentity();
        const invPw = matInvert(pw);
        const tl = matApply(invPw, T.x, T.y);
        const r = Math.atan2(tl.y - (bone.y ?? 0), tl.x - (bone.x ?? 0));
        ikRot.set(bone.id, r);
        chainIds.length = 0; chainIds.push(bone.id);
      }
      if (JSON.stringify([...ikRot.entries()]) === prev) break;
    }
    // IK strength blends each chain bone's local angle from FK toward the solved IK angle by the shortest
    // arc (rive-runtime IKConstraint::constrain: fromAngle + wrap(toAngle - fromAngle) * strength).
    const rawStrength = ikVal(bone, 'strength', 1);
    const strength = rawStrength === undefined || rawStrength === null || !Number.isFinite(Number(rawStrength)) ? 1 : Number(rawStrength);
    if (strength !== 1) {
      for (const bid of chainIds) {
        if (!ikRot.has(bid) || !doc.nodes[bid]) continue;
        const fromAngle = (doc.nodes[bid].rotation || 0) % TAU;
        const toAngle = ikRot.get(bid) % TAU;
        let diff = toAngle - fromAngle;
        if (diff > PI) diff -= TAU; else if (diff < -PI) diff += TAU;
        ikRot.set(bid, fromAngle + diff * strength);
      }
    }
  }
  return ikRot;
}

// ---------------------------------------------------------------------------------------------
// Skinning deformation
// ---------------------------------------------------------------------------------------------
/** Blended deformation matrix of one vertex (null when it has no valid tendon weights -> identity slot). */
export function weightMatrix(skin, weights, worldOfBone) {
  let out = null; let total = 0;
  for (const w of weights || []) {
    const amt = Number(w.weight) || 0; if (amt <= 0) continue;
    const t = skin.tendons && skin.tendons[w.tendon];
    if (!t || !t.boneId) continue;
    const boneWorld = worldOfBone(t.boneId);
    const rel = matMul(boneWorld, matInvert(matFromAttrs(t.bind || {})));
    if (!out) out = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 6; i += 1) out[i] += rel[i] * amt;
    total += amt;
  }
  if (!out || total <= 0) return null;
  if (Math.abs(total - 1) > 1e-4) for (let i = 0; i < 6; i += 1) out[i] /= total;
  return out;
}

/**
 * Current world-space contour of one skinned points path.
 * `localContours` are the override-resolved local contours of that path (pointsContours output, verts have
 * absolute x/y and optional ix/iy/ox/oy handles); weights come from path.vertices in the same order.
 * worldOfBone(boneId) -> current bone world matrix. Returns null when the path has no usable skin.
 */
export function skinnedPathWorldContours(path, localContours, worldOfBone) {
  const skin = path.skin;
  if (!skin || !(skin.tendons || []).length || !localContours.length) return null;
  const bind = matFromAttrs(skin.bind || {});
  const vertices = path.vertices || [];
  return localContours.map((contour) => ({
    closed: contour.closed,
    verts: contour.verts.map((cv, i) => {
      const v = vertices[i] || {};
      const hasW = v.weights && v.weights.some((w) => Number(w.weight) > 0);
      // A vertex with no weights holds its bind position (RML index 0 = identity slot): world = bind * local.
      const map = (weights, x, y) => {
        if (!hasW) return matApply(bind, x, y);
        const m = weightMatrix(skin, weights, worldOfBone);
        return matApply(m ? matMul(m, bind) : bind, x, y);
      };
      const P = map(v.weights, cv.x, cv.y);
      const out = { x: P.x, y: P.y };
      if (cv.ox != null || cv.oy != null) { const q = map(v.outWeights || v.weights, cv.ox ?? cv.x, cv.oy ?? cv.y); out.ox = q.x; out.oy = q.y; }
      if (cv.ix != null || cv.iy != null) { const q = map(v.inWeights || v.weights, cv.ix ?? cv.x, cv.iy ?? cv.y); out.ix = q.x; out.iy = q.y; }
      return out;
    }),
  }));
}

// ---------------------------------------------------------------------------------------------
// Binding + auto weights (rest pose = authored transforms with IK applied, no animation)
// ---------------------------------------------------------------------------------------------
function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax; const vy = by - ay;
  const L2 = vx * vx + vy * vy;
  let t = L2 > 1e-9 ? ((px - ax) * vx + (py - ay) * vy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}

/**
 * Compute skin weights for the vertices of one points path against a list of bones (world/artboard space).
 * `baseXform(v)` maps a vertex local point to artboard space at rest (the shape's world matrix at bind).
 * Strategy: inverse-square distance to each bone segment, keep `maxInfluences`, drop influences below
 * `minWeight` of the strongest, normalise to 1.
 */
export function autoWeightsForPath(doc, path, baseXform, boneIds, rc, opts = {}) {
  const maxInf = Math.max(1, Math.min(MAX_INFLUENCES, opts.maxInfluences ?? 2));
  const segments = boneIds.map((id) => {
    // The bone's world matrix already places its origin: base = world * (0,0), tip = world * (length,0).
    const b = doc.nodes[id]; const m = rc.worldMatrix(id);
    const base = matApply(m, 0, 0);
    const tip = matApply(m, b.w ?? 0, 0);
    return { id, base, tip };
  });
  const power = opts.power ?? 2;
  return (path.vertices || []).map((v) => {
    const p = baseXform(v.x ?? 0, v.y ?? 0);
    const scored = segments.map((s, i) => {
      const d = distToSegment(p.x, p.y, s.base.x, s.base.y, s.tip.x, s.tip.y);
      return { tendon: i, score: 1 / Math.pow(d + 1, power) };
    }).sort((a, b) => b.score - a.score).slice(0, maxInf);
    const top = scored[0].score;
    const kept = scored.filter((s) => s.score >= top * (opts.minRatio ?? 0.02));
    const total = kept.reduce((sum, s) => sum + s.score, 0);
    return kept.map((s) => ({ tendon: s.tendon, weight: Math.round((s.score / total) * 10000) / 10000 }));
  });
}

/**
 * Bind shapes to bones. For each shape (must have points paths; other paths are skipped) every points
 * path gets a Skin with one Tendon per bone and auto weights per vertex. Mutates `doc`.
 * rc: render context at the rest pose (buildRenderContext(doc, {})).
 * Returns { bound: [{ shapeId, pathId, vertices }], skipped: [shapeId] }.
 */
export function bindSkin(doc, shapeIds, boneIds, rc, opts = {}) {
  const bones = (boneIds || []).filter((id) => doc.nodes[id] && doc.nodes[id].type === 'bone');
  const result = { bound: [], skipped: [] };
  if (!bones.length) return result;
  for (const sid of shapeIds) {
    const shape = doc.nodes[sid];
    if (!shape || shape.type !== 'shape') { result.skipped.push(sid); continue; }
    const shapeWorld = rc.worldMatrix(sid);
    let did = false;
    for (const path of shape.paths || []) {
      if (path.type !== 'points' || !(path.vertices || []).length) continue;
      const tendons = bones.map((id) => ({ id: `t_${id}_${Math.random().toString(36).slice(2, 7)}`, boneId: id, name: doc.nodes[id].name || 'Bone', bind: matToAttrs(rc.worldMatrix(id)) }));
      const skin = { name: 'Skin', bind: matToAttrs(shapeWorld), tendons };
      const weights = autoWeightsForPath(doc, path, (x, y) => matApply(shapeWorld, x, y), bones, rc, opts);
      path.skin = skin;
      path.vertices.forEach((v, i) => { v.weights = weights[i]; delete v.inWeights; delete v.outWeights; });
      result.bound.push({ shapeId: sid, pathId: path.id, vertices: path.vertices.length, tendons: tendons.length });
      did = true;
    }
    if (!did) result.skipped.push(sid);
  }
  return result;
}

/** Remove skin + weights from shapes. */
export function unbindSkin(doc, shapeIds) {
  let n = 0;
  for (const sid of shapeIds) {
    const shape = doc.nodes[sid]; if (!shape || shape.type !== 'shape') continue;
    for (const path of shape.paths || []) {
      if (path.skin) { delete path.skin; n += 1; }
      for (const v of path.vertices || []) { delete v.weights; delete v.inWeights; delete v.outWeights; }
    }
  }
  return n;
}

/** Validate a skin before export; returns a list of human-readable problems (empty = ok). */
export function auditSkin(doc, path) {
  const problems = [];
  const skin = path.skin; if (!skin) return problems;
  if (!(skin.tendons || []).length) problems.push('skin has no tendons');
  for (const t of skin.tendons || []) if (!doc.nodes[t.boneId] || doc.nodes[t.boneId].type !== 'bone') problems.push(`tendon ${t.name} points at a missing bone`);
  (path.vertices || []).forEach((v, i) => {
    const ws = (v.weights || []).filter((w) => w.weight > 0);
    if (!ws.length) problems.push(`vertex ${i} has no bone influence (weight-without-bone)`);
    if (ws.length > MAX_INFLUENCES) problems.push(`vertex ${i} has ${ws.length} influences (max 4)`);
    for (const w of ws) if (!skin.tendons[w.tendon]) problems.push(`vertex ${i} refers to tendon ${w.tendon} which does not exist`);
    const total = ws.reduce((s, w) => s + w.weight, 0);
    if (ws.length && Math.abs(total - 1) > 0.01) problems.push(`vertex ${i} weights sum to ${total.toFixed(3)} (should be 1)`);
  });
  return problems;
}
