#!/usr/bin/env node
// Drive the stock REA Windows desktop capture (`rea capture-desktop-application`)
// with stdin checkpoints, against a local desktop executable.
//
// Protocol (from REA dist/desktop/DesktopSessionRequests.js + WindowsDesktopSession.ts):
//   stdin line "checkpoint <name>"  -> record windows + state right now
//   stdin line ""                   -> same, auto-named
//   stdin line "stop"               -> finish (also EOF)
//   stderr lines {"rea_progress":{...}} -> progress; event.kind "window_open" when the app window is seen
//   stdout -> final JSON result (capture.json path, summary, cleanup)
//
// Usage:
//   node rea/tools/rea-desktop-capture.mjs --exe <path.exe> --out <newDir> [--settle=6000] [--hold=4000]
//        [--grace=60000] [--maxDuration=150] [--rea=D:/REA/scripts/rea.mjs]
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const raw = argv[i];
  const m = raw.match(/^--([^=]+)(?:=(.*))?$/s);
  if (!m) continue;
  if (m[2] !== undefined) args[m[1]] = m[2];
  else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) args[m[1]] = argv[++i];
  else args[m[1]] = 'true';
}
if (!args.exe || !args.out) {
  console.error('usage: node rea/tools/rea-desktop-capture.mjs --exe <path.exe> --out <newDir> [--settle=6000] [--hold=4000] [--grace=60000] [--maxDuration=150] [--rea=D:/REA/scripts/rea.mjs]');
  process.exit(2);
}
const exe = resolve(args.exe);
const out = resolve(root, args.out);
const rea = resolve(args.rea ?? 'D:/REA/scripts/rea.mjs');
const settleMs = Number(args.settle ?? 6000);
const holdMs = Number(args.hold ?? 4000);
const graceMs = Number(args.grace ?? 60000);
const maxDuration = Number(args.maxDuration ?? 150);
const extra = (args.arg ?? '').split('|').filter(Boolean);
// --userProfile=<dir>: launch with another Windows profile as the host profile (USERPROFILE/HOME/APPDATA/
// LOCALAPPDATA). Our own shell runs under a cloned AppCloner profile, where MSIX apps (Rive) are not signed in.
// REA's Windows session launches the exe as its own child with the caller's environment (minus AGENTENV_*).
const profileOverride = args.userProfile && args.userProfile !== 'true'
  ? {
      USERPROFILE: resolve(args.userProfile),
      HOME: resolve(args.userProfile),
      APPDATA: resolve(args.userProfile, 'AppData', 'Roaming'),
      LOCALAPPDATA: resolve(args.userProfile, 'AppData', 'Local'),
    }
  : {};
if (Object.keys(profileOverride).length) console.log(`[drive] profile override: USERPROFILE=${profileOverride.USERPROFILE}`);
const logPath = out + '.log';
const tmp = resolve(root, 'rea/captures/_tmp');

if (!existsSync(exe)) {
  console.error(`executable not found: ${exe}`);
  process.exit(2);
}
if (existsSync(out) && readdirSync(out).length > 0) {
  console.error(`output directory exists and is not empty: ${out}`);
  process.exit(2);
}
mkdirSync(out, { recursive: true });
mkdirSync(tmp, { recursive: true });

const cliArgs = [
  rea, 'capture-desktop-application',
  '--executable', exe,
  '--output', out,
  '--max-duration-seconds', String(maxDuration),
  '--max-entries', '80000',
  '--max-file-bytes', '33554432',
  '--max-content-bytes', '268435456',
  ...(args.statePath ?? '').split('|').filter(Boolean).flatMap((p) => ['--state-path', p]),
  ...(args.exclude ?? '').split('|').filter(Boolean).flatMap((p) => ['--exclude', p]),
  ...extra.flatMap((a) => ['--argument', a]),
  '--format', 'json',
];

const log = [];
const say = (s) => { log.push(s); console.log(s.length > 400 ? s.slice(0, 400) + ' …' : s); };
say(`[drive] ${new Date().toISOString()} rea capture-desktop-application --executable ${exe} --output ${out}`);
say(`[drive] settle=${settleMs}ms hold=${holdMs}ms grace=${graceMs}ms maxDuration=${maxDuration}s`);

