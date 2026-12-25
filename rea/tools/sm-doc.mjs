// M3 oracle documents: state machines, listeners, view models, converters, joysticks and data binds.
// Each builder returns a v2 working-format document built with the scene-core factories; `main` writes
// rea/oracle/sm-<name>.json (for the clone runtime + public/v2-machine-render.html) and the RML
// project rea/oracle/sm-<name>/ (for the official Rive CLI oracle).
//   node rea/tools/sm-doc.mjs [name ...]
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../../src/editor/scene/index.js';
import { writeProject } from './export-rml.mjs';

// --- helpers -----------------------------------------------------------------------------------
/** Constant (hold) keyframes at frame 0 and the end of the animation. */
function holdKeys(duration, value, interp = 'linear') {
  return [{ frame: 0, value, interp }, { frame: duration, value, interp }];
}
function track(anim, objectId, property, keys) {
  anim.tracks.push({ objectId, property, keyframes: keys });
}
/** Hold-key animation: every entry is [objectId, property, value]. */
function holdAnim(name, duration, entries, opts = {}) {
  const a = S.createAnimation(name, duration, { fps: 60, loop: opts.loop || 'oneShot' });
  for (const [objectId, property, value] of entries) track(a, objectId, property, holdKeys(duration, value));
  return a;
}
function vmCond(vm, prop, value, op = 'equal') {
  return { kind: 'vm', vmId: vm.id, propertyId: prop.id, op, value };
}
function inputCond(inputId, value, op = 'equal') {
  return { kind: 'input', inputId, op, value };
}
const animState = (anim, x, y, props = {}) => S.createMachineState('animation', { animationId: anim.id, x, y, ...props });

// ---------------------------------------------------------------------------------------------
// 1. sm-button: view model booleans + four pointer listeners + hold-key animations, 120/80 ms mixes
// ---------------------------------------------------------------------------------------------
export function buildButtonDoc() {
  const doc = S.createDocument({ name: 'SM Button', width: 400, height: 240, fill: '#14161b' });
  const btn = S.createShape('rect', 200, 120, 240, 88, { name: 'Button', color: '#3b82f6', geometry: { cornerRadius: 24 } });
  S.addNode(doc, btn, null, 0);
  const stopId = btn.paints[0].source.id;

  const vm = S.createViewModel('Button');
  const hover = S.createVmProperty('boolean', 'hover', { default: false });
  const down = S.createVmProperty('boolean', 'down', { default: false });
  vm.properties.push(hover, down);
  vm.instances[0].values[hover.id] = false; vm.instances[0].values[down.id] = false;
  doc.viewModels.push(vm);
  doc.artboard.viewModelId = vm.id;
  doc.artboard.viewModelInstanceId = vm.instances[0].id;

  const D = 30;
  const rest = holdAnim('Rest', D, [[stopId, 'colorValue', '#3b82f6'], [btn.id, 'scaleX', 1], [btn.id, 'scaleY', 1]]);
  const hov = holdAnim('Hover', D, [[stopId, 'colorValue', '#60a5fa'], [btn.id, 'scaleX', 1.06], [btn.id, 'scaleY', 1.06]]);
  const press = holdAnim('Press', D, [[stopId, 'colorValue', '#1d4ed8'], [btn.id, 'scaleX', 0.92], [btn.id, 'scaleY', 0.92]]);
  doc.animations = [rest, hov, press];

  const sm = S.createStateMachine('Button');
  const layer = sm.layers[0];
  const sRest = animState(rest, 220, 150);
  const sHover = animState(hov, 430, 150);
  const sPress = animState(press, 430, 280);
  layer.states.push(sRest, sHover, sPress);
  layer.entry.transitions.push(S.createMachineTransition(sRest.id));
  sRest.transitions.push(S.createMachineTransition(sHover.id, { duration: 120, conditions: [vmCond(vm, hover, true)] }));
  sHover.transitions.push(S.createMachineTransition(sPress.id, { duration: 80, conditions: [vmCond(vm, down, true)] }));
  sPress.transitions.push(S.createMachineTransition(sHover.id, { duration: 80, conditions: [vmCond(vm, down, false)] }));
  sHover.transitions.push(S.createMachineTransition(sRest.id, { duration: 120, conditions: [vmCond(vm, hover, false)] }));
  sPress.transitions.push(S.createMachineTransition(sRest.id, { duration: 120, conditions: [vmCond(vm, hover, false), vmCond(vm, down, false)] }));

  const L = (name, type, actions) => {
    const l = S.createMachineListener(btn.id, type, { name });
    l.actions = actions;
    sm.listeners.push(l);
  };
  L('In', 'enter', [{ type: 'vmSet', vmId: vm.id, propertyId: hover.id, value: true }]);
  L('Out', 'exit', [{ type: 'vmSet', vmId: vm.id, propertyId: hover.id, value: false }, { type: 'vmSet', vmId: vm.id, propertyId: down.id, value: false }]);
  L('Press', 'down', [{ type: 'vmSet', vmId: vm.id, propertyId: down.id, value: true }]);
  L('Release', 'up', [{ type: 'vmSet', vmId: vm.id, propertyId: down.id, value: false }]);

  sm.isDefault = true;
  doc.stateMachines = [sm];
  return doc;
}

