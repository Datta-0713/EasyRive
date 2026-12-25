// Probe every rigging constraint of the official Rive CLI 1.16.0 (translation, rotation, scale, transform,
// distance, follow-path, ordering/chaining, IK strength).
//   node rea/tools/probe-constraints.mjs           (CLI only; no server needed; ~80 s)
// Writes rea/captures/_probe-constraints/results.json and out.log.
//
// Every case renders a small project through the CLI and reads back a measurement frame from the screenshot:
//   - G (the constrained component) is a <Node> holding three 8x8 dots at local (0,0) R, (40,0) G, (0,30) B;
//     read back as an affine frame { x, y, rot (deg), sx, sy } taken from the dot centroids (RML rotation is
//     in RADIANS).
//   - T (the target) is another such triple (orange/yellow/magenta dots), or a Shape / PointsPath for follow-path.
// All coordinates are artboard pixels, origin top-left, y down (the same space as the clone).
//
// The runtime formulas these numbers pin down live in rive-runtime (src/constraints/*.cpp); results feed
// docs/rive-spec-notes/m2-constraints.md and rea/tests/constraints.test.mjs.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runRive } from './rive.mjs';
import { readPng } from './png.mjs';
import { writeProject } from './export-rml.mjs';
import { buildRigTestDoc } from './rig-doc.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, '..', 'captures', '_probe-constraints');
mkdirSync(outDir, { recursive: true });
const lines = [];
const log = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); lines.push(s); };
const R = (deg) => (deg * Math.PI / 180).toFixed(6);
const OPT = { w: 760, h: 600 };
let seq = 0;

// ---------------------------------------------------------------------------------------------
// RML builders + frame reader
// ---------------------------------------------------------------------------------------------
function shapeDot(id, x, y, hex, name, size = 8) {
  return `<Shape x="${x}" y="${y}" name="${name}" id="0:${id}"><Rectangle name="Path" width="${size}" height="${size}" id="0:${id + 1}"/><Fill name="Fill" id="0:${id + 2}"><SolidColor colorValue="FF${hex}" name="Color" id="0:${id + 3}"/></Fill></Shape>`;
}
/** A triple of dots: local (0,0) colours[0], (spacing[0],0) colours[1], (0,spacing[1]) colours[2]. */
function triple(idBase, tag, attrs, extra = '', colors = ['FF0000', '00FF00', '0000FF'], spacing = [40, 30]) {
  return `<${tag} ${attrs} id="0:${idBase}">${extra}${shapeDot(idBase + 10, 0, 0, colors[0], 'Rx')}${shapeDot(idBase + 20, spacing[0], 0, colors[1], 'Gx')}${shapeDot(idBase + 30, 0, spacing[1], colors[2], 'By')}</${tag}>`;
}
const TCOL = ['FF8000', 'FFFF00', 'FF00FF'];
function centroid(img, hex, tol = 60) {
  const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
  let n = 0, sx = 0, sy = 0;
  for (let y = 0; y < img.height; y += 1) for (let x = 0; x < img.width; x += 1) {
    const i = (y * img.width + x) * 4;
    if (Math.abs(img.data[i] - r) < tol && Math.abs(img.data[i + 1] - g) < tol && Math.abs(img.data[i + 2] - b) < tol) { n += 1; sx += x; sy += y; }
  }
  return n ? [sx / n + 0.5, sy / n + 0.5] : null;
}
/** Affine frame of a dot triple: origin = R centroid, xAxis = (G-R)/40, yAxis = (B-R)/30. */
function frame(img, colors = ['FF0000', '00FF00', '0000FF'], spacing = [40, 30]) {
  const pR = centroid(img, colors[0]), pG = centroid(img, colors[1]), pB = centroid(img, colors[2]);
  if (!pR || !pG || !pB) return null;
  const ax = [(pG[0] - pR[0]) / spacing[0], (pG[1] - pR[1]) / spacing[0]];
  const ay = [(pB[0] - pR[0]) / spacing[1], (pB[1] - pR[1]) / spacing[1]];
  return {
    x: +(pR[0]).toFixed(2), y: +(pR[1]).toFixed(2),
    rot: +(Math.atan2(ax[1], ax[0]) * 180 / Math.PI).toFixed(2),
    sx: +Math.hypot(ax[0], ax[1]).toFixed(3), sy: +Math.hypot(ay[0], ay[1]).toFixed(3),
  };
}
function render(tag, body, opt = {}) {
  seq += 1;
  const { w, h, bg = 'FF101010', args = [], colors, spacing } = { ...OPT, ...opt };
  const dir = resolve(outDir, 'p-' + tag);
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, 'rive.yaml'), `name: probe-${tag}\nlogs:\n  file: build/rive.log\n  problems: build/problems.log\n`);
  writeFileSync(resolve(dir, 'scene.rml'), `<Rive version="1" kind="fragment">\n  <Artboard width="${w}" height="${h}" name="AB" id="0:1"><Fill name="Background"><SolidColor colorValue="${bg}" name="Color"/></Fill>${body}</Artboard>\n</Rive>\n`);
  const out = resolve(dir, 'out.png');
  const r = runRive([dir, ...args, `--screenshot=${out}`], { timeout: 60000 });
  const built = /built \(([^)]*)\)/.exec(r.stderr)?.[1] || '';
  let fr = null; let img = null;
  if (r.status === 0 && existsSync(out)) { img = readPng(out); fr = frame(img, colors, spacing); }
  return { frame: fr, img, status: r.status, built, error: r.status !== 0 ? (r.stderr || r.stdout).split('\n').filter((l) => /error/.test(l)).slice(0, 3).join(' | ') : '' };
}

