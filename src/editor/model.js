export const uid = (prefix = 'layer') => `${prefix}-${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;

export const ARTBOARD_ID = 'artboard';

export function createAnimation(name = 'Timeline 1', duration = 3000, id) {
  return { id: id || uid('anim'), name, duration, tracks: {} };
}

export function createStateMachine(entryAnimId) {
  return {
    name: 'State Machine 1',
    inputs: [
      { id: 'inp-hover', name: 'isHovered', type: 'boolean', value: false },
      { id: 'inp-fire', name: 'fire', type: 'trigger', value: false },
    ],
    transitions: entryAnimId ? [{ id: uid('tr'), from: 'entry', to: entryAnimId, condition: 'always', inputId: null }] : [],
  };
}

export function createInitialProject() {
  const first = createAnimation('Timeline 1', 3000, 'anim-timeline-1');
  return {
    name: 'Untitled',
    artboard: {
      name: 'Artboard 1',
      width: 640,
      height: 360,
      fill: '#3b3b3b',
      designBackground: false,
      animateBackground: false,
      splash: false,
      loadHidden: true,
      interpolation: 'easeInOut',
      shaderTargets: { msl: true, glsl: true, wgsl: true, hlsl: true, spirv: true },
      tags: [],
    },
    layers: [],
    animations: [first],
    stateMachine: createStateMachine(first.id),
    viewModels: [],
    audio: null,
    audioEvents: [],
  };
}

/** Fill in fields that older saved/imported projects may be missing, so every feature keeps working. */
export function normalizeProject(input) {
  const base = createInitialProject();
  const p = input && typeof input === 'object' ? input : {};
  const animations = Array.isArray(p.animations) && p.animations.length
    ? p.animations.map((a, i) => ({ id: a.id || `anim-${i}`, name: a.name || `Timeline ${i + 1}`, duration: Number.isFinite(a.duration) ? a.duration : 3000, tracks: a.tracks || {} }))
    : base.animations;
  const sm = p.stateMachine || {};
  const EASES = ['hold', 'linear', 'easeIn', 'easeOut', 'easeInOut'];
  const rawAb = p.artboard || {};
  // legacy documents stored interpolation as a 1-based index instead of an ease id
  const interp = typeof rawAb.interpolation === 'number' ? (EASES[rawAb.interpolation - 1] || 'easeInOut') : (EASES.includes(rawAb.interpolation) ? rawAb.interpolation : base.artboard.interpolation);
  return {
    ...base,
    ...p,
    name: p.name || 'Untitled',
    artboard: { ...base.artboard, ...rawAb, interpolation: interp },
    layers: Array.isArray(p.layers) ? p.layers : [],
    animations,
    stateMachine: {
      name: sm.name || 'State Machine 1',
      inputs: Array.isArray(sm.inputs) ? sm.inputs : [],
      transitions: Array.isArray(sm.transitions) ? sm.transitions : [],
    },
    viewModels: Array.isArray(p.viewModels) ? p.viewModels : [],
    audio: p.audio || null,
    audioEvents: Array.isArray(p.audioEvents) ? p.audioEvents : [],
  };
}

export const PROP_KEYS = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'];

export const TRACK_ROWS = [
  { key: 'x', label: 'X Position', base: 'x' },
  { key: 'y', label: 'Y Position', base: 'y' },
  { key: 'rotation', label: 'Rotation', base: 'rotation' },
  { key: 'scaleX', label: 'Scale X', base: 'scaleX' },
  { key: 'scaleY', label: 'Scale Y', base: 'scaleY' },
  { key: 'opacity', label: 'Opacity', base: 'opacity' },
];

export function createShape(kind, x, y, w, h, fill, extra = {}) {
  return {
    id: uid('shape'), type: 'shape', shapeKind: kind, name: extra.name || (kind === 'ellipse' ? 'Ellipse' : kind === 'star' ? 'Star' : kind === 'triangle' ? 'Triangle' : 'Rectangle'),
    x, y, w, h, rotation: extra.rotation || 0, opacity: 1, fill, stroke: 'none', strokeWidth: 0, radius: extra.radius ?? (kind === 'rect' ? 12 : 0), visible: true, locked: false,
    ...extra,
  };
}

export function createText(x, y, text = 'Text', extra = {}) {
  const fontSize = extra.fontSize || 34;
  return {
    id: uid('text'), type: 'text', name: extra.name || (text.length > 14 ? 'Text' : text || 'Text'), x, y, w: extra.w || Math.max(90, text.length * fontSize * 0.58), h: extra.h || fontSize * 1.25,
    rotation: 0, opacity: 1, fill: extra.fill || '#ffffff', stroke: 'none', strokeWidth: 0, visible: true, locked: false,
    text, fontSize, fontWeight: extra.fontWeight || 700, align: 'center', letterSpacing: extra.letterSpacing || 0, ...extra,
  };
}

export function createImage(x, y, w, h, imageData, name = 'Image', extra = {}) {
  return {
    id: uid('image'), type: 'image', name, x, y, w, h, rotation: 0, opacity: 1, fill: '#ffffff', stroke: 'none', strokeWidth: 0, radius: 18, visible: true, locked: false,
    imageData, ...extra,
  };
}

export function createParticle(x, y, w, color, extra = {}) {
  return {
    id: uid('fx'), type: 'particle', shapeKind: extra.shapeKind || 'spark', name: extra.name || 'AI Spark', x, y, w, h: w, rotation: extra.rotation || 0, opacity: extra.opacity ?? 1,
    fill: color, stroke: 'none', strokeWidth: 0, visible: true, locked: false, meta: { agent: true, ...(extra.meta || {}) }, ...extra,
  };
}

export function createTrack(keys) {
  return [...keys].sort((a, b) => a.t - b.t);
}

export function sampleTrack(keys, t) {
  if (!keys || !keys.length) return null;
  if (t <= keys[0].t) return keys[0].value;
  const last = keys[keys.length - 1];
  if (t >= last.t) return last.value;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t >= a.t && t <= b.t) {
      const span = b.t - a.t || 1;
      const u = (t - a.t) / span;
      return a.value + (b.value - a.value) * ease(u, b.ease || 'easeInOut');
    }
  }
  return last.value;
}

export function ease(u, kind) {
  switch (kind) {
    case 'linear': return u;
    case 'hold': return u < 1 ? 0 : 1;
    case 'easeIn': return u * u * u;
    case 'easeOut': return 1 - Math.pow(1 - u, 3);
    case 'bounceOut': {
      const n1 = 7.5625; const d1 = 2.75;
      let x = u;
      if (x < 1 / d1) return n1 * x * x;
      if (x < 2 / d1) { x -= 1.5 / d1; return n1 * x * x + 0.75; }
      if (x < 2.5 / d1) { x -= 2.25 / d1; return n1 * x * x + 0.9375; }
      x -= 2.625 / d1; return n1 * x * x + 0.984375;
    }
    case 'backOut': { const c1 = 1.70158; const c3 = c1 + 1; return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); }
    default: return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  }
}

export function getFrame(layer, tracks, t) {
  const base = {
    x: layer.x, y: layer.y, rotation: layer.rotation || 0, scaleX: 1, scaleY: 1, opacity: layer.opacity ?? 1,
  };
  if (!tracks) return base;
  for (const key of PROP_KEYS) {
    const value = sampleTrack(tracks[key], t);
    if (value !== null && Number.isFinite(value)) base[key] = value;
  }
  return base;
}

export function filterTrack(tracks, layerId) {
  if (!tracks) return null;
  const out = {};
  let any = false;
  for (const key of PROP_KEYS) {
    const arr = tracks[layerId]?.[key];
    if (arr && arr.length) { out[key] = arr; any = true; }
  }
  return any ? out : null;
}

export function upsertKey(track, time, value, modes = {}) {
  const next = [...(track || [])];
  const idx = next.findIndex((k) => Math.abs(k.t - time) < 0.004);
  const mode = modes.ease || (typeof modes === 'string' ? modes : 'easeInOut');
  if (idx >= 0) next[idx] = { ...next[idx], value, ease: mode, mode: mode === 'linear' ? 'linear' : 'bezier' };
  else next.push({ t: Math.min(1, Math.max(0, time)), value, ease: mode, mode: mode === 'linear' ? 'linear' : 'bezier' });
  return next.sort((a, b) => a.t - b.t).map((k) => ({ ...k, t: +k.t.toFixed(4) }));
}

export function removeKeyAt(track, time) {
  return (track || []).filter((k) => Math.abs(k.t - time) >= 0.004);
}

export const EASE_MODES = [
  { id: 'easeInOut', label: 'Ease in-out' },
  { id: 'easeIn', label: 'Ease in' },
  { id: 'easeOut', label: 'Ease out' },
  { id: 'linear', label: 'Linear' },
  { id: 'hold', label: 'Hold' },
  { id: 'bounceOut', label: 'Bounce out' },
  { id: 'backOut', label: 'Back out' },
];

/** Move a keyframe in time (clamped 0–1, snapping onto an existing key at the destination replaces it). */
export function moveKeyTime(track, fromT, toT) {
  const key = (track || []).find((k) => Math.abs(k.t - fromT) < 0.004);
  if (!key) return track;
  const clamped = Math.min(1, Math.max(0, toT));
  const rest = (track || []).filter((k) => k !== key && Math.abs(k.t - clamped) >= 0.004);
  return [...rest, { ...key, t: +clamped.toFixed(4) }].sort((a, b) => a.t - b.t);
}

export function setKeyEase(track, atT, easeMode) {
  return (track || []).map((k) => (Math.abs(k.t - atT) < 0.004 ? { ...k, ease: easeMode, mode: easeMode === 'linear' ? 'linear' : 'bezier' } : k));
}

/** Set an animation property for one layer across the project (used by the timeline + inspector). */
export function withLayerTrack(project, animId, layerId, prop, keys) {
  return {
    ...project,
    animations: project.animations.map((a) => {
      if (a.id !== animId) return a;
      const lt = { ...(a.tracks[layerId] || {}) };
      if (!keys || !keys.length) delete lt[prop]; else lt[prop] = keys;
      const tracks = { ...a.tracks };
      if (Object.keys(lt).length) tracks[layerId] = lt; else delete tracks[layerId];
      return { ...a, tracks };
    }),
  };
}

const animMatches = (a, animId) => !animId || a.id === animId;

/**
 * Change a layer's transform. Base values are always written; if the active animation already keys
 * x / y / rotation on this layer, the keyframe at `time` is updated too so dragging edits the animation.
 */
export function transformLayerInProject(project, layerId, time, patch, animId) {
  return {
    ...project,
    layers: project.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l)),
    animations: project.animations.map((a) => {
      // keyframes live in the animation being edited; base layer values are shared by all animations
      if (animId ? a.id !== animId : a !== project.animations[0]) return a;
      const lt = a.tracks[layerId];
      if (!lt) return a;
      const next = { ...lt };
      let changed = false;
      ['x', 'y', 'rotation'].forEach((key) => {
        if (patch[key] !== undefined && lt[key]) { next[key] = upsertKey(lt[key], time, patch[key], 'easeInOut'); changed = true; }
      });
      return changed ? { ...a, tracks: { ...a.tracks, [layerId]: next } } : a;
    }),
  };
}

export function moveLayerInProject(project, layerId, time, x, y, animId) {
  return transformLayerInProject(project, layerId, time, { x, y }, animId);
}

export function getAnim(project, animId) {
  return (project.animations || []).find((a) => a.id === animId) || project.animations?.[0];
}

/* ---------- rigging: bones, parent hierarchy, IK ---------- */
export function createBone(x, y, length = 96, rotation = 0, extra = {}) {
  return {
    id: uid('bone'), type: 'bone', name: extra.name || 'Bone', x, y, w: length, h: 14, rotation, opacity: 1, fill: '#8b5cf6', stroke: 'none', strokeWidth: 0,
    visible: true, locked: false, parentId: extra.parentId || null, ik: extra.ik || null, ...extra,
  };
}

/** All layers that would move with `layerId` (its descendants), so a parent cannot be set to its own child. */
export function descendantIds(project, layerId) {
  const out = new Set();
  let frontier = [layerId];
  while (frontier.length) {
    const next = [];
    (project.layers || []).forEach((l) => { if (l.parentId && frontier.includes(l.parentId) && !out.has(l.id)) { out.add(l.id); next.push(l.id); } });
    frontier = next;
  }
  return out;
}

/** True when `ancestorId` is `layerId` or one of its ancestors. */
export function isAncestor(project, ancestorId, layerId) {
  const byId = new Map((project.layers || []).map((l) => [l.id, l]));
  let cur = byId.get(layerId); let guard = 0;
  while (cur && guard < 64) { if (cur.id === ancestorId) return true; cur = cur.parentId ? byId.get(cur.parentId) : null; guard += 1; }
  return false;
}

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

/**
 * Resolve every layer's world transform for a given animation + normalized time, honouring parent chains,
 * data bindings and two-bone IK. Returns a map: layerId -> { layer, frame, x, y, rot, sx, sy, hidden, parentId }.
 */
export function computeWorldMap(project, anim, t, ikOverrides = null) {
  const layers = project.layers || [];
  const byId = new Map(layers.map((l) => [l.id, l]));
  const memo = new Map();
  const visiting = new Set();

  const resolve = (layer) => {
    if (memo.has(layer.id)) return memo.get(layer.id);
    if (visiting.has(layer.id)) return null;
    visiting.add(layer.id);
    const bound = applyLayerBindings(project, layer, getFrame(layer, filterTrack(anim?.tracks, layer.id), t));
    let f = bound.frame;
    if (ikOverrides && ikOverrides[layer.id]) f = { ...f, ...ikOverrides[layer.id] };
    const parent = layer.parentId ? byId.get(layer.parentId) : null;
    const pw = parent ? resolve(parent) : null;
    let world;
    if (pw) {
      const len = Math.hypot(f.x * (pw.sx || 1), f.y * (pw.sy || 1));
      const localRad = Math.atan2(f.y * (pw.sy || 1), f.x * (pw.sx || 1));
      const a = rad(pw.rot) + localRad;
      world = {
        x: pw.x + Math.cos(a) * len, y: pw.y + Math.sin(a) * len,
        rot: pw.rot + (f.rotation || 0), sx: (pw.sx || 1) * (f.scaleX ?? 1), sy: (pw.sy || 1) * (f.scaleY ?? 1),
      };
    } else {
      world = { x: f.x, y: f.y, rot: f.rotation || 0, sx: f.scaleX ?? 1, sy: f.scaleY ?? 1 };
    }
    const entry = { layer: bound.layer, frame: f, ...world, hidden: !!f.hidden, parentId: layer.parentId || null };
    memo.set(layer.id, entry);
    visiting.delete(layer.id);
    return entry;
  };
  layers.forEach(resolve);
  return memo;
}

/** Solve two-bone IK for `upper` (parent bone) + `lower` (child bone at the tip) so the lower bone's tip reaches `target`. */
function solveBoneIK(byId, world, overrides, upperId, lowerId, targetId, bend) {
  const upper = byId.get(upperId); const lower = byId.get(lowerId); const target = byId.get(targetId);
  const uw = world.get(upperId); const lw = world.get(lowerId); const tw = world.get(targetId);
  if (!upper || !lower || !target || !uw || !lw || !tw) return false;
  const grand = upper.parentId ? byId.get(upper.parentId) : null;
  const grandRot = grand && world.get(grand.id) ? world.get(grand.id).rot : 0;
  const r0 = rad(uw.rot);
  const shoulder = { x: uw.x - Math.cos(r0) * (upper.w / 2) * uw.sx, y: uw.y - Math.sin(r0) * (upper.w / 2) * uw.sy };
  const L1 = Math.max(1, upper.w * Math.abs(uw.sx)); const L2 = Math.max(1, lower.w * Math.abs(uw.sx) * Math.abs(lw.sx / (uw.sx || 1)));
  const dx = tw.x - shoulder.x; const dy = tw.y - shoulder.y;
  const dist = Math.max(Math.abs(L1 - L2) + 0.5, Math.min(L1 + L2 - 0.5, Math.hypot(dx, dy)));
  const base = Math.atan2(dy, dx);
  const cosA = Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)));
  const sign = bend === -1 ? -1 : 1;
  const upperAngle = base + sign * Math.acos(cosA);
  const elbow = { x: shoulder.x + Math.cos(upperAngle) * L1, y: shoulder.y + Math.sin(upperAngle) * L1 };
  const lowerAngle = Math.atan2(tw.y - elbow.y, tw.x - elbow.x);
  overrides[upperId] = { rotation: deg(upperAngle) - grandRot };
  overrides[lowerId] = { rotation: deg(lowerAngle) - deg(upperAngle) };
  return true;
}

/**
 * Full world map with IK applied. Bones can carry ik = { lowerId, targetId, bend } (set on the upper bone):
 * the lower bone must be a child of the upper bone, and layers parented to the lower bone follow the solved chain.
 */
export function computeRig(project, anim, t) {
  const layers = project.layers || [];
  const byId = new Map(layers.map((l) => [l.id, l]));
  let world = computeWorldMap(project, anim, t, null);
  const ikBones = layers.filter((l) => l.type === 'bone' && l.ik && l.ik.lowerId && l.ik.targetId);
  if (!ikBones.length) return { world, ikOverrides: {} };
  const overrides = {};
  ikBones.forEach((upper) => {
    const lower = byId.get(upper.ik.lowerId);
    if (!lower || lower.parentId !== upper.id || !byId.has(upper.ik.targetId)) return;
    // iterate twice: target may itself be parented to the chain and settle on the second pass
    for (let i = 0; i < 2; i += 1) {
      const before = JSON.stringify([overrides[upper.id], overrides[lower.id]]);
      world = computeWorldMap(project, anim, t, overrides);
      if (!solveBoneIK(byId, world, overrides, upper.id, lower.id, upper.ik.targetId, upper.ik.bend)) return;
      if (JSON.stringify([overrides[upper.id], overrides[lower.id]]) === before) break;
    }
  });
  world = computeWorldMap(project, anim, t, overrides);
  return { world, ikOverrides: overrides };
}

export function setPropertyInProject(project, layerId, prop, value, time = 0, updateKeys = true, animId) {
  return {
    ...project,
    layers: project.layers.map((l) => (l.id === layerId ? { ...l, [prop]: value } : l)),
    animations: project.animations.map((a) => {
      if (!animMatches(a, animId)) return a;
      const trackKey = prop === 'opacity' ? 'opacity' : prop;
      const lt = a.tracks[layerId];
      if (!updateKeys || !lt || !lt[trackKey]) return a;
      const newTrack = upsertKey(lt[trackKey], time, value, prop === 'opacity' ? 'linear' : 'easeInOut');
      return { ...a, tracks: { ...a.tracks, [layerId]: { ...lt, [trackKey]: newTrack } } };
    }),
  };
}

/* ---------- data binding ---------- */
export const BINDABLE_PROPS = [
  { key: 'opacity', label: 'Opacity', accepts: ['number', 'boolean'], hint: 'number 0–100 (%), or true / false' },
  { key: 'x', label: 'X Position', accepts: ['number'], hint: 'number in artboard pixels' },
  { key: 'y', label: 'Y Position', accepts: ['number'], hint: 'number in artboard pixels' },
  { key: 'rotation', label: 'Rotation', accepts: ['number'], hint: 'number in degrees' },
  { key: 'w', label: 'Width', accepts: ['number'], hint: 'number in pixels' },
  { key: 'h', label: 'Height', accepts: ['number'], hint: 'number in pixels' },
  { key: 'fill', label: 'Fill', accepts: ['string'], hint: 'text such as #ff6a1a' },
  { key: 'text', label: 'Text', accepts: ['string'], hint: 'text content (text layers)' },
  { key: 'visible', label: 'Visibility', accepts: ['boolean'], hint: 'true shows, false hides' },
];

export const VM_PROP_TYPES = ['number', 'boolean', 'string'];

export function defaultValueForType(type) {
  return type === 'number' ? 50 : type === 'boolean' ? true : 'Hello';
}

export function findVmProp(project, vmId, propId) {
  const vm = (project.viewModels || []).find((v) => v.id === vmId);
  const prop = vm?.props.find((p) => p.id === propId);
  return prop ? { vm, prop } : null;
}

export function bindingCompatible(binding, prop) {
  const def = BINDABLE_PROPS.find((b) => b.key === binding.prop);
  return !!def && !!prop && def.accepts.includes(prop.type);
}

/**
 * Resolve a layer's animation frame + static properties against the project's view-model values.
 * Bindings override keyframed/base values, so editing a view-model property changes the stage live.
 */
export function applyLayerBindings(project, layer, frame) {
  const bindings = layer.bindings;
  if (!bindings || !bindings.length) return { layer, frame };
  let l = layer; let f = frame; let vis = null;
  for (const b of bindings) {
    const found = findVmProp(project, b.vmId, b.propId);
    if (!found) continue;
    const v = found.prop.value;
    switch (b.prop) {
      case 'opacity': {
        const raw = typeof v === 'number' ? v / 100 : v ? 1 : 0;
        f = { ...f, opacity: Math.max(0, Math.min(1, raw)) };
        break;
      }
      case 'x': case 'y': case 'rotation':
        if (typeof v === 'number' && Number.isFinite(v)) f = { ...f, [b.prop]: v };
        break;
      case 'w': case 'h':
        if (typeof v === 'number' && Number.isFinite(v)) l = { ...l, [b.prop]: Math.max(1, v) };
        break;
      case 'fill': case 'text':
        l = { ...l, [b.prop]: String(v) };
        break;
      case 'visible':
        vis = !!v;
        break;
      default: break;
    }
  }
  if (vis !== null && !vis) f = { ...f, hidden: true };
  return { layer: l, frame: f };
}

/* ---------- validation / problems ---------- */
const HEX_RE = /^#[0-9a-f]{6}$/i;

export function validateProject(project) {
  const issues = [];
  const add = (level, code, msg, extra = {}) => issues.push({ id: `${code}-${issues.length}`, level, code, msg, ...extra });
  const ab = project.artboard;
  if (!(ab.width >= 16) || !(ab.height >= 16)) add('error', 'artboard-size', `Artboard is ${ab.width}×${ab.height}; it must be at least 16×16.`);
  if (!HEX_RE.test(ab.fill || '')) add('warning', 'artboard-fill', `Artboard fill "${ab.fill}" is not a 6-digit hex color.`);

  const layers = project.layers || [];
  const anims = project.animations || [];
  // Bounds are judged in artboard (world) space, so a layer parented to a bone stays valid even when its
  // local coordinates are negative. The first animation at t=0 is the reference pose.
  let world0 = null;
  try { world0 = anims.length ? computeRig(project, anims[0], 0).world : null; } catch { world0 = null; }
  const names = new Map();
  if (!layers.length) add('warning', 'empty-artboard', 'Artboard has no layers yet. Draw a shape, place an image or run the AI Agent.');
  layers.forEach((l) => {
    names.set(l.name, (names.get(l.name) || 0) + 1);
    if (!(l.w > 0) || !(l.h > 0)) add('error', 'layer-size', `"${l.name}" has zero or negative size (${l.w}×${l.h}).`, { layerId: l.id });
    const w0 = world0 ? world0.get(l.id) : null;
    const cx = w0 ? w0.x : l.x; const cy = w0 ? w0.y : l.y;
    const outX = cx + l.w / 2 < 0 || cx - l.w / 2 > ab.width;
    const outY = cy + l.h / 2 < 0 || cy - l.h / 2 > ab.height;
    if (outX || outY) add('warning', 'layer-off-artboard', `"${l.name}" sits outside the artboard bounds (${Math.round(cx)}, ${Math.round(cy)}).`, { layerId: l.id });
    if (l.type === 'text' && !String(l.text || '').trim()) add('warning', 'empty-text', `Text layer "${l.name}" has no content.`, { layerId: l.id });
    if (l.type !== 'image' && l.type !== 'particle' && l.fill !== 'none' && !HEX_RE.test(l.fill || '')) add('warning', 'layer-fill', `"${l.name}" fill "${l.fill}" is not a 6-digit hex color.`, { layerId: l.id });
    if (l.type === 'path' && (l.points || []).length < 2) add('error', 'path-points', `Path "${l.name}" has fewer than 2 points.`, { layerId: l.id });
    (l.bindings || []).forEach((b) => {
      const found = findVmProp(project, b.vmId, b.propId);
      if (!found) { add('warning', 'binding-missing', `"${l.name}" is bound to a view-model property that no longer exists.`, { layerId: l.id }); return; }
      if (!bindingCompatible(b, found.prop)) add('warning', 'binding-type', `"${l.name}" binds ${b.prop} to "${found.vm.name}.${found.prop.name}" (${found.prop.type}), which is not compatible.`, { layerId: l.id });
    });
  });
  names.forEach((count, name) => { if (count > 1) add('info', 'duplicate-name', `${count} layers are named "${name}".`); });

  const animIds = new Set(anims.map((a) => a.id));
  const layerIds = new Set(layers.map((l) => l.id));
  anims.forEach((a) => {
    if (!(a.duration >= 100)) add('error', 'anim-duration', `Animation "${a.name}" has an invalid duration (${a.duration} ms).`);
    if (!Object.keys(a.tracks || {}).length) add('info', 'anim-empty', `Animation "${a.name}" has no keyframes yet.`);
    Object.entries(a.tracks || {}).forEach(([layerId, lt]) => {
      if (!layerIds.has(layerId)) { add('warning', 'track-orphan', `Animation "${a.name}" has a track for a deleted layer.`); return; }
      Object.entries(lt || {}).forEach(([prop, keys]) => {
        if (!Array.isArray(keys) || !keys.length) return;
        keys.forEach((k) => {
          if (!(k.t >= -0.0001 && k.t <= 1.0001) || !Number.isFinite(k.t)) add('error', 'key-time', `Animation "${a.name}" has a keyframe outside 0–100% (${k.t}).`);
          if (!Number.isFinite(k.value)) add('error', 'key-value', `Animation "${a.name}" has a non-numeric keyframe value on ${prop}.`);
        });
      });
    });
  });

  const sm = project.stateMachine || { inputs: [], transitions: [] };
  const inputIds = new Set((sm.inputs || []).map((i) => i.id));
  const validFrom = new Set(['entry', 'any', ...animIds]);
  (sm.transitions || []).forEach((t) => {
    if (!validFrom.has(t.from)) add('warning', 'sm-from', `A transition starts from a state that no longer exists.`);
    if (t.to !== 'exit' && !animIds.has(t.to)) add('warning', 'sm-to', `A transition points to a state that no longer exists.`);
    if ((t.condition === 'bool' || t.condition === 'trigger') && !inputIds.has(t.inputId)) add('warning', 'sm-input', `A transition condition references an input that was removed.`);
  });
  return issues;
}

/** Sample every keyframe track at 60 fps and report whether any sample is invalid. */
export function checkTracksSample(project) {
  let tracks = 0; let samples = 0; let bad = 0;
  (project.animations || []).forEach((a) => {
    Object.values(a.tracks || {}).forEach((lt) => {
      PROP_KEYS.forEach((key) => {
        const keys = lt?.[key];
        if (!Array.isArray(keys) || !keys.length) return;
        tracks += 1;
        const steps = Math.max(1, Math.min(600, Math.round((a.duration / 1000) * 60)));
        for (let i = 0; i <= steps; i += 1) { const v = sampleTrack(keys, i / steps); samples += 1; if (!Number.isFinite(v)) bad += 1; }
      });
    });
  });
  return { tracks, samples, bad };
}

/** Follow Entry transitions the way the runtime does when the state machine starts. */
export function simulateEntry(project) {
  const sm = project.stateMachine;
  let target = (sm.transitions || []).find((t) => t.from === 'entry');
  if (!target) return { ok: false, reason: 'No transition leaves Entry' };
  const anim = (project.animations || []).find((a) => a.id === target.to);
  if (!anim) return { ok: false, reason: 'Entry transition does not land on an existing animation' };
  return { ok: true, animId: anim.id, name: anim.name };
}

/* ---------- state machine runtime helpers ---------- */
export const SM_CONDITIONS = [
  { id: 'always', label: 'Always (Entry only)' },
  { id: 'onComplete', label: 'On complete' },
  { id: 'pointerDown', label: 'On pointer down' },
  { id: 'bool', label: 'When input is true' },
  { id: 'trigger', label: 'On trigger' },
];

export function conditionLabel(sm, t) {
  const c = t.condition || 'onComplete';
  if (c === 'bool' || c === 'trigger') {
    const inp = (sm.inputs || []).find((i) => i.id === t.inputId);
    return `${c === 'bool' ? 'when' : 'on trigger'} ${inp ? inp.name : '∅'}`;
  }
  return { always: 'always', onComplete: 'on complete', pointerDown: 'on pointer down' }[c] || c;
}

/**
 * A transition passes when its condition holds. `ctx.fromEntry` is true only while evaluating Entry,
 * where "always" and "on complete" both mean "start immediately".
 */
export function transitionPasses(t, ctx) {
  const c = t.condition || 'onComplete';
  const inputOn = !!ctx.inputs?.[t.inputId];
  if (ctx.fromEntry) {
    if (c === 'always' || c === 'onComplete') return true;
    if (c === 'pointerDown') return !!ctx.pointerDown;
    if (c === 'bool' || c === 'trigger') return inputOn;
    return false;
  }
  if (c === 'onComplete') return !!ctx.completed;
  if (c === 'pointerDown') return !!ctx.pointerDown;
  if (c === 'bool' || c === 'trigger') return inputOn;
  return false;
}

/**
 * Pure state-machine step. Called before a frame is advanced.
 * run = { state, done, pointerDown, fired } where `fired` is the Set of completed-once transitions.
 * Returns { state, firedTransition } (state may change to an animation id, 'exit', or 'start').
 */
export function smEvaluate(project, run) {
  const sm = project.stateMachine;
  const anims = project.animations || [];
  const ctx = { fromEntry: run.state === 'start', completed: !!run.done, pointerDown: !!run.pointerDown, inputs: Object.fromEntries((sm.inputs || []).map((i) => [i.id, !!i.value])) };
  const usable = (t) => t.condition !== 'onComplete' || !run.fired?.has(t.id);
  const list = sm.transitions || [];
  // Any State transitions take priority over transitions leaving the current state (Entry is checked only at start).
  // During an "immediate" pass (run.immediate) only transitions that fire without time passing are eligible.
  const eligible = (t) => {
    if (run.immediate && t.condition === 'onComplete') return false;
    if (run.immediate && run.skip && run.skip.has(t.id)) return false;
    if (run.base > 0) { const idx = list.indexOf(t); if (idx >= 0 && idx < run.base) return false; }
    return usable(t) && transitionPasses(t, ctx);
  };
  const pickFrom = (from) => list.find((t) => t.from === from && eligible(t));
  // During an immediate pass an Any State transition never re-enters the state the machine is already in;
  // otherwise a condition that stays true would restart that animation on every tick.
  const any = run.immediate && run.state !== 'start'
    ? list.find((t) => t.from === 'any' && t.to !== run.state && eligible(t))
    : pickFrom('any');
  const tr = run.state === 'start' ? pickFrom('entry') : (any || pickFrom(run.state));
  if (!tr) return { state: run.state, firedTransition: null };
  if (tr.to !== 'exit' && !anims.some((a) => a.id === tr.to)) return { state: run.state, firedTransition: null };
  return { state: tr.to, firedTransition: tr };
}

/** Pick the transition the machine should take from the current state: Any State first, then the state itself. */
export function pickTransition(sm, from, ctx) {
  const list = sm.transitions || [];
  const any = list.find((t) => t.from === 'any' && transitionPasses(t, ctx));
  if (any) return any;
  return list.find((t) => t.from === from && transitionPasses(t, ctx)) || null;
}

export function getTrackCount(anim) {
  let n = 0;
  Object.values(anim.tracks || {}).forEach((lt) => Object.values(lt).forEach((arr) => { n += arr.length; }));
  return n;
}

/* ---------- palette extraction ---------- */
export function extractPalette(image) {
  try {
    const c = document.createElement('canvas');
    c.width = 28; c.height = 28;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, 28, 28);
    const data = ctx.getImageData(0, 0, 28, 28).data;
    const buckets = new Map();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 160) continue;
      const r = Math.round(data[i] / 24) * 24; const g = Math.round(data[i + 1] / 24) * 24; const b = Math.round(data[i + 2] / 24) * 24;
      const key = `${Math.min(255, r)},${Math.min(255, g)},${Math.min(255, b)}`;
      buckets.set(key, (buckets.get(key) || 0) + 1);
    }
    const sorted = [...buckets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24);
    const chosen = [];
    for (const [rgb, count] of sorted) {
      const [r, g, b] = rgb.split(',').map(Number);
      if (chosen.every((p) => Math.abs(p.r - r) + Math.abs(p.g - g) + Math.abs(p.b - b) > 90)) chosen.push({ r, g, b, count });
      if (chosen.length >= 5) break;
    }
    if (chosen.length < 3) { chosen.push({ r: 255, g: 106, b: 26, count: 0 }, { r: 44, g: 150, b: 255, count: 0 }); }
    return chosen.map((p) => ({ ...p, css: `rgb(${p.r}, ${p.g}, ${p.b})`, hex: `#${[p.r, p.g, p.b].map((v) => v.toString(16).padStart(2, '0')).join('')}` }));
  } catch {
    return [{ r: 255, g: 106, b: 26, css: 'rgb(255, 106, 26)', hex: '#ff6a1a' }, { r: 44, g: 150, b: 255, css: 'rgb(44, 150, 255)', hex: '#2c96ff' }, { r: 165, g: 255, b: 42, css: 'rgb(165, 255, 42)', hex: '#a5ff2a' }];
  }
}

