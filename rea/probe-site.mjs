// Probe: run Ultimate REA's extractSiteFromCapture on a real capture and summarise resources.
import { readFileSync } from 'node:fs';
import { extractSiteFromCapture } from 'file:///D:/REA/ultimate/site-capture.mjs';

const [, , capturePath, origin] = process.argv;
const doc = JSON.parse(readFileSync(capturePath, 'utf8'));
const evidence = doc.normalized_result ? doc : (doc.data ?? doc);
const site = extractSiteFromCapture(evidence, origin ? { origin } : {});
const brief = (v) => {
  if (typeof v === 'string') return v.length > 70 ? `"${v.slice(0, 50)}…"(${v.length})` : JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.length}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).join(',')}}`;
  return String(v);
};
console.log('site keys:', Object.keys(site).join(', '));
console.log('origin:', site.origin, '| title:', site.title, '| start:', site.start_url);
console.log('completeness:', JSON.stringify(site.completeness));
console.log('counts: resources', site.resources.length, 'third_party', site.third_party.length, 'missing_bodies', site.missing_bodies.length, 'ephemeral', site.excluded_ephemeral.length);
const r = site.resources[0];
if (r) { console.log('resource keys:', Object.keys(r).join(', ')); for (const [k, v] of Object.entries(r)) console.log('  ', k, '=', brief(v).slice(0, 200)); }
const byType = {};
for (const x of site.resources) byType[x.resource_type ?? x.content_type ?? '?'] = (byType[x.resource_type ?? x.content_type ?? '?'] ?? 0) + 1;
console.log('by resource_type:', JSON.stringify(byType));
const mirrorable = site.resources.filter((x) => x.mirrorable);
console.log('mirrorable:', mirrorable.length, mirrorable.slice(0, 12).map((x) => `${x.path ?? x.mirror_path ?? x.url} (${x.body?.state ?? '?'},${x.body?.bytes ?? x.bytes ?? '?'})`).join('\n  '));
console.log('dom keys:', site.dom ? Object.keys(site.dom).join(', ') : 'none');
console.log('console entries:', site.console?.length, 'page errors:', site.page_errors?.length);
console.log('third_party sample:', site.third_party.slice(0, 6).map((x) => `${x.origin ?? ''} ${x.resource_type ?? ''} ${x.url ?? ''}`.slice(0, 110)).join('\n  '));
