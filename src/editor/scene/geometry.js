// Geometry core: matrices, parametric shapes + points paths -> cubic contours, flattening,
// trim, dash, bounds and hit testing. Contours are in "shape local" space.
//
// Contour = { closed: boolean, verts: [{ x, y, ix, iy, ox, oy }] }  (handles optional, absolute)
// Polyline = { closed: boolean, pts: [{x,y}], length: number }
import { KAPPA } from './constants.js';

// ---------------------------------------------------------------------------------------------
// 2D affine matrices [a, b, c, d, e, f]:  x' = a*x + c*y + e ; y' = b*x + d*y + f
// ---------------------------------------------------------------------------------------------
export const matIdentity = () => [1, 0, 0, 1, 0, 0];
export function matMul(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}
export const matTranslate = (x, y) => [1, 0, 0, 1, x || 0, y || 0];
export const matRotate = (rad) => { const c = Math.cos(rad || 0); const s = Math.sin(rad || 0); return [c, s, -s, c, 0, 0]; };
export const matScale = (sx, sy) => [sx ?? 1, 0, 0, sy ?? 1, 0, 0];
export function matApply(m, x, y) {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}
export function matInvert(m) {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return matIdentity();
  const id = 1 / det;
  return [m[3] * id, -m[1] * id, -m[2] * id, m[0] * id, (m[2] * m[5] - m[3] * m[4]) * id, (m[1] * m[4] - m[0] * m[5]) * id];
}
/** Node local matrix: translate(x,y) * rotate(rotation) * scale(scaleX, scaleY). */
export function localMatrix(x, y, rotation, scaleX, scaleY) {
  return matMul(matMul(matTranslate(x || 0, y || 0), matRotate(rotation || 0)), matScale(scaleX ?? 1, scaleY ?? 1));
}
export function matScaleOf(m) { return Math.hypot(m[0], m[1]) || 1; }

// ---------------------------------------------------------------------------------------------
// Contours
// ---------------------------------------------------------------------------------------------
export function contourClosed(verts) {
  return verts.length >= 2 && verts.every((v) => v.x === verts[0].x && v.y === verts[0].y);
}

/** Make a closed contour from a list of plain points (straight edges). */
export function polylineToContour(pts, closed = false) {
  return { closed, verts: pts.map((p) => ({ x: p.x, y: p.y })) };
}

function round1(v) { return Math.round(v * 1000) / 1000; }

/** Rectangle with per-corner radii, clockwise from the top-left, in shape-local space. */
export function rectContours(g) {
  const w = g.width ?? 0;
  const h = g.height ?? 0;
  const x0 = noNegZero(-(g.originX ?? 0.5) * w);
  const y0 = noNegZero(-(g.originY ?? 0.5) * h);
  const x1 = x0 + w;
  const y1 = y0 + h;
  let tl = Math.max(0, g.cornerRadiusTL ?? 0);
  let tr = Math.max(0, g.cornerRadiusTR ?? 0);
  let br = Math.max(0, g.cornerRadiusBR ?? 0);
  let bl = Math.max(0, g.cornerRadiusBL ?? 0);
  if (g.linkCornerRadius !== false) { tr = br = bl = tl; }
  const cap = Math.max(0, Math.min(w, h) / 2);
  tl = Math.min(tl, cap); tr = Math.min(tr, cap); br = Math.min(br, cap); bl = Math.min(bl, cap);
  const verts = [];
  const corner = (cx, cy, r, before, after) => {
    if (r > 0) {
      const k = r * KAPPA;
      verts.push({ x: before[0], y: before[1], ox: before[0] + (cx - before[0]) * KAPPA, oy: before[1] + (cy - before[1]) * KAPPA });
      verts.push({ x: after[0], y: after[1], ix: after[0] + (cx - after[0]) * KAPPA, iy: after[1] + (cy - after[1]) * KAPPA });
      void k;
    } else {
      verts.push({ x: cx, y: cy });
    }
  };
  // corners in clockwise order: TL, TR, BR, BL - each corner contributes "before" (on incoming edge) then "after"
  corner(x0, y0, tl, [x0, y0 + tl], [x0 + tl, y0]);
  corner(x1, y0, tr, [x1 - tr, y0], [x1, y0 + tr]);
  corner(x1, y1, br, [x1, y1 - br], [x1 - br, y1]);
  corner(x0, y1, bl, [x0 + bl, y1], [x0, y1 - bl]);
  return [{ closed: true, verts }];
}

