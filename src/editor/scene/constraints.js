// Rigging constraints other than IK (M2 follow-up): translation, rotation, scale, transform, distance and
// follow-path constraints, stored per node as `node.constraints = [...]` in child order.
//
// Semantics are ported from the rive-runtime C++ (src/constraints/*.cpp) and pinned by the official CLI 1.16.0
// through rea/tools/probe-constraints.mjs (162 cases, results in rea/captures/_probe-constraints/). Notes:
// docs/rive-spec-notes/m2-constraints.md. Summary:
//   - Constraints run after `world = parentWorld * local`, one after another in array order; each reads the
//     target's already-constrained world matrix. A missing / hidden target makes the constraint a no-op
//     (translation, rotation and scale with no target at all keep the node unchanged, clamps still apply to
//     translation). Cycles are broken by the renderer's recursion guard.
//   - Spaces: sourceSpace 'local' = the target's parent frame (`inv(parentWorld(target)) * world(target)`);
//     destSpace 'local' = the constrained node's parent frame (result is mapped through its parent world);
//     minMaxSpace 'local' = clamp in the node's parent frame.
//   - strength blends the world result around the node's own world transform: rotations/positions/scales are
//     interpolated component-wise; rotation angles blend by the shortest arc.
//   - Follow-path measures the target Shape's paths IN WORLD SPACE (target world transform applied to the
//     path points, as CLI 1.16.0 does): distance is a percentage of the total length, wrapped into [0,1);
//     orient blends from the target's world rotation toward the world tangent; offset adds the node's own
//     authored local (x, y). Position = world path point (lerped with strength). Non-path targets copy the
//     target's world transform instead. `originX/originY` of TransformConstraint offset the target by
//     `bounds.left + bounds.width * originX`, `bounds.top + bounds.height * originY` in the target's local
//     space (targetTransform()); the target's constraint bounds are empty for plain shapes/nodes (CLI-probed:
//     inert) and the text layout box for Text nodes (constraintBoundsOf).
import { matIdentity, matMul, matApply, flattenContours, transformContours } from './geometry.js';

const PI = Math.PI;
const TAU = PI * 2;
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const bool = (v, d) => (v === undefined || v === null ? d : v === true || v === 1 || v === 'true');
const isLocal = (v) => v === 'local' || v === 1 || v === '1';
const lerp = (a, b, t) => a * (1 - t) + b * t;

export const CONSTRAINT_TYPES = ['translation', 'rotation', 'scale', 'transform', 'distance', 'followPath'];
export const FOLLOW_PATH_TOLERANCE = 0.25;

/** Inverse of a 2x3 matrix, or null when singular (C++ `Mat2D::invert` failure -> the constraint bails out). */
export function matInvertOrNull(m) {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return null;
  const id = 1 / det;
  return [m[3] * id, -m[1] * id, -m[2] * id, m[0] * id, (m[2] * m[5] - m[3] * m[4]) * id, (m[1] * m[4] - m[0] * m[5]) * id];
}

/** Mat2D::decompose() -> { x, y, rotation, scaleX, scaleY, skew }. */
export function decompose(m) {
  const m0 = m[0], m1 = m[1], m2 = m[2], m3 = m[3];
  const rotation = Math.atan2(m1, m0);
  const denom = m0 * m0 + m1 * m1;
  const scaleX = Math.sqrt(denom);
  const scaleY = scaleX === 0 ? 0 : (m0 * m3 - m2 * m1) / scaleX;
  const skew = Math.atan2(m0 * m2 + m1 * m3, denom);
  return { x: m[4], y: m[5], rotation, scaleX, scaleY, skew };
}

/** Mat2D::compose() -> [a, b, c, d, tx, ty]. */
export function composeComponents(c) {
  const s = c.rotation ? Math.sin(c.rotation) : 0;
  const co = c.rotation ? Math.cos(c.rotation) : 1;
  const sx = c.scaleX, sy = c.scaleY;
  const m = [co * sx, s * sx, -s * sy, co * sy, c.x, c.y];
  if (c.skew) { m[2] = m[0] * c.skew + m[2]; m[3] = m[1] * c.skew + m[3]; }
  return m;
}

