// Measure the oracle screenshot of rea/oracle/primitives and compare with the clone's geometry core.
//   node rea/tools/oracle-primitives.mjs [shot.png]
import { readPng, bbox } from './png.mjs';
import {
  createGeometry, buildShapeContours, transformContours, flattenContours, boundsOfPolylines,
  localMatrix, trimPolylines, dashPolylines, rectContours, ellipseContours,
} from '../../src/editor/scene/index.js';

const img = readPng(process.argv[2] || 'rea/oracle/primitives/shot.png');
if (img.width !== 500 || img.height !== 500) throw new Error(`unexpected size ${img.width}x${img.height}`);

const C = {
  red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255], yellow: [255, 255, 0],
  magenta: [255, 0, 255], cyan: [0, 255, 255], white: [255, 255, 255],
};
function classifier(c, tol = 70) { return (r, g, b) => Math.abs(r - c[0]) <= tol && Math.abs(g - c[1]) <= tol && Math.abs(b - c[2]) <= tol; }
function region(x0, y0, x1, y1, pred) {
  const sub = { width: img.width, height: img.height, data: img.data };
  const b = bbox(sub, (r, g, bl, a) => { void a; return false; });
  void b;
  let bx0 = Infinity, by0 = Infinity, bx1 = -1, by1 = -1, n = 0;
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
    const i = (y * img.width + x) * 4;
    if (pred(img.data[i], img.data[i + 1], img.data[i + 2])) { n += 1; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  }
  return n ? { x0: bx0, y0: by0, x1: bx1, y1: by1, w: bx1 - bx0 + 1, h: by1 - by0 + 1, n } : null;
}
function runsRow(y, x0, x1, pred) {
  const out = []; let start = -1;
  for (let x = x0; x <= x1 + 1; x += 1) {
    let on = false;
    if (x <= x1) { const i = (y * img.width + x) * 4; on = !!pred(img.data[i], img.data[i + 1], img.data[i + 2]); }
    if (on && start < 0) start = x;
    if (!on && start >= 0) { out.push([start, x - 1]); start = -1; }
  }
  return out;
}
function runsCol(x, y0, y1, pred) {
  const out = []; let start = -1;
  for (let y = y0; y <= y1 + 1; y += 1) {
    let on = false;
    if (y <= y1) { const i = (y * img.width + x) * 4; on = !!pred(img.data[i], img.data[i + 1], img.data[i + 2]); }
    if (on && start < 0) start = y;
    if (!on && start >= 0) { out.push([start, y - 1]); start = -1; }
  }
  return out;
}
const fmt = (v) => (Math.round(v * 100) / 100).toString();
const fmtRuns = (r) => r.map(([a, b]) => `${a}-${b}`).join(' ');

