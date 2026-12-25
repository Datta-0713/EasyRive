// Kiko validation: the UI-authored document (rea/oracle/kiko-ui-doc, exported by kiko-author.mjs after
// building the whole character through the editor's own tools) must be equivalent to the generator-built
// reference character (rea/character-v2.mjs -> buildKiko) and render the same animation in the official
// Rive CLI; the clone's own runtime must reproduce the CLI frames of the very same document.
//
//   node rea/v2-tests/kiko-validate.mjs [--no-pixels] [--no-clone]
//
//   --no-pixels   structure only (no browser, no CLI)
//   --no-clone    CLI oracle frames only (no clone runtime; the clone needs rea/static-serve.mjs on :4183)
//
// Structure (pure): hierarchy, artboard, rest + posed transforms, geometry (pen vertices / parametric
// sizes), paints, skin (tendons, bind matrices, weights), animations (every track / key / interpolation /
// ease), state machine + view model.
// Pixels (needs the official CLI; the clone part also needs the :4183 server):
//   - CLI frames of the UI project (Idle, and Wave driven by the view model `wave = 1`) are compared
//     with fresh CLI frames of the generator's own projects (rea/oracle/kiko-idle, rea/oracle/kiko-wave)
//   - clone runtime frames (renderMachineFrames on /rea/oracle/kiko-ui-doc.json) are compared with the
//     CLI frames of the UI project (the same document, the same inputs).
// Frames, diff images and report.json are written to rea/oracle/kiko-ui-doc/validate/.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { runRive } from '../tools/rive.mjs';
import { renderMachineFrames } from '../tools/render-machine.mjs';
import { readPng, writePng } from '../tools/png.mjs';
import { diffImages, diffImage } from '../tools/compare-frames.mjs';
import * as spec from './kiko-spec.mjs';
import * as S from '../../src/editor/scene/index.js';
import { ROOT } from '../v2-drive.mjs';

const args = process.argv.slice(2);
const NO_PIXELS = args.includes('--no-pixels');
const NO_CLONE = args.includes('--no-clone');

const UI_DIR = resolve(ROOT, 'rea', 'oracle', 'kiko-ui-doc');
const OUT = resolve(UI_DIR, 'validate');
const REF_IDLE_DIR = resolve(ROOT, 'rea', 'oracle', 'kiko-idle');
const REF_WAVE_DIR = resolve(ROOT, 'rea', 'oracle', 'kiko-wave');

// Thresholds (all observed values are recorded in report.json; these are the pass limits).
const T = {
  rest: 2e-4,          // local rest x / y / rotation vs the expected value
  poseWorld: 5e-4,     // world matrix of every non-pen node at sampled animation frames vs reference
  anchor: 1e-4,        // pen vertex anchor (world = local: pen shapes keep an identity world matrix)
  handleAngle: 1e-6,   // mirrored handle rotation (radians, world)
  handleDist: 1e-3,    // mirrored handle distance
  straightRadius: 1e-6,
  gradientCoord: 1e-5,
  stopPos: 1e-9,
  skinBind: 5e-4,      // skin.bind vs identity
  tendonBind: 3e-4,    // tendon bind matrix vs bone world matrix
  weight: 2e-4,        // per-vertex weight vs reference
  keyRot: 2e-5,        // keyframe value, rotation (radians)
  keyOther: 1e-5,      // keyframe value, any other property
  ease: 1e-9,
  cliIdleMean: 0.6,    // clone runtime vs CLI, Idle frames (mean abs per-channel difference, 0..255)
  cliWaveMean: 0.6,    // clone runtime vs CLI, Wave frames
  cliRelMax: 0.25,     // ... and relative to the CLI's own Idle-vs-Wave difference at that frame
  uiVsRefIdleMean: 0.01, // CLI(UI project) vs CLI(generator project), Idle frames
  uiVsRefWaveMean: 0.15, // CLI(UI project) vs CLI(generator project), Wave frames (blend timing, see report)
  uiVsRefWaveOver: 0.1,  // % of pixels differing by > 24
  switchPct: 1.0,      // % of pixels Idle vs Wave frames must differ by (> 24) for the state switch
};

// ---------------------------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------------------------
const failures = [];
let checks = 0;
function check(cond, msg) {
  checks += 1;
  if (!cond) failures.push(msg);
  return !!cond;
}
const groups = [];
let groupStart = { checks: 0, failures: 0 };
function beginGroup() { groupStart = { checks, failures: failures.length }; }
function endGroup(name, summary = '') {
  const c = checks - groupStart.checks; const f = failures.length - groupStart.failures;
  groups.push({ name, checks: c, failures: f });
  console.log(`${f ? 'FAIL' : 'ok  '} - ${name}: ${c} checks${summary ? ' — ' + summary : ''}${f ? ` (${f} failed)` : ''}`);
  for (const m of failures.slice(groupStart.failures, groupStart.failures + 6)) console.log('       ' + m);
  if (f > 6) console.log(`       ... ${f - 6} more`);
}
const sameList = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const angleDiff = (a, b) => Math.atan2(Math.sin((a || 0) - (b || 0)), Math.cos((a || 0) - (b || 0)));
const fmt = (v, d = 2) => (typeof v === 'number' ? (v === 0 ? '0' : Math.abs(v) < 1e-3 || Math.abs(v) >= 1e5 ? v.toExponential(d) : v.toFixed(Math.max(0, d - 1 - Math.floor(Math.log10(Math.abs(v)))))) : String(v));
const worst = () => ({ e: -1, where: '' });
const track = (w, e, where) => { if (e > w.e) { w.e = e; w.where = where; } };

// ---------------------------------------------------------------------------------------------
// Load
// ---------------------------------------------------------------------------------------------
for (const [what, file] of [['kiko.json', resolve(UI_DIR, 'kiko.json')], ['scene.rml', resolve(UI_DIR, 'scene.rml')], ['rive.yaml', resolve(UI_DIR, 'rive.yaml')]]) {
  if (!existsSync(file)) { console.error(`missing ${what} in ${UI_DIR} — run kiko-author.mjs first`); process.exit(2); }
}
const doc = JSON.parse(readFileSync(resolve(UI_DIR, 'kiko.json'), 'utf8'));
const ref = spec.ref;
const namesInDoc = Object.values(doc.nodes).map((n) => n.name);
const byName = (n) => Object.values(doc.nodes).find((x) => x.name === n) || null;
const need = (n) => { const x = byName(n); if (!x) throw new Error(`document has no node named "${n}"`); return x; };
const refName = (id) => ref.nodes[id].name;
const tree = spec.refTree();
const ALL_SHAPES = [...spec.PEN_SHAPES, ...spec.ELLIPSES, 'Sky'];
const report = {
  generatedAt: new Date().toISOString(),
  document: { file: 'rea/oracle/kiko-ui-doc/kiko.json', bytes: readFileSync(resolve(UI_DIR, 'kiko.json')).length, nodes: namesInDoc.length, names: namesInDoc },
  thresholds: T, groups: [], structure: {}, pixels: null,
};
console.log(`kiko-validate: ${namesInDoc.length} nodes, ${doc.animations.length} animation(s), ${(doc.stateMachines || []).length} state machine(s) — ${resolve(UI_DIR, 'kiko.json')}`);

