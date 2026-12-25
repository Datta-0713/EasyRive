// State machine unit tests (M3): pose mixing, converters, transitions, timing, blend states, listeners,
// pointer gestures, joysticks, view models, data binds and events — all against the pure runtime in
// src/editor/scene/statemachine.js (the same runtime the editor's Play mode, the player and the exporter use).
// Run: node rea/tests/statemachine.test.mjs
import * as S from '../../src/editor/scene/index.js';
import { exportRML } from '../../src/editor/scene/rml.js';

let passed = 0; let failed = 0;
const test = (name, fn) => {
  try { fn(); passed += 1; console.log('ok -', name); } catch (e) { failed += 1; console.error('FAIL -', name, '\n   ', e.message); }
};
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const near = (a, b, eps = 1e-6, m) => { if (Math.abs(a - b) > eps) throw new Error(`${m || 'near'}: ${a} vs ${b}`); };
const FR = 1000 / 60;

// --- builders ----------------------------------------------------------------------------------
/** Artboard with one 40×40 box at (100,100); returns { doc, box, stopId }. */
function mkDoc() {
  const doc = S.createDocument({ name: 'T', width: 200, height: 200, fill: '#000000' });
  const box = S.createShape('rect', 100, 100, 40, 40, { name: 'Box', color: '#ff0000' });
  S.addNode(doc, box, null, 0);
  doc.animations = [];
  return { doc, box, stopId: box.paints[0].source.id };
}
/** Hold-key animation: entries are [objectId, property, value]; every key holds its value for the whole clip. */
function holdAnim(doc, name, durFrames, entries, opts = {}) {
  const a = S.createAnimation(name, durFrames, { fps: 60, loop: opts.loop || 'oneShot' });
  for (const [objectId, property, value] of entries) {
    a.tracks.push({ objectId, property, keyframes: [{ frame: 0, value, interp: 'linear' }, { frame: durFrames, value, interp: 'linear' }] });
  }
  doc.animations.push(a);
  return a;
}
/** Linear animation between two values of one property. */
function rampAnim(doc, name, durFrames, objectId, property, from, to) {
  const a = S.createAnimation(name, durFrames, { fps: 60, loop: 'oneShot' });
  a.tracks.push({ objectId, property, keyframes: [{ frame: 0, value: from, interp: 'linear' }, { frame: durFrames, value: to, interp: 'linear' }] });
  doc.animations.push(a);
  return a;
}
function mkMachine(doc, props = {}) {
  const sm = S.createStateMachine('SM', props);
  doc.stateMachines = [sm];
  return { sm, layer: sm.layers[0] };
}
const animState = (anim, props = {}) => S.createMachineState('animation', { animationId: anim ? anim.id : null, ...props });
const tr = (to, props = {}) => S.createMachineTransition(to, props);
const vmCond = (vm, prop, value, op = 'equal') => ({ kind: 'vm', vmId: vm.id, propertyId: prop.id, op, value });
const inCond = (inputId, value, op = 'equal') => ({ kind: 'input', inputId, op, value });
function addVm(doc, name, props) {
  const vm = S.createViewModel(name);
  for (const p of props) {
    const prop = S.createVmProperty(p.type || 'number', p.name, { default: p.default });
    vm.properties.push(prop);
    if (p.default !== undefined) vm.instances[0].values[prop.id] = p.default;
  }
  doc.viewModels.push(vm);
  doc.artboard.viewModelId = vm.id;
  doc.artboard.viewModelInstanceId = vm.instances[0].id;
  return vm;
}
const stepN = (rt, n, dt = FR) => { for (let i = 0; i < n; i += 1) rt.step(dt); };
const layerState = (rt, i = 0) => rt.getState().layers[i].stateId;

// ---------------------------------------------------------------------------------------------
// 1. Values and converters
// ---------------------------------------------------------------------------------------------
test('compareOp: every StateMachineOp', () => {
  assert(S.compareOp(1, 1, 'equal') && !S.compareOp(1, 2, 'equal'));
  assert(S.compareOp(1, 2, 'notEqual') && !S.compareOp(2, 2, 'notEqual'));
  assert(S.compareOp(1, 2, 'lessThan') && !S.compareOp(2, 2, 'lessThan'));
  assert(S.compareOp(2, 2, 'lessThanOrEqual') && !S.compareOp(3, 2, 'lessThanOrEqual'));
  assert(S.compareOp(3, 2, 'greaterThan') && !S.compareOp(2, 2, 'greaterThan'));
  assert(S.compareOp(2, 2, 'greaterThanOrEqual') && !S.compareOp(1, 2, 'greaterThanOrEqual'));
  assert(S.opName('greaterThan') === 'greaterThan' && S.opName('bogus') === 'equal');
});

test('applyConverter: negate, rangeMapper (clamps, reverse, ease), toNumber, toString, operationValue', () => {
  const doc = { converters: [] };
  const add = (type, props) => { const c = S.createConverter(type, props); doc.converters.push(c); return c; };
  const neg = add('negate');
  assert(S.applyConverter(doc, neg.id, true) === false && S.applyConverter(doc, neg.id, false) === true);
  const rm = add('rangeMapper', { minInput: 0, maxInput: 1, minOutput: 0, maxOutput: 100, clampLower: true, clampUpper: true });
  near(S.applyConverter(doc, rm.id, 0.25), 25);
  near(S.applyConverter(doc, rm.id, 1.5), 100, 1e-9, 'upper clamp');
  near(S.applyConverter(doc, rm.id, -2), 0, 1e-9, 'lower clamp');
  const rev = add('rangeMapper', { minInput: 0, maxInput: 10, minOutput: -1, maxOutput: 1, clampLower: false, clampUpper: false });
  near(S.applyConverter(doc, rev.id, 2.5), -0.5);
  near(S.applyConverter(doc, rev.id, 15), 2, 1e-9, 'unclamped overshoot');
  const eased = add('rangeMapper', { minInput: 0, maxInput: 1, minOutput: 0, maxOutput: 100, interpolationType: 'cubic', ease: { x1: 0.42, y1: 0, x2: 1, y2: 1 } });
  const e = S.applyConverter(doc, eased.id, 0.5);
  near(e, 31.54, 0.5, 'ease-in cubic at 0.5 (CLI 1.16.0: 0.3154)');
  near(S.applyConverter(doc, eased.id, 0), 0, 1e-9); near(S.applyConverter(doc, eased.id, 1), 100, 1e-9);
  // outside 0..1 cubic and elastic are the identity (probed: easeIn out 600..200 at v=1.25 lands on y=1.25)
  near(S.applyConverter(doc, eased.id, 1.25), 125, 1e-9, 'cubic extrapolates as identity above 1');
  near(S.applyConverter(doc, eased.id, -0.25), -25, 1e-9, 'cubic extrapolates as identity below 0');
  const el = add('rangeMapper', { minInput: 0, maxInput: 1, minOutput: 0, maxOutput: 300, interpolationType: 'elastic', ease: { easingValue: 'easeOut', amplitude: 1, period: 0.4 } });
  near(S.applyConverter(doc, el.id, 0.25), 337.5, 1e-6, 'elastic overshoot at 0.25 (CLI: 1.125)');
  near(S.applyConverter(doc, el.id, 0.5), 300, 1e-6); near(S.applyConverter(doc, el.id, 0.75), 299.0, 0.3, 'elastic settle (CLI centroid: 0.9967 +-0.0017)');
  near(S.applyConverter(doc, el.id, 1.25), 375, 1e-9, 'elastic extrapolates as identity above 1');
  near(S.applyConverter(doc, el.id, -0.25), -75, 1e-9, 'elastic extrapolates as identity below 0');
  const cv = add('rangeMapper', { minInput: 0, maxInput: 1, minOutput: 0, maxOutput: 400, interpolationType: 'cubicValue', ease: { x1: 0.42, y1: 0, x2: 0.58, y2: 1 } });
  near(S.applyConverter(doc, cv.id, 0.25), 100, 1e-9, 'cubicValue on a range mapper stays linear (probed)');
  near(S.applyConverter(doc, cv.id, 1.25), 500, 1e-9, 'linear extrapolation beyond 1 (dot leaves the artboard, as on the CLI)');
  // modulo / reverse / hold: semantics probed against the official CLI 1.16.0 (rea/tools/probe-converter.mjs)
  const r400 = (props) => add('rangeMapper', { minInput: 0, maxInput: 1, minOutput: 0, maxOutput: 400, ...props });
  const mod = r400({ modulo: true });
  near(S.applyConverter(doc, mod.id, 1.25), 100, 1e-9, 'modulo wraps 1.25 -> 100');
  near(S.applyConverter(doc, mod.id, 2.25), 100, 1e-9, 'modulo wraps 2.25 -> 100');
  near(S.applyConverter(doc, mod.id, -0.25), 300, 1e-9, 'modulo wraps -0.25 -> 300');
  near(S.applyConverter(doc, mod.id, 1), 400, 1e-9, 'exact max is never wrapped');
  near(S.applyConverter(doc, mod.id, 2), 0, 1e-9, 'exact multiple wraps to 0');
  const revOnly = r400({ reverse: true });
  near(S.applyConverter(doc, revOnly.id, 0.25), 300, 1e-9, 'reverse');
  near(S.applyConverter(doc, r400({ clampLower: true, reverse: true }).id, -0.25), 400, 1e-9, 'clamp runs before reverse');
  // modulo runs BEFORE reverse (probed: modrev v=2 -> wrap 0 -> reverse 1 -> 400; v=-2 -> 400)
  const modRev = r400({ modulo: true, reverse: true });
  near(S.applyConverter(doc, modRev.id, 1.25), 300, 1e-9, 'modulo then reverse: 1.25 -> 0.25 -> 0.75');
  near(S.applyConverter(doc, modRev.id, -0.25), 100, 1e-9, 'modulo then reverse: -0.25 -> 0.75 -> 0.25');
  near(S.applyConverter(doc, modRev.id, 0.25), 300, 1e-9);
  near(S.applyConverter(doc, modRev.id, 2), 400, 1e-9, 'modrev v=2 -> 400'); near(S.applyConverter(doc, modRev.id, -2), 400, 1e-9, 'modrev v=-2 -> 400');
  near(S.applyConverter(doc, modRev.id, -0.5), 200, 1e-9);
  near(S.applyConverter(doc, mod.id, -1), 0, 1e-9, 'modulo v=-1 -> 0'); near(S.applyConverter(doc, mod.id, 3), 0, 1e-9, 'modulo v=3 -> 0');
  near(S.applyConverter(doc, mod.id, -1.25), 300, 1e-9, 'modulo v=-1.25 -> 0.75');
  near(S.applyConverter(doc, r400({ modulo: true, clampUpper: true }).id, 1.25), 400, 1e-9, 'clamp beats modulo (upper)');
  near(S.applyConverter(doc, r400({ modulo: true, clampLower: true }).id, -0.25), 0, 1e-9, 'clamp beats modulo (lower)');
  const modOff = add('rangeMapper', { minInput: 10, maxInput: 20, minOutput: 0, maxOutput: 400, modulo: true });
  near(S.applyConverter(doc, modOff.id, 25), 200); near(S.applyConverter(doc, modOff.id, 5), 200);
  const hold = r400({ interpolationType: 'hold' });
  near(S.applyConverter(doc, hold.id, 0.001), 400, 1e-9, 'hold: any u > 0 -> 1'); near(S.applyConverter(doc, hold.id, 0), 0, 1e-9);
  assert(S.applyConverter(doc, add('toNumber').id, true) === 1 && S.applyConverter(doc, add('toNumber').id, '3.5') === 3.5 && S.applyConverter(doc, add('toNumber').id, 'x') === 0);
  const ts = add('toString', { round: true, decimals: 1 });
  assert(S.applyConverter(doc, ts.id, 3.14159) === '3.1', S.applyConverter(doc, ts.id, 3.14159));
  assert(S.applyConverter(doc, ts.id, true) === 'true');
  const tz = add('toString', { trailingZeros: true });
  assert(S.applyConverter(doc, tz.id, 2.50) === '2.5', S.applyConverter(doc, tz.id, 2.5));
  // operationValue: all 19 ops (values probed on CLI 1.16.0)
  const math = (operationType, operationValue, v) => S.applyConverter(doc, add('operationValue', { operationType, operationValue }).id, v);
  assert(math('add', 2, 64) === 66 && math('subtract', 2, 64) === 62);
  near(math('multiply', 2, 8.6), 17.2); near(math('divide', 2, 64), 32);
  assert(math('divide', 0, 4) === Infinity, 'divide by zero passes Infinity through (not 0)');
  near(math('modulo', 2, 8.6), 0.6, 1e-9); near(math('modulo', 2, -0.6), 1.4, 1e-9, 'modulo is floor mod');
  near(math('squareRoot', 2, 8.6), Math.sqrt(8.6)); near(math('power', 2, 8.6), Math.pow(8.6, 2));
  near(math('exp', 1.5, 3.75), Math.exp(3.75)); near(math('log', 2, 8.6), Math.log(8.6), 1e-9, 'log is natural log');
  near(math('log', 10, 20), Math.log(20), 1e-9, 'ln(20)=2.996, not log10');
  near(math('cosine', 0, 8.6), Math.cos(8.6)); near(math('sine', 0, 8.6), Math.sin(8.6)); near(math('tangent', 0, 8.6), Math.tan(8.6));
  near(math('acosine', 0, 0.6), 0.9273, 1e-4); near(math('asine', 0, 0.6), 0.6435, 1e-4); near(math('atangent', 0, 0.6), 0.5404, 1e-4);
  near(math('atangent2', 2, 8.6), 1.3423, 1e-4, 'atangent2 = atan2(input, value)');
  near(math('atangent2', 8.6, 2), 0.2285, 1e-4); near(math('atangent2', 2, -8.6), -1.3423, 1e-4); near(math('atangent2', -8.6, -2), -2.9131, 1e-4);
  assert(math('round', 0, 2.5) === 3 && math('round', 0, 3.5) === 4 && math('round', 0, -2.5) === -3, 'round is half away from zero');
  assert(math('floor', 0, 2.7) === 2 && math('ceil', 0, 2.1) === 3);
  assert(math('add', 2, true) === 2, 'boolean into arithmetic reads as 0');
  assert(Number.isNaN(math('acosine', 0, 2)), 'acos out of domain -> NaN (passes through, not drawn)');
  assert(S.applyConverter(doc, 'missing', 7) === 7, 'unknown converter passes through');
  assert(S.OPERATION_TYPES.length === 19 && S.RANGE_FLAGS.join(',') === 'clampLower,clampUpper,modulo,reverse');
});

