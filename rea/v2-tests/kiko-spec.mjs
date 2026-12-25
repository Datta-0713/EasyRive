// Kiko the Fox authoring spec: derived from the reference character factory (rea/character-v2.mjs)
// so the UI authoring script has exact world-space targets to type into the editor's tools.
//
//  - refWorld(name) / localTarget(name): reference world matrix and the local (x, y, rotation) the
//    UI-authored node must end up with. Pen-drawn shapes are authored in WORLD coordinates (the pen
//    writes absolute artboard points into the path), so they keep a world matrix of identity:
//    local = inverse(parent world). Every other node keeps the reference local transform.
//  - penData(name): vertex positions in world, handle angles in world (radians) and lengths.
//  - paintSpec(name): paints with gradient start/end in the shape's authored space.
//  - ANIMS: animations with tracks keyed by node NAME (the UI-authored doc uses different ids).
import { buildKiko } from '../character-v2.mjs';
import * as S from '../../src/editor/scene/index.js';

export const ref = buildKiko();
const rc = S.buildRenderContext(ref, {});
const byId = ref.nodes;
export const refNode = (name) => { const n = Object.values(byId).find((x) => x.name === name); if (!n) throw new Error(`spec: no reference node "${name}"`); return n; };
export const refWorld = (name) => rc.worldMatrix(refNode(name).id);
const parentWorld = (name) => { const n = refNode(name); return n.parent ? rc.worldMatrix(n.parent) : S.matIdentity(); };
const decompose = (m) => ({ x: m[4], y: m[5], rotation: Math.atan2(m[1], m[0]) });

/** Local transform the UI-authored node "name" must have (pen shapes keep identity world). */
export function localTarget(name, { pen = false } = {}) {
  const p = parentWorld(name);
  if (pen) return decompose(S.matInvert(p));
  return decompose(S.matMul(S.matInvert(p), refWorld(name)));
}
export const toDeg = (rad) => (rad * 180) / Math.PI;
export const round = (v, d = 5) => { const p = 10 ** d; const r = Math.round(v * p) / p; return Object.is(r, -0) ? 0 : r; };

/** Pen vertex targets in world space for a points shape in the reference. */
export function penData(name) {
  const n = refNode(name); const wm = rc.worldMatrix(n.id); const p = n.paths[0];
  if (p.type !== 'points') throw new Error(`penData: ${name} is not a points shape`);
  const rot = Math.atan2(wm[1], wm[0]);
  const sx = Math.hypot(wm[0], wm[1]); const sy = Math.hypot(wm[2], wm[3]);
  if (Math.abs(sx - 1) > 1e-6 || Math.abs(sy - 1) > 1e-6) throw new Error(`penData: ${name} has a scaled world matrix`);
  return {
    closed: !!p.closed,
    verts: p.vertices.map((v) => {
      const q = S.matApply(wm, v.x, v.y);
      const out = { type: v.type, x: q.x, y: q.y };
      if (v.type === 'mirrored') { out.rotation = v.rotation + rot; out.distance = v.distance; }
      else if (v.type === 'straight') out.radius = v.radius || 0;
      else throw new Error(`penData: unsupported vertex type ${v.type}`);
      return out;
    }),
  };
}

/** Paint recipes for "name": gradients of pen shapes are given in world space. */
export function paintSpec(name, { pen = false } = {}) {
  const n = refNode(name); const wm = rc.worldMatrix(n.id);
  return n.paints.map((p) => {
    const src = p.source;
    const out = { kind: p.kind };
    if (p.kind === 'stroke') { out.thickness = p.thickness; out.cap = p.cap; out.join = p.join; }
    if (src.type === 'solid') out.solid = src.color;
    else {
      out.gradient = src.type;
      out.stops = src.stops.map((s) => ({ position: s.position, color: s.color }));
      if (src.type === 'linear') {
        const a = pen ? S.matApply(wm, src.startX, src.startY) : { x: src.startX, y: src.startY };
        const b = pen ? S.matApply(wm, src.endX, src.endY) : { x: src.endX, y: src.endY };
        out.start = [a.x, a.y]; out.end = [b.x, b.y];
      } else {
        const c = pen ? S.matApply(wm, src.startX, src.startY) : { x: src.startX, y: src.startY };
        out.center = [c.x, c.y]; out.radius = [src.endX, src.endY];
      }
    }
    if (p.feather) { out.feather = p.feather.strength; out.featherInner = !!p.feather.inner; }
    if (p.kind === 'fill' && (p.fillRule || 'nonZero') !== 'nonZero') out.fillRule = p.fillRule;
    return out;
  });
}

/** Animations: tracks keyed by node name, values in scene units (rotation radians, opacity 0..1). */
export const ANIMS = ref.animations.map((a) => ({
  name: a.name, duration: a.duration, fps: a.fps || 60, loop: a.loop || 'oneShot',
  tracks: a.tracks.map((t) => ({
    node: byId[t.objectId].name, property: t.property,
    keys: t.keyframes.map((k) => ({ frame: k.frame, value: k.value, interp: k.interp || 'linear', ease: k.ease ? { ...k.ease } : null })),
  })),
}));

/** Value in the form typed into the Inspector's Transform field. */
export function fieldValue(property, value) {
  if (property === 'rotation') return String(round(toDeg(value), 5));
  if (property === 'opacity') return String(round(value * 100, 5));
  return String(round(value, 5));
}

export const PEN_SHAPES = ['Tail shape', 'Body shape', 'Belly', 'ArmL shape', 'ArmR shape', 'Head shape', 'Muzzle', 'Mouth', 'Philtrum', 'Nose', 'EarL shape', 'EarL inner', 'EarR shape', 'EarR inner'];
export const ELLIPSES = ['Floor glow', 'Shadow', 'Forehead light', 'EyeL', 'EyeR', 'GlintL1', 'GlintL2', 'GlintR1', 'GlintR2', 'Bubble 1', 'Bubble 2', 'Bubble 3', 'Bubble 4', 'Bubble 5'];
export const BONES = ['Tail 1', 'Tail 2', 'Tail 3'];

/** Expected final hierarchy (children front -> back), for verification. */
export function refTree() {
  const out = {};
  const walk = (id) => { const n = byId[id]; out[n.name] = (n.children || []).map((c) => byId[c].name); (n.children || []).forEach(walk); };
  for (const c of ref.artboard.children) walk(c);
  return out;
}
export const REF_ROOT = ref.artboard.children.map((id) => byId[id].name);
