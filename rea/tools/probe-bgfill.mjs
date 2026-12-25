// Probe how the official Rive CLI binds a view model colour property to the artboard background fill.
//   node rea/tools/probe-bgfill.mjs           (CLI only; no server needed; ~20 s)
// Writes rea/captures/_probe-bgfill/results.json and rea/captures/_probe-bgfill/out.log.
//
// Scene: 200x120 artboard with authored fill #14161B and one white 20x20 dot at (90, 50); view model `Bg`
// with colour property `bg` (default #002244ff). The `bound` project sets
//   doc.artboard.binds = [{ property: 'fill', vmId, propertyId }]
// which the exporter writes as
//   <Fill name="Background"><SolidColor colorValue="FF14161B" name="Color" id="...">
//     <DataBindContext sourcePathIds="<vmId>-<propId>" propertyKey="37"/></SolidColor></Fill>
// The probe reports the background pixel (4, 4) from the CLI screenshot for: the plain project (no bind),
// the bound project with its default instance value, `--data=bg=RRGGBB` / `AARRGGBB` (opaque, half
// transparent, fully transparent), and a mid-run change (`--advance=2 --data=...`).
// Findings feed docs/rive-spec-notes/m3-statemachine.md section 6.
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../../src/editor/scene/index.js';
import { writeProject } from './export-rml.mjs';
import { runRive } from './rive.mjs';
import { readPng } from './png.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', 'captures', '_probe-bgfill');
if (existsSync(root)) rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });

function build(name, bound) {
  const doc = S.createDocument({ name, width: 200, height: 120, fill: '#14161b' });
  const dot = S.createShape('rect', 90, 50, 20, 20, { name: 'Dot', color: '#ffffff', geometry: { cornerRadius: 0 } });
  S.addNode(doc, dot, null, 0);
  // A trivial state machine (Entry -> animation state) is required: without a default state machine the CLI
  // reports "no view model is bound to this artboard" for --data even when viewModelId / instance id are set.
  const anim = S.createAnimation('Idle', 60, { fps: 60, loop: 'loop' });
  doc.animations = [anim];
  const sm = S.createStateMachine('SM');
  const sA = S.createMachineState('animation', { animationId: anim.id, x: 100, y: 100 });
  sm.layers[0].states.push(sA);
  sm.layers[0].entry.transitions.push(S.createMachineTransition(sA.id));
  doc.stateMachines = [sm];
  if (bound) {
    const vm = S.createViewModel('Bg');
    const bg = S.createVmProperty('color', 'bg', { default: '#002244ff' });
    vm.properties.push(bg); vm.instances[0].values[bg.id] = '#002244ff';
    doc.viewModels.push(vm);
    doc.artboard.viewModelId = vm.id;
    doc.artboard.viewModelInstanceId = vm.instances[0].id;
    doc.artboard.binds = [S.createBind('fill', vm.id, bg.id)];
  }
  return doc;
}

const results = [];
const outLog = [];
let seq = 0;
function runner(doc, tag) {
  const dir = resolve(root, `proj-${tag}`);
  mkdirSync(dir, { recursive: true });
  writeProject(dir, doc, `probe-bgfill-${tag}`);
  return function run(label, args) {
    seq += 1;
    const out = resolve(root, `f${String(seq).padStart(3, '0')}.png`);
    const r = runRive([dir, ...args, `--screenshot=${out}`], { timeout: 60000 });
    const built = /built \(([^)]*)\)/.exec(r.stderr)?.[1] || '';
    let px = null; let dotPx = null;
    if (r.status === 0 && existsSync(out)) {
      const img = readPng(out);
      const at = (x, y) => { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]]; };
      px = at(4, 4); dotPx = at(90, 50);   // dot covers 80..99 x 40..59
    }
    const rec = { tag, label, args, status: r.status, built, bg: px, dot: dotPx, stderr: (r.stderr || '').trim().slice(0, 400) };
    results.push(rec);
    outLog.push(`## ${tag} / ${label}  args=${args.join(' ')}  cli=${r.status}\n${r.stdout || ''}${r.stderr || ''}`);
    const hex = (p) => (p ? p.map((v) => v.toString(16).padStart(2, '0')).join('') : '   none');
    console.log(`${label.padEnd(30)} bg=${hex(px)} dot=${hex(dotPx)} built=${built || '-'} cli=${r.status}`);
    return rec;
  };
}

{
  const run = runner(build('BgPlain', false), 'plain');
  run('plain (no bind)', ['--advance=2']);
}
{
  const run = runner(build('BgBound', true), 'bound');
  run('default instance value', ['--advance=2']);
  run('--data=bg=FF0000', ['--data=bg=FF0000', '--advance=2']);
  run('--data=bg=00FF00', ['--data=bg=00FF00', '--advance=2']);
  run('--data=bg=80FF0000 (half)', ['--data=bg=80FF0000', '--advance=2']);
  run('--data=bg=00000000 (zero)', ['--data=bg=00000000', '--advance=2']);
  run('mid-run: advance then data', ['--advance=2', '--data=bg=0000FF']);
  run('mid-run: data, advance, data', ['--data=bg=FF0000', '--advance=2', '--data=bg=00FF00']);
}

writeFileSync(resolve(root, 'results.json'), JSON.stringify(results, null, 1), 'utf8');
writeFileSync(resolve(root, 'out.log'), outLog.join('\n'), 'utf8');
console.log(`\n${results.length} cases -> ${resolve(root, 'results.json')}`);