// ---------------------------------------------------------------------------------------------
// 1. Document + hierarchy
// ---------------------------------------------------------------------------------------------
beginGroup();
check(doc.version === 2, `document version is ${doc.version}, want 2`);
check(doc.name === ref.name, `document name is "${doc.name}", reference "${ref.name}"`);
check(!('stateMachine' in doc), 'legacy singular "stateMachine" key is not present');
check(namesInDoc.length === namesInDoc.filter((n, i) => namesInDoc.indexOf(n) === i).length, 'node names are unique');
check(namesInDoc.length === Object.keys(tree).length, `document has ${namesInDoc.length} nodes, reference tree has ${Object.keys(tree).length}`);
for (const [name, kids] of Object.entries(tree)) {
  const n = byName(name);
  if (!check(!!n, `node "${name}" is missing`)) continue;
  const r = spec.refNode(name);
  check(n.type === r.type, `${name}: type is "${n.type}", reference "${r.type}"`);
  const got = (n.children || []).map((id) => (doc.nodes[id] ? doc.nodes[id].name : `?${id}`));
  check(sameList(got, kids), `${name}: children [${got.join(', ')}], reference [${kids.join(', ')}]`);
  for (const id of n.children || []) check(doc.nodes[id] && doc.nodes[id].parent === n.id, `${name}: child "${doc.nodes[id] && doc.nodes[id].name}" does not point back to its parent`);
  if (r.type === 'shape') {
    check((n.paths || []).length === 1, `${name}: ${(n.paths || []).length} paths, reference 1`);
    check(n.locked === false && n.visible === true && n.blendMode === 'srcOver', `${name}: locked=${n.locked} visible=${n.visible} blendMode=${n.blendMode}`);
  }
  if (n.parent) {
    const p = doc.nodes[n.parent];
    check(!!p && (p.children || []).includes(n.id), `${name}: parent link is not mirrored in the parent's children`);
  }
}
const rootNames = doc.artboard.children.map((id) => doc.nodes[id].name);
check(sameList(rootNames, spec.REF_ROOT), `root layers [${rootNames.join(', ')}], reference [${spec.REF_ROOT.join(', ')}]`);
check(doc.artboard.children.every((id) => doc.nodes[id] && doc.nodes[id].parent == null), 'every root layer has no parent');
check(Object.values(doc.nodes).filter((n) => !n.parent).map((n) => n.name).sort().join('|') === [...spec.REF_ROOT].sort().join('|'), 'only the root layers are parentless');
const counts = { shape: 0, node: 0, bone: 0 };
for (const n of Object.values(doc.nodes)) counts[n.type] = (counts[n.type] ?? 0) + 1;
endGroup('hierarchy', `${namesInDoc.length} nodes (${counts.shape} shapes, ${counts.node} groups, ${counts.bone} bones), root = [${rootNames.join(', ')}]`);

// ---------------------------------------------------------------------------------------------
// 2. Artboard
// ---------------------------------------------------------------------------------------------
beginGroup();
for (const k of ['width', 'height', 'fill', 'originX', 'originY']) check(doc.artboard[k] === ref.artboard[k], `artboard.${k} is ${JSON.stringify(doc.artboard[k])}, reference ${JSON.stringify(ref.artboard[k])}`);
endGroup('artboard', `${doc.artboard.width}x${doc.artboard.height}, fill ${doc.artboard.fill}`);

// ---------------------------------------------------------------------------------------------
// 3. Transforms
// ---------------------------------------------------------------------------------------------
// Rest (authored, un-animated) transform of every node. Editing a layer transform in Animate mode
// auto-keys it at the playhead and leaves the rest pose alone, so the rest pose must be the reference
// character's designed pose for every node — animated or not. Pen shapes keep an identity world matrix:
// their local transform is inverse(parent world).
const PROPS = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'];
const wRest = worst(); const animatedRest = [];
beginGroup();
for (const name of namesInDoc) {
  const n = need(name); const pen = spec.PEN_SHAPES.includes(name);
  const t = spec.localTarget(name, { pen });
  const base = { x: t.x, y: t.y, rotation: t.rotation, scaleX: 1, scaleY: 1, opacity: 1 };
  for (const p of PROPS) {
    const want = base[p];
    const got = n[p] ?? (p === 'rotation' ? 0 : p === 'scaleX' || p === 'scaleY' || p === 'opacity' ? 1 : undefined);
    const e = Math.abs(got - want);
    check(e <= T.rest, `${name}.${p} rest is ${got}, expected ${want} (reference rest pose)`);
    track(wRest, e, `${name}.${p}`);
    if (doc.animations.some((a) => a.tracks.some((tr) => tr.objectId === n.id && tr.property === p))) {
      animatedRest.push(`${name}.${p}`);
      check(e <= 1e-9 || e <= T.rest, `${name}.${p} is animated but its rest value differs from the reference rest (${got} vs ${want})`);
    }
  }
  if (n.type === 'bone') {
    const r = spec.refNode(name);
    check(Math.abs(n.w - r.w) <= 1e-6, `${name}: bone length ${n.w}, reference ${r.w}`);
  }
}
endGroup('rest transforms', `${namesInDoc.length} nodes x ${PROPS.length} properties (${animatedRest.length} of them animated), worst error ${fmt(wRest.e)} at ${wRest.where}`);

// Posed transforms: every animation sampled on the clone's timeline sampler (the same code the editor,
// the player and the export use), world matrix of every non-pen node vs the reference character at the
// same time. Pen shapes are skipped (their world matrix is identity by design; geometry is checked below).
const POSE_TIMES = { Idle: [0, 6, 12, 30, 45, 60, 72, 90, 105, 120, 133, 150], Wave: [0, 10, 20, 30, 40, 50, 60, 64, 70, 82, 90] };
const wPose = worst();
beginGroup();
for (const animName of ['Idle', 'Wave']) {
  const ua = doc.animations.find((a) => a.name === animName); const ra = ref.animations.find((a) => a.name === animName);
  if (!check(!!ua && !!ra, `animation "${animName}" exists in both documents`)) continue;
  for (const f of POSE_TIMES[animName]) {
    // Wave holds its last frame; Idle loops after its duration. wrapTime is the runtime's own rule.
    const t = S.wrapTime(ua, f);
    const uiRc = S.buildRenderContext(doc, { overrides: S.sampleTimeline(ua, t) });
    const refRc = S.buildRenderContext(ref, { overrides: S.sampleTimeline(ra, t) });
    for (const name of namesInDoc) {
      if (spec.PEN_SHAPES.includes(name)) continue;
      const got = uiRc.worldMatrix(need(name).id); const want = refRc.worldMatrix(spec.refNode(name).id);
      let e = 0;
      for (let i = 0; i < 6; i += 1) e = Math.max(e, Math.abs(got[i] - want[i]));
      check(e <= T.poseWorld, `${animName} f${f} ${name}: world matrix differs from reference by ${fmt(e)}`);
      track(wPose, e, `${animName} f${f} ${name}`);
    }
  }
}
endGroup('posed transforms', `${POSE_TIMES.Idle.length + POSE_TIMES.Wave.length} sampled frames x ${namesInDoc.length - spec.PEN_SHAPES.length} non-pen nodes, worst world-matrix error ${fmt(wPose.e)} at ${wPose.where}`);
report.structure.transforms = { worstRest: wRest, worstPosedWorld: wPose, animatedRest };