/** Ellipse as 4 cubic verts (clockwise: top, right, bottom, left). */
export function ellipseContours(g) {
  const rx = (g.width ?? 0) / 2;
  const ry = (g.height ?? 0) / 2;
  const cx = rx - (g.originX ?? 0.5) * (g.width ?? 0);
  const cy = ry - (g.originY ?? 0.5) * (g.height ?? 0);
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return [{
    closed: true,
    verts: [
      { x: cx, y: cy - ry, ix: cx - kx, iy: cy - ry, ox: cx + kx, oy: cy - ry },
      { x: cx + rx, y: cy, ix: cx + rx, iy: cy - ky, ox: cx + rx, oy: cy + ky },
      { x: cx, y: cy + ry, ix: cx + kx, iy: cy + ry, ox: cx - kx, oy: cy + ry },
      { x: cx - rx, y: cy, ix: cx - rx, iy: cy + ky, ox: cx - rx, oy: cy - ky },
    ],
  }];
}

/** Normalise -0 to 0 so authored coordinates compare cleanly. */
function noNegZero(v) { return v === 0 ? 0 : v; }

export function triangleContours(g) {
  const w = g.width ?? 0;
  const h = g.height ?? 0;
  const x0 = noNegZero(-(g.originX ?? 0.5) * w);
  const y0 = noNegZero(-(g.originY ?? 0.5) * h);
  return [{ closed: true, verts: [{ x: x0 + w / 2, y: y0 }, { x: x0 + w, y: y0 + h }, { x: x0, y: y0 + h }] }];
}

/** Regular polygon / star corners (before rounding), clockwise starting at the top point. */
function radialPoints(g, star) {
  const w = g.width ?? 0;
  const h = g.height ?? 0;
  const cx = w / 2 - (g.originX ?? 0.5) * w;
  const cy = h / 2 - (g.originY ?? 0.5) * h;
  const n = Math.max(3, Math.round(g.points ?? 5));
  const inner = star ? Math.max(0, Math.min(1, g.innerRadius ?? 0.5)) : 1;
  const pts = [];
  const count = star ? n * 2 : n;
  for (let i = 0; i < count; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / count;
    const f = star && i % 2 === 1 ? inner : 1;
    pts.push({ x: cx + Math.cos(a) * (w / 2) * f, y: cy + Math.sin(a) * (h / 2) * f });
  }
  return pts;
}

/** Polygon or star with cornerRadius filleting. */
export function polygonContours(g, star = false) {
  const pts = radialPoints(g, star);
  const radius = Math.max(0, g.cornerRadius ?? 0);
  if (radius <= 0) return [{ closed: true, verts: pts.map((p) => ({ x: p.x, y: p.y })) }];
  const verts = [];
  const n = pts.length;
  for (let i = 0; i < n; i += 1) {
    const p = pts[(i - 1 + n) % n];
    const c = pts[i];
    const nx = pts[(i + 1) % n];
    const l1 = Math.hypot(p.x - c.x, p.y - c.y) || 1;
    const l2 = Math.hypot(nx.x - c.x, nx.y - c.y) || 1;
    const d = Math.min(radius, l1 / 2, l2 / 2);
    const ax = c.x + ((p.x - c.x) / l1) * d;
    const ay = c.y + ((p.y - c.y) / l1) * d;
    const bx = c.x + ((nx.x - c.x) / l2) * d;
    const by = c.y + ((nx.y - c.y) / l2) * d;
    verts.push({ x: ax, y: ay, ox: ax + (c.x - ax) * KAPPA, oy: ay + (c.y - ay) * KAPPA });
    verts.push({ x: bx, y: by, ix: bx + (c.x - bx) * KAPPA, iy: by + (c.y - by) * KAPPA });
  }
  return [{ closed: true, verts }];
}

/**
 * Control-point distance for a rounded corner, from Rive's Path::computeIdealControlPointDistance
 * (src/shapes/path.cpp): a cubic approximation of a circular corner of `radius` between unit
 * directions `toPrev` and `toNext`.
 */
export function cornerControlDistance(toPrev, toNext, radius) {
  const angle = Math.abs(Math.atan2(toPrev.x * toNext.y - toPrev.y * toNext.x, toPrev.x * toNext.x + toPrev.y * toNext.y));
  if (angle < 1e-6) return 0;
  const d = (4 / 3) * Math.tan(Math.PI / (2 * ((2 * Math.PI) / angle))) * radius * (angle < Math.PI / 2 ? 1 + Math.cos(angle) : 2 - Math.sin(angle));
  return Math.min(radius, d);
}

