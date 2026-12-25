/**
 * Vector art toolkit for the "Dipanjan" puppet (rea/build-puppet.mjs).
 *
 * The character is drawn entirely as vector layers (closed/open polygons + ellipses), so every part of the
 * body shares one ink outline, one palette and one illustration style. Nothing here is a raster crop.
 *
 * Design space: hip pivot at (0,0), +y down, total figure ≈ 346 units tall. `S` maps design units to
 * artboard pixels, `AX/AY` place the hip on the 640×360 artboard.
 */

export const S = 0.86;
export const AX = 320;
export const AY = 196;
export const dx = (v) => +(AX + v * S).toFixed(2);
export const dy = (v) => +(AY + v * S).toFixed(2);
export const sl = (v) => +(v * S).toFixed(2);

/* palette sampled from the character sheet: orange hoodie, magenta lining, charcoal cargo pants, lime sneakers */
export const C = {
  bg: '#FEF3E4', ink: '#1B1310',
  hair: '#2A1B17', hairHi: '#7A4632', hairHi2: '#B5653F', beard: '#241713',
  skin: '#F2A76F', skinShade: '#D98652', skinLight: '#F8BE8A', mouth: '#3A1512', teeth: '#FFF8EC', tongue: '#E8476B',
  orange: '#FF6D38', orangeShade: '#E0501F', orangeLight: '#FF8A54', lining: '#E8476B', liningDark: '#B93458',
  tee: '#221C1E', cream: '#F4EFE6', creamShade: '#C9C2B8', purple: '#7A78FF',
  pants: '#2B2A31', pantsShade: '#1D1C22', pantsLight: '#3A3942',
  lime: '#C7FF69', limeShade: '#96D93F', sole: '#F4EFE6', soleShade: '#CFC7BA',
};

/* ---------- geometry helpers ---------- */

/** Closed Catmull-Rom spline through control points → dense point list [[x,y],…] (smooth outlines). */
export function smooth(pts, seg = 10) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i - 1 + n) % n]; const p1 = pts[i]; const p2 = pts[(i + 1) % n]; const p3 = pts[(i + 2) % n];
    for (let s = 0; s < seg; s += 1) {
      const t = s / seg; const t2 = t * t; const t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  return out;
}

/** Open smooth curve through control points (for brows, smile lines, hair highlights, drawstrings). */
export function curve(pts, seg = 8) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)]; const p1 = pts[i]; const p2 = pts[i + 1]; const p3 = pts[Math.min(n - 1, i + 2)];
    for (let s = 0; s < seg; s += 1) {
      const t = s / seg; const t2 = t * t; const t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  out.push(pts[n - 1]);
  return out;
}

/**
 * Curly "cloud" blob: radial ellipse with a few harmonic bumps → the silhouette of a curly hair mass.
 * opts: { n, amp, k, phase, amp2, k2, phase2, dy } (dy shifts bumps to one side)
 */
export function blob(cx, cy, rx, ry, opts = {}) {
  const { n = 72, amp = 0.07, k = 7, phase = 0, amp2 = 0.04, k2 = 11, phase2 = 1.3 } = opts;
  const pts = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    const r = 1 + amp * Math.sin(k * a + phase) + amp2 * Math.sin(k2 * a + phase2);
    pts.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r]);
  }
  return pts;
}

/** Move every point by (ox, oy). */
export const shift = (pts, ox, oy) => pts.map(([x, y]) => [x + ox, y + oy]);
/** Mirror points across x = 0. */
export const mirrorX = (pts) => pts.map(([x, y]) => [-x, y]);

/* ---------- layer factory ---------- */

/**
 * Closed or open vector path layer, parented to `parentId`.
 * pts are design-space points; the layer's own x/y/w/h is their (scaled) bounding box centre/size and
 * `points` are stored relative to that box, which is the convention the renderer and player expect.
 */
export function pathLayer(id, name, parentId, pts, { fill = 'none', stroke = C.ink, sw = 2.6, closed = true, opacity = 1 } = {}) {
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs); const maxX = Math.max(...xs); const minY = Math.min(...ys); const maxY = Math.max(...ys);
  const points = pts.map(([x, y]) => ({ x: sl(x - minX), y: sl(y - minY) }));
  return {
    id, type: 'path', name, parentId: parentId || null,
    x: sl((minX + maxX) / 2), y: sl((minY + maxY) / 2), w: sl(maxX - minX), h: sl(maxY - minY),
    rotation: 0, opacity, fill, stroke, strokeWidth: stroke === 'none' ? 0 : sl(sw), closed,
    points, visible: true, locked: false,
  };
}

/** Ellipse / rounded-rect layer (model.createShape convention) parented to `parentId`, position in design units. */
export function shapeLayer(createShape, id, name, kind, parentId, lx, ly, w, h, fill, extra = {}) {
  const radius = extra.radius != null ? sl(extra.radius) : (kind === 'rect' ? sl(Math.min(w, h) * 0.3) : 0);
  return createShape(kind, sl(lx), sl(ly), sl(w), sl(h), fill, {
    ...extra, radius, strokeWidth: extra.stroke && extra.stroke !== 'none' ? sl(extra.sw ?? 2.6) : 0, id, name, parentId,
  });
}
