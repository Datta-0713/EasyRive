// Document model v2: factories, object lookup, tree edits, animatable property map, legacy import.
// Schema is documented in docs/SCENE-MODEL.md.
import { LOOP_MODES } from './constants.js';
import { EASE_PRESETS } from './easing.js';

const EASE_PRESETS_SAFE = EASE_PRESETS;
export { LOOP_MODES };

let seq = 0;
const STAMP = Date.now().toString(36).slice(-3);
export function newId(prefix = 'n') {
  seq += 1;
  return `${prefix}${seq.toString(36)}${STAMP}`;
}

export const TRANSFORM_DEFAULTS = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1 };
export const DEFAULT_FILL = '#57a5e0';

// ---------------------------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------------------------
export function createAnimation(name = 'Timeline 1', duration = 60, props = {}) {
  return { id: props.id || newId('a'), name, fps: props.fps || 60, duration, loop: LOOP_MODES.includes(props.loop) ? props.loop : 'oneShot', tracks: [] };
}

export function createDocument(props = {}) {
  const width = props.width || 500;
  const height = props.height || 500;
  return {
    version: 2,
    name: props.name || 'Untitled',
    artboard: {
      width, height, originX: props.originX || 0, originY: props.originY || 0,
      fill: props.fill === undefined ? '#2b2b2e' : props.fill,
      // data binds on the background fill: [{ property: 'fill'|'colorValue', vmId, propertyId, converterId? }]
      binds: props.binds || [],
      children: [],
    },
    nodes: {},
    assets: {},
    animations: props.animations || [createAnimation('Timeline 1', 60)],
    stateMachine: { inputs: [], transitions: [] },
    stateMachines: props.stateMachines || [],
    viewModels: props.viewModels || [],
    converters: props.converters || [],
    joysticks: props.joysticks || [],
    events: props.events || [],
  };
}

// ---------------------------------------------------------------------------------------------
// M3 factories: state machines, view models, converters, joysticks (schema in docs/SCENE-MODEL.md)
// ---------------------------------------------------------------------------------------------
export function createMachineTransition(to, props = {}) {
  return {
    id: newId('tr'), to: to || null,
    duration: 0, durationIsPercentage: false,
    enableExitTime: false, exitTime: 0, exitTimeIsPercentage: false,
    interpolationType: 'linear', disabled: false, pauseOnExit: false, enableEarlyExit: false, randomWeight: 1,
    conditions: [], ...props,
  };
}

export function createMachineState(type = 'animation', props = {}) {
  const base = { id: newId('st'), type, x: props.x ?? 200, y: props.y ?? 140, transitions: [], ...props };
  if (type === 'animation') {
    if (base.animationId === undefined) base.animationId = null;
    if (base.speed === undefined) base.speed = 1;
    if (base.reset === undefined) base.reset = false;
    if (base.random === undefined) base.random = false;
  } else if (type === 'blend1d') {
    if (!base.source) base.source = { kind: 'vm', vmId: null, propertyId: null };
    if (!Array.isArray(base.animations)) base.animations = [];
  } else if (type === 'blendDirect') {
    if (!Array.isArray(base.animations)) base.animations = [];
  }
  return base;
}

export function createMachineLayer(name = 'Layer 1') {
  return {
    id: newId('ly'), name,
    entry: { id: newId('st'), type: 'entry', x: 40, y: 140, transitions: [] },
    any: { id: newId('st'), type: 'any', x: 40, y: 30, transitions: [] },
    exit: { id: newId('st'), type: 'exit', x: 560, y: 30, transitions: [] },
    states: [],
  };
}

export function createStateMachine(name = 'State Machine 1', props = {}) {
  return { id: newId('sm'), name, isDefault: true, inputs: [], layers: [createMachineLayer('Layer 1')], listeners: [], ...props };
}

export function createMachineListener(targetId, type = 'click', props = {}) {
  return { id: newId('ls'), name: 'Listener', targetId: targetId || null, type, enabled: true, actions: [], ...props };
}

export function createVmProperty(type = 'number', name = 'Property', props = {}) {
  return { id: newId('vp'), name, type: VM_TYPES.includes(type) ? type : 'number', ...props };
}

export function createViewModel(name = 'ViewModel', props = {}) {
  const vm = { id: newId('vm'), name, defaultInstanceId: null, properties: [], instances: [], ...props };
  if (!vm.instances.length) {
    const inst = { id: newId('vi'), name: 'Default', exports: true, values: {} };
    vm.instances.push(inst);
    vm.defaultInstanceId = inst.id;
  }
  if (!vm.defaultInstanceId) vm.defaultInstanceId = vm.instances[0].id;
  return vm;
}

export function createConverter(type = 'rangeMapper', props = {}) {
  if (type === 'negate') return { id: newId('cv'), name: 'Not', type: 'negate', ...props };
  if (type === 'rangeMapper') {
    return { id: newId('cv'), name: 'Range Mapper', type: 'rangeMapper', minInput: 0, maxInput: 100, minOutput: 0, maxOutput: 100, clampLower: false, clampUpper: false, modulo: false, reverse: false, interpolationType: 'linear', ...props };
  }
  if (type === 'operationValue') return { id: newId('cv'), name: 'Math', type: 'operationValue', operationType: 'add', operationValue: 1, ...props };
  return { id: newId('cv'), name: 'Converter', type, ...props };
}

