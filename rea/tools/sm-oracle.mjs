// M3 oracle: run each state-machine scenario through the official Rive CLI and the clone's own runtime
// (public/v2-machine-render.html) and pixel-compare the captures.
//   node rea/tools/sm-oracle.mjs [name ...] [--diff] [--no-clone]
// Needs the static server on 4183 (rea/static-serve.mjs . 4183) for the clone renders.
// Outputs: rea/oracle/sm-<name>/cli-<case>.png, clone-<case>.png, report.json
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runRive } from './rive.mjs';
import { renderMachineFrames } from './render-machine.mjs';
import { readPng, writePng } from './png.mjs';
import { diffImages, diffImage } from './compare-frames.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const oracleRoot = resolve(here, '..', 'oracle');

// Converter scenario inputs (see rea/tools/sm-doc.mjs buildConvDoc): range-mapper dots all receive
// `r`, math-op dots receive the per-op values in `ops`. Outputs were chosen to land on the artboard.
const CONV_RANGE_PROPS = ['r_lin', 'r_clamp', 'r_mod', 'r_rev', 'r_modrev', 'r_clamprev', 'r_hold', 'r_cubic', 'r_cubicv', 'r_elastic'];
const CONV_CASES = [
  ['v0', 0, { add: 0, sub: 0.5, mul: 0.25, div: 0.5, mod: 0.75, sqrt: 0.36, pow: 0.5, exp: 1.5, atan2: 0.25, round: 1.4, floor: 2.7, ceil: 2.1 }],
  ['v025', 0.25, { add: 8.6, sub: 3, mul: 8.6, div: 8.6, mod: 8.6, sqrt: 8.6, pow: 8.6, exp: 2, atan2: 8.6, round: 2.5, floor: 3.9, ceil: 1.25 }],
  ['v075', 0.75, { add: 0.75, sub: 9, mul: 0.75, div: 2, mod: 0.75, sqrt: 0.25, pow: 1.25, exp: 3.75, atan2: 2, round: 3.5, floor: 0.75, ceil: 2.6 }],
  ['v100', 1, { add: 1.25, sub: 0.25, mul: 2, div: 1.25, mod: 1.25, sqrt: 2, pow: 0.75, exp: 0.6, atan2: -8.6, round: -2.5, floor: 1.2, ceil: 0.25 }],
  ['v125', 1.25, { add: 2.25, sub: 7, mul: 1.25, div: 7, mod: 7, sqrt: 7, pow: 3, exp: 0.25, atan2: -2, round: 0.5, floor: 7.5, ceil: 7.1 }],
  ['vneg', -0.25, { add: 3, sub: 1, mul: 3, div: 3, mod: 3, sqrt: 1, pow: 1, exp: 1, atan2: 2, round: -0.5, floor: -0.5, ceil: -0.5 }],
  ['v200', 2, { add: 5, sub: 5, mul: 5, div: 5, mod: 5, sqrt: 5, pow: 5, exp: 2.5, atan2: 5, round: 4.5, floor: 5.5, ceil: 5.5 }],
];