// ---------------------------------------------------------------------------------------------
// 4. Geometry
// ---------------------------------------------------------------------------------------------
const wAnchor = worst(); const wAngle = worst(); const wDist = worst(); const wRadius = worst(); let penVerts = 0;
beginGroup();
for (const name of spec.PEN_SHAPES) {
  const n = need(name); const p = n.paths[0]; const want = spec.penData(name);
  check(p.type === 'points', `${name}: path is "${p.type}", want points (pen shape)`);
  check(!!p.closed === want.closed, `${name}: closed is ${!!p.closed}, reference ${want.closed}`);
  check(p.vertices.length === want.verts.length, `${name}: ${p.vertices.length} vertices, reference ${want.verts.length}`);
  if (p.vertices.length !== want.verts.length) continue;
  want.verts.forEach((wv, i) => {
    const v = p.vertices[i]; penVerts += 1;
    check(v.type === wv.type, `${name} v${i}: vertex type "${v.type}", reference "${wv.type}"`);
    const ea = Math.hypot(v.x - wv.x, v.y - wv.y);
    check(ea <= T.anchor, `${name} v${i}: anchor (${v.x}, ${v.y}) is ${fmt(ea)} world units from the reference (${fmt(wv.x, 5)}, ${fmt(wv.y, 5)})`);
    track(wAnchor, ea, `${name} v${i}`);
    if (wv.type === 'mirrored') {
      const er = Math.abs(angleDiff(v.rotation, wv.rotation));
      const ed = Math.abs((v.distance ?? 0) - wv.distance);
      check(er <= T.handleAngle, `${name} v${i}: handle angle ${v.rotation} rad, reference ${wv.rotation} rad (off by ${fmt(er)})`);
      check(ed <= T.handleDist, `${name} v${i}: handle distance ${v.distance}, reference ${wv.distance} (off by ${fmt(ed)})`);
      track(wAngle, er, `${name} v${i}`); track(wDist, ed, `${name} v${i}`);
    } else if (wv.type === 'straight') {
      const er = Math.abs((v.radius || 0) - wv.radius);
      check(er <= T.straightRadius, `${name} v${i}: corner radius ${v.radius || 0}, reference ${wv.radius}`);
      track(wRadius, er, `${name} v${i}`);
    }
  });
}
endGroup('pen geometry', `${spec.PEN_SHAPES.length} pen shapes, ${penVerts} vertices: anchor error ≤ ${fmt(wAnchor.e)} px, handle angle ≤ ${fmt(wAngle.e)} rad, distance ≤ ${fmt(wDist.e)} px, corner radius ≤ ${fmt(wRadius.e)}`);

const PARAM_KEYS = ['width', 'height', 'originX', 'originY', 'cornerRadiusTL', 'cornerRadiusTR', 'cornerRadiusBL', 'cornerRadiusBR'];
const wParam = worst();
beginGroup();
for (const name of [...spec.ELLIPSES, 'Sky']) {
  const n = need(name); const rp = spec.refNode(name).paths[0]; const p = n.paths[0];
  check(p.type === rp.type, `${name}: path type "${p.type}", reference "${rp.type}"`);
  for (const k of PARAM_KEYS) {
    if (rp[k] === undefined) continue;
    const e = Math.abs((p[k] ?? 0) - rp[k]);
    check(e <= 1e-6, `${name}: ${k} is ${p[k]}, reference ${rp[k]}`);
  }
  for (const k of ['width', 'height']) track(wParam, Math.abs(p[k] - rp[k]), `${name}.${k}`);
}
endGroup('parametric geometry', `${spec.ELLIPSES.length} ellipses + Sky rect, worst size error ${fmt(wParam.e)}`);
report.structure.geometry = { pen: { vertices: penVerts, anchor: wAnchor, angle: wAngle, distance: wDist, radius: wRadius }, parametric: wParam };

// ---------------------------------------------------------------------------------------------
// 5. Paints
// ---------------------------------------------------------------------------------------------
const wGrad = worst(); const wStop = worst(); const paintCounts = { solid: 0, linear: 0, radial: 0, feather: 0 };
beginGroup();
for (const name of ALL_SHAPES) {
  const n = need(name); const want = spec.paintSpec(name, { pen: spec.PEN_SHAPES.includes(name) });
  check((n.paints || []).length === want.length, `${name}: ${(n.paints || []).length} paints, reference ${want.length}`);
  want.forEach((w, i) => {
    const p = n.paints[i]; if (!check(!!p, `${name} paint ${i} is missing`)) return;
    const src = p.source || {};
    check(p.kind === w.kind && p.visible !== false, `${name} paint ${i}: kind ${p.kind} visible ${p.visible}, reference ${w.kind}`);
    if (w.solid) {
      check(src.type === 'solid' && String(src.color).toLowerCase() === w.solid.toLowerCase(), `${name} paint ${i}: solid ${src.color}, reference ${w.solid}`);
      check((src.opacity ?? 1) === 1, `${name} paint ${i}: source opacity ${src.opacity}`);
      paintCounts.solid += 1;
    } else {
      check(src.type === w.gradient, `${name} paint ${i}: source "${src.type}", reference "${w.gradient}"`);
      paintCounts[w.gradient] += 1;
      const target = w.gradient === 'linear' ? [w.start[0], w.start[1], w.end[0], w.end[1]] : [w.center[0], w.center[1], w.radius[0], w.radius[1]];
      const got = [src.startX, src.startY, src.endX, src.endY];
      for (let k = 0; k < 4; k += 1) {
        const e = Math.abs(got[k] - target[k]);
        check(e <= T.gradientCoord, `${name} paint ${i}: gradient coordinate ${k} is ${got[k]}, reference ${target[k]}`);
        track(wGrad, e, `${name} paint ${i} coord ${k}`);
      }
      check((src.opacity ?? 1) === 1, `${name} paint ${i}: gradient opacity ${src.opacity}`);
      const gs = [...(src.stops || [])].sort((a, b) => a.position - b.position);
      check(gs.length === w.stops.length, `${name} paint ${i}: ${gs.length} stops, reference ${w.stops.length}`);
      w.stops.forEach((ws, k) => {
        if (!check(!!gs[k], `${name} paint ${i} stop ${k} is missing`)) return;
        const e = Math.abs(gs[k].position - ws.position);
        check(e <= T.stopPos, `${name} paint ${i} stop ${k}: position ${gs[k].position}, reference ${ws.position}`);
        check(String(gs[k].color).toLowerCase() === ws.color.toLowerCase(), `${name} paint ${i} stop ${k}: colour ${gs[k].color}, reference ${ws.color}`);
        track(wStop, e, `${name} paint ${i} stop ${k}`);
      });
    }
    if (w.feather != null) {
      paintCounts.feather += 1;
      check(!!p.feather && Math.abs(p.feather.strength - w.feather) <= 1e-6, `${name} paint ${i}: feather strength ${p.feather && p.feather.strength}, reference ${w.feather}`);
      check(!!p.feather && !!p.feather.inner === !!w.featherInner, `${name} paint ${i}: feather inner ${p.feather && p.feather.inner}`);
      check(!!p.feather && p.feather.offsetX === 0 && p.feather.offsetY === 0, `${name} paint ${i}: feather offset (${p.feather && p.feather.offsetX}, ${p.feather && p.feather.offsetY})`);
      check(w.fillRule === 'clockwise' && p.fillRule === 'clockwise', `${name} paint ${i}: feather fill rule is ${p.fillRule}, want clockwise (docs/rigging.md)`);
    } else if (w.feather == null) check(!p.feather, `${name} paint ${i}: unexpected feather ${JSON.stringify(p.feather)}`);
    if (w.fillRule) check(p.fillRule === w.fillRule, `${name} paint ${i}: fill rule ${p.fillRule}, reference ${w.fillRule}`);
    if (w.kind === 'stroke') {
      check(Math.abs(p.thickness - w.thickness) <= 1e-6, `${name} stroke thickness ${p.thickness}, reference ${w.thickness}`);
      check((p.cap || 'butt') === w.cap && (p.join || 'miter') === w.join, `${name} stroke cap/join ${p.cap}/${p.join}, reference ${w.cap}/${w.join}`);
    }
  });
}
endGroup('paints', `${ALL_SHAPES.length} shapes: ${paintCounts.solid} solid, ${paintCounts.linear} linear, ${paintCounts.radial} radial, ${paintCounts.feather} feathered; worst gradient coord error ${fmt(wGrad.e)}, stop position error ${fmt(wStop.e)}`);
report.structure.paints = { counts: paintCounts, worstGradientCoord: wGrad, worstStopPosition: wStop };