export function luminance({ r, g, b }) { return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; }

/* ---------- AI animation generator ---------- */
export const AGENT_PRESETS = [
  { id: 'float', label: 'Float', hint: 'Weightless hover + drifting sparkles', keywords: ['float', 'hover', 'levitate', 'weightless'] },
  { id: 'bounce', label: 'Bounce', hint: 'Squash, stretch and a springy landing', keywords: ['bounce', 'jump', 'hop', 'spring', 'boing'] },
  { id: 'orbit', label: 'Orbit', hint: 'Gentle rotation with orbiting satellites', keywords: ['orbit', 'spin', 'rotate', 'circle'] },
  { id: 'pulse', label: 'Pulse', hint: 'Breathing scale and a glowing halo', keywords: ['pulse', 'breathe', 'beat', 'heartbeat', 'glow'] },
  { id: 'wave', label: 'Wave', hint: 'Playful side-to-side sway with ripples', keywords: ['wave', 'sway', 'swing', 'rock', 'wiggle'] },
  { id: 'reveal', label: 'Reveal', hint: 'Cinematic entrance ending in a float', keywords: ['reveal', 'cinematic', 'enter', 'intro', 'zoom'] },
];

export function pickPreset(prompt, selected) {
  const p = (prompt || '').toLowerCase();
  for (const preset of AGENT_PRESETS) {
    if (preset.keywords.some((k) => p.includes(k))) return preset.id;
  }
  return selected || 'float';
}

