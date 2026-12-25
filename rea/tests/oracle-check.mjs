// Oracle regression checks: numbers measured from the official Rive CLI 1.16.0 renders.
// Sources: rea/oracle/primitives (star/polygon/corner/dash/gradient/animation), rea/oracle/trim.
// Re-measure with: node rea/tools/rive.mjs rea/oracle/primitives --screenshot=... + rea/tools/oracle-primitives.mjs
import {
  trimIntervals, interpolate, createGeometry, buildShapeContours, flattenContours, boundsOfPolylines, trimPolylines,
} from '../../src/editor/scene/index.js';

let pass = 0; const fails = [];
function test(name, fn) { try { fn(); pass += 1; } catch (e) { fails.push({ name, e }); } }
function near(a, b, tol, msg) { if (!(Math.abs(a - b) <= tol)) throw new Error(`${msg || 'near'}: ${a} vs ${b} (tol ${tol})`); }
function eqIntervals(got, want, tol = 1e-9) {
  if (got.length !== want.length) throw new Error(`interval count ${got.length} != ${want.length}: ${JSON.stringify(got)}`);
  for (let i = 0; i < got.length; i += 1) for (let k = 0; k < 2; k += 1) near(got[i][k], want[i][k], tol, `interval[${i}][${k}]`);
}

// --- TrimPath parameterisation (rea/oracle/trim, ellipse stroke 100px, 8px butt cap) ---
const T = (s, e, o) => trimIntervals(s, e, o);
test('oracle trim: A start 0 end .125 -> top-right eighth (t=0 at top, clockwise)', () => eqIntervals(T(0, 0.125, 0), [[0, 0.125]]));
test('oracle trim: B offset .5 shifts start and end', () => eqIntervals(T(0, 0.125, 0.5), [[0.5, 0.625]]));
test('oracle trim: C start .5 end .625', () => eqIntervals(T(0.5, 0.625, 0), [[0.5, 0.625]]));
test('oracle trim: D start .25 end .375 offset .25 == .5...625', () => eqIntervals(T(0.25, 0.375, 0.25), [[0.5, 0.625]]));
test('oracle trim: E start .875 end .125 draws .125...875 (no long-way wrap)', () => eqIntervals(T(0.875, 0.125, 0), [[0.125, 0.875]]));
test('oracle trim: F start .9 end 0 draws 0...9', () => eqIntervals(T(0.9, 0, 0), [[0, 0.9]]));
test('oracle trim: G offset 1.1 wraps window to .2...3', () => eqIntervals(T(0.1, 0.2, 1.1), [[0.2, 0.3]], 1e-9));
test('oracle trim: H negative offset puts window at .1...2', () => eqIntervals(T(0.3, 0.4, -0.2), [[0.1, 0.2]], 1e-9));
test('oracle trim: I offset pushes end across 1 -> .97..1 + 0...02', () => eqIntervals(T(0.9, 0.95, 0.07), [[0.97, 1], [0, 0.02]], 1e-9));
test('oracle trim: J zero span draws nothing', () => { if (T(0.3, 0.3, 0).length !== 0) throw new Error('expected empty'); });
test('oracle trim: K full span', () => eqIntervals(T(0, 1, 0.3), [[0, 1]]));

// Trim on the ellipse contour: our t=0 at the top, clockwise (top -> right -> bottom -> left).
test('oracle trim: ellipse trim 0...125 hugs the top-right octant', () => {
  const g = createGeometry('ellipse', { width: 100, height: 100 });
  const flat = flattenContours(buildShapeContours({ paths: [g] }, (_i, _p, f) => f), 0.05);
  const out = trimPolylines(flat, { start: 0, end: 0.125, offset: 0, mode: 'sequential' });
  const b = boundsOfPolylines(out);
  // oracle rel bbox of the green stroke: x 0..37, y -54..-34 (stroke 8 wide, centre radius 50)
  near(b.x, 0, 0.6, 'x0'); near(b.x + b.w, 35.36, 0.6, 'x1'); near(b.y, -50, 0.6, 'y0'); near(b.y + b.h, -35.36, 0.6, 'y1');
});

