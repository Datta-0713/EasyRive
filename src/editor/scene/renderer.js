// Scene renderer: one code path for the editor stage, the player and export.
// Rive rules implemented here (docs/rive-spec-nodes/m1-vector-animation.md):
//   - first sibling declared paints on top; paints inside a shape paint last-declared-on-top
//   - opacity multiplies down the tree
//   - blendModeValue on drawables and paints; ClippingShape clips the parent and all descendants
//   - fills / strokes with gradient sources, dash, trim, stroke position, feather (approximated)
import { blendCanvas, blendName, fillRuleCanvas, ARTBOARD_FILL_ID } from './constants.js';
import { sampleTimeline, wrapTime } from './timeline.js';
import {
  buildShapeContours, pointsContours, contoursToPath2D, flattenContours, trimPolylines, dashPolylines, polylinesToPath2D,
  transformContours, localMatrix, matMul, matInvert, matIdentity, matApply, samplePolylines, shellBounds,
} from './geometry.js';
import { resolvePaint, canvasStyle, trimIsIdentity, dashIsActive } from './paint.js';
import { parentMap, findObject } from './document.js';
import { solveIKChains, skinnedPathWorldContours } from './rig.js';
import { applyConstraints } from './constraints.js';

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** Resolve a node property: timeline override first, then authored value, then fallback. */
export function nodeVal(node, prop, overrides, fallback) {
  const o = overrides && overrides[node.id];
  if (o && o[prop] !== undefined) return o[prop];
  const v = node[prop];
  return v === undefined ? fallback : v;
}

/**
 * Precompute animation overrides, parent links and world matrices for one frame.
 * opts: { animationId | timeline, frame | seconds | time (0..1 of duration), overrides }
 */
