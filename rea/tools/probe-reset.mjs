// Probe how the official Rive CLI times exit-time transitions and state re-entry.
//   node rea/tools/probe-reset.mjs         (CLI only; no server needed; ~1.5 min)
// Writes rea/captures/_probe-reset/results.json.
//
// Scene: dot at rest (60,180), 30x30. A holds y=10; B ramps x 100 -> 220 over 120 frames (1 px/frame);
// C holds y=30. Entry->A, A->B (0 ms), B->C on B exit time 300 ms (0 ms), C->B when VM bool `back` is
// true (0 ms; the flag is a view-model property because the CLI rejects `--data=<state machine input>`).
// Two sequences, run with `reset` absent and with `reset="true"` on B:
//   same-step: `--data=back=1 --advance=N` for N = 17..40 (B leaves to C as soon as exit time 300 ms is
//              reached and the condition bounces it straight back into B in the same frame);
//   delayed:   `--advance=40 --data=back=1 --advance=N` (C sits until frame 40, then returns to B).
// Findings (see docs/rive-spec-notes/m3-statemachine.md):
//   - an exit-time transition fires on the frame the source clip's time reaches the exit time (N = 18
//     already shows C: y = 30 with B's last x = 118; the same frame bounce shows B at frame 0: x = 100);
//   - a re-entered animation state always restarts at frame 0, with `reset` absent and `reset="true"`
//     alike (delayed: x = 100 + N for both) - the CLI docs' "rather than resuming" is not observable.
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../../src/editor/scene/index.js';
import { writeProject } from './export-rml.mjs';
import { runRive } from './rive.mjs';
import { readPng } from './png.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', 'captures', '_probe-reset');
if (existsSync(root)) rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });

function build(reset) {
  const doc = S.createDocument({ name: 'ResetProbe', width: 400, height: 240, fill: '#14161b' });
  const dot = S.createShape('rect', 60, 180, 30, 30, { name: 'Dot', color: '#ffffff', geometry: { cornerRadius: 0 } });
  S.addNode(doc, dot, null, 0);
  const A = S.createAnimation('A', 12, { fps: 60, loop: 'loop' });
  A.tracks.push({ objectId: dot.id, property: 'y', keyframes: [{ frame: 0, value: 10, interp: 'hold' }, { frame: 12, value: 10, interp: 'hold' }] });
  const B = S.createAnimation('B', 120, { fps: 60, loop: 'loop' });
  B.tracks.push({ objectId: dot.id, property: 'x', keyframes: [{ frame: 0, value: 100, interp: 'linear' }, { frame: 120, value: 220, interp: 'linear' }] });
  const C = S.createAnimation('C', 12, { fps: 60, loop: 'loop' });
  C.tracks.push({ objectId: dot.id, property: 'y', keyframes: [{ frame: 0, value: 30, interp: 'hold' }, { frame: 12, value: 30, interp: 'hold' }] });
  doc.animations = [A, B, C];
  const vm = S.createViewModel('V');
  const back = S.createVmProperty('boolean', 'back', { default: false });
  vm.properties.push(back); vm.instances[0].values[back.id] = false;
  doc.viewModels.push(vm);
  doc.artboard.viewModelId = vm.id;
  doc.artboard.viewModelInstanceId = vm.instances[0].id;
  const sm = S.createStateMachine('Reset');
  const layer = sm.layers[0];
  const sA = S.createMachineState('animation', { animationId: A.id, x: 100, y: 100 });
  const sB = S.createMachineState('animation', { animationId: B.id, x: 300, y: 100, reset });
  const sC = S.createMachineState('animation', { animationId: C.id, x: 500, y: 100 });
  layer.states.push(sA, sB, sC);
  layer.entry.transitions.push(S.createMachineTransition(sA.id));
  sA.transitions.push(S.createMachineTransition(sB.id));
  sB.transitions.push(S.createMachineTransition(sC.id, { enableExitTime: true, exitTime: 300, exitTimeIsPercentage: false }));
  sC.transitions.push(S.createMachineTransition(sB.id, { conditions: [{ kind: 'vm', vmId: vm.id, propertyId: back.id, op: 'equal', value: true }] }));
  doc.stateMachines = [sm];
  return doc;
}
function centroid(file) {
  const img = readPng(file);
  let sx = 0; let sy = 0; let n = 0;
  for (let y = 0; y < img.height; y += 1) for (let x = 0; x < img.width; x += 1) {
    const i = (y * img.width + x) * 4;
    const lum = 0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2];
    if (lum > 110 && img.data[i + 3] > 128) { sx += x; sy += y; n += 1; }
  }
  return n ? { x: sx / n + 0.5, y: sy / n + 0.5 } : null;
}
const fmt = (c) => (c ? `x=${c.x.toFixed(1)} y=${c.y.toFixed(1)}` : 'x=- y=-');
const results = [];
for (const reset of [false, true]) {
  const dir = resolve(root, `reset-${reset}`);
  mkdirSync(dir, { recursive: true });
  const xml = writeProject(dir, build(reset), `reset-${reset}`);
  const row = { reset, attr: reset ? /reset="true"/.test(xml) : !/reset="/.test(xml), sameStep: [], delayed: [] };
  // (a) return in the same frame the state is left (back = 1 from the start)
  for (const n of [17, 18, 19, 20, 21, 24, 36, 40]) {
    const out = resolve(dir, `s${String(n).padStart(2, '0')}.png`);
    const r = runRive([dir, '--data=back=1', `--advance=${n}`, `--screenshot=${out}`], { timeout: 60000 });
    row.sameStep.push({ n, c: r.status === 0 && existsSync(out) ? centroid(out) : null });
  }
  // (b) B leaves to C at frame 18, sits in C until frame 40, then back = 1 (mid-run --data step) and N frames
  for (const n of [1, 2, 3, 5, 8, 12]) {
    const out = resolve(dir, `d${String(n).padStart(2, '0')}.png`);
    const r = runRive([dir, '--advance=40', '--data=back=1', `--advance=${n}`, '--screenshot=' + out], { timeout: 60000 });
    row.delayed.push({ n, c: r.status === 0 && existsSync(out) ? centroid(out) : null });
  }
  results.push(row);
  console.log(`reset=${reset} resetAttr=${reset ? /reset="true"/.test(xml) : !/reset="/i.test(xml)}`);
  console.log('  same-step: ' + row.sameStep.map((f) => `${f.n}: ${fmt(f.c)}`).join(' | '));
  console.log('  delayed:   ' + row.delayed.map((f) => `${f.n}: ${fmt(f.c)}`).join(' | '));
}
writeFileSync(resolve(root, 'results.json'), JSON.stringify(results, null, 1), 'utf8');