// ---------------------------------------------------------------------------------------------
// 6. Skin (Tail shape -> Tail 1, Tail 2, Tail 3)
// ---------------------------------------------------------------------------------------------
const MAT_KEYS = ['xx', 'xy', 'yx', 'yy', 'tx', 'ty'];
const wSkin = worst(); const wTendon = worst(); const wWeight = worst(); let skinVerts = 0; let maxInfluences = 0;
beginGroup();
{
  const skinned = Object.values(doc.nodes).filter((n) => n.type === 'shape' && (n.paths || []).some((p) => p.skin));
  check(skinned.length === 1 && skinned[0].name === 'Tail shape', `shapes carrying a skin: [${skinned.map((n) => n.name).join(', ')}], want [Tail shape]`);
  const shape = need('Tail shape'); const p = shape.paths[0]; const skin = p.skin;
  const refPath = spec.refNode('Tail shape').paths[0];
  if (check(!!skin && Array.isArray(skin.tendons), 'Tail shape path has a skin with tendons')) {
    const tNames = skin.tendons.map((t) => (doc.nodes[t.boneId] ? doc.nodes[t.boneId].name : `?${t.boneId}`));
    check(sameList(tNames, spec.BONES), `tendons are [${tNames.join(', ')}], want [${spec.BONES.join(', ')}]`);
    check(skin.tendons.every((t) => doc.nodes[t.boneId] && doc.nodes[t.boneId].type === 'bone'), 'every tendon points at a bone node');
    const I = [1, 0, 0, 1, 0, 0];
    MAT_KEYS.forEach((k, i) => {
      const e = Math.abs((skin.bind[k] ?? (k === 'xx' || k === 'yy' ? 1 : 0)) - I[i]);
      check(e <= T.skinBind, `skin.bind.${k} is ${skin.bind[k]}, want ${I[i]} (pen shapes are authored in world space, so they bind at identity)`);
      track(wSkin, e, `skin.bind.${k}`);
    });
    skin.tendons.forEach((t, i) => {
      const bn = tNames[i]; const bw = spec.refWorld(bn);
      MAT_KEYS.forEach((k, m) => {
        const e = Math.abs((t.bind[k] ?? (k === 'xx' || k === 'yy' ? 1 : 0)) - bw[m]);
        check(e <= T.tendonBind, `tendon ${t.name} (${bn}) bind.${k} is ${t.bind[k]}, reference ${fmt(bw[m], 5)}`);
        track(wTendon, e, `${bn}.bind.${k}`);
      });
      check((t.name || '') === bn, `tendon name "${t.name}" differs from its bone name "${bn}"`);
    });
    // bone chain
    const [b1, b2, b3] = spec.BONES.map((n) => need(n));
    check(b2.parent === b1.id && b3.parent === b2.id, 'bone chain is Tail 1 -> Tail 2 -> Tail 3');
    // weights
    const refBones = refPath.skin.tendons.map((t) => refName(t.boneId));
    check(p.vertices.length === refPath.vertices.length, `${p.vertices.length} vertices, reference ${refPath.vertices.length}`);
    check(refBones.length === 3, 'reference skin has three tendons');
    p.vertices.forEach((v, i) => {
      skinVerts += 1;
      const ws = (v.weights || []).filter((w) => w.weight > 0);
      maxInfluences = Math.max(maxInfluences, ws.length);
      check(ws.length >= 1 && ws.length <= 2, `vertex ${i}: ${ws.length} influences, want 1..2`);
      const sum = ws.reduce((a, w) => a + w.weight, 0);
      check(Math.abs(sum - 1) <= 1e-3, `vertex ${i}: weights sum to ${sum}`);
      const refW = refPath.vertices[i].weights || []; const refMap = {}; for (const rw of refW) refMap[refBones[rw.tendon]] = rw.weight;
      const gotMap = {}; for (const w of ws) { const tn = tNames[w.tendon]; check(!!tn, `vertex ${i}: weight references tendon ${w.tendon}`); if (tn) gotMap[tn] = (gotMap[tn] || 0) + w.weight; }
      for (const bn of new Set([...Object.keys(refMap), ...Object.keys(gotMap)])) {
        const e = Math.abs((gotMap[bn] || 0) - (refMap[bn] || 0));
        check(e <= T.weight, `vertex ${i}: weight for ${bn} is ${gotMap[bn] || 0}, reference ${refMap[bn] || 0}`);
        track(wWeight, e, `vertex ${i} ${bn}`);
      }
    });
    if (typeof S.auditSkin === 'function') {
      const probs = S.auditSkin(doc, p);
      check(!probs.length, `skin audit: ${probs.join('; ')}`);
    }
  }
}
endGroup('skin', `Tail shape: 3 tendons [${spec.BONES.join(', ')}], ${skinVerts} vertices, max ${maxInfluences} influences; bind error ≤ ${fmt(wSkin.e)}, tendon bind error ≤ ${fmt(wTendon.e)}, weight error ≤ ${fmt(wWeight.e)}`);
report.structure.skin = { vertices: skinVerts, maxInfluences, worstSkinBind: wSkin, worstTendonBind: wTendon, worstWeight: wWeight };