// ---------------------------------------------------------------------------------------------
// Measure
// ---------------------------------------------------------------------------------------------
const M = {};
M.starA_red6 = { ...region(10, 8, 150, 150, classifier(C.red)), rowMid: fmtRuns(runsRow(80, 10, 150, classifier(C.red))), colMid: fmtRuns(runsCol(80, 8, 150, classifier(C.red))) };
M.starB_green5 = { ...region(150, 8, 285, 150, classifier(C.green)), rowMid: fmtRuns(runsRow(80, 150, 285, classifier(C.green))), colMid: fmtRuns(runsCol(215, 8, 150, classifier(C.green))) };
M.starC_blue5r10 = { ...region(285, 8, 420, 150, classifier(C.blue)), rowMid: fmtRuns(runsRow(80, 285, 420, classifier(C.blue))), colMid: fmtRuns(runsCol(350, 8, 150, classifier(C.blue))) };
M.polyD_yellow6 = { ...region(10, 145, 150, 262, classifier(C.yellow)), rowMid: fmtRuns(runsRow(200, 10, 150, classifier(C.yellow))), colMid: fmtRuns(runsCol(80, 145, 262, classifier(C.yellow))) };
M.rectE_magenta = { ...region(150, 145, 285, 262, classifier(C.magenta)), rowTop: fmtRuns(runsRow(155, 150, 285, classifier(C.magenta))), rowMid: fmtRuns(runsRow(200, 150, 285, classifier(C.magenta))) };
M.rectF_cyan = { ...region(285, 145, 420, 262, classifier(C.cyan)), rowMid: fmtRuns(runsRow(200, 285, 420, classifier(C.cyan))) };
M.rectF_whiteDash = { ...region(285, 150, 420, 262, classifier(C.white, 60)), rowTop: fmtRuns(runsRow(162, 285, 420, classifier(C.white, 60))), colLeft: fmtRuns(runsCol(292, 150, 262, classifier(C.white, 60))) };
M.rectG_green = { ...region(10, 270, 150, 400, (r, g, b) => Math.abs(r - 0x33) < 40 && Math.abs(g - 0xaa) < 40 && Math.abs(b - 0x55) < 40), rowTop: fmtRuns(runsRow(290, 10, 150, (r, g, b) => g > 100 && r < 120)) };
M.ellH_trim = { ...region(150, 270, 285, 400, classifier(C.green)), rowBottomOuter: fmtRuns(runsRow(385, 150, 285, classifier(C.green))), rowMid: fmtRuns(runsRow(330, 150, 285, classifier(C.green))), colMid: fmtRuns(runsCol(215, 270, 400, classifier(C.green))) };
const probe = (x, y) => { const i = (y * img.width + x) * 4; return '#' + [img.data[i], img.data[i + 1], img.data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join(''); };
M.gradI = { x290: probe(291, 330), x350: probe(350, 330), x409: probe(409, 330), x290y300: probe(291, 300), x409y360: probe(409, 360) };

console.log('=== MEASURED (oracle rive 1.16.0) ===');
for (const [k, v] of Object.entries(M)) console.log(k.padEnd(18), JSON.stringify(v));

// ---------------------------------------------------------------------------------------------
// Predicted from our core (shape local -> artboard by translating with the shape position)
// ---------------------------------------------------------------------------------------------
function predicted(kind, x, y, props) {
  const g = createGeometry(kind, props);
  const contours = buildShapeContours({ paths: [g] }, (_id, _p, fallback) => fallback);
  const wc = transformContours(contours, localMatrix(x, y, 0, 1, 1));
  const flat = flattenContours(wc, 0.1);
  return { g, flat, b: boundsOfPolylines(flat) };
}
const P = {};
P.starA = predicted('star', 80, 80, { width: 120, height: 120, points: 6, innerRadius: 0.5 });
P.starB = predicted('star', 215, 80, { width: 120, height: 120, points: 5, innerRadius: 0.45 });
P.starC = predicted('star', 350, 80, { width: 120, height: 120, points: 5, innerRadius: 0.5, cornerRadius: 10 });
P.polyD = predicted('polygon', 80, 200, { width: 100, height: 100, points: 6 });
P.rectE = predicted('rect', 215, 200, { width: 120, height: 100, cornerRadiusTL: 30, linkCornerRadius: false });
P.rectG = predicted('rect', 80, 330, { width: 120, height: 90, cornerRadiusTL: 20 });
console.log('\n=== PREDICTED (clone geometry, flattened bbox in artboard px) ===');
for (const [k, v] of Object.entries(P)) {
  const b = v.b;
  console.log(k.padEnd(8), `x ${fmt(b.x)}..${fmt(b.x + b.w)}  y ${fmt(b.y)}..${fmt(b.y + b.h)}  (w ${fmt(b.w)} h ${fmt(b.h)})`);
}
// print star vertices (unrounded first 8 points) for reference
const starPts = P.starA.g;
void starPts;
const showVerts = (name, pr) => console.log(name, 'verts:', pr.g.vertices ? pr.g.vertices.map((v) => `(${fmt(v.x + (name === 'starA' ? 80 : name === 'starB' ? 215 : name === 'starC' ? 350 : name === 'polyD' ? 80 : 0))},${fmt(v.y + (name === 'polyD' ? 200 : 80))})`).join(' ') : pr.flat[0].pts.map((p) => `(${fmt(p.x)},${fmt(p.y)})`).join(' '));
showVerts('starA', P.starA);
showVerts('starB', P.starB);
showVerts('polyD', P.polyD);
showVerts('starC', P.starC);

// Trim ellipse: our flattened geometry
{
  const g = createGeometry('ellipse', { width: 120, height: 120 });
  const c = transformContours(buildShapeContours({ paths: [g] }, (_i, _p, f) => f), localMatrix(215, 330, 0, 1, 1));
  const flat = flattenContours(c, 0.05);
  const trimmed = trimPolylines(flat, { start: 0.25, end: 0.75, offset: 0, mode: 'sequential' });
  const bb = boundsOfPolylines(trimmed);
  console.log('ellH trim predicted bbox:', `x ${fmt(bb.x)}..${fmt(bb.x + bb.w)} y ${fmt(bb.y)}..${fmt(bb.y + bb.h)}`, 'len', fmt(flat[0].length), 'trimlen', fmt(trimmed.reduce((a, p) => a + p.length, 0)));
}
// Dash rect F: perimeter runs along top edge
{
  const g = createGeometry('rect', { width: 120, height: 80 });
  const c = transformContours(buildShapeContours({ paths: [g] }, (_i, _p, f) => f), localMatrix(350, 200, 0, 1, 1));
  const flat = flattenContours(c, 0.05);
  const dashed = dashPolylines(flat, { offset: 0, dashes: [{ length: 20 }, { length: 10 }] });
  console.log('rectF first pts of contour:', flat[0].pts.slice(0, 6).map((p) => `(${fmt(p.x)},${fmt(p.y)})`).join(' '), 'len', fmt(flat[0].length));
  console.log('rectF dashed pl count', dashed.length, 'first 3:', dashed.slice(0, 3).map((pl) => `(${fmt(pl.pts[0].x)},${fmt(pl.pts[0].y)})->(${fmt(pl.pts[pl.pts.length - 1].x)},${fmt(pl.pts[pl.pts.length - 1].y)})`).join(' '));
}
// Rect E top-left corner: measure x where fill starts at y=151 (top row region) from our contour
{
  const c = P.rectE.flat[0].pts;
  console.log('rectE top edge points:', c.filter((p) => p.y < 152).slice(0, 12).map((p) => `(${fmt(p.x)},${fmt(p.y)})`).join(' '));
}
void rectContours; void ellipseContours;
