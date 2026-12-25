// State machines, listeners, joysticks and data binding (M3).
//
// Semantics follow the official Rive CLI 1.16.0 docs (state-machines.md, easing.md "Blend states" /
// "Joysticks", data.md) and the RML schema. The runtime is pure (no DOM) and shared by the editor's
// Play mode, the exported player and the oracle tests.
//
// Document shape (see docs/SCENE-MODEL.md):
//   doc.stateMachines: [{ id, name, isDefault, inputs, layers, listeners }]
//     layer: { id, name, entry:{id,x,y,transitions}, any:{id,x,y,transitions}, exit:{id,x,y}, states:[...] }
//     state: { id, type:'animation'|'blend1d'|'blendDirect'|'exit', x, y, animationId?, speed?, reset?, random?,
//              source?, animations?, transitions:[...] }
//     transition: { id, to, duration, durationIsPercentage?, enableExitTime?, exitTime?, exitTimeIsPercentage?,
//                   interpolationType?, ease?, disabled?, pauseOnExit?, enableEarlyExit?, randomWeight?, conditions }
//     condition: { kind:'vm', vmId, propertyId, op, value } | { kind:'input', inputId, op, value }
//   doc.viewModels: [{ id, name, defaultInstanceId, properties:[{id,name,type,default}], instances:[{id,name,exports,values}] }]
//   doc.converters: [{ id, name, type:'rangeMapper'|'negate'|'toNumber'|'toString'|'operationValue', ... }]
//   object.binds: [{ property, vmId, propertyId, converterId? }]  (nodes, paths, vertices, paints, sources, stops)
//   doc.joysticks: [{ id, name, posX, posY, width, height, originX, originY, x, y, invertX, invertY, xId, yId, handleSourceId }]
import { sampleTimeline, wrapTime, lerpColor, parseColor, interpolateValue } from './timeline.js';
import { easeFactor, clamp01 } from './easing.js';
import { forEachObject, objectProp, findObject } from './document.js';
import { ARTBOARD_FILL_ID } from './constants.js';

export const MACHINE_OPS = ['equal', 'notEqual', 'lessThanOrEqual', 'greaterThanOrEqual', 'lessThan', 'greaterThan'];
export const LISTENER_TYPES = ['enter', 'exit', 'down', 'up', 'move', 'click', 'dragStart', 'drag', 'dragEnd', 'event', 'viewModel'];
export const VM_TYPES = ['number', 'boolean', 'string', 'color', 'trigger'];
// DataConverterRangeMapper flag bits (RML `flags`, key 715), in bit order.
export const RANGE_FLAGS = ['clampLower', 'clampUpper', 'modulo', 'reverse'];
// DataConverterOperationValue operationType names (RML `operationType`, key 682).
export const OPERATION_TYPES = ['add', 'subtract', 'multiply', 'divide', 'modulo', 'squareRoot', 'power', 'exp', 'log', 'cosine', 'sine', 'tangent', 'acosine', 'asine', 'atangent', 'atangent2', 'round', 'floor', 'ceil'];

const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------------------------------------
// Values, poses, mixing
// ---------------------------------------------------------------------------------------------
/** Compare two values with a Rive StateMachineOp name (equal, notEqual, lessThan, ...). */
export function compareOp(a, b, op = 'equal') {
  switch (op) {
    case 'notEqual': return a !== b;
    case 'lessThan': return a < b;
    case 'lessThanOrEqual': return a <= b;
    case 'greaterThan': return a > b;
    case 'greaterThanOrEqual': return a >= b;
    case 'equal':
    default: return a === b;
  }
}

/**
 * Mix two poses ({ objectId: { property: value } }) during a state transition. t is the eased 0..1
 * (may overshoot for elastic).
 *
 * Transition-mixing rules, measured against the official CLI 1.16.0 (`rea/tools/probe-mix.mjs`):
 *  - a property in BOTH poses interpolates between the advancing outgoing pose (a) and the incoming
 *    pose (b);
 *  - a property only the incoming state animates (b only) blends from the layer's value before the
 *    transition (`base`, e.g. a held value) or, when `base` has none, from `restOf(id, property)`
 *    (the document's authored value);
 *  - a property only the outgoing state animates (a only) keeps following the outgoing pose - the
 *    caller freezes it as a held value when the mix completes;
 *  - a property in neither pose keeps its `base` value.
 *
 * `baseMode` is on when `base` is an object (it may be empty). Calling `mixPoses(a, b, t)` with three
 * arguments keeps the old two-pose behaviour: one-sided properties snap at t = 0.5.
 */
export function mixPoses(a, b, t, base, restOf) {
  const out = {};
  const baseMode = base !== undefined && base !== null;
  const A = a || {}; const B = b || {};
  const ids = new Set([...Object.keys(A), ...Object.keys(B), ...(baseMode ? Object.keys(base) : [])]);
  for (const id of ids) {
    const pa = A[id]; const pb = B[id];
    const o = {};
    if (baseMode) {
      const pbase = base[id] || {};
      const props = new Set([...Object.keys(pa || {}), ...Object.keys(pb || {}), ...Object.keys(pbase)]);
      for (const p of props) {
        const va = pa ? pa[p] : undefined; const vb = pb ? pb[p] : undefined;
        if (va !== undefined && vb !== undefined) o[p] = interpolateValue(va, vb, t, 'linear');
        else if (vb !== undefined) {
          const bv = pbase[p] !== undefined ? pbase[p] : (restOf ? restOf(id, p) : undefined);
          o[p] = bv === undefined ? vb : interpolateValue(bv, vb, t, 'linear');
        } else if (va !== undefined) o[p] = va;
        else if (pbase[p] !== undefined) o[p] = pbase[p];
      }
    } else if (pa && pb) {
      const props = new Set([...Object.keys(pa), ...Object.keys(pb)]);
      for (const p of props) {
        const va = pa[p]; const vb = pb[p];
        if (va === undefined) o[p] = t >= 0.5 ? vb : undefined;
        else if (vb === undefined) o[p] = t >= 0.5 ? va : undefined;
        else o[p] = interpolateValue(va, vb, t, 'linear');
        if (o[p] === undefined) delete o[p];
      }
    } else {
      const src = t >= 0.5 ? (pb || pa) : (pa || pb);
      Object.assign(o, src);
    }
    if (Object.keys(o).length) out[id] = o;
  }
  return out;
}

/** `pose` without the properties that `animated` sets (used to keep held values in sync with a state). */
export function subtractPose(pose, animated) {
  const out = {};
  for (const id of Object.keys(pose || {})) {
    const a = animated && animated[id];
    const o = {};
    for (const p of Object.keys(pose[id])) {
      if (a && a[p] !== undefined) continue;
      o[p] = pose[id][p];
    }
    if (Object.keys(o).length) out[id] = o;
  }
  return out;
}

