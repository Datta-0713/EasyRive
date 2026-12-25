// Extract artifacts (screenshots, dom, accessibility, url, console) from a stock REA
// capture-browser-scenario JSON result produced with --json --full-output --detail complete.
// Usage: node rea/extract-scenario.mjs <run.json> <outDir>
//
// Observed envelope (rea-agents 7.1.0):
//   { ok, data: { evidence_id, ..., normalized_result: {
//       browser, scenario, duration_ms, steps: [{ step_id, artifacts: {
//         screenshot: { state: 'captured', value: { data_base64, media_type, sha256, bytes } },
//         dom: { state: 'captured', value: { text, sha256, bytes } },
//         accessibility: { state: 'captured', value: { text, sha256, bytes } },
//         url: { state: 'captured', value: { url, origin, ... } },
//         history|storage: { state: 'not_requested' } } }],
//       events: { items: [...] }, completeness, limitations } } }
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , runPath, outDir] = process.argv;
if (!runPath || !outDir) {
  console.error('usage: node rea/extract-scenario.mjs <run.json> <outDir>');
  process.exit(2);
}
const raw = readFileSync(runPath, 'utf8');
const start = raw.indexOf('{');
if (start < 0) { console.error('no JSON object found in', runPath); process.exit(1); }
const doc = JSON.parse(raw.slice(start));
if (doc.ok === false) {
  console.error('capture failed:', JSON.stringify(doc.error ?? doc).slice(0, 600));
  process.exit(1);
}
const data = doc.data ?? doc.evidence ?? doc;
const result = data.normalized_result ?? doc.normalized_result;
if (!result) {
  console.error('no normalized_result in document; top keys:', Object.keys(doc).join(', '));
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
// Also save the bare Evidence document (data.normalized_result) so Ultimate REA commands
// such as `compare-web-captures` and `mirror build` can consume it directly.
writeFileSync(join(outDir, 'evidence.json'), JSON.stringify(data));

const steps = result.steps ?? [];
console.log('evidence_id:', data.evidence_id ?? '(none)');
console.log('steps:', steps.map((s) => `${s.step_id}${s.status ? `(${s.status})` : ''}`).join(' | '));

// Unwrap the {state, value} artifact cell shape.
const cell = (a, key) => (a && a[key] && a[key].state === 'captured' ? a[key].value : null);

let shots = 0;
let finalDom = null;
let finalA11y = null;
let finalUrl = null;
const manifest = { evidence_id: data.evidence_id ?? null, steps: [], screenshots: [], consoleErrors: [] };

for (const s of steps) {
  const a = s.artifacts;
  if (!a) continue;
  const entry = { step_id: s.step_id, status: s.status, error: s.error ?? null, captured: [] };
  const shot = cell(a, 'screenshot');
  if (shot?.data_base64) {
    const name = `shot-${String(s.step_id).replace(/[^a-z0-9_-]+/gi, '-')}.png`;
    const buf = Buffer.from(shot.data_base64, 'base64');
    writeFileSync(join(outDir, name), buf);
    entry.captured.push('screenshot');
    manifest.screenshots.push({ step_id: s.step_id, file: name, bytes: buf.length, sha256: shot.sha256 ?? null });
    console.log('screenshot:', name, buf.length, 'bytes');
    shots += 1;
  }
  const dom = cell(a, 'dom');
  if (dom?.text) { finalDom = dom.text; entry.captured.push('dom'); }
  const a11y = cell(a, 'accessibility');
  if (a11y?.text) { finalA11y = a11y.text; entry.captured.push('accessibility'); }
  const url = cell(a, 'url');
  if (url?.url) { finalUrl = url.url; entry.captured.push('url'); }
  manifest.steps.push(entry);
}

if (finalDom) { writeFileSync(join(outDir, 'dom.html'), finalDom); console.log('dom: dom.html', finalDom.length, 'chars'); }
if (finalA11y) { writeFileSync(join(outDir, 'accessibility.txt'), finalA11y); console.log('accessibility: accessibility.txt', finalA11y.length, 'chars'); }
if (finalUrl) { writeFileSync(join(outDir, 'url.txt'), finalUrl); console.log('url:', finalUrl); }

const items = result.events?.items ?? [];
if (items.length) writeFileSync(join(outDir, 'events.json'), JSON.stringify(items, null, 2));
const consoleEvents = items.filter((e) => ['console', 'page-errors', 'pageerror', 'page_error'].includes(e.kind ?? e.family ?? e.type));
if (consoleEvents.length) {
  writeFileSync(join(outDir, 'console.json'), JSON.stringify(consoleEvents, null, 2));
  console.log('console events:', consoleEvents.length);
}
const errors = consoleEvents.filter((e) => /error/i.test(e.level ?? e.severity ?? e.kind ?? ''));
manifest.consoleErrors = errors.map((e) => ({ kind: e.kind ?? e.family, level: e.level, text: e.text ?? e.message, url: e.url?.url ?? e.url ?? null }));
console.log('console errors:', errors.length);
for (const e of errors.slice(0, 12)) console.log('  !', JSON.stringify(e).slice(0, 260));
if (result.limitations) console.log('limitations:', JSON.stringify(result.limitations).slice(0, 400));
if (!shots) console.log('WARNING: no screenshots were captured');
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
