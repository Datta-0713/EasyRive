// Probe how the official Rive CLI mixes properties that only ONE of the two states animates.
//   node rea/tools/probe-mix.mjs            (CLI only; no server needed)
// Writes rea/captures/_probe-mix/results.json.
//
// Scene 1 ("hold"): one white 30x30 dot at rest (60, 180) on a 400x240 artboard.
//   State A animates only x (constant 300); State B animates only y (constant 60).
//   Entry -> A. A -> B when VM number `go` > 0.5 (200 ms, linear); B -> A when go < 0.5 (200 ms, linear).
//   Forward cases: `--data=go=1 --advance=N` (N frames into the A -> B mix). Reverse cases first settle in B
//   (`--data=go=1 --advance=40`) and then switch back with `--data=go=0 --advance=N`.
// Scene 2 ("anim"): A animates x linearly 60 -> 300 over 60 frames (1 s); B animates only y (constant 60).
//   `--advance=K` lets A run K frames, then `--data=go=1 --advance=N` mixes into B; the measured cx tells
//   whether A's outgoing x keeps advancing during the mix and whether it freezes afterwards.
// Centroid (cx, cy) of the bright pixels tells where x and y actually are on each frame (dot centre = +15 px).
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../../src/editor/scene/index.js';
import { writeProject } from './export-rml.mjs';
import { runRive } from './rive.mjs';
import { readPng } from './png.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', 'captures', '_probe-mix');
if (existsSync(root)) rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });

/** baseDoc(animA, animB): shared dot + view model + machine with A <-> B 200 ms linear transitions. */
function buildScene(name, makeAnims) {
  const doc = S.createDocument({ name, width: 400, height: 240, fill: '#14161b' });
  const dot = S.createShape('rect', 60, 180, 30, 30, { name: 'Dot', color: '#ffffff', geometry: { cornerRadius: 0 } });
  S.addNode(doc, dot, null, 0);
  const vm = S.createViewModel('V');
  const p = S.createVmProperty('number', 'go', { default: 0 });
  vm.properties.push(p); vm.instances[0].values[p.id] = 0;
  doc.viewModels.push(vm);
  doc.artboard.viewModelId = vm.id;
  doc.artboard.viewModelInstanceId = vm.instances[0].id;
  const { A, B } = makeAnims(dot);
  doc.animations = [A, B];
  const sm = S.createStateMachine('Mix');
  const layer = sm.layers[0];
  const sA = S.createMachineState('animation', { animationId: A.id, x: 100, y: 100 });
  const sB = S.createMachineState('animation', { animationId: B.id, x: 300, y: 100 });
  layer.states.push(sA, sB);
  layer.entry.transitions.push(S.createMachineTransition(sA.id));
  const go = (op, v) => ({ kind: 'vm', vmId: vm.id, propertyId: p.id, op, value: v });
  sA.transitions.push(S.createMachineTransition(sB.id, { duration: 200, durationIsPercentage: false, interpolationType: 'linear', conditions: [go('greaterThan', 0.5)] }));
  sB.transitions.push(S.createMachineTransition(sA.id, { duration: 200, durationIsPercentage: false, interpolationType: 'linear', conditions: [go('lessThan', 0.5)] }));
  doc.stateMachines = [sm];
  return doc;
}

const holdKeys = (v) => [{ frame: 0, value: v, interp: 'hold' }, { frame: 60, value: v, interp: 'hold' }];

const scenes = {
  hold: buildScene('MixHold', (dot) => {
    const A = S.createAnimation('A', 60, { fps: 60, loop: 'loop' });
    A.tracks.push({ objectId: dot.id, property: 'x', keyframes: holdKeys(300) });
    const B = S.createAnimation('B', 60, { fps: 60, loop: 'loop' });
    B.tracks.push({ objectId: dot.id, property: 'y', keyframes: holdKeys(60) });
    return { A, B };
  }),
  anim: buildScene('MixAnim', (dot) => {
    const A = S.createAnimation('A', 60, { fps: 60, loop: 'loop' });
    A.tracks.push({ objectId: dot.id, property: 'x', keyframes: [{ frame: 0, value: 60, interp: 'linear' }, { frame: 60, value: 300, interp: 'linear' }] });
    const B = S.createAnimation('B', 60, { fps: 60, loop: 'loop' });
    B.tracks.push({ objectId: dot.id, property: 'y', keyframes: holdKeys(60) });
    return { A, B };
  }),
};