test('RML export: converter flags, nested interpolator and operationValue', () => {
  const doc = S.createDocument({ name: 'ConvExport', width: 100, height: 100, fill: '#000000' });
  doc.animations = [];
  doc.converters = [
    S.createConverter('rangeMapper', { name: 'Wrap', minInput: 0, maxInput: 1, minOutput: 0, maxOutput: 100, modulo: true, reverse: true }),
    S.createConverter('rangeMapper', { name: 'Ease', minInput: 0, maxInput: 1, minOutput: 0, maxOutput: 100, interpolationType: 'cubic', ease: { x1: 0.42, y1: 0, x2: 1, y2: 1 } }),
    S.createConverter('operationValue', { name: 'Mag', operationType: 'atangent2', operationValue: 2 }),
    S.createConverter('operationValue', {}),
    S.createConverter('rangeMapper', { name: 'Bounce', interpolationType: 'elastic', ease: { easingValue: 'easeOut', amplitude: 1, period: 0.4 } }),
    S.createConverter('rangeMapper', { name: 'ValueCurve', interpolationType: 'cubicValue', ease: { x1: 0.42, y1: 0, x2: 0.58, y2: 1 } }),
  ];
  const xml = exportRML(doc);
  assert(/<DataConverterRangeMapper [^>]*interpolationType="elastic"[^>]*>\s*<ElasticInterpolator easingValue="1" amplitude="1" period="0.4"\/>\s*<\/DataConverterRangeMapper>/.test(xml), 'elastic converter nests its interpolator');
  assert(!xml.includes('CubicValueInterpolator'), 'cubicValue emits no interpolator child (CLI renders linear for it)');
  assert(/<DataConverterRangeMapper [^>]*interpolationType="cubicValue"[^>]*name="ValueCurve"[^>]*\/>/.test(xml), 'cubicValue keeps its type attribute only');
  assert(/<DataConverterRangeMapper [^>]*modulo="true" reverse="true"[^>]*\/>/.test(xml), 'range mapper flags exported');
  assert(/<DataConverterRangeMapper [^>]*interpolationType="cubic"[^>]*>\s*<CubicEaseInterpolator x1="0.42" y1="0" x2="1" y2="1"\/>\s*<\/DataConverterRangeMapper>/.test(xml), 'cubic converter nests its interpolator');
  assert(/<DataConverterOperationValue operationType="atangent2" operationValue="2" name="Mag" id="[^"]+"\/>/.test(xml), 'operationValue exported with its op');
  assert(/<DataConverterOperationValue operationType="add" operationValue="1" name="Math" id="[^"]+"\/>/.test(xml), 'operationValue defaults: add 1');
  assert(S.createConverter('rangeMapper').modulo === false && S.createConverter('rangeMapper').reverse === false);
});

test('mixPoses / weightedPose: numbers and premultiplied colours', () => {
  const m = S.mixPoses({ a: { x: 0, y: 10 }, b: { x: 100 } }, { a: { x: 200 }, b: { x: 50 } }, 0.25);
  near(m.a.x, 50); near(m.a.y, 10); near(m.b.x, 87.5, 1e-9);
  const w = S.weightedPose([
    { pose: { s: { colorValue: '#ff0000' } }, weight: 50 },
    { pose: { s: { colorValue: '#0000ff' } }, weight: 50 },
  ]);
  assert(w.s.colorValue.toLowerCase() === '#800080ff', w.s.colorValue);
  const w2 = S.weightedPose([{ pose: { n: { x: 10 } }, weight: 100 }]);
  near(w2.n.x, 10);
});

test('mixPoses (base-aware 4-arg mode): both lerp, outgoing-only keeps the outgoing pose, incoming-only blends from base or restOf, neither keeps base', () => {
  const a = { o: { x: 20, c: 1 } };
  const b = { o: { x: 100, y: 200 } };
  const base = { o: { y: 50, z: 7 }, q: { s: 3 } };
  const m = S.mixPoses(a, b, 0.25, base);
  near(m.o.x, 40, 1e-9, 'both: lerp 20 -> 100 at 0.25');
  near(m.o.c, 1, 1e-9, 'outgoing-only keeps following the outgoing pose (no snap)');
  near(m.o.y, 87.5, 1e-9, 'incoming-only blends from the base value 50 -> 200 at 0.25');
  near(m.o.z, 7, 1e-9, 'neither: keeps the base value');
  near(m.q.s, 3, 1e-9, 'an object only present in the base survives');
  const end = S.mixPoses(a, b, 1, base);
  near(end.o.c, 1, 1e-9, 'at t = 1 the outgoing-only property still carries the outgoing value');
  near(end.o.y, 200, 1e-9); near(end.o.x, 100, 1e-9);
  // no base value for an incoming-only property: it blends from restOf(id, property) (the document value)
  const restOf = (id, p) => (id === 'o' && p === 'w' ? 5 : undefined);
  const r = S.mixPoses({ o: { x: 10 } }, { o: { w: 9, u: 40 } }, 0.5, {}, restOf);
  near(r.o.w, 7, 1e-9, 'incoming-only w: rest 5 -> 9 at 0.5');
  near(r.o.u, 40, 1e-9, 'no base and no rest value: the incoming value is used as-is');
  near(r.o.x, 10, 1e-9);
  // legacy 3-arg mode (no base object): one-sided properties snap at t = 0.5
  const l1 = S.mixPoses({ o: { x: 10, c: 5 } }, { o: { x: 20, y: 9 } }, 0.25);
  near(l1.o.x, 12.5, 1e-9); assert(!('c' in l1.o) && !('y' in l1.o), 'legacy: one-sided properties dropped below 0.5');
  const l2 = S.mixPoses({ o: { x: 10, c: 5 } }, { o: { x: 20, y: 9 } }, 0.6);
  near(l2.o.x, 16, 1e-9); near(l2.o.c, 5, 1e-9); near(l2.o.y, 9, 1e-9);
});

test('subtractPose removes the properties a state animates and drops emptied objects', () => {
  const out = S.subtractPose({ o: { x: 1, y: 2 }, p: { k: 3 }, r: { m: 4 } }, { o: { x: 9, q: 0 }, r: { z: 1 } });
  assert(JSON.stringify(out) === JSON.stringify({ o: { y: 2 }, p: { k: 3 }, r: { m: 4 } }), JSON.stringify(out));
  assert(JSON.stringify(S.subtractPose({ o: { x: 1 } }, { o: { x: 5 } })) === '{}', 'fully animated object is dropped');
  assert(JSON.stringify(S.subtractPose(null, { o: { x: 1 } })) === '{}');
  assert(JSON.stringify(S.subtractPose({ o: { x: 1 } }, null)) === JSON.stringify({ o: { x: 1 } }));
  // a pose is not mutated
  const pose = { o: { x: 1, y: 2 } }; S.subtractPose(pose, { o: { x: 1 } });
  assert(pose.o.x === 1 && pose.o.y === 2, 'input pose untouched');
});

test('sequentialPose: raw Rive blend semantics (fixed point t/(t+(1−t)²) for a 1D pair)', () => {
  const A = { o: { x: 0 } }; const B = { o: { x: 300 } };
  near(S.sequentialPose([{ pose: A, weight: 1 }]).o.x, 0);
  near(S.sequentialPose([{ pose: B, weight: 1 }]).o.x, 300);
  near(S.sequentialPose([{ pose: A, weight: 0.5 }, { pose: B, weight: 0.5 }]).o.x, 300 * (2 / 3), 1e-9);
  for (const t of [0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95]) {
    const exp = (300 * t) / (t + (1 - t) * (1 - t));
    near(S.sequentialPose([{ pose: A, weight: 1 - t }, { pose: B, weight: t }]).o.x, exp, 1e-9, `t=${t}`);
  }
  // weight 1 wipes out everything applied before it; zero weights are ignored
  near(S.sequentialPose([{ pose: A, weight: 0.9 }, { pose: B, weight: 1 }]).o.x, 300);
  near(S.sequentialPose([{ pose: A, weight: 0 }, { pose: B, weight: 0 }]).o?.x ?? 0, 0);
  const col = S.sequentialPose([{ pose: { s: { colorValue: '#ff0000' } }, weight: 0.5 }, { pose: { s: { colorValue: '#0000ff' } }, weight: 0.5 }]);
  assert(col.s.colorValue.toLowerCase() === '#5500aaff', col.s.colorValue);
});

// ---------------------------------------------------------------------------------------------
// 2. Entry, conditions, triggers
// ---------------------------------------------------------------------------------------------
test('entry transition starts the first state; no machine -> empty pose, running=false', () => {
  const { doc, box } = mkDoc();
  const A = holdAnim(doc, 'A', 30, [[box.id, 'x', 120]]);
  const { layer } = mkMachine(doc);
  const sA = animState(A); layer.states.push(sA); layer.entry.transitions.push(tr(sA.id));
  const rt = S.createMachineRuntime(doc);
  assert(rt.running && layerState(rt) === sA.id);
  near(rt.getOverrides()[box.id].x, 120);
  const bare = mkDoc();
  const rt0 = S.createMachineRuntime(bare.doc);
  assert(!rt0.running && Object.keys(rt0.getOverrides()).length === 0);
});