export function buildRenderContext(doc, opts = {}) {
  let overrides = opts.overrides || {};
  let timeline = opts.timeline || null;
  if (!timeline && opts.animationId) timeline = (doc.animations || []).find((a) => a.id === opts.animationId) || null;
  if (!timeline && opts.animationIndex != null) timeline = (doc.animations || [])[opts.animationIndex] || null;
  if (timeline) {
    const fps = timeline.fps || 60;
    let frame;
    if (opts.frame != null) frame = opts.frame;
    else if (opts.seconds != null) frame = opts.seconds * fps;
    else if (opts.time != null) frame = opts.time * (timeline.duration || 1);
    else frame = 0;
    overrides = { ...overrides, ...sampleTimeline(timeline, wrapTime(timeline, frame)) };
  }
  const parents = parentMap(doc);
  const cache = new Map();
  // World matrix of a node, optionally using a tentative IK rotation map (boneId -> local rotation radians).
  const computeWorld = (id, ikMap, seen) => {
    const n = doc.nodes[id];
    if (!n) return matIdentity();
    if (seen && seen.has(id)) return matIdentity(); // cyclic parent guard
    const isIk = n.type === 'bone' && ikMap && ikMap.has(id);
    const lm = localMatrix(
      num(nodeVal(n, 'x', overrides, 0), 0), num(nodeVal(n, 'y', overrides, 0), 0),
      isIk ? ikMap.get(id) : num(nodeVal(n, 'rotation', overrides, 0), 0),
      num(nodeVal(n, 'scaleX', overrides, 1), 1), num(nodeVal(n, 'scaleY', overrides, 1), 1),
    );
    const p = parents.get(id);
    if (!p) return lm;
    const nextSeen = seen || new Set(); nextSeen.add(id);
    return matMul(computeWorld(p, ikMap, nextSeen), lm);
  };
  // IK constraints (M2): bones with an `ik` solve against their target before matrices are cached.
  // IK constraints are animatable objects (ik.id): timeline overrides may key `strength` / `invertDirection`.
  const getIk = (bone, prop) => {
    const ikId = bone.ik && bone.ik.id;
    const o = ikId && overrides[ikId];
    return o ? o[prop] : undefined;
  };
  const ikRot = solveIKChains(doc, parents, computeWorld, getIk);
  // Constraints (M2): node.constraints are applied to the world matrix after `parentWorld * local`, in array
  // order; each reads its target's already-constrained world matrix (src/editor/scene/constraints.js).
  // `worldStack` breaks constraint/target cycles: a re-entrant lookup reads the in-progress node's base
  // world (pre-constraint) matrix, so a self-target behaves like "before my own constraints ran".
  const worldStack = new Map();
  const localOf = (id, n) => {
    const x = num(nodeVal(n, 'x', overrides, 0), 0);
    const y = num(nodeVal(n, 'y', overrides, 0), 0);
    const rotation = n.type === 'bone' && ikRot.has(id) ? ikRot.get(id) : num(nodeVal(n, 'rotation', overrides, 0), 0);
    const scaleX = num(nodeVal(n, 'scaleX', overrides, 1), 1);
    const scaleY = num(nodeVal(n, 'scaleY', overrides, 1), 1);
    return { x, y, rotation, scaleX, scaleY, matrix: localMatrix(x, y, rotation, scaleX, scaleY) };
  };
  const parentWorldOf = (id) => {
    const p = parents.get(id);
    return p && doc.nodes[p] ? worldMatrix(p) : matIdentity();
  };
  // targetId -> { node, path } — a node id, or a path id (follow-path can ride a single PointsPath).
  const resolveTarget = (targetId) => {
    const node = doc.nodes[targetId];
    if (node && node.type !== 'clip') return { node, path: null };
    const o = findObject(doc, targetId);
    if (!o || !o.node || o.node.type === 'clip') return null;
    if (o.kind === 'path') return { node: o.node, path: o.obj };
    return o.obj === o.node ? { node: o.node, path: null } : null;
  };
  const contoursOf = (target, path) => {
    if (path) return buildShapeContours({ paths: [path] }, get);
    return shapeContours(doc, target, { get });
  };
  const worldMatrix = (id) => {
    if (cache.has(id)) return cache.get(id);
    const n = doc.nodes[id];
    if (!n) { const m = matIdentity(); cache.set(id, m); return m; }
    if (worldStack.has(id)) return worldStack.get(id).wm;
    const slot = { wm: matIdentity() };
    worldStack.set(id, slot);
    let wm;
    try {
      const local = localOf(id, n);
      const p = parents.get(id);
      wm = p ? matMul(worldMatrix(p), local.matrix) : local.matrix;
      slot.wm = wm;
      if (n.constraints && n.constraints.length) {
        const env = { doc, node: n, parents, worldOf: worldMatrix, parentWorldOf, resolve: resolveTarget, contoursOf };
        wm = applyConstraints(wm, local, env, overrides);
      }
    } finally {
      worldStack.delete(id);
    }
    cache.set(id, wm);
    return wm;
  };
  const get = (id, prop, fallback) => {
    const o = id && overrides[id];
    if (o && Object.prototype.hasOwnProperty.call(o, prop)) return o[prop];
    return fallback;
  };
  return { overrides, timeline, parents, worldMatrix, get, ikRot };
}

const isSkinnedPath = (p) => !!(p && p.type === 'points' && p.skin && (p.skin.tendons || []).length);

/** Build the contour list of a shape in its own local space using resolved properties (unskinned paths only). */
export function shapeContours(doc, shape, rc) {
  const paths = shape.paths || [];
  if (!paths.some(isSkinnedPath)) return buildShapeContours(shape, rc.get);
  return buildShapeContours({ ...shape, paths: paths.filter((p) => !isSkinnedPath(p)) }, rc.get);
}

/**
 * World-space (artboard) contours of the skinned paths of a shape, deformed by their bones.
 * See rig.js for the deformation formula (BoneWorld * inv(Tendon.bind) * Skin.bind * vertex).
 */