// ---------------------------------------------------------------------------------------------
// 2. sm-blend: BlendState1DViewModel driven by a VM number through a clamping range mapper
// ---------------------------------------------------------------------------------------------
export function buildBlendDoc() {
  const doc = S.createDocument({ name: 'SM Blend', width: 400, height: 240, fill: '#14161b' });
  const box = S.createShape('rect', 200, 120, 70, 70, { name: 'Box', color: '#ef4444', geometry: { cornerRadius: 14 } });
  S.addNode(doc, box, null, 0);
  const stopId = box.paints[0].source.id;

  const vm = S.createViewModel('Blend');
  const mix = S.createVmProperty('number', 'mix', { default: 0 });
  vm.properties.push(mix);
  vm.instances[0].values[mix.id] = 0;
  doc.viewModels.push(vm);
  doc.artboard.viewModelId = vm.id;
  doc.artboard.viewModelInstanceId = vm.instances[0].id;

  const conv = S.createConverter('rangeMapper', { name: 'ToBlend', minInput: 0, maxInput: 1, minOutput: 0, maxOutput: 100, clampLower: true, clampUpper: true });
  doc.converters.push(conv);

  const D = 30;
  const pose = (name, x, rot, sx, sy, color) => holdAnim(name, D, [
    [box.id, 'x', x], [box.id, 'rotation', rot], [box.id, 'scaleX', sx], [box.id, 'scaleY', sy], [stopId, 'colorValue', color],
  ], { loop: 'loop' });
  const a = pose('PoseA', 100, -0.4, 1, 1, '#ef4444');
  const b = pose('PoseB', 200, 0, 1.3, 1.3, '#22c55e');
  const c = pose('PoseC', 300, 0.4, 0.8, 0.8, '#3b82f6');
  doc.animations = [a, b, c];

  const sm = S.createStateMachine('Blend');
  const layer = sm.layers[0];
  const st = S.createMachineState('blend1d', {
    x: 300, y: 160,
    source: { kind: 'vm', vmId: vm.id, propertyId: mix.id, converterId: conv.id },
    animations: [
      { id: S.newId('ba'), animationId: a.id, value: 0 },
      { id: S.newId('ba'), animationId: b.id, value: 50 },
      { id: S.newId('ba'), animationId: c.id, value: 100 },
    ],
  });
  layer.states.push(st);
  layer.entry.transitions.push(S.createMachineTransition(st.id));
  doc.stateMachines = [sm];
  return doc;
}