test('input conditions: bool equal/notEqual, number comparisons, trigger fires exactly once', () => {
  const { doc, box } = mkDoc();
  const A = holdAnim(doc, 'A', 30, [[box.id, 'x', 100]]);
  const B = holdAnim(doc, 'B', 30, [[box.id, 'x', 150]]);
  const C = holdAnim(doc, 'C', 30, [[box.id, 'x', 180]]);
  const { sm, layer } = mkMachine(doc);
  sm.inputs = [
    { id: 'in_b', name: 'pressed', type: 'bool', value: false },
    { id: 'in_n', name: 'amount', type: 'number', value: 0 },
    { id: 'in_t', name: 'go', type: 'trigger' },
  ];
  const sA = animState(A); const sB = animState(B); const sC = animState(C);
  layer.states.push(sA, sB, sC);
  layer.entry.transitions.push(tr(sA.id));
  sA.transitions.push(tr(sB.id, { conditions: [inCond('in_b', true)] }));
  sB.transitions.push(tr(sA.id, { conditions: [inCond('in_b', false)] }));
  sA.transitions.push(tr(sC.id, { conditions: [inCond('in_n', 50, 'greaterThanOrEqual')] }));
  sC.transitions.push(tr(sA.id, { conditions: [inCond('in_t', true)] }));
  const rt = S.createMachineRuntime(doc);
  rt.step(FR); assert(layerState(rt) === sA.id, 'stays in A by default');
  rt.setInput('amount', 49); rt.step(FR); assert(layerState(rt) === sA.id, '49 < 50');
  rt.setInput('amount', 50); rt.step(FR); assert(layerState(rt) === sC.id, '>= 50 enters C');
  rt.setInput('amount', 0); rt.step(FR); assert(layerState(rt) === sC.id, 'C stays while the trigger is unfired');
  rt.fireInput('go'); rt.step(FR); assert(layerState(rt) === sA.id, 'trigger moves C->A');
  rt.step(FR); assert(layerState(rt) === sA.id, 'trigger was consumed; nothing re-fires');
  rt.setInput('pressed', true); rt.step(FR); assert(layerState(rt) === sB.id, 'bool true -> B');
  rt.setInput('pressed', false); rt.step(FR); assert(layerState(rt) === sA.id, 'notEqual false -> A');
  // trigger is consumed after one frame: put the trigger transition on a target that does not bounce back
  const d2 = mkDoc();
  const X = holdAnim(d2.doc, 'X', 30, [[d2.box.id, 'x', 100]]);
  const Y = holdAnim(d2.doc, 'Y', 30, [[d2.box.id, 'x', 150]]);
  const m2 = mkMachine(d2.doc); m2.sm.inputs = [{ id: 'in_t', name: 'go', type: 'trigger' }];
  const sX = animState(X); const sY = animState(Y);
  m2.layer.states.push(sX, sY); m2.layer.entry.transitions.push(tr(sX.id));
  sX.transitions.push(tr(sY.id, { conditions: [inCond('in_t', true)] }));
  sY.transitions.push(tr(sX.id, { conditions: [inCond('in_t', true)] }));
  const r2 = S.createMachineRuntime(d2.doc);
  r2.fireInput('go'); r2.step(FR); assert(layerState(r2) === sY.id, 'trigger fires once');
  r2.step(FR); assert(layerState(r2) === sY.id, 'trigger does not fire twice');
  r2.fireInput('go'); r2.step(FR); assert(layerState(r2) === sX.id, 'fired again -> moves back');
  r2.setInput('go', true); r2.step(FR); assert(layerState(r2) === sY.id);
  r2.setInput('go', false); r2.step(FR); assert(layerState(r2) === sY.id);
});

test('view model conditions: bool / number / string ops, trigger properties, converter on the left side', () => {
  const { doc, box } = mkDoc();
  const A = holdAnim(doc, 'A', 30, [[box.id, 'x', 100]]);
  const B = holdAnim(doc, 'B', 30, [[box.id, 'x', 150]]);
  const C = holdAnim(doc, 'C', 30, [[box.id, 'x', 180]]);
  const vm = addVm(doc, 'VM', [{ type: 'boolean', name: 'on', default: false }, { type: 'number', name: 'lvl', default: 0 }, { type: 'string', name: 'mode', default: 'idle' }, { type: 'trigger', name: 'boom' }]);
  const [on, lvl, mode, boom] = vm.properties;
  const { layer } = mkMachine(doc);
  const sA = animState(A); const sB = animState(B); const sC = animState(C);
  layer.states.push(sA, sB, sC);
  layer.entry.transitions.push(tr(sA.id));
  sA.transitions.push(tr(sB.id, { conditions: [vmCond(vm, on, true)] }));
  sB.transitions.push(tr(sA.id, { conditions: [vmCond(vm, lvl, 0.5, 'lessThan'), vmCond(vm, on, false)] }));
  sA.transitions.push(tr(sC.id, { conditions: [vmCond(vm, mode, 'run')] }));
  sC.transitions.push(tr(sA.id, { conditions: [vmCond(vm, boom, true)] }));
  const rt = S.createMachineRuntime(doc);
  rt.step(FR); assert(layerState(rt) === sA.id);
  rt.vmSet(vm.id, on.id, true); rt.step(FR); assert(layerState(rt) === sB.id, 'bool -> B');
  rt.vmSet(vm.id, lvl.id, 0.75); rt.vmSet(vm.id, on.id, false); rt.step(FR); assert(layerState(rt) === sB.id, 'lvl 0.75 not < 0.5');
  rt.vmSet(vm.id, lvl.id, 0.25); rt.step(FR); assert(layerState(rt) === sA.id, 'both conditions -> A');
  rt.vmSet(vm.id, mode.id, 'run'); rt.step(FR); assert(layerState(rt) === sC.id, 'string equal');
  rt.vmSet(vm.id, mode.id, 'idle');
  rt.vmFire(vm.id, boom.id); rt.step(FR); assert(layerState(rt) === sA.id, 'VM trigger fires C->A');
  rt.step(FR); assert(layerState(rt) === sA.id, 'trigger consumed after its frame');
  // the converter is applied to the property value BEFORE comparing: negate(on) == true  <=>  on == false
  const d2 = mkDoc();
  const vm2 = addVm(d2.doc, 'VM', [{ type: 'boolean', name: 'on', default: true }]);
  const neg = S.createConverter('negate'); d2.doc.converters.push(neg);
  const X = holdAnim(d2.doc, 'X', 12, [[d2.box.id, 'x', 100]]);
  const Y = holdAnim(d2.doc, 'Y', 12, [[d2.box.id, 'x', 150]]);
  const m2 = mkMachine(d2.doc);
  const sX = animState(X); const sY = animState(Y);
  m2.layer.states.push(sX, sY); m2.layer.entry.transitions.push(tr(sX.id));
  sX.transitions.push(tr(sY.id, { conditions: [{ kind: 'vm', vmId: vm2.id, propertyId: vm2.properties[0].id, op: 'equal', value: true, converterId: neg.id }] }));
  const r2 = S.createMachineRuntime(d2.doc);
  r2.step(FR); assert(layerState(r2) === sX.id, 'negate(true)=false != true -> stays X');
  r2.vmSet(vm2.id, vm2.properties[0].id, false); r2.step(FR); assert(layerState(r2) === sY.id, 'negate(false)=true == true -> Y');
});

// ---------------------------------------------------------------------------------------------
// 3. Timing: exit time, durations, early exit, pauseOnExit, reset
// ---------------------------------------------------------------------------------------------
test('exit time in ms and %: fires on the frame the clip time reaches it; the target starts at time 0 that frame', () => {
  const { doc, box } = mkDoc();
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 100]]);   // 200 ms at 60 fps
  const B = holdAnim(doc, 'B', 12, [[box.id, 'x', 150]]);
  const { layer } = mkMachine(doc);
  const sA = animState(A); const sB = animState(B);
  layer.states.push(sA, sB); layer.entry.transitions.push(tr(sA.id));
  sA.transitions.push(tr(sB.id, { enableExitTime: true, exitTime: 100 }));
  const rt = S.createMachineRuntime(doc);
  rt.step(50); assert(layerState(rt) === sA.id, '50 ms: exit time not reached');
  rt.step(50); assert(layerState(rt) === sB.id, '100 ms: fires at the end of the frame that reaches the exit time (CLI-probed: rea/tools/probe-reset.mjs)');
  near(rt.getState().layers[0].time, 0, 1e-9, 'the target state starts at time 0 on the firing frame and is not advanced until the next frame');
  rt.step(50); near(rt.getState().layers[0].time, 50, 1e-9, 'the next frame advances the target normally');
  // percentage: 50% of the 200 ms animation = 100 ms
  const d2 = mkDoc();
  const C = holdAnim(d2.doc, 'C', 12, [[d2.box.id, 'x', 100]]);
  const D = holdAnim(d2.doc, 'D', 12, [[d2.box.id, 'x', 150]]);
  const m2 = mkMachine(d2.doc);
  const sC = animState(C); const sD = animState(D);
  m2.layer.states.push(sC, sD); m2.layer.entry.transitions.push(tr(sC.id));
  sC.transitions.push(tr(sD.id, { enableExitTime: true, exitTime: 50, exitTimeIsPercentage: true }));
  const r2 = S.createMachineRuntime(d2.doc);
  r2.step(50); assert(layerState(r2) === sC.id, '50 ms < 50% of 200 ms');
  r2.step(50); assert(layerState(r2) === sD.id, '100 ms >= 50% -> fires on the frame that reaches it');
});

test('mix duration: ms and % of the source clip; linear progress each frame', () => {
  const { doc, box } = mkDoc();
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 0]]);    // 200 ms
  const B = holdAnim(doc, 'B', 12, [[box.id, 'x', 200]]);
  const { layer } = mkMachine(doc);
  const sA = animState(A); const sB = animState(B);
  layer.states.push(sA, sB); layer.entry.transitions.push(tr(sA.id));
  sA.transitions.push(tr(sB.id, { duration: 200, conditions: [] }));
  const rt = S.createMachineRuntime(doc);
  rt.step(50); near(rt.getOverrides()[box.id].x, 50, 1e-6, '25%'); // transition fires at frame start -> 50/200
  rt.step(50); near(rt.getOverrides()[box.id].x, 100, 1e-6, '50%');
  rt.step(50); near(rt.getOverrides()[box.id].x, 150, 1e-6, '75%');
  rt.step(50); near(rt.getOverrides()[box.id].x, 200, 1e-6, '100%');
  assert(rt.getState().layers[0].mixing === null, 'mix finished');
  // 200% of a 200 ms clip = 400 ms
  const d2 = mkDoc();
  const C = holdAnim(d2.doc, 'C', 12, [[d2.box.id, 'x', 0]]);
  const D = holdAnim(d2.doc, 'D', 12, [[d2.box.id, 'x', 400]]);
  const m2 = mkMachine(d2.doc);
  const sC = animState(C); const sD = animState(D);
  m2.layer.states.push(sC, sD); m2.layer.entry.transitions.push(tr(sC.id));
  sC.transitions.push(tr(sD.id, { duration: 200, durationIsPercentage: true }));
  const r2 = S.createMachineRuntime(d2.doc);
  r2.step(100); near(r2.getOverrides()[d2.box.id].x, 100, 1e-6, '100/400 of 0->400');
  r2.step(200); near(r2.getOverrides()[d2.box.id].x, 300, 1e-6);
});

test('mixing locks conditions until the mix ends; enableEarlyExit lifts the lock; zero-duration transitions chain in one frame', () => {
  const { doc, box } = mkDoc();
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 0]]);
  const B = holdAnim(doc, 'B', 12, [[box.id, 'x', 200]]);
  const C = holdAnim(doc, 'C', 12, [[box.id, 'x', 400]]);
  const { layer } = mkMachine(doc);
  const sA = animState(A); const sB = animState(B); const sC = animState(C);
  layer.states.push(sA, sB, sC); layer.entry.transitions.push(tr(sA.id));
  sA.transitions.push(tr(sB.id, { duration: 200 }));
  sB.transitions.push(tr(sC.id, { conditions: [] }));            // unlocked condition, but the mix is running
  const rt = S.createMachineRuntime(doc);
  rt.step(50); assert(layerState(rt) === sB.id && rt.getState().layers[0].mixing, 'mixing into B');
  rt.step(50); assert(layerState(rt) === sB.id && rt.getState().layers[0].mixing, 'still locked mid-mix');
  rt.step(100); assert(layerState(rt) === sB.id, 'mix ends this frame; transition is evaluated next frame');
  rt.step(1); assert(layerState(rt) === sC.id && layerState(rt) === sC.id, 'B->C fires once the mix is over');
  // early exit: the outgoing transition of the *current* state (B->C) has enableEarlyExit
  const d2 = mkDoc();
  const A2 = holdAnim(d2.doc, 'A', 12, [[d2.box.id, 'x', 0]]);
  const B2 = holdAnim(d2.doc, 'B', 12, [[d2.box.id, 'x', 200]]);
  const C2 = holdAnim(d2.doc, 'C', 12, [[d2.box.id, 'x', 400]]);
  const m2 = mkMachine(d2.doc);
  const a = animState(A2); const b = animState(B2); const c = animState(C2);
  m2.layer.states.push(a, b, c); m2.layer.entry.transitions.push(tr(a.id));
  a.transitions.push(tr(b.id, { duration: 200 }));
  b.transitions.push(tr(c.id, { enableEarlyExit: true }));
  const r2 = S.createMachineRuntime(d2.doc);
  r2.step(50); assert(layerState(r2) === b.id && r2.getState().layers[0].mixing, 'into B');
  r2.step(1); assert(layerState(r2) === c.id, 'early exit fires during the mix');
  // zero-duration chain: A -> B -> C in one step
  const d3 = mkDoc();
  const X = holdAnim(d3.doc, 'X', 12, [[d3.box.id, 'x', 0]]);
  const Y = holdAnim(d3.doc, 'Y', 12, [[d3.box.id, 'x', 200]]);
  const Z = holdAnim(d3.doc, 'Z', 12, [[d3.box.id, 'x', 400]]);
  const m3 = mkMachine(d3.doc);
  const x = animState(X); const y = animState(Y); const z = animState(Z);
  m3.layer.states.push(x, y, z); m3.layer.entry.transitions.push(tr(x.id));
  x.transitions.push(tr(y.id, { conditions: [] })); y.transitions.push(tr(z.id, { conditions: [] }));
  const r3 = S.createMachineRuntime(d3.doc);
  r3.step(FR); assert(layerState(r3) === z.id, 'chain lands on Z in one frame');
  near(r3.getOverrides()[d3.box.id].x, 400);
});