// Each case: { name, cli: [...args in order], clone: [...harness actions] }.
// The CLI applies --data / --pointer / --advance steps in command-line order; the clone script mirrors them.
export const SCENARIOS = {
  button: [
    { name: 'rest', cli: ['--advance=30'], clone: [{ op: 'frames', n: 30 }] },
    { name: 'hover', cli: ['--pointer=move@200,120', '--advance=30'], clone: [{ op: 'pointer', kind: 'move', x: 200, y: 120 }, { op: 'frames', n: 30 }] },
    { name: 'press', cli: ['--pointer=move@200,120', '--pointer=down@200,120', '--advance=30'], clone: [{ op: 'pointer', kind: 'move', x: 200, y: 120 }, { op: 'pointer', kind: 'down', x: 200, y: 120 }, { op: 'frames', n: 30 }] },
    { name: 'release', cli: ['--pointer=move@200,120', '--pointer=down@200,120', '--pointer=up@200,120', '--advance=30'], clone: [{ op: 'pointer', kind: 'move', x: 200, y: 120 }, { op: 'pointer', kind: 'down', x: 200, y: 120 }, { op: 'pointer', kind: 'up', x: 200, y: 120 }, { op: 'frames', n: 30 }] },
    // CLI session timing (measured): a `down` that lands while the layer is still mid-mix is charged one
    // extra frame (down+advance N behaves like N+1 frames; a down on a settled layer costs nothing).
    // The clone runtime has no such artifact, so the script mirrors the CLI's clock with one extra frame.
    { name: 'mix', cli: ['--pointer=move@200,120', '--pointer=down@200,120', '--advance=3'], clone: [{ op: 'pointer', kind: 'move', x: 200, y: 120 }, { op: 'pointer', kind: 'down', x: 200, y: 120 }, { op: 'frames', n: 4 }] },
    { name: 'leave', cli: ['--pointer=move@200,120', '--advance=30', '--pointer=move@20,20', '--advance=30'], clone: [{ op: 'pointer', kind: 'move', x: 200, y: 120 }, { op: 'frames', n: 30 }, { op: 'pointer', kind: 'move', x: 20, y: 20 }, { op: 'frames', n: 30 }] },
  ],
  blend: [
    { name: 'a000', cli: ['--data=mix=0', '--advance=10'], clone: [{ op: 'vm', prop: 'mix', value: 0 }, { op: 'frames', n: 10 }] },
    { name: 'a025', cli: ['--data=mix=0.25', '--advance=10'], clone: [{ op: 'vm', prop: 'mix', value: 0.25 }, { op: 'frames', n: 10 }] },
    { name: 'a050', cli: ['--data=mix=0.5', '--advance=10'], clone: [{ op: 'vm', prop: 'mix', value: 0.5 }, { op: 'frames', n: 10 }] },
    { name: 'a075', cli: ['--data=mix=0.75', '--advance=10'], clone: [{ op: 'vm', prop: 'mix', value: 0.75 }, { op: 'frames', n: 10 }] },
    { name: 'a100', cli: ['--data=mix=1', '--advance=10'], clone: [{ op: 'vm', prop: 'mix', value: 1 }, { op: 'frames', n: 10 }] },
    { name: 'clamp', cli: ['--data=mix=1.5', '--advance=10'], clone: [{ op: 'vm', prop: 'mix', value: 1.5 }, { op: 'frames', n: 10 }] },
    { name: 'midrun', cli: ['--advance=5', '--data=mix=0.5', '--advance=10'], clone: [{ op: 'frames', n: 5 }, { op: 'vm', prop: 'mix', value: 0.5 }, { op: 'frames', n: 10 }] },
  ],
  toggle: [
    { name: 'off', cli: ['--advance=30'], clone: [{ op: 'frames', n: 30 }] },
    { name: 'on', cli: ['--pointer=click@172,100', '--advance=30'], clone: [{ op: 'pointer', kind: 'click', x: 172, y: 100 }, { op: 'frames', n: 30 }] },
    { name: 'off-again', cli: ['--pointer=click@172,100', '--advance=30', '--pointer=click@228,100', '--advance=30'], clone: [{ op: 'pointer', kind: 'click', x: 172, y: 100 }, { op: 'frames', n: 30 }, { op: 'pointer', kind: 'click', x: 228, y: 100 }, { op: 'frames', n: 30 }] },
    { name: 'mid', cli: ['--pointer=click@172,100', '--advance=4'], clone: [{ op: 'pointer', kind: 'click', x: 172, y: 100 }, { op: 'frames', n: 4 }] },
  ],
  conv: [
    // Converters (rea/tools/sm-doc.mjs buildConvDoc): range-mapper properties all get `r`, each
    // math-op property gets its own value; the CLI receives one --data per property.
    ...CONV_CASES.map(([name, r, ops]) => {
      const data = {};
      for (const p of CONV_RANGE_PROPS) data[p] = r;
      for (const [k, v] of Object.entries(ops)) data[`op_${k}`] = v;
      const entries = Object.entries(data);
      return {
        name,
        cli: [...entries.flatMap(([k, v]) => [`--data=${k}=${v}`]), '--advance=10'],
        clone: [...entries.map(([k, v]) => ({ op: 'vm', prop: k, value: v })), { op: 'frames', n: 10 }],
      };
    }),
  ],
  joy: [
    { name: 'base', cli: ['--advance=10'], clone: [{ op: 'frames', n: 10 }] },
    { name: 'drag-ne', cli: ['--pointer=drag@200,200>260,140:4', '--advance=2'], clone: [{ op: 'pointer', kind: 'drag', x: 200, y: 200, x2: 260, y2: 140, steps: 4 }, { op: 'frames', n: 2 }] },
    { name: 'drag-sw', cli: ['--pointer=drag@200,200>100,300:4', '--advance=2'], clone: [{ op: 'pointer', kind: 'drag', x: 200, y: 200, x2: 100, y2: 300, steps: 4 }, { op: 'frames', n: 2 }] },
    { name: 'tilt-mid', cli: ['--data=tilt=2.5', '--advance=10'], clone: [{ op: 'vm', prop: 'tilt', value: 2.5 }, { op: 'frames', n: 10 }] },
    { name: 'tilt-high', cli: ['--data=tilt=7.5', '--advance=10'], clone: [{ op: 'vm', prop: 'tilt', value: 7.5 }, { op: 'frames', n: 10 }] },
  ],
  // One-sided transition mixing (sm-doc.mjs buildMixDoc / buildMixAnimDoc; probe: rea/tools/probe-mix.mjs).
  // Dot rest (60, 180); state A animates only x, state B only y = 60; 200 ms linear mixes.
  mix: [
    // A -> B with go as the starting value: outgoing-only x holds at 300, incoming-only y blends from rest.
    ...[1, 3, 6, 9, 12, 13, 30].map((n) => ({
      name: `fwd${String(n).padStart(2, '0')}`,
      cli: ['--data=go=1', `--advance=${n}`],
      clone: [{ op: 'vm', prop: 'go', value: 1 }, { op: 'frames', n }],
    })),
    // Settle in B, then go = 0 (a mid-run --data step) and mix B -> A: x is now incoming-only and blends
    // from the held 300, y is outgoing-only and keeps its 60.
    ...[1, 3, 6, 9, 12, 20].map((n) => ({
      name: `back${String(n).padStart(2, '0')}`,
      cli: ['--data=go=1', '--advance=40', '--data=go=0', `--advance=${n}`],
      clone: [{ op: 'vm', prop: 'go', value: 1 }, { op: 'frames', n: 40 }, { op: 'vm', prop: 'go', value: 0 }, { op: 'frames', n }],
    })),
  ],
  mixanim: [
    // A (x ramps 60 -> 300 over 60 frames) runs, then go = 1 mixes into B (200 ms) and B returns to A on
    // its exit time (200 ms). A `--data` placed after an advance also advances the clips by one frame
    // (mid-run step), so the clone script first runs one extra frame to reach the same outgoing-clip time.
    ...[1, 3, 6, 9, 12, 13, 15, 18, 20, 24, 25, 28, 30, 36, 37].map((m) => ({
      name: `a20b+m${String(m).padStart(2, '0')}`,
      cli: ['--advance=20', '--data=go=1', `--advance=${m}`],
      clone: [{ op: 'frames', n: 21 }, { op: 'vm', prop: 'go', value: 1 }, { op: 'frames', n: m }],
    })),
    ...[1, 6, 12, 13, 18, 24, 37].map((m) => ({
      name: `a40b+m${String(m).padStart(2, '0')}`,
      cli: ['--advance=40', '--data=go=1', `--advance=${m}`],
      clone: [{ op: 'frames', n: 41 }, { op: 'vm', prop: 'go', value: 1 }, { op: 'frames', n: m }],
    })),
  ],
  // Data bind on the artboard background fill (sm-doc.mjs buildBgDoc; probe: rea/tools/probe-bgfill.mjs).
  // `--data=bg=<AARRGGBB | RRGGBB>`; the clone view model stores '#rrggbbaa'. Only opaque colours are
  // compared: the CLI flattens a semi-transparent background over its own screenshot base (rgb 29,29,29).
  bg: [
    { name: 'default', cli: ['--advance=4'], clone: [{ op: 'frames', n: 4 }] },
    { name: 'red', cli: ['--data=bg=FF0000', '--advance=4'], clone: [{ op: 'vm', prop: 'bg', value: '#ff0000ff' }, { op: 'frames', n: 4 }] },
    { name: 'green', cli: ['--data=bg=00FF00', '--advance=4'], clone: [{ op: 'vm', prop: 'bg', value: '#00ff00ff' }, { op: 'frames', n: 4 }] },
    { name: 'argb', cli: ['--data=bg=FF112233', '--advance=4'], clone: [{ op: 'vm', prop: 'bg', value: '#112233ff' }, { op: 'frames', n: 4 }] },
    { name: 'midrun', cli: ['--advance=5', '--data=bg=0000FF', '--advance=4'], clone: [{ op: 'frames', n: 5 }, { op: 'vm', prop: 'bg', value: '#0000ffff' }, { op: 'frames', n: 4 }] },
    { name: 'twice', cli: ['--data=bg=FF0000', '--advance=2', '--data=bg=00FF00', '--advance=4'], clone: [{ op: 'vm', prop: 'bg', value: '#ff0000ff' }, { op: 'frames', n: 2 }, { op: 'vm', prop: 'bg', value: '#00ff00ff' }, { op: 'frames', n: 4 }] },
  ],
};