// ---------------------------------------------------------------------------------------------
// 7. Animations
// ---------------------------------------------------------------------------------------------
const wVal = { rotation: worst(), other: worst() }; let keyCount = 0; let trackCount = 0;
beginGroup();
check(doc.animations.length === spec.ANIMS.length, `document has ${doc.animations.length} animations, reference ${spec.ANIMS.length}`);
for (const anim of spec.ANIMS) {
  const ua = doc.animations.find((a) => a.name === anim.name);
  if (!check(!!ua, `animation "${anim.name}" is missing`)) continue;
  check(ua.duration === anim.duration, `${anim.name}: duration ${ua.duration}, reference ${anim.duration}`);
  check((ua.fps || 60) === anim.fps, `${anim.name}: fps ${ua.fps || 60}, reference ${anim.fps}`);
  check((ua.loop || 'oneShot') === anim.loop, `${anim.name}: loop "${ua.loop || 'oneShot'}", reference "${anim.loop}"`);
  check((ua.tracks || []).length === anim.tracks.length, `${anim.name}: ${(ua.tracks || []).length} tracks, reference ${anim.tracks.length}`);
  const uiTracks = new Set();
  for (const st of anim.tracks) {
    const node = need(st.node); trackCount += 1;
    const where = `${anim.name} ${st.node}.${st.property}`;
    const ut = ua.tracks.find((t) => t.objectId === node.id && t.property === st.property);
    if (!check(!!ut, `${where}: track is missing`)) continue;
    uiTracks.add(ut);
    const sk = [...st.keys].sort((a, b) => a.frame - b.frame);
    const uk = ut.keyframes;
    check(uk.length === sk.length, `${where}: ${uk.length} keys, reference ${sk.length} (frames [${uk.map((k) => k.frame).join(', ')}])`);
    check(uk.map((k) => k.frame).join(',') === sk.map((k) => k.frame).join(','), `${where}: key frames [${uk.map((k) => k.frame).join(', ')}], reference [${sk.map((k) => k.frame).join(', ')}]`);
    if (uk.map((k) => k.frame).join(',') !== sk.map((k) => k.frame).join(',')) continue;
    sk.forEach((wk, i) => {
      const k = uk[i]; keyCount += 1;
      const tol = st.property === 'rotation' ? T.keyRot : T.keyOther;
      const e = Math.abs(k.value - wk.value);
      check(e <= tol, `${where} @ ${wk.frame}: value is ${k.value}, reference ${wk.value}`);
      track(st.property === 'rotation' ? wVal.rotation : wVal.other, e, `${where} @ ${wk.frame}`);
      const wi = wk.interp || 'linear'; const gi = k.interp || 'linear';
      check(gi === wi, `${where} @ ${wk.frame}: interpolation "${gi}", reference "${wi}"`);
      if (wi === 'cubic' || wi === 'cubicValue') {
        for (const f of ['x1', 'y1', 'x2', 'y2']) check(k.ease && Math.abs(k.ease[f] - wk.ease[f]) <= T.ease, `${where} @ ${wk.frame}: ease.${f} is ${k.ease && k.ease[f]}, reference ${wk.ease[f]}`);
      } else if (wi === 'elastic') {
        check(k.ease && k.ease.easingValue === (wk.ease.easingValue || 'easeOut'), `${where} @ ${wk.frame}: elastic easing "${k.ease && k.ease.easingValue}", reference "${wk.ease.easingValue || 'easeOut'}"`);
        for (const f of ['amplitude', 'period']) check(k.ease && Math.abs(k.ease[f] - wk.ease[f]) <= T.ease, `${where} @ ${wk.frame}: elastic ${f} is ${k.ease && k.ease[f]}, reference ${wk.ease[f]}`);
      } else check(!k.ease, `${where} @ ${wk.frame}: ${wi} key carries an ease object ${JSON.stringify(k.ease)}`);
    });
  }
  const extra = ua.tracks.filter((t) => !uiTracks.has(t));
  check(!extra.length, `${anim.name}: unexpected extra tracks [${extra.map((t) => `${doc.nodes[t.objectId] && doc.nodes[t.objectId].name}.${t.property}`).join(', ')}]`);
  for (const t of ua.tracks) check(!!doc.nodes[t.objectId], `${anim.name}: track ${t.property} targets a missing object ${t.objectId}`);
}
endGroup('animations', `${trackCount} tracks, ${keyCount} keys: values within ${fmt(Math.max(wVal.rotation.e, wVal.other.e))} (rotation worst ${fmt(wVal.rotation.e)}, other worst ${fmt(wVal.other.e)}), interpolation + cubic/elastic parameters identical (≤ ${T.ease})`);
report.structure.animations = { tracks: trackCount, keys: keyCount, worstValue: wVal };