/**
 * PointsPath: custom vertices (straight / mirrored / asymmetric / detached) -> contour.
 * Straight vertices with radius > 0 become a cubic corner: the contour enters at `pos + toPrev*r`
 * and exits at `pos + toNext*r`, with both handles `r - ideal` from the corner (Rive Path::buildPath).
 */
export function pointsContours(g) {
  const ox = g.x ?? 0;
  const oy = g.y ?? 0;
  const raw = g.vertices || [];
  const verts = raw.map((v) => {
    const x = (v.x ?? 0) + ox;
    const y = (v.y ?? 0) + oy;
    const out = { x, y };
    if (v.type === 'mirrored') {
      const a = v.rotation ?? 0;
      const d = v.distance ?? 0;
      out.ox = x + Math.cos(a) * d; out.oy = y + Math.sin(a) * d;
      out.ix = x - Math.cos(a) * d; out.iy = y - Math.sin(a) * d;
    } else if (v.type === 'asymmetric') {
      const a = v.rotation ?? 0;
      const din = v.inDistance ?? 0;
      const dout = v.outDistance ?? 0;
      out.ox = x + Math.cos(a) * dout; out.oy = y + Math.sin(a) * dout;
      out.ix = x - Math.cos(a) * din; out.iy = y - Math.sin(a) * din;
    } else if (v.type === 'detached') {
      const ai = v.inRotation ?? 0;
      const ao = v.outRotation ?? 0;
      out.ix = x + Math.cos(ai) * (v.inDistance ?? 0); out.iy = y + Math.sin(ai) * (v.inDistance ?? 0);
      out.ox = x + Math.cos(ao) * (v.outDistance ?? 0); out.oy = y + Math.sin(ao) * (v.outDistance ?? 0);
    }
    return out;
  });
  const closed = !!g.closed;
  const n = verts.length;
  if (n < 3) return [{ closed, verts }];
  const withCorners = [];
  for (let i = 0; i < n; i += 1) {
    const v = verts[i];
    const src = raw[i] || {};
    const radius = src.type === 'straight' || !src.type ? Number(src.radius || 0) : 0;
    const canRound = radius > 0 && (closed || (i > 0 && i < n - 1));
    if (!canRound) { withCorners.push(v); continue; }
    const prev = verts[(i - 1 + n) % n];
    const next = verts[(i + 1) % n];
    // Neighbour reference points: a cubic neighbour contributes its facing handle.
    const prevRef = prev.ox != null || prev.oy != null ? { x: prev.ox ?? prev.x, y: prev.oy ?? prev.y } : prev;
    const nextRef = next.ix != null || next.iy != null ? { x: next.ix ?? next.x, y: next.iy ?? next.y } : next;
    let ax = prevRef.x - v.x; let ay = prevRef.y - v.y; const l1 = Math.hypot(ax, ay);
    let bx = nextRef.x - v.x; let by = nextRef.y - v.y; const l2 = Math.hypot(bx, by);
    if (l1 < 1e-9 || l2 < 1e-9) { withCorners.push(v); continue; }
    ax /= l1; ay /= l1; bx /= l2; by /= l2;
    const rr = Math.min(l1 / 2, l2 / 2, radius);
    const ideal = cornerControlDistance({ x: ax, y: ay }, { x: bx, y: by }, rr);
    const h = rr - ideal;
    withCorners.push(
      { x: v.x + ax * rr, y: v.y + ay * rr, ox: v.x + ax * h, oy: v.y + ay * h },
      { x: v.x + bx * rr, y: v.y + by * rr, ix: v.x + bx * h, iy: v.y + by * h },
    );
  }
  return [{ closed, verts: withCorners }];
}

/** Raw (override-free) contours for a single path object. */
export function pathContours(g) {
  if (!g) return [];
  switch (g.type) {
    case 'rect': return rectContours(g);
    case 'ellipse': return ellipseContours(g);
    case 'triangle': return triangleContours(g);
    case 'polygon': return polygonContours(g, false);
    case 'star': return polygonContours(g, true);
    case 'points': return pointsContours(g);
    default: return [];
  }
}

/**
 * Build all contours of a shape in shape-local space, resolving animated properties.
 * `get(objectId, property, fallback)` returns the (possibly overridden) value.
 */