// ---------------------------------------------------------------------------------------------
// 3. sm-toggle: click listener toggling a VM boolean (negate converter), two-way 150 ms transitions
// ---------------------------------------------------------------------------------------------
export function buildToggleDoc() {
  const doc = S.createDocument({ name: 'SM Toggle', width: 400, height: 200, fill: '#14161b' });
  const control = S.createGroup('Control', { x: 0, y: 0 });
  S.addNode(doc, control, null, 0);
  const knob = S.createShape('ellipse', 172, 100, 48, 48, { name: 'Knob', color: '#f8fafc' });
  const sw = S.createShape('rect', 200, 100, 160, 64, { name: 'Switch', color: '#475569', geometry: { cornerRadius: 32 } });
  S.addNode(doc, knob, control.id, 0); // front
  S.addNode(doc, sw, control.id, 1);
  const stopId = sw.paints[0].source.id;

  const vm = S.createViewModel('Toggle');
  const on = S.createVmProperty('boolean', 'on', { default: false });
  vm.properties.push(on);
  vm.instances[0].values[on.id] = false;
  doc.viewModels.push(vm);
  doc.artboard.viewModelId = vm.id;
  doc.artboard.viewModelInstanceId = vm.instances[0].id;

  const D = 30;
  const off = holdAnim('Off', D, [[knob.id, 'x', 172], [stopId, 'colorValue', '#475569']], { loop: 'loop' });
  const onAnim = holdAnim('On', D, [[knob.id, 'x', 228], [stopId, 'colorValue', '#22c55e']], { loop: 'loop' });
  doc.animations = [off, onAnim];

  const sm = S.createStateMachine('Toggle');
  const layer = sm.layers[0];
  const sOff = animState(off, 220, 150);
  const sOn = animState(onAnim, 430, 150);
  layer.states.push(sOff, sOn);
  layer.entry.transitions.push(S.createMachineTransition(sOff.id));
  sOff.transitions.push(S.createMachineTransition(sOn.id, { duration: 150, conditions: [vmCond(vm, on, true)] }));
  sOn.transitions.push(S.createMachineTransition(sOff.id, { duration: 150, conditions: [vmCond(vm, on, false)] }));

  const l = S.createMachineListener(control.id, 'click', { name: 'Toggle' });
  l.actions = [{ type: 'vmToggle', vmId: vm.id, propertyId: on.id }];
  sm.listeners.push(l);
  doc.stateMachines = [sm];
  return doc;
}

// ---------------------------------------------------------------------------------------------
// 4. sm-joy: joystick reading a dragged handle (handleSourceId + alignTarget listener) and a second
//    joystick whose x is bound to a VM number through a range mapper
// ---------------------------------------------------------------------------------------------
export function buildJoyDoc() {
  const doc = S.createDocument({ name: 'SM Joystick', width: 400, height: 400, fill: '#14161b' });
  // Eye is posed by the Look joystick timelines (x: 100 -> 300, y: 80 -> 320)
  const eye = S.createShape('ellipse', 200, 200, 40, 40, { name: 'Eye', color: '#38bdf8' });
  S.addNode(doc, eye, null, 1);
  // Needle is posed by the Tilt joystick timeline (rotation: -0.7 -> 0.7)
  const needle = S.createShape('rect', 350, 70, 16, 70, { name: 'Needle', color: '#f472b6', geometry: { cornerRadius: 8 } });
  S.addNode(doc, needle, null, 1);
  // Handle is top-level so its x/y are artboard coordinates inside the joystick box
  const handle = S.createShape('ellipse', 200, 200, 44, 44, { name: 'Handle', color: '#fbbf24' });
  S.addNode(doc, handle, null, 0);

  const vm = S.createViewModel('Joy');
  const tilt = S.createVmProperty('number', 'tilt', { default: 0 });
  vm.properties.push(tilt);
  vm.instances[0].values[tilt.id] = 0;
  doc.viewModels.push(vm);
  doc.artboard.viewModelId = vm.id;
  doc.artboard.viewModelInstanceId = vm.instances[0].id;
  const conv = S.createConverter('rangeMapper', { name: 'TiltToAxis', minInput: 0, maxInput: 10, minOutput: -1, maxOutput: 1, clampLower: true, clampUpper: true });
  doc.converters.push(conv);

  const D = 60;
  const lookX = S.createAnimation('LookX', D, { fps: 60, loop: 'oneShot' });
  track(lookX, eye.id, 'x', [{ frame: 0, value: 100, interp: 'linear' }, { frame: D, value: 300, interp: 'linear' }]);
  const lookY = S.createAnimation('LookY', D, { fps: 60, loop: 'oneShot' });
  track(lookY, eye.id, 'y', [{ frame: 0, value: 80, interp: 'linear' }, { frame: D, value: 320, interp: 'linear' }]);
  const tiltX = S.createAnimation('TiltX', D, { fps: 60, loop: 'oneShot' });
  track(tiltX, needle.id, 'rotation', [{ frame: 0, value: -0.7, interp: 'linear' }, { frame: D, value: 0.7, interp: 'linear' }]);
  const idle = S.createAnimation('Idle', 30, { fps: 60, loop: 'loop' });
  doc.animations = [idle, lookX, lookY, tiltX];

  const sm = S.createStateMachine('Joy');
  const layer = sm.layers[0];
  const sIdle = animState(idle, 220, 150);
  layer.states.push(sIdle);
  layer.entry.transitions.push(S.createMachineTransition(sIdle.id));
  const dragL = S.createMachineListener(handle.id, 'drag', { name: 'Drag' });
  dragL.actions = [{ type: 'alignTarget', targetId: handle.id, preserveOffset: true }];
  sm.listeners.push(dragL);
  doc.stateMachines = [sm];

  doc.joysticks = [
    S.createJoystick({ name: 'Look', posX: 200, posY: 200, width: 240, height: 240, originX: 0.5, originY: 0.5, xId: lookX.id, yId: lookY.id, handleSourceId: handle.id }),
    S.createJoystick({ name: 'Tilt', posX: 70, posY: 360, width: 80, height: 80, originX: 0.5, originY: 0.5, xId: tiltX.id, binds: [S.createBind('x', vm.id, tilt.id, conv.id)] }),
  ];
  return doc;
}

