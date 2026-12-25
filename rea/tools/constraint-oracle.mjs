// Constraint oracle: every doc of rea/tools/constraint-doc.mjs is rendered frame by frame through the official
// Rive CLI (RML export) and the clone's own scene renderer (public/v2-render.html) and pixel-compared.
//   node rea/tools/constraint-oracle.mjs [basic follow ik] [--diff] [--no-clone]
// Needs the static server on 4183 (rea/ensure-servers.ps1) for the clone renders; the CLI runs standalone.
// Outputs: rea/oracle/con-<name>/{cli,clone,diff}-fNNN.png + con-report.json
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runRive } from './rive.mjs';
import { renderDocFrames } from './render-doc.mjs';
import { renderMachineFrames } from './render-machine.mjs';
import { readPng, writePng } from './png.mjs';
import { diffImages, diffImage } from './compare-frames.mjs';
import { CONSTRAINT_DOCS, writeConstraintDocs } from './constraint-doc.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const oracleRoot = resolve(here, '..', 'oracle');
const stamp = (f) => String(f).padStart(3, '0');

export async function runConstraintOracle(opts = {}) {
  const names = opts.names && opts.names.length ? opts.names : Object.keys(CONSTRAINT_DOCS);
  const info = writeConstraintDocs(oracleRoot, oracleRoot);
  const report = {};
  let sum = 0; let n = 0; let failures = 0;
  for (const name of names) {
    const frames = CONSTRAINT_DOCS[name].frames;
    const dir = resolve(oracleRoot, `con-${name}`);
    mkdirSync(dir, { recursive: true });
    let cloneRenders = [];
    if (!opts.noClone) {
      // Docs flagged `machine` need the clone's runtime for their view model data binds (strength, copyFactor...);
      // the state-machine harness steps f frames at 60 fps, mirroring the CLI's --advance=f on the same machine.
      cloneRenders = CONSTRAINT_DOCS[name].machine
        ? await renderMachineFrames({
          docUrl: `/rea/oracle/con-${name}.json`,
          jobs: frames.map((f) => ({ script: f ? [{ op: 'frames', n: f }] : [], out: resolve(dir, `clone-f${stamp(f)}.png`) })),
        })
        : await renderDocFrames({
          docUrl: `/rea/oracle/con-${name}.json`,
          jobs: frames.map((f) => ({ anim: 'Main', frame: f, out: resolve(dir, `clone-f${stamp(f)}.png`) })),
        });
    }
    console.log(`== ${name} (${info[name].rmlBytes} bytes RML -> ${info[name].projDir})`);
    const rows = [];
    for (let i = 0; i < frames.length; i += 1) {
      const f = frames[i];
      const cliOut = resolve(dir, `cli-f${stamp(f)}.png`);
      const args = [info[name].projDir, ...(f ? [`--advance=${f}`] : []), `--screenshot=${cliOut}`];
      const r = runRive(args, { timeout: 60000 });
      const cliOk = r.status === 0 && existsSync(cliOut);
      let mean = null; let pctOver = null; let bbox = null;
      if (cliOk && !opts.noClone && cloneRenders[i]) {
        const a = readPng(resolve(cloneRenders[i].out)); const b = readPng(cliOut);
        const diff = diffImages(a, b);
        mean = Number(diff.mean.toFixed(3)); pctOver = Number(diff.pctOver.toFixed(3)); bbox = diff.bbox;
        if (opts.diff) writePng(resolve(dir, `diff-f${stamp(f)}.png`), diffImage(a, b));
        sum += diff.mean; n += 1;
        if (diff.mean > 2) failures += 1;
      }
      if (!cliOk) failures += 1;
      const stderr = r.status !== 0 ? r.stderr.split('\n').slice(-6).join(' | ') : '';
      const built = /built \(([^)]*)\)/.exec(r.stderr)?.[1] || '';
      rows.push({ frame: f, cli: cliOk, built, mean, pctOver, bbox, stderr });
      console.log(`  f${stamp(f)} cli=${cliOk ? 'ok' : 'FAIL'} mean=${mean ?? 'n/a'} >24=${pctOver ?? 'n/a'}% bbox=${bbox ? bbox.join(',') : '-'} ${stderr ? 'ERR ' + stderr : ''}`);
    }
    report[name] = rows;
  }
  if (n) console.log(`AVERAGE mean over ${n} captures: ${(sum / n).toFixed(3)}`);
  writeFileSync(resolve(oracleRoot, 'con-report.json'), JSON.stringify(report, null, 1), 'utf8');
  return { report, failures, average: n ? sum / n : null };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const names = args.filter((a) => !a.startsWith('--'));
  const { failures } = await runConstraintOracle({ names, diff: args.includes('--diff'), noClone: args.includes('--no-clone') });
  process.exit(failures ? 1 : 0);
}