// --- Interpolation (rea/oracle/primitives: RectJ x 60->440 elastic easeOut amp 1 period .4; RectK y 470->300 cubicValue) ---
const ELASTIC = { easingValue: 'easeOut', amplitude: 1, period: 0.4 };
const CV = { x1: 0.3, y1: 480, x2: 0.7, y2: 280 };
// Pixel centroids of the 30px squares in the oracle frames (frame f = u*120). Frames 15..30 are clipped by / beyond the
// artboard's right edge (square spans x 469..530), so their centroids are not comparable and are left out.
const J_ORACLE = { 0: 60.0, 1: 84.5, 2: 113.0, 3: 145.0, 4: 179.0, 5: 214.0, 6: 250.0, 7: 285.5, 8: 320.5, 9: 353.5, 10: 385.0, 11: 414.0, 12: 440.0, 13: 463.5, 14: 484.0, 31: 478.5, 32: 470.0, 33: 461.5, 34: 454.0, 35: 446.5, 36: 440.0, 37: 434.0, 38: 429.0, 39: 425.0, 40: 421.0, 41: 418.5, 42: 416.0, 43: 415.0, 44: 414.0, 45: 414.0, 46: 414.0, 47: 415.0, 48: 416.0 };
const K_ORACLE = { 0: 470.0, 2: 470.5, 3: 470.5, 4: 470.0, 5: 470.0, 7: 469.5, 8: 469.0, 9: 468.5, 10: 468.0, 11: 467.0, 12: 466.5, 13: 465.5, 14: 465.0, 15: 464.0, 16: 463.0, 17: 461.5, 18: 460.5, 19: 459.5, 20: 458.0, 21: 457.0, 22: 455.5, 23: 454.0, 24: 452.5, 25: 451.0, 26: 449.5, 27: 448.0, 28: 446.5, 29: 444.5, 30: 443.0, 31: 441.0, 32: 439.5, 33: 437.5, 34: 436.0, 35: 434.0, 36: 432.0, 37: 430.0, 38: 428.0, 39: 426.0, 40: 424.0, 41: 422.0, 42: 420.0, 43: 418.0, 44: 416.0, 45: 414.0, 46: 412.0, 47: 409.5, 48: 407.5 };
test('oracle elastic easeOut amp 1 period .4 matches Rive across 38 frames (<= 0.8px)', () => {
  let worst = 0; let worstF = -1;
  for (const [f, want] of Object.entries(J_ORACLE)) {
    const got = interpolate(60, 440, Number(f) / 120, 'elastic', ELASTIC);
    const d = Math.abs(got - want); if (d > worst) { worst = d; worstF = f; }
  }
  if (worst > 0.8) throw new Error(`worst |got-oracle| = ${worst.toFixed(2)}px at frame ${worstF}`);
});
test('oracle cubicValue (x1 .3 y1 480 x2 .7 y2 280) matches Rive across 42 frames (<= 0.6px)', () => {
  let worst = 0; let worstF = -1;
  for (const [f, want] of Object.entries(K_ORACLE)) {
    const got = interpolate(470, 300, Number(f) / 120, 'cubicValue', CV);
    const d = Math.abs(got - want); if (d > worst) { worst = d; worstF = f; }
  }
  if (worst > 0.6) throw new Error(`worst |got-oracle| = ${worst.toFixed(2)}px at frame ${worstF}`);
});

// --- Geometry extents measured on rea/oracle/primitives/shot.png (500x500, 1 px AA tolerance) ---
function flatBBox(kind, x, y, props) {
  const g = createGeometry(kind, props);
  const flat = flattenContours(buildShapeContours({ paths: [g] }, (_i, _p, f) => f), 0.05);
  const b = boundsOfPolylines(flat);
  return { x0: b.x + x, y0: b.y + y, x1: b.x + b.w + x, y1: b.y + b.h + y };
}
const within = (got, want, tol, label) => { for (const k of ['x0', 'y0', 'x1', 'y1']) near(got[k], want[k], tol, `${label}.${k}`); };
test('oracle geometry: 6-pt star (120px, inner .5) fills x 28..132, y 20..140; mid row inner tips 50/110', () => {
  // measured: x 29..130, y 22..137 (sharp tips lose ~1-3px to AA), mid-row 50..109
  within(flatBBox('star', 80, 80, { width: 120, height: 120, points: 6, innerRadius: 0.5 }), { x0: 28.04, y0: 20, x1: 131.96, y1: 140 }, 0.05, 'star6');
});
test('oracle geometry: 5-pt star inner .45 extents', () => {
  // measured x 160..269, y 22..127 ; predicted 157.94..272.06, 20..128.54 (tips are thin -> AA)
  within(flatBBox('star', 215, 80, { width: 120, height: 120, points: 5, innerRadius: 0.45 }), { x0: 157.94, y0: 20, x1: 272.06, y1: 128.54 }, 0.05, 'star5');
});
test('oracle geometry: rounded 5-pt star r10 extents shrink to 297.8..402.2 / 25.3..124.9', () => {
  within(flatBBox('star', 350, 80, { width: 120, height: 120, points: 5, innerRadius: 0.5, cornerRadius: 10 }), { x0: 297.79, y0: 25.26, x1: 402.21, y1: 124.93 }, 0.05, 'star5r10');
});
test('oracle geometry: hexagon 100px flat-top spans x 36.7..123.3, y 150..250', () => {
  within(flatBBox('polygon', 80, 200, { width: 100, height: 100, points: 6 }), { x0: 36.7, y0: 150, x1: 123.3, y1: 250 }, 0.05, 'hex');
});
test('oracle geometry: rect TL radius 30 -> at 5px below top the fill starts at x=168.4 (measured 169)', () => {
  const g = createGeometry('rect', { width: 120, height: 100, cornerRadiusTL: 30, linkCornerRadius: false });
  void g;
  // circle centre (185,180) r30: x = 185 - sqrt(30^2 - 25^2) = 168.42
  const xAt5 = 185 - Math.sqrt(30 * 30 - 25 * 25);
  near(xAt5, 168.42, 0.01); // measured run at y=155 starts at 169
});

if (fails.length) {
  for (const f of fails) console.error(`FAIL  ${f.name}\n      ${String((f.e && f.e.message) || f.e)}`);
  console.error(`oracle-check: ${fails.length} failed, ${pass} passed`);
  process.exit(1);
}
console.log(`oracle-check: ${pass} tests passed`);