// ---------------------------------------------------------------------------------------------
// 5. sm-input: deprecated state machine inputs (bool / number / trigger) — compile + inspect oracle
// ---------------------------------------------------------------------------------------------
export function buildInputDoc() {
  const doc = S.createDocument({ name: 'SM Inputs', width: 400, height: 240, fill: '#14161b' });
  const box = S.createShape('rect', 200, 120, 120, 80, { name: 'Box', color: '#a78bfa', geometry: { cornerRadius: 16 } });
  S.addNode(doc, box, null, 0);
  const stopId = box.paints[0].source.id;

  const pressed = { id: S.newId('in'), name: 'pressed', type: 'bool', value: false };
  const amount = { id: S.newId('in'), name: 'amount', type: 'number', value: 0 };
  const go = { id: S.newId('in'), name: 'go', type: 'trigger' };
  const ev = { id: S.newId('ev'), name: 'boosted' };
  doc.events.push(ev);

  const D = 30;
  const A = holdAnim('A', D, [[box.id, 'x', 140], [box.id, 'rotation', 0], [stopId, 'colorValue', '#a78bfa']], { loop: 'loop' });
  const B = holdAnim('B', D, [[box.id, 'x', 260], [box.id, 'rotation', 0], [stopId, 'colorValue', '#f472b6']], { loop: 'loop' });
  const C = holdAnim('C', D, [[box.id, 'x', 200], [box.id, 'rotation', 0.5], [stopId, 'colorValue', '#34d399']], { loop: 'loop' });
  doc.animations = [A, B, C];

  const sm = S.createStateMachine('Inputs');
  sm.inputs = [pressed, amount, go];
  const layer = sm.layers[0];
  const sIdle = animState(A, 200, 140);
  const sActive = animState(B, 380, 140);
  const sBoost = animState(C, 560, 140);
  sBoost.actions = [{ type: 'fireEvent', eventId: ev.id, occurs: 'atStart' }];
  const sMix = S.createMachineState('blend1d', {
    x: 200, y: 290, source: { kind: 'input', inputId: amount.id },
    animations: [
      { id: S.newId('ba'), animationId: A.id, value: 0 },
      { id: S.newId('ba'), animationId: B.id, value: 50 },
      { id: S.newId('ba'), animationId: C.id, value: 100 },
    ],
  });
  const sDirect = S.createMachineState('blendDirect', {
    x: 400, y: 290,
    animations: [
      { id: S.newId('ba'), animationId: C.id, source: 'mixValue', mixValue: 60 },
      { id: S.newId('ba'), animationId: A.id, source: 'input', inputId: amount.id },
    ],
  });
  layer.states.push(sIdle, sActive, sBoost, sMix, sDirect);
  layer.entry.transitions.push(S.createMachineTransition(sIdle.id));
  sIdle.transitions.push(S.createMachineTransition(sActive.id, {
    duration: 100, enableExitTime: true, exitTime: 50, exitTimeIsPercentage: true,
    conditions: [inputCond(pressed.id, true)],
  }));
  sActive.transitions.push(S.createMachineTransition(sIdle.id, { duration: 100, conditions: [inputCond(pressed.id, false)] }));
  layer.any.transitions.push(S.createMachineTransition(sBoost.id, { duration: 100, conditions: [inputCond(go.id, true)] }));
  sBoost.transitions.push(S.createMachineTransition(sIdle.id, { duration: 100, enableExitTime: true, exitTime: 30, conditions: [] }));
  sIdle.transitions.push(S.createMachineTransition(sMix.id, { conditions: [inputCond(amount.id, 1, 'greaterThanOrEqual')] }));
  sMix.transitions.push(S.createMachineTransition(sDirect.id, { duration: 200, durationIsPercentage: true, enableExitTime: true, exitTime: 100, exitTimeIsPercentage: true, conditions: [inputCond(pressed.id, true)] }));
  sDirect.transitions.push(S.createMachineTransition(sIdle.id, { conditions: [inputCond(go.id, true)] }));

  const l = S.createMachineListener(box.id, 'click', { name: 'Kick' });
  l.actions = [
    { type: 'inputSet', inputId: pressed.id, value: 'toggle' },
    { type: 'inputNumber', inputId: amount.id, value: 50 },
    { type: 'inputFire', inputId: go.id },
    { type: 'fireEvent', eventId: ev.id },
  ];
  sm.listeners.push(l);
  doc.stateMachines = [sm];
  return doc;
}