export function shapeSkinnedWorldContours(shape, rc) {
  const out = [];
  const worldOfBone = (bid) => rc.worldMatrix(bid);
  for (const p of shape.paths || []) {
    if (!isSkinnedPath(p)) continue;
    const rp = {};
    for (const k of Object.keys(p)) rp[k] = (k === 'id' || k === 'type' || k === 'name' || k === 'vertices' || k === 'skin') ? p[k] : rc.get(p.id, k, p[k]);
    rp.vertices = (p.vertices || []).map((v) => {
      const rv = { ...v };
      for (const k of ['x', 'y', 'radius', 'rotation', 'distance', 'inRotation', 'inDistance', 'outRotation', 'outDistance']) {
        if (v[k] !== undefined) rv[k] = rc.get(v.id, k === 'x' ? 'vx' : k === 'y' ? 'vy' : k, v[k]);
      }
      return rv;
    });
    const local = pointsContours(rp);
    const world = skinnedPathWorldContours(p, local, worldOfBone);
    if (world && world.length) out.push(...world);
  }
  return out;
}

/** Contours of any shape in artboard space (deformed contours for skinned paths). */
export function shapeWorldContours(doc, shapeId, rc) {
  const n = doc.nodes[shapeId];
  if (!n || n.type !== 'shape') return [];
  const local = transformContours(shapeContours(doc, n, rc), rc.worldMatrix(shapeId));
  const skinned = shapeSkinnedWorldContours(n, rc);
  return skinned.length ? [...local, ...skinned] : local;
}

function setTransform(ctx, m) {
  ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
}

/**
 * Effective artboard background fill. A data bind on the background SolidColor
 * (overrides[ARTBOARD_FILL_ID].colorValue, or `.fill`) wins over the authored doc.artboard.fill, exactly as
 * any other bind wins over a pose. Returns null when neither is set (callers pick their own fallback).
 */
export function artboardFill(doc, overrides) {
  const o = overrides && overrides[ARTBOARD_FILL_ID];
  const bound = o && (o.colorValue !== undefined ? o.colorValue : o.fill);
  if (typeof bound === 'string' && bound) return bound;
  return (doc && doc.artboard && doc.artboard.fill) || null;
}

/** Draw the artboard contents in artboard coordinates (ctx must already map artboard coords to the target). */
export function drawArtboard(ctx, doc, opts = {}) {
  const rc = buildRenderContext(doc, opts);
  ctx.save();
  drawChildren(ctx, doc, doc.artboard.children, 1, matIdentity(), rc, opts);
  ctx.restore();
  return rc;
}

function drawChildren(ctx, doc, ids, parentOpacity, currentMatrix, rc, opts) {
  if (!ids || !ids.length) return;
  const clips = ids.map((id) => doc.nodes[id]).filter((n) => n && n.type === 'clip' && n.visible !== false && n.sourceId && doc.nodes[n.sourceId]);
  ctx.save();
  if (clips.length) {
    const inv = matInvert(currentMatrix);
    for (const c of clips) {
      const src = doc.nodes[c.sourceId];
      const contours = transformContours(shapeContours(doc, src, rc), matMul(inv, rc.worldMatrix(c.sourceId)));
      if (!contours.length) continue;
      const path = contoursToPath2D(contours);
      ctx.clip(path, c.fillRule === 'evenOdd' ? 'evenodd' : 'nonzero');
    }
  }
  for (let i = ids.length - 1; i >= 0; i -= 1) {
    drawNode(ctx, doc, ids[i], parentOpacity, currentMatrix, rc, opts);
  }
  ctx.restore();
}