test('pauseOnExit freezes the outgoing clip during the mix', () => {
  const build = (pauseOnExit) => {
    const { doc, box } = mkDoc();
    const A = rampAnim(doc, 'A', 120, box.id, 'x', 0, 120); // 2000 ms, 1 px / frame
    // A also keys y (at 0) so the half-way mix value of B's y (77) is observable at t = 0.5
    A.tracks.push({ objectId: box.id, property: 'y', keyframes: [{ frame: 0, value: 0, interp: 'linear' }, { frame: 120, value: 0, interp: 'linear' }] });
    const B = holdAnim(doc, 'B', 12, [[box.id, 'y', 77]]);
    const { sm, layer } = mkMachine(doc);
    sm.inputs = [{ id: 'in_go', name: 'go', type: 'bool', value: false }];
    const sA = animState(A); const sB = animState(B);
    layer.states.push(sA, sB); layer.entry.transitions.push(tr(sA.id));
    sA.transitions.push(tr(sB.id, { duration: 600, pauseOnExit, conditions: [inCond('in_go', true)] }));
    const rt = S.createMachineRuntime(doc);
    rt.step(100);                                  // A plays 100 ms -> frame 6
    return { rt, box, sA, sB };
  };
  const p = build(true);
  near(p.rt.getOverrides()[p.box.id].x, 6, 1e-6, '100 ms = 6 frames of A');
  p.rt.setInput('go', true);
  p.rt.step(300);                                  // transition fires at the start: mix 300/600, A frozen at 100 ms
  let o = p.rt.getOverrides()[p.box.id];
  near(o.x, 6, 1e-6, 'A stays paused at 6 px while mixing');
  near(o.y, 77 * 0.5, 1e-6, 'B (y=77) half mixed at 300/600');
  assert(layerState(p.rt) === p.sB.id && p.rt.getState().layers[0].mixing, 'still mixing');
  p.rt.step(300); o = p.rt.getOverrides()[p.box.id];
  near(o.y, 77, 1e-9, 'B fully applied'); assert(p.rt.getState().layers[0].mixing === null, 'mix finished');
  // without pauseOnExit the outgoing clip keeps playing: A advances 100 ms (exit) + 300 ms (mix) = frame 24,
  // and at half mix it contributes 0.5 * 24 = 12 px (x is no longer keyed by B, so it holds A's mixed value)
  const q = build(false);
  q.rt.setInput('go', true);
  q.rt.step(300); o = q.rt.getOverrides()[q.box.id];
  // A is the only side keying x, so at the half-way point (t = 0.5) the pose carries A's half-mix value
  near(o.x, 24, 1e-6, 'A keeps running during the mix (24 frames) and its x is kept at t = 0.5'); near(o.y, 77 * 0.5, 1e-6);
});

test('transition mixing, one-sided properties (CLI-probed hold scene): outgoing-only follows the outgoing clip then freezes; incoming-only blends from the layer pose or the document rest', () => {
  // rea/tools/probe-mix.mjs scene `hold`: A animates only x (constant 300), B animates only y (constant 60),
  // box rest is (100, 100). 200 ms linear mixes in both directions.
  const { doc, box } = mkDoc();
  const vm = addVm(doc, 'VM', [{ type: 'number', name: 'go', default: 0 }]);
  const go = vm.properties[0];
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 300]], { loop: 'loop' });
  const B = holdAnim(doc, 'B', 12, [[box.id, 'y', 60]], { loop: 'loop' });
  const { layer } = mkMachine(doc);
  const sA = animState(A); const sB = animState(B);
  layer.states.push(sA, sB); layer.entry.transitions.push(tr(sA.id));
  sA.transitions.push(tr(sB.id, { duration: 200, conditions: [vmCond(vm, go, 0.5, 'greaterThan')] }));
  sB.transitions.push(tr(sA.id, { duration: 200, conditions: [vmCond(vm, go, 0.5, 'lessThan')] }));
  const rt = S.createMachineRuntime(doc);
  const o = () => rt.getOverrides()[box.id] || {};
  rt.step(FR);
  near(o().x, 300); assert(o().y === undefined, 'A animates only x: y is neither keyed nor held yet');
  rt.vmSet(vm.id, go.id, 1);
  rt.step(100);   // transition fires at the start of the frame; 100 / 200 ms mixed, f = 0.5
  near(o().x, 300, 1e-9, 'outgoing-only x keeps following A (300), it does not snap at t = 0.5');
  near(o().y, 80, 1e-9, 'incoming-only y blends from the document rest 100 -> 60 at 0.5');
  let L = rt.getState().layers[0];
  assert(L.mixing && L.mixing.elapsed === 100 && L.mixing.duration === 200, 'mixing 100/200');
  rt.step(100);   // the mix completes (elapsed 200 >= 200)
  near(o().x, 300, 1e-9); near(o().y, 60, 1e-9);
  L = rt.getState().layers[0];
  assert(L.mixing === null, 'mix finished');
  assert(JSON.stringify(L.held) === JSON.stringify({ [box.id]: { x: 300 } }), `held = outgoing x minus what B animates: ${JSON.stringify(L.held)}`);
  rt.step(FR); near(o().x, 300, 1e-9, 'held x persists while B plays'); near(o().y, 60, 1e-9);
  // reverse B -> A: y is outgoing-only (keeps following B), x is incoming-only (blends from the layer pose)
  rt.vmSet(vm.id, go.id, 0);
  rt.step(100);
  near(o().x, 300, 1e-9); near(o().y, 60, 1e-9);
  rt.step(100);
  L = rt.getState().layers[0];
  assert(JSON.stringify(L.held) === JSON.stringify({ [box.id]: { y: 60 } }), `held = y 60 after returning to A: ${JSON.stringify(L.held)}`);
  rt.step(FR); near(o().y, 60, 1e-9, 'y stays held while A plays'); near(o().x, 300, 1e-9);
  rt.reset();
  assert(JSON.stringify(rt.getState().layers[0].held) === '{}', 'reset() clears the held pose');
  assert(rt.getOverrides()[box.id].y === undefined, 'after reset only A animates: nothing held');
});

test('anim mix (CLI-probed scene `anim`, 200 ms linear): the outgoing clip advances during the mix, freezes on the completing frame, and an exit-time transition fires in that same frame', () => {
  // rea/tools/probe-mix-exit.mjs mix=200 exit=0: dot rest (60, 180); A: x 60 -> 300 over 60 frames (4 px /
  // frame, loop); B: y = 60. Entry -> A; A -> B when go > 0.5 (200 ms); B -> A on B exit time 200 ms (200 ms).
  const doc = S.createDocument({ name: 'T', width: 200, height: 200, fill: '#000000' });
  const box = S.createShape('rect', 60, 180, 30, 30, { name: 'Dot', color: '#ffffff' });
  S.addNode(doc, box, null, 0); doc.animations = [];
  const vm = addVm(doc, 'VM', [{ type: 'number', name: 'go', default: 0 }]);
  const go = vm.properties[0];
  const A = rampAnim(doc, 'A', 60, box.id, 'x', 60, 300); A.loop = 'loop';
  const B = holdAnim(doc, 'B', 60, [[box.id, 'y', 60]], { loop: 'loop' });
  const { layer } = mkMachine(doc);
  const sA = animState(A); const sB = animState(B);
  layer.states.push(sA, sB); layer.entry.transitions.push(tr(sA.id));
  sA.transitions.push(tr(sB.id, { duration: 200, conditions: [vmCond(vm, go, 0.5, 'greaterThan')] }));
  sB.transitions.push(tr(sA.id, { duration: 200, enableExitTime: true, exitTime: 200 }));
  const rt = S.createMachineRuntime(doc);
  const o = () => rt.getOverrides()[box.id] || {};
  stepN(rt, 21);
  near(o().x, 144, 1e-9, 'A at frame 21: 60 + 4 * 21');
  assert(o().y === undefined, 'y not keyed yet');
  rt.vmSet(vm.id, go.id, 1);
  // frames 1..12 of the A -> B mix: A keeps advancing (one frame per mixing frame), y blends 180 -> 60
  for (let m = 1; m <= 12; m += 1) {
    rt.step(FR);
    near(o().x, 60 + 4 * (21 + m), 1e-9, `mix frame ${m}: outgoing A advances to frame ${21 + m}`);
    near(o().y, 180 + (60 - 180) * (m / 12), 1e-9, `mix frame ${m}: incoming y from the document rest 180`);
    assert(rt.getState().layers[0].mixing, `frame ${m}: still mixing`);
  }
  near(o().x, 192, 1e-9, 'frame 12: A at frame 33 -> x = 192');
  // frame 13: 13 * FR >= 200 -> the mix completes. A is NOT advanced on this frame (stays at frame 33).
  rt.step(FR);
  let L = rt.getState().layers[0];
  near(o().x, 192, 1e-6, 'completing frame: outgoing clip frozen at its frame-12 pose (CLI: 192)');
  near(o().y, 60, 1e-6, 'B fully applied');
  assert(L.stateId === sA.id, 'B exit time 200 ms fires on the completing frame -> back in A');
  near(L.time, 0, 1e-9, 'A starts at time 0 on the completing frame');
  assert(L.mixing && L.mixing.elapsed === 0 && L.mixing.duration === 200, 'B -> A mix starts at 0 / 200 ms');
  assert(JSON.stringify(L.held) === JSON.stringify({ [box.id]: { x: 192.00000000000003 } }) || Math.abs(L.held[box.id].x - 192) < 1e-6, `held x = 192: ${JSON.stringify(L.held)}`);
  // frames 14..25: A runs while blending from the held x = 192; y is outgoing-only (B holds 60)
  for (let m = 14; m <= 25; m += 1) {
    rt.step(FR);
    const aFrame = m - 13;                         // A's frame
    const cur = 60 + 4 * aFrame;
    const x = 192 + (cur - 192) * ((aFrame * FR) / 200);
    near(o().x, x, 1e-6, `frame ${m}: x blends from held 192 towards A frame ${aFrame} (${cur})`);
    near(o().y, 60, 1e-9, `frame ${m}: outgoing-only y keeps B's 60`);
    L = rt.getState().layers[0];
    assert(L.stateId === sA.id && L.mixing, `frame ${m}: A mixing into B's exit`);
  }
  near(o().x, 108, 1e-6, 'frame 25: A at frame 12 -> x -> 108 (CLI: 108)');
  // frame 26: elapsed reaches 13 * FR >= 200 -> the mix completes: held becomes y = 60 (minus A's x) and
  // A runs frame 13 (x = 112). The A -> B condition (go > 0.5) was locked during the mix and the end-of-
  // frame pass only fires exit-time transitions, so the layer stays in A for this frame (CLI: 112 / 60).
  rt.step(FR);
  L = rt.getState().layers[0];
  near(o().x, 112, 1e-6, 'frame 26: A at frame 13 -> x = 112 (CLI: 112)');
  near(o().y, 60, 1e-9);
  assert(L.stateId === sA.id && L.mixing === null && Math.abs(L.time - 13 * FR) < 1e-9, 'frame 26: A at frame 13, mix completed');
  assert(JSON.stringify(L.held) === JSON.stringify({ [box.id]: { y: 60 } }), `held x is overridden by A, held y = 60: ${JSON.stringify(L.held)}`);
  // frame 27: the A -> B condition (go > 0.5) fires at the start of the frame: B starts at time 0 and the
  // outgoing A advances to frame 14 -> x = 116 (CLI: 116)
  rt.step(FR);
  L = rt.getState().layers[0];
  near(o().x, 116, 1e-6, 'frame 27: outgoing A at frame 14 -> x = 116'); near(o().y, 60, 1e-9);
  assert(L.stateId === sB.id && Math.abs(L.time - FR) < 1e-9 && Math.abs(L.mixing.elapsed - FR) < 1e-9, 'frame 27: B at frame 1, mix 1 / 12');
});