// ---------------------------------------------------------------------------------------------
// 6. sm-conv: data converters end-to-end. Every white dot is bound (x) to its own VM number through
//    its own converter: range mappers exercising clamp / modulo / reverse / hold / cubic (nested
//    interpolator) and operationValue math ops. Converter semantics were probed against the CLI
//    with rea/tools/probe-converter.mjs; this scenario checks RML export + the clone runtime.
// ---------------------------------------------------------------------------------------------
export const CONV_RANGE = [
  ['lin', {}],
  ['clamp', { clampLower: true, clampUpper: true }],
  ['mod', { modulo: true }],
  ['rev', { reverse: true }],
  ['modrev', { modulo: true, reverse: true }],
  ['clamprev', { clampLower: true, reverse: true }],
  ['hold', { interpolationType: 'hold' }],
  ['cubic', { interpolationType: 'cubic', ease: { x1: 0.42, y1: 0, x2: 1, y2: 1 } }],
  ['cubicv', { minOutput: 0, maxOutput: 300, interpolationType: 'cubicValue', ease: { x1: 0.42, y1: 0, x2: 0.58, y2: 1 } }], // CLI: linear
  ['elastic', { minOutput: 0, maxOutput: 300, interpolationType: 'elastic', ease: { easingValue: 'easeOut', amplitude: 1, period: 0.4 } }],
];
export const CONV_OPS = [
  ['add', 'add', 100], ['sub', 'subtract', 1], ['mul', 'multiply', 40], ['div', 'divide', 0.1],
  ['mod', 'modulo', 2], ['sqrt', 'squareRoot', 0], ['pow', 'power', 2], ['exp', 'exp', 0],
  ['atan2', 'atangent2', 2], ['round', 'round', 0], ['floor', 'floor', 0], ['ceil', 'ceil', 0],
];
export function buildConvDoc() {
  const doc = S.createDocument({ name: 'SM Converters', width: 400, height: 300, fill: '#14161b' });
  const vm = S.createViewModel('Conv');
  doc.converters = [];
  const dots = [];
  const addDot = (propName, y, converter) => {
    const dot = S.createShape('rect', 0, y, 8, 8, { name: `Dot_${propName}`, color: '#ffffff', geometry: { cornerRadius: 0 } });
    S.addNode(doc, dot, null, 0);
    const prop = S.createVmProperty('number', propName, { default: 0 });
    vm.properties.push(prop);
    vm.instances[0].values[prop.id] = 0;
    doc.converters.push(converter);
    dot.binds = [S.createBind('x', vm.id, prop.id, converter.id)];
    dots.push(dot);
  };
  let row = 0;
  for (const [name, props] of CONV_RANGE) {
    addDot(`r_${name}`, 10 + row * 12, S.createConverter('rangeMapper', { name: `R_${name}`, minInput: 0, maxInput: 1, minOutput: 0, maxOutput: 400, ...props }));
    row += 1;
  }
  for (const [name, op, value] of CONV_OPS) {
    addDot(`op_${name}`, 10 + row * 12, S.createConverter('operationValue', { name: `O_${name}`, operationType: op, operationValue: value }));
    row += 1;
  }
  doc.viewModels.push(vm);
  doc.artboard.viewModelId = vm.id;
  doc.artboard.viewModelInstanceId = vm.instances[0].id;

  const idle = S.createAnimation('Idle', 30, { fps: 60, loop: 'loop' });
  doc.animations = [idle];
  const sm = S.createStateMachine('Conv');
  const layer = sm.layers[0];
  const sIdle = animState(idle, 220, 150);
  layer.states.push(sIdle);
  layer.entry.transitions.push(S.createMachineTransition(sIdle.id));
  doc.stateMachines = [sm];
  return doc;
}