function builtLine(stderr) {
  const m = /built \(([^)]*)\)/.exec(stderr);
  return m ? m[1] : '';
}

export async function runScenario(name, opts = {}) {
  const cases = SCENARIOS[name];
  if (!cases) throw new Error(`unknown scenario ${name}`);
  const dir = resolve(oracleRoot, `sm-${name}`);
  mkdirSync(dir, { recursive: true });
  const docUrl = `/rea/oracle/sm-${name}.json`;
  const rows = [];
  // clone renders in one browser session
  let cloneRenders = [];
  if (!opts.noClone) {
    const jobs = cases.map((c) => ({ script: c.clone, out: resolve(dir, `clone-${c.name}.png`) }));
    cloneRenders = await renderMachineFrames({ docUrl, jobs, scale: 1, root: opts.root });
  }
  for (let i = 0; i < cases.length; i += 1) {
    const c = cases[i];
    const cliOut = resolve(dir, `cli-${c.name}.png`);
    const r = runRive([dir, ...c.cli, `--screenshot=${cliOut}`], { timeout: 60000 });
    const cloneInfo = cloneRenders[i] || null;
    let diff = null;
    let cliOk = existsSync(cliOut);
    if (cliOk && !opts.noClone && cloneInfo) {
      const a = readPng(cloneInfo.out); const b = readPng(cliOut);
      diff = diffImages(a, b);
      if (opts.diff) writePng(resolve(dir, `diff-${c.name}.png`), diffImage(a, b));
    }
    rows.push({
      case: c.name, status: r.status, built: builtLine(r.stderr),
      cli: cliOk, state: cloneInfo ? cloneInfo.layers.map((l) => l.stateId) : null,
      joysticks: cloneInfo ? cloneInfo.joysticks : null,
      mean: diff ? Number(diff.mean.toFixed(3)) : null, pctOver: diff ? Number(diff.pctOver.toFixed(3)) : null,
      bbox: diff ? diff.bbox : null, size: diff ? [diff.w, diff.h] : null,
      stderr: r.status !== 0 ? r.stderr.split('\n').slice(-6).join(' | ') : '',
    });
  }
  return rows;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const diff = args.includes('--diff'); const noClone = args.includes('--no-clone');
  const names = args.filter((a) => !a.startsWith('--'));
  const all = names.length ? names : Object.keys(SCENARIOS);
  const report = {};
  let grandMean = 0; let grandN = 0; let failures = 0;
  for (const name of all) {
    const rows = await runScenario(name, { diff, noClone });
    report[name] = rows;
    console.log(`== ${name}`);
    for (const r of rows) {
      if (r.status !== 0 || (r.mean != null && r.mean > 2)) failures += 1;
      const m = r.mean == null ? 'n/a' : r.mean.toFixed(2);
      if (r.mean != null) { grandMean += r.mean; grandN += 1; }
      console.log(`  ${r.case.padEnd(10)} cli=${r.status} built=[${r.built}] mean=${m} >24=${r.pctOver ?? 'n/a'}% bbox=${r.bbox ? r.bbox.join(',') : '-'} ${r.stderr ? 'ERR ' + r.stderr : ''}`);
    }
  }
  if (grandN) console.log(`AVERAGE mean over ${grandN} captures: ${(grandMean / grandN).toFixed(3)}`);
  writeFileSync(resolve(oracleRoot, 'sm-report.json'), JSON.stringify(report, null, 1), 'utf8');
  process.exit(failures ? 1 : 0);
}