function drawNode(ctx, doc, id, parentOpacity, currentMatrix, rc, opts) {
  const n = doc.nodes[id];
  if (!n || n.type === 'clip') return;
  if (opts.hidden && opts.hidden.has && opts.hidden.has(id)) return;
  const visible = n.visible !== false;
  const opacity = clamp01(num(nodeVal(n, 'opacity', rc.overrides, 1), 1)) * parentOpacity;
  if (!visible || opacity <= 0.0005) return;
  const world = rc.worldMatrix(id);
  const local = matMul(matInvert(currentMatrix), world);

  if (n.type === 'node') {
    ctx.save();
    setTransform(ctx, local);
    drawChildren(ctx, doc, n.children || [], opacity, world, rc, opts);
    ctx.restore();
    return;
  }
  if (n.type === 'bone') {
    if (opts.drawBones) {
      ctx.save();
      setTransform(ctx, local);
      drawBoneGlyph(ctx, n, opacity, opts.selectedId === id || (opts.selectedIds && opts.selectedIds.has(id)), false, !!(rc.ikRot && rc.ikRot.has(id)));
      ctx.restore();
    }
    // Shapes or nested bones parented to a bone are drawn on top of its glyph.
    if ((n.children || []).length) {
      ctx.save();
      setTransform(ctx, local);
      drawChildren(ctx, doc, n.children || [], opacity, world, rc, opts);
      ctx.restore();
    }
    return;
  }
  if (n.type === 'shape') {
    drawShape(ctx, doc, n, local, opacity, rc, opts);
    return;
  }
  if (n.type === 'image') {
    drawImage(ctx, doc, n, local, opacity, rc, opts);
    return;
  }
  if (n.type === 'text') {
    drawText(ctx, n, local, opacity, rc, opts);
  }
}

function withAlpha(color, alpha) {
  // multiply a colour string's alpha by `alpha` (used for feather approximations where filter is unavailable)
  if (!color || alpha >= 0.999) return color;
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color);
  if (!m) return color;
  const a = (m[2] ? parseInt(m[2], 16) / 255 : 1) * alpha;
  return `#${m[1]}${Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0')}`;
}

function drawShape(ctx, doc, n, local, opacity, rc, opts) {
  const contours = shapeContours(doc, n, rc);
  const skinned = shapeSkinnedWorldContours(n, rc);
  if (contours.length) {
    ctx.save();
    setTransform(ctx, local);
    paintShapeContours(ctx, n, contours, opacity, rc, opts);
    ctx.restore();
  }
  if (skinned.length) {
    // Deformed vertices come out in artboard space (world = Σ w·BoneWorld·inv(Tendon.bind)·Skin.bind·v).
    // Bring them back into the shape's local space and paint in the same space as an unskinned path:
    // gradients, feather offsets and stroke widths then use the shape's *current* world transform —
    // which is what the Rive runtime does for skinned paths (verified against the CLI on Kiko's tail:
    // painting the skinned pass in artboard space slid the tail gradient and mismatched ~16k pixels).
    const back = transformContours(skinned, matInvert(rc.worldMatrix(n.id)));
    ctx.save();
    setTransform(ctx, local);
    paintShapeContours(ctx, n, back, opacity, rc, opts);
    ctx.restore();
  }
}