// ---------------------------------------------------------------------------------------------
// 6. sm-mix / sm-mixanim: one-sided transition mixing (probed with rea/tools/probe-mix.mjs)
//    One 30x30 white dot at rest (60, 180) on a 400x240 artboard. State A animates only x, state B
//    animates only y = 60, with 200 ms linear mixes both ways. So in A -> B, x is outgoing-only
//    (keeps advancing, then freezes as a held value) and y is incoming-only (blends from the layer's
//    pre-transition value: held value if any, else the document rest 180); in B -> A the roles swap.
//      mix     - constant clips: A holds x = 300, B holds y = 60; B -> A fires when go < 0.5.
//      mixanim - A ramps x linearly 60 -> 300 over 60 frames; B -> A fires on B's exit time (200 ms),
//                which makes the restarted A blend from its held x.
// ---------------------------------------------------------------------------------------------
function mixDotDoc(name, makeAnims) {
  const doc = S.createDocument({ name, width: 400, height: 240, fill: '#14161b' });
  const dot = S.createShape('rect', 60, 180, 30, 30, { name: 'Dot', color: '#ffffff', geometry: { cornerRadius: 0 } });
  S.addNode(doc, dot, null, 0);
  const vm = S.createViewModel('Mix');
  const go = S.createVmProperty('number', 'go', { default: 0 });
  vm.properties.push(go); vm.instances[0].values[go.id] = 0;
  doc.viewModels.push(vm);
  doc.artboard.viewModelId = vm.id;
  doc.artboard.viewModelInstanceId = vm.instances[0].id;
  const { A, B, back } = makeAnims(dot);
  doc.animations = [A, B];
  const sm = S.createStateMachine('Mix');
  const layer = sm.layers[0];
  const sA = animState(A, 120, 140);
  const sB = animState(B, 320, 140);
  layer.states.push(sA, sB);
  layer.entry.transitions.push(S.createMachineTransition(sA.id));
  sA.transitions.push(S.createMachineTransition(sB.id, { duration: 200, interpolationType: 'linear', conditions: [vmCond(vm, go, 0.5, 'greaterThan')] }));
  sB.transitions.push(back === 'go'
    ? S.createMachineTransition(sA.id, { duration: 200, interpolationType: 'linear', conditions: [vmCond(vm, go, 0.5, 'lessThan')] })
    : S.createMachineTransition(sA.id, { duration: 200, interpolationType: 'linear', enableExitTime: true, exitTime: 200, exitTimeIsPercentage: false }));
  doc.stateMachines = [sm];
  return doc;
}