export function createJoystick(props = {}) {
  return { id: newId('js'), name: 'Joystick', posX: 80, posY: 80, width: 100, height: 100, originX: 0.5, originY: 0.5, x: 0, y: 0, invertX: false, invertY: false, xId: null, yId: null, handleSourceId: null, binds: [], ...props };
}

export function createBind(property, vmId, propertyId, converterId) {
  const b = { property, vmId, propertyId };
  if (converterId) b.converterId = converterId;
  return b;
}
const VM_TYPES = ['number', 'boolean', 'string', 'color', 'trigger'];

export function createGroup(name = 'Group', props = {}) {
  return { id: newId('g'), type: 'node', name, children: [], parent: null, visible: true, locked: false, blendMode: 'srcOver', ...TRANSFORM_DEFAULTS, ...props };
}

export function createVertex(type = 'straight', x = 0, y = 0, props = {}) {
  const v = { id: newId('v'), type, x, y, ...props };
  if (type === 'mirrored') { v.rotation = props.rotation ?? 0; v.distance = props.distance ?? 24; }
  else if (type === 'asymmetric') { v.rotation = props.rotation ?? 0; v.inDistance = props.inDistance ?? 24; v.outDistance = props.outDistance ?? 24; }
  else if (type === 'detached') {
    v.inRotation = props.inRotation ?? Math.PI; v.inDistance = props.inDistance ?? 24;
    v.outRotation = props.outRotation ?? 0; v.outDistance = props.outDistance ?? 24;
  } else if (type === 'straight') { v.radius = props.radius ?? 0; }
  return v;
}

export function createGeometry(type = 'rect', props = {}) {
  const base = { id: newId('p'), type, name: 'Path' };
  if (type === 'points') {
    const verts = props.vertices || [
      { type: 'straight', x: -40, y: -30 }, { type: 'straight', x: 40, y: -30 }, { type: 'straight', x: 0, y: 40 },
    ];
    return { ...base, closed: props.closed !== false, vertices: verts.map((v) => (v.id ? v : createVertex(v.type || 'straight', v.x || 0, v.y || 0, v))) };
  }
  const w = props.width ?? (type === 'ellipse' || type === 'polygon' || type === 'star' ? 100 : 120);
  const h = props.height ?? (type === 'ellipse' || type === 'polygon' || type === 'star' ? 100 : 80);
  const g = { ...base, width: w, height: h, originX: props.originX ?? 0.5, originY: props.originY ?? 0.5 };
  if (type === 'rect') {
    g.cornerRadiusTL = props.cornerRadiusTL ?? props.cornerRadius ?? 0;
    g.cornerRadiusTR = props.cornerRadiusTR ?? props.cornerRadius ?? 0;
    g.cornerRadiusBL = props.cornerRadiusBL ?? props.cornerRadius ?? 0;
    g.cornerRadiusBR = props.cornerRadiusBR ?? props.cornerRadius ?? 0;
    g.linkCornerRadius = props.linkCornerRadius !== false;
  }
  if (type === 'polygon' || type === 'star') { g.points = props.points ?? 5; g.cornerRadius = props.cornerRadius ?? 0; }
  if (type === 'star') g.innerRadius = props.innerRadius ?? 0.5;
  if (props.name) g.name = props.name;
  return g;
}

export function createSource(type = 'solid', props = {}) {
  if (type === 'linear' || type === 'radial') {
    return {
      id: newId('s'), type, startX: props.startX ?? -60, startY: props.startY ?? 0,
      endX: props.endX ?? 60, endY: props.endY ?? 0, opacity: props.opacity ?? 1,
      stops: (props.stops || [{ position: 0, color: props.from || '#57a5e0' }, { position: 1, color: props.to || '#e0573c' }])
        .map((s) => ({ id: s.id || newId('gs'), position: s.position ?? 0, color: s.color || '#ffffff' })),
    };
  }
  return { id: newId('s'), type: 'solid', color: props.color || DEFAULT_FILL };
}

export function createPaint(kind = 'fill', props = {}) {
  // Sub-objects always carry stable ids so they can be keyframed and found by findObject().
  const source = props.source ? props.source : createSource(props.gradient ? props.gradient.type || 'linear' : 'solid', props.gradient || { color: props.color });
  const trim = props.trim ? createTrim(props.trim) : null;
  const dash = props.dash ? createDash(props.dash) : null;
  const feather = props.feather ? createFeather(props.feather) : null;
  if (kind === 'stroke') {
    return {
      id: newId('st'), kind: 'stroke', name: props.name || 'Stroke', visible: true, blendMode: 'inherit',
      thickness: props.thickness ?? props.strokeWidth ?? 2, cap: props.cap || 'butt', join: props.join || 'miter',
      position: props.position || 'center', source, dash, trim, feather,
    };
  }
  return {
    id: newId('f'), kind: 'fill', name: props.name || 'Fill', visible: true, blendMode: 'inherit',
    fillRule: props.fillRule || 'nonZero', source, feather,
  };
}