const results = { cli: '1.16.0', generated: new Date().toISOString(), sections: {} };
function record(section, tag, r, extra = {}) {
  if (!results.sections[section]) results.sections[section] = [];
  results.sections[section].push({ tag, status: r.status, frame: r.frame, ...(r.error ? { error: r.error } : {}), ...extra });
  log(`[${section}] ${tag.padEnd(44)} ${r.status !== 0 ? 'FAILED ' + r.error : r.frame ? `x=${r.frame.x} y=${r.frame.y} rot=${r.frame.rot} sx=${r.frame.sx} sy=${r.frame.sy}` : 'no frame'}`);
}

// ---------------------------------------------------------------------------------------------
// A. TranslationConstraint — G (100,80) rot 20°, T (300,220) rot 30°
// ---------------------------------------------------------------------------------------------
const GR = `x="100" y="80" rotation="${R(20)}"`;
const G = (extra, gAttrs = GR) => triple(10, 'Node', gAttrs, extra);
const T = (attrs = `x="300" y="220" rotation="${R(30)}"`) => triple(100, 'Node', attrs, '', TCOL);
const TC = (a) => (a === null ? '' : `<TranslationConstraint targetId="0:100" ${a} name="tc"/>`);
log('--- translation ---');
for (const [tag, a] of [
  ['plain', null], ['default', ''], ['copyFactor-x-0.5', 'copyFactor="0.5"'], ['copyFactorY-0.5', 'copyFactorY="0.5"'],
  ['doesCopy-x-false', 'doesCopy="false"'], ['doesCopyY-false', 'doesCopyY="false"'], ['doesCopy-both-false', 'doesCopy="false" doesCopyY="false"'],
  ['offset', 'offset="true"'], ['offset-copyFactor-0.5', 'offset="true" copyFactor="0.5"'], ['offset-copyFactor-2', 'offset="true" copyFactor="2"'],
  ['min-250', 'min="true" minValue="250"'], ['max-250', 'max="true" maxValue="250"'], ['min-400', 'min="true" minValue="400"'], ['max-400', 'max="true" maxValue="400"'],
  ['min-250-max-350', 'min="true" minValue="250" max="true" maxValue="350"'],
  ['minY-150', 'minY="true" minValueY="150"'], ['maxY-150', 'maxY="true" maxValueY="150"'],
  ['strength-0', 'strength="0"'], ['strength-0.25', 'strength="0.25"'],
  ['copyFactor-2', 'copyFactor="2"'], ['copyFactor-0', 'copyFactor="0"'], ['copyFactor-neg-0.25', 'copyFactor="-0.25"'],
]) record('translation', tag, render('tr-' + tag, G(TC(a)) + T(), OPT));
record('translation', 'target-scaled (T scale 1.5,0.5)', render('tr-tscaled', G(TC('')) + T(`x="300" y="220" rotation="${R(30)}" scaleX="1.5" scaleY="0.5"`), OPT));
record('translation', 'g-scaled (G scale 2,2) copyFactor 0.5', render('tr-gscaled', G(TC('copyFactor="0.5"'), `x="100" y="80" rotation="${R(20)}" scaleX="2" scaleY="2"`) + T(), OPT));

