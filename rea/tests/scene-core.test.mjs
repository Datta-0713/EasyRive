// Node checks for the v2 scene core. Run: node rea/tests/scene-core.test.mjs
// No browser needed: geometry/timeline/document are pure, and the renderer is exercised against a mock 2D context.
import assert from 'node:assert/strict';
import {
  // easing
  cubicEaseValue, cubicValueEase, elasticEase, solveBezierT, axisAt, interpolate, easeFactor, EASE_PRESETS,
  // timeline
  parseColor, formatColor, toRiveColor, fromRiveColor, sampleKeyframes, sampleTimeline, wrapTime, upsertKeyframe,
  removeKeyframeAt, moveKeyframe, setKeyframeInterp, findTrack,
  // geometry
  rectContours, ellipseContours, triangleContours, polygonContours, pointsContours, flattenContours, boundsOfPolylines,
  trimPolylines, dashPolylines, samplePolylines, contourClosed, matMul, matTranslate, matRotate, matApply, matInvert,
  localMatrix, buildShapeContours, contoursToPath2D, slicePolyline,
  // paint / constants
  resolvePaint, canvasStyle, trimIsIdentity, dashIsActive, blendName, blendCanvas, blendId, fillRuleCanvas, BLEND_MODES,
  // document
  createDocument, createShape, createGroup, createGeometry, createPaint, createSource, createAnimation, createVertex,
  addNode, removeNode, moveNode, duplicateNode, findObject, forEachObject, animatableProps, objectProp, setObjectProp,
  parentMap, subtreeIds, childIds, ensureIds, fromLegacyProject, newId,
  // renderer
  drawArtboard, buildRenderContext, hitTest, hitTestAll, worldBounds, nodeVal,
} from '../../src/editor/scene/index.js';

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed += 1; } catch (err) { failures.push({ name, err }); }
}
const near = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} expected ${a} ≈ ${b} (eps ${eps})`);
const inRange = (v, lo, hi) => v >= lo - 1e-9 && v <= hi + 1e-9;

// ---------------------------------------------------------------------------------------------
// Easing
// ---------------------------------------------------------------------------------------------
test('cubic ease: endpoints and symmetry of easeInOut', () => {
  const e = EASE_PRESETS.easeInOut;
  near(cubicEaseValue(e.x1, e.y1, e.x2, e.y2, 0), 0);
  near(cubicEaseValue(e.x1, e.y1, e.x2, e.y2, 1), 1);
  near(cubicEaseValue(e.x1, e.y1, e.x2, e.y2, 0.5), 0.5, 1e-5);
  assert.ok(cubicEaseValue(0.42, 0, 0.58, 1, 0.25) < 0.25);
  assert.ok(cubicEaseValue(0.42, 0, 0.58, 1, 0.75) > 0.75);
});

test('cubic ease: easeOut front-loaded, easeIn back-loaded', () => {
  const out = EASE_PRESETS.easeOut;
  const inn = EASE_PRESETS.easeIn;
  assert.ok(cubicEaseValue(out.x1, out.y1, out.x2, out.y2, 0.25) > 0.25);
  assert.ok(cubicEaseValue(inn.x1, inn.y1, inn.x2, inn.y2, 0.25) < 0.25);
});

test('solveBezierT inverts the x axis accurately', () => {
  for (const [x1, x2] of [[0.42, 0.58], [0.1, 0.9], [0.8, 0.2], [1, 0], [0, 1], [0.33333334, 0.6666667]]) {
    for (let i = 0; i <= 20; i += 1) {
      const x = i / 20;
      const t = solveBezierT(x1, x2, x);
      near(axisAt(t, x1, x2), x, 1e-4, `x1=${x1} x2=${x2} x=${x}`);
      assert.ok(inRange(t, 0, 1));
    }
  }
});

test('cubic ease may overshoot outside 0..1 (y beyond range)', () => {
  const v = cubicEaseValue(0.34, 1.56, 0.64, 1, 0.5);
  assert.ok(v > 1, `backOut style overshoot, got ${v}`);
});

test('cubicValue: y1/y2 are values; linear timing gives the Hermite through [from,y1,y2,to]', () => {
  const x1 = 1 / 3; const x2 = 2 / 3;
  near(cubicValueEase(0, 100, x1, 60, x2, 40, 0), 0, 1e-6);
  near(cubicValueEase(0, 100, x1, 60, x2, 40, 1), 100, 1e-6);
  // t = u when timing is linear: at u = 0.25 -> 0.421875*0 + 0.421875*60 + 0.140625*40 + 0.015625*100
  near(cubicValueEase(0, 100, x1, 60, x2, 40, 0.25), 25.3125 + 5.625 + 1.5625, 1e-3);
  // negative control value dips below both key values
  assert.ok(cubicValueEase(0, 10, x1, -40, x2, 30, 0.3) < 0);
});

test('elastic: endpoints hit 0 and 1, overshoots with default amplitude', () => {
  assert.equal(elasticEase(0, { amplitude: 1, period: 0.4 }), 0);
  assert.equal(elasticEase(1, { amplitude: 1, period: 0.4 }), 1);
  let max = -Infinity;
  for (let i = 1; i < 100; i += 1) max = Math.max(max, elasticEase(i / 100, { amplitude: 1, period: 0.4, easingValue: 'easeOut' }));
  assert.ok(max > 1.05, `elastic easeOut should overshoot 1, max=${max}`);
  let min = Infinity;
  for (let i = 1; i < 100; i += 1) min = Math.min(min, elasticEase(i / 100, { amplitude: 1, period: 0.4, easingValue: 'easeIn' }));
  assert.ok(min < -0.005, `elastic easeIn should dip below 0 before arriving, min=${min}`);
  near(elasticEase(0.5, { amplitude: 1, period: 1, easingValue: 'easeInOut' }), 0.5, 1e-9);
});

test('interpolate: hold snaps, linear is exact, cubicValue is in value units', () => {
  assert.equal(interpolate(0, 10, 0.99, 'hold'), 0);
  assert.equal(interpolate(0, 10, 1, 'hold'), 10);
  near(interpolate(0, 10, 0.3, 'linear'), 3);
  near(interpolate(0, 100, 0.25, 'cubicValue', { x1: 1 / 3, y1: 60, x2: 2 / 3, y2: 40 }), 32.5, 1e-3);
  assert.equal(easeFactor(0.5, 'hold'), 0);
});

// ---------------------------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------------------------
test('colours: parse/format/tolerate 3,4,6,8 digit hex and numbers', () => {
  assert.deepEqual(parseColor('#f80'), { r: 255, g: 136, b: 0, a: 1 });
  assert.equal(formatColor(parseColor('#ff880080')), '#ff880080');
  near(parseColor('#ff880080').a, 128 / 255, 1e-6);
  assert.equal(formatColor({ r: 0, g: 0, b: 0, a: 1 }), '#000000');
  assert.equal(toRiveColor('#ff8800'), 'FFFF8800');
  assert.equal(fromRiveColor('80FF8800'), '#ff880080');
  assert.equal(fromRiveColor('FF57A5E0'), '#57a5e0');
  assert.equal(parseColor(0x80ff8800).a, 128 / 255);
});

test('keyframe interpolation uses the START keyframe', () => {
  const keys = [
    { frame: 0, value: 0, interp: 'hold' },
    { frame: 10, value: 10, interp: 'linear' },
    { frame: 20, value: 20, interp: 'hold' },
  ];
  assert.equal(sampleKeyframes(keys, 0), 0);
  assert.equal(sampleKeyframes(keys, 5), 0);
  assert.equal(sampleKeyframes(keys, 9.99), 0);
  near(sampleKeyframes(keys, 10), 10);
  near(sampleKeyframes(keys, 15), 15);
  near(sampleKeyframes(keys, 20), 20);
  near(sampleKeyframes(keys, 40), 20);
  near(sampleKeyframes(keys, -3), 0);
});

test('keyframe cubic ease on segment start shapes the travel', () => {
  const keys = [
    { frame: 0, value: 0, interp: 'cubic', ease: { x1: 0.42, y1: 0, x2: 0.58, y2: 1 } },
    { frame: 60, value: 100, interp: 'linear' },
  ];
  near(sampleKeyframes(keys, 30), 50, 1e-4);
  assert.ok(sampleKeyframes(keys, 15) < 25);
  assert.ok(sampleKeyframes(keys, 45) > 75);
});

test('sampleKeyframes follows frame order even when the key array is not sorted', () => {
  // The reference Kiko "Bubble 4.y" track stores its keys as [0, 91, 133, 120]: sampling must bracket by
  // frame number, not by array position.
  const sorted = [
    { frame: 0, value: 498, interp: 'cubic', ease: { x1: 0.42, y1: 0, x2: 0.58, y2: 1 } },
    { frame: 91, value: 479, interp: 'cubic', ease: { x1: 0.42, y1: 0, x2: 0.58, y2: 1 } },
    { frame: 120, value: 498, interp: 'linear' },
    { frame: 133, value: 505.6, interp: 'cubic', ease: { x1: 0.42, y1: 0, x2: 0.58, y2: 1 } },
  ];
  const shuffled = [sorted[0], sorted[1], sorted[3], sorted[2]];
  for (const f of [-5, 0, 12, 45, 91, 105, 119, 120, 126, 133, 200]) {
    assert.equal(sampleKeyframes(shuffled, f), sampleKeyframes(sorted, f), `frame ${f}`);
    assert.equal(sampleKeyframes([...shuffled].reverse(), f), sampleKeyframes(sorted, f), `frame ${f} (reversed)`);
  }
  assert.equal(sampleKeyframes(shuffled, 133), 505.6);
  assert.equal(sampleKeyframes(shuffled, -5), 498);
});

test('colour keyframes interpolate channel by channel (with alpha)', () => {
  const keys = [{ frame: 0, value: '#000000', interp: 'linear' }, { frame: 10, value: '#ffffff', interp: 'linear' }];
  assert.equal(sampleKeyframes(keys, 5), '#808080');
  const a = [{ frame: 0, value: '#ff000000', interp: 'linear' }, { frame: 10, value: '#ff0000ff', interp: 'linear' }];
  const mid = parseColor(sampleKeyframes(a, 5));
  assert.equal(mid.r, 255); near(mid.a, 0.5, 0.01);
  const held = [{ frame: 0, value: '#ff0000', interp: 'hold' }, { frame: 10, value: '#00ff00', interp: 'hold' }];
  assert.equal(sampleKeyframes(held, 9), '#ff0000');
  assert.equal(sampleKeyframes(held, 10), '#00ff00');
});

test('wrapTime: oneShot clamps, loop wraps, pingPong reverses', () => {
  assert.equal(wrapTime({ duration: 60, loop: 'oneShot' }, 90), 60);
  assert.equal(wrapTime({ duration: 60, loop: 'oneShot' }, -5), 0);
  near(wrapTime({ duration: 60, loop: 'loop' }, 75), 15);
  near(wrapTime({ duration: 60, loop: 'loop' }, -15), 45);
  near(wrapTime({ duration: 60, loop: 'loop' }, 60), 60); // CLI fact: end pose at exactly duration, wraps after
  near(wrapTime({ duration: 60, loop: 'loop' }, 120), 0);
  near(wrapTime({ duration: 60, loop: 'pingPong' }, 75), 45);
  near(wrapTime({ duration: 60, loop: 'pingPong' }, 120), 0);
  near(wrapTime({ duration: 60, loop: 'pingPong' }, 130), 10);
});

test('sampleTimeline keys overrides by objectId + property', () => {
  const tl = { id: 'a', fps: 60, duration: 60, loop: 'oneShot', tracks: [
    { objectId: 's1', property: 'x', keyframes: [{ frame: 0, value: 0, interp: 'linear' }, { frame: 60, value: 120, interp: 'linear' }] },
    { objectId: 'p1', property: 'width', keyframes: [{ frame: 0, value: 10, interp: 'linear' }, { frame: 60, value: 20, interp: 'linear' }] },
  ] };
  const o = sampleTimeline(tl, 30);
  assert.equal(o.s1.x, 60);
  assert.equal(o.p1.width, 15);
  assert.deepEqual(sampleTimeline(tl, 0), { s1: { x: 0 }, p1: { width: 10 } });
});

test('key editing helpers: upsert keeps order, move merges, interp is per key', () => {
  const tl = createAnimation('T', 60);
  upsertKeyframe(tl, 'o', 'x', 30, 50, { interp: 'linear' });
  upsertKeyframe(tl, 'o', 'x', 0, 0, { interp: 'cubic', ease: { x1: 0.1, y1: 0.2, x2: 0.3, y2: 0.4 } });
  upsertKeyframe(tl, 'o', 'x', 60, 100, { interp: 'linear' });
  const tr = findTrack(tl, 'o', 'x');
  assert.deepEqual(tr.keyframes.map((k) => k.frame), [0, 30, 60]);
  assert.equal(tr.keyframes[0].interp, 'cubic');
  // new key at 15 inherits the ease of the surrounding cubic segment so the motion does not jump
  const k15 = upsertKeyframe(tl, 'o', 'x', 15, 25);
  assert.equal(k15.interp, 'cubic');
  assert.deepEqual(k15.ease, { x1: 0.1, y1: 0.2, x2: 0.3, y2: 0.4 });
  upsertKeyframe(tl, 'o', 'x', 15, 26);
  assert.equal(findTrack(tl, 'o', 'x').keyframes.find((k) => k.frame === 15).value, 26);
  setKeyframeInterp(tl, 'o', 'x', 30, 'hold');
  assert.equal(findTrack(tl, 'o', 'x').keyframes.find((k) => k.frame === 30).interp, 'hold');
  assert.equal(findTrack(tl, 'o', 'x').keyframes.find((k) => k.frame === 30).ease, undefined);
  assert.ok(moveKeyframe(tl, 'o', 'x', 60, 30)); // merges into existing key at 30
  assert.deepEqual(findTrack(tl, 'o', 'x').keyframes.map((k) => k.frame), [0, 15, 30]);
  assert.ok(removeKeyframeAt(tl, 'o', 'x', 15));
  assert.deepEqual(findTrack(tl, 'o', 'x').keyframes.map((k) => k.frame), [0, 30]);
});

// ---------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------
const bNear = (b, exp, eps = 0.05, msg = '') => {
  near(b.x, exp.x, eps, `${msg} x`); near(b.y, exp.y, eps, `${msg} y`);
  near(b.w, exp.w, eps, `${msg} w`); near(b.h, exp.h, eps, `${msg} h`);
};
const flatBounds = (contours) => boundsOfPolylines(flattenContours(contours, 0.05));

test('rect: unrounded verts clockwise from top-left, origin normalised (0.5 default)', () => {
  const c = rectContours({ width: 120, height: 80 });
  assert.equal(c.length, 1); assert.ok(c[0].closed);
  assert.deepEqual(c[0].verts.map((v) => [v.x, v.y]), [[-60, -40], [60, -40], [60, 40], [-60, 40]]);
  bNear(flatBounds(c), { x: -60, y: -40, w: 120, h: 80 });
  const c2 = rectContours({ width: 120, height: 80, originX: 0, originY: 0 });
  assert.deepEqual(c2[0].verts[0], { x: 0, y: 0 });
});

test('rect: rounded corners produce cubic handles and clamp radii', () => {
  const c = rectContours({ width: 100, height: 100, cornerRadiusTL: 20 });
  assert.equal(c[0].verts.length, 8);
  const v0 = c[0].verts[0]; const v1 = c[0].verts[1];
  // v0 = entry point on the left edge (handle along the edge toward the corner); v1 = exit point on the top edge
  near(v0.x, -50); near(v0.y, -30); assert.ok(v0.oy < v0.y); near(v0.ox, v0.x);
  near(v1.x, -30); near(v1.y, -50); assert.ok(v1.ix < v1.x); near(v1.iy, v1.y);
  bNear(flatBounds(c), { x: -50, y: -50, w: 100, h: 100 });
  // linked corners all 20
  // each rounded corner replaces one corner vertex with an entry + exit vertex: 4 sharp = 4 verts, all rounded = 8
  const linked = rectContours({ width: 100, height: 100, cornerRadiusTL: 20, cornerRadiusTR: 20, cornerRadiusBL: 20, cornerRadiusBR: 20, linkCornerRadius: true });
  assert.equal(linked[0].verts.length, 8);
  const tlOnly = rectContours({ width: 100, height: 100, cornerRadiusTL: 20, cornerRadiusTR: 5, linkCornerRadius: false });
  assert.equal(tlOnly[0].verts.length, 6, 'TL 20 (2 verts) + TR 5 (2 verts) + two sharp corners');
  // radius larger than half the rect is clamped, never self-intersects
  const big = rectContours({ width: 100, height: 40, cornerRadiusTL: 999 });
  const b = flatBounds(big, 0.02);
  assert.ok(b.x >= -50 - 0.01 && b.y >= -20 - 0.01 && b.w <= 100.02 && b.h <= 40.02);
});

test('ellipse: 4 cubic verts, bounds match width/height within tolerance', () => {
  const c = ellipseContours({ width: 100, height: 60 });
  assert.equal(c[0].verts.length, 4);
  assert.ok(c[0].verts[0].ix != null && c[0].verts[0].ox != null);
  bNear(flatBounds(c, 0.05), { x: -50, y: -30, w: 100, h: 60 }, 0.15);
  bNear(flatBounds(ellipseContours({ width: 80, height: 80, originX: 0, originY: 0 })), { x: 0, y: 0, w: 80, h: 80 }, 0.2);
});

test('triangle: apex up, origin centred', () => {
  const c = triangleContours({ width: 100, height: 80 });
  assert.deepEqual(c[0].verts.map((v) => [v.x, v.y]), [[0, -40], [50, 40], [-50, 40]]);
});

test('polygon and star: point counts, bounds, top point first', () => {
  const poly = polygonContours({ width: 100, height: 100, points: 6 }, false);
  assert.equal(poly[0].verts.length, 6);
  near(poly[0].verts[0].x, 0, 1e-9); near(poly[0].verts[0].y, -50, 1e-9);
  const b = flatBounds(poly);
  assert.ok(b.w <= 100.01 && b.h <= 100.01);
  const star = polygonContours({ width: 100, height: 100, points: 5, innerRadius: 0.5 }, true);
  assert.equal(star[0].verts.length, 10);
  near(star[0].verts[0].y, -50, 1e-9);
  // inner point sits at half radius, halfway in angle between the top point (-90deg) and the next outer point (-18deg) => -54deg
  near(star[0].verts[1].y, -25 * Math.sin((54 * Math.PI) / 180), 1e-9);
  near(star[0].verts[1].x, 25 * Math.cos((54 * Math.PI) / 180), 1e-9);
  // star has 10 sharp outer verts -> flattened points include all 10
  const flat = flattenContours(star);
  assert.equal(flat[0].pts.length, 10);
  const rounded = polygonContours({ width: 100, height: 100, points: 5, cornerRadius: 6 }, true);
  assert.equal(rounded[0].verts.length, 20);
  assert.ok(boundsOfPolylines(flattenContours(rounded)).w <= 100.5);
});

test('points path: vertex types produce the right control points', () => {
  const g = pointsContours({ closed: false, x: 10, y: 5, vertices: [
    { type: 'straight', x: 0, y: 0 },
    { type: 'mirrored', x: 50, y: 0, rotation: 0, distance: 10 },
    { type: 'asymmetric', x: 100, y: 0, rotation: Math.PI / 2, inDistance: 4, outDistance: 8 },
    { type: 'detached', x: 150, y: 0, inRotation: Math.PI, inDistance: 6, outRotation: 0, outDistance: 12 },
  ] });
  const v = g[0].verts;
  assert.equal(v.length, 4);
  assert.ok(v[0].ix == null && v[0].ox == null);
  near(v[0].x, 10); near(v[0].y, 5);
  near(v[1].ox, 70); near(v[1].ix, 50); // 10 (path origin) + 50 +- 10 (distance)
  near(v[2].ix, 110); near(v[2].iy, 1); near(v[2].ox, 110); near(v[2].oy, 13);
  near(v[3].ix, 154); near(v[3].iy, 5); near(v[3].ox, 172); near(v[3].oy, 5);
  assert.equal(g[0].closed, false);
});

test('buildShapeContours resolves animated geometry + vertex properties', () => {
  const shape = createShape('rect', 0, 0, 100, 60, { color: '#fff' });
  const pid = shape.paths[0].id;
  const overrides = { [pid]: { width: 200, x: 0 } };
  const get = (id, prop, fb) => (overrides[id] && overrides[id][prop] !== undefined ? overrides[id][prop] : fb);
  const b = boundsOfPolylines(flattenContours(buildShapeContours(shape, get)));
  near(b.w, 200, 0.01); near(b.h, 60, 0.01);
  const pts = createShape('points', 0, 0, 0, 0, { vertices: [{ type: 'straight', x: 0, y: 0 }, { type: 'straight', x: 40, y: 0 }, { type: 'straight', x: 40, y: 40 }] });
  const vid = pts.paths[0].vertices[2].id;
  const get2 = (id, prop, fb) => (id === vid && prop === 'vx' ? 140 : fb);
  const b2 = boundsOfPolylines(flattenContours(buildShapeContours(pts, get2)));
  near(b2.w, 140, 0.01);
});

test('contoursToPath2D emits cubic only where handles exist and closes closed contours', () => {
  const calls = [];
  class FakePath2D {
    moveTo(x, y) { calls.push(['M', x, y]); }
    lineTo(x, y) { calls.push(['L', x, y]); }
    bezierCurveTo(a, b, c, d, e, f) { calls.push(['C', a, b, c, d, e, f]); }
    closePath() { calls.push(['Z']); }
    rect(x, y, w, h) { calls.push(['R', x, y, w, h]); }
    addPath() { calls.push(['ADD']); }
  }
  contoursToPath2D(ellipseContours({ width: 100, height: 100 }), FakePath2D);
  assert.equal(calls.filter((c) => c[0] === 'C').length, 4);
  assert.equal(calls[0][0], 'M');
  assert.equal(calls[calls.length - 1][0], 'Z');
  calls.length = 0;
  contoursToPath2D([{ closed: false, verts: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 10 }] }], FakePath2D);
  assert.deepEqual(calls.map((c) => c[0]), ['M', 'L', 'L']);
});

test('matrices: multiply/apply/invert round-trip', () => {
  const m = matMul(matTranslate(100, 50), matMul(matRotate(Math.PI / 2), [2, 0, 0, 2, 0, 0]));
  const p = matApply(m, 10, 0);
  near(p.x, 100, 1e-9); near(p.y, 70, 1e-9);
  const q = matApply(matInvert(m), p.x, p.y);
  near(q.x, 10, 1e-9); near(q.y, 0, 1e-9);
  const lm = localMatrix(10, 20, Math.PI / 2, 1, 1);
  const r = matApply(lm, 5, 0);
  near(r.x, 10, 1e-9); near(r.y, 25, 1e-9);
});

const line100 = () => ({ closed: false, pts: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }], length: 100 });

test('flattenContour: closedness and length', () => {
  const sq = [{ closed: true, verts: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] }];
  const f = flattenContours(sq, 0.05)[0];
  assert.equal(f.closed, true); near(f.length, 40, 1e-9); assert.equal(f.pts.length, 4);
});

test('trim: sequential fraction of a polyline', () => {
  const out = trimPolylines([line100()], { start: 0.2, end: 0.6, offset: 0, mode: 'sequential' });
  assert.equal(out.length, 1);
  near(out[0].pts[0].x, 20, 1e-6); near(out[0].pts[out[0].pts.length - 1].x, 60, 1e-6);
  near(out[0].length, 40, 1e-6);
  const all = trimPolylines([line100()], { start: 0, end: 1, offset: 0 });
  near(all[0].length, 100, 1e-6);
  assert.equal(trimPolylines([line100()], { start: 0.5, end: 0.5 }).length, 0);
  // offset shifts the window and wraps around the end
  const off = trimPolylines([line100()], { start: 0, end: 0.5, offset: 0.75, mode: 'sequential' });
  assert.equal(off.length, 2);
  const lens = off.map((s) => s.length).sort((a, b) => a - b);
  near(lens[0], 25, 1e-3); near(lens[1], 25, 1e-3);
});

test('trim: synchronized applies the fraction to each contour', () => {
  const a = { closed: false, pts: [{ x: 0, y: 0 }, { x: 50, y: 0 }], length: 50 };
  const b = { closed: false, pts: [{ x: 0, y: 10 }, { x: 100, y: 10 }], length: 100 };
  // sequential: total = 150, window [0, 75] -> contour a fully (50) + first 25 of contour b
  const seq = trimPolylines([a, b], { start: 0, end: 0.5, offset: 0, mode: 'sequential' });
  assert.equal(seq.length, 2);
  near(seq[0].length, 50, 1e-6); near(seq[1].length, 25, 1e-6);
  const syn = trimPolylines([a, b], { start: 0, end: 0.5, offset: 0, mode: 'synchronized' });
  assert.equal(syn.length, 2);
  near(syn[0].length, 25, 1e-6); near(syn[1].length, 50, 1e-6);
});

test('dash: alternating on/off, offset, percentage lengths, odd pattern repeats', () => {
  const d = dashPolylines([line100()], { offset: 0, dashes: [{ length: 10 }, { length: 10 }] });
  assert.equal(d.length, 5);
  assert.deepEqual(d.map((s) => [Math.round(s.pts[0].x), Math.round(s.pts[s.pts.length - 1].x)]), [[0, 10], [20, 30], [40, 50], [60, 70], [80, 90]]);
  const off = dashPolylines([line100()], { offset: 5, dashes: [{ length: 10 }, { length: 10 }] });
  assert.ok(Math.abs(off[0].pts[0].x - 5) < 1e-6);
  assert.ok(Math.abs(off[0].pts[off[0].pts.length - 1].x - 15) < 1e-6);
  const pct = dashPolylines([line100()], { offset: 0, dashes: [{ length: 0.1, lengthIsPercentage: true }, { length: 0.1, lengthIsPercentage: true }] });
  assert.equal(pct.length, 5); near(pct[1].length, 10, 1e-6);
  // odd pattern [10] repeats as on 10 / off 10
  const odd = dashPolylines([line100()], { offset: 0, dashes: [{ length: 10 }] });
  assert.equal(odd.length, 5);
  // zero-length entries must not loop forever
  const zero = dashPolylines([line100()], { offset: 0, dashes: [{ length: 0 }, { length: 0 }] });
  assert.equal(zero.length, 1);
  assert.equal(trimIsIdentity({ start: 0, end: 1, offset: 0 }), true);
  assert.equal(trimIsIdentity({ start: 0, end: 0.5, offset: 0 }), false);
  assert.equal(dashIsActive({ dashes: [{ length: 0 }] }), false);
});

test('dash on a closed contour covers the seam continuously', () => {
  const sq = { closed: true, pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], length: 400 };
  const d = dashPolylines([sq], { offset: 0, dashes: [{ length: 25 }, { length: 25 }] });
  assert.equal(d.length, 8);
  const total = d.reduce((a, s) => a + s.length, 0);
  near(total, 200, 1e-3);
});

test('slicePolyline handles partial segments', () => {
  const s = slicePolyline(line100(), 25, 75);
  near(s.length, 50, 1e-9);
  near(s.pts[0].x, 25, 1e-9); near(s.pts[s.pts.length - 1].x, 75, 1e-9);
  assert.equal(slicePolyline(line100(), 10, 10), null);
});

test('samplePolylines: inside / winding / distance', () => {
  const sq = flattenContours(rectContours({ width: 100, height: 100 })).map((p) => ({ ...p, closed: true }));
  const inside = samplePolylines(sq, 0, 0);
  assert.equal(inside.inside, true); assert.ok(Math.abs(inside.winding) === 1); assert.ok(inside.dist > 49);
  const out = samplePolylines(sq, 70, 0);
  assert.equal(out.inside, false); near(out.dist, 20, 1e-6); // square edge at x = 50, point at x = 70
  // even-odd with two nested contours: centre is in a hole
  const inner = flattenContours(rectContours({ width: 40, height: 40 })).map((p) => ({ ...p, closed: true }));
  const ring = samplePolylines([...sq, ...inner], 0, 0);
  assert.equal(ring.inside, false); assert.equal(Math.abs(ring.winding), 2);
});

// ---------------------------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------------------------
test('document: artboard children are front-to-back and parent links stay intact', () => {
  const doc = createDocument({ width: 400, height: 300 });
  const a = addNode(doc, createShape('rect', 0, 0, 100, 100, { name: 'A' }), null, 0);
  const b = addNode(doc, createShape('ellipse', 0, 0, 100, 100, { name: 'B' }), null, 0);
  assert.deepEqual(doc.artboard.children, [b.id, a.id]);
  const g = createGroup('G');
  addNode(doc, g, null, 0);
  assert.deepEqual(doc.artboard.children, [g.id, b.id, a.id], 'index 0 is the front-most slot');
  addNode(doc, a, g.id, 0);
  assert.equal(a.parent, g.id);
  assert.deepEqual(doc.artboard.children, [g.id, b.id], 're-parenting removes a from the artboard');
  assert.deepEqual(g.children, [a.id]);
  const pm = parentMap(doc);
  assert.equal(pm.get(a.id), g.id); assert.equal(pm.get(g.id), null);
  // cycle refused
  assert.equal(moveNode(doc, g.id, a.id, 0), false);
  assert.ok(moveNode(doc, a.id, null, 0));
  assert.equal(a.parent, null);
  assert.deepEqual(childIds(doc, null), [a.id, g.id, b.id]);
});

test('document: removeNode removes subtree, clips sourced from it and its tracks', () => {
  const doc = createDocument();
  const g = addNode(doc, createGroup('G'));
  const a = addNode(doc, createShape('rect', 0, 0, 100, 100), g.id);
  const mask = addNode(doc, createShape('ellipse', 0, 0, 80, 80, { noFill: true }), null);
  const clipped = addNode(doc, createShape('rect', 0, 0, 90, 90), null);
  const clip = addNode(doc, { id: newId('cl'), type: 'clip', name: 'Clip', parent: null, sourceId: mask.id, fillRule: 'nonZero', visible: true }, clipped.id);
  const tl = doc.animations[0];
  upsertKeyframe(tl, a.id, 'x', 0, 0); upsertKeyframe(tl, mask.id, 'x', 0, 0); upsertKeyframe(tl, clipped.id, 'x', 0, 0);
  assert.deepEqual(subtreeIds(doc, g.id), [g.id, a.id]);
  assert.ok(removeNode(doc, mask.id));
  assert.equal(doc.nodes[clip.id], undefined);
  assert.deepEqual(tl.tracks.map((t) => t.objectId), [a.id, clipped.id]);
  assert.ok(removeNode(doc, g.id));
  assert.equal(doc.nodes[a.id], undefined);
  assert.deepEqual(tl.tracks.map((t) => t.objectId), [clipped.id]);
});

test('document: duplicateNode deep-copies with fresh ids and finds nested objects', () => {
  const doc = createDocument();
  const shape = createShape('rect', 10, 20, 90, 70, { color: '#ff0000' });
  shape.paints.push(createPaint('stroke', { color: '#00ff00', thickness: 4, trim: { start: 0, end: 0.5, offset: 0, mode: 'sequential' }, dash: { offset: 0, dashes: [{ length: 5 }, { length: 5 }] } }));
  shape.paints[0] = createPaint('fill', { gradient: { type: 'linear', from: '#111111', to: '#222222' } });
  addNode(doc, shape, null, 0);
  const before = Object.keys(doc.nodes).length;
  const copyId = duplicateNode(doc, shape.id);
  assert.notEqual(copyId, shape.id);
  assert.equal(Object.keys(doc.nodes).length, before + 1);
  const copy = doc.nodes[copyId];
  const flatIds = (n) => { const ids = [n.id]; for (const p of n.paths) { ids.push(p.id); for (const v of p.vertices || []) ids.push(v.id); } for (const pt of n.paints) { ids.push(pt.id, pt.source.id); for (const s of pt.source.stops || []) ids.push(s.id); if (pt.trim) ids.push(pt.trim.id); if (pt.dash) { ids.push(pt.dash.id); for (const d of pt.dash.dashes) ids.push(d.id); } if (pt.feather) ids.push(pt.feather.id); } return ids; };
  const a = flatIds(shape); const b = flatIds(copy);
  assert.equal(a.length, b.length);
  assert.equal(new Set([...a, ...b]).size, a.length + b.length, 'duplicated ids must all be fresh');
  // findObject reaches nested objects
  const stopId = copy.paints[0].source.stops[0].id;
  const hit = findObject(doc, stopId);
  assert.equal(hit.kind, 'stop'); assert.equal(hit.obj.color, '#111111');
  // all kinds are visited
  const kinds = new Set(); forEachObject(doc, (o) => kinds.add(o.kind));
  for (const k of ['node', 'path', 'paint', 'source', 'stop', 'trim', 'dash', 'dashEntry']) assert.ok(kinds.has(k), `missing kind ${k}`);
  // animatable props
  const pid = copy.paths[0].id;
  assert.deepEqual(animatableProps('path', { type: 'rect' }).slice(0, 2), ['width', 'height']);
  assert.deepEqual(animatableProps('source', { type: 'solid' }), ['colorValue']);
  assert.ok(animatableProps('path', { type: 'star' }).includes('innerRadius'));
  const stop = findObject(doc, stopId).obj;
  assert.equal(objectProp(stop, 'stop', 'colorValue'), '#111111');
  setObjectProp(stop, 'stop', 'stopPosition', 0.25);
  assert.equal(stop.position, 0.25);
  assert.equal(findObject(doc, pid).kind, 'path');
});

test('document: createShape kinds and defaults', () => {
  const s = createShape('star', 50, 60, 80, 90, { color: '#123456', stroke: '#ffffff', strokeWidth: 3, geometry: { points: 6, innerRadius: 0.4 } });
  assert.equal(s.type, 'shape'); assert.equal(s.x, 50); assert.equal(s.y, 60);
  assert.equal(s.paths[0].type, 'star'); assert.equal(s.paths[0].points, 6); assert.equal(s.paths[0].innerRadius, 0.4);
  assert.equal(s.paths[0].width, 80); assert.equal(s.paths[0].originX, 0.5);
  assert.equal(s.paints.length, 2); assert.equal(s.paints[0].kind, 'fill'); assert.equal(s.paints[0].source.color, '#123456');
  assert.equal(s.paints[1].kind, 'stroke'); assert.equal(s.paints[1].thickness, 3);
  assert.equal(s.blendMode, 'srcOver'); assert.equal(s.opacity, 1); assert.equal(s.visible, true);
  const g = createPaint('fill', { gradient: { type: 'radial', from: '#ff0000', to: '#0000ff' } });
  assert.equal(g.source.type, 'radial'); assert.equal(g.source.stops.length, 2); assert.ok(g.source.stops[0].id);
  const d = createSource('linear'); assert.equal(d.type, 'linear'); assert.ok(d.id);
  const v = createVertex('detached'); assert.equal(v.inDistance, 24);
});

test('ensureIds fills ids for hand-built documents', () => {
  const doc = createDocument();
  doc.nodes.s1 = { id: 's1', type: 'shape', x: 0, y: 0, visible: true, paths: [{ type: 'rect', width: 10, height: 10 }], paints: [{ kind: 'fill', source: { type: 'solid', color: '#fff' } }] };
  doc.artboard.children = ['s1'];
  ensureIds(doc);
  assert.ok(doc.nodes.s1.paths[0].id); assert.ok(doc.nodes.s1.paints[0].id); assert.ok(doc.nodes.s1.paints[0].source.id);
});

test('legacy import: layers become shapes with world transforms, animations convert', () => {
  const legacy = {
    name: 'Old', artboard: { width: 600, height: 400, fill: '#111111' },
    layers: [
      { id: 'l1', type: 'shape', name: 'Kid', shapeKind: 'rect', x: 40, y: 0, w: 50, h: 40, fill: '#ff0000', parentId: 'bone1', visible: true },
      { id: 'bone1', type: 'bone', name: 'Bone', x: 0, y: 0, w: 100, h: 20, rotation: 90, visible: true },
      { id: 'l2', type: 'path', name: 'Tri', x: 300, y: 200, w: 100, h: 100, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 100 }], closed: true, fill: '#00ff00' },
    ],
    animations: [{ id: 'a1', name: 'Bounce', duration: 3000, tracks: { l2: { x: [{ t: 0, value: 0, ease: 'linear' }, { t: 1, value: 100, ease: 'linear' }] } } }],
  };
  const doc = fromLegacyProject(legacy);
  assert.equal(doc.version, 2);
  assert.equal(doc.artboard.children.length, 2, 'bone dropped, two drawables');
  const kid = doc.nodes[doc.artboard.children[0]];
  assert.equal(kid.name, 'Kid');
  near(kid.x, 0, 1e-6); near(kid.y, 40, 1e-6); // parent rotated 90° at origin: local (40,0) -> (0,40)
  near(kid.rotation, Math.PI / 2, 1e-6);
  const tri = doc.nodes[doc.artboard.children[1]];
  assert.equal(tri.paths[0].type, 'points');
  assert.equal(tri.paths[0].closed, true);
  const tl = doc.animations[0];
  assert.equal(tl.name, 'Bounce'); assert.equal(tl.duration, 180);
  const tr = findTrack(tl, tri.id, 'x');
  assert.deepEqual(tr.keyframes.map((k) => k.frame), [0, 180]);
  assert.equal(tr.keyframes[0].interp, 'linear');
  near(sampleKeyframes(tr.keyframes, 90), 50, 1e-6);
});

// ---------------------------------------------------------------------------------------------
// Paint + constants
// ---------------------------------------------------------------------------------------------
test('blend modes map names, ids and the inherit sentinel', () => {
  assert.equal(blendCanvas('multiply'), 'multiply');
  assert.equal(blendCanvas('srcOver'), 'source-over');
  assert.equal(blendCanvas('colorDodge'), 'color-dodge');
  assert.equal(blendName(127), null);
  assert.equal(blendName('inherit'), null);
  assert.equal(blendName(14), 'screen');
  assert.equal(blendName('15'), 'overlay');
  assert.equal(blendCanvas(127), 'source-over');
  assert.equal(blendId('luminosity'), 28);
  assert.equal(BLEND_MODES.additive.canvas, 'lighter');
  assert.equal(fillRuleCanvas('evenOdd'), 'evenodd');
  assert.equal(fillRuleCanvas('clockwise'), 'nonzero');
});

test('resolvePaint applies animated fields through get()', () => {
  const stroke = createPaint('stroke', { color: '#ffffff', thickness: 4, trim: { start: 0, end: 0.5, offset: 0, mode: 'synchronized' }, dash: { offset: 1, dashes: [{ length: 6 }, { length: 3 }] } });
  const ov = { [stroke.id]: { thickness: 9 }, [stroke.trim.id]: { end: 0.8 }, [stroke.source.id]: { colorValue: '#ff0000' } };
  const get = (id, prop, fb) => (ov[id] && ov[id][prop] !== undefined ? ov[id][prop] : fb);
  const p = resolvePaint(stroke, get);
  assert.equal(p.thickness, 9); assert.equal(p.trim.end, 0.8); assert.equal(p.trim.mode, 'synchronized');
  assert.equal(p.source.color, '#ff0000'); assert.equal(p.dash.dashes.length, 2); assert.equal(p.blendMode, null);
  const fill = createPaint('fill', { color: '#fff', fillRule: 'evenOdd' });
  fill.blendMode = 'multiply';
  const pf = resolvePaint(fill, get);
  assert.equal(pf.fillRule, 'evenOdd'); assert.equal(pf.blendMode, 'multiply');
});

test('canvasStyle: linear/radial gradients with sorted stops and opacity', () => {
  const stops = [];
  const fakeCtx = {
    createLinearGradient(...a) { stops.push(['lin', ...a]); return { addColorStop: (p, c) => stops.push(['stop', p, c]) }; },
    createRadialGradient(...a) { stops.push(['rad', ...a]); return { addColorStop: (p, c) => stops.push(['stop', p, c]) }; },
  };
  const lin = createSource('linear', { startX: 0, startY: -50, endX: 0, endY: 50, stops: [{ position: 1, color: '#0000ff' }, { position: 0, color: '#ff0000' }], opacity: 0.5 });
  canvasStyle(fakeCtx, lin);
  assert.deepEqual(stops[0], ['lin', 0, -50, 0, 50]);
  assert.equal(stops[1][2], '#ff000080'); // alpha 1 * opacity 0.5
  assert.equal(stops[2][1], 1);
  stops.length = 0;
  const rad = createSource('radial', { startX: 10, startY: 20, endX: 40, endY: 60 });
  canvasStyle(fakeCtx, rad);
  assert.deepEqual(stops[0], ['rad', 10, 20, 0, 10, 20, 50]);
  assert.equal(canvasStyle(fakeCtx, { type: 'solid', color: '#abcdef' }), '#abcdef');
});

// ---------------------------------------------------------------------------------------------
// Renderer with a mock 2D context
// ---------------------------------------------------------------------------------------------
class FakePath2D {
  constructor() { this.ops = []; }
  moveTo(x, y) { this.ops.push(['M', x, y]); }
  lineTo(x, y) { this.ops.push(['L', x, y]); }
  bezierCurveTo(a, b, c, d, e, f) { this.ops.push(['C', a, b, c, d, e, f]); }
  closePath() { this.ops.push(['Z']); }
  rect(x, y, w, h) { this.ops.push(['R', x, y, w, h]); }
  addPath(p) { this.ops.push(['ADD', p]); }
}
globalThis.Path2D = FakePath2D;

function makeMockCtx() {
  const log = [];
  const state = { globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none', fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', font: '', textAlign: 'start', textBaseline: 'alphabetic' };
  const stack = [];
  const ctx = {
    log, state,
    get globalAlpha() { return state.globalAlpha; }, set globalAlpha(v) { state.globalAlpha = v; },
    get globalCompositeOperation() { return state.globalCompositeOperation; }, set globalCompositeOperation(v) { state.globalCompositeOperation = v; },
    get filter() { return state.filter; }, set filter(v) { state.filter = v; },
    get fillStyle() { return state.fillStyle; }, set fillStyle(v) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; }, set strokeStyle(v) { state.strokeStyle = v; },
    get lineWidth() { return state.lineWidth; }, set lineWidth(v) { state.lineWidth = v; },
    get lineCap() { return state.lineCap; }, set lineCap(v) { state.lineCap = v; },
    get lineJoin() { return state.lineJoin; }, set lineJoin(v) { state.lineJoin = v; },
    get font() { return state.font; }, set font(v) { state.font = v; },
    get textAlign() { return state.textAlign; }, set textAlign(v) { state.textAlign = v; },
    get textBaseline() { return state.textBaseline; }, set textBaseline(v) { state.textBaseline = v; },
    save() { stack.push({ ...state }); log.push({ op: 'save' }); },
    restore() { Object.assign(state, stack.pop() || {}); log.push({ op: 'restore' }); },
    transform(...m) { log.push({ op: 'transform', m }); },
    translate(x, y) { log.push({ op: 'translate', x, y }); },
    fill(path, rule) { log.push({ op: 'fill', style: state.fillStyle, alpha: state.globalAlpha, composite: state.globalCompositeOperation, rule: rule || 'nonzero', filter: state.filter, path }); },
    stroke(path) { log.push({ op: 'stroke', style: state.strokeStyle, alpha: state.globalAlpha, composite: state.globalCompositeOperation, width: state.lineWidth, cap: state.lineCap, join: state.lineJoin, filter: state.filter, path }); },
    clip(path, rule) { log.push({ op: 'clip', rule: rule || 'nonzero', path }); },
    fillText(t, x, y, maxW) { log.push({ op: 'fillText', text: t, x, y, maxW, style: state.fillStyle, alpha: state.globalAlpha }); },
    drawImage(...a) { log.push({ op: 'drawImage', args: a }); },
    beginPath() {}, rect() {}, roundRect() {}, moveTo() {}, lineTo() {}, closePath() {}, arc() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  };
  return ctx;
}
const ops = (ctx, name) => ctx.log.filter((l) => l.op === name);

test('renderer: first sibling paints on top (later siblings are drawn first)', () => {
  const doc = createDocument();
  // addNode(..., 0) inserts at the FRONT: add the back shape first, then the front shape on top of it
  const back = addNode(doc, createShape('rect', 20, 0, 100, 100, { color: '#0000ff', name: 'Back' }), null, 0);
  const front = addNode(doc, createShape('rect', 0, 0, 100, 100, { color: '#ff0000', name: 'Front' }), null, 0);
  assert.deepEqual(doc.artboard.children, [front.id, back.id]);
  const ctx = makeMockCtx();
  drawArtboard(ctx, doc, {});
  const fills = ops(ctx, 'fill');
  assert.deepEqual(fills.map((f) => f.style), ['#0000ff', '#ff0000']);
});

test('renderer: paints inside a shape draw in declaration order (last on top)', () => {
  const doc = createDocument();
  const s = createShape('rect', 0, 0, 100, 100, { color: '#ff0000' });
  s.name = 'Dual';
  s.paints.push(createPaint('fill', { color: '#00ff00' }));
  s.paints.push(createPaint('stroke', { color: '#0000ff', thickness: 3, cap: 'round', join: 'round' }));
  addNode(doc, s, null, 0);
  const ctx = makeMockCtx();
  drawArtboard(ctx, doc, {});
  const paints = ctx.log.filter((l) => l.op === 'fill' || l.op === 'stroke');
  assert.deepEqual(paints.map((p) => [p.op, p.style]), [['fill', '#ff0000'], ['fill', '#00ff00'], ['stroke', '#0000ff']]);
  assert.equal(paints[2].width, 3); assert.equal(paints[2].cap, 'round'); assert.equal(paints[2].join, 'round');
});

test('renderer: opacity multiplies down the tree, hidden nodes are skipped', () => {
  const doc = createDocument();
  const g = createGroup('G', { opacity: 0.5 });
  const s = createShape('rect', 0, 0, 50, 50, { color: '#ff0000', opacity: 0.5 });
  addNode(doc, g, null, 0); addNode(doc, s, g.id, 0);
  const hidden = addNode(doc, createShape('rect', 0, 0, 10, 10, { color: '#00ff00', visible: false }), null, 0);
  const ctx = makeMockCtx();
  drawArtboard(ctx, doc, {});
  const fills = ops(ctx, 'fill');
  assert.equal(fills.length, 1);
  near(fills[0].alpha, 0.25, 1e-9);
  assert.ok(ops(ctx, 'save').length >= 2 && ops(ctx, 'restore').length >= 2);
  void hidden;
});

test('renderer: node + paint blend modes, paint overrides node', () => {
  const doc = createDocument();
  const a = addNode(doc, createShape('rect', 0, 0, 50, 50, { color: '#ff0000' }), null, 0);
  const s = createShape('rect', 0, 0, 50, 50, { color: '#00ff00' });
  s.blendMode = 'screen';
  s.paints.push(createPaint('fill', { color: '#0000ff' }));
  s.paints[1].blendMode = 'multiply';
  addNode(doc, s, null, 0);
  const ctx = makeMockCtx();
  drawArtboard(ctx, doc, {});
  const fills = ops(ctx, 'fill');
  // draw order is back-to-front: plain node `a` first, then the two paints of `s` in declaration order
  assert.equal(fills.length, 3);
  assert.equal(fills[0].composite, 'source-over');
  assert.equal(fills[1].composite, 'screen'); // inherits the shape's blend mode
  assert.equal(fills[2].composite, 'multiply'); // paint's own blend mode wins
  void a;
});

test('renderer: clip children clip the whole parent subtree via the source shape world matrix', () => {
  const doc = createDocument();
  const g = addNode(doc, createGroup('G', { x: 100, y: 0 }));
  const mask = addNode(doc, createShape('ellipse', 10, 0, 60, 60, { noFill: true }), null, 0);
  const child = addNode(doc, createShape('rect', 0, 0, 200, 200, { color: '#ff0000' }), g.id, 0);
  addNode(doc, { id: newId('cl'), type: 'clip', name: 'Clip', parent: null, sourceId: mask.id, fillRule: 'evenOdd', visible: true }, g.id, 1);
  const ctx = makeMockCtx();
  drawArtboard(ctx, doc, {});
  const clips = ops(ctx, 'clip');
  assert.equal(clips.length, 1);
  assert.equal(clips[0].rule, 'evenodd');
  // The clip path is recorded while the canvas is in group-local space: mask world (10,-30) minus group origin (100,0) = (-90,-30).
  // Inside the group's transform that puts the clip region at world (10,-30), where the mask shape actually is.
  const move = clips[0].path.ops.find((o) => o[0] === 'M');
  near(move[1], -90, 0.01); near(move[2], -30, 0.01);
  assert.equal(ops(ctx, 'fill').length, 1);
  void child;
});

test('renderer: timeline overrides drive transforms, geometry, gradients and colours', () => {
  const doc = createDocument();
  const s = createShape('rect', 0, 0, 100, 100, { color: '#ff0000' });
  s.paints[0].source = createSource('linear', { startX: 0, startY: 0, endX: 100, endY: 0, stops: [{ position: 0, color: '#ff0000' }, { position: 1, color: '#0000ff' }] });
  addNode(doc, s, null, 0);
  const tl = doc.animations[0]; tl.duration = 60;
  upsertKeyframe(tl, s.id, 'x', 0, 0, { interp: 'linear' }); upsertKeyframe(tl, s.id, 'x', 60, 120, { interp: 'linear' });
  upsertKeyframe(tl, s.paths[0].id, 'width', 0, 100, { interp: 'linear' }); upsertKeyframe(tl, s.paths[0].id, 'width', 60, 200, { interp: 'linear' });
  upsertKeyframe(tl, s.paints[0].source.stops[0].id, 'colorValue', 0, '#ff0000', { interp: 'linear' }); upsertKeyframe(tl, s.paints[0].source.stops[0].id, 'colorValue', 60, '#00ff00', { interp: 'linear' });
  const rc = buildRenderContext(doc, { animationId: tl.id, frame: 30 });
  assert.equal(sampleTimeline(doc.animations[0], 30)[s.id].x, 60);
  const wm = rc.worldMatrix(s.id);
  near(wm[4], 60, 1e-9);
  assert.equal(rc.get(s.paths[0].id, 'width', 0), 150);
  assert.equal(rc.get(s.paints[0].source.stops[0].id, 'colorValue', ''), '#808000');
  // seconds form and time form agree
  near(buildRenderContext(doc, { animationId: tl.id, seconds: 0.5 }).worldMatrix(s.id)[4], 60, 1e-9);
  near(buildRenderContext(doc, { animationId: tl.id, time: 0.5 }).worldMatrix(s.id)[4], 60, 1e-9);
  // loop wraps
  near(buildRenderContext(doc, { timeline: { ...tl, loop: 'loop' }, frame: 90 }).worldMatrix(s.id)[4], 60, 1e-9);
});

test('renderer: trim + dash switch the stroke path to flattened polylines; trim identity keeps cubics', () => {
  const doc = createDocument();
  const s = createShape('ellipse', 0, 0, 100, 100, { color: '#ff0000', stroke: '#ffffff', strokeWidth: 4 });
  addNode(doc, s, null, 0);
  let ctx = makeMockCtx();
  drawArtboard(ctx, doc, {});
  assert.ok(ops(ctx, 'stroke')[0].path.ops.some((o) => o[0] === 'C'), 'untrimmed stroke keeps cubic segments');
  s.paints[1].trim = { id: newId('tr'), start: 0, end: 0.5, offset: 0, mode: 'sequential' };
  ctx = makeMockCtx();
  drawArtboard(ctx, doc, {});
  const trimmed = ops(ctx, 'stroke')[0];
  assert.ok(!trimmed.path.ops.some((o) => o[0] === 'C'), 'trimmed stroke is polyline based');
  assert.ok(trimmed.path.ops.length > 3);
  s.paints[1].trim = null;
  s.paints[1].dash = { id: newId('d'), offset: 0, offsetIsPercentage: false, dashes: [{ id: newId('dl'), length: 8, lengthIsPercentage: false }, { id: newId('dl'), length: 8, lengthIsPercentage: false }] };
  ctx = makeMockCtx();
  drawArtboard(ctx, doc, {});
  const dashed = ops(ctx, 'stroke')[0];
  const moves = dashed.path.ops.filter((o) => o[0] === 'M').length;
  assert.ok(moves >= 8, `dashed circle has several dashes, got ${moves}`);
});

test('renderer: stroke position inside/outside doubles thickness behind a clip', () => {
  const doc = createDocument();
  const s = createShape('rect', 0, 0, 100, 100, { noFill: true, stroke: '#ffffff', strokeWidth: 4 });
  s.paints[0].position = 'inside';
  addNode(doc, s, null, 0);
  let ctx = makeMockCtx();
  drawArtboard(ctx, doc, {});
  assert.equal(ops(ctx, 'stroke')[0].width, 8);
  assert.ok(ops(ctx, 'clip').length === 1);
  s.paints[0].position = 'outside';
  ctx = makeMockCtx();
  drawArtboard(ctx, doc, {});
  assert.equal(ops(ctx, 'stroke')[0].width, 8);
  assert.equal(ops(ctx, 'clip')[0].rule, 'evenodd');
});

test('renderer: gradient stroke/fill uses canvas gradient in shape-local space', () => {
  const doc = createDocument();
  const s = createShape('rect', 10, 20, 100, 100, { color: '#fff' });
  const grad = createSource('linear', { startX: -50, startY: 0, endX: 50, endY: 0 });
  const added = [];
  const ctx = makeMockCtx();
  ctx.createLinearGradient = (...a) => { added.push(a); return { addColorStop(p, c) { added.push([p, c]); } }; };
  s.paints[0].source = grad;
  addNode(doc, s, null, 0);
  drawArtboard(ctx, doc, {});
  assert.deepEqual(added[0], [-50, 0, 50, 0]);
  assert.equal(added.length, 3); // 1 gradient + 2 stops
});

test('renderer: image and text nodes draw, missing images show placeholder unless runtime', () => {
  const doc = createDocument();
  const im = addNode(doc, { ...createImageTemplate() }, null, 0);
  const tx = addNode(doc, { ...createTextTemplate() }, null, 1);
  let ctx = makeMockCtx();
  drawArtboard(ctx, doc, {});
  assert.equal(ops(ctx, 'fillText').length, 2, 'the text node + the image placeholder label');
  assert.equal(ops(ctx, 'fill').length, 1, 'placeholder rect for missing image');
  ctx = makeMockCtx();
  drawArtboard(ctx, doc, { runtime: true });
  assert.equal(ops(ctx, 'fill').length, 0);
  // with an image the real bitmap is drawn inside the crop
  ctx = makeMockCtx();
  const fakeImg = { complete: true, naturalWidth: 200, naturalHeight: 100 };
  im.crop = { x: 10, y: 5, w: 50, h: 40 };
  drawArtboard(ctx, doc, { images: new Map([[im.assetId, fakeImg]]) });
  const di = ops(ctx, 'drawImage')[0];
  assert.deepEqual(di.args.slice(1), [10, 5, 50, 40, -50, -50, 100, 100]);
  void tx;
});
function createImageTemplate() {
  return { id: newId('im'), type: 'image', name: 'Img', parent: null, visible: true, locked: false, blendMode: 'srcOver', x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, w: 100, h: 100, assetId: 'asset-1', originX: 0.5, originY: 0.5, crop: null, cornerRadius: 0 };
}
function createTextTemplate() {
  return { id: newId('tx'), type: 'text', name: 'T', parent: null, visible: true, locked: false, blendMode: 'srcOver', x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, w: 200, h: 40, text: 'Hello', fontSize: 30, fontWeight: 700, fontFamily: 'Inter', color: '#ffffff', align: 'center' };
}

test('hitTest: topmost under the cursor, respects transforms, stops, groups and hidden nodes', () => {
  const doc = createDocument();
  const back = addNode(doc, createShape('rect', 0, 0, 200, 200, { color: '#0000ff' }), null, 0);
  const front = addNode(doc, createShape('rect', 0, 0, 100, 100, { color: '#ff0000' }), null, 0);
  assert.equal(hitTest(doc, 0, 0), front.id);
  assert.equal(hitTest(doc, 80, 0), back.id);
  assert.equal(hitTest(doc, 500, 500), null);
  const all = hitTestAll(doc, 10, 10);
  assert.deepEqual(all, [front.id, back.id]);
  // under a translated + rotated group: x=300, y=100, rotation 90deg -> child local (10,0) is at world (300,110)
  const g = createGroup('G', { x: 300, y: 100, rotation: Math.PI / 2 });
  addNode(doc, g, null, 0);
  const child = addNode(doc, createShape('rect', 10, 0, 20, 20, { color: '#00ff00' }), g.id, 0);
  assert.equal(hitTest(doc, 300, 110), child.id);
  assert.equal(hitTest(doc, 315, 100), null); // 15px past the child rect's local y range (-10..10)
  // stroke-only shape is hit near its outline, not in the hollow centre
  const ring = addNode(doc, createShape('ellipse', 1000, 0, 100, 100, { noFill: true, stroke: '#fff', strokeWidth: 6 }), null, 0);
  assert.equal(hitTest(doc, 1000, 0, { slack: 1 }), null);
  assert.equal(hitTest(doc, 1050, 0, { slack: 1 }), ring.id);
  // hidden nodes never hit
  front.visible = false;
  assert.equal(hitTest(doc, 0, 0), back.id);
});

test('worldBounds: bounds of shapes, groups and images in artboard space', () => {
  const doc = createDocument();
  const g = createGroup('G', { x: 100, y: 0, rotation: Math.PI / 2 });
  addNode(doc, g, null, 0);
  const s = addNode(doc, createShape('rect', 20, 0, 40, 20, { color: '#fff' }), g.id, 0);
  const b = worldBounds(doc, g.id, buildRenderContext(doc, {}));
  // child rect local x 0..40, y -10..10 -> rotate 90: x -10..10, y 0..40 -> translate 100: x 90..110, y 0..40
  bNear(b, { x: 90, y: 0, w: 20, h: 40 }, 0.01);
  const ib = worldBounds(doc, addNode(doc, { ...createImageTemplate(), x: 50, y: 60, w: 100, h: 80 }, null, 0).id, buildRenderContext(doc, {}));
  bNear(ib, { x: 0, y: 20, w: 100, h: 80 }, 0.01);
  // the child rect (40 wide, 20 tall) is rotated 90deg with the group, so its world box swaps w/h
  assert.equal(worldBounds(doc, s.id, buildRenderContext(doc, {})).w, 20);
  assert.equal(worldBounds(doc, s.id, buildRenderContext(doc, {})).h, 40);
});

test('worldBounds + hitTest follow animation overrides', () => {
  const doc = createDocument();
  const s = addNode(doc, createShape('rect', 0, 0, 40, 40, { color: '#fff' }), null, 0);
  const tl = doc.animations[0]; tl.duration = 30;
  upsertKeyframe(tl, s.id, 'x', 0, 0, { interp: 'linear' }); upsertKeyframe(tl, s.id, 'x', 30, 300, { interp: 'linear' });
  const rc = buildRenderContext(doc, { animationId: tl.id, frame: 30 });
  bNear(worldBounds(doc, s.id, rc), { x: 280, y: -20, w: 40, h: 40 }, 0.01);
  assert.equal(hitTest(doc, 300, 0, { rc }), s.id);
  assert.equal(hitTest(doc, 0, 0, { rc }), null);
});

test('nodeVal: override wins over authored value', () => {
  const n = { id: 'n1', x: 5, opacity: 1 };
  assert.equal(nodeVal(n, 'x', { n1: { x: 99 } }, 0), 99);
  assert.equal(nodeVal(n, 'x', {}, 0), 5);
  assert.equal(nodeVal(n, 'y', {}, 7), 7);
});

// ---------------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------------
if (failures.length) {
  for (const f of failures) {
    const where = String((f.err && f.err.stack) || '').split('\n').find((l) => l.includes('scene-core.test.mjs')) || '';
    console.error(`FAIL  ${f.name}\n      ${String(f.err && f.err.message || f.err).split('\n').join('\n      ')}\n      at ${where.trim()}`);
  }
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`scene-core: ${passed} tests passed`);