function paintShapeContours(ctx, n, contours, opacity, rc, opts) {
  ctx.globalAlpha = opacity;
  let flat = null;
  const getFlat = () => { if (!flat) flat = flattenContours(contours); return flat; };
  const nodeBlend = blendName(n.blendMode);

  // paints: last-declared on top -> draw in declaration order
  for (const rawPaint of n.paints || []) {
    const paint = resolvePaint(rawPaint, rc.get);
    if (!paint.visible || !paint.source) continue;
    const mode = paint.blendMode || nodeBlend;
    ctx.save();
    ctx.globalCompositeOperation = blendCanvas(mode);
    const feather = paint.feather;
    if (feather && feather.strength > 0) {
      ctx.filter = `blur(${(feather.strength * 0.5).toFixed(2)}px)`;
      ctx.translate(feather.offsetX || 0, feather.offsetY || 0);
    }
    let style;
    try { style = canvasStyle(ctx, paint.source); } catch { ctx.restore(); continue; }

    if (paint.kind === 'fill') {
      ctx.fillStyle = style;
      ctx.fill(contoursToPath2D(contours), fillRuleCanvas(paint.fillRule === 'clockwise' ? 'nonZero' : paint.fillRule));
      ctx.restore();
      continue;
    }
    if (paint.kind === 'stroke') {
      const thickness = paint.thickness;
      if (!(thickness > 0)) { ctx.restore(); continue; }
      const trimmed = paint.trim && !trimIsIdentity(paint.trim) ? paint.trim : null;
      const dashed = dashIsActive(paint.dash) ? paint.dash : null;
      let path;
      if (trimmed || dashed) {
        let pls = getFlat();
        if (trimmed) pls = trimPolylines(pls, trimmed);
        if (dashed) pls = dashPolylines(pls, dashed);
        path = polylinesToPath2D(pls);
      } else {
        path = contoursToPath2D(contours);
      }
      ctx.strokeStyle = style;
      ctx.lineJoin = paint.join;
      ctx.lineCap = paint.cap;
      if (paint.position === 'inside' || paint.position === 'outside') {
        // Canvas strokes are centred: clip to the inside (or outside) and double the thickness.
        const bb = shellBounds(contours);
        const m = thickness + 2;
        const clipPath = new Path2D();
        clipPath.rect(bb.x - m, bb.y - m, bb.w + 2 * m, bb.h + 2 * m);
        clipPath.addPath(path);
        if (paint.position === 'inside') ctx.clip(path, fillRuleCanvas(paint.fillRule === 'clockwise' ? 'nonZero' : paint.fillRule));
        else ctx.clip(clipPath, 'evenodd');
        ctx.lineWidth = thickness * 2;
      } else {
        ctx.lineWidth = thickness;
      }
      ctx.stroke(path);
      ctx.restore();
      continue;
    }
    ctx.restore();
  }
}

function drawImage(ctx, doc, n, local, opacity, rc, opts) {
  ctx.save();
  setTransform(ctx, local);
  ctx.globalAlpha = opacity;
  ctx.globalCompositeOperation = blendCanvas(blendName(n.blendMode));
  const w = num(rc.get(n.id, 'w', n.w), 100);
  const h = num(rc.get(n.id, 'h', n.h), 100);
  const ox = (n.originX ?? 0.5) * w;
  const oy = (n.originY ?? 0.5) * h;
  const x0 = -ox; const y0 = -oy;
  const radius = Math.max(0, Math.min(n.cornerRadius || 0, w / 2, h / 2));
  const img = opts.images && n.assetId ? opts.images.get(n.assetId) : null;
  if (img && (img.complete === undefined || img.complete) && (img.naturalWidth || img.width)) {
    ctx.save();
    ctx.beginPath();
    if (radius > 0) ctx.roundRect(x0, y0, w, h, radius); else ctx.rect(x0, y0, w, h);
    ctx.clip();
    const iw = img.naturalWidth || img.width; const ih = img.naturalHeight || img.height;
    const crop = n.crop;
    if (crop && crop.w > 0 && crop.h > 0) {
      const cx = Math.max(0, Math.min(iw - 1, crop.x || 0)); const cy = Math.max(0, Math.min(ih - 1, crop.y || 0));
      const cw = Math.min(iw - cx, crop.w); const ch = Math.min(ih - cy, crop.h);
      if (cw > 0 && ch > 0) ctx.drawImage(img, cx, cy, cw, ch, x0, y0, w, h); else ctx.drawImage(img, x0, y0, w, h);
    } else {
      ctx.drawImage(img, x0, y0, w, h);
    }
    ctx.restore();
  } else if (opts.placeholders !== false && !opts.runtime) {
    ctx.fillStyle = '#2a2a35';
    ctx.beginPath();
    if (radius > 0) ctx.roundRect(x0, y0, w, h, radius); else ctx.rect(x0, y0, w, h);
    ctx.fill();
    ctx.fillStyle = '#8888a0';
    ctx.font = '600 12px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Loading image…', 0, 0);
  }
  ctx.restore();
}