export function createTrim(props = {}) {
  return { id: props.id || newId('tr'), start: props.start ?? 0, end: props.end ?? 1, offset: props.offset ?? 0, mode: props.mode === 'synchronized' ? 'synchronized' : 'sequential' };
}
export function createDash(props = {}) {
  const list = props.dashes && props.dashes.length ? props.dashes : [{ length: 12 }, { length: 8 }];
  return {
    id: props.id || newId('d'), offset: props.offset ?? 0, offsetIsPercentage: !!props.offsetIsPercentage,
    dashes: list.map((d) => ({ id: d.id || newId('dl'), length: d.length ?? 10, lengthIsPercentage: !!d.lengthIsPercentage })),
  };
}
export function createFeather(props = {}) {
  return { id: props.id || newId('ft'), strength: props.strength ?? 8, offsetX: props.offsetX ?? 0, offsetY: props.offsetY ?? 0, inner: !!props.inner };
}

export function createPathShape(props = {}) {
  return { id: newId('path'), type: 'points', name: props.name || 'Path', closed: props.closed !== false, vertices: (props.vertices || []).map((v) => (v.id ? v : createVertex(v.type || 'straight', v.x || 0, v.y || 0, v))) };
}

/** Shape node: `paths` (one geometry by default) + `paints` (fill, optionally stroke). */
export function createShape(kind = 'rect', x = 0, y = 0, w = 120, h = 80, props = {}) {
  const geometry = kind === 'points'
    ? createPathShape({ vertices: props.vertices, closed: props.closed, name: props.pathName })
    : createGeometry(kind, { width: w, height: h, ...(props.geometry || {}) });
  const paints = [];
  if (props.noFill !== true) paints.push(createPaint('fill', { color: props.color || props.fill || DEFAULT_FILL, gradient: props.gradient, fillRule: props.fillRule, feather: props.fillFeather }));
  if (props.stroke || props.strokeWidth) paints.push(createPaint('stroke', { color: props.stroke && props.stroke !== 'none' ? props.stroke : '#ffffff', thickness: props.strokeWidth ?? 2, cap: props.cap, join: props.join, dash: props.dash, trim: props.trim, feather: props.feather }));
  const node = { id: newId('s'), type: 'shape', name: props.name || defaultName(kind), parent: null, visible: true, locked: false, blendMode: 'srcOver', ...TRANSFORM_DEFAULTS };
  for (const k of ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity']) if (props[k] !== undefined) node[k] = props[k];
  node.x = x; node.y = y;
  if (props.blendMode) node.blendMode = props.blendMode;
  if (props.locked !== undefined) node.locked = !!props.locked;
  if (props.visible !== undefined) node.visible = props.visible !== false;
  node.paths = [geometry];
  node.paints = paints;
  return node;
}

function defaultName(kind) { return { rect: 'Rectangle', ellipse: 'Ellipse', triangle: 'Triangle', polygon: 'Polygon', star: 'Star', points: 'Path' }[kind] || 'Shape'; }

export function createImage(x = 0, y = 0, w = 200, h = 200, assetId = null, props = {}) {
  return {
    id: newId('im'), type: 'image', name: props.name || 'Image', parent: null, visible: true, locked: false, blendMode: 'srcOver', ...TRANSFORM_DEFAULTS,
    x, y, w, h, assetId, originX: 0.5, originY: 0.5, crop: null, cornerRadius: 0, opacity: 1, ...props,
  };
}

export function createText(x = 0, y = 0, text = 'Text', props = {}) {
  return {
    id: newId('tx'), type: 'text', name: props.name || 'Text', parent: null, visible: true, locked: false, blendMode: 'srcOver', ...TRANSFORM_DEFAULTS,
    x, y, w: 240, h: 48, text, fontSize: 34, fontWeight: 700, fontFamily: 'Inter, "Segoe UI", sans-serif', color: '#ffffff', align: 'center', ...props,
  };
}

export function createBone(x = 0, y = 0, length = 96, rotation = 0, props = {}) {
  return { id: newId('b'), type: 'bone', name: props.name || 'Bone', parent: null, visible: true, locked: false, blendMode: 'srcOver', ...TRANSFORM_DEFAULTS, x, y, rotation, w: length, color: '#8b5cf6', ik: null, ...props };
}

export function createClip(sourceId, props = {}) {
  return { id: newId('cl'), type: 'clip', name: props.name || 'Clip', parent: null, sourceId, fillRule: props.fillRule || 'nonZero', visible: true };
}

// ---------------------------------------------------------------------------------------------
// Constraints (M2 follow-up): stored per node as `node.constraints = [...]` in child order.
// Field names follow the RML schema (docs/rive-spec-notes/m2-constraints.md); spaces are 'world' | 'local'.
// Semantics + runtime: src/editor/scene/constraints.js.
// ---------------------------------------------------------------------------------------------
export const CONSTRAINT_LABELS = {
  translation: 'Translation', rotation: 'Rotation', scale: 'Scale', transform: 'Transform', distance: 'Distance', followPath: 'Follow Path',
};
const CONSTRAINT_COMMON = { targetId: null, strength: 1, sourceSpace: 'world', destSpace: 'world' };
const CONSTRAINT_XY_LIMITS = {
  copyFactor: 1, copyFactorY: 1, doesCopy: true, doesCopyY: true, offset: false,
  min: false, max: false, minValue: 0, maxValue: 0, minY: false, maxY: false, minValueY: 0, maxValueY: 0, minMaxSpace: 'world',
};
export const CONSTRAINT_DEFAULTS = {
  translation: { ...CONSTRAINT_COMMON, ...CONSTRAINT_XY_LIMITS },
  scale: { ...CONSTRAINT_COMMON, ...CONSTRAINT_XY_LIMITS },
  rotation: {
    ...CONSTRAINT_COMMON, minMaxSpace: 'world', copyFactor: 1, doesCopy: true, offset: false,
    min: false, max: false, minValue: 0, maxValue: 0,
  },
  transform: { ...CONSTRAINT_COMMON, originX: 0, originY: 0 },
  distance: { targetId: null, strength: 1, distance: 100, mode: 'closer' },
  followPath: { ...CONSTRAINT_COMMON, distance: 0, orient: true, offset: false },
};

// Constraint properties a view model can drive (constraint.binds = [{ property, vmId, propertyId, converterId? }]).
// Only properties the CLI 1.16.0 schema flags as bindable, plus what the probe measured (rea/captures/_scratch-cbind:
// strength 172 and copyFactor 182 move the constrained node; 173 targetId and non-flagged keys do not). `type` is
// the view model property type. Space switches, doesCopy flags, min/max toggles and translation offset (188) are
// NOT bindable in Rive and are not offered.
const CB = (prop, type = 'number') => ({ prop, type });
const CB_XY = [CB('strength'), CB('copyFactor'), CB('copyFactorY'), CB('minValue'), CB('maxValue'), CB('minValueY'), CB('maxValueY')];
export const CONSTRAINT_BIND_PROPS = {
  ik: [CB('strength'), CB('invertDirection', 'boolean')],
  translation: CB_XY,
  rotation: [CB('strength'), CB('copyFactor'), CB('minValue'), CB('maxValue')],
  scale: CB_XY,
  transform: [CB('strength'), CB('originX'), CB('originY')],
  distance: [CB('strength'), CB('distance')],
  followPath: [CB('strength'), CB('distance'), CB('orient', 'boolean'), CB('offset', 'boolean')],
};
/** Bindable properties of a constraint; pass isIk for a bone's IKConstraint (which has no `type` field). */
export function constraintBindProps(c, isIk = false) {
  const t = isIk ? 'ik' : (c && c.type) || 'ik';
  return CONSTRAINT_BIND_PROPS[t] || CONSTRAINT_BIND_PROPS.ik;
}

export function createConstraint(type = 'translation', props = {}) {
  const defaults = CONSTRAINT_DEFAULTS[type];
  if (!defaults) throw new Error(`createConstraint: unknown constraint type "${type}"`);
  return {
    ...defaults, name: CONSTRAINT_LABELS[type], ...props, id: props.id || newId('con'), type,
    binds: Array.isArray(props.binds) ? props.binds.map((b) => ({ ...b })) : [],
  };
}

// ---------------------------------------------------------------------------------------------
// Tree edits (mutate the document, return the node)
// ---------------------------------------------------------------------------------------------
export function childIds(doc, parentId) {
  if (parentId == null) return doc.artboard.children;
  return doc.nodes[parentId]?.children || [];
}

export function addNode(doc, node, parentId = null, index = 0) {
  // Re-parenting: detach from the previous parent's list first (artboard-level nodes have parent === null).
  if (node.id) {
    const oldList = node.parent == null ? doc.artboard.children : doc.nodes[node.parent]?.children;
    const i = oldList ? oldList.indexOf(node.id) : -1;
    if (i >= 0) oldList.splice(i, 1);
  }
  if (!node.id) node.id = newId('n');
  doc.nodes[node.id] = node;
  if (parentId == null) {
    node.parent = null;
    const at = Math.max(0, Math.min(doc.artboard.children.length, index));
    doc.artboard.children.splice(at, 0, node.id);
  } else {
    const parent = doc.nodes[parentId];
    if (!parent) throw new Error(`addNode: unknown parent ${parentId}`);
    if (!parent.children) parent.children = [];
    node.parent = parentId;
    const at = Math.max(0, Math.min(parent.children.length, index));
    parent.children.splice(at, 0, node.id);
  }
  return node;
}

/** Ids of `id` and all its descendants. */
export function subtreeIds(doc, id) {
  const out = [id];
  for (let i = 0; i < out.length; i += 1) {
    const n = doc.nodes[out[i]];
    if (n && n.children) out.push(...n.children);
  }
  return out;
}

function removeTracksFor(doc, ids) {
  const set = new Set(ids);
  for (const anim of doc.animations || []) {
    anim.tracks = (anim.tracks || []).filter((t) => !set.has(t.objectId));
  }
}

export function removeNode(doc, id) {
  const node = doc.nodes[id];
  if (!node) return false;
  const ids = subtreeIds(doc, id);
  const set = new Set(ids);
  const siblings = childIds(doc, node.parent);
  const i = siblings.indexOf(id);
  if (i >= 0) siblings.splice(i, 1);
  // clips whose source was removed
  for (const nid of Object.keys(doc.nodes)) {
    const n = doc.nodes[nid];
    if (n.type === 'clip' && set.has(n.sourceId)) ids.push(nid);
  }
  const removed = new Set(ids);
  const trackIds = [...ids];
  for (const nid of new Set(ids)) {
    const n = doc.nodes[nid];
    if (!n) continue;
    for (const c of n.constraints || []) { removed.add(c.id); trackIds.push(c.id); }
    if (n.ik && n.ik.id) { removed.add(n.ik.id); trackIds.push(n.ik.id); }
    if (n.parent && doc.nodes[n.parent]) {
      const arr = doc.nodes[n.parent].children;
      const j = arr ? arr.indexOf(nid) : -1;
      if (j >= 0) arr.splice(j, 1);
    }
    delete doc.nodes[nid];
  }
  // constraints / IK on surviving nodes that pointed at something removed become dangling (no-op)
  for (const n of Object.values(doc.nodes)) {
    for (const c of n.constraints || []) if (c.targetId && removed.has(c.targetId)) c.targetId = null;
    if (n.ik && n.ik.targetId && removed.has(n.ik.targetId)) n.ik.targetId = null;
  }
  removeTracksFor(doc, trackIds);
  return true;
}

/** Move `id` under `newParentId` (null = artboard) at index. Refuses cycles. */
export function moveNode(doc, id, newParentId = null, index = 0) {
  const node = doc.nodes[id];
  if (!node) return false;
  if (newParentId != null) {
    if (!doc.nodes[newParentId]) return false;
    if (subtreeIds(doc, id).includes(newParentId)) return false;
  }
  const old = childIds(doc, node.parent);
  const i = old.indexOf(id);
  if (i >= 0) old.splice(i, 1);
  if (newParentId == null) {
    node.parent = null;
    doc.artboard.children.splice(Math.max(0, Math.min(doc.artboard.children.length, index)), 0, id);
  } else {
    const parent = doc.nodes[newParentId];
    if (!parent.children) parent.children = [];
    node.parent = newParentId;
    parent.children.splice(Math.max(0, Math.min(parent.children.length, index)), 0, id);
  }
  return true;
}

/** Copy a node subtree with fresh ids; returns the new root id. */
export function duplicateNode(doc, id, parentId = undefined, index = undefined) {
  const src = doc.nodes[id];
  if (!src) return null;
  const idMap = new Map();
  const cloneOne = (nid) => {
    const orig = doc.nodes[nid];
    const copy = JSON.parse(JSON.stringify(orig));
    copy.id = newId(orig.type === 'shape' ? 's' : orig.type === 'node' ? 'g' : 'n');
    idMap.set(nid, copy.id);
    doc.nodes[copy.id] = copy;
    return copy;
  };
  const root = cloneOne(id);
  const walkCopy = (origId) => {
    const orig = doc.nodes[origId];
    const copy = doc.nodes[idMap.get(origId)];
    if (copy.children) copy.children = orig.children.map((cid) => { cloneOne(cid); walkCopy(cid); return idMap.get(cid); });
    if (copy.paths) copy.paths = copy.paths.map((p) => ({ ...p, id: newId('p'), vertices: p.vertices ? p.vertices.map((v) => ({ ...v, id: newId('v') })) : undefined }));
    if (copy.paints) copy.paints = copy.paints.map((p) => reidPaint(p));
    // constraints: fresh ids; targets inside the copied subtree follow the copy
    if (copy.constraints) copy.constraints = copy.constraints.map((c) => { const cid = newId('con'); idMap.set(c.id, cid); return { ...c, id: cid }; });
    // the IK constraint is an animatable object too (tracks key its own id)
    if (copy.ik) { const ikid = newId('ik'); if (copy.ik.id) idMap.set(copy.ik.id, ikid); copy.ik.id = ikid; }
    return copy;
  };
  walkCopy(id);
  // Targets inside the copied subtree follow the copy (both nodes and constraint ids live in idMap).
  for (const newIdVal of idMap.values()) {
    const copy = doc.nodes[newIdVal];
    if (!copy) continue;
    for (const c of copy.constraints || []) if (c.targetId && idMap.has(c.targetId)) c.targetId = idMap.get(c.targetId);
    if (copy.ik && copy.ik.targetId && idMap.has(copy.ik.targetId)) copy.ik.targetId = idMap.get(copy.ik.targetId);
  }
  const atParent = parentId === undefined ? src.parent : parentId;
  const atIndex = index === undefined ? childIds(doc, atParent).indexOf(id) : index;
  root.parent = null;
  addNode(doc, root, atParent === undefined ? null : atParent, atIndex < 0 ? 0 : atIndex);
  return root.id;
}
function reidSource(s) {
  if (!s) return s;
  const out = { ...s, id: newId('s') };
  if (out.stops) out.stops = out.stops.map((st) => ({ ...st, id: newId('gs') }));
  return out;
}
function reidPaint(p) {
  const out = { ...p, id: newId(p.kind === 'stroke' ? 'st' : 'f'), source: reidSource(p.source) };
  if (out.trim) out.trim = { ...out.trim, id: newId('tr') };
  if (out.feather) out.feather = { ...out.feather, id: newId('ft') };
  if (out.dash) out.dash = { ...out.dash, id: newId('d'), dashes: out.dash.dashes.map((d) => ({ ...d, id: newId('dl') })) };
  return out;
}

// ---------------------------------------------------------------------------------------------
// Object lookup + animatable properties
// ---------------------------------------------------------------------------------------------
export const ANIMATABLE = {
  node: ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'],
  path: ['width', 'height', 'originX', 'originY', 'cornerRadiusTL', 'cornerRadiusTR', 'cornerRadiusBL', 'cornerRadiusBR', 'points', 'cornerRadius', 'innerRadius'],
  vertex: ['vx', 'vy', 'radius', 'rotation', 'distance', 'inRotation', 'inDistance', 'outRotation', 'outDistance'],
  paint: ['fillRule', 'thickness', 'isVisible'],
  source: ['colorValue', 'startX', 'startY', 'endX', 'endY', 'opacity'],
  stop: ['colorValue', 'stopPosition'],
  trim: ['start', 'end', 'offset'],
  dash: ['offset'],
  dashEntry: ['length'],
  feather: ['strength', 'offsetX', 'offsetY'],
  image: ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'],
  text: ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'],
  bone: ['x', 'y', 'rotation', 'scaleX', 'scaleY'],
};

export function animatableProps(kind, obj) {
  if (kind === 'path') {
    const base = {
      rect: ['width', 'height', 'originX', 'originY', 'cornerRadiusTL', 'cornerRadiusTR', 'cornerRadiusBL', 'cornerRadiusBR'],
      ellipse: ['width', 'height', 'originX', 'originY'],
      triangle: ['width', 'height', 'originX', 'originY'],
      polygon: ['width', 'height', 'originX', 'originY', 'points', 'cornerRadius'],
      star: ['width', 'height', 'originX', 'originY', 'points', 'cornerRadius', 'innerRadius'],
      points: ['x', 'y'],
    };
    return base[obj?.type] || ['width', 'height'];
  }
  if (kind === 'paint') return obj?.kind === 'stroke' ? ['thickness', 'isVisible'] : ['fillRule', 'isVisible'];
  if (kind === 'source') return obj?.type === 'solid' ? ['colorValue'] : ['startX', 'startY', 'endX', 'endY', 'opacity'];
  if (kind === 'text') return ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity', 'fontSize'];
  // IKConstraint (kind 'ik'): strength + invertDirection are animatable per the CLI schema.
  if (kind === 'ik') return ['strength', 'invertDirection'];
  // Constraint properties the CLI schema flags as animatable (A): strength everywhere; originX/Y (transform);
  // distance (distance + followPath); orient (followPath).
  if (kind === 'constraint') {
    if (obj?.type === 'transform') return ['strength', 'originX', 'originY'];
    if (obj?.type === 'distance') return ['strength', 'distance'];
    if (obj?.type === 'followPath') return ['strength', 'distance', 'orient'];
    return ['strength'];
  }
  return ANIMATABLE[kind] || ['x', 'y', 'rotation', 'opacity'];
}

/** Walk every animatable object in the document. cb({ id, kind, obj, node, owner }) */
export function forEachObject(doc, cb) {
  const visit = (id, node) => {
    const n = doc.nodes[id];
    if (!n) return;
    if (n.type === 'clip') { cb({ id: n.id, kind: 'clip', obj: n, node: n }); return; }
    cb({ id: n.id, kind: n.type === 'shape' ? 'node' : n.type, obj: n, node: n });
    for (const c of n.constraints || []) cb({ id: c.id, kind: 'constraint', obj: c, node: n, owner: n.id });
    // A bone's IK constraint is an animatable object in its own right (CLI: KeyedObject on the IKConstraint id
    // keys `strength` / `invertDirection`; probed in rea/oracle/con-ik).
    if (n.type === 'bone' && n.ik && n.ik.id) cb({ id: n.ik.id, kind: 'ik', obj: n.ik, node: n, owner: n.id });
    if (n.type === 'shape') {
      for (const p of n.paths || []) {
        cb({ id: p.id, kind: 'path', obj: p, node: n, owner: n.id });
        for (const v of p.vertices || []) cb({ id: v.id, kind: 'vertex', obj: v, node: n, owner: p.id });
      }
      for (const paint of n.paints || []) {
        cb({ id: paint.id, kind: 'paint', obj: paint, node: n, owner: n.id });
        if (paint.source) {
          cb({ id: paint.source.id, kind: 'source', obj: paint.source, node: n, owner: paint.id });
          for (const st of paint.source.stops || []) cb({ id: st.id, kind: 'stop', obj: st, node: n, owner: paint.source.id });
        }
        if (paint.trim) cb({ id: paint.trim.id, kind: 'trim', obj: paint.trim, node: n, owner: paint.id });
        if (paint.feather) cb({ id: paint.feather.id, kind: 'feather', obj: paint.feather, node: n, owner: paint.id });
        if (paint.dash) {
          cb({ id: paint.dash.id, kind: 'dash', obj: paint.dash, node: n, owner: paint.id });
          for (const d of paint.dash.dashes || []) cb({ id: d.id, kind: 'dashEntry', obj: d, node: n, owner: paint.dash.id });
        }
      }
    }
    for (const cid of n.children || []) visit(cid, n);
  };
  for (const id of doc.artboard.children) visit(id, null);
}

/** Find any object (node, path, vertex, paint, source, stop, effect) by id. Returns { id, kind, obj, node, owner } or null. */
export function findObject(doc, id) {
  let hit = null;
  forEachObject(doc, (o) => { if (!hit && o.id === id) hit = o; });
  return hit;
}

/** Current authored value of an animatable property (Rive naming for colours/gradients). */
export function objectProp(obj, kind, property) {
  if (kind === 'vertex') {
    if (property === 'vx') return obj.x;
    if (property === 'vy') return obj.y;
    return obj[property];
  }
  if (kind === 'source') {
    if (property === 'colorValue') return obj.color;
    return obj[property];
  }
  if (kind === 'stop') {
    if (property === 'colorValue') return obj.color;
    if (property === 'stopPosition') return obj.position;
    return obj[property];
  }
  if (kind === 'paint' && property === 'isVisible') return obj.visible !== false;
  if (kind === 'ik') {
    if (property === 'strength') return obj.strength ?? 1;
    if (property === 'invertDirection') return !!obj.invertDirection;
  }
  return obj[property];
}

/** Write an authored value back (Rive naming for colours/gradients). */
export function setObjectProp(obj, kind, property, value) {
  if (kind === 'vertex') {
    if (property === 'vx') obj.x = value;
    else if (property === 'vy') obj.y = value;
    else obj[property] = value;
    return;
  }
  if (kind === 'source') {
    if (property === 'colorValue') obj.color = value;
    else obj[property] = value;
    return;
  }
  if (kind === 'stop') {
    if (property === 'colorValue') obj.color = value;
    else if (property === 'stopPosition') obj.position = value;
    else obj[property] = value;
    return;
  }
  if (kind === 'paint' && property === 'isVisible') { obj.visible = value !== false; return; }
  if (kind === 'paint' && property === 'fillRule') { obj.fillRule = value; return; }
  obj[property] = value;
}

export function parentMap(doc) {
  const map = new Map();
  const visit = (id, parent) => {
    const n = doc.nodes[id];
    if (!n) return;
    map.set(id, parent);
    for (const c of n.children || []) visit(c, id);
  };
  for (const id of doc.artboard.children) visit(id, null);
  return map;
}

export function cloneDoc(doc) {
  return typeof structuredClone === 'function' ? structuredClone(doc) : JSON.parse(JSON.stringify(doc));
}

/** Assign ids to any object created by hand (RML import, tests) that lacks one. */
export function ensureIds(doc) {
  for (const id of Object.keys(doc.nodes)) {
    const n = doc.nodes[id];
    if (!n.id) n.id = id;
    for (const c of n.constraints || []) {
      if (!c.id) c.id = newId('con');
      if (!c.type) c.type = 'translation';
      if (!c.name) c.name = CONSTRAINT_LABELS[c.type] || c.type;
      if (!Array.isArray(c.binds)) c.binds = [];
    }
    if (n.type === 'bone' && n.ik) {
      if (!n.ik.id) n.ik.id = newId('ik');
      if (!n.ik.name) n.ik.name = 'IK';
      if (!Array.isArray(n.ik.binds)) n.ik.binds = [];
    }
    if (n.type === 'shape') {
      for (const p of n.paths || []) { if (!p.id) p.id = newId('p'); for (const v of p.vertices || []) if (!v.id) v.id = newId('v'); }
      for (const paint of n.paints || []) {
        if (!paint.id) paint.id = newId(paint.kind === 'stroke' ? 'st' : 'f');
        if (paint.source && !paint.source.id) paint.source.id = newId('s');
        for (const st of paint.source?.stops || []) if (!st.id) st.id = newId('gs');
        if (paint.trim && !paint.trim.id) paint.trim.id = newId('tr');
        if (paint.feather && !paint.feather.id) paint.feather.id = newId('ft');
        if (paint.dash) { if (!paint.dash.id) paint.dash.id = newId('d'); for (const d of paint.dash.dashes || []) if (!d.id) d.id = newId('dl'); }
      }
    }
  }
  return doc;
}

// ---------------------------------------------------------------------------------------------
// Legacy project import (v1 "layers" JSON -> v2 tree). Static rest pose; bones dropped, parents baked.
// ---------------------------------------------------------------------------------------------
export function fromLegacyProject(legacy) {
  if (!legacy || legacy.version === 2) return legacy;
  const ab = legacy.artboard || { width: 500, height: 500 };
  const doc = createDocument({ name: legacy.name || 'Untitled', width: ab.width, height: ab.height, fill: ab.fill || '#2b2b2e' });
  const layers = legacy.layers || [];
  const byId = Object.fromEntries(layers.map((l) => [l.id, l]));
  const worldCache = new Map();
  const rest = (l) => {
    if (!l) return { x: 0, y: 0, rot: 0, sx: 1, sy: 1 };
    if (worldCache.has(l.id)) return worldCache.get(l.id);
    const p = l.parentId ? rest(byId[l.parentId]) : { x: 0, y: 0, rot: 0, sx: 1, sy: 1 };
    const r = ((l.rotation || 0) * Math.PI) / 180;
    const lx = l.x * p.sx; const ly = l.y * p.sy;
    const w = {
      x: p.x + lx * Math.cos(p.rot) - ly * Math.sin(p.rot),
      y: p.y + lx * Math.sin(p.rot) + ly * Math.cos(p.rot),
      rot: p.rot + r, sx: p.sx * (l.scaleX ?? 1), sy: p.sy * (l.scaleY ?? 1),
    };
    worldCache.set(l.id, w);
    return w;
  };
  const idMap = new Map();
  // legacy layers[0] is topmost; keep array order as front-to-back
  const convert = (l, index) => {
    const w = rest(l);
    const common = { x: w.x, y: w.y, rotation: w.rot, scaleX: w.sx, scaleY: w.sy, opacity: l.opacity == null ? 1 : l.opacity, visible: l.visible !== false, locked: !!l.locked, name: l.name || l.type };
    let node;
    if (l.type === 'bone') return null;
    if (l.type === 'text') node = createText(w.x, w.y, l.text || 'Text', { ...common, w: l.w, h: l.h, fontSize: l.fontSize, fontWeight: l.fontWeight, color: l.fill || '#ffffff' });
    else if (l.type === 'image') node = createImage(w.x, w.y, l.w, l.h, null, { ...common, imageData: l.imageData || null, imageFrom: l.imageFrom || null, crop: l.crop || null, cornerRadius: l.radius || 0 });
    else if (l.type === 'path') {
      const hw = l.w / 2; const hh = l.h / 2;
      const verts = (l.points || []).map((p) => createVertex('straight', (p.x - hw), (p.y - hh)));
      node = createShape('points', w.x, w.y, l.w, l.h, { ...common, vertices: verts, closed: l.closed !== false, color: l.fill, stroke: l.stroke, strokeWidth: l.strokeWidth });
    } else {
      const kind = l.type === 'particle' ? (l.shapeKind === 'spark4' || l.shapeKind === 'star4' ? 'star' : 'ellipse') : (l.shapeKind || 'rect');
      node = createShape(kind === 'star' && l.type !== 'particle' ? 'star' : kind, w.x, w.y, l.w, l.h, {
        ...common, color: l.fill, stroke: l.stroke, strokeWidth: l.strokeWidth,
        geometry: kind === 'rect' ? { cornerRadius: l.radius || 0 } : (kind === 'star' ? { innerRadius: 0.46 } : {}),
      });
    }
    // text/image factories take position from props too
    node.x = w.x; node.y = w.y;
    idMap.set(l.id, node.id);
    addNode(doc, node, null, index);
    return node;
  };
  const flat = [];
  layers.forEach((l) => { const n = convert(l, 0); if (n) flat.push(l); });
  // convert() inserted each at 0; rebuild artboard order to match legacy array order
  doc.artboard.children = flat.map((l) => idMap.get(l.id)).filter(Boolean);
  // animations
  const legacyAnims = legacy.animations || [];
  if (legacyAnims.length) {
    doc.animations = legacyAnims.map((a, i) => {
      const durationMs = a.duration || 3000;
      const duration = Math.max(1, Math.round((durationMs / 1000) * 60));
      const tl = createAnimation(a.name || `Timeline ${i + 1}`, duration, { fps: 60, loop: a.loop === 'loop' ? 'loop' : 'oneShot' });
      const easeMap = (e) => {
        if (e === 'hold') return { interp: 'hold' };
        if (e === 'easeIn') return { interp: 'cubic', ease: { ...EASE_PRESETS_SAFE.easeIn } };
        if (e === 'easeOut') return { interp: 'cubic', ease: { ...EASE_PRESETS_SAFE.easeOut } };
        if (e === 'easeInOut' || !e) return { interp: 'cubic', ease: { ...EASE_PRESETS_SAFE.easeInOut } };
        if (e === 'backOut') return { interp: 'cubic', ease: { x1: 0.34, y1: 1.56, x2: 0.64, y2: 1 } };
        return { interp: 'linear' };
      };
      Object.entries(a.tracks || {}).forEach(([lid, props]) => {
        const nid = idMap.get(lid);
        if (!nid) return;
        Object.entries(props).forEach(([prop, keys]) => {
          if (!Array.isArray(keys) || !keys.length) return;
          const property = prop;
          (keys || []).forEach((k, ki) => {
            let value = k.value;
            if (prop === 'rotation') value = ((value || 0) * Math.PI) / 180;
            const isLast = ki === keys.length - 1;
            const em = easeMap(k.ease);
            const key = { frame: Math.round((k.t || 0) * duration), value };
            if (!isLast) { key.interp = em.interp; if (em.ease) key.ease = em.ease; } else key.interp = 'hold';
            let tr = tl.tracks.find((t) => t.objectId === nid && t.property === property);
            if (!tr) { tr = { objectId: nid, property, keyframes: [] }; tl.tracks.push(tr); }
            tr.keyframes.push(key);
          });
        });
      });
      tl.tracks.forEach((t) => t.keyframes.sort((a, b) => a.frame - b.frame));
      return tl;
    });
  }
  doc.assets = legacy.assets || {};
  doc.stateMachine = legacy.stateMachine || { inputs: [], transitions: [] };
  doc.viewModels = legacy.viewModels || [];
  doc.__legacy = { imageDataByLayer: Object.fromEntries(layers.filter((l) => l.type === 'image').map((l) => [idMap.get(l.id), { imageData: l.imageData || null, imageFrom: l.imageFrom || null }])), bindings: Object.fromEntries(layers.filter((l) => l.bindings).map((l) => [idMap.get(l.id), l.bindings])) };
  return doc;
}
