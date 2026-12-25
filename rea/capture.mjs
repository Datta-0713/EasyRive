// Run an Ultimate-REA-compatible browser scenario through the packaged stock REA CLI
// (the same engine Ultimate REA's stock bridge wraps) and extract its artifacts.
//
// Usage: node rea/capture.mjs <scenario.json> <outDir>
//   -> writes rea/captures/<name>.run.json (raw --json --full-output envelope)
//   -> extracts screenshots / dom.html / accessibility.txt / console.json into <outDir>
//
// Notes (observed environment constraints, documented in RESEARCH-PAPER.md):
//  - Ultimate REA's `stock command` bridge allowlist omits capture-browser-scenario, so we
//    invoke the packaged rea-agents CLI directly.
//  - The packaged CLI's Windows native self-test fails when TEMP points through the AppCloner
//    junction (reparse tag 2684354563); TEMP/TMP are redirected to a plain NTFS folder.
//  - `--detail` accepts only complete|summary; we use complete + --full-output.
import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const [, , scenarioPath, outDirArg] = process.argv;
if (!scenarioPath || !outDirArg) {
  console.error('usage: node rea/capture.mjs <scenario.json> <outDir>');
  process.exit(2);
}
const outDir = resolve(root, outDirArg);
const name = outDir.split(/[\\/]/).pop();
const runPath = join(root, 'rea', 'captures', `${name}.run.json`);
const tmpDir = join(root, 'rea', '.tmp');
mkdirSync(tmpDir, { recursive: true });
mkdirSync(dirname(runPath), { recursive: true });

const npmRoot = spawnSync('npm', ['root', '-g'], { encoding: 'utf8', shell: true }).stdout.trim().split(/\r?\n/).pop();
const cli = join(npmRoot, 'rea-agents', 'scripts', 'rea.mjs');
if (!existsSync(cli)) { console.error('packaged rea-agents CLI not found at', cli); process.exit(1); }

const scenario = resolve(root, scenarioPath);
console.log('capturing', scenarioPath, '->', runPath);
const res = spawnSync(process.execPath, [cli, 'capture-browser-scenario', scenario, '--detail', 'complete', '--json', '--full-output'], {
  cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
  env: { ...process.env, TEMP: tmpDir, TMP: tmpDir },
});
const stdout = res.stdout ?? '';
writeFileSync(runPath, stdout, 'utf8');
if (res.stderr && res.stderr.trim()) console.error('stderr:', res.stderr.trim().slice(0, 800));

let ok = false;
try { ok = JSON.parse(stdout.slice(stdout.indexOf('{'))).ok === true; } catch { ok = false; }
if (res.status !== 0 || !ok) {
  console.error('capture failed, exit', res.status, '-', stdout.trim().slice(0, 700));
  process.exit(1);
}

const ext = spawnSync(process.execPath, [join(here, 'extract-scenario.mjs'), runPath, outDir], { cwd: root, encoding: 'utf8' });
process.stdout.write(ext.stdout ?? '');
process.stderr.write(ext.stderr ?? '');
process.exit(ext.status ?? 0);