function drawText(ctx, n, local, opacity, rc, opts) {
  ctx.save();
  setTransform(ctx, local);
  ctx.globalAlpha = opacity;
  ctx.globalCompositeOperation = blendCanvas(blendName(n.blendMode));
  const size = num(rc.get(n.id, 'fontSize', n.fontSize), 34);
  ctx.font = `${n.fontWeight || 700} ${size}px ${n.fontFamily || 'Inter, "Segoe UI", sans-serif'}`;
  ctx.textAlign = n.align || 'center';
  ctx.textBaseline = 'middle';
  const text = (opts.overrides && opts.overrides[n.id] && opts.overrides[n.id].text) || n.text || '';
  const maxW = Math.max(n.w || 0, 40);
  ctx.fillStyle = n.color || '#ffffff';
  ctx.fillText(text, 0, 0, maxW);
  ctx.restore();
}

/**
 * Bone glyph in the bone's local space (editor overlay use). Same convention as RML: the joint / base
 * sits at the origin (0, 0) and the bone extends along +x to its tip at (length, 0) — which is also
 * where child bones attach.
 */
export function drawBoneGlyph(ctx, n, alpha = 1, selected = false, ghost = false, ikSolved = false) {
  const len = Math.max(4, n.w || 80);
  const thick = Math.max(4, Math.min(8, len * 0.14));
  ctx.save();
  ctx.globalAlpha *= ghost ? 0.5 : alpha;
  ctx.beginPath();
  ctx.moveTo(0, -thick);
  ctx.lineTo(len - thick * 1.9, -thick * 0.32);
  ctx.lineTo(len, 0);
  ctx.lineTo(len - thick * 1.9, thick * 0.32);
  ctx.lineTo(0, thick);
  ctx.arc(0, 0, thick, Math.PI / 2, (Math.PI * 3) / 2, true);
  ctx.closePath();
  ctx.fillStyle = ghost ? '#5b4a9a' : (n.color || '#8b5cf6');
  ctx.fill();
  ctx.strokeStyle = selected ? '#ffffff' : 'rgba(8,6,18,.6)';
  ctx.lineWidth = selected ? 2 : 1;
  ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, thick * 0.52, 0, Math.PI * 2); ctx.fillStyle = '#f4f1ff'; ctx.fill();
  // IK-controlled bone: green tip marker (target reached by the solver)
  if (ikSolved || (n.ik && n.ik.targetId)) { ctx.beginPath(); ctx.arc(len, 0, thick * 0.42, 0, Math.PI * 2); ctx.fillStyle = '#3ddc84'; ctx.fill(); }
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// Bounds + hit testing
// ---------------------------------------------------------------------------------------------
function localBoxOf(n) {
  const w = n.w || 0; const h = n.h || 0;
  const x0 = -(n.originX ?? 0.5) * w; const y0 = -(n.originY ?? 0.5) * h;
  return [{ x: x0, y: y0 }, { x: x0 + w, y: y0 }, { x: x0 + w, y: y0 + h }, { x: x0, y: y0 + h }];
}