function rand(seed) { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

/**
 * Build a layered, keyframed motion rig around an image layer.
 * Runs fully in the browser: real image analysis (size + palette) and procedural motion design.
 */
export function generateAgentAnimation({ image, preset, intensity = 1, duration = 3000, imageLayerId, targetId, palette }) {
  const t = Math.max(0.5, Math.min(1.8, intensity));
  const ms = Math.max(1000, Math.min(8000, duration));
  const norm = (arr) => arr.map(([time, value, easeMode]) => ({ t: time, value, ease: easeMode || 'easeInOut', mode: easeMode === 'linear' ? 'linear' : 'bezier' }));
  const cx = targetId.x; const cy = targetId.y; const baseW = targetId.w; const baseH = targetId.h;
  const accent = palette[0]; const secondary = palette[1] || palette[0];
  const dark = palette.reduce((a, b) => (luminance(a) < luminance(b) ? a : b), palette[0]);
  const imgTracks = {};
  const layers = [];
  const targets = {};

  const addTarget = (key, base) => { targets[key] = { x: base.x, y: base.y, w: base.w, h: base.h, opacity: base.opacity ?? 1, shapeKind: base.shapeKind || 'spark', color: base.fill, name: base.name }; };
  addTarget(imageLayerId, targetId);

  if (preset === 'float' || preset === 'reveal') {
    imgTracks.y = norm([[0, cy], [0.5, cy - 24 * t], [1, cy]]);
    imgTracks.rotation = norm([[0, -2.6 * t], [0.5, 2.6 * t], [1, -2.6 * t]]);
    imgTracks.scaleX = norm([[0, 1], [0.5, 1 + 0.035 * t], [1, 1]]);
    imgTracks.scaleY = norm([[0, 1], [0.5, 1 + 0.035 * t], [1, 1]]);
    if (preset === 'reveal') {
      imgTracks.opacity = norm([[0, 1, 'linear'], [1, 1, 'linear']]);
      imgTracks.scaleX = norm([[0, 0.72], [0.22, 1.05], [0.36, 1], [0.5, 1 + 0.03 * t], [1, 1]]);
      imgTracks.scaleY = norm([[0, 0.72], [0.22, 1.05], [0.36, 1], [0.5, 1 + 0.03 * t], [1, 1]]);
      imgTracks.y = norm([[0, cy + 34], [0.22, cy - 8], [0.38, cy], [0.5, cy - 24 * t], [1, cy]]);
      imgTracks.rotation = norm([[0, -7], [0.24, 3], [0.4, -2.6 * t], [0.5, 2.6 * t], [1, -2.6 * t]]);
    }
    const shadow = createShape('ellipse', cx, cy + baseH * 0.47, baseW * 0.64, 24, dark.hex, { name: 'AI Ground Shadow', stroke: 'none', radius: 0, meta: { agent: true, fxRole: 'ground' } });
    shadow.opacity = 0.34;
    layers.push({ layer: shadow, order: 'bottom', tracks: {
      scaleX: norm([[0, 0.86], [0.5, 1.1], [1, 0.86]]), scaleY: norm([[0, 1], [0.5, 1.06], [1, 1]]), opacity: norm([[0, 0.36, 'linear'], [0.5, 0.22, 'linear'], [1, 0.36, 'linear']]),
    } });
    for (let i = 0; i < 6; i += 1) {
      const seed = i + (preset === 'reveal' ? 20 : 0);
      const bx = cx + (rand(seed) - 0.5) * baseW * 1.45;
      const by = cy + (rand(seed + 7) - 0.5) * baseH * 1.05;
      const size = 10 + rand(seed + 3) * 14;
      const col = i % 2 === 0 ? accent.hex : secondary.hex;
      const p = createParticle(bx, by, size, col, { name: i % 3 === 0 ? 'AI Orbit Dot' : 'AI Spark', shapeKind: i % 3 === 0 ? 'dot' : 'spark', opacity: 0.2, rotation: rand(seed + 9) * 90, meta: { agent: true, fxRole: 'particle' } });
      const dy = (26 + rand(seed + 11) * 34) * t * (i % 2 === 0 ? -1 : 1);
      const dx = (rand(seed + 13) - 0.5) * 32 * t;
      const phase = 0.12 + rand(seed + 17) * 0.28;
      layers.push({ layer: p, order: 'top', tracks: {
        x: norm([[0, bx], [0.5, bx + dx], [1, bx]]), y: norm([[0, by], [0.5, by + dy], [1, by]]),
        rotation: norm([[0, p.rotation], [1, p.rotation + (i % 2 ? 140 : -140)]]),
        scaleX: norm([[0, 0.45], [0.5, 1.15], [1, 0.45]]), scaleY: norm([[0, 0.45], [0.5, 1.15], [1, 0.45]]),
        opacity: norm([[0, 0.18 + phase, 'linear'], [0.5, 0.95, 'linear'], [1, 0.18 + phase, 'linear']]),
      } });
    }
    // soft halo behind the subject
    const halo = createShape('ellipse', cx, cy, baseW * 1.25, baseH * 1.12, accent.hex, { name: 'AI Halo', opacity: 0.13, meta: { agent: true, fxRole: 'halo' } });
    layers.push({ layer: halo, order: 'bottom', tracks: { scaleX: norm([[0, 0.9], [0.5, 1.08], [1, 0.9]]), scaleY: norm([[0, 0.9], [0.5, 1.08], [1, 0.9]]), opacity: norm([[0, 0.1, 'linear'], [0.5, 0.2, 'linear'], [1, 0.1, 'linear']]) } });
  } else if (preset === 'bounce') {
    const lift = 105 * t; const sq = Math.min(0.22, 0.1 * t);
    imgTracks.y = norm([[0, cy], [0.14, cy - lift, 'easeOut'], [0.3, cy, 'easeIn'], [0.44, cy - lift * 0.55, 'easeOut'], [0.57, cy, 'easeIn'], [0.68, cy - lift * 0.25, 'easeOut'], [0.78, cy, 'easeIn'], [0.9, cy - lift * 0.08, 'easeOut'], [1, cy, 'easeIn']]);
    imgTracks.scaleX = norm([[0, 1], [0.14, 1 - sq], [0.3, 1 + sq * 0.8], [0.44, 1 - sq * 0.6], [0.57, 1 + sq * 0.5], [0.68, 1 - sq * 0.3], [0.78, 1 + sq * 0.25], [0.9, 1], [1, 1]]);
    imgTracks.scaleY = norm([[0, 1], [0.14, 1 + sq * 0.8], [0.3, 1 - sq * 0.8], [0.44, 1 + sq * 0.5], [0.57, 1 - sq * 0.5], [0.68, 1 + sq * 0.3], [0.78, 1 - sq * 0.25], [0.9, 1], [1, 1]]);
    imgTracks.rotation = norm([[0, 0], [0.14, -5], [0.3, 3], [0.44, 4], [0.57, -2], [0.78, 0], [1, 0]]);
    const shadow = createShape('ellipse', cx, cy + baseH * 0.48, baseW * 0.7, 24, dark.hex, { name: 'AI Ground Shadow', stroke: 'none', radius: 0, meta: { agent: true, fxRole: 'ground' } });
    shadow.opacity = 0.38;
    layers.push({ layer: shadow, order: 'bottom', tracks: { scaleX: norm([[0, 1], [0.14, 0.52], [0.3, 1.08], [0.44, 0.7], [0.57, 1.04], [0.68, 0.82], [0.78, 1.02], [0.9, 0.95], [1, 1]]), opacity: norm([[0, 0.4, 'linear'], [0.14, 0.16, 'linear'], [0.3, 0.42, 'linear'], [0.44, 0.25, 'linear'], [0.57, 0.4, 'linear'], [1, 0.38, 'linear']]) } });
    for (let i = 0; i < 5; i += 1) {
      const bx = cx + (i - 2) * baseW * 0.3 + (rand(i + 3) - 0.5) * 26; const by = cy + baseH * 0.44;
      const p = createParticle(bx, by, 11 + rand(i + 5) * 8, i % 2 ? accent.hex : secondary.hex, { name: 'AI Impact Spark', shapeKind: i % 2 ? 'spark' : 'dot', opacity: 0.85, meta: { agent: true, fxRole: 'particle' } });
      const land = 0.3; const dx = (i - 2) * 34 * t; const up = (22 + rand(i + 8) * 24) * t;
      layers.push({ layer: p, order: 'top', tracks: { x: norm([[0, bx], [0.26, bx], [land, bx + dx * 0.55, 'easeOut'], [0.5, bx + dx, 'easeIn'], [1, bx]]), y: norm([[0, by], [0.26, by], [land, by - up, 'easeOut'], [0.44, by, 'easeIn'], [1, by]]), scaleX: norm([[0, 0.2], [0.28, 0.2], [land, 1.15, 'easeOut'], [0.46, 0.1, 'easeIn'], [1, 0.2]]), scaleY: norm([[0, 0.2], [0.28, 0.2], [land, 1.15, 'easeOut'], [0.46, 0.1, 'easeIn'], [1, 0.2]]), opacity: norm([[0, 0.9, 'linear'], [0.28, 0.9, 'linear'], [land + 0.03, 1, 'linear'], [0.5, 0, 'linear'], [1, 0, 'linear']]), rotation: norm([[0, 0], [0.5, (i - 2) * 45], [1, 0]]) } });
    }
  } else if (preset === 'orbit') {
    const R = 10 * t; const cycles = 1;
    imgTracks.rotation = norm([[0, 0, 'linear'], [1, 360 * cycles, 'linear']]);
    imgTracks.y = norm([[0, cy], [0.25, cy - 16 * t], [0.5, cy], [0.75, cy + 16 * t], [1, cy]]);
    imgTracks.scaleX = norm([[0, 1], [0.5, 1.04], [1, 1]]); imgTracks.scaleY = norm([[0, 1], [0.5, 1.04], [1, 1]]);
    layers.push({ layer: createShape('ellipse', cx, cy, baseW * 1.25, baseH * 0.72, dark.hex, { name: 'AI Halo', opacity: 0.22, meta: { agent: true, fxRole: 'halo' } }), order: 'bottom', tracks: { rotation: norm([[0, 0, 'linear'], [1, 360, 'linear']]), opacity: norm([[0, 0.14, 'linear'], [0.5, 0.28, 'linear'], [1, 0.14, 'linear']]) } });
    for (let i = 0; i < 5; i += 1) {
      const phase = i / 5; const rx = baseW * (0.68 + (i % 2) * 0.16); const ry = baseH * (0.4 + (i % 3) * 0.06) + R;
      const pts = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1].map((u) => { const a = (u + phase) * Math.PI * 2; return { t: u, x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry * 0.52 }; });
      const col = i % 2 ? accent.hex : secondary.hex;
      const p0 = pts[0];
      layers.push({ layer: createParticle(p0.x, p0.y, 12 + rand(i + 4) * 12, col, { name: i % 2 ? 'AI Orbit Star' : 'AI Orbit Dot', shapeKind: i % 2 ? 'spark' : 'dot', opacity: 0.9, rotation: i * 24, meta: { agent: true, fxRole: 'particle' } }), order: 'top', tracks: { x: norm(pts.map((q) => [q.t, q.x, 'linear'])), y: norm(pts.map((q) => [q.t, q.y, 'linear'])), rotation: norm([[0, i * 24, 'linear'], [1, i * 24 + 180, 'linear']]), scaleX: norm([[0, 0.7], [0.25, 1.1], [0.5, 0.8], [0.75, 1.1], [1, 0.7]]), scaleY: norm([[0, 0.7], [0.25, 1.1], [0.5, 0.8], [0.75, 1.1], [1, 0.7]]), opacity: norm([[0, 0.5, 'linear'], [0.1, 1, 'linear'], [0.2, 0.55, 'linear'], [0.35, 1, 'linear'], [0.45, 0.55, 'linear'], [0.6, 1, 'linear'], [0.7, 0.55, 'linear'], [0.85, 1, 'linear'], [1, 0.5, 'linear']]) } });
    }
  } else if (preset === 'pulse') {
    const amp = 0.08 * t;
    imgTracks.scaleX = norm([[0, 1], [0.45, 1 + amp], [0.6, 1 - amp * 0.25], [1, 1]]);
    imgTracks.scaleY = norm([[0, 1], [0.45, 1 + amp], [0.6, 1 - amp * 0.25], [1, 1]]);
    imgTracks.y = norm([[0, cy], [0.45, cy - 8 * t], [1, cy]]);
    layers.push({ layer: createShape('ellipse', cx, cy, baseW * 1.22, baseH * 1.16, accent.hex, { name: 'AI Aura Ring', opacity: 0.22, meta: { agent: true, fxRole: 'halo' } }), order: 'bottom', tracks: { scaleX: norm([[0, 0.86], [0.45, 1.1], [0.7, 0.94], [1, 0.86]]), scaleY: norm([[0, 0.86], [0.45, 1.1], [0.7, 0.94], [1, 0.86]]), opacity: norm([[0, 0.12, 'linear'], [0.45, 0.4, 'linear'], [0.7, 0.2, 'linear'], [1, 0.12, 'linear']]) } });
    layers.push({ layer: createShape('ellipse', cx, cy, baseW * 1.02, baseH * 0.96, secondary.hex, { name: 'AI Aura Ring 2', opacity: 0.2, meta: { agent: true, fxRole: 'halo' } }), order: 'bottom', tracks: { scaleX: norm([[0, 0.92], [0.45, 1.12], [0.7, 1.02], [1, 0.92]]), scaleY: norm([[0, 0.92], [0.45, 1.12], [0.7, 1.02], [1, 0.92]]), opacity: norm([[0, 0.1, 'linear'], [0.45, 0.32, 'linear'], [0.7, 0.16, 'linear'], [1, 0.1, 'linear']]) } });
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + 0.6; const bx = cx + Math.cos(a) * baseW * 0.68; const by = cy + Math.sin(a) * baseH * 0.52;
      layers.push({ layer: createParticle(bx, by, 10 + (i % 2) * 7, i % 2 ? accent.hex : secondary.hex, { name: 'AI Pulse Spark', shapeKind: i % 2 ? 'spark' : 'dot', opacity: 0.8, rotation: i * 30, meta: { agent: true, fxRole: 'particle' } }), order: 'top', tracks: { x: norm([[0, bx], [0.5, bx + Math.cos(a) * 14 * t], [1, bx]]), y: norm([[0, by], [0.5, by + Math.sin(a) * 14 * t], [1, by]]), scaleX: norm([[0, 0.4], [0.45, 1.25], [1, 0.4]]), scaleY: norm([[0, 0.4], [0.45, 1.25], [1, 0.4]]), opacity: norm([[0, 0.25, 'linear'], [0.45, 1, 'linear'], [1, 0.25, 'linear']]) } });
    }
  } else {
    // wave
    imgTracks.x = norm([[0, cx - 20 * t], [0.25, cx + 20 * t], [0.5, cx - 20 * t], [0.75, cx + 20 * t], [1, cx - 20 * t]]);
    imgTracks.rotation = norm([[0, -6 * t], [0.25, 6 * t], [0.5, -6 * t], [0.75, 6 * t], [1, -6 * t]]);
    imgTracks.y = norm([[0, cy], [0.25, cy - 10 * t], [0.5, cy], [0.75, cy - 10 * t], [1, cy]]);
    layers.push({ layer: createShape('ellipse', cx, cy + baseH * 0.47, baseW * 1.15, 22, dark.hex, { name: 'AI Ripple Shadow', opacity: 0.3, stroke: 'none', radius: 0, meta: { agent: true, fxRole: 'ground' } }), order: 'bottom', tracks: { x: norm([[0, cx - 16 * t], [0.25, cx + 16 * t], [0.5, cx - 16 * t], [0.75, cx + 16 * t], [1, cx - 16 * t]]), scaleX: norm([[0, 1], [0.25, 0.88], [0.5, 1], [0.75, 0.88], [1, 1]]), opacity: norm([[0, 0.32, 'linear'], [0.5, 0.24, 'linear'], [1, 0.32, 'linear']]) } });
    for (let i = 0; i < 6; i += 1) {
      const bx = cx + (i - 2.5) * baseW * 0.28; const by = cy - baseH * 0.36 + Math.sin(i * 1.7) * 30;
      const p = createParticle(bx, by, 12 + rand(i + 2) * 10, i % 2 ? accent.hex : secondary.hex, { name: i % 2 ? 'AI Wave Spark' : 'AI Note Dot', shapeKind: i % 2 ? 'spark' : 'dot', opacity: 0.5, rotation: 12 * i, meta: { agent: true, fxRole: 'particle' } });
      const phase = i / 6; const pts = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1].map((u) => ({ t: u, y: by - 18 * t - Math.abs(Math.sin((u + phase) * Math.PI * 2)) * 34 * t }));
      layers.push({ layer: p, order: 'top', tracks: { y: norm(pts.map((q) => [q.t, q.y])), x: norm([[0, bx], [0.25, bx + 8], [0.5, bx], [0.75, bx - 8], [1, bx]]), rotation: norm([[0, 12 * i], [1, 12 * i + 90]]), scaleX: norm([[0, 0.6], [0.25, 1.1], [0.5, 0.6], [0.75, 1.1], [1, 0.6]]), scaleY: norm([[0, 0.6], [0.25, 1.1], [0.5, 0.6], [0.75, 1.1], [1, 0.6]]), opacity: norm([[0, 0.35, 'linear'], [0.2, 1, 'linear'], [0.5, 0.35, 'linear'], [0.7, 1, 'linear'], [1, 0.35, 'linear']]) } });
    }
  }

  return {
    preset, duration: ms, imageLayerId, imageTracks: imgTracks, layers, targets,
    summary: {
      keyframes: Object.values(imgTracks).reduce((n, arr) => n + arr.length, 0) + layers.reduce((n, l) => n + Object.values(l.tracks).reduce((m, arr) => m + arr.length, 0), 0),
      layers: layers.length + 1, fxFrames: layers.length,
    },
  };
}
