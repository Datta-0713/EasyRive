// Compare two extracted capture Evidence documents through Ultimate REA's stock bridge:
//   node rea/compare-captures.mjs <before/evidence.json> <after/evidence.json> [out.json]
// `compare-web-captures` wants Evidence references, either inline Evidence documents or
// { kind: "evidence-file", path, evidence_id } pointers. We pass evidence-file pointers
// because the full documents embed base64 screenshots.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [, , beforePath, afterPath, outPath] = process.argv;
if (!beforePath || !afterPath) { console.error('usage: node rea/compare-captures.mjs <before/evidence.json> <after/evidence.json> [out.json]'); process.exit(2); }
const ref = (p) => {
  const abs = resolve(p);
  const ev = JSON.parse(readFileSync(abs, 'utf8'));
  return { kind: 'evidence-file', path: abs, evidence_id: ev.evidence_id };
};
// The bridge takes an array of CLI argument strings; the command itself parses each
// JSON argument, so each evidence reference is serialised as its own string.
const args = JSON.stringify([JSON.stringify(ref(beforePath)), JSON.stringify(ref(afterPath))]);
const res = spawnSync(process.execPath, ['D:/REA/ultimate/cli.mjs', 'stock', 'command', 'compare-web-captures', '--args', args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
// The bridge may print its JSON envelope on stdout or stderr depending on outcome.
const out = ((res.stdout ?? '') + (res.stderr ?? '')).replace(/^\uFEFF/, '');
let doc; try { doc = JSON.parse(out.slice(out.indexOf('{'))); } catch { doc = null; }
if (outPath) writeFileSync(outPath, out);
if (!doc || doc.ok === false) {
  // The bridge wraps the command's own error; dig out the deepest `details` payload.
  let deep = doc?.error ?? doc;
  for (let i = 0; i < 6 && deep && typeof deep === 'object'; i += 1) {
    if (deep.issues) break;
    deep = deep.details ?? deep.result ?? deep.cause ?? null;
  }
  console.log('compare-web-captures failed:', deep && deep.issues ? JSON.stringify(deep.issues).slice(0, 1100) : (out.slice(0, 400) || res.stderr?.slice(0, 400)));
  process.exit(1);
}
const d = doc.data ?? doc;
const result = d.result ?? d;
console.log('ok:', doc.ok, '| keys:', Object.keys(result).join(', '));
const compact = (v) => {
  if (Array.isArray(v)) return `${v.length} items` + (v.length ? ` e.g. ${JSON.stringify(v[0]).slice(0, 160)}` : '');
  if (v && typeof v === 'object') return `{${Object.keys(v).slice(0, 12).join(',')}}`;
  return JSON.stringify(v);
};
for (const [k, v] of Object.entries(result)) { if (k === 'result') continue; console.log(' ', k, '=', compact(v).slice(0, 260)); }
if (result.result && typeof result.result === 'object') for (const [k, v] of Object.entries(result.result)) console.log('  result.' + k, '=', compact(v).slice(0, 240));