// spaces: PG(60,50) holds G at local (40,20); PT(20,10) holds T at local (160,60)
const pg = (attrs, a) => `<Node ${attrs} name="PG" id="0:500">${triple(10, 'Node', 'x="40" y="20"', TC(a))}</Node>`;
const pt = (attrs) => `<Node ${attrs} name="PT" id="0:600">${triple(100, 'Node', 'x="160" y="60"', '', TCOL)}</Node>`;
const SP = [['world/world', ''], ['source-local', 'sourceSpaceValue="local"'], ['dest-local', 'destSpaceValue="local"'], ['local/local', 'sourceSpaceValue="local" destSpaceValue="local"']];
const spTag = (t) => t.replace(/\//g, '-');
log('--- translation spaces ---');
record('translationSpaces', 'none: PG(60,50) PT(20,10)', render('sp-a-none', pg('x="60" y="50"', null) + pt('x="20" y="10"'), OPT));
for (const [t, a] of SP) record('translationSpaces', `a: PG(60,50) PT(20,10) ${t}`, render('sp-a-' + spTag(t), pg('x="60" y="50"', a) + pt('x="20" y="10"'), OPT));
record('translationSpaces', 'none: PG rot90', render('sp-b-none', pg(`x="60" y="50" rotation="${R(90)}"`, null) + pt('x="20" y="10"'), OPT));
for (const [t, a] of SP) record('translationSpaces', `b: PG rot90 ${t}`, render('sp-b-' + spTag(t), pg(`x="60" y="50" rotation="${R(90)}"`, a) + pt('x="20" y="10"'), OPT));
record('translationSpaces', 'none: PT(200,40) rot90', render('sp-c-none', pg('x="60" y="50"', null) + pt(`x="200" y="40" rotation="${R(90)}"`), OPT));
for (const [t, a] of SP) record('translationSpaces', `c: PT(200,40) rot90 ${t}`, render('sp-c-' + spTag(t), pg('x="60" y="50"', a) + pt(`x="200" y="40" rotation="${R(90)}"`), OPT));
record('translationSpaces', 'none: PT(200,40) rot90 scale 2', render('sp-d-none', pg('x="60" y="50"', null) + pt(`x="200" y="40" rotation="${R(90)}" scaleX="2" scaleY="2"`), OPT));
for (const [t, a] of SP) record('translationSpaces', `d: PT(200,40) rot90 scale2 ${t}`, render('sp-d-' + spTag(t), pg('x="60" y="50"', a) + pt(`x="200" y="40" rotation="${R(90)}" scaleX="2" scaleY="2"`), OPT));
for (const [t, a] of SP) record('translationSpaces', `e: PG rot90 min 80 ${t}`, render('sp-e-' + spTag(t), pg(`x="60" y="50" rotation="${R(90)}"`, `${a} min="true" minValue="80"`) + pt('x="20" y="10"'), OPT));

// ---------------------------------------------------------------------------------------------
// B. RotationConstraint — G (120,100) rot 20° scale (1.5,0.75); T (300,220) rot 30°
// ---------------------------------------------------------------------------------------------
const GS = `x="120" y="100" rotation="${R(20)}" scaleX="1.5" scaleY="0.75"`;
const RC = (a) => (a === null ? '' : `<RotationConstraint targetId="0:100" ${a} name="rc"/>`);
log('--- rotation ---');
for (const [tag, a] of [
  ['plain', null], ['default', ''], ['copyFactor-0.5', 'copyFactor="0.5"'], ['copyFactor-2', 'copyFactor="2"'], ['offset', 'offset="true"'],
  ['doesCopy-false', 'doesCopy="false"'], ['strength-0.5', 'strength="0.5"'], ['strength-0', 'strength="0"'],
  ['min-0.7', 'min="true" minValue="0.7"'], ['max-0.4', 'max="true" maxValue="0.4"'], ['min-0.7-max-1.2', 'min="true" minValue="0.7" max="true" maxValue="1.2"'],
  ['copyFactor-0.5-offset', 'copyFactor="0.5" offset="true"'],
]) record('rotation', tag, render('rot-' + tag, G(RC(a), GS) + T(), OPT));
// rotation spaces
const rotPg = (attrs, a) => `<Node ${attrs} name="PG" id="0:500">${triple(10, 'Node', `x="40" y="20" rotation="${R(20)}"`, RC(a))}</Node>`;
const rotPt = (attrs) => `<Node ${attrs} name="PT" id="0:600">${triple(100, 'Node', `x="160" y="60" rotation="${R(30)}"`, '', TCOL)}</Node>`;
record('rotationSpaces', 'none: CG(60,50) TG(20,10)', render('rotsp-none', rotPg('x="60" y="50"', null) + rotPt('x="20" y="10"'), OPT));
record('rotationSpaces', 'source-local (PT rot90: T local 30)', render('rotsp-src', rotPg('x="60" y="50"', 'sourceSpaceValue="local"') + rotPt(`x="20" y="10" rotation="${R(90)}"`), OPT));
record('rotationSpaces', 'dest-local (PG rot90: local 30 -> world 120)', render('rotsp-dst', rotPg(`x="60" y="50" rotation="${R(90)}"`, 'destSpaceValue="local"') + rotPt('x="20" y="10"'), OPT));
record('rotationSpaces', 'minMax local (PG rot90, min 0.7)', render('rotsp-minlocal', rotPg(`x="60" y="50" rotation="${R(90)}"`, 'min="true" minValue="0.7" minMaxSpaceValue="local"') + rotPt('x="20" y="10"'), OPT));
record('rotationSpaces', 'minMax world (PG rot90, min 0.7)', render('rotsp-minworld', rotPg(`x="60" y="50" rotation="${R(90)}"`, 'min="true" minValue="0.7"') + rotPt('x="20" y="10"'), OPT));

// ---------------------------------------------------------------------------------------------
// C. ScaleConstraint — T (300,220) rot 30° scale (2, 0.5)
// ---------------------------------------------------------------------------------------------
const SC = (a) => (a === null ? '' : `<ScaleConstraint targetId="0:100" ${a} name="sc"/>`);
const TS = () => T(`x="300" y="220" rotation="${R(30)}" scaleX="2" scaleY="0.5"`);
log('--- scale ---');
for (const [tag, a] of [
  ['plain', null], ['default', ''], ['copyFactor-0.5', 'copyFactor="0.5"'], ['copyFactorY-2', 'copyFactorY="2"'], ['offset', 'offset="true"'],
  ['doesCopy-false', 'doesCopy="false"'], ['doesCopyY-false', 'doesCopyY="false"'], ['strength-0.5', 'strength="0.5"'],
  ['min-1.5', 'min="true" minValue="1.5"'], ['max-0.75', 'max="true" maxValue="0.75"'], ['minY-0.9', 'minY="true" minValueY="0.9"'], ['maxY-0.4', 'maxY="true" maxValueY="0.4"'],
]) record('scale', tag, render('sc-' + tag, G(SC(a), GS) + TS(), OPT));

// ---------------------------------------------------------------------------------------------
// D. TransformConstraint
// ---------------------------------------------------------------------------------------------
const XC = (a) => (a === null ? '' : `<TransformConstraint targetId="0:100" ${a} name="xc"/>`);
log('--- transform ---');
for (const [tag, a] of [['plain', null], ['default', ''], ['strength-0.5', 'strength="0.5"'], ['strength-0.25', 'strength="0.25"'], ['origin-0.5', 'originX="0.5" originY="0.5"']]) {
  record('transform', tag, render('xf-' + tag, G(XC(a), `x="120" y="100" rotation="${R(20)}" scaleX="1.5" scaleY="0.75"`) + TS(), OPT));
}
const shapeT = (attrs = `x="300" y="220" rotation="${R(30)}"`, id = 300) => `<Shape ${attrs} name="ST" id="0:${id}"><Rectangle name="Path" width="80" height="40" id="0:${id + 1}"/><Fill name="Fill" id="0:${id + 2}"><SolidColor colorValue="FFA0A0A0" name="Color" id="0:${id + 3}"/></Fill></Shape>`;
record('transform', 'target Shape, origin 0.5 (inert: no constraint bounds)', render('xf-shape-origin', G(`<TransformConstraint targetId="0:300" originX="0.5" originY="0.5" name="xc"/>`, 'x="120" y="100"') + shapeT(), OPT));

// ---------------------------------------------------------------------------------------------
// E. DistanceConstraint — G (120,100); T (300,220); |G-T| = 216.33
// ---------------------------------------------------------------------------------------------
const DC = (a) => (a === null ? '' : `<DistanceConstraint targetId="0:100" ${a} name="dc"/>`);
log('--- distance ---');
for (const [tag, a] of [
  ['plain', null], ['default (closer 100)', ''], ['closer-100', 'distance="100" modeValue="closer"'], ['closer-300', 'distance="300" modeValue="closer"'], ['closer-216.33', 'distance="216.33" modeValue="closer"'],
  ['further-300', 'distance="300" modeValue="further"'], ['further-100', 'distance="100" modeValue="further"'], ['further-0', 'distance="0" modeValue="further"'],
  ['exact-100', 'distance="100" modeValue="exact"'], ['exact-300', 'distance="300" modeValue="exact"'], ['exact-0', 'distance="0" modeValue="exact"'],
  ['closer-100-strength-0.5', 'distance="100" modeValue="closer" strength="0.5"'], ['further-300-strength-0.25', 'distance="300" modeValue="further" strength="0.25"'],
]) record('distance', tag, render('ds-' + tag, G(DC(a), `x="120" y="100" rotation="${R(20)}" scaleX="1.5" scaleY="0.75"`) + T(), OPT));

// ---------------------------------------------------------------------------------------------
// F. FollowPathConstraint — target Shape (40,30) holding the open 3-point polyline
//    local (100,120) -> (260,120) -> (260,220)  (length 160 + 100 = 260)
// ---------------------------------------------------------------------------------------------
const PTS = [[100, 120], [260, 120], [260, 220]];
const FP_SHAPE = ({ tx = 40, ty = 30, rot = 0, sx = 1, sy = 1, closed = 'isClosed="false"', id = 300 } = {}) => `<Shape x="${tx}" y="${ty}" rotation="${rot}" scaleX="${sx}" scaleY="${sy}" name="TS" id="0:${id}"><PointsPath ${closed} name="Path" id="0:${id + 10}">${PTS.map((p, i) => `<StraightVertex x="${p[0]}" y="${p[1]}" id="0:${id + 11 + i}"/>`).join('')}</PointsPath><Stroke name="Stroke" id="0:${id + 20}"><SolidColor colorValue="FFA0A0A0" name="Color" id="0:${id + 21}"/></Stroke></Shape>`;
const FP = (a, target = 300) => `<FollowPathConstraint targetId="0:${target}" ${a} name="fc"/>`;
log('--- follow path ---');
for (const d of [0, 0.25, 0.5, 0.75, 1, 1.25, -0.25, -1, 2]) {
  record('followPath', `orient=false distance=${d}`, render('fp-d' + String(d).replace('-', 'm').replace('.', '_'), G(FP(`distance="${d}" orient="false"`)) + FP_SHAPE(), OPT));
}
for (const [tag, a] of [
  ['default d0', 'distance="0"'], ['default d0.25', 'distance="0.25"'], ['default d0.5', 'distance="0.5"'], ['default d0.75', 'distance="0.75"'], ['default d1', 'distance="1"'],
  ['d0.75 strength-0.5', 'distance="0.75" strength="0.5"'], ['d0.75 strength-0.25', 'distance="0.75" strength="0.25"'], ['d0.5 strength-0', 'distance="0.5" strength="0"'],
  ['offset d0.25 (own local added in path space)', 'distance="0.25" orient="false" offset="true"'], ['offset d0.5', 'distance="0.5" orient="false" offset="true"'],
  ['offset d0.25 strength-0.5', 'distance="0.25" orient="false" offset="true" strength="0.5"'],
]) record('followPath', tag, render('fp-' + tag.replace(/[ .="]/g, '_').replace(/_+/g, '_'), G(FP(a)) + FP_SHAPE(), OPT));
// target transform variants (position = target world matrix applied to the path point)
record('followPath', 'T(300,250) rot90 orient=false d0.5', render('fp-r90-of', G(FP('distance="0.5" orient="false"')) + FP_SHAPE({ tx: 300, ty: 250, rot: R(90) }), OPT));
record('followPath', 'T(300,250) rot90 orient=true d0.5', render('fp-r90-ot', G(FP('distance="0.5"')) + FP_SHAPE({ tx: 300, ty: 250, rot: R(90) }), OPT));
record('followPath', 'T(300,250) rot90 orient=true d0.5 strength-0.5', render('fp-r90-ot-s5', G(FP('distance="0.5" strength="0.5"')) + FP_SHAPE({ tx: 300, ty: 250, rot: R(90) }), OPT));
record('followPath', 'T(300,250) rot90 orient=true d0.75', render('fp-r90-ot-75', G(FP('distance="0.75"')) + FP_SHAPE({ tx: 300, ty: 250, rot: R(90) }), OPT));
record('followPath', 'T(300,250) rot-45 orient=true d0.5', render('fp-rm45-ot', G(FP('distance="0.5"')) + FP_SHAPE({ tx: 300, ty: 250, rot: R(-45) }), OPT));
record('followPath', 'T(300,250) rot-45 orient=true d0.5 strength-0.5', render('fp-rm45-ot-s5', G(FP('distance="0.5" strength="0.5"')) + FP_SHAPE({ tx: 300, ty: 250, rot: R(-45) }), OPT));
record('followPath', 'T(300,250) rot-45 orient=false d0.5', render('fp-rm45-of', G(FP('distance="0.5" orient="false"')) + FP_SHAPE({ tx: 300, ty: 250, rot: R(-45) }), OPT));
record('followPath', 'T scale (2,0.5) orient=false d0.5 (path measured in world space)', render('fp-sx2sy05-of', G(FP('distance="0.5" orient="false"')) + FP_SHAPE({ sx: 2, sy: 0.5 }), OPT));
record('followPath', 'T scale (2,0.5) orient=false d0.75', render('fp-sx2sy05-of-75', G(FP('distance="0.75" orient="false"')) + FP_SHAPE({ sx: 2, sy: 0.5 }), OPT));
record('followPath', 'T scale (2,0.5) orient=true d0.75', render('fp-sx2sy05-ot-75', G(FP('distance="0.75"')) + FP_SHAPE({ sx: 2, sy: 0.5 }), OPT));
record('followPath', 'T scale (2,2) orient=true d0.75 strength-0.5', render('fp-sx2sy2-ot-75-s5', G(FP('distance="0.75" strength="0.5"')) + FP_SHAPE({ sx: 2, sy: 2 }), OPT));
// closed path (closing segment (260,220)->(100,120) = 188.68, total 448.68) + omitted isClosed (= open in CLI)
record('followPath', 'closed d0.5 orient=false', render('fp-closed-05', G(FP('distance="0.5" orient="false"')) + FP_SHAPE({ closed: 'isClosed="true"' }), OPT));
record('followPath', 'closed d1 orient=false (end == start)', render('fp-closed-1', G(FP('distance="1" orient="false"')) + FP_SHAPE({ closed: 'isClosed="true"' }), OPT));
record('followPath', 'isClosed omitted d0.5 (CLI default = open)', render('fp-omit-05', G(FP('distance="0.5" orient="false"')) + FP_SHAPE({ closed: '' }), OPT));
// two paths in the target Shape: Rectangle 40x40 (perimeter 160) first, then the polyline (260) -> total 420
const TWO = `<Shape x="40" y="30" name="TS" id="0:300"><Rectangle x="-300" y="-300" width="40" height="40" name="R1" id="0:330"/><PointsPath isClosed="false" name="Path" id="0:310"><StraightVertex x="100" y="120" id="0:311"/><StraightVertex x="260" y="120" id="0:312"/><StraightVertex x="260" y="220" id="0:313"/></PointsPath><Stroke name="Stroke" id="0:320"><SolidColor colorValue="FFA0A0A0" name="Color" id="0:321"/></Stroke></Shape>`;
record('followPath', 'two paths (rect 160 + polyline 260) d0.5', render('fp-two-05', G(FP('distance="0.5" orient="false"')) + TWO, OPT));
record('followPath', 'two paths d0.79', render('fp-two-079', G(FP('distance="0.79" orient="false"')) + TWO, OPT));
// target = the PointsPath itself (id 0:310)
record('followPath', 'target = Path id, d0.5 orient=false', render('fp-pathid-of', G(FP('distance="0.5" orient="false"', 310)) + FP_SHAPE(), OPT));
record('followPath', 'target = Path id, d0.5 orient default', render('fp-pathid-ot', G(FP('distance="0.5"', 310)) + FP_SHAPE(), OPT));
// target = a non-path Node (300,220) rot 30°: transform copy (pos + rot), node keeps its own scale
record('followPath', 'target = Node, orient default', render('fp-node-ot', G(FP('distance="0.5"', 100)) + T(`x="300" y="220" rotation="${R(30)}" scaleX="2" scaleY="0.5"`), OPT));
record('followPath', 'target = Node, orient=false', render('fp-node-of', G(FP('distance="0.5" orient="false"', 100)) + T(`x="300" y="220" rotation="${R(30)}"`), OPT));
record('followPath', 'target = Node, strength-0.5', render('fp-node-s5', G(FP('distance="0.5" strength="0.5"', 100)) + T(), OPT));
// spaces: PG(30,40) holds G (100,80); PT(10,150) holds the target Shape (40,30) -> path world (270,150) at d0.5
const fpIn = (a, shapeOpts = {}, pt = 'x="10" y="150"') => `<Node x="30" y="40" name="PG" id="0:500">${G(FP(a))}</Node><Node ${pt} name="PT" id="0:600">${FP_SHAPE(shapeOpts)}</Node>`;
record('followPathSpaces', 'none', render('fp-sp-none', fpIn('distance="0.5" orient="false"'), OPT));
for (const [t, a] of [['world/world', ''], ['source-local', 'sourceSpaceValue="local"'], ['dest-local', 'destSpaceValue="local"'], ['local/local', 'sourceSpaceValue="local" destSpaceValue="local"']]) {
  record('followPathSpaces', `parent ${t}`, render('fp-sp-' + spTag(t), fpIn(`distance="0.5" orient="false" ${a}`), OPT));
}
// missing target is a CLI build error
record('followPath', 'dangling targetId (build error)', render('fp-dangling', G(FP('distance="0.5"', 999)) + FP_SHAPE(), OPT));

// ---------------------------------------------------------------------------------------------
// G. Ordering / chaining
// ---------------------------------------------------------------------------------------------
log('--- ordering / chaining ---');
const T1 = () => T(`x="300" y="220" rotation="${R(30)}"`);
const T2 = () => triple(200, 'Node', `x="100" y="100" rotation="${R(60)}"`, '', TCOL);
const TCt = (t, a = '') => `<TranslationConstraint targetId="0:${t}" ${a} name="tc"/>`;
const RCt = (t, a = '') => `<RotationConstraint targetId="0:${t}" ${a} name="rc"/>`;
record('ordering', 'plain', render('ord-plain', G('') + T1() + T2(), OPT));
record('ordering', '[T1, T2 strength 0.5] -> lerp from first result', render('ord-a', G(TCt(100) + TCt(200, 'strength="0.5"')) + T1() + T2(), OPT));
record('ordering', '[T2 strength 0.5, T1]', render('ord-b', G(TCt(200, 'strength="0.5"') + TCt(100)) + T1() + T2(), OPT));
record('ordering', '[RC T2, TC T1]', render('ord-c', G(RCt(200) + TCt(100)) + T1() + T2(), OPT));
record('ordering', '[TC T1, RC T2]', render('ord-d', G(TCt(100) + RCt(200)) + T1() + T2(), OPT));
record('ordering', '[TC T2 strength 0.5, RC T2]', render('ord-e', G(TCt(200, 'strength="0.5"') + RCt(200)) + T1() + T2(), OPT));
const PGW = (inner) => `<Node x="360" y="100" rotation="${R(90)}" name="PG" id="0:500">${inner}</Node>`;
record('ordering', 'parent PG(360,100) rot90 plain', render('ord-f0', PGW(G('')) + T1(), OPT));
record('ordering', 'parent PG rot90 [TC T1 dest-local, RC T1 source-local]', render('ord-f2', PGW(G(TCt(100, 'destSpaceValue="local"') + RCt(100, 'sourceSpaceValue="local"'))) + T1(), OPT));
record('ordering', 'parent PG rot90 [RC T1, TC T1 dest-local] (final local rot from constrained world)', render('ord-f3', PGW(G(RCt(100) + TCt(100, 'destSpaceValue="local"'))) + T1(), OPT));
// chained targets: M constrained to T1, G constrained to M
const M = () => triple(300, 'Node', 'x="50" y="50"', TCt(100), TCOL);
record('ordering', 'chain plain M', render('chain-plain', M() + G('') + T1(), OPT));
record('ordering', 'chain G->M->T1', render('chain-a', M() + G(TCt(300)) + T1(), OPT));
const P = () => `<Node x="10" y="10" name="P" id="0:400">${TCt(100)}${triple(10, 'Node', 'x="100" y="80" rotation="0"')}</Node>`;
record('ordering', 'parent constrained: P->T1, child G local (100,80)', render('chain-b', P() + T1(), OPT));
record('ordering', 'parent plain', render('chain-b0', P().replace(TCt(100), '') + T1(), OPT));
const T2C = () => triple(200, 'Node', 'x="100" y="100"', TCt(100), TCOL);
record('ordering', 'chain G->T2->T1 (target itself constrained)', render('chain-c', G(TCt(200)) + T2C() + T1(), OPT));

// ---------------------------------------------------------------------------------------------
// H. IK strength: the M2 rig oracle document (clone factories -> RML) with fore.ik.strength = s.
//    Measured: pixel centroid of the orange skinned arm band (#ff9848).
// ---------------------------------------------------------------------------------------------
log('--- IK strength (arm band centroid) ---');
function imgCentroid(img, [r, g, b], tol = 30) {
  let n = 0, sx = 0, sy = 0;
  for (let y = 0; y < img.height; y += 1) for (let x = 0; x < img.width; x += 1) {
    const i = (y * img.width + x) * 4;
    if (Math.abs(img.data[i] - r) < tol && Math.abs(img.data[i + 1] - g) < tol && Math.abs(img.data[i + 2] - b) < tol) { n += 1; sx += x; sy += y; }
  }
  return n ? [+(sx / n + 0.5).toFixed(2), +(sy / n + 0.5).toFixed(2), n] : null;
}
const base = buildRigTestDoc();
base.animations = [];
results.sections.ikStrength = [];
for (const s of [1, 0.75, 0.5, 0.25, 0]) {
  const doc = JSON.parse(JSON.stringify(base));
  const fore = Object.values(doc.nodes).find((n) => n.name === 'Fore');
  fore.ik.strength = s;
  const dir = resolve(outDir, 'p-ik-' + s);
  mkdirSync(dir, { recursive: true });
  writeProject(dir, doc, 'ik-' + String(s).replace('.', '_'));
  const out = resolve(dir, 'out.png');
  const r = runRive([dir, `--screenshot=${out}`], { timeout: 60000 });
  const c = r.status === 0 && existsSync(out) ? imgCentroid(readPng(out), [255, 152, 72]) : null;
  results.sections.ikStrength.push({ tag: 'strength=' + s, status: r.status, armCentroid: c });
  log(`[ikStrength] strength=${String(s).padEnd(32)} ${c ? `arm centroid x=${c[0]} y=${c[1]} (n=${c[2]})` : 'FAILED'}`);
}

const total = Object.values(results.sections).reduce((n, a) => n + a.length, 0);
const failed = Object.values(results.sections).flat().filter((c) => c.status !== 0 && !/dangling/.test(c.tag)).length;
log(`\n${total} cases, ${failed} unexpected failures`);
writeFileSync(resolve(outDir, 'results.json'), JSON.stringify(results, null, 1), 'utf8');
writeFileSync(resolve(outDir, 'out.log'), lines.join('\n') + '\n', 'utf8');
console.log(lines.slice(-1)[0]);