export function buildShapeContours(shape, get) {
  const out = [];
  for (const p of shape.paths || []) {
    const rp = {};
    for (const k of Object.keys(p)) rp[k] = (k === 'id' || k === 'type' || k === 'name' || k === 'vertices') ? p[k] : get(p.id, k, p[k]);
    if (p.type === 'points') {
      rp.vertices = (p.vertices || []).map((v) => {
        const rv = { ...v };
        for (const k of ['x', 'y', 'radius', 'rotation', 'distance', 'inRotation', 'inDistance', 'outRotation', 'outDistance']) {
          if (v[k] !== undefined) rv[k] = get(v.id, k === 'x' ? 'vx' : k === 'y' ? 'vy' : k, v[k]);
        }
        return rv;
      });
    }
    out.push(...pathContours(rp));
  }
  return out;
}

export function transformContours(contours, m) {
  return contours.map((c) => ({
    closed: c.closed,
    verts: c.verts.map((v) => {
      const p = matApply(m, v.x, v.y);
      const out = { x: p.x, y: p.y };
      if (v.ix != null || v.iy != null) { const q = matApply(m, v.ix ?? v.x, v.iy ?? v.y); out.ix = q.x; out.iy = q.y; }
      if (v.ox != null || v.oy != null) { const q = matApply(m, v.ox ?? v.x, v.oy ?? v.y); out.ox = q.x; out.oy = q.y; }
      return out;
    }),
  }));
}

/** Canvas Path2D from cubic contours (exact curves, no flattening). */
export function contoursToPath2D(contours, Path2DImpl = globalThis.Path2D) {
  const path = new Path2DImpl();
  for (const c of contours) {
    const vs = c.verts;
    if (!vs.length) continue;
    path.moveTo(vs[0].x, vs[0].y);
    const n = vs.length;
    const segs = c.closed ? n : n - 1;
    for (let i = 0; i < segs; i += 1) {
      const a = vs[i];
      const b = vs[(i + 1) % n];
      const hasOut = a.ox != null || a.oy != null;
      const hasIn = b.ix != null || b.iy != null;
      if (hasOut || hasIn) {
        path.bezierCurveTo(a.ox ?? a.x, a.oy ?? a.y, b.ix ?? b.x, b.iy ?? b.y, b.x, b.y);
      } else {
        path.lineTo(b.x, b.y);
      }
    }
    if (c.closed) path.closePath();
  }
  return path;
}

// ---------------------------------------------------------------------------------------------
// Flattening (cubics -> polylines) for bounds, trim, dash, hit testing
// ---------------------------------------------------------------------------------------------
function cubicPoint(p0, c1, c2, p3, t) {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const d = t * t * t;
  return { x: a * p0.x + b * c1.x + c * c2.x + d * p3.x, y: a * p0.y + b * c1.y + c * c2.y + d * p3.y };
}

export function polylineLength(pts, closed = false) {
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (closed && pts.length > 1) len += Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
  return len;
}

export function flattenContour(contour, tolerance = 0.2) {
  const vs = contour.verts;
  const pts = [];
  if (!vs.length) return { closed: !!contour.closed, pts, length: 0 };
  pts.push({ x: vs[0].x, y: vs[0].y });
  const n = vs.length;
  const segs = contour.closed ? n : n - 1;
  for (let i = 0; i < segs; i += 1) {
    const a = vs[i];
    const b = vs[(i + 1) % n];
    const hasOut = a.ox != null || a.oy != null;
    const hasIn = b.ix != null || b.iy != null;
    if (!hasOut && !hasIn) {
      pts.push({ x: b.x, y: b.y });
      continue;
    }
    const c1 = { x: a.ox ?? a.x, y: a.oy ?? a.y };
    const c2 = { x: b.ix ?? b.x, y: b.iy ?? b.y };
    const approx = Math.hypot(c1.x - a.x, c1.y - a.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(b.x - c2.x, b.y - c2.y);
    const steps = Math.max(2, Math.min(48, Math.ceil(approx / Math.max(0.5, tolerance * 8))));
    for (let s = 1; s <= steps; s += 1) {
      const p = s === steps ? { x: b.x, y: b.y } : cubicPoint(a, c1, c2, b, s / steps);
      const last = pts[pts.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 1e-9) pts.push(p);
    }
  }
  // a closed contour whose last point equals the first: keep the explicit closing point, flag closed for the wrap edge
  let closed = !!contour.closed;
  if (closed && pts.length > 1) {
    const f = pts[0];
    const l = pts[pts.length - 1];
    if (Math.hypot(f.x - l.x, f.y - l.y) < 1e-9) pts.pop();
  }
  const length = polylineLength(pts, closed);
  return { closed, pts, length };
}

export function flattenContours(contours, tolerance = 0.2) {
  return contours.map((c) => flattenContour(c, tolerance)).filter((p) => p.pts.length > 0);
}

export function polylinesToContours(polylines) {
  return polylines.map((pl) => polylineToContour(pl.pts, pl.closed));
}

export function polylinesToPath2D(polylines, Path2DImpl = globalThis.Path2D) {
  const path = new Path2DImpl();
  for (const pl of polylines) {
    const pts = pl.pts;
    if (!pts.length) continue;
    path.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) path.lineTo(pts[i].x, pts[i].y);
    if (pl.closed) path.closePath();
  }
  return path;
}