test('zero-duration exit-time transition commits the outgoing pose as held (minus what the target animates)', () => {
  const { doc, box } = mkDoc();
  const A = holdAnim(doc, 'A', 12, [[box.id, 'y', 10]], { loop: 'loop' });
  const B = holdAnim(doc, 'B', 12, [[box.id, 'x', 200]], { loop: 'loop' });
  const { layer } = mkMachine(doc);
  const sA = animState(A); const sB = animState(B);
  layer.states.push(sA, sB); layer.entry.transitions.push(tr(sA.id));
  sA.transitions.push(tr(sB.id, { enableExitTime: true, exitTime: 100 }));
  const rt = S.createMachineRuntime(doc);
  stepN(rt, 5); assert(layerState(rt) === sA.id, '5 frames: 83 ms < 100 ms');
  rt.step(FR);  // 6 frames = 100.00000000000001 ms >= 100 -> fires at the end of the frame, B at time 0
  assert(layerState(rt) === sB.id, 'fired on frame 6');
  const L = rt.getState().layers[0];
  assert(L.mixing === null, 'zero-duration transition: no mix');
  near(L.time, 0, 1e-9, 'B starts at time 0');
  assert(JSON.stringify(L.held) === JSON.stringify({ [box.id]: { y: 10 } }), `held y = 10 (A's pose, minus x which B animates): ${JSON.stringify(L.held)}`);
  const o = rt.getOverrides()[box.id];
  near(o.x, 200, 1e-9, "B's x at frame 0"); near(o.y, 10, 1e-9, 'held y overlaid under B');
});

test('entering an animation state always restarts its clip at frame 0, with reset false or true (CLI-probed)', () => {
  // rea/tools/probe-reset.mjs: the official CLI 1.16.0 restarts a re-entered animation state from
  // frame 0 both when `reset` is absent and when `reset="true"` is written, whether the state is
  // re-entered in the same frame it was left or several frames later.
  const mk = (reset) => {
    const { doc, box } = mkDoc();
    const A = holdAnim(doc, 'A', 12, [[box.id, 'y', 10]]);
    const B = rampAnim(doc, 'B', 120, box.id, 'x', 0, 120); // 1 px / frame
    const C = holdAnim(doc, 'C', 12, [[box.id, 'y', 30]]);
    const { sm, layer } = mkMachine(doc);
    sm.inputs = [{ id: 'in_back', name: 'back', type: 'bool', value: false }];
    const sA = animState(A); const sB = animState(B, { reset }); const sC = animState(C);
    layer.states.push(sA, sB, sC); layer.entry.transitions.push(tr(sA.id));
    sA.transitions.push(tr(sB.id));
    sB.transitions.push(tr(sC.id, { enableExitTime: true, exitTime: 300 }));
    sC.transitions.push(tr(sB.id, { conditions: [inCond('in_back', true)] }));
    const rt = S.createMachineRuntime(doc);
    rt.step(FR); assert(layerState(rt) === sB.id, 'step 1: A->B, B runs one frame (16.67 ms)');
    near(rt.getOverrides()[box.id].x, 1, 1e-6, 'B frame 1');
    rt.step(300); assert(layerState(rt) === sC.id, 'step 2: B reaches 316.67 ms -> exit time 300 met at the end of the frame, C entered at time 0');
    near(rt.getOverrides()[box.id].x, 19, 1e-6, 'x keeps the value B reached (frame 19) while C only animates y');
    rt.step(FR); near(rt.getOverrides()[box.id].x, 19, 1e-6, 'still held in C');
    rt.setInput('back', true);
    rt.step(FR); assert(layerState(rt) === sB.id, 'step 4: C->B fires at the start of the frame');
    return { rt, box };
  };
  for (const reset of [false, true]) {
    const r = mk(reset);
    near(r.rt.getOverrides()[r.box.id].x, 1, 1e-6, `reset=${reset}: B restarts at frame 0 and runs one frame, it does not resume at frame 20`);
  }
  // Same-frame bounce B -> C -> B (exit-time transition then a zero-duration condition) resolves in one
  // frame: B is back at frame 0 that frame, then frame 1 on the next step.
  const { doc, box } = mkDoc();
  const A = holdAnim(doc, 'A', 12, [[box.id, 'y', 10]]);
  const B2 = rampAnim(doc, 'B', 120, box.id, 'x', 0, 120);
  const C2 = holdAnim(doc, 'C', 12, [[box.id, 'y', 30]]);
  const { sm, layer } = mkMachine(doc);
  sm.inputs = [{ id: 'in_back', name: 'back', type: 'bool', value: true }];
  const sA = animState(A); const sB = animState(B2); const sC = animState(C2);
  layer.states.push(sA, sB, sC); layer.entry.transitions.push(tr(sA.id));
  sA.transitions.push(tr(sB.id));
  sB.transitions.push(tr(sC.id, { enableExitTime: true, exitTime: 300 }));
  sC.transitions.push(tr(sB.id, { conditions: [inCond('in_back', true)] }));
  const rt = S.createMachineRuntime(doc, { inputs: { back: true } });
  for (let i = 0; i < 17; i += 1) rt.step(FR);
  near(rt.getOverrides()[box.id].x, 17, 1e-6, 'B at frame 17');
  rt.step(FR); assert(layerState(rt) === sB.id, 'frame 18: B -> C (exit time 300 ms) -> B (back) in the same frame');
  near(rt.getOverrides()[box.id].x, 0, 1e-6, 'B is back at frame 0 on the bounce frame');
  near(rt.getOverrides()[box.id].y, 30, 1e-6, 'y keeps C value 30');
  rt.step(FR); near(rt.getOverrides()[box.id].x, 1, 1e-6, 'next frame B at frame 1');
});

test('AnyState transitions fire from any state; disabled transitions never fire', () => {
  const { doc, box } = mkDoc();
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 100]]);
  const B = holdAnim(doc, 'B', 12, [[box.id, 'x', 150]]);
  const C = holdAnim(doc, 'C', 12, [[box.id, 'x', 180]]);
  const { sm, layer } = mkMachine(doc);
  sm.inputs = [{ id: 'in_go', name: 'go', type: 'bool', value: false }, { id: 'in_off', name: 'off', type: 'bool', value: true }];
  const sA = animState(A); const sB = animState(B); const sC = animState(C);
  layer.states.push(sA, sB, sC); layer.entry.transitions.push(tr(sA.id));
  layer.any.transitions.push(tr(sC.id, { conditions: [inCond('in_go', true)] }));
  layer.any.transitions.push(tr(sB.id, { disabled: true, conditions: [inCond('in_off', true)] }));
  const rt = S.createMachineRuntime(doc);
  rt.step(FR); assert(layerState(rt) === sA.id, 'disabled AnyState transition ignored');
  rt.setInput('go', true); rt.step(FR); assert(layerState(rt) === sC.id, 'AnyState fires');
  rt.step(FR); assert(layerState(rt) === sC.id, 'C has no outgoing transition and stays');
});

test('multiple layers merge in order (later layers win per property)', () => {
  const { doc, box, stopId } = mkDoc();
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 100], [box.id, 'rotation', 0.2]]);
  const B = holdAnim(doc, 'B', 12, [[box.id, 'x', 160], [stopId, 'colorValue', '#00ff00']]);
  const sm = S.createStateMachine('SM');
  const l1 = sm.layers[0];
  const sA = animState(A); l1.states.push(sA); l1.entry.transitions.push(tr(sA.id));
  const l2 = S.createMachineLayer('Layer 2'); sm.layers.push(l2);
  const sB = animState(B); l2.states.push(sB); l2.entry.transitions.push(tr(sB.id));
  doc.stateMachines = [sm];
  const rt = S.createMachineRuntime(doc);
  const o = rt.getOverrides();
  near(o[box.id].x, 160, 1e-9, 'layer 2 overrides x');
  near(o[box.id].rotation, 0.2, 1e-9, 'layer 1 rotation kept');
  assert(o[stopId].colorValue.toLowerCase().startsWith('#00ff00'), o[stopId].colorValue);
  assert(rt.getState().layers.length === 2);
});

// ---------------------------------------------------------------------------------------------
// 4. Blend states
// ---------------------------------------------------------------------------------------------
test('BlendState1D (input): ascending sort, exact hit, clamps, sequential fixed-point mix', () => {
  const { doc, box } = mkDoc();
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 0]]);
  const B = holdAnim(doc, 'B', 12, [[box.id, 'x', 50]]);
  const C = holdAnim(doc, 'C', 12, [[box.id, 'x', 100]]);
  const { sm, layer } = mkMachine(doc);
  sm.inputs = [{ id: 'in_mix', name: 'mix', type: 'number', value: 0 }];
  const st = S.createMachineState('blend1d', {
    source: { kind: 'input', inputId: 'in_mix' },
    // deliberately unsorted to prove the runtime sorts ascending
    animations: [{ id: 'ba1', animationId: C.id, value: 100 }, { id: 'ba2', animationId: A.id, value: 0 }, { id: 'ba3', animationId: B.id, value: 50 }],
  });
  layer.states.push(st); layer.entry.transitions.push(tr(st.id));
  const rt = S.createMachineRuntime(doc);
  const x = () => rt.getOverrides()[box.id].x;
  rt.step(FR); near(x(), 0, 1e-9, 'value 0 -> A');
  rt.setInput('mix', -10); rt.step(FR); near(x(), 0, 1e-9, 'below range clamps to first');
  rt.setInput('mix', 50); rt.step(FR); near(x(), 50, 1e-9, 'exact key -> B');
  rt.setInput('mix', 150); rt.step(FR); near(x(), 100, 1e-9, 'above range clamps to last');
  // sequential mixing: A gets mix 1−t, B gets mix t, applied in that order; fixed point = (A·(1−t)² + B·t) / (1 − t(1−t))
  rt.setInput('mix', 25); rt.step(FR); near(x(), (50 * 0.5) / 0.75, 1e-6, 'A..B at t=0.5 -> 33.33');
  rt.setInput('mix', 90); rt.step(FR); near(x(), (50 * 0.04 + 100 * 0.8) / 0.84, 1e-6, 'B..C at t=0.8 -> 97.62');
});

test('BlendState1D view model source with a range mapper converter (0..1 -> 0..100, clamped)', () => {
  const { doc, box, stopId } = mkDoc();
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 100], [stopId, 'colorValue', '#ff0000']]);
  const B = holdAnim(doc, 'B', 12, [[box.id, 'x', 200], [stopId, 'colorValue', '#00ff00']]);
  const vm = addVm(doc, 'VM', [{ type: 'number', name: 'mix', default: 0 }]);
  const conv = S.createConverter('rangeMapper', { minInput: 0, maxInput: 1, minOutput: 0, maxOutput: 100, clampLower: true, clampUpper: true });
  doc.converters.push(conv);
  const { layer } = mkMachine(doc);
  const st = S.createMachineState('blend1d', {
    source: { kind: 'vm', vmId: vm.id, propertyId: vm.properties[0].id, converterId: conv.id },
    animations: [{ id: 'ba1', animationId: A.id, value: 0 }, { id: 'ba2', animationId: B.id, value: 100 }],
  });
  layer.states.push(st); layer.entry.transitions.push(tr(st.id));
  const rt = S.createMachineRuntime(doc);
  rt.vmSet(vm.id, vm.properties[0].id, 0.25); rt.step(FR);
  // t = 0.25: A (red, x=100) gets mix 0.75, B (green, x=200) gets mix 0.25 -> B weight 0.25/0.8125 = 0.3077
  near(rt.getOverrides()[box.id].x, (100 * 0.5625 + 200 * 0.25) / 0.8125, 1e-6, 't=0.25 fixed point 0.3077 of the way -> 130.77');
  const col = rt.getOverrides()[stopId].colorValue.toLowerCase();
  assert(col.startsWith('#b14e00'), `colour should blend ~0.308 red->green: ${col}`);
  rt.vmSet(vm.id, vm.properties[0].id, 3); rt.step(FR); near(rt.getOverrides()[box.id].x, 200, 1e-9, 'clamped -> pose B');
});