const child = spawn(process.execPath, cliArgs, {
  cwd: root,
  env: { ...process.env, ...profileOverride, TEMP: tmp, TMP: tmp },
  stdio: ['pipe', 'pipe', 'pipe'],
  windowsHide: true,
});

const t0 = Date.now();
let stdout = '';
let stderrRest = '';
let outBuf = '';
const timers = [];
let sentCheckpoint = false;
let sentStop = false;
let windowSeen = false;

const send = (line) => {
  if (child.stdin.writable) {
    child.stdin.write(line + '\n');
    say(`[drive] +${Date.now() - t0}ms stdin> ${JSON.stringify(line)}`);
  }
};

const takeShot = (file, mode) => {
  // Screenshot the real window (rea/win-shot.ps1: PrintWindow, or CopyFromScreen for Flutter surfaces).
  try {
    const r = spawnSync('powershell', ['-NoProfile', '-File', resolve(root, 'rea/win-shot.ps1'), '-ProcessName', args.process ?? 'Rive', '-Out', resolve(root, file), ...(mode ? ['-Mode', mode] : [])], { encoding: 'utf8', timeout: Number(args.ciTimeout ?? 120000) });
    say(`[drive] +${Date.now() - t0}ms shot ${file}: ${String(r.stdout ?? '').replace(/\s+/g, ' ').trim().slice(0, 260)}`);
  } catch (e) { say(`[drive] shot failed: ${e.message}`); }
};

const runInput = (action, a) => {
  // Drive the captured window like a user (rea/win-input.ps1, window-relative coords).
  // Each step is a fresh PowerShell + Add-Type compile: 2-3 s idle, but on a loaded machine csc can take 10-30 s.
  // The old 30 s spawnSync timeout silently killed input steps (desktop-rea-e2e-03: the first two clicks never
  // ran). Steps are scheduled by due time and run in order; a slow call delays the following ones, never reorders.
  const ciTimeout = Number(args.ciTimeout ?? 120000);
  const p = (args.process ?? 'Rive');
  let cli;
  if (action === 'click' || action === 'dblclick' || action === 'rclick' || action === 'move') cli = ['-Action', action, '-X', a[0], '-Y', a[1]];
  else if (action === 'drag') cli = ['-Action', 'drag', '-X', a[0], '-Y', a[1], '-ToX', a[2], '-ToY', a[3]];
  else if (action === 'key' || action === 'type') cli = ['-Action', action, '-Text', a.join(':')];
  else { say(`[drive] unknown --do action ${action}`); return; }
  try {
    const r = spawnSync('powershell', ['-NoProfile', '-File', resolve(root, 'rea/win-input.ps1'), '-ProcessName', p, ...cli], { encoding: 'utf8', timeout: ciTimeout });
    say(`[drive] +${Date.now() - t0}ms do ${action} ${a.join(' ')}: ${String(r.stdout ?? '').replace(/\s+/g, ' ').trim().slice(0, 160)}`);
  } catch (e) { say(`[drive] do ${action} failed: ${e.message}`); }
};

const scheduleAfterWindow = () => {
  // --do=<delayMs>:<action>[:<arg>...]|...  (input steps relative to window_open; shot:<path>[:mode] also allowed)
  for (const spec of (args.do ?? '').split('|').filter(Boolean)) {
    const parts = spec.split(':');
    const delay = Number(parts.shift());
    const action = parts.shift();
    timers.push(setTimeout(() => {
      if (sentStop) return;
      if (action === 'shot') takeShot(parts[0], parts[1]);
      else if (action === 'checkpoint') { sentCheckpoint = true; send(`checkpoint ${parts[0] ?? 'step'}`); }
      else runInput(action, parts);
    }, Number.isFinite(delay) ? delay : 0));
  }
  // --shots=<delayMs>:<path>[:mode]|...  (delays are relative to window_open)
  for (const spec of (args.shots ?? '').split('|').filter(Boolean)) {
    const [delay, file, mode] = spec.split(':');
    timers.push(setTimeout(() => takeShot(file, mode), Number(delay)));
  }
  timers.push(setTimeout(() => {
    if (sentStop) return;
    if (args.shot) takeShot(args.shot, args.shotMode);
    sentCheckpoint = true;
    send(`checkpoint home`);
    timers.push(setTimeout(() => {
      if (sentStop) return;
      sentStop = true;
      send('stop');
      try { child.stdin.end(); } catch {}
    }, holdMs));
  }, settleMs));
};