/** `mix`: constant clips - A holds x = 300, B holds y = 60; A -> B when go > 0.5, B -> A when go < 0.5. */
export function buildMixDoc() {
  return mixDotDoc('SM Mix', (dot) => {
    const A = holdAnim('A', 60, [[dot.id, 'x', 300]], { loop: 'loop' });
    const B = holdAnim('B', 60, [[dot.id, 'y', 60]], { loop: 'loop' });
    return { A, B, back: 'go' };
  });
}

/** `mixanim`: A ramps x linearly 60 -> 300 over 60 frames, B holds y = 60; B -> A on B's exit time. */
export function buildMixAnimDoc() {
  return mixDotDoc('SM Mix Anim', (dot) => {
    const A = S.createAnimation('A', 60, { fps: 60, loop: 'loop' });
    track(A, dot.id, 'x', [{ frame: 0, value: 60, interp: 'linear' }, { frame: 60, value: 300, interp: 'linear' }]);
    const B = holdAnim('B', 60, [[dot.id, 'y', 60]], { loop: 'loop' });
    return { A, B, back: 'exitTime' };
  });
}

/**
 * `bg`: data bind on the artboard background fill (probe: rea/tools/probe-bgfill.mjs).
 * 200x120 artboard, authored fill #14161b, one white 20x20 dot centred at (90, 50) (covers 80..99 x 40..59).
 * View model `Bg` has colour property `bg` (Default #002244ff) bound through
 * doc.artboard.binds = [{ property: 'fill', vmId, propertyId }]; the exporter opens the background
 * SolidColor and appends <DataBindContext sourcePathIds="vm-prop" propertyKey="37"/>. A trivial state
 * machine (Entry -> Idle) is required: without a default state machine the CLI refuses --data with
 * "no view model is bound to this artboard". The VM colour wins over the authored fill.
 */
export function buildBgDoc() {
  const doc = S.createDocument({ name: 'SM Bg', width: 200, height: 120, fill: '#14161b' });
  const dot = S.createShape('rect', 90, 50, 20, 20, { name: 'Dot', color: '#ffffff', geometry: { cornerRadius: 0 } });
  S.addNode(doc, dot, null, 0);
  const vm = S.createViewModel('Bg');
  const bg = S.createVmProperty('color', 'bg', { default: '#002244ff' });
  vm.properties.push(bg); vm.instances[0].values[bg.id] = '#002244ff';
  doc.viewModels.push(vm);
  doc.artboard.viewModelId = vm.id;
  doc.artboard.viewModelInstanceId = vm.instances[0].id;
  doc.artboard.binds = [S.createBind('fill', vm.id, bg.id)];
  const Idle = S.createAnimation('Idle', 60, { fps: 60, loop: 'loop' });
  doc.animations = [Idle];
  const sm = S.createStateMachine('Bg');
  const sI = animState(Idle, 120, 140);
  sm.layers[0].states.push(sI);
  sm.layers[0].entry.transitions.push(S.createMachineTransition(sI.id));
  doc.stateMachines = [sm];
  return doc;
}

export const BUILDERS = {
  button: buildButtonDoc,
  blend: buildBlendDoc,
  toggle: buildToggleDoc,
  joy: buildJoyDoc,
  input: buildInputDoc,
  conv: buildConvDoc,
  mix: buildMixDoc,
  mixanim: buildMixAnimDoc,
  bg: buildBgDoc,
};

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'oracle');
  const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const names = wanted.length ? wanted : Object.keys(BUILDERS);
  mkdirSync(root, { recursive: true });
  const quiet = process.argv.includes('--quiet');
  for (const name of names) {
    const build = BUILDERS[name];
    if (!build) { console.error(`unknown scenario "${name}" (have: ${Object.keys(BUILDERS).join(', ')})`); process.exit(2); }
    const doc = build();
    const json = resolve(root, `sm-${name}.json`);
    writeFileSync(json, JSON.stringify(doc, null, 1), 'utf8');
    const dir = resolve(root, `sm-${name}`);
    const xml = writeProject(dir, doc, `sm-${name}`);
    if (!quiet) console.log(`${name}: ${Object.keys(doc.nodes).length} nodes, ${doc.animations.length} anims, ${doc.stateMachines[0]?.layers[0]?.states.length || 0} states -> ${json} + ${dir} (${xml.length} bytes)`);
  }
}
