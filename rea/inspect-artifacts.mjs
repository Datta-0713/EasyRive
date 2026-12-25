// Diagnostic: print the structure of normalized_result artifacts without dumping base64.
import { readFileSync } from 'node:fs';
const [, , runPath] = process.argv;
const raw = readFileSync(runPath, 'utf8');
const doc = JSON.parse(raw.slice(raw.indexOf('{')));
const data = doc.data ?? doc;
const nr = data.normalized_result ?? doc.normalized_result;
console.log('envelope keys:', Object.keys(doc).join(', '));
console.log('data keys:', Object.keys(data).join(', '));
console.log('normalized_result keys:', Object.keys(nr).join(', '));
function brief(v, depth = 0) {
  if (v === null || v === undefined) return String(v);
  if (typeof v === 'string') return v.length > 60 ? `"${v.slice(0, 40)}…" (${v.length})` : JSON.stringify(v);
  if (typeof v !== 'object') return String(v);
  if (depth > 3) return Array.isArray(v) ? `[Array(${v.length})]` : '{…}';
  if (Array.isArray(v)) return `[${v.length} items]` + (v.length && depth < 2 ? ' e.g. ' + brief(v[0], depth + 1) : '');
  const o = {};
  for (const [k, val] of Object.entries(v)) o[k] = brief(val, depth + 1);
  return o;
}
console.log('steps:', nr.steps?.length);
for (const s of nr.steps ?? []) {
  console.log('  step', s.step_id, 'keys:', Object.keys(s).join(','));
  if (s.artifacts) console.log('   artifacts:', JSON.stringify(brief(s.artifacts), null, 1).slice(0, 1600));
}