child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
child.stderr.on('data', (d) => {
  outBuf += d.toString('utf8');
  let i;
  while ((i = outBuf.indexOf('\n')) >= 0) {
    const line = outBuf.slice(0, i).replace(/\r$/, '');
    outBuf = outBuf.slice(i + 1);
    if (!line.trim()) continue;
    log.push(`[stderr] +${Date.now() - t0}ms ${line}`);
    let ev;
    try { ev = JSON.parse(line)?.rea_progress; } catch {}
    if (ev) {
      const kind = ev.event?.kind;
      say(`[drive] +${Date.now() - t0}ms progress: ${String(ev.message ?? '').slice(0, 200)}${kind ? ` {${kind}}` : ''}`);
      if (kind === 'window_open' && !windowSeen) {
        windowSeen = true;
        scheduleAfterWindow();
      }
    } else {
      say(`[stderr] +${Date.now() - t0}ms ${line}`);
    }
  }
});

// Fallback: no window seen within grace -> take whatever state exists, then stop.
timers.push(setTimeout(() => {
  if (windowSeen || sentStop) return;
  say(`[drive] +${Date.now() - t0}ms grace expired without a window; requesting after-grace then stop`);
  sentCheckpoint = true;
  send('checkpoint after-grace');
  timers.push(setTimeout(() => {
    if (sentStop) return;
    sentStop = true;
    send('stop');
    try { child.stdin.end(); } catch {}
  }, holdMs));
}, graceMs));

// Hard stop so the driver can never hang.
const hard = setTimeout(() => {
  say(`[drive] +${Date.now() - t0}ms hard timeout; killing capture process`);
  try { child.kill(); } catch {}
}, (maxDuration + 30) * 1000);

child.on('error', (e) => { say(`[drive] spawn error: ${e.message}`); });

child.on('close', (code) => {
  clearTimeout(hard);
  for (const t of timers) clearTimeout(t);
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  say(`[drive] exit ${code} after ${elapsed}s`);
  let summary = null;
  try { summary = JSON.parse(stdout); } catch {}
  if (summary) {
    if (summary.data) summary = summary.data;
    say(`[drive] result keys: ${Object.keys(summary).join(', ')}`);
  } else {
    say(`[drive] stdout (not JSON, ${stdout.length} chars): ${stdout.slice(0, 600)}`);
  }
  // Capture output written before we add the drive log.
  writeFileSync(logPath, log.join('\n') + '\n', 'utf8');
  // Save the parsed result next to the log for later inspection.
  try {
    const cj = join(out, 'capture.json');
    if (existsSync(cj)) {
      const cap = JSON.parse(readFileSync(cj, 'utf8'));
      const brief = describeCapture(cap, out);
      writeFileSync(out + '.summary.txt', brief + '\n', 'utf8');
      console.log(brief);
    }
  } catch (e) {
    console.error('[drive] summary failed: ' + e.message);
  }
  process.exit(code === 0 ? 0 : 1);
});

function describeCapture(cap, dir) {
  const lines = [];
  const top = Object.keys(cap);
  lines.push(`capture.json keys: ${top.join(', ')}`);
  for (const k of top) {
    const v = cap[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) lines.push(`  ${k}: {${Object.keys(v).slice(0, 14).join(', ')}}`);
    else if (Array.isArray(v)) lines.push(`  ${k}: [${v.length}]`);
    else lines.push(`  ${k}: ${String(v).slice(0, 120)}`);
  }
  const cps = cap.checkpoints ?? cap.session?.checkpoints;
  if (Array.isArray(cps)) {
    cps.forEach((c, i) => {
      const ks = Object.keys(c);
      lines.push(`checkpoint[${i}] name=${c.name ?? c.label ?? '?'} keys=${ks.join(',')}`);
    });
  }
  const files = [];
  const walk = (d, depth) => {
    if (depth > 2) return;
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      const s = statSync(p);
      if (s.isDirectory()) walk(p, depth + 1);
      else files.push(`${p.slice(dir.length + 1)} (${s.size} B)`);
    }
  };
  walk(dir, 0);
  lines.push(`output files: ${files.length}`);
  files.slice(0, 40).forEach((f) => lines.push(`  ${f}`));
  if (files.length > 40) lines.push(`  … and ${files.length - 40} more`);
  return lines.join('\n');
}
