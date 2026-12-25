// Probe how the official Rive CLI times mix completion and exit-time transitions after a mix.
//   node rea/tools/probe-mix-exit.mjs      (CLI only; no server needed; ~2 min)
// Writes rea/captures/_probe-mix-exit/results.json.
//
// Scene ("anim"): dot at rest (60,180), 30x30. A animates x 60 -> 300 over 60 frames (4 px/frame, loop);
// B holds y = 60. Entry -> A, A -> B on VM number `go` > 0.5 (mix duration 150/180/200/240 ms, linear),
// B -> A on B exit time 200 ms (100 % of B's 200 ms clip). Each row runs
// `--advance=20 --data=go=1 --advance=m` and records the dot centre for m = 1..32.
// Findings (see docs/rive-spec-notes/m3-statemachine.md):
//   - mixes complete by naive float accumulation of 1000/60 ms (200 ms completes on frame 13);
//   - on the completing frame the outgoing clip is NOT advanced (x freezes at the frame-12 value 192);
//   - the incoming state's exit-time transition fires on the same frame, visible at time 0 (x = 192, y = 60)
//     and the target state runs from the next frame (x = 181.33 at m = 14).
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../../src/editor/scene/index.js';
import { writeProject } from './export-rml.mjs';
import { runRive } from './rive.mjs';
import { readPng } from './png.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', 'captures', '_probe-mix-exit');
if (existsSync(root)) rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });

function build(mixMs, exitMs) {
  const doc = S.createDocument({ name: 'MixExit', width: 400, height: 240, fill: '#14161b' });
  const dot = S.createShape('rect', 60, 180, 30, 30, { name: 'Dot', color: '#ffffff', geometry: { cornerRadius: 0 } });
  S.addNode(doc, dot, null, 0);
  const vm = S.createViewModel('Mix');
  const go = S.createVmProperty('number', 'go', { default: 0 });
  vm.properties.push(go); vm.instances[0].values[go.id] = 0;
  doc.viewModels.push(vm);
  doc.artboard.viewModelId = vm.id; doc.artboard.viewModelInstanceId = vm.instances[0].id;
  const A = S.createAnimation('A', 60, { fps: 60, loop: 'loop' });
  A.tracks.push({ objectId: dot.id, property: 'x', keyframes: [{ frame: 0, value: 60, interp: 'linear' }, { frame: 60, value: 300, interp: 'linear' }] });
  const B = S.createAnimation('B', 60, { fps: 60, loop: 'loop' });
  B.tracks.push({ objectId: dot.id, property: 'y', keyframes: [{ frame: 0, value: 60, interp: 'hold' }, { frame: 60, value: 60, interp: 'hold' }] });
  doc.animations = [A, B];
  const sm = S.createStateMachine('Mix');
  const layer = sm.layers[0];
  const sA = S.createMachineState('animation', { animationId: A.id, x: 120, y: 140 });
  const sB = S.createMachineState('animation', { animationId: B.id, x: 320, y: 140 });
  layer.states.push(sA, sB);
  layer.entry.transitions.push(S.createMachineTransition(sA.id));
  sA.transitions.push(S.createMachineTransition(sB.id, { duration: mixMs, interpolationType: 'linear', conditions: [{ kind: 'vm', vmId: vm.id, propertyId: go.id, op: 'greaterThan', value: 0.5 }] }));
  sB.transitions.push(S.createMachineTransition(sA.id, { duration: mixMs, interpolationType: 'linear', enableExitTime: true, exitTime: exitMs, exitTimeIsPercentage: false }));
  doc.stateMachines = [sm];
  return doc;
}
function centroid(file) {
  const img = readPng(file);
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < img.height; y += 1) for (let x = 0; x < img.width; x += 1) {
    const i = (y * img.width + x) * 4;
    const lum = 0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2];
    if (lum > 110 && img.data[i + 3] > 128) { sx += x; sy += y; n += 1; }
  }
  return n ? { x: sx / n + 0.5, y: sy / n + 0.5 } : null;
}
const results = [];
for (const [mixMs, exitMs] of process.argv.slice(2).length ? process.argv.slice(2).map((s) => s.split('/').map(Number)) : [[200, 0], [150, 0], [180, 0], [240, 0], [200, 100]]) {
  const dir = resolve(root, `p-${mixMs}-${exitMs}`);
  mkdirSync(dir, { recursive: true });
  writeProject(dir, build(mixMs, exitMs), `mix-exit-${mixMs}-${exitMs}`);
  const row = { mixMs, exitMs, frames: [] };
  for (let m = 1; m <= 32; m += 1) {
    const out = resolve(dir, `f${String(m).padStart(2, '0')}.png`);
    const r = runRive([dir, '--advance=20', '--data=go=1', `--advance=${m}`, `--screenshot=${out}`], { timeout: 60000 });
    const c = r.status === 0 && existsSync(out) ? centroid(out) : null;
    row.frames.push({ m, x: c ? Number(c.x.toFixed(2)) : null, y: c ? Number(c.y.toFixed(2)) : null });
  }
  results.push(row);
  // compact line: x per frame, marking where x stops being > 150 etc.
  console.log(`\nmix=${mixMs}ms exit=${exitMs}ms`);
  console.log('  ' + row.frames.map((f) => `${f.m}:${f.x == null ? '-' : Math.round(f.x)}/${f.y == null ? '-' : Math.round(f.y)}`).join(' '));
}
writeFileSync(resolve(root, 'results.json'), JSON.stringify(results, null, 1), 'utf8');