/**
 * constraintBounds() of a node used as a constraint target (rive-runtime `TransformComponent::constraintBounds`).
 * Shapes, bones, groups, images and clips return an empty AABB, so TransformConstraint originX/originY translate
 * nothing. Text is the one override: `include/rive/text/text.hpp` -> `constraintBounds() { return localBounds(); }`
 * and `src/text/text.cpp`:
 *   AABB::fromLTWH(m_bounds.minX - width * originX(), m_bounds.minY - height * originY(), width, height)
 * i.e. the LAYOUT box (not the ink) of size w×h placed around the text's own originX/originY. The clone's text
 * node stores its layout box as w×h around the anchor (renderer.js localBoxOf: x0 = -(originX ?? 0.5) * w), so
 * the same box is returned here. null = no bounds.
 */
export function constraintBoundsOf(node) {
  if (!node || node.type !== 'text') return null;
  const fin = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null));
  const w = fin(node.w) || 0, h = fin(node.h) || 0;
  if (!(w || h)) return null;
  const ox = fin(node.originX), oy = fin(node.originY);
  const x = -(ox === null ? 0.5 : ox) * w;
  const y = -(oy === null ? 0.5 : oy) * h;
  return { x, y, w, h };
}

/** Wrap an angle difference into (-PI, PI] the way the constraint code does. */
export function wrapAngleDiff(diff) {
  if (diff > PI) return diff - TAU;
  if (diff < -PI) return diff + TAU;
  return diff;
}

// ---------------------------------------------------------------------------------------------
// Follow-path measure: world-space polylines of the target's paths, sampled by percentage.
// ---------------------------------------------------------------------------------------------
/**
 * Build a path measure over world-space cubic contours (flattened). Returns
 * { length, atPercentage(p) -> { pos: {x,y}, tan: {x,y} } | null }.
 */
export function buildPathMeasure(worldContours, tolerance = FOLLOW_PATH_TOLERANCE) {
  const flat = flattenContours(worldContours, tolerance).filter((f) => f.closed || f.pts.length > 1);
  const parts = [];
  let total = 0;
  for (const f of flat) {
    parts.push({ pts: f.pts, closed: f.closed, start: total, length: f.length });
    total += f.length;
  }
  function atDistance(distance) {
    if (!parts.length) return null;
    let d = Math.max(0, distance);
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      const isLast = i + 1 === parts.length;
      if (d - part.length <= 1e-6 || isLast) {
        const pts = part.pts;
        const segs = part.closed ? pts.length : pts.length - 1;
        let rem = Math.max(0, Math.min(d, part.length));
        for (let s = 0; s < segs; s += 1) {
          const a = pts[s];
          const b = pts[(s + 1) % pts.length];
          const dx = b.x - a.x, dy = b.y - a.y;
          const len = Math.hypot(dx, dy);
          if (len <= 1e-9) continue;
          if (rem <= len || s === segs - 1) {
            const t = Math.max(0, Math.min(1, rem / len));
            return { pos: { x: a.x + dx * t, y: a.y + dy * t }, tan: { x: dx / len, y: dy / len } };
          }
          rem -= len;
        }
        // degenerate part (all points coincide)
        return { pos: { x: pts[0].x, y: pts[0].y }, tan: { x: 1, y: 0 } };
      }
      d -= part.length;
    }
    return null;
  }
  function atPercentage(percentage) {
    if (!parts.length || !(total > 0)) return null;
    let p = percentage % 1;
    if (p < 0) p += 1;
    const EPS = 1e-6;
    if (Math.abs(percentage) > EPS && Math.abs(p) < EPS) p = 1;
    return atDistance(total * p);
  }
  return { length: total, parts, atPercentage, atDistance };
}

// ---------------------------------------------------------------------------------------------
// Constraint application
// ---------------------------------------------------------------------------------------------
function propReader(constraint, overrides) {
  const o = overrides && overrides[constraint.id];
  return (name, fallback) => {
    if (o && o[name] !== undefined) return o[name];
    const v = constraint[name];
    return v === undefined || v === null ? fallback : v;
  };
}