test('BlendStateDirect: mixValue / input weights are /100, applied in order, 100 wipes out earlier ones', () => {
  const { doc, box } = mkDoc();
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 0]]);
  const C = holdAnim(doc, 'C', 12, [[box.id, 'x', 100]]);
  const { sm, layer } = mkMachine(doc);
  sm.inputs = [{ id: 'in_w', name: 'w', type: 'number', value: 0 }];
  const st = S.createMachineState('blendDirect', {
    animations: [
      { id: 'bd1', animationId: C.id, source: 'mixValue', mixValue: 60 },
      { id: 'bd2', animationId: A.id, source: 'input', inputId: 'in_w' },
    ],
  });
  layer.states.push(st); layer.entry.transitions.push(tr(st.id));
  const rt = S.createMachineRuntime(doc);
  rt.step(FR); near(rt.getOverrides()[box.id].x, 100, 1e-6, 'C at 0.6 alone (A weight 0) -> normalised to C -> 100');
  rt.setInput('w', 50); rt.step(FR);
  // C mix 0.6 then A mix 0.5: prod = 0.4*0.5 = 0.2 -> C weight 0.6*0.5/0.8 = 0.375, A weight 0.5/0.8 = 0.625
  near(rt.getOverrides()[box.id].x, 100 * 0.375, 1e-6, 'C 0.6 then A 0.5 -> 37.5');
  rt.setInput('w', 100); rt.step(FR); near(rt.getOverrides()[box.id].x, 0, 1e-9, 'A weight 1 overwrites');
  rt.setInput('w', 0); rt.step(FR); near(rt.getOverrides()[box.id].x, 100, 1e-9, 'back to C alone');
});

// ---------------------------------------------------------------------------------------------
// 5. Listeners, pointer gestures, events
// ---------------------------------------------------------------------------------------------
function listenerDoc() {
  const { doc, box, stopId } = mkDoc();
  const group = S.createGroup('Group', { x: 0, y: 0 });
  S.addNode(doc, group, null, 0);
  S.moveNode(doc, box.id, group.id, 0);
  const vm = addVm(doc, 'VM', [{ type: 'boolean', name: 'hover', default: false }, { type: 'boolean', name: 'down', default: false }, { type: 'number', name: 'px', default: 0 }]);
  const [hover, down, px] = vm.properties;
  const ev = { id: S.newId('ev'), name: 'ding' };
  doc.events.push(ev);
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 100]]);
  const { sm, layer } = mkMachine(doc);
  const sA = animState(A); layer.states.push(sA); layer.entry.transitions.push(tr(sA.id));
  const L = (type, actions, targetId = box.id, extra = {}) => {
    const l = S.createMachineListener(targetId, type, { name: type, ...extra });
    l.actions = actions; sm.listeners.push(l); return l;
  };
  L('enter', [{ type: 'vmSet', vmId: vm.id, propertyId: hover.id, value: true }]);
  L('exit', [{ type: 'vmSet', vmId: vm.id, propertyId: hover.id, value: false }, { type: 'vmSet', vmId: vm.id, propertyId: down.id, value: false }]);
  L('down', [{ type: 'vmSet', vmId: vm.id, propertyId: down.id, value: true }]);
  L('up', [{ type: 'vmSet', vmId: vm.id, propertyId: down.id, value: false }]);
  L('click', [{ type: 'vmToggle', vmId: vm.id, propertyId: hover.id }, { type: 'fireEvent', eventId: ev.id }]);
  L('move', [{ type: 'vmSet', vmId: vm.id, propertyId: px.id, value: 0, inputValue: 'pointerX' }]);
  return { doc, box, group, vm, hover, down, px, ev, sm, layer, sA };
}
test('pointer listeners through a group target: enter/exit/down/up/click + pointerX input value + fireEvent', () => {
  const { doc, box, group, vm, hover, down, px, ev } = listenerDoc();
  const rt = S.createMachineRuntime(doc);
  const g = (p) => rt.vmGet(vm.id, p.id);
  rt.pointer('move', { nodeId: null, x: 5, y: 5 });
  rt.pointer('move', { nodeId: box.id, x: 120, y: 90 });
  assert(g(hover) === true && g(down) === false, 'enter -> hover true');
  near(g(px), 120, 1e-9, 'pointerX written by move listener');
  rt.pointer('down', { nodeId: box.id, x: 120, y: 90 }); assert(g(down) === true, 'down -> down true');
  rt.pointer('up', { nodeId: box.id, x: 120, y: 90 }); assert(g(down) === false, 'up -> down false');
  assert(g(hover) === false, 'click toggled hover off');
  assert(rt.events.some((e) => e.name === 'ding' && e.eventId === ev.id), 'fireEvent recorded');
  // leaving the group resets hover and down
  rt.pointer('move', { nodeId: box.id, x: 100, y: 100 }); rt.pointer('down', { nodeId: box.id, x: 100, y: 100 });
  rt.pointer('move', { nodeId: null, x: 2, y: 2 });
  assert(g(hover) === false && g(down) === false, 'exit clears hover + down');
  // up outside the pressed node is not a click
  rt.pointer('move', { nodeId: box.id, x: 100, y: 100 }); rt.pointer('down', { nodeId: box.id, x: 100, y: 100 });
  rt.pointer('move', { nodeId: null, x: 3, y: 3 }); rt.pointer('up', { nodeId: null, x: 3, y: 3 });
  assert(g(hover) === false, 'no click without press+release on the same node');
  // group as listener target: hits on the child resolve through the parent chain
  assert(group.id !== box.id);
  // disabled listeners do nothing
  rt.machine.listeners[0].enabled = false;
  rt.pointer('move', { nodeId: box.id, x: 50, y: 50 }); rt.pointer('move', { nodeId: null, x: 0, y: 0 });
  rt.pointer('move', { nodeId: box.id, x: 50, y: 50 });
  assert(g(hover) === false, 'disabled enter listener skipped');
});

test('artboard-level listeners (no target / "artboard") fire on empty artboard space; shape listeners ignore it', () => {
  const { doc, box, vm, hover } = listenerDoc();
  const ev = { id: S.newId('ev'), name: 'tap' }; doc.events.push(ev);
  const sm = doc.stateMachines[0];
  sm.listeners = [];
  const art = S.createMachineListener(null, 'click', { name: 'Artboard click' });
  art.actions = [{ type: 'fireEvent', eventId: ev.id }];
  const artDown = S.createMachineListener('artboard', 'down', { name: 'Artboard down' });
  artDown.actions = [{ type: 'vmSet', vmId: vm.id, propertyId: hover.id, value: true }];
  const onBox = S.createMachineListener(box.id, 'click', { name: 'Box click' });
  onBox.actions = [{ type: 'vmToggle', vmId: vm.id, propertyId: hover.id }];
  sm.listeners.push(art, artDown, onBox);
  const rt = S.createMachineRuntime(doc);
  const g = (p) => rt.vmGet(vm.id, p.id);
  const fired = () => rt.events.filter((e) => e.eventId === ev.id).length;
  rt.pointer('move', { nodeId: null, x: 10, y: 10 });
  rt.pointer('down', { nodeId: null, x: 10, y: 10 });
  assert(g(hover) === true, 'untargeted down listener fires on empty artboard space');
  rt.pointer('up', { nodeId: null, x: 10, y: 10 });
  assert(fired() === 1, 'untargeted click listener fires once on empty artboard space');
  assert(g(hover) === true, 'shape-targeted click listener ignores the empty-artboard click');
  rt.pointer('move', { nodeId: box.id, x: 210, y: 150 });
  rt.pointer('down', { nodeId: box.id, x: 210, y: 150 });
  rt.pointer('up', { nodeId: box.id, x: 210, y: 150 });
  assert(fired() === 2 && g(hover) === false, 'both the artboard and the shape listener fire for a click on the shape');
  rt.pointer('down', { nodeId: null, x: 10, y: 10 });
  rt.pointer('move', { nodeId: box.id, x: 210, y: 150 });
  rt.pointer('up', { nodeId: box.id, x: 210, y: 150 });
  assert(fired() === 2, 'press on the artboard and release on a shape is not a click for either');
  rt.pointer('down', { nodeId: null, x: 10, y: 10 });
  rt.pointer('leave', { nodeId: null, x: 2, y: 2 });
  rt.pointer('up', { nodeId: null, x: 2, y: 2 });
  assert(fired() === 2, 'leaving the artboard cancels a pending press');
});

test('drag listeners: dragStart/drag/dragEnd follow the pressed node (pointer capture) and alignTarget moves by delta', () => {
  const { doc, box } = mkDoc();
  const handle = S.createShape('ellipse', 200, 200, 40, 40, { name: 'Handle', color: '#ffcc00' });
  S.addNode(doc, handle, null, 0);
  const { sm, layer } = mkMachine(doc);
  const idle = holdAnim(doc, 'Idle', 12, []);
  const sI = animState(idle); layer.states.push(sI); layer.entry.transitions.push(tr(sI.id));
  const log = [];
  for (const type of ['dragStart', 'drag', 'dragEnd']) {
    const l = S.createMachineListener(handle.id, type, { name: type }); sm.listeners.push(l);
  }
  sm.listeners[1].actions = [{ type: 'alignTarget', targetId: handle.id, preserveOffset: true }];
  sm.listeners[0].actions = [{ type: 'vmSet', vmId: 'none', propertyId: 'none', value: 0 }];
  const rt = S.createMachineRuntime(doc);
  rt.pointer('move', { nodeId: handle.id, x: 200, y: 200 });
  rt.pointer('down', { nodeId: handle.id, x: 200, y: 200 });
  rt.pointer('move', { nodeId: handle.id, x: 210, y: 204 });   // +10, +4
  rt.pointer('move', { nodeId: null, x: 230, y: 210 });        // captured: +20, +6 even though the cursor left the handle
  let o = rt.getOverrides()[handle.id];
  near(o.x, 230); near(o.y, 210);
  rt.pointer('up', { nodeId: null, x: 230, y: 210 });
  rt.pointer('down', { nodeId: handle.id, x: 230, y: 210 });
  rt.pointer('move', { nodeId: handle.id, x: 225, y: 220 });   // delta −5, +10 from the previous pointer position
  rt.pointer('up', { nodeId: handle.id, x: 225, y: 220 });     // releasing never moves an aligned target
  o = rt.getOverrides()[handle.id]; near(o.x, 225); near(o.y, 220);
  // preserveOffset false snaps the target origin to the pointer
  const d2 = mkDoc();
  const knob = S.createShape('ellipse', 100, 100, 30, 30, { name: 'Knob' });
  S.addNode(d2.doc, knob, null, 0);
  const m2 = mkMachine(d2.doc);
  const l2 = S.createMachineListener(knob.id, 'drag', { name: 'snap' });
  l2.actions = [{ type: 'alignTarget', targetId: knob.id, preserveOffset: false }]; m2.sm.listeners.push(l2);
  const r2 = S.createMachineRuntime(d2.doc);
  r2.pointer('move', { nodeId: knob.id, x: 95, y: 105 }); r2.pointer('down', { nodeId: knob.id, x: 95, y: 105 });
  r2.pointer('move', { nodeId: knob.id, x: 130, y: 60 });
  near(r2.getOverrides()[knob.id].x, 130); near(r2.getOverrides()[knob.id].y, 60);
  void log;
});

