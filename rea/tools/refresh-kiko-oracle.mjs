// Regenerate the generator Kiko oracle frames from the generator documents themselves:
//   rea/oracle/kiko-idle  (buildKiko() with Entry -> Idle)   frames 0, 12, 30, 60, 72, 90
//   rea/oracle/kiko-wave  (buildKiko() with Entry -> Wave)   frames 0, 20, 30, 40, 64, 82
// For every frame:
//   cli-fNNN.png       fresh official Rive CLI frame of the generator project (--advance=N)
//   (clone frame)      the clone renderer on public/v2-kiko.json (the generator document) at the same frame
//   diff/diff-fNNN.png clone vs CLI difference image
// and prints the clone-vs-CLI numbers. The UI-authored character is validated separately by
// rea/v2-tests/kiko-validate.mjs (its frames and diffs live in rea/oracle/kiko-ui-doc/validate/).
//
//   node rea/tools/refresh-kiko-oracle.mjs [--no-clone]      (the clone part needs :4183 up)
import { mkdirSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { runRive } from './rive.mjs';
import { renderDocFrames } from './render-doc.mjs';
import { readPng, writePng } from './png.mjs';
import { diffImages, diffImage } from './compare-frames.mjs';
import { ROOT } from '../v2-drive.mjs';

const NO_CLONE = process.argv.includes('--no-clone');
const TMP = resolve(ROOT, 'rea', 'captures', '_oracle-refresh');
rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const nn = (f) => String(f).padStart(3, '0');

const ORACLES = [
  { dir: resolve(ROOT, 'rea', 'oracle', 'kiko-idle'), label: 'kiko-idle', anim: 'Idle', frames: [0, 12, 30, 60, 72, 90] },
  { dir: resolve(ROOT, 'rea', 'oracle', 'kiko-wave'), label: 'kiko-wave', anim: 'Wave', frames: [0, 20, 30, 40, 64, 82] },
];

for (const o of ORACLES) {
  const diffDir = join(o.dir, 'diff'); mkdirSync(diffDir, { recursive: true });
  const tmpDir = join(TMP, o.label); mkdirSync(tmpDir, { recursive: true });
  let built = null; let cliOk = true;
  for (const f of o.frames) {
    const tmp = join(tmpDir, `cli-f${nn(f)}.png`);
    const r = runRive([o.dir, `--advance=${f}`, `--screenshot=${tmp}`], { cwd: o.dir, timeout: 120000 });
    if (r.status !== 0 || !existsSync(tmp)) { cliOk = false; console.error(`${o.label} f${nn(f)}: CLI exit ${r.status} ${(r.stderr || '').slice(-200)}`); continue; }
    built = (/built \(([^)]*)\)/.exec(r.stderr || '') || [])[1] || built;
    copyFileSync(tmp, join(o.dir, `cli-f${nn(f)}.png`));
  }
  console.log(`${o.label}: CLI build ${built} — ${o.frames.length} frames refreshed`);
  if (NO_CLONE || !cliOk) continue;
  const jobs = o.frames.map((f) => ({ anim: o.anim, frame: f, out: join(tmpDir, `clone-f${nn(f)}.png`) }));
  await renderDocFrames({ docUrl: '/public/v2-kiko.json', jobs, scale: 1 });
  for (const f of o.frames) {
    const clone = join(tmpDir, `clone-f${nn(f)}.png`); const cli = join(o.dir, `cli-f${nn(f)}.png`);
    if (!existsSync(clone)) { console.error(`${o.label} f${nn(f)}: clone frame missing`); process.exitCode = 1; continue; }
    const d = diffImages(readPng(clone), readPng(cli));
    writePng(join(diffDir, `diff-f${nn(f)}.png`), diffImage(readPng(clone), readPng(cli)));
    console.log(`  ${o.label} f${nn(f)}: clone vs CLI mean ${d.mean.toFixed(4)} pctOver ${d.pctOver.toFixed(3)}% bbox ${JSON.stringify(d.bbox)}`);
  }
}
rmSync(TMP, { recursive: true, force: true });