// ---------------------------------------------------------------------------------------------
// 8. State machine + view model
// ---------------------------------------------------------------------------------------------
beginGroup();
const animId = (name) => { const a = doc.animations.find((x) => x.name === name); return a ? a.id : null; };
const IDLE = animId('Idle'); const WAVE = animId('Wave');
let stateIds = { idle: null, wave: null }; let vmId = null; let propId = null;
{
  const vms = doc.viewModels || [];
  check(vms.length === 1, `${vms.length} view models, want 1`);
  const vm = vms[0] || { properties: [], instances: [] };
  vmId = vm.id;
  check(vm.name === 'Kiko VM', `view model name "${vm.name}", want "Kiko VM"`);
  check((vm.properties || []).length === 1, `view model has ${(vm.properties || []).length} properties, want 1`);
  const prop = (vm.properties || [])[0] || {};
  propId = prop.id;
  check(prop.name === 'wave' && prop.type === 'number', `view model property is ${prop.name}:${prop.type}, want wave:number`);
  const inst = (vm.instances || []).find((i) => i.id === vm.defaultInstanceId);
  check(!!inst, 'view model has a default instance');
  check(!!inst && (inst.values || {})[prop.id] === 0, `default instance value of "wave" is ${inst && (inst.values || {})[prop.id]}, want 0`);
  check(doc.artboard.viewModelId === vm.id && doc.artboard.viewModelInstanceId === vm.defaultInstanceId, 'artboard is bound to the default view model instance');

  const sms = doc.stateMachines || [];
  check(sms.length === 1, `${sms.length} state machines, want 1`);
  const sm = sms[0] || { layers: [] };
  check(sm.name === 'Kiko' && sm.isDefault === true, `state machine is "${sm.name}" default=${sm.isDefault}, want "Kiko" default=true`);
  check((sm.layers || []).length === 1, `state machine has ${(sm.layers || []).length} layers, want 1`);
  const L = (sm.layers || [])[0] || { states: [] };
  const states = L.states || [];
  const idle = states.find((s) => s.type === 'animation' && s.animationId === IDLE);
  const wave = states.find((s) => s.type === 'animation' && s.animationId === WAVE);
  check(!!idle && !!wave, `animation states: [${states.map((s) => `${s.type}:${s.animationId}`).join(', ')}] — want one for Idle (${IDLE}) and one for Wave (${WAVE})`);
  check(states.length === 2, `${states.length} states, want 2 (Idle, Wave)`);
  if (idle && wave) {
    stateIds = { idle: idle.id, wave: wave.id };
    // Entry -> Idle
    const et = (L.entry && L.entry.transitions) || [];
    check(et.length === 1 && et[0].to === idle.id, `Entry transitions: [${et.map((t) => t.to).join(', ')}], want a single transition to Idle (${idle.id})`);
    check(et.length === 1 && et[0].duration === 0 && et[0].conditions.length === 0, 'Entry -> Idle is an unconditional instant transition');
    // Idle -> Wave
    check(idle.transitions.length === 1, `Idle has ${idle.transitions.length} transitions, want 1 (to Wave)`);
    const t01 = idle.transitions[0] || { conditions: [] };
    check(t01.to === wave.id, `Idle's transition goes to ${t01.to}, want Wave (${wave.id})`);
    check(t01.durationIsPercentage === false, 'Idle -> Wave duration is in milliseconds (durationIsPercentage=false)');
    check(t01.duration === 150, `Idle -> Wave blend time is ${t01.duration}${t01.durationIsPercentage ? '%' : ' ms'}, want 150 ms`);
    check((t01.interpolationType || 'linear') === 'linear', `Idle -> Wave interpolation is "${t01.interpolationType}"`);
    check(t01.enableExitTime !== true && t01.disabled !== true, 'Idle -> Wave is condition-driven (no exit time, not disabled)');
    check(t01.conditions.length === 1, `Idle -> Wave has ${t01.conditions.length} conditions, want 1`);
    const c01 = t01.conditions[0] || {};
    check(c01.kind === 'vm' && c01.vmId === vmId && c01.propertyId === propId, `Idle -> Wave condition targets ${JSON.stringify({ kind: c01.kind, vmId: c01.vmId, propertyId: c01.propertyId })}, want vm ${vmId} property ${propId}`);
    check(c01.op === 'greaterThan' && c01.value === 0.5, `Idle -> Wave condition is wave ${c01.op} ${c01.value}, want wave greaterThan 0.5`);
    // Wave -> Idle
    check(wave.transitions.length === 1, `Wave has ${wave.transitions.length} transitions, want 1 (to Idle)`);
    const t10 = wave.transitions[0] || { conditions: [] };
    check(t10.to === idle.id, `Wave's transition goes to ${t10.to}, want Idle (${idle.id})`);
    check(t10.duration === 0 && t10.durationIsPercentage === false, `Wave -> Idle blend time is ${t10.duration}${t10.durationIsPercentage ? '%' : ' ms'}, want an instant exit`);
    check(t10.conditions.length === 1, `Wave -> Idle has ${t10.conditions.length} conditions, want 1`);
    const c10 = t10.conditions[0] || {};
    check(c10.kind === 'vm' && c10.vmId === vmId && c10.propertyId === propId, 'Wave -> Idle condition targets the same view model property');
    check(c10.op === 'lessThan' && c10.value === 0.5, `Wave -> Idle condition is wave ${c10.op} ${c10.value}, want wave lessThan 0.5`);
    check((wave.speed ?? 1) === 1, `Wave state speed is ${wave.speed}, want 1`);
  }
  // the exported RML carries the same machine (text sanity; the CLI compile below is the real judge).
  // RML ids ("0:26") are assigned by the exporter and differ from the JSON ids, so the Wave state is
  // found through <LinearAnimation name="Wave" id=...> -> <AnimationState animationId=... id=...>.
  const rml = readFileSync(resolve(UI_DIR, 'scene.rml'), 'utf8');
  const attr = (tag, name2) => { const m = new RegExp(`\\b${name2}="([^"]*)"`).exec(tag); return m ? m[1] : null; };
  const tags = (src, name2) => [...src.matchAll(new RegExp(`<${name2}\\b[^>]*>`, 'g'))].map((m) => m[0]);
  const waveAnimRml = tags(rml, 'LinearAnimation').map((t) => ({ name: attr(t, 'name'), id: attr(t, 'id') })).find((a) => a.name === 'Wave');
  const waveAnimRmlId = waveAnimRml ? waveAnimRml.id : null;
  const waveStateRml = tags(rml, 'AnimationState').map((t) => ({ anim: attr(t, 'animationId'), id: attr(t, 'id') })).find((s) => s.anim === waveAnimRmlId);
  const waveStateRmlId = waveStateRml ? waveStateRml.id : null;
  check(/<StateMachine name="Kiko"/.test(rml) && /<TransitionViewModelCondition opValue="greaterThan">/.test(rml) && /<TransitionValueNumberComparator value="0.5"\/>/.test(rml), 'scene.rml contains the "Kiko" state machine and its view-model condition');
  check(!!waveAnimRmlId && !!waveStateRmlId, `scene.rml links <LinearAnimation name="Wave" id="${waveAnimRmlId}"> to an <AnimationState> (id "${waveStateRmlId}")`);
  const waveIncoming = tags(rml, 'StateTransition').filter((t) => attr(t, 'stateToId') === waveStateRmlId);
  check(waveIncoming.length === 1 && attr(waveIncoming[0], 'duration') === '150', `scene.rml has one StateTransition into the Wave state (${waveStateRmlId}) with duration="150" ms: [${waveIncoming.join(', ')}]`);
}
endGroup('state machine', `"Kiko": Entry -> Idle; Idle -> Wave when Kiko VM.wave > 0.5 (150 ms blend); Wave -> Idle when wave < 0.5 (instant); default instance wave = 0`);

report.structure.checks = checks; report.structure.failures = failures.slice();
console.log(`structure: ${checks} checks, ${failures.length} failed`);

