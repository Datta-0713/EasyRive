// Run the official Rive CLI (the oracle) from Node without a console attach.
//   node rea/tools/rive.mjs <projectDir> [--screenshot=out.png] [--commands] [-- ...extra]
//   echo "advance 1\nscreenshot f1.png" | node rea/tools/rive.mjs <dir> --commands
// Exit code mirrors the CLI; stdout/stderr are printed after the process ends.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const RIVE_BIN = path.join(os.homedir(), '.rive', 'bin', 'rive.exe');

export function runRive(args, opts = {}) {
  if (!existsSync(RIVE_BIN)) throw new Error(`Rive CLI not found at ${RIVE_BIN}`);
  const r = spawnSync(RIVE_BIN, args, {
    cwd: opts.cwd || process.cwd(),
    input: opts.input,
    encoding: 'utf8',
    timeout: opts.timeout || 60000,
    windowsHide: true,
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  const [, , dir, ...rest] = process.argv;
  const r = runRive([dir, ...rest], { input: process.stdin.isTTY ? undefined : undefined });
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  if (r.error) { console.error(String(r.error)); process.exit(1); }
  process.exit(r.status ?? 0);
}
