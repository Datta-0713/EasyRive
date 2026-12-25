// Easing / interpolation, following Rive's keyframe model (docs/easing.md):
//  - the START keyframe of a segment decides how the value travels to the next key
//  - cubic:        CubicEaseInterpolator {x1,y1,x2,y2} shapes TIME (normalized 0..1, y may overshoot)
//  - cubicValue:   CubicValueInterpolator {x1,y1,x2,y2}: bezier P0=(0,from) P1=(x1,y1) P2=(x2,y2) P3=(1,to)
//  - elastic:      ElasticInterpolator {easingValue, amplitude, period}
//  - hold / linear

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** CSS cubic-bezier presets (easing.md "Familiar equivalents"). */
export const EASE_PRESETS = {
  ease: { x1: 0.25, y1: 0.1, x2: 0.25, y2: 1 },
  easeIn: { x1: 0.42, y1: 0, x2: 1, y2: 1 },
  easeOut: { x1: 0, y1: 0, x2: 0.58, y2: 1 },
  easeInOut: { x1: 0.42, y1: 0, x2: 0.58, y2: 1 },
};
export const DEFAULT_CUBIC_EASE = { x1: 0.42, y1: 0, x2: 0.58, y2: 1 };

// One-dimensional cubic bezier from 0 to 1 with control values a1, a2.
const axisA = (a1, a2) => 1 - 3 * a2 + 3 * a1;
const axisB = (a1, a2) => 3 * a2 - 6 * a1;
const axisC = (a1) => 3 * a1;
export function axisAt(t, a1, a2) {
  return ((axisA(a1, a2) * t + axisB(a1, a2)) * t + axisC(a1)) * t;
}
function axisDeriv(t, a1, a2) {
  return (3 * axisA(a1, a2) * t + 2 * axisB(a1, a2)) * t + axisC(a1);
}

/** Solve bezier x(t) = x for t (x in 0..1), Newton-Raphson with bisection fallback. */
export function solveBezierT(x1, x2, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let t = x;
  for (let i = 0; i < 8; i += 1) {
    const err = axisAt(t, x1, x2) - x;
    if (Math.abs(err) < 1e-7) return t;
    const d = axisDeriv(t, x1, x2);
    if (Math.abs(d) < 1e-7) break;
    t -= err / d;
    if (t < 0 || t > 1) break;
  }
  let lo = 0;
  let hi = 1;
  t = x;
  for (let i = 0; i < 48; i += 1) {
    const xv = axisAt(t, x1, x2);
    if (Math.abs(xv - x) < 1e-7) break;
    if (xv < x) lo = t; else hi = t;
    t = (lo + hi) / 2;
  }
  return t;
}

/** `cubic` interpolation: time-shaped bezier returning the 0..1 (or overshooting) eased factor. */
export function cubicEaseValue(x1, y1, x2, y2, x) {
  const t = solveBezierT(x1, x2, clamp01(x));
  return axisAt(t, y1, y2);
}

/** Hermite-style cubic through [p0, p1, p2, p3] at parameter t. */
export function cubicThrough(p0, p1, p2, p3, t) {
  const mt = 1 - t;
  return mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3;
}

/**
 * `cubicValue`: x1/x2 shape timing, y1/y2 are control values in the property's own units.
 * P0=(0,from) P1=(x1,y1) P2=(x2,y2) P3=(1,to).
 */
export function cubicValueEase(from, to, x1, y1, x2, y2, u) {
  const t = solveBezierT(x1, x2, clamp01(u));
  return cubicThrough(from, y1, y2, to, t);
}

function elasticOut(u, a, p) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  let amp = a;
  let s;
  if (amp < 1) { amp = 1; s = p / 4; } else { s = (p / (2 * Math.PI)) * Math.asin(1 / amp); }
  return amp * Math.pow(2, -10 * u) * Math.sin(((u - s) * (2 * Math.PI)) / p) + 1;
}
function elasticIn(u, a, p) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  let amp = a;
  let s;
  if (amp < 1) { amp = 1; s = p / 4; } else { s = (p / (2 * Math.PI)) * Math.asin(1 / amp); }
  return -(amp * Math.pow(2, 10 * (u - 1)) * Math.sin(((u - 1 - s) * (2 * Math.PI)) / p));
}

/**
 * Elastic overshoot-and-settle. amplitude = overshoot as a fraction of the change;
 * period = oscillation length as a fraction of the segment duration (docs/easing.md "Elastic").
 * NOTE: Penner-style formula; verify against `rive --screenshot` at a mid-segment frame before trusting
 * off-default amplitude/period values (tracked in docs/SCENE-MODEL.md).
 */
export function elasticEase(u, ease = {}) {
  const a = Math.max(1e-6, ease.amplitude == null ? 1 : ease.amplitude);
  const p = Math.max(1e-6, ease.period == null ? 1 : ease.period);
  const kind = ease.easingValue || 'easeOut';
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (kind === 'easeIn') return elasticIn(u, a, p);
  if (kind === 'easeInOut') {
    return u < 0.5 ? elasticIn(u * 2, a, p) / 2 : elasticOut(u * 2 - 1, a, p) / 2 + 0.5;
  }
  return elasticOut(u, a, p);
}

/** Normalized eased factor 0..1 (may overshoot for cubic/elastic) for a segment at progress u. */
export function easeFactor(u, interp = 'hold', ease) {
  const x = clamp01(u);
  switch (interp) {
    case 'linear':
      return x;
    case 'cubic': {
      const e = ease || DEFAULT_CUBIC_EASE;
      return cubicEaseValue(e.x1 ?? 0.42, e.y1 ?? 0, e.x2 ?? 0.58, e.y2 ?? 1, x);
    }
    case 'cubicValue': {
      const e = ease || DEFAULT_CUBIC_EASE;
      return cubicEaseValue(e.x1 ?? 0.42, e.y1 ?? 0, e.x2 ?? 0.58, e.y2 ?? 1, x);
    }
    case 'elastic':
      return elasticEase(x, ease || {});
    case 'hold':
      return x >= 1 ? 1 : 0;
    default:
      return x;
  }
}

/** Interpolate numeric from -> to at progress u with the given Rive interpolation. */
export function interpolate(from, to, u, interp = 'hold', ease) {
  if (interp === 'hold') return u >= 1 ? to : from;
  if (interp === 'cubicValue') {
    const e = ease || {};
    return cubicValueEase(from, to, e.x1 ?? 0.42, e.y1 ?? from, e.x2 ?? 0.58, e.y2 ?? to, u);
  }
  const f = easeFactor(u, interp, ease);
  return from + (to - from) * f;
}