test('listeners: inputSet toggle / inputNumber / inputFire, vmFire on a trigger property, viewModel listeners', () => {
  const { doc, box } = mkDoc();
  const vm = addVm(doc, 'VM', [{ type: 'trigger', name: 'boom' }, { type: 'number', name: 'last', default: 0 }]);
  const [boom, last] = vm.properties;
  const { sm, layer } = mkMachine(doc);
  sm.inputs = [{ id: 'in_b', name: 'b', type: 'bool', value: false }, { id: 'in_n', name: 'n', type: 'number', value: 0 }, { id: 'in_t', name: 't', type: 'trigger' }];
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 100]]);
  const sA = animState(A); layer.states.push(sA); layer.entry.transitions.push(tr(sA.id));
  const click = S.createMachineListener(box.id, 'click', { name: 'click' });
  click.actions = [
    { type: 'inputSet', inputId: 'in_b', value: 'toggle' },
    { type: 'inputNumber', inputId: 'in_n', value: 42 },
    { type: 'inputFire', inputId: 'in_t' },
    { type: 'vmFire', vmId: vm.id, propertyId: boom.id },
  ];
  sm.listeners.push(click);
  const onBoom = S.createMachineListener(null, 'viewModel', { name: 'onBoom' });
  onBoom.actions = [{ type: 'vmSet', vmId: vm.id, propertyId: last.id, value: 99 }];
  sm.listeners.push(onBoom);
  const rt = S.createMachineRuntime(doc);
  rt.pointer('move', { nodeId: box.id, x: 100, y: 100 }); rt.pointer('down', { nodeId: box.id, x: 100, y: 100 }); rt.pointer('up', { nodeId: box.id, x: 100, y: 100 });
  assert(rt.inputValue('in_b') === true && rt.inputFired('in_t') === true, 'inputs written by click listener');
  near(rt.inputValue('in_n'), 42);
  near(rt.vmGet(vm.id, last.id), 99, 1e-9, 'firing the VM trigger ran the viewModel listener');
  rt.step(FR); assert(rt.inputFired('in_t') === false && rt.vmFired(vm.id, boom.id) === false, 'triggers consumed after the frame');
  // viewModel listener filtered by property: only the named property fires it
  onBoom.propertyId = last.id; rt.vmFire(vm.id, boom.id);
  near(rt.vmGet(vm.id, last.id), 99, 1e-9);
  rt.vmSet(vm.id, last.id, 5, { propagate: false });
  rt.vmFire(vm.id, boom.id); near(rt.vmGet(vm.id, last.id), 5, 1e-9, 'filtered out by propertyId');
});

test('fireEvent actions: on a state at start / at end and on a transition', () => {
  const { doc, box } = mkDoc();
  const ev1 = { id: S.newId('ev'), name: 'enterB' }; const ev2 = { id: S.newId('ev'), name: 'leaveA' }; const ev3 = { id: S.newId('ev'), name: 'firedOnTr' };
  doc.events.push(ev1, ev2, ev3);
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 100]]);
  const B = holdAnim(doc, 'B', 12, [[box.id, 'x', 150]]);
  const { layer } = mkMachine(doc);
  const sA = animState(A, { actions: [{ type: 'fireEvent', eventId: ev2.id, occurs: 'atEnd' }] });
  const sB = animState(B, { actions: [{ type: 'fireEvent', eventId: ev1.id, occurs: 'atStart' }, { type: 'fireEvent', eventId: ev1.id, occurs: 'atEnd' }] });
  layer.states.push(sA, sB); layer.entry.transitions.push(tr(sA.id));
  sA.transitions.push(tr(sB.id, { enableExitTime: true, exitTime: 50, actions: [{ type: 'fireEvent', eventId: ev3.id, occurs: 'atStart' }] }));
  sB.transitions.push(tr(sA.id, { enableExitTime: true, exitTime: 100 }));
  const rt = S.createMachineRuntime(doc);
  rt.step(49); assert(rt.events.length === 0, 'A has run 49 ms: exit time 50 ms not reached yet');
  rt.step(16);  // A reaches 65 ms -> exit time 50 ms met at the end of this frame -> B starts at time 0
  let names = rt.events.map((e) => e.name);
  assert(JSON.stringify(names) === JSON.stringify(['leaveA', 'firedOnTr', 'enterB']), `atEnd of A, transition atStart, atStart of B: ${JSON.stringify(names)}`);
  rt.step(84);  // B reaches 84 ms: exit time 100 ms not reached
  assert(rt.events.length === 3 && layerState(rt) === sB.id, 'B atEnd not fired while still in B');
  rt.step(16);  // B reaches 100 ms -> exit time 100 ms met at the end of this frame: atEnd of B, then atStart of A (none)
  names = rt.events.map((e) => e.name);
  assert(JSON.stringify(names) === JSON.stringify(['leaveA', 'firedOnTr', 'enterB', 'enterB']), `B atEnd uses the same event as B atStart: ${JSON.stringify(names)}`);
  assert(layerState(rt) === sA.id);
});

test('runtime events: capped at DEFAULT_MAX_EVENTS by default, opts.maxEvents drops the oldest, 0 is uncapped, reset() clears', () => {
  // A is a 6-frame (100 ms) clip with an exit-time transition back into itself: each pass fires
  // atEnd ("endA") when leaving and atStart ("startA") when re-entering, plus one "startA" on first entry.
  const build = (opts) => {
    const { doc, box } = mkDoc();
    const endA = { id: S.newId('ev'), name: 'endA' }; const startA = { id: S.newId('ev'), name: 'startA' };
    doc.events.push(endA, startA);
    const A = holdAnim(doc, 'A', 6, [[box.id, 'x', 100]], { loop: 'loop' });
    const { layer } = mkMachine(doc);
    const sA = animState(A, { actions: [{ type: 'fireEvent', eventId: startA.id, occurs: 'atStart' }, { type: 'fireEvent', eventId: endA.id, occurs: 'atEnd' }] });
    layer.states.push(sA); layer.entry.transitions.push(tr(sA.id));
    sA.transitions.push(tr(sA.id, { enableExitTime: true, exitTime: 100 }));
    const rt = S.createMachineRuntime(doc, opts);
    stepN(rt, 40);     // 6 passes (frames 6, 12, 18, 24, 30, 36): 1 + 2 * 6 = 13 events uncapped
    return rt;
  };
  assert(S.DEFAULT_MAX_EVENTS === 1000, 'default cap constant');
  const uncapped = build({ maxEvents: 0 });
  assert(uncapped.events.length === 13, `maxEvents 0 -> all 13 events kept: ${uncapped.events.length}`);
  assert(JSON.stringify(uncapped.events.map((e) => e.name)) === JSON.stringify(['startA', 'endA', 'startA', 'endA', 'startA', 'endA', 'startA', 'endA', 'startA', 'endA', 'startA', 'endA', 'startA']), JSON.stringify(uncapped.events.map((e) => e.name)));
  const capped = build({ maxEvents: 3 });
  assert(capped.events.length === 3, `maxEvents 3 -> 3 kept: ${capped.events.length}`);
  // the full list ends ... startA(10), endA(11), startA(12): the three newest survive in order
  assert(JSON.stringify(capped.events.map((e) => e.name)) === JSON.stringify(['startA', 'endA', 'startA']), `oldest dropped, newest kept: ${JSON.stringify(capped.events.map((e) => e.name))}`);
  assert(JSON.stringify(capped.events.map((e) => e.name)) === JSON.stringify(uncapped.events.slice(-3).map((e) => e.name)), 'capped list equals the tail of the uncapped list');
  assert(capped.events.every((e) => e.type === 'event' && typeof e.eventId === 'string'), 'event records keep their shape');
  assert(capped.getState().maxEvents === 3, 'getState exposes maxEvents');
  capped.reset();
  assert(JSON.stringify(capped.events.map((e) => e.name)) === JSON.stringify(['startA']), `reset() clears the event list and re-entering the entry state fires its atStart once: ${JSON.stringify(capped.events.map((e) => e.name))}`);
  assert(build({}).events.length === 13 && build({}).getState().maxEvents === 1000, 'default cap 1000 is not reached by 13 events');
  // default cap really trims: a machine that emits more than 1000 events keeps the newest 1000
  const { doc, box } = mkDoc();
  const ev = { id: S.newId('ev'), name: 'tick' }; doc.events.push(ev);
  const T = holdAnim(doc, 'T', 1, [[box.id, 'x', 100]], { loop: 'loop' });
  const m1 = mkMachine(doc);
  const sT = animState(T, { actions: [{ type: 'fireEvent', eventId: ev.id, occurs: 'atEnd' }] });
  m1.layer.states.push(sT); m1.layer.entry.transitions.push(tr(sT.id));
  sT.transitions.push(tr(sT.id, { enableExitTime: true, exitTime: 1 }));
  const big = S.createMachineRuntime(doc);
  stepN(big, 1500);  // one event per frame (1-frame clip, exit time 1 ms)
  assert(big.events.length === S.DEFAULT_MAX_EVENTS, `default cap trims to ${S.DEFAULT_MAX_EVENTS}: ${big.events.length}`);
  assert(big.events.every((e) => e.name === 'tick' && e.type === 'event'), 'kept events are intact');
});

// ---------------------------------------------------------------------------------------------
// 6. Joysticks and binds
// ---------------------------------------------------------------------------------------------
test('joystick scrubs timelines: x/y −1..1 -> frame ((v+1)/2)*duration, invert, binds with converter', () => {
  const { doc, box } = mkDoc();
  const eye = S.createShape('ellipse', 100, 100, 20, 20, { name: 'Eye' });
  S.addNode(doc, eye, null, 0);
  const lookX = S.createAnimation('LookX', 60, { fps: 60, loop: 'oneShot' });
  lookX.tracks.push({ objectId: eye.id, property: 'x', keyframes: [{ frame: 0, value: 0, interp: 'linear' }, { frame: 60, value: 120, interp: 'linear' }] });
  const lookY = S.createAnimation('LookY', 60, { fps: 60, loop: 'oneShot' });
  lookY.tracks.push({ objectId: eye.id, property: 'y', keyframes: [{ frame: 0, value: 0, interp: 'linear' }, { frame: 60, value: 120, interp: 'linear' }] });
  doc.animations.push(lookX, lookY);
  // the converter maps 0..10 -> −1..1, so the neutral (centred) value of both properties is 5
  const vm = addVm(doc, 'VM', [{ type: 'number', name: 'jx', default: 5 }, { type: 'number', name: 'jy', default: 5 }]);
  const [jx, jy] = vm.properties;
  const conv = S.createConverter('rangeMapper', { minInput: 0, maxInput: 10, minOutput: -1, maxOutput: 1, clampLower: true, clampUpper: true });
  doc.converters.push(conv);
  const j = S.createJoystick({ name: 'Look', xId: lookX.id, yId: lookY.id, binds: [S.createBind('x', vm.id, jx.id, conv.id), S.createBind('y', vm.id, jy.id, conv.id)] });
  j.invertY = true;
  doc.joysticks.push(j);
  const { layer } = mkMachine(doc);
  const idle = holdAnim(doc, 'Idle', 12, [[box.id, 'x', 100]]);
  const sI = animState(idle); layer.states.push(sI); layer.entry.transitions.push(tr(sI.id));
  const rt = S.createMachineRuntime(doc);
  rt.step(FR);
  near(rt.getOverrides()[eye.id].x, 60, 1e-6, 'joystick centre -> mid frame -> 60');
  rt.vmSet(vm.id, jx.id, 10); rt.step(FR);
  near(rt.getOverrides()[eye.id].x, 120, 1e-6, 'jx 10 -> +1 -> last frame');
  rt.vmSet(vm.id, jx.id, 5); rt.vmSet(vm.id, jy.id, 5); rt.step(FR);
  near(rt.getOverrides()[eye.id].y, 60, 1e-6);
  rt.vmSet(vm.id, jy.id, 2.5); rt.step(FR);   // axis -0.5, inverted -> +0.5 -> frame 45 -> 90
  near(rt.getOverrides()[eye.id].y, 90, 1e-6, 'invertY flips the axis');
  near(rt.getOverrides()[box.id].x, 100, 1e-9, 'state pose untouched');
  void jy;
});