function centroid(file) {
  const img = readPng(file);
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      const i = (y * img.width + x) * 4;
      const lum = 0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2];
      if (lum > 110 && img.data[i + 3] > 128) { sx += x; sy += y; n += 1; }
    }
  }
  return n ? { cx: sx / n, cy: sy / n, n } : null;
}

const results = [];
let seq = 0;
function runner(sceneName) {
  const dir = resolve(root, `proj-${sceneName}`);
  mkdirSync(dir, { recursive: true });
  writeProject(dir, scenes[sceneName], `probe-mix-${sceneName}`);
  return function run(label, args, extra = {}) {
    seq += 1;
    const out = resolve(root, `f${String(seq).padStart(3, '0')}.png`);
    const r = runRive([dir, ...args, `--screenshot=${out}`], { timeout: 60000 });
    const built = /built \(([^)]*)\)/.exec(r.stderr)?.[1] || '';
    const c = r.status === 0 && existsSync(out) ? centroid(out) : null;
    const rec = { scene: sceneName, label, args, ...extra, status: r.status, cx: c ? Number(c.cx.toFixed(2)) : null, cy: c ? Number(c.cy.toFixed(2)) : null, n: c?.n ?? 0, built };
    results.push(rec);
    console.log(`${label.padEnd(26)} cx=${c ? c.cx.toFixed(2).padStart(7) : '   none'} cy=${c ? c.cy.toFixed(2).padStart(7) : '   none'} n=${String(c?.n ?? 0).padStart(4)}  cli=${r.status}`);
    return rec;
  };
}

// --- scene 1: constant outgoing property (hold) and constant incoming property (blend from rest) --------
{
  const run = runner('hold');
  run('rest (no transition)', ['--advance=10'], { frame: 10 });
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 18, 24, 40]) run(`fwd A->B +${n}f`, ['--data=go=1', `--advance=${n}`], { frame: n, dir: 'A->B' });
  run('settled in B', ['--data=go=1', '--advance=40'], { frame: 40 });
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 18, 24, 40]) run(`rev B->A +${n}f`, ['--data=go=1', '--advance=40', '--data=go=0', `--advance=${n}`], { frame: n, dir: 'B->A' });
}

// --- scene 2: outgoing animation keeps running? ----------------------------------------------------------
{
  const run = runner('anim');
  // A alone: x = 60 + 4 per frame (dot centre = x + 15)
  for (const n of [1, 10, 20, 40, 59]) run(`A alone +${n}f`, [`--advance=${n}`], { frame: n });
  // A runs K frames, then go=1 mixes into B (200 ms = 12 frames), sampled during and after the mix
  for (const K of [20, 40]) {
    for (const n of [1, 3, 6, 9, 12, 13, 18, 30, 50]) run(`A${K} -> B +${n}f`, [`--advance=${K}`, '--data=go=1', `--advance=${n}`], { K, frame: n, dir: 'A->B' });
  }
  // Then settle in B and go back to A: A restarts at frame 0 (x = 60); how does it mix in?
  for (const K of [20, 40]) {
    for (const n of [1, 3, 6, 9, 12, 13, 18, 30, 50]) run(`B(from A${K}) -> A +${n}f`, [`--advance=${K}`, '--data=go=1', '--advance=60', '--data=go=0', `--advance=${n}`], { K, frame: n, dir: 'B->A' });
  }
}
writeFileSync(resolve(root, 'results.json'), JSON.stringify(results, null, 1), 'utf8');
console.log(`\n${results.length} cases -> ${resolve(root, 'results.json')}`);