/**
 * Apply one constraint to the node's world matrix.
 * env: { doc, node, parents, worldOf(id), parentWorldOf(id), resolve(id), contoursOf(target) }
 *   - worldOf(id): world matrix of a node (or null when unknown)
 *   - parentWorldOf(id): world matrix of the node's parent (identity at artboard level)
 *   - resolve(targetId): { node, path? } | null   (path = the single Path object when the target is a Path id)
 *   - contoursOf(shape, path): local-space cubic contours of the target's paths
 */
export function constrainWorld(constraint, world, local, overrides, env) {
  const P = propReader(constraint, overrides);
  const strength = num(P('strength', 1), 1);
  const type = constraint.type;
  const targetId = constraint.targetId;
  const info = targetId ? env.resolve(targetId) : null;
  const tgt = info ? info.node : null;
  if (tgt && tgt.visible === false) return world; // collapsed target: no-op
  if (type === 'transform' || type === 'distance' || type === 'followPath') {
    if (!tgt) return world;
  }
  if (type === 'translation') {
    const A = [world[4], world[5]];
    let B;
    if (!tgt) {
      B = [A[0], A[1]];
    } else {
      const doesCopy = bool(P('doesCopy', true), true);
      const doesCopyY = bool(P('doesCopyY', true), true);
      const offset = bool(P('offset', false), false);
      const srcLocal = isLocal(P('sourceSpace', 'world'));
      const dstLocal = isLocal(P('destSpace', 'world'));
      const localA = offset && (doesCopy || doesCopyY) ? [num(local.x, 0), num(local.y, 0)] : [0, 0];
      let tW = env.worldOf(tgt.id);
      if (srcLocal) {
        const inv = matInvertOrNull(env.parentWorldOf(tgt.id));
        if (!inv) return world;
        tW = matMul(inv, tW);
      }
      B = [tW[4], tW[5]];
      if (!doesCopy) B[0] = dstLocal ? 0 : A[0];
      else { B[0] *= num(P('copyFactor', 1), 1); if (offset) B[0] += localA[0]; }
      if (!doesCopyY) B[1] = dstLocal ? 0 : A[1];
      else { B[1] *= num(P('copyFactorY', 1), 1); if (offset) B[1] += localA[1]; }
      if (dstLocal) { const q = matApply(env.parentWorldOf(env.node.id), B[0], B[1]); B = [q.x, q.y]; }
    }
    const clampLocal = isLocal(P('minMaxSpace', 'world'));
    if (clampLocal) {
      const inv = matInvertOrNull(env.parentWorldOf(env.node.id));
      if (!inv) return world;
      const q = matApply(inv, B[0], B[1]); B = [q.x, q.y];
    }
    const minX = num(P('minValue', 0), 0), maxX = num(P('maxValue', 0), 0);
    const minY = num(P('minValueY', 0), 0), maxY = num(P('maxValueY', 0), 0);
    if (bool(P('max', false), false) && B[0] > maxX) B[0] = maxX;
    if (bool(P('min', false), false) && B[0] < minX) B[0] = minX;
    if (bool(P('maxY', false), false) && B[1] > maxY) B[1] = maxY;
    if (bool(P('minY', false), false) && B[1] < minY) B[1] = minY;
    if (clampLocal) { const q = matApply(env.parentWorldOf(env.node.id), B[0], B[1]); B = [q.x, q.y]; }
    const w = world.slice();
    w[4] = lerp(A[0], B[0], strength);
    w[5] = lerp(A[1], B[1], strength);
    return w;
  }

  if (type === 'rotation' || type === 'scale') {
    if (!tgt) return world;
    const isRot = type === 'rotation';
    const A = decompose(world);
    const srcLocal = isLocal(P('sourceSpace', 'world'));
    const dstLocal = isLocal(P('destSpace', 'world'));
    let tW = env.worldOf(tgt.id);
    if (srcLocal) {
      const inv = matInvertOrNull(env.parentWorldOf(tgt.id));
      if (!inv) return world;
      tW = matMul(inv, tW);
    }
    let B = decompose(tW);
    const compParent = env.parentWorldOf(env.node.id);
    const offset = bool(P('offset', false), false);
    if (isRot) {
      if (!bool(P('doesCopy', true), true)) B.rotation = dstLocal ? 0 : A.rotation;
      else {
        B.rotation *= num(P('copyFactor', 1), 1);
        if (offset) B.rotation += num(local.rotation, 0);
      }
    } else {
      if (!bool(P('doesCopy', true), true)) B.scaleX = dstLocal ? 1 : A.scaleX;
      else {
        B.scaleX *= num(P('copyFactor', 1), 1);
        if (offset) B.scaleX *= num(local.scaleX, 1);
      }
      if (!bool(P('doesCopyY', true), true)) B.scaleY = dstLocal ? 1 : A.scaleY;
      else {
        B.scaleY *= num(P('copyFactorY', 1), 1);
        if (offset) B.scaleY *= num(local.scaleY, 1);
      }
    }
    if (dstLocal) B = decompose(matMul(compParent, composeComponents(B)));
    const clampLocal = isLocal(P('minMaxSpace', 'world'));
    if (clampLocal) {
      const inv = matInvertOrNull(compParent);
      if (!inv) return world;
      B = decompose(matMul(inv, composeComponents(B)));
    }
    if (isRot) {
      const minOn = bool(P('min', false), false), maxOn = bool(P('max', false), false);
      if (minOn || maxOn) {
        const minV = num(P('minValue', 0), 0), maxV = num(P('maxValue', 0), 0);
        const center = minOn && maxOn ? (minV + maxV) * 0.5 : maxOn ? maxV : minV;
        let rot = B.rotation - center;
        rot -= TAU * Math.floor((rot + PI) / TAU);
        rot += center;
        if (maxOn && rot > maxV) rot = maxV;
        if (minOn && rot < minV) rot = minV;
        B.rotation = rot;
      }
    } else {
      const minV = num(P('minValue', 0), 0), maxV = num(P('maxValue', 0), 0);
      const minY = num(P('minValueY', 0), 0), maxY = num(P('maxValueY', 0), 0);
      if (bool(P('max', false), false) && B.scaleX > maxV) B.scaleX = maxV;
      if (bool(P('min', false), false) && B.scaleX < minV) B.scaleX = minV;
      if (bool(P('maxY', false), false) && B.scaleY > maxY) B.scaleY = maxY;
      if (bool(P('minY', false), false) && B.scaleY < minY) B.scaleY = minY;
    }
    if (clampLocal) B = decompose(matMul(compParent, composeComponents(B)));
    const diff = wrapAngleDiff((B.rotation % TAU) - (A.rotation % TAU));
    if (isRot) {
      B.rotation = A.rotation + diff * strength;
      B.x = A.x; B.y = A.y; B.scaleX = A.scaleX; B.scaleY = A.scaleY; B.skew = A.skew;
    } else {
      B.rotation = A.rotation; B.x = A.x; B.y = A.y;
      B.scaleX = lerp(A.scaleX, B.scaleX, strength);
      B.scaleY = lerp(A.scaleY, B.scaleY, strength);
      B.skew = A.skew;
    }
    return composeComponents(B);
  }

  if (type === 'transform') {
    // TransformConstraint::targetTransform(): tgt->worldTransform() * fromTranslate(
    //   bounds.left + bounds.width * originX, bounds.top + bounds.height * originY)
    // with the CONSTRAINT's own originX/originY (default 0). Shapes/nodes have empty constraint bounds, so the
    // translate is (0,0) and originX/Y are inert on them; Text targets use their layout box (probed: inert on
    // shapes; runtime source include/rive/text/text.hpp + src/constraints/transform_constraint.cpp).
    let B = env.worldOf(tgt.id);
    const cb = constraintBoundsOf(tgt);
    if (cb) {
      const tx = cb.x + cb.w * num(P('originX', 0), 0);
      const ty = cb.y + cb.h * num(P('originY', 0), 0);
      B = matMul(B, [1, 0, 0, 1, tx, ty]);
    }
    if (isLocal(P('sourceSpace', 'world'))) {
      const inv = matInvertOrNull(env.parentWorldOf(tgt.id));
      if (!inv) return world;
      B = matMul(inv, B);
    }
    if (isLocal(P('destSpace', 'world'))) B = matMul(env.parentWorldOf(env.node.id), B);
    const CA = decompose(world);
    const CB = decompose(B);
    const diff = wrapAngleDiff((CB.rotation % TAU) - (CA.rotation % TAU));
    CB.rotation = CA.rotation + diff * strength;
    CB.x = lerp(CA.x, CB.x, strength);
    CB.y = lerp(CA.y, CB.y, strength);
    CB.scaleX = lerp(CA.scaleX, CB.scaleX, strength);
    CB.scaleY = lerp(CA.scaleY, CB.scaleY, strength);
    CB.skew = lerp(CA.skew, CB.skew, strength);
    return composeComponents(CB);
  }

  if (type === 'distance') {
    const tW = env.worldOf(tgt.id);
    const targetX = tW[4], targetY = tW[5];
    const ourX = world[4], ourY = world[5];
    let dx = ourX - targetX, dy = ourY - targetY;
    const current = Math.hypot(dx, dy);
    const distance = num(P('distance', 100), 100);
    const mode = P('mode', 'closer') || 'closer';
    if (mode === 'closer' || mode === 0 || mode === '0') { if (current < distance) return world; }
    else if (mode === 'further' || mode === 1 || mode === '1') { if (current > distance) return world; }
    if (current < 0.001) return world;
    const k = distance / current;
    dx *= k; dy *= k;
    const px = lerp(ourX, targetX + dx, strength);
    const py = lerp(ourY, targetY + dy, strength);
    const w = world.slice();
    w[4] = px; w[5] = py;
    return w;
  }

  if (type === 'followPath') {
    const isPathTarget = tgt.type === 'shape' || !!info.path;
    const tW = env.worldOf(tgt.id);
    let B;
    if (isPathTarget) {
      const localContours = env.contoursOf(tgt, info.path || null);
      const worldContours = transformContours(localContours, tW);
      const measure = buildPathMeasure(worldContours);
      const result = measure.atPercentage(num(P('distance', 0), 0));
      const orient = bool(P('orient', true), true);
      if (orient) {
        const angleB = Math.atan2(tW[1], tW[0]) % TAU;
        const diff = result ? wrapAngleDiff(Math.atan2(result.tan.y, result.tan.x) - angleB) : 0;
        const a = angleB + diff * strength;
        const c = Math.cos(a), s = Math.sin(a);
        B = [c, s, -s, c, 0, 0];
      } else {
        B = tW.slice();
      }
      let px = result ? result.pos.x : 0, py = result ? result.pos.y : 0;
      if (bool(P('offset', false), false)) { px += num(local.x, 0); py += num(local.y, 0); }
      B[4] = px; B[5] = py;
    } else {
      B = tW.slice();
    }
    const A = decompose(world);
    if (isLocal(P('sourceSpace', 'world'))) {
      const inv = matInvertOrNull(env.parentWorldOf(tgt.id));
      if (!inv) return world;
      B = matMul(inv, B);
    }
    if (isLocal(P('destSpace', 'world'))) B = matMul(env.parentWorldOf(env.node.id), B);
    let C = decompose(B);
    if (!bool(P('orient', true), true)) C.rotation = A.rotation % TAU;
    C.x = lerp(A.x, C.x, strength);
    C.y = lerp(A.y, C.y, strength);
    C.scaleX = A.scaleX; C.scaleY = A.scaleY; C.skew = A.skew;
    return composeComponents(C);
  }
  return world;
}

/**
 * Apply a node's whole constraint list, in order.
 * env: { doc, node, parents, worldOf(id), parentWorldOf(id), resolve(id), contoursOf(target, path) }
 */
export function applyConstraints(world, local, env, overrides) {
  const list = env.node && env.node.constraints;
  if (!list || !list.length) return world;
  let w = world;
  for (const c of list) {
    if (!c) continue;
    w = constrainWorld(c, w, local, overrides, env);
  }
  return w;
}