/** Points of a polyline at arc-length distance d (clamped). */
function pointAt(pl, d) {
  const pts = pl.pts;
  if (pts.length === 1) return { x: pts[0].x, y: pts[0].y };
  let acc = 0;
  const segs = pl.closed ? pts.length : pts.length - 1;
  for (let i = 0; i < segs; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (d <= acc + l || i === segs - 1) {
      const t = l > 0 ? Math.max(0, Math.min(1, (d - acc) / l)) : 0;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    acc += l;
  }
  return { x: pts[pts.length - 1].x, y: pts[pts.length - 1].y };
}

/** Sub-polyline of `pl` between arc-length distances d0..d1 (open). */
export function slicePolyline(pl, d0, d1) {
  const total = pl.length;
  const a = Math.max(0, Math.min(total, d0));
  const b = Math.max(0, Math.min(total, d1));
  if (b - a <= 1e-9) return null;
  const out = [pointAt(pl, a)];
  let acc = 0;
  const segs = pl.closed ? pl.pts.length : pl.pts.length - 1;
  for (let i = 0; i < segs; i += 1) {
    const p = pl.pts[i];
    const q = pl.pts[(i + 1) % pl.pts.length];
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    const segStart = acc;
    const segEnd = acc + l;
    acc = segEnd;
    if (segEnd <= a + 1e-9) continue;
    if (segStart >= b - 1e-9) break;
    if (segEnd >= b - 1e-9 && segStart <= a + 1e-9 && i >= 0) {
      // fully inside handled by generic branch below
    }
    if (segStart >= a - 1e-9 && segEnd <= b + 1e-9) out.push({ x: q.x, y: q.y });
  }
  out.push(pointAt(pl, b));
  // dedupe consecutive duplicates
  const clean = [];
  for (const p of out) {
    const last = clean[clean.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-9) clean.push(p);
  }
  if (clean.length < 2) return null;
  return { closed: false, pts: clean, length: polylineLength(clean, false) };
}

/**
 * Normalized intervals [a,b] within 0..1 for a trim.
 * Oracle-verified against Rive 1.16.0 (rea/oracle/trim): offset shifts start AND end by the same
 * amount; the window spans |end - start| starting from min(start,end)+offset (so start > end does NOT
 * wrap the long way round: start .875 end .125 draws .125...875); offset may push the window across 1,
 * in which case it wraps. A zero span draws nothing.
 */
export function trimIntervals(start, end, offset) {
  const mod1 = (v) => ((v % 1) + 1) % 1;
  const a = (start || 0) + (offset || 0);
  const b = (end ?? 1) + (offset || 0);
  const span = Math.min(1, Math.abs(b - a));
  if (span <= 1e-9) return [];
  if (span >= 1 - 1e-9) return [[0, 1]];
  const s = mod1(Math.min(a, b));
  const e = s + span;
  if (e <= 1 + 1e-12) return [[s, Math.min(1, e)]];
  return [[s, 1], [0, e - 1]];
}

/**
 * Trim (and/or draw-on) polylines. `trim = { start, end, offset, mode: 'sequential'|'synchronized' }`.
 * sequential: the interval walks all contours end to end; synchronized: same fraction on each contour.
 */
export function trimPolylines(polylines, trim) {
  if (!trim) return polylines;
  const mode = trim.mode === 'synchronized' ? 'synchronized' : 'sequential';
  const intervals = trimIntervals(trim.start ?? 0, trim.end ?? 1, trim.offset ?? 0);
  if (!intervals.length) return [];
  const out = [];
  if (mode === 'synchronized') {
    for (const pl of polylines) {
      if (pl.length <= 1e-9) continue;
      for (const [a, b] of intervals) {
        const s = slicePolyline(pl, a * pl.length, b * pl.length);
        if (s) out.push(s);
      }
    }
    return out;
  }
  const total = polylines.reduce((acc, pl) => acc + pl.length, 0);
  if (total <= 1e-9) return [];
  let base = 0;
  for (const pl of polylines) {
    const c0 = base;
    const c1 = base + pl.length;
    base = c1;
    if (pl.length <= 1e-9) continue;
    for (const [a, b] of intervals) {
      const lo = Math.max(a * total, c0);
      const hi = Math.min(b * total, c1);
      if (hi - lo > 1e-9) {
        const s = slicePolyline(pl, lo - c0, hi - c0);
        if (s) out.push(s);
      }
    }
  }
  return out;
}

/**
 * Dash polylines. `dash = { offset, offsetIsPercentage, dashes: [{ length, lengthIsPercentage }] }`.
 * Children alternate drawn/gap starting with drawn; odd counts repeat. Zero lengths are skipped safely.
 */
export function dashPolylines(polylines, dash) {
  if (!dash || !dash.dashes || !dash.dashes.length) return polylines;
  const total = polylines.reduce((acc, pl) => acc + pl.length, 0);
  if (total <= 1e-9) return [];
  const pattern = [];
  for (const d of dash.dashes) {
    const raw = Number(d.length) || 0;
    pattern.push(d.lengthIsPercentage ? Math.max(0, raw) * total : Math.max(0, raw));
  }
  if (pattern.length % 2 === 1) pattern.push(...pattern);
  const cycle = pattern.reduce((a, b) => a + b, 0);
  if (cycle <= 1e-9) return polylines;
  const out = [];
  for (const pl of polylines) {
    if (pl.length <= 1e-9) continue;
    const off = dash.offsetIsPercentage ? (dash.offset || 0) * pl.length : (dash.offset || 0);
    let phase = ((-off % cycle) + cycle) % cycle;
    // locate starting pattern index + remaining length in that entry
    let idx = 0;
    let remain = pattern[0];
    while (phase >= remain - 1e-12 && remain > 0) { phase -= remain; idx = (idx + 1) % pattern.length; remain = pattern[idx]; }
    if (remain > 0) remain -= phase;
    if (remain <= 1e-12) { idx = (idx + 1) % pattern.length; remain = pattern[idx]; }
    let pos = 0;
    let guard = 0;
    while (pos < pl.length - 1e-9 && guard < 100000) {
      guard += 1;
      const len = pattern[idx];
      if (len <= 1e-12) { idx = (idx + 1) % pattern.length; remain = pattern[idx]; continue; }
      const seg = Math.min(remain, pl.length - pos);
      if (idx % 2 === 0) {
        const s = slicePolyline(pl, pos, pos + seg);
        if (s) out.push(s);
      }
      pos += seg;
      remain -= seg;
      if (remain <= 1e-12) { idx = (idx + 1) % pattern.length; remain = pattern[idx]; }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Bounds + hit testing on polylines
// ---------------------------------------------------------------------------------------------
export function boundsOfPolylines(polylines) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const pl of polylines) for (const p of pl.pts) {
    if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y; if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y;
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax; const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/**
 * Point test against flattened polylines.
 * Returns { inside (even-odd across closed polylines), winding (non-zero winding number), dist (nearest edge) }.
 */
export function samplePolylines(polylines, x, y) {
  let inside = false;
  let winding = 0;
  let dist = Infinity;
  for (const pl of polylines) {
    const pts = pl.pts;
    if (!pts.length) continue;
    const segs = pl.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < segs; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const d = distToSegment(x, y, a.x, a.y, b.x, b.y);
      if (d < dist) dist = d;
      if (!pl.closed) continue;
      if ((a.y > y) !== (b.y > y)) {
        const xi = a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y);
        if (x < xi) {
          inside = !inside;
          winding += b.y > a.y ? 1 : -1;
        }
      }
    }
  }
  return { inside, winding, dist };
}

/** Flattened bounds of cubic contours in their current space. */
export function boundsOfContours(contours, tolerance = 0.2) {
  const x = flattenContours(contours, tolerance);
  const b = boundsOfPolylines(x);
  return b;
}

/** Fast conservative bounds: vertex + handle positions (used to size clip rectangles around strokes). */
export function shellBounds(contours) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const c of contours) for (const v of c.verts) {
    for (const [x, y] of [[v.x, v.y], [v.ix ?? v.x, v.iy ?? v.y], [v.ox ?? v.x, v.oy ?? v.y]]) {
      if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
    }
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