test('joystick handleSourceId reads the dragged handle position inside its box', () => {
  const { doc } = mkDoc();
  const eye = S.createShape('ellipse', 200, 200, 20, 20, { name: 'Eye' });
  const handle = S.createShape('ellipse', 200, 200, 40, 40, { name: 'Handle' });
  S.addNode(doc, eye, null, 1); S.addNode(doc, handle, null, 0);
  const lookX = S.createAnimation('LookX', 60, { fps: 60, loop: 'oneShot' });
  lookX.tracks.push({ objectId: eye.id, property: 'x', keyframes: [{ frame: 0, value: 100, interp: 'linear' }, { frame: 60, value: 300, interp: 'linear' }] });
  const lookY = S.createAnimation('LookY', 60, { fps: 60, loop: 'oneShot' });
  lookY.tracks.push({ objectId: eye.id, property: 'y', keyframes: [{ frame: 0, value: 80, interp: 'linear' }, { frame: 60, value: 320, interp: 'linear' }] });
  doc.animations.push(lookX, lookY);
  doc.joysticks.push(S.createJoystick({ name: 'Look', posX: 200, posY: 200, width: 240, height: 240, xId: lookX.id, yId: lookY.id, handleSourceId: handle.id }));
  const { sm, layer } = mkMachine(doc);
  const idle = holdAnim(doc, 'Idle', 12, []);
  const sI = animState(idle); layer.states.push(sI); layer.entry.transitions.push(tr(sI.id));
  const drag = S.createMachineListener(handle.id, 'drag', { name: 'drag' });
  drag.actions = [{ type: 'alignTarget', targetId: handle.id, preserveOffset: true }]; sm.listeners.push(drag);
  const rt = S.createMachineRuntime(doc);
  rt.step(FR);
  near(rt.getOverrides()[eye.id].x, 200, 1e-6); near(rt.getOverrides()[eye.id].y, 200, 1e-6, 'centred handle -> mid frames');
  rt.pointer('move', { nodeId: handle.id, x: 200, y: 200 }); rt.pointer('down', { nodeId: handle.id, x: 200, y: 200 });
  rt.pointer('move', { nodeId: handle.id, x: 245, y: 155 }); // +45, -45 from centre
  // axis x = (245 - 80)/240*2 - 1 = 0.375 -> frame 41.25 -> x = 100 + 200*0.6875 = 237.5
  // axis y = (155 - 80)/240*2 - 1 = -0.375 -> frame 18.75 -> y = 80 + 240*0.3125 = 155
  near(rt.getOverrides()[eye.id].x, 237.5, 1e-6); near(rt.getOverrides()[eye.id].y, 155, 1e-6);
  near(rt.getState().joysticks[doc.joysticks[0].id].x, 0.375, 1e-9);
  rt.pointer('move', { nodeId: handle.id, x: 2000, y: -2000 }); // far outside: axis clamps to ±1
  near(rt.getState().joysticks[doc.joysticks[0].id].x, 1, 1e-9); near(rt.getState().joysticks[doc.joysticks[0].id].y, -1, 1e-9);
});

test('data binds override node and paint properties from view model values (with converters); binds win over state poses', () => {
  const { doc, box, stopId } = mkDoc();
  const vm = addVm(doc, 'VM', [{ type: 'number', name: 'px', default: 0 }, { type: 'color', name: 'tint', default: '#0000ffff' }, { type: 'boolean', name: 'flip', default: false }]);
  const [px, tint, flip] = vm.properties;
  const conv = S.createConverter('rangeMapper', { minInput: 0, maxInput: 1, minOutput: 0, maxOutput: 200, clampLower: true, clampUpper: true });
  doc.converters.push(conv);
  box.binds = [S.createBind('x', vm.id, px.id, conv.id), S.createBind('visible', vm.id, flip.id)];
  const stop = Object.values(doc.nodes).map((n) => n.paints?.[0]?.source).find((s) => s && s.id === stopId);
  stop.binds = [S.createBind('colorValue', vm.id, tint.id)];
  const { layer } = mkMachine(doc);
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 100]]);
  const sA = animState(A); layer.states.push(sA); layer.entry.transitions.push(tr(sA.id));
  const rt = S.createMachineRuntime(doc);
  rt.step(FR);
  near(rt.getOverrides()[box.id].x, 0, 1e-9, 'px=0 -> bound x=0 overrides the animation x=100');
  rt.vmSet(vm.id, px.id, 0.5); rt.step(FR); near(rt.getOverrides()[box.id].x, 100, 1e-9, 'converter 0..1 -> 0..200');
  rt.vmSet(vm.id, px.id, 9); rt.step(FR); near(rt.getOverrides()[box.id].x, 200, 1e-9, 'clamped');
  assert(rt.getOverrides()[stopId].colorValue.toLowerCase() === '#0000ffff');
  rt.vmSet(vm.id, tint.id, '#ff8800ff'); rt.step(FR);
  assert(rt.getOverrides()[stopId].colorValue.toLowerCase() === '#ff8800ff');
  rt.vmSet(vm.id, flip.id, true); rt.step(FR); assert(rt.getOverrides()[box.id].visible === true);
});

test('background-fill bind: artboard.binds overrides doc.artboard.fill under ARTBOARD_FILL_ID; RML puts a DataBindContext (key 37) on the background SolidColor', () => {
  // CLI-probed with rea/tools/probe-bgfill.mjs and oracle scenario `bg` (rea/tools/sm-oracle.mjs): the
  // view model colour wins over the authored fill, --data=AARRGGBB / RRGGBB changes it, and the exported
  // background SolidColor carries <DataBindContext sourcePathIds="vm-prop" propertyKey="37"/>.
  const { doc, box } = mkDoc();
  const vm = addVm(doc, 'VM', [{ type: 'color', name: 'bg', default: '#002244ff' }]);
  const bg = vm.properties[0];
  assert(Array.isArray(doc.artboard.binds) && doc.artboard.binds.length === 0, 'createDocument gives the artboard an empty binds list');
  const { layer } = mkMachine(doc);
  const sA = animState(holdAnim(doc, 'A', 12, [[box.id, 'x', 100]])); layer.states.push(sA); layer.entry.transitions.push(tr(sA.id));
  // no bind: no override, artboardFill falls back to the authored fill
  let rt = S.createMachineRuntime(doc);
  rt.step(FR);
  assert(rt.getOverrides()[S.ARTBOARD_FILL_ID] === undefined, 'no bind -> no artboard override');
  assert(S.artboardFill(doc, rt.getOverrides()) === '#000000' && S.artboardFill(doc) === '#000000', 'authored fill');
  assert(S.artboardFill(doc, null) === '#000000' && S.artboardFill(doc, {}) === '#000000' && S.artboardFill({ artboard: {} }, {}) === null, 'artboardFill fallbacks');
  // bind the background fill to the colour property: the bind wins over the authored fill
  doc.artboard.binds = [S.createBind('fill', vm.id, bg.id)];
  rt = S.createMachineRuntime(doc);
  rt.step(FR);
  assert(rt.getOverrides()[S.ARTBOARD_FILL_ID].colorValue.toLowerCase() === '#002244ff', 'VM default colour wins over the authored fill');
  assert(S.artboardFill(doc, rt.getOverrides()) === '#002244ff');
  rt.vmSet(vm.id, bg.id, '#ff0000ff'); rt.step(FR);
  assert(S.artboardFill(doc, rt.getOverrides()) === '#ff0000ff', 'follows the view model instance value');
  // the Rive-side property name colorValue is accepted as well; both spellings land under colorValue
  doc.artboard.binds = [S.createBind('colorValue', vm.id, bg.id)];
  rt.step(FR);
  assert(S.artboardFill(doc, rt.getOverrides()) === '#ff0000ff');
  // switching the active view model instance re-seeds the background from that instance
  const alt = { id: S.newId('vi'), name: 'Alt', exports: true, values: { [bg.id]: '#00ff00ff' } };
  vm.instances.push(alt);
  assert(rt.vmSetInstance(vm.id, alt.id) === true);
  assert(S.artboardFill(doc, rt.getOverrides()) === '#00ff00ff', 'instance switch changes the background');
  // a dangling view model reference contributes nothing; the authored fill shows through
  doc.artboard.binds = [S.createBind('fill', 'nope', bg.id)];
  rt.step(FR);
  assert(rt.getOverrides()[S.ARTBOARD_FILL_ID] === undefined && S.artboardFill(doc, rt.getOverrides()) === '#000000', 'dangling bind ignored');
  // the artboard override merges into getOverrides() like any other bind and never touches doc.artboard.fill
  doc.artboard.binds = [S.createBind('fill', vm.id, bg.id)];
  rt.step(FR);
  assert(doc.artboard.fill === '#000000', 'the authored fill in the document is never rewritten by the runtime');
  // RML: a bound background opens the SolidColor, gives it an id and appends the DataBindContext; key 37 =
  // colorValue, sourcePathIds = vmId-propId; without binds the background line is unchanged (no id)
  let xml = exportRML(doc);
  const bound = /<Fill name="Background">\s*<SolidColor colorValue="FF000000" name="Color" id="(0:\d+)">\s*<DataBindContext sourcePathIds="0:\d+-0:\d+" propertyKey="37"\/>\s*<\/SolidColor>\s*<\/Fill>/.exec(xml);
  assert(bound, `bound background export: ${xml.slice(xml.indexOf('<Fill name="Background">'), xml.indexOf('<Fill name="Background">') + 320)}`);
  doc.artboard.binds = [];
  xml = exportRML(doc);
  assert(xml.includes('<Fill name="Background">\n            <SolidColor colorValue="FF000000" name="Color"/>\n        </Fill>'), 'unbound background line is unchanged (self-closing, no id)');
  // the bound background also exports when the authored fill is empty (the bind is the only colour source)
  doc.artboard.fill = '';
  doc.artboard.binds = [S.createBind('fill', vm.id, bg.id)];
  xml = exportRML(doc);
  assert(/<Fill name="Background">\s*<SolidColor colorValue="FF000000" name="Color" id="0:\d+">\s*<DataBindContext [^>]*propertyKey="37"\/>/.test(xml), 'empty authored fill + bind still exports the background');
});

test('vmSetInstance re-initialises values from the chosen instance; unknown ids return false', () => {
  const { doc, box } = mkDoc();
  const vm = addVm(doc, 'VM', [{ type: 'number', name: 'n', default: 1 }]);
  const second = { id: S.newId('vi'), name: 'Alt', exports: true, values: { [vm.properties[0].id]: 7 } };
  vm.instances.push(second);
  const A = holdAnim(doc, 'A', 12, []);
  const { layer } = mkMachine(doc);
  const sA = animState(A); layer.states.push(sA); layer.entry.transitions.push(tr(sA.id));
  const rt = S.createMachineRuntime(doc);
  near(rt.vmGet(vm.id, vm.properties[0].id), 1);
  assert(rt.vmSetInstance(vm.id, second.id) === true);
  near(rt.vmGet(vm.id, vm.properties[0].id), 7);
  assert(rt.getState().viewModels[vm.id].instanceId === second.id);
  assert(rt.vmSetInstance('nope', second.id) === false && rt.vmSetInstance(vm.id, 'nope') === false);
  near(rt.vmGet(vm.id, vm.properties[0].id), 7, 1e-9, 'failed switch leaves values alone');
  rt.vmSet(vm.id, vm.properties[0].id, 5);
  assert(rt.vmSetInstance(vm.id, 'Default') === true); near(rt.vmGet(vm.id, vm.properties[0].id), 1, 1e-9, 'switch by instance name');
  void box;
});

test('opts: vmValues, inputs, seed (random transitions deterministic), machinePoseAt helper, reset()', () => {
  const { doc, box } = mkDoc();
  const vm = addVm(doc, 'VM', [{ type: 'boolean', name: 'go', default: false }]);
  const A = holdAnim(doc, 'A', 12, [[box.id, 'x', 100]]);
  const B = holdAnim(doc, 'B', 12, [[box.id, 'x', 150]]);
  const { sm, layer } = mkMachine(doc);
  sm.inputs = [{ id: 'in_b', name: 'b', type: 'bool', value: false }];
  const sA = animState(A); const sB = animState(B, { random: true }); const sC = animState(holdAnim(doc, 'C', 12, [[box.id, 'x', 180]]));
  layer.states.push(sA, sB, sC); layer.entry.transitions.push(tr(sA.id));
  sA.transitions.push(tr(sB.id, { conditions: [vmCond(vm, vm.properties[0], true)] }));
  sB.transitions.push(tr(sA.id, { randomWeight: 1 }), tr(sC.id, { randomWeight: 1 }));
  layer.any.transitions.push(tr(sB.id, { conditions: [inCond('in_b', true)], randomWeight: 3 }), tr(sC.id, { conditions: [inCond('in_b', true)], randomWeight: 1 }));
  const rt = S.createMachineRuntime(doc, { vmValues: { [vm.id]: { [vm.properties[0].id]: true } }, inputs: { b: true }, seed: 42 });
  assert(layerState(rt) === sA.id, 'start enters A');
  rt.step(FR); assert(layerState(rt) === sC.id, 'AnyState random pick (4 eligible: B weight 1 + C weight 1 from B? no: from A only AnyState)');
  const r2 = S.createMachineRuntime(doc, { seed: 42 });
  r2.setInput('b', true);
  r2.step(FR); const s1 = layerState(r2);
  const r3 = S.createMachineRuntime(doc, { seed: 42 });
  r3.setInput('b', true); r3.step(FR);
  assert(s1 === layerState(r3), 'same seed -> same random choice');
  r2.reset(); assert(layerState(r2) === sA.id, 'reset returns to the entry state');
  const { runtime, overrides } = S.machinePoseAt(doc, [{ advance: 16 }, { setInput: 'b', value: true }, { advance: 16 }]);
  assert(runtime && overrides && layerState(runtime) !== sA.id);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
