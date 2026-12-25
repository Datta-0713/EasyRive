import fs from 'node:fs';
import path from 'node:path';

const [captureFile, outDir] = process.argv.slice(2);
if (!captureFile || !outDir) {
  console.error('usage: node extract-capture.mjs <evidence-bundle.json> <out-dir>');
  process.exit(2);
}
const bundle = JSON.parse(fs.readFileSync(captureFile, 'utf8'));
const record = bundle.records?.[0];
const normalized = record?.normalized_result;
if (!normalized) throw new Error('no normalized_result in first record');
fs.mkdirSync(outDir, { recursive: true });

const captureDoc = {
  evidence_id: record.evidence_id,
  operation: record.operation,
  authority: record.authority,
  confidence: record.confidence,
  environment: record.environment,
  limitations: record.limitations || [],
  normalized_result: normalized,
};
fs.writeFileSync(path.join(outDir, 'capture.normalized.json'), JSON.stringify(captureDoc, null, 2));

const last = normalized.steps[normalized.steps.length - 1];
const artifacts = last.artifacts || {};
const text = (name) => artifacts[name]?.state === 'captured' ? artifacts[name].value?.text : null;
if (text('dom')) fs.writeFileSync(path.join(outDir, 'page.html'), text('dom'));
if (text('accessibility')) fs.writeFileSync(path.join(outDir, 'accessibility.txt'), text('accessibility'));
if (artifacts.screenshot?.state === 'captured') {
  fs.writeFileSync(path.join(outDir, 'screenshot.png'), Buffer.from(artifacts.screenshot.value.data_base64, 'base64'));
}
if (artifacts.url?.state === 'captured') fs.writeFileSync(path.join(outDir, 'url.txt'), artifacts.url.value.url);
if (artifacts.storage?.state === 'captured') fs.writeFileSync(path.join(outDir, 'storage.json'), JSON.stringify(artifacts.storage.value, null, 2));

const events = normalized.events?.items || [];
const network = events.filter((e) => e.kind === 'network' || e.kind === 'request' || e.kind === 'response' || e.kind === 'request-finished');
const assets = network.filter((e) => e.kind === 'network' && e.url).map((e) => ({
  sequence: e.sequence, method: e.method, url: e.url.url || e.url, status: e.status ?? null,
  resource_type: e.resource_type ?? null, origin: e.url.origin ?? null,
}));
if (assets.length) fs.writeFileSync(path.join(outDir, 'network.json'), JSON.stringify(assets, null, 2));
const consoleEvents = events.filter((e) => e.kind === 'console' || e.kind === 'page-error');
fs.writeFileSync(path.join(outDir, 'console.json'), JSON.stringify(consoleEvents, null, 2));

console.log(JSON.stringify({
  evidence_id: record.evidence_id,
  operation: record.operation,
  steps: normalized.steps.map((s) => ({ step: s.step_index, id: s.step_id, status: s.status })),
  final_url: artifacts.url?.state === 'captured' ? artifacts.url.value.url : null,
  dom_bytes: text('dom')?.length ?? 0,
  accessibility_bytes: text('accessibility')?.length ?? 0,
  screenshot_bytes: artifacts.screenshot?.state === 'captured' ? artifacts.screenshot.value.bytes : 0,
  events: events.length,
  network_assets: assets.length,
  console_events: consoleEvents.length,
  out_dir: outDir,
}, null, 2));