// ---------------------------------------------------------------------------------------------
// 9. Oracle pixels (official Rive CLI + clone runtime)
// ---------------------------------------------------------------------------------------------
if (!NO_PIXELS) {
  const IDLE_FRAMES = [0, 12, 30, 60, 72, 90];
  const WAVE_FRAMES = [20, 30, 40, 64, 82];
  const IDLE_REF_FRAMES = [...new Set([...IDLE_FRAMES, ...WAVE_FRAMES])].sort((a, b) => a - b);
  const nn = (f) => String(f).padStart(3, '0');
  mkdirSync(OUT, { recursive: true });
  const P = (n) => join(OUT, n);
  const px = { frames: { idle: IDLE_FRAMES, wave: WAVE_FRAMES, idleForReference: IDLE_REF_FRAMES }, cli: {}, ref: {}, clone: {}, passed: 0, failed: 0, failures: [] };
  const pcheck = (cond, msg) => {
    if (!cond) { px.failed += 1; px.failures.push(msg); failures.push('[pixels] ' + msg); console.error('FAIL - [pixels] ' + msg); }
    else { px.passed += 1; console.log('ok   - [pixels] ' + msg); }
    return !!cond;
  };
  const diffOf = (a, b) => diffImages(readPng(a), readPng(b));
  const round = (v, d = 4) => Number(v.toFixed(d));

  // --- the clone runtime loads the exported copy of the same document the CLI compiles
  const copyPath = resolve(ROOT, 'rea', 'oracle', 'kiko-ui-doc.json');
  const sameCopy = existsSync(copyPath) && readFileSync(copyPath, 'utf8') === readFileSync(resolve(UI_DIR, 'kiko.json'), 'utf8');
  pcheck(sameCopy, 'rea/oracle/kiko-ui-doc.json is an exact copy of rea/oracle/kiko-ui-doc/kiko.json (clone and CLI render the same document)');
  // --- official CLI on the UI-authored project: one build + load, a stream of advances (workflow.md "--commands")
  const cliStream = (r) => {
    const built = /built \(([^)]*)\)/.exec(r.stderr || '');
    // the export folder also holds the PNGs of earlier runs; the CLI notes they are unreferenced (not a build warning)
    const noise = /no markup references it/.test(r.stderr || '');
    return { status: r.status, built: built ? built[1] : null, stdout: r.stdout || '', stderr: (r.stderr || '').slice(0, 4000), noise };
  };
  {
    const lines = []; let prev = 0;
    for (const f of IDLE_REF_FRAMES) { if (f > prev) lines.push(`advance ${f - prev}`); lines.push(`screenshot cli-idle-f${nn(f)}.png`); prev = f; }
    lines.push('quit');
    const r = runRive([UI_DIR, '--commands'], { cwd: OUT, input: lines.join('\n') + '\n', timeout: 180000 });
    px.cli.idle = cliStream(r);
    const ok = pcheck(r.status === 0 && px.cli.idle.built && / 0 errors/.test(px.cli.idle.built), `official CLI builds the UI-authored project: ${px.cli.idle.built || ('exit ' + r.status + ' ' + (r.stderr || '').slice(-300))}`);
    if (ok) pcheck(IDLE_REF_FRAMES.every((f) => existsSync(P(`cli-idle-f${nn(f)}.png`))), `CLI stream wrote ${IDLE_REF_FRAMES.length} Idle screenshots (frames ${IDLE_REF_FRAMES.join(', ')})`);
    px.cli.idle.commands = lines.join('\n');
  }
  {
    const lines = ['data wave=1']; let prev = 0;
    for (const f of WAVE_FRAMES) { if (f > prev) lines.push(`advance ${f - prev}`); lines.push(`screenshot cli-wave-f${nn(f)}.png`); prev = f; }
    lines.push('quit');
    const r = runRive([UI_DIR, '--commands'], { cwd: OUT, input: lines.join('\n') + '\n', timeout: 180000 });
    px.cli.wave = cliStream(r);
    const ok = pcheck(r.status === 0 && px.cli.wave.built && / 0 errors/.test(px.cli.wave.built), `official CLI builds and runs the project with the view model driven by --commands "data wave=1": ${px.cli.wave.built || ('exit ' + r.status)}`);
    if (ok) pcheck(WAVE_FRAMES.every((f) => existsSync(P(`cli-wave-f${nn(f)}.png`))), `CLI stream wrote ${WAVE_FRAMES.length} Wave screenshots (frames ${WAVE_FRAMES.join(', ')})`);
    px.cli.wave.commands = lines.join('\n');
  }
  // --- fresh CLI frames of the generator's own projects (buildKiko output, no UI involvement) = reference frames
  let refOk = true;
  for (const f of IDLE_REF_FRAMES) {
    const r = runRive([REF_IDLE_DIR, `--advance=${f}`, `--screenshot=${P(`ref-idle-f${nn(f)}.png`)}`], { cwd: REF_IDLE_DIR, timeout: 120000 });
    if (r.status !== 0 || !existsSync(P(`ref-idle-f${nn(f)}.png`))) { refOk = false; px.failures.push(`reference Idle frame ${f}: CLI exit ${r.status} ${(r.stderr || '').slice(-200)}`); }
  }
  for (const f of WAVE_FRAMES) {
    const r = runRive([REF_WAVE_DIR, `--advance=${f}`, `--screenshot=${P(`ref-wave-f${nn(f)}.png`)}`], { cwd: REF_WAVE_DIR, timeout: 120000 });
    if (r.status !== 0 || !existsSync(P(`ref-wave-f${nn(f)}.png`))) { refOk = false; px.failures.push(`reference Wave frame ${f}: CLI exit ${r.status} ${(r.stderr || '').slice(-200)}`); }
  }
  pcheck(refOk, `official CLI rendered the reference frames from the generator projects (${IDLE_REF_FRAMES.length} Idle + ${WAVE_FRAMES.length} Wave)`);

  const have = (f) => existsSync(f);
  // --- A. UI-authored project vs generator project in the official CLI
  px.uiVsRef = { idle: [], wave: [] };
  if (refOk && IDLE_REF_FRAMES.every((f) => have(P(`cli-idle-f${nn(f)}.png`))) && WAVE_FRAMES.every((f) => have(P(`cli-wave-f${nn(f)}.png`)))) {
    for (const f of IDLE_REF_FRAMES) {
      const d = diffOf(P(`cli-idle-f${nn(f)}.png`), P(`ref-idle-f${nn(f)}.png`));
      px.uiVsRef.idle.push({ frame: f, mean: round(d.mean), pctOver: round(d.pctOver), bbox: d.bbox });
      pcheck(d.mean <= T.uiVsRefIdleMean && d.over === 0, `CLI(UI-authored) vs CLI(generator) Idle f${nn(f)}: mean ${d.mean.toFixed(4)}, pixels>24 ${d.pctOver.toFixed(4)}% — identical render`);
    }
    for (const f of WAVE_FRAMES) {
      const d = diffOf(P(`cli-wave-f${nn(f)}.png`), P(`ref-wave-f${nn(f)}.png`));
      px.uiVsRef.wave.push({ frame: f, mean: round(d.mean), pctOver: round(d.pctOver), bbox: d.bbox });
      writePng(P(`diff-cli-ui-vs-ref-wave-f${nn(f)}.png`), diffImage(readPng(P(`cli-wave-f${nn(f)}.png`)), readPng(P(`ref-wave-f${nn(f)}.png`))));
      // The generator project starts directly in Wave (Entry -> Wave); the UI project reaches Wave through the
      // data-driven Idle -> Wave transition (150 ms blend). After the blend both play the same keys; the residual
      // is a sub-frame timing difference of the transition, confined to the waving arm.
      pcheck(d.mean <= T.uiVsRefWaveMean && d.pctOver <= T.uiVsRefWaveOver, `CLI(UI-authored, data wave=1) vs CLI(generator, Entry->Wave) f${nn(f)}: mean ${d.mean.toFixed(4)}, pixels>24 ${d.pctOver.toFixed(4)}% (blend timing; ≤ ${T.uiVsRefWaveMean} / ≤ ${T.uiVsRefWaveOver}%)`);
    }
  }
  // --- B. the view-model property really switches the state in the CLI
  px.idleVsWave = [];
  const idleFrameOf = (f) => (IDLE_REF_FRAMES.includes(f) ? P(`cli-idle-f${nn(f)}.png`) : null);
  for (const f of WAVE_FRAMES) {
    const a = idleFrameOf(f); const b = P(`cli-wave-f${nn(f)}.png`);
    if (a && have(a) && have(b)) {
      const d = diffOf(a, b);
      px.idleVsWave.push({ frame: f, mean: round(d.mean), pctOver: round(d.pctOver) });
      pcheck(d.pctOver >= T.switchPct && d.mean > 2, `CLI Idle vs Wave at f${nn(f)} (data wave=1): mean ${d.mean.toFixed(3)}, pixels>24 ${d.pctOver.toFixed(2)}% — the view model property switches Idle to Wave`);
    }
  }
  px.idleVsWaveMean = {};
  for (const row of px.idleVsWave) px.idleVsWaveMean[row.frame] = row.mean;

  // --- C. clone runtime on the same document
  if (!NO_CLONE) {
    const jobs = [];
    for (const f of IDLE_REF_FRAMES) jobs.push({ script: [{ op: 'frames', n: f }], out: P(`clone-idle-f${nn(f)}.png`), label: `idle f${f}` });
    for (const f of WAVE_FRAMES) jobs.push({ script: [{ op: 'vm', prop: 'wave', value: 1 }, { op: 'frames', n: f }], out: P(`clone-wave-f${nn(f)}.png`), label: `wave f${f}` });
    let res = [];
    try { res = await renderMachineFrames({ docUrl: '/rea/oracle/kiko-ui-doc.json', scale: 1, jobs }); }
    catch (e) { pcheck(false, `clone runtime frames rendered (renderMachineFrames failed: ${String(e && e.message ? e.message : e).slice(0, 240)}; is the :4183 server up?)`); }
    if (res.length === jobs.length) {
      const states = Object.fromEntries(res.map((r) => [r.label, { stateId: r.layers && r.layers[0] && r.layers[0].stateId, time: r.layers && r.layers[0] && r.layers[0].time, w: r.w, h: r.h }]));
      px.clone.states = states;
      pcheck(stateIds.idle && res.filter((r) => r.label.startsWith('idle')).every((r) => r.layers[0].stateId === stateIds.idle), 'clone runtime: every Idle job rests in the Idle state');
      pcheck(stateIds.wave && res.filter((r) => r.label.startsWith('wave')).every((r) => r.layers[0].stateId === stateIds.wave), 'clone runtime: setting view model wave = 1 moves every Wave job into the Wave state');
      pcheck(res.every((r) => r.w === doc.artboard.width && r.h === doc.artboard.height), `clone runtime frames are ${doc.artboard.width}x${doc.artboard.height} (artboard pixels)`);
      // times: job of N frames ends at N/60 s in the state (Idle: since entry; Wave: since the transition started)
      for (const r of res) {
        const f = Number(r.label.split('f')[1]); const want = (f * 1000) / 60;
        if (Math.abs(r.layers[0].time - want) > 1.0) px.failures.push(`clone ${r.label}: state time ${r.layers[0].time} ms, want ${want.toFixed(2)} ms`);
      }
      px.clone.vsCli = { idle: [], wave: [] };
      for (const f of IDLE_REF_FRAMES) {
        const c = P(`clone-idle-f${nn(f)}.png`); const k = P(`cli-idle-f${nn(f)}.png`);
        if (!have(c) || !have(k)) continue;
        const d = diffOf(c, k);
        px.clone.vsCli.idle.push({ frame: f, mean: round(d.mean), pctOver: round(d.pctOver), bbox: d.bbox });
        writePng(P(`diff-clone-cli-idle-f${nn(f)}.png`), diffImage(readPng(c), readPng(k)));
        pcheck(d.mean <= T.cliIdleMean, `clone vs CLI Idle f${nn(f)}: mean ${d.mean.toFixed(4)}/255, pixels>24 ${d.pctOver.toFixed(3)}% (residual: rasterizer anti-aliasing; limit mean ${T.cliIdleMean})`);
      }
      for (const f of WAVE_FRAMES) {
        const c = P(`clone-wave-f${nn(f)}.png`); const k = P(`cli-wave-f${nn(f)}.png`);
        if (!have(c) || !have(k)) continue;
        const d = diffOf(c, k); const ref = px.idleVsWaveMean[f] || 0; const rel = d.mean / Math.max(0.001, ref);
        px.clone.vsCli.wave.push({ frame: f, mean: round(d.mean), pctOver: round(d.pctOver), bbox: d.bbox, relToStateDiff: round(rel, 3) });
        writePng(P(`diff-clone-cli-wave-f${nn(f)}.png`), diffImage(readPng(c), readPng(k)));
        pcheck(d.mean <= T.cliWaveMean && rel <= T.cliRelMax, `clone vs CLI Wave f${nn(f)}: mean ${d.mean.toFixed(4)}/255, pixels>24 ${d.pctOver.toFixed(3)}%, ${(rel * 100).toFixed(1)}% of the CLI's Idle-vs-Wave difference (limits mean ${T.cliWaveMean}, rel ${T.cliRelMax})`);
      }
      // clone Idle vs clone Wave sanity
      let sw = true;
      for (const f of WAVE_FRAMES) {
        const a = P(`clone-idle-f${nn(f)}.png`); const b = P(`clone-wave-f${nn(f)}.png`);
        if (have(a) && have(b)) { const d = diffOf(a, b); if (!(d.pctOver >= T.switchPct)) { sw = false; px.failures.push(`clone Idle vs Wave f${f}: only ${d.pctOver.toFixed(2)}% pixels differ`); } }
      }
      pcheck(sw, 'clone runtime: Idle and Wave poses differ substantially at every Wave frame (the view model switches the state in the clone too)');
    }
  }
  report.pixels = px;
}
report.finishedAt = new Date().toISOString();
report.ok = failures.length === 0;
report.structure.groups = groups;
report.totalChecks = checks + (report.pixels ? report.pixels.passed + report.pixels.failed : 0);
mkdirSync(OUT, { recursive: true });
writeFileSync(resolve(OUT, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
console.log(`\nreport: ${resolve(OUT, 'report.json')}`);
if (failures.length) { console.error(`kiko-validate: ${failures.length} FAILED — first: ${failures[0]}`); process.exit(1); }
console.log('kiko-validate: all passed');