/** World-space (artboard space) bounding box of a node subtree, or null when it has no geometry. */
export function worldBounds(doc, id, rc) {
  const pts = [];
  const visit = (nid) => {
    const n = doc.nodes[nid];
    if (!n || n.type === 'clip' || n.visible === false) return;
    const wm = rc.worldMatrix(nid);
    if (n.type === 'shape') {
      const flat = flattenContours(shapeContours(doc, n, rc));
      for (const pl of flat) for (const p of pl.pts) pts.push(matApply(wm, p.x, p.y));
    } else if (n.type === 'image' || n.type === 'text') {
      for (const c of localBoxOf(n)) pts.push(matApply(wm, c.x, c.y));
    } else if (n.type === 'node' || n.type === 'bone') {
      if (n.type === 'node') for (const c of n.children || []) visit(c);
      if (n.type === 'bone') { const len = n.w || 0; for (const c of [{ x: 0, y: 0 }, { x: len, y: 0 }]) pts.push(matApply(wm, c.x, c.y)); }
    }
  };
  visit(id);
  if (!pts.length) return null;
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y; if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y; }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function hitNode(doc, id, lx, ly, slack, rc, opts) {
  const n = doc.nodes[id];
  if (!n || n.type === 'clip' || n.type === 'bone' || n.visible === false) {
    // Bones are an editor overlay: hit-test the glyph (base → tip segment) only while bones are drawn.
    if (!n || n.type !== 'bone' || n.visible === false || !opts.drawBones) return null;
    for (const c of n.children || []) { const hit = hitNode(doc, c, lx, ly, slack, rc, opts); if (hit) return hit; }
    const inv = matInvert(rc.worldMatrix(id));
    const p = matApply(inv, lx, ly);
    const len = Math.max(4, n.w || 80);
    const thick = Math.max(4, Math.min(8, len * 0.14)) + 2;
    const dx = Math.max(0, Math.min(len, p.x));
    if (Math.hypot(p.x - dx, p.y) <= thick) return id;
    return null;
  }
  if (num(nodeVal(n, 'opacity', rc.overrides, 1), 1) <= 0.001) return null;
  if (n.type === 'node') {
    // children[0] is on top
    for (const c of n.children || []) { const hit = hitNode(doc, c, lx, ly, slack, rc, opts); if (hit) return hit; }
    return null;
  }
  if (n.type === 'shape') {
    const inv = matInvert(rc.worldMatrix(id));
    const p = matApply(inv, lx, ly);
    const flat = flattenContours(shapeContours(doc, n, rc));
    const skinned = shapeSkinnedWorldContours(n, rc);
    if (!flat.length && !skinned.length) return null;
    const worldFlat = skinned.length ? flattenContours(skinned) : null;
    let hasFill = false; let maxStroke = 0;
    for (const raw of n.paints || []) {
      const paint = resolvePaint(raw, rc.get);
      if (!paint.visible) continue;
      if (paint.kind === 'fill') hasFill = true;
      if (paint.kind === 'stroke' && paint.thickness > maxStroke) maxStroke = paint.thickness;
    }
    const inside = (pls, x, y) => {
      const s = samplePolylines(pls, x, y);
      if (hasFill && (s.inside || s.winding !== 0)) return true;
      return maxStroke > 0 && s.dist <= maxStroke / 2 + slack;
    };
    // skinned contours are already in artboard space (lx, ly passed in are artboard coords)
    if (worldFlat && inside(worldFlat, lx, ly)) return id;
    if (flat.length && inside(flat, p.x, p.y)) return id;
    return null;
  }
  if (n.type === 'image' || n.type === 'text') {
    const inv = matInvert(rc.worldMatrix(id));
    const p = matApply(inv, lx, ly);
    const box = localBoxOf(n);
    const xs = box.map((b) => b.x); const ys = box.map((b) => b.y);
    if (p.x >= Math.min(...xs) - slack && p.x <= Math.max(...xs) + slack && p.y >= Math.min(...ys) - slack && p.y <= Math.max(...ys) + slack) return id;
  }
  return null;
}

/** Topmost node at artboard point (ax, ay). Traverses front-to-back like Rive's draw order. */
export function hitTest(doc, ax, ay, opts = {}) {
  const rc = opts.rc || buildRenderContext(doc, opts);
  for (const id of doc.artboard.children) {
    const hit = hitNode(doc, id, ax, ay, opts.slack || 4, rc, opts);
    if (hit) return hit;
  }
  return null;
}

/** All nodes under an artboard point, topmost first (for alt-click cycling / marquee). */
export function hitTestAll(doc, ax, ay, opts = {}) {
  const rc = opts.rc || buildRenderContext(doc, opts);
  const out = [];
  const walk = (id) => {
    const n = doc.nodes[id];
    if (!n || n.type === 'clip' || n.visible === false) return;
    if (n.type === 'node' || n.type === 'bone') { for (const c of n.children || []) walk(c); return; }
    if (hitNode(doc, id, ax, ay, opts.slack || 4, rc, opts)) out.push(id);
  };
  for (const id of doc.artboard.children) walk(id);
  return out;
}

export { withAlpha };