/** Weighted average of poses (blend states). Weights are 0..100; a property missing from a pose gets no share. */
export function weightedPose(entries) {
  const acc = new Map();
  for (const { pose, weight } of entries) {
    const w = Math.max(0, num(weight, 0));
    if (!(w > 0) || !pose) continue;
    for (const id of Object.keys(pose)) {
      for (const p of Object.keys(pose[id])) {
        const v = pose[id][p];
        const key = `${id}\u0000${p}`;
        let e = acc.get(key);
        if (!e) { e = { id, p, w: 0, first: v }; acc.set(key, e); }
        if (typeof v === 'number' && typeof e.first === 'number') {
          e.sum = (e.sum || 0) + v * w;
        } else if (typeof v === 'string') {
          const c = parseColor(v);
          if (c) {
            if (!e.rgba) e.rgba = [0, 0, 0, 0];
            e.rgba[0] += c.r * c.a * w; e.rgba[1] += c.g * c.a * w; e.rgba[2] += c.b * c.a * w; e.rgba[3] += c.a * w;
          }
        }
        e.w += w;
      }
    }
  }
  const out = {};
  for (const e of acc.values()) {
    if (!(e.w > 0)) continue;
    let v;
    if (e.rgba) {
      const a = e.rgba[3] / e.w;
      const r = a > 0 ? e.rgba[0] / e.rgba[3] : 0;
      const g = a > 0 ? e.rgba[1] / e.rgba[3] : 0;
      const b = a > 0 ? e.rgba[2] / e.rgba[3] : 0;
      const h = (x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0');
      v = `#${h(r)}${h(g)}${h(b)}${h(a * 255)}`;
    } else if (typeof e.first === 'number') v = (e.sum || 0) / e.w;
    else v = e.first;
    if (!out[e.id]) out[e.id] = {};
    out[e.id][e.p] = v;
  }
  return out;
}

/**
 * Sequential (Rive-accurate) blend of poses. Rive applies each animation in a blend state directly to the
 * running value: `P ← P·(1 − w) + V·w`, one after the other, in animation order (see rive-runtime
 * `blend_state_instance.hpp::apply` and `mixKeyedDouble`). Weights are raw 0..1 mixes, NOT normalised: a 1D
 * blend of poses A (weight 1−t) and B (weight t) therefore settles at `t / (t + (1−t)²)` (0.667 at t = 0.5),
 * not at t — CLI-measured, a cubic-bezier fit was only an approximation of this. Because the runtime keeps
 * the previous frame's value, the pose converges to the fixed point of `P ← Σ wᵢ·Vᵢ·Π_{j>i}(1−wⱼ) + P·Π(1−wᵢ)`,
 * which is returned here directly (coefficients cᵢ = wᵢ·Π_{j>i}(1−wⱼ) / (1 − Π(1−wᵢ))).
 * With a single nonzero weight this is exactly that pose; weight 1 anywhere wipes out everything before it.
 */
export function sequentialPose(entries) {
  const use = [];
  for (const e of entries || []) {
    const w = Math.max(0, Math.min(1, num(e.weight, 0)));
    if (e.pose && w > 0) use.push({ pose: e.pose, w });
  }
  if (!use.length) return {};
  const n = use.length;
  const tail = new Array(n);
  let prod = 1;
  for (let i = n - 1; i >= 0; i -= 1) { tail[i] = prod; prod *= 1 - use[i].w; }
  const denom = 1 - prod;
  const nums = new Map(); // key -> { id, p, sum, mass }
  const cols = new Map(); // key -> { id, p, r, g, b, a, mass }
  for (let i = 0; i < n; i += 1) {
    const c = denom > 1e-9 ? (use[i].w * tail[i]) / denom : (i === n - 1 ? 1 : 0);
    if (!(c > 0)) continue;
    const pose = use[i].pose;
    for (const id of Object.keys(pose)) {
      for (const p of Object.keys(pose[id])) {
        const v = pose[id][p];
        const key = `${id}\u0000${p}`;
        if (typeof v === 'number') {
          let e = nums.get(key);
          if (!e) { e = { id, p, sum: 0, mass: 0 }; nums.set(key, e); }
          e.sum += v * c; e.mass += c;
        } else if (typeof v === 'string') {
          const col = parseColor(v);
          if (col) {
            let e = cols.get(key);
            if (!e) { e = { id, p, r: 0, g: 0, b: 0, a: 0, mass: 0 }; cols.set(key, e); }
            e.r += col.r * col.a * c; e.g += col.g * col.a * c; e.b += col.b * col.a * c; e.a += col.a * c; e.mass += c;
          }
        }
      }
    }
  }
  const out = {};
  const put = (id, p, v) => { if (!out[id]) out[id] = {}; out[id][p] = v; };
  for (const e of nums.values()) if (e.mass > 0) put(e.id, e.p, e.sum / e.mass);
  for (const e of cols.values()) {
    if (!(e.mass > 0)) continue;
    const a = e.a / e.mass;
    const r = e.a > 0 ? e.r / e.a : 0; const g = e.a > 0 ? e.g / e.a : 0; const b = e.a > 0 ? e.b / e.a : 0;
    const h = (x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0');
    put(e.id, e.p, `#${h(r)}${h(g)}${h(b)}${h(a * 255)}`);
  }
  return out;
}

/** Merge override maps; later sources win per property. */
export function mergeOverrides(...maps) {
  const out = {};
  for (const m of maps) {
    if (!m) continue;
    for (const id of Object.keys(m)) out[id] = { ...(out[id] || {}), ...m[id] };
  }
  return out;
}

export function clonePose(pose) { return mergeOverrides(pose); }

// ---------------------------------------------------------------------------------------------
// View models / converters
// ---------------------------------------------------------------------------------------------
export function defaultInstance(vm) {
  if (!vm) return null;
  const list = vm.instances || [];
  return list.find((i) => i.id === vm.defaultInstanceId) || list.find((i) => i.exports) || list[0] || null;
}
export function findVmProperty(doc, vmId, propertyId) {
  const vm = (doc.viewModels || []).find((v) => v.id === vmId);
  const prop = vm && (vm.properties || []).find((p) => p.id === propertyId);
  return prop ? { vm, prop } : null;
}
export function findVmInstance(doc, vmId, instanceId) {
  const vm = (doc.viewModels || []).find((v) => v.id === vmId);
  if (!vm) return null;
  return (vm.instances || []).find((i) => i.id === instanceId) || defaultInstance(vm);
}
/** Initial values of a view model instance (property defaults overridden by the instance's values). */
export function vmInitialValues(vm, instance) {
  const out = {};
  for (const p of vm.properties || []) out[p.id] = p.default !== undefined ? p.default : defaultForType(p.type);
  if (instance) for (const k of Object.keys(instance.values || {})) out[k] = instance.values[k];
  return out;
}
function defaultForType(type) {
  switch (type) {
    case 'number': return 0;
    case 'boolean': return false;
    case 'string': return '';
    case 'color': return '#ffffffff';
    case 'trigger': return 0;
    default: return null;
  }
}

/** Apply a data converter (docs/data.md "Converters"). Unknown / null converters return the value. */
export function applyConverter(doc, converterId, value) {
  if (!converterId) return value;
  const c = (doc.converters || []).find((x) => x.id === converterId);
  if (!c) return value;
  switch (c.type) {
    case 'negate':
      return !value;
    case 'rangeMapper': {
      // Semantics probed against the official Rive CLI 1.16.0 (rea/tools/probe-converter.mjs):
      //   clampLower -> clampUpper (input space) -> unit u -> modulo (only when outside 0..1:
      //   u -= floor(u), so u=2 -> 0, u=-1 -> 0, u=-0.25 -> 0.75; exact 0 and 1 are never
      //   wrapped) -> reverse (1 - u) -> easing on the unit (hold: any u > 0 -> 1) -> output.
      let v = Number(value);
      if (!Number.isFinite(v)) return Number(c.minOutput ?? 0);
      if (c.clampLower) v = Math.max(num(c.minInput, 0), v);
      if (c.clampUpper) v = Math.min(num(c.maxInput, 1), v);
      const span = num(c.maxInput, 1) - num(c.minInput, 0);
      let u = span === 0 ? 0 : (v - num(c.minInput, 0)) / span;
      if (c.modulo && (u < 0 || u > 1)) u -= Math.floor(u);
      if (c.reverse) u = 1 - u;
      // Easing (probed): hold -> any u > 0 is 1; cubic / elastic ease inside 0..1 and are the
      // identity outside (u=1.25 stays 1.25, u=-0.25 stays -0.25); cubicValue and scripted stay linear.
      const interp = c.interpolationType || 'linear';
      if (interp === 'hold') u = u > 0 ? 1 : 0;
      else if ((interp === 'cubic' || interp === 'elastic') && u >= 0 && u <= 1) u = easeFactor(u, interp, c.ease);
      return num(c.minOutput, 0) + u * (num(c.maxOutput, 1) - num(c.minOutput, 0));
    }
    case 'toNumber':
      if (typeof value === 'boolean') return value ? 1 : 0;
      if (typeof value === 'number') return value;
      { const n = parseFloat(String(value)); return Number.isFinite(n) ? n : 0; }
    case 'toString': {
      if (typeof value === 'string') return value;
      if (typeof value === 'boolean') return value ? 'true' : 'false';
      let n = Number(value) || 0;
      if (c.round) n = Number(n.toFixed(Math.max(0, Math.round(num(c.decimals, 0)))));
      let s = String(n);
      if (c.trailingZeros) s = s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
      return s;
    }
    case 'operationValue': {
      // Math ops probed against the official Rive CLI 1.16.0: booleans read as 0, non-finite
      // results (divide by 0, acos out of domain, log <= 0) pass through as-is; modulo is floor
      // mod; log is natural; atangent2 is atan2(input, value); round is half away from zero.
      const nv = typeof value === 'number' ? value : (typeof value === 'boolean' ? 0 : Number(value));
      const a = Number.isNaN(nv) || nv === undefined ? 0 : nv;
      const b = num(c.operationValue, 1);
      switch (c.operationType) {
        case 'add': return a + b;
        case 'subtract': return a - b;
        case 'multiply': return a * b;
        case 'divide': return a / b;
        case 'modulo': return ((a % b) + b) % b;
        case 'squareRoot': return Math.sqrt(a);
        case 'power': return Math.pow(a, b);
        case 'exp': return Math.exp(a);
        case 'log': return Math.log(a);
        case 'cosine': return Math.cos(a);
        case 'sine': return Math.sin(a);
        case 'tangent': return Math.tan(a);
        case 'acosine': return Math.acos(a);
        case 'asine': return Math.asin(a);
        case 'atangent': return Math.atan(a);
        case 'atangent2': return Math.atan2(a, b);
        case 'round': return a < 0 ? -Math.round(-a) : Math.round(a);
        case 'floor': return Math.floor(a);
        case 'ceil': return Math.ceil(a);
        default: return a;
      }
    }
    default:
      return value;
  }
}

/** Dynamic key of a view model property path (`vmId-propId`), the form used in RML DataBindContext.sourcePathIds. */
export function vmPath(vmId, propertyId) { return `${vmId}-${propertyId}`; }

/** State machine op -> RML opValue name. */
export function opName(op) { return MACHINE_OPS.includes(op) ? op : 'equal'; }

// ---------------------------------------------------------------------------------------------
// Runtime
// ---------------------------------------------------------------------------------------------
function makeRng(seed) {
  let a = (Number(seed) || 1) >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ANIM_KEYS = ['x', 'y', 'rotation'];
const cloneRt = (rt) => (rt ? { stateId: rt.stateId, time: rt.time, slots: { ...rt.slots } } : null);

/**
 * Create a runtime for a document's default state machine (or opts.machineId).
 * opts: { machineId?, viewModelId?, viewModelInstanceId?, vmValues?, inputs?, seed?, start?, maxEvents? }
 * `maxEvents` caps the runtime `events` list (default DEFAULT_MAX_EVENTS; the oldest entries are dropped
 * first; 0 means uncapped).
 */
export const DEFAULT_MAX_EVENTS = 1000;

export function createMachineRuntime(doc, opts = {}) {
  const machines = doc.stateMachines || [];
  const machine = (opts.machineId && machines.find((m) => m.id === opts.machineId))
    || machines.find((m) => m.isDefault) || machines[0] || null;
  const rng = makeRng(opts.seed);
  const events = [];
  const maxEvents = opts.maxEvents === undefined ? DEFAULT_MAX_EVENTS : Math.max(0, Math.floor(Number(opts.maxEvents) || 0));
  /** Append a runtime event; when `maxEvents` is reached the oldest entries are dropped. */
  function pushEvent(rec) {
    events.push(rec);
    if (maxEvents > 0 && events.length > maxEvents) events.splice(0, events.length - maxEvents);
  }
  const align = new Map();          // targetId -> { x, y } from ListenerAlignTarget
  let disposed = false;

  // --- view model value store -----------------------------------------------------------------
  const vms = new Map();            // vmId -> { instanceId, values, fired:Set }
  for (const vm of doc.viewModels || []) {
    let inst = null;
    if (vm.id === (opts.viewModelId || doc.artboard?.viewModelId) && opts.viewModelInstanceId) {
      inst = (vm.instances || []).find((i) => i.id === opts.viewModelInstanceId) || null;
    }
    if (!inst) inst = defaultInstance(vm);
    vms.set(vm.id, { instanceId: inst ? inst.id : null, values: vmInitialValues(vm, inst), fired: new Set(), used: new Set() });
  }
  for (const vmId of Object.keys(opts.vmValues || {})) {
    for (const pid of Object.keys(opts.vmValues[vmId])) rawVmSet(vmId, pid, opts.vmValues[vmId][pid]);
  }

  function vmProp(vmId, propId) { return findVmProperty(doc, vmId, propId); }
  function rawVmSet(vmId, propId, value) {
    const s = vms.get(vmId); if (!s) return;
    const found = vmProp(vmId, propId);
    const type = found ? found.prop.type : null;
    if (type === 'trigger') { s.fired.add(propId); s.values[propId] = 1; return; }
    if (type === 'boolean') value = !!value;
    else if (type === 'number') value = Number(value) || 0;
    else if (type === 'string') value = value == null ? '' : String(value);
    s.values[propId] = value;
  }
  function vmGet(vmId, propId) {
    const s = vms.get(vmId); if (!s) return undefined;
    return s.values[propId];
  }
  function vmSet(vmId, propId, value, o = {}) {
    rawVmSet(vmId, propId, value);
    const found = vmProp(vmId, propId);
    if (found && found.prop.type === 'trigger' && o.propagate !== false) fireListeners('viewModel', { vmId, propertyId: propId });
  }
  function vmFire(vmId, propId) { vmSet(vmId, propId, 1); }
  function vmFired(vmId, propId) { const s = vms.get(vmId); return !!(s && s.fired.has(propId)); }
  /** Switch the active view model instance: values are re-initialised from that instance. */
  function vmSetInstance(vmId, instanceId) {
    const vm = (doc.viewModels || []).find((v) => v.id === vmId || v.name === vmId);
    if (!vm) return false;
    const inst = (vm.instances || []).find((i) => i.id === instanceId || i.name === instanceId) || null;
    if (!inst) return false;
    vms.set(vm.id, { instanceId: inst.id, values: vmInitialValues(vm, inst), fired: new Set(), used: new Set() });
    return true;
  }

  // --- inputs (deprecated StateMachineBool/Number/Trigger) -----------------------------------
  const inputs = new Map();
  // `fired` lives until the end of the next step(); `used` records which layers already consumed a trigger
  // this frame (rive-runtime SMITrigger::m_usedLayers: a trigger can fire a transition only once per layer
  // per frame, so a zero-duration chain cannot bounce back through the same trigger).
  for (const inp of machine?.inputs || []) inputs.set(inp.id, { value: inp.type === 'number' ? num(inp.value, 0) : inp.type === 'bool' ? !!inp.value : 0, fired: false, used: new Set() });
  function findInput(idOrName) {
    if (!machine) return null;
    const list = machine.inputs || [];
    return list.find((i) => i.id === idOrName || i.name === idOrName) || null;
  }
  function setInput(idOrName, value) {
    const def = findInput(idOrName); if (!def) return;
    const s = inputs.get(def.id);
    if (def.type === 'trigger') { if (value !== false) s.fired = true; return; }
    if (def.type === 'bool') {
      if (value === 'toggle') s.value = !s.value; else s.value = !!value;
    } else s.value = Number(value) || 0;
  }
  function fireInput(idOrName) { setInput(idOrName, true); }
  function inputValue(id) { return inputs.get(id)?.value; }
  function inputFired(id) { return !!inputs.get(id)?.fired; }

  // --- states / layers ------------------------------------------------------------------------
  function layerList() { return machine?.layers || []; }
  function stateList(layer) { return layer.states || []; }
  function findState(layer, id) {
    if (!layer || !id) return null;
    if (layer.entry && layer.entry.id === id) return layer.entry;
    if (layer.any && layer.any.id === id) return layer.any;
    if (layer.exit && layer.exit.id === id) return layer.exit;
    return stateList(layer).find((s) => s.id === id) || null;
  }
  function animById(id) { return (doc.animations || []).find((a) => a.id === id) || null; }
  function animDurationMs(anim) { return anim ? (Math.max(1, num(anim.duration, 1)) / Math.max(1, num(anim.fps, 60))) * 1000 : 0; }
  function exitDurationMs(state) {
    if (!state) return 0;
    if (state.type === 'animation') return animDurationMs(animById(state.animationId));
    if (state.type === 'blend1d' || state.type === 'blendDirect') {
      const id = state.exitBlendAnimationId || state.animations?.[0]?.animationId;
      return animDurationMs(animById(id));
    }
    return 0;
  }

  /**
   * Runtime per layer. `stateId` is null when the layer reached Exit (or has no Entry transition).
   * `held` is the layer's persistent pose: properties left behind by earlier states that the current
   * state does not animate. A mixing frame also carries `base`, the pose the layer showed when the
   * transition fired (blend base for properties only the incoming state animates).
   */
  const layerRts = layerList().map((layer) => ({ layer, stateId: null, rt: null, mix: null, held: {} }));

  /** Authored (rest) value of a property named in a pose; the fallback blend base when nothing is held. */
  function restProp(id, prop) {
    const found = findObject(doc, id);
    if (!found) return undefined;
    const v = objectProp(found.obj, found.kind, prop);
    return typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' ? v : undefined;
  }

  function slotIds(state) {
    if (state.type === 'blend1d' || state.type === 'blendDirect') return (state.animations || []).map((a) => a.id);
    return ['main'];
  }
  /**
   * Create the runtime of a state that is being entered. Clips always start at time 0: the official
   * CLI 1.16.0 restarts a re-entered animation state from frame 0 both with `reset` absent and
   * `reset="true"`, in the same frame as the exit and after a delay (probed with
   * rea/tools/probe-reset.mjs). `reset` is kept in the model / RML for round-trip; in the runtime it
   * does not change clip timing (the Rive runtime's LayerStateFlags::Reset concerns AnimationReset
   * seeding for blend states, not the clip time).
   */
  function createRt(layerRt, state) {
    if (!state || state.type === 'exit' || state.type === 'entry' || state.type === 'any') return null;
    const slots = {};
    for (const sid of slotIds(state)) slots[sid] = 0;
    return { stateId: state.id, time: 0, slots };
  }

  function advanceRt(layerRt, state, rt, dt) {
    if (!rt) return;
    rt.time += dt;
    if (state.type === 'animation') {
      rt.slots.main += dt * num(state.speed, 1);
    } else if (state.type === 'blend1d' || state.type === 'blendDirect') {
      for (const sid of slotIds(state)) rt.slots[sid] += dt * num(state.speed, 1);
    }
  }

  function sampleAnim(anim, ms) {
    if (!anim) return {};
    const fps = num(anim.fps, 60);
    const frame = (ms / 1000) * fps;
    return sampleTimeline(anim, wrapTime(anim, frame));
  }

  function axisValue(src) {
    if (!src) return 0;
    let v = 0;
    if (src.kind === 'input') v = num(inputValue(src.inputId), 0);
    else v = num(vmGet(src.vmId, src.propertyId), 0);
    if (src.converterId) v = num(applyConverter(doc, src.converterId, v), 0);
    return v;
  }

  function statePose(state, rt) {
    if (!state || !rt) return {};
    if (state.type === 'animation') {
      return sampleAnim(animById(state.animationId), rt.slots.main || 0);
    }
    if (state.type === 'blend1d') {
      const list = [...(state.animations || [])].sort((a, b) => num(a.value, 0) - num(b.value, 0));
      if (!list.length) return {};
      const v = axisValue(state.source);
      let lo = list[0]; let hi = list[list.length - 1];
      let t = 0;
      if (list.length > 1) {
        if (v <= num(lo.value, 0)) hi = lo;
        else if (v >= num(hi.value, 0)) lo = hi;
        else {
          for (let i = 0; i < list.length - 1; i += 1) {
            const a = list[i]; const b = list[i + 1];
            if (v >= num(a.value, 0) && v <= num(b.value, 0)) {
              lo = a; hi = b;
              const span = num(b.value, 0) - num(a.value, 0);
              t = span === 0 ? 0 : (v - num(a.value, 0)) / span;
              break;
            }
          }
        }
      }
      const pa = sampleAnim(animById(lo.animationId), rt.slots[lo.id] || 0);
      if (hi === lo || t <= 0) return pa;
      const pb = sampleAnim(animById(hi.animationId), rt.slots[hi.id] || 0);
      // Rive applies the "from" animation with weight 1−t, then the "to" animation with weight t, straight
      // onto the running value — NOT a normalised lerp (see sequentialPose).
      return sequentialPose([{ pose: pa, weight: 1 - t }, { pose: pb, weight: t }]);
    }
    if (state.type === 'blendDirect') {
      // Direct blend: each animation gets mix = clamp(value / 100, 0, 1) and is applied in order.
      const entries = [];
      for (const ba of state.animations || []) {
        let raw;
        if (ba.source === 'input') raw = num(inputValue(ba.inputId), 0);
        else if (ba.source === 'vm') {
          raw = num(vmGet(ba.vmId, ba.propertyId), 0);
          if (ba.converterId) raw = num(applyConverter(doc, ba.converterId, raw), 0);
        } else raw = num(ba.mixValue, 100);
        const w = Math.max(0, Math.min(1, raw / 100));
        if (w > 0) entries.push({ pose: sampleAnim(animById(ba.animationId), rt.slots[ba.id] || 0), weight: w });
      }
      return sequentialPose(entries);
    }
    return {};
  }

  // --- conditions / transitions ---------------------------------------------------------------
  function conditionPass(c, layerId) {
    if (!c) return true;
    if (c.kind === 'input') {
      const def = findInput(c.inputId); if (!def) return false;
      const s = inputs.get(def.id); if (!s) return false;
      if (def.type === 'trigger') { const on = s.fired && !s.used.has(layerId); return c.op === 'notEqual' ? !on : on; }
      const target = c.value === undefined ? true : c.value;
      return compareOp(def.type === 'bool' ? !!s.value : Number(s.value), def.type === 'bool' ? !!target : Number(target), opName(c.op));
    }
    // view model condition
    const found = vmProp(c.vmId, c.propertyId); if (!found) return false;
    let left;
    if (found.prop.type === 'trigger') {
      const st = vms.get(c.vmId);
      left = !!((st && st.fired.has(c.propertyId)) && !(st && st.used.has(c.propertyId)));
    } else {
      left = vmGet(c.vmId, c.propertyId);
      if (c.converterId) left = applyConverter(doc, c.converterId, left);
      if (typeof left === 'string' && typeof c.value === 'number') { const n = parseFloat(left); left = Number.isFinite(n) ? n : 0; }
    }
    let right = c.value;
    if (found.prop.type === 'trigger' && right === undefined) right = true;
    return compareOp(left, right, opName(c.op));
  }
  const conditionsPass = (tr, layerId) => (tr.conditions || []).every((c) => conditionPass(c, layerId));
  /** Mark every trigger read by a fired transition as consumed for this layer this frame. */
  function markTriggersUsed(tr, layerId) {
    for (const c of tr.conditions || []) {
      if (!c || c.op === 'notEqual') continue;
      if (c.kind === 'input') { const s = inputs.get(findInput(c.inputId)?.id); if (s) s.used.add(layerId); }
      else if (c.vmId) { const st = vms.get(c.vmId); const f = vmProp(c.vmId, c.propertyId); if (st && f && f.prop.type === 'trigger') st.used.add(c.propertyId); }
    }
  }

  /** Freeze flag check: during a blend a layer ignores conditions until it finishes, unless enableEarlyExit. */
  function blendLocked(layerRt, tr) {
    const m = layerRt.mix;
    if (!m || m.elapsed >= m.duration) return false;
    return !(m.tr && m.tr.enableEarlyExit) && !(tr && tr.enableEarlyExit);
  }

  function transitionEligible(layerRt, fromState, tr, sourceTime, outDuration) {
    if (!tr || tr.disabled) return false;
    if (blendLocked(layerRt, tr)) return false;
    if (tr.enableExitTime) {
      const need = tr.exitTimeIsPercentage ? (num(tr.exitTime, 0) / 100) * outDuration : num(tr.exitTime, 0);
      if (sourceTime + 1e-6 < need) return false;
    }
    return conditionsPass(tr, layerRt.layer.id);
  }

  function pickTransition(layerRt, fromState, list, sourceTime, outDuration, random) {
    const eligible = (list || []).filter((tr) => transitionEligible(layerRt, fromState, tr, sourceTime, outDuration));
    if (!eligible.length) return null;
    if (!random || eligible.length === 1) return eligible[0];
    const total = eligible.reduce((s, t) => s + Math.max(0, num(t.randomWeight, 1)), 0);
    if (!(total > 0)) return eligible[0];
    let r = rng() * total;
    for (const t of eligible) { r -= Math.max(0, num(t.randomWeight, 1)); if (r <= 0) return t; }
    return eligible[eligible.length - 1];
  }

  function mixDurationMs(fromState, tr) {
    if (!fromState || fromState.type === 'entry' || fromState.type === 'any' || fromState.type === 'exit') return 0;
    const d = num(tr.duration, 0);
    if (d <= 0) return 0;
    return tr.durationIsPercentage ? (d / 100) * exitDurationMs(fromState) : d;
  }

  /** Find the next transition for this layer (own state transitions first, then AnyState transitions). */
  function nextTransition(layerRt) {
    const layer = layerRt.layer;
    const cur = findState(layer, layerRt.stateId);
    if (!cur || cur.type === 'exit') return null;
    if (cur.type === 'entry') {
      const tr = pickTransition(layerRt, cur, layer.entry?.transitions || [], 0, 0, false);
      return tr ? { from: cur, tr } : null;
    }
    const time = layerRt.rt ? layerRt.rt.time : 0;
    const dur = exitDurationMs(cur);
    // random=true picks among the eligible outgoing transitions by randomWeight (docs state-machines.md).
    const own = pickTransition(layerRt, cur, cur.transitions || [], time, dur, !!cur.random);
    if (own) return { from: cur, tr: own };
    const any = layer.any;
    if (any) {
      const tr = pickTransition(layerRt, any, any.transitions || [], time, dur, false);
      if (tr) return { from: any, tr };
    }
    return null;
  }

  function fireTransition(layerRt, fromState, tr) {
    const layer = layerRt.layer;
    const oldRt = fromState.type === 'entry' || fromState.type === 'any' ? null : layerRt.rt;
    const oldState = oldRt ? findState(layer, oldRt.stateId) : null;
    const dur = mixDurationMs(fromState, tr);
    const target = tr.to && tr.to === layer.exit?.id ? layer.exit : findState(layer, tr.to);
    // The layer's visible pose at the moment of the transition. Properties only the incoming state
    // animates blend from this pose (held value, or the document rest value when it holds nothing);
    // properties neither state animates keep it as their held value.
    const prePose = layerPose(layerRt);
    // events scheduled on the outgoing state / transition
    emitFireActions(fromState, 'atEnd');
    emitFireActions(tr, 'atEnd');
    if (!target || target.type === 'exit' || target.type === 'any' || target.type === 'entry') {
      layerRt.mix = null;
      layerRt.stateId = target ? target.id : null;
      layerRt.rt = null;
      commitHeld(layerRt, prePose);
      return 0;
    }
    layerRt.mix = dur > 0 ? { tr, elapsed: 0, duration: dur, oldRt: cloneRt(oldRt), oldState, paused: !!tr.pauseOnExit, base: clonePose(prePose) } : null;
    layerRt.stateId = target.id;
    layerRt.rt = createRt(layerRt, target);
    // zero-duration transitions switch instantly: the pre-transition pose minus what the new state
    // animates becomes the held pose. During a mix the held pose is finalised by finishMix().
    if (!(dur > 0)) commitHeld(layerRt, prePose);
    // order: outgoing state's atEnd events, the transition's atStart events, then the target state's atStart events
    emitFireActions(tr, 'atStart');
    emitFireActions(target, 'atStart');
    return dur;
  }

  function emitFireActions(owner, phase) {
    if (!owner || !Array.isArray(owner.actions)) return;
    for (const a of owner.actions) {
      if (a.type === 'fireEvent' && (a.occurs || 'atStart') === phase) {
        const ev = (doc.events || []).find((e) => e.id === a.eventId);
        pushEvent({ type: 'event', eventId: a.eventId, name: ev?.name || a.eventId });
      }
    }
  }

  /**
   * Replace the layer's held pose with `pose` minus every property the layer's current state animates.
   * Held values do not show up in the current state's pose; `layerPose` overlays them underneath it.
   */
  function commitHeld(layerRt, pose) {
    const cur = layerRt.rt ? statePose(findState(layerRt.layer, layerRt.stateId), layerRt.rt) : {};
    layerRt.held = subtractPose(pose || {}, cur);
  }

  /**
   * Finish the layer's transition mix: the pose the layer ends on (the outgoing pose at its final
   * time, overlaid on the mix base) becomes the held pose, minus what the incoming state animates.
   * Outgoing-only properties therefore freeze at the value the outgoing clip reached on the last
   * mixing frame (CLI-verified with rea/tools/probe-mix.mjs: the scene `anim` freezes x at 192).
   */
  function finishMix(layerRt) {
    const m = layerRt.mix;
    if (!m) return;
    layerRt.mix = null;
    const oldFinal = m.oldRt && m.oldState ? statePose(m.oldState, m.oldRt) : {};
    commitHeld(layerRt, mergeOverrides(m.base || {}, oldFinal));
  }

  function enterEntry(layerRt) {
    layerRt.stateId = layerRt.layer.entry?.id || null;
    layerRt.rt = null; layerRt.mix = null;
    // Entry transitions fire immediately at start (no mix; conditions are allowed).
    for (let i = 0; i < 8; i += 1) {
      const layer = layerRt.layer;
      const tr = pickTransition(layerRt, layer.entry, layer.entry?.transitions || [], 0, 0, false);
      if (!tr) break;
      markTriggersUsed(tr, layer.id);
      const target = tr.to === layer.exit?.id ? layer.exit : findState(layer, tr.to);
      if (!target || target.type === 'exit') { layerRt.stateId = layer.exit?.id || null; layerRt.rt = null; break; }
      layerRt.stateId = target.id;
      layerRt.rt = createRt(layerRt, target);
      emitFireActions(target, 'atStart');
      if (target.type === 'entry' || target.type === 'any') break;
      break;
    }
  }

  // --- public control -------------------------------------------------------------------------
  function reset() {
    for (const layerRt of layerRts) { layerRt.mix = null; layerRt.rt = null; layerRt.held = {}; }
    align.clear();
    events.length = 0;
    for (const s of vms.values()) { s.fired.clear(); s.used.clear(); }
    for (const s of inputs.values()) { s.fired = false; s.used.clear(); }
    for (const layerRt of layerRts) enterEntry(layerRt);
  }
  function start() { reset(); }
  start();

  function layerPose(layerRt) {
    const cur = layerRt.rt ? statePose(findState(layerRt.layer, layerRt.stateId), layerRt.rt) : {};
    const m = layerRt.mix;
    // not mixing: the state's own pose wins over the held values it does not animate
    if (!m) return mergeOverrides(layerRt.held, cur);
    if (m.elapsed >= m.duration) { finishMix(layerRt); return mergeOverrides(layerRt.held, cur); }
    const oldPose = m.oldRt && m.oldState ? statePose(m.oldState, m.oldRt) : {};
    const u = m.duration > 0 ? clamp01(m.elapsed / m.duration) : 1;
    const f = easeFactor(u, m.tr.interpolationType || 'linear', m.tr.ease);
    // base-aware mix: outgoing-only props keep advancing, incoming-only props blend from the layer's
    // pre-transition pose (or the document rest value), untouched props keep their held value.
    return mixPoses(oldPose, cur, f, m.base || {}, restProp);
  }

  /**
   * Fire eligible transitions for one layer (up to 8 zero-duration hops per frame).
   * `exitPass=false` is the START-of-frame search: the new state and the mix then receive this frame's
   * dt (CLI-verified: a toggle clicked before `--advance=4` is 4/9 through a 150 ms mix).
   * `exitPass=true` is the END-of-frame search: it only starts from an exit-time transition that this
   * frame's advance made eligible (the source clip's time crossed its exit time); the target state
   * starts at time 0 and receives no dt until the next frame. Zero-duration transitions chained from
   * that target (e.g. C -> B in rea/tools/probe-reset.mjs) resolve in the same frame.
   */
  function runTransitions(layerRt, exitPass) {
    for (let i = 0; i < 8; i += 1) {
      const next = nextTransition(layerRt);
      if (!next) break;
      if (exitPass && i === 0 && !next.tr.enableExitTime) break;
      markTriggersUsed(next.tr, layerRt.layer.id);
      const dur = fireTransition(layerRt, next.from, next.tr);
      if (dur > 0) break;
      if (!layerRt.rt) break;
    }
  }

  /** Advance the machine by dt milliseconds. Returns the state machine pose (no binds/joysticks). */
  function step(dtMs) {
    const dt = Math.max(0, Number(dtMs) || 0);
    for (const layerRt of layerRts) {
      // 1. Start-of-frame condition transitions.
      runTransitions(layerRt, false);
      // 2. Advance the active state, the mix and (while still mixing) the outgoing clip.
      const layer = layerRt.layer;
      const cur = layerRt.rt ? findState(layer, layerRt.stateId) : null;
      if (cur && layerRt.rt) advanceRt(layerRt, cur, layerRt.rt, dt);
      if (layerRt.mix) {
        layerRt.mix.elapsed += dt;
        // The outgoing clip keeps running while the layer mixes, but NOT on the frame the mix completes:
        // the pose it reached on the last mixing frame is what finishMix() freezes into the held pose.
        // (CLI-verified with rea/tools/probe-mix-exit.mjs for 150/180/200/240 ms mixes: a 200 ms mix
        // completes on its 13th frame with the outgoing clip still at its frame-12 pose, and an
        // exit-time transition of the incoming state fires in that same frame.)
        if (layerRt.mix.elapsed >= layerRt.mix.duration) finishMix(layerRt);
        else if (!layerRt.mix.paused && layerRt.mix.oldRt && layerRt.mix.oldState) advanceRt(layerRt, layerRt.mix.oldState, layerRt.mix.oldRt, dt);
      }
      // 3. End-of-frame exit-time transitions (see probe-reset: B leaves on the frame its clip time
      //    reaches the exit time, and the next state starts at time 0 in that same frame).
      runTransitions(layerRt, true);
    }
    // triggers are fire-once per layer: anything not consumed by this frame's transition search is gone
    for (const s of vms.values()) { s.fired.clear(); s.used.clear(); }
    for (const s of inputs.values()) { s.fired = false; s.used.clear(); }
    return statePoseNow();
  }

  function statePoseNow() {
    let pose = {};
    for (const layerRt of layerRts) pose = mergeOverrides(pose, layerPose(layerRt));
    return pose;
  }

  // --- listeners / pointer input --------------------------------------------------------------
  function isDescendantOrSelf(nodeId, ancestorId) {
    let cur = nodeId; let guard = 0;
    while (cur && guard < 200) {
      if (cur === ancestorId) return true;
      cur = doc.nodes[cur]?.parent || null; guard += 1;
    }
    return false;
  }
  function pointerTargetsNode(l, nodeId) {
    if (!l.targetId || l.targetId === 'artboard') return true;
    if (!nodeId) return false;
    return isDescendantOrSelf(nodeId, l.targetId);
  }
  function runAction(a, ev = {}) {
    if (!a) return;
    const pointerVal = (kind) => {
      switch (kind) {
        case 'pointerX': return num(ev.x, 0);
        case 'pointerY': return num(ev.y, 0);
        case 'pointerDeltaX': return num(ev.dx, 0);
        case 'pointerDeltaY': return num(ev.dy, 0);
        default: return undefined;
      }
    };
    switch (a.type) {
      case 'vmSet': {
        let v = a.value;
        if (a.inputValue && a.inputValue !== 'none') { const pv = pointerVal(a.inputValue); v = pv === undefined ? v : pv; }
        vmSet(a.vmId, a.propertyId, v);
        break;
      }
      case 'vmToggle': vmSet(a.vmId, a.propertyId, !vmGet(a.vmId, a.propertyId)); break;
      case 'vmFire': vmSet(a.vmId, a.propertyId, 1); break;
      case 'inputSet': setInput(a.inputId, a.value); break;
      case 'inputFire': setInput(a.inputId, true); break;
      case 'inputNumber': setInput(a.inputId, num(a.value, 0)); break;
      case 'alignTarget': doAlign(a, ev); break;
      case 'fireEvent': {
        const e = (doc.events || []).find((x) => x.id === a.eventId);
        pushEvent({ type: 'event', eventId: a.eventId, name: e?.name || a.eventId });
        break;
      }
      default: break;
    }
  }
  function doAlign(a, ev) {
    const target = doc.nodes[a.targetId]; if (!target) return;
    const parent = target.parent ? doc.nodes[target.parent] : null;
    // current target position = previous align override or authored
    const prev = align.get(target.id) || { x: num(target.x, 0), y: num(target.y, 0) };
    let lx = 0; let ly = 0;
    const p = parent ? { x: num(parent.x, 0), y: num(parent.y, 0) } : { x: 0, y: 0 };
    if (ev && ev.x != null) {
      const px = num(ev.x, 0); const py = num(ev.y, 0);
      if (parent) {
        // parent space approximation: undo parent translation and rotation (scale ignored)
        const dx = px - p.x; const dy = py - p.y; const r = num(parent.rotation, 0);
        lx = dx * Math.cos(r) + dy * Math.sin(r); ly = -dx * Math.sin(r) + dy * Math.cos(r);
      } else { lx = px; ly = py; }
    }
    let nx; let ny;
    if (a.preserveOffset !== false) {
      // delta in the target's parent space
      const dx = num(ev?.dx, 0); const dy = num(ev?.dy, 0); const r = parent ? num(parent.rotation, 0) : 0;
      const dlx = dx * Math.cos(r) + dy * Math.sin(r); const dly = -dx * Math.sin(r) + dy * Math.cos(r);
      nx = prev.x + dlx; ny = prev.y + dly;
    } else { nx = lx; ny = ly; }
    align.set(target.id, { x: nx, y: ny });
  }

  function fireListeners(type, ev = {}) {
    if (!machine) return;
    const fired = [];
    for (const l of machine.listeners || []) {
      if (disposed) break;
      if (l.enabled === false) continue;
      if ((l.type || l.listenerType) !== type) continue;
      if (type === 'viewModel') {
        if (l.vmId && l.vmId !== ev.vmId) continue;
        if (l.propertyId && l.propertyId !== ev.propertyId) continue;
      } else if (!pointerTargetsNode(l, ev.nodeId) && type !== 'event') continue;
      else if (type === 'event' && l.eventId && l.eventId !== ev.eventId) continue;
      fired.push(l.id);
      for (const a of l.actions || []) runAction(a, ev);
    }
    return fired;
  }

  /** Low-level: dispatch one listener type at the given node/artboard point. */
  function dispatch(type, ev = {}) {
    return fireListeners(type, ev);
  }

  // High-level pointer state machine: hover / press / drag / click derived from raw pointer events.
  const ptr = { hover: null, down: null, drag: null, last: null };
  function pointer(kind, ev = {}) {
    const nodeId = ev.nodeId || null;
    const x = num(ev.x, 0); const y = num(ev.y, 0);
    const last = ptr.last;
    const dx = last ? x - last.x : 0; const dy = last ? y - last.y : 0;
    const e = { ...ev, nodeId, x, y, dx, dy };
    let out = [];
    if (kind === 'move') {
      if (nodeId !== ptr.hover) {
        if (ptr.hover) fireListeners('exit', { ...e, nodeId: ptr.hover });
        ptr.hover = nodeId;
        if (nodeId) fireListeners('enter', e);
      }
      // nodeId is null over empty artboard space: artboard-level listeners (no target) still see it.
      fireListeners('move', e);
      if (ptr.down) {
        // drags follow the pointer that was pressed (pointer capture), even after it leaves the node
        const de = { ...e, nodeId: ptr.down.nodeId };
        if (!ptr.drag) {
          ptr.drag = { nodeId: ptr.down.nodeId, startX: ptr.down.x, startY: ptr.down.y };
          fireListeners('dragStart', de);
        }
        fireListeners('drag', de);
      }
    } else if (kind === 'down') {
      if (nodeId !== ptr.hover) {
        if (ptr.hover) fireListeners('exit', { ...e, nodeId: ptr.hover });
        ptr.hover = nodeId;
        if (nodeId) fireListeners('enter', e);
      }
      ptr.down = { nodeId, x, y };
      ptr.drag = null;
      fireListeners('down', e);
    } else if (kind === 'up') {
      if (ptr.drag) {
        fireListeners('dragEnd', { ...e, nodeId: ptr.down?.nodeId ?? nodeId });
        ptr.drag = null;
      }
      fireListeners('up', e);
      // A press and release on the same target (a shape, or empty artboard space) is a click.
      if (ptr.down && ptr.down.nodeId === nodeId) fireListeners('click', e);
      ptr.down = null;
    } else if (kind === 'leave') {
      if (ptr.drag) { fireListeners('dragEnd', { ...e, nodeId: ptr.down?.nodeId ?? null }); ptr.drag = null; }
      fireListeners('exit', { ...e, nodeId: ptr.hover });
      ptr.hover = null; ptr.down = null;
    } else if (kind === 'enter') {
      if (nodeId !== ptr.hover) {
        ptr.hover = nodeId;
        if (nodeId) fireListeners('enter', e);
      }
    } else if (kind === 'exit') {
      if (ptr.hover === nodeId || nodeId == null) { fireListeners('exit', { ...e, nodeId: ptr.hover || nodeId }); ptr.hover = null; }
    } else {
      out = fireListeners(kind, e) || [];
    }
    ptr.last = { x, y };
    return out;
  }

  // --- joysticks ------------------------------------------------------------------------------
  const joystickBindCache = new Map();
  function joystickOverrides() {
    let pose = {};
    for (const j of doc.joysticks || []) {
      let x = num(j.x, 0); let y = num(j.y, 0);
      // binds on the joystick itself (x / y outputs)
      for (const b of j.binds || []) {
        if (b.property !== 'x' && b.property !== 'y') continue;
        let v = num(vmGet(b.vmId, b.propertyId), 0);
        if (b.converterId) v = num(applyConverter(doc, b.converterId, v), 0);
        if (b.property === 'x') x = v; else y = v;
      }
      if (j.handleSourceId && doc.nodes[j.handleSourceId]) {
        const h = doc.nodes[j.handleSourceId];
        const hx = num(align.get(h.id)?.x ?? h.x, 0); const hy = num(align.get(h.id)?.y ?? h.y, 0);
        const w = Math.max(1e-6, num(j.width, 100)); const hgt = Math.max(1e-6, num(j.height, 100));
        const left = num(j.posX, 0) - num(j.originX, 0.5) * w; const top = num(j.posY, 0) - num(j.originY, 0.5) * hgt;
        x = Math.max(-1, Math.min(1, ((hx - left) / w) * 2 - 1));
        y = Math.max(-1, Math.min(1, ((hy - top) / hgt) * 2 - 1));
      }
      if (j.invertX) x = -x;
      if (j.invertY) y = -y;
      x = Math.max(-1, Math.min(1, x)); y = Math.max(-1, Math.min(1, y));
      joystickBindCache.set(j.id, { x, y });
      for (const [animId, val] of [[j.xId, x], [j.yId, y]]) {
        const anim = animById(animId); if (!anim) continue;
        const frame = ((val + 1) / 2) * Math.max(1, num(anim.duration, 1));
        pose = mergeOverrides(pose, sampleTimeline(anim, wrapTime(anim, frame)));
      }
    }
    return pose;
  }

  // --- data binds -----------------------------------------------------------------------------
  const boundObjects = [];
  function scanBinds() {
    boundObjects.length = 0;
    forEachObject(doc, (o) => {
      if (Array.isArray(o.obj.binds) && o.obj.binds.length) boundObjects.push(o);
    });
  }
  /** Bind a view model property (through its optional converter) to a value, or undefined when unresolvable. */
  function bindValue(b) {
    const found = vmProp(b.vmId, b.propertyId);
    if (!found) return undefined;
    let v = vmGet(b.vmId, b.propertyId);
    if (b.converterId) v = applyConverter(doc, b.converterId, v);
    return v === undefined || v === null ? undefined : v;
  }
  function bindOverrides() {
    let pose = {};
    for (const o of boundObjects) {
      for (const b of o.obj.binds || []) {
        const v = bindValue(b);
        if (v === undefined) continue;
        const prop = b.property;
        const key = o.kind === 'stop' && prop === 'position' ? 'position' : prop;
        if (!pose[o.id]) pose[o.id] = {};
        pose[o.id][key] = v;
      }
    }
    // The artboard background fill is not a node: its binds ({ property: 'fill' | 'colorValue', vmId,
    // propertyId, converterId? } on doc.artboard.binds) land under the reserved ARTBOARD_FILL_ID key, always
    // as `colorValue` (Rive property key 37 on the background SolidColor). The renderer reads it through
    // artboardFill(doc, overrides); the bind wins over doc.artboard.fill like any bind wins over a pose.
    for (const b of (doc.artboard && doc.artboard.binds) || []) {
      const v = bindValue(b);
      if (v === undefined) continue;
      if (!pose[ARTBOARD_FILL_ID]) pose[ARTBOARD_FILL_ID] = {};
      pose[ARTBOARD_FILL_ID].colorValue = v;
    }
    return pose;
  }

  /** Everything the renderer should overlay right now: layer poses + joysticks + align drags + data binds. */
  function getOverrides() {
    scanBinds();
    const alignPose = {};
    for (const [id, v] of align) alignPose[id] = { x: v.x, y: v.y };
    return mergeOverrides(statePoseNow(), joystickOverrides(), alignPose, bindOverrides());
  }

  function getState() {
    joystickOverrides(); // refresh the joystick axis cache so getState() is never stale after pointer moves
    return {
      machineId: machine?.id || null, machineName: machine?.name || null,
      layers: layerRts.map((lrt) => ({
        layerId: lrt.layer.id, name: lrt.layer.name, stateId: lrt.stateId,
        time: lrt.rt ? lrt.rt.time : 0,
        mixing: lrt.mix ? { transitionId: lrt.mix.tr.id || null, elapsed: lrt.mix.elapsed, duration: lrt.mix.duration, base: clonePose(lrt.mix.base || {}) } : null,
        held: clonePose(lrt.held),
      })),
      maxEvents,
      inputs: Object.fromEntries([...inputs.entries()].map(([id, s]) => [id, s.value])),
      viewModels: Object.fromEntries([...vms.entries()].map(([id, s]) => [id, { instanceId: s.instanceId, values: { ...s.values } }])),
      joysticks: Object.fromEntries(joystickBindCache),
    };
  }

  /** Reset and replay a pointer sequence without rendering (oracle tests). */
  function dispose() { disposed = true; }

  return {
    doc, machine, events,
    get running() { return !!machine; },
    start, reset, step, getOverrides, getState,
    setInput, fireInput, inputValue, inputFired,
    vmGet, vmSet, vmFire, vmFired, vmSetInstance,
    dispatch, pointer, fireListeners,
    joystickOverrides, bindOverrides, align,
    dispose,
  };
}

/** One-shot convenience: sample the machine's pose after advancing `ms` (used by oracle builders/tests). */
export function machinePoseAt(doc, actions = [], opts = {}) {
  const rt = createMachineRuntime(doc, opts);
  let total = 0;
  for (const a of actions) {
    if (a.advance != null) { rt.step(a.advance); total += a.advance; }
    else if (a.setInput) rt.setInput(a.setInput, a.value);
    else if (a.fireInput) rt.fireInput(a.fireInput);
    else if (a.vmSet) rt.vmSet(a.vmSet[0], a.vmSet[1], a.vmSet[2]);
    else if (a.vmFire) rt.vmFire(a.vmFire[0], a.vmFire[1]);
    else if (a.pointer) rt.pointer(a.pointer, a.ev || {});
  }
  void total;
  return { runtime: rt, overrides: rt.getOverrides() };
}
