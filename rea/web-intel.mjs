// Ultimate REA web-intelligence runner.
//
// Imports Ultimate REA's offline web modules (D:\REA\ultimate\site-capture.mjs, web-*.mjs)
// and runs them against real captured evidence:
//   1. extractSiteFromCapture()  -> capture-site resource inventory (same-origin vs third-party)
//   2. adapter                   -> benchmark-shaped { id, files } site for the analyzer modules
//   3. analyzeSiteAssets / analyzeSiteAnimations / analyzeSiteScene / analyzeSiteShaders
//   4. replayInteractions        -> DOM interaction replay (optional, may refuse)
//
// Usage: node rea/web-intel.mjs <capture.normalized.json> <origin> <siteId> <out.json>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { extractSiteFromCapture } from 'file:///D:/REA/ultimate/site-capture.mjs';
import { analyzeSiteAssets } from 'file:///D:/REA/ultimate/web-assets.mjs';
import { analyzeSiteAnimations } from 'file:///D:/REA/ultimate/web-animation.mjs';
import { analyzeSiteScene } from 'file:///D:/REA/ultimate/web-scene.mjs';
import { analyzeSiteShaders } from 'file:///D:/REA/ultimate/web-shader.mjs';
import { replayInteractions } from 'file:///D:/REA/ultimate/web-interactions.mjs';

const [, , capturePath, origin, siteId = 'site', outPath] = process.argv;
if (!capturePath || !origin) {
  console.error('usage: node rea/web-intel.mjs <capture.normalized.json> <origin> <siteId> <out.json>');
  process.exit(2);
}
const doc = JSON.parse(readFileSync(capturePath, 'utf8'));
const evidence = doc.normalized_result ? doc : (doc.data ?? doc);

// 1. Ultimate REA capture-site extraction -----------------------------------------------
const site = extractSiteFromCapture(evidence, { origin });

// 2. Adapter: decode same-origin text resources into a { id, tier, files } site -----------
const TEXT_EXT = /\.(html?|css|m?js|json|svg|txt|xml|map|webmanifest)(\?|#|$)/i;
const files = {};
const skippedBinary = [];
let decodedBytes = 0;
for (const r of site.resources) {
  if (!r.mirrorable || r.body_state !== 'captured' || typeof r.body_base64 !== 'string') continue;
  const u = new URL(r.url);
  const ct = String(r.content_type ?? '');
  const isText = /text\/|javascript|json|xml|svg/.test(ct) || TEXT_EXT.test(u.pathname);
  if (!isText) { skippedBinary.push({ url: r.url, content_type: ct, bytes: r.body_bytes }); continue; }
  const text = Buffer.from(r.body_base64, 'base64').toString('utf8');
  let p = u.pathname === '/' ? 'index.html' : u.pathname.replace(/^\/+/, '');
  if (p === '') p = 'index.html';
  files[p] = text;
  decodedBytes += text.length;
}
const benchSite = { id: siteId, tier: 0, files, origin: site.origin, url: site.start_url };

function run(name, fn) {
  const t0 = Date.now();
  try {
    const value = fn();
    return { name, ok: true, ms: Date.now() - t0, value };
  } catch (err) {
    return { name, ok: false, ms: Date.now() - t0, error: String(err?.message ?? err).slice(0, 300) };
  }
}

// 3. Ultimate REA analyzer modules -------------------------------------------------------
const assets = run('analyzeSiteAssets', () => analyzeSiteAssets(benchSite));
const animations = run('analyzeSiteAnimations', () => analyzeSiteAnimations(benchSite));
const scene = run('analyzeSiteScene', () => analyzeSiteScene(benchSite));
const shaders = run('analyzeSiteShaders', () => analyzeSiteShaders(benchSite));
// 4. Interaction replay on the captured DOM (may be unsupported for script-heavy apps)
const replay = run('replayInteractions', () => replayInteractions({ ...benchSite, dom: site.dom }));

const compact = (r, pick) => (r.ok ? { ms: r.ms, ...pick(r.value) } : { ms: r.ms, error: r.error });
const listOf = (v) => (Array.isArray(v) ? v : (Array.isArray(v?.items) ? v.items : (Array.isArray(v?.animations) ? v.animations : [])));

const summary = {
  generated_at: new Date().toISOString(),
  capture: capturePath,
  origin: site.origin,
  start_url: site.start_url,
  title: site.title,
  completeness: site.completeness,
  counts: {
    resources_same_origin: site.resources.length,
    third_party: site.third_party.length,
    mirrorable: site.resources.filter((r) => r.mirrorable).length,
    missing_bodies: site.missing_bodies.length,
    excluded_ephemeral: site.excluded_ephemeral.length,
    console_entries: site.console.length,
    page_errors: site.page_errors.length,
    files_for_analyzers: Object.keys(files),
    skipped_binary: skippedBinary.length,
    decoded_chars: decodedBytes,
  },
  third_party_origins: Object.entries(site.third_party.reduce((acc, x) => { const o = x.origin ?? '(none)'; acc[o] = (acc[o] ?? 0) + 1; return acc; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 12),
  console: site.console.slice(0, 20),
  analyzers: {
    assets: compact(assets, (v) => ({ found_total: v.score?.found_total, expected_total: v.score?.expected_total, assets: listOf(v.assets).slice(0, 40).map((a) => ({ path: a.path, kind: a.kind, component: a.component, source: a.source })) })),
    animations: compact(animations, (v) => ({ keys: Object.keys(v), count: listOf(v.animations ?? v.found).length, animations: listOf(v.animations ?? v.found).slice(0, 20) })),
    scene: compact(scene, (v) => ({ keys: Object.keys(v), count: (v.objects ?? v.nodes ?? v.found ?? []).length })),
    shaders: compact(shaders, (v) => ({ keys: Object.keys(v), count: (v.shaders ?? v.found ?? []).length })),
    replay: compact(replay, (v) => ({ keys: Object.keys(v) })),
  },
};

if (outPath) {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(summary, null, 2));
}
console.log(`[${siteId}] origin=${site.origin} title=${JSON.stringify(site.title)}`);
console.log(`  resources same-origin=${site.resources.length} third-party=${site.third_party.length} mirrorable=${site.resources.filter((r) => r.mirrorable).length} missingBodies=${site.missing_bodies.length} console=${site.console.length} pageErrors=${site.page_errors.length}`);
console.log(`  analyzer files: ${Object.entries(files).map(([k, v]) => `${k}(${v.length})`).join(', ') || '(none)'}`);
for (const r of [assets, animations, scene, shaders, replay]) {
  if (!r.ok) { console.log(`  ${r.name}: ERROR ${r.error}`); continue; }
  const v = r.value ?? {};
  const counts = {
    assets: listOf(v.assets).length,
    animations: listOf(v.animations ?? v.found).length,
    shaders: (v.shaders ?? v.found ?? []).length,
    objects: (v.objects ?? v.nodes ?? v.found ?? []).length,
  };
  console.log(`  ${r.name}: ok (${r.ms}ms) keys=[${Object.keys(v).join(',')}]${counts[r.name] !== undefined ? ` count=${counts[r.name]}` : ''}`);
}
if (outPath) console.log('  summary ->', outPath);
