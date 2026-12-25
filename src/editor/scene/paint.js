// Paints: resolve animated paint fields and turn paint sources into canvas styles.
// Rive paint field names: solid/gradient use Rive's own names in the timeline overrides
// (colorValue, startX, startY, endX, endY, stopPosition...), so keyframes exported to RML line up.
import { blendName, fillRuleCanvas, STROKE_CAPS, STROKE_JOINS } from './constants.js';
import { parseColor, formatColor } from './timeline.js';

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Resolve a gradient stop colour with its opacity applied. */
export function stopColor(stop, opacity = 1) {
  const c = parseColor(stop.color);
  if (!c) return stop.color || '#000000';
  return formatColor({ r: c.r, g: c.g, b: c.b, a: c.a * Math.max(0, Math.min(1, opacity)) });
}

/** Resolve a paint source (solid / linear / radial) using `get(objectId, prop, fallback)`. */
export function resolveSource(src, get) {
  if (!src) return null;
  if (src.type === 'solid') {
    const id = src.id || '';
    return { ...src, color: get(id, 'colorValue', src.color ?? '#ffffff') };
  }
  const id = src.id || '';
  const stops = (src.stops || []).map((s) => ({
    ...s,
    color: get(s.id || '', 'colorValue', s.color),
    position: num(get(s.id || '', 'stopPosition', s.position), 0),
  })).sort((a, b) => a.position - b.position);
  return {
    ...src,
    startX: num(get(id, 'startX', src.startX), 0),
    startY: num(get(id, 'startY', src.startY), 0),
    endX: num(get(id, 'endX', src.endX), 0),
    endY: num(get(id, 'endY', src.endY), 0),
    opacity: num(get(id, 'opacity', src.opacity), 1),
    stops,
  };
}

/** Resolve every animated field of a fill/stroke paint. */
export function resolvePaint(paint, get) {
  const id = paint.id || '';
  const out = {
    id,
    kind: paint.kind,
    visible: get(id, 'isVisible', paint.visible !== false) !== false,
    blendMode: blendName(paint.blendMode),
    fillRule: get(id, 'fillRule', paint.fillRule || 'nonZero'),
    thickness: Math.max(0, num(get(id, 'thickness', paint.thickness), 1)),
    cap: STROKE_CAPS.includes(paint.cap) ? paint.cap : 'butt',
    join: STROKE_JOINS.includes(paint.join) ? paint.join : 'miter',
    position: paint.position || 'center',
    source: resolveSource(paint.source, get),
    dash: null,
    trim: null,
    feather: null,
  };
  if (paint.dash && paint.dash.dashes && paint.dash.dashes.length) {
    const did = paint.dash.id || '';
    out.dash = {
      offset: num(get(did, 'offset', paint.dash.offset), 0),
      offsetIsPercentage: !!get(did, 'offsetIsPercentage', paint.dash.offsetIsPercentage),
      dashes: paint.dash.dashes.map((d) => ({
        length: num(get(d.id || '', 'length', d.length), 0),
        lengthIsPercentage: !!get(d.id || '', 'lengthIsPercentage', d.lengthIsPercentage),
      })),
    };
  }
  if (paint.trim) {
    const tid = paint.trim.id || '';
    out.trim = {
      start: num(get(tid, 'start', paint.trim.start), 0),
      end: num(get(tid, 'end', paint.trim.end), 1),
      offset: num(get(tid, 'offset', paint.trim.offset), 0),
      mode: paint.trim.mode === 'synchronized' ? 'synchronized' : 'sequential',
    };
  }
  if (paint.feather) {
    const fid = paint.feather.id || '';
    out.feather = {
      strength: Math.max(0, num(get(fid, 'strength', paint.feather.strength), 12)),
      offsetX: num(get(fid, 'offsetX', paint.feather.offsetX), 0),
      offsetY: num(get(fid, 'offsetY', paint.feather.offsetY), 0),
      inner: !!paint.feather.inner,
    };
  }
  return out;
}

/** True when a trim leaves the whole path untouched. */
export function trimIsIdentity(trim) {
  if (!trim) return true;
  const s = trim.start ?? 0; const e = trim.end ?? 1; const o = trim.offset ?? 0;
  return Math.abs(s) < 1e-9 && Math.abs(e - 1) < 1e-9 && Math.abs(o % 1) < 1e-9;
}

/** True when the dash config has any non-zero length. */
export function dashIsActive(dash) {
  return !!dash && dash.dashes.some((d) => (Number(d.length) || 0) > 0);
}

/** Canvas style (colour string or CanvasGradient) for a resolved paint source. The ctx must be in shape-local space. */
export function canvasStyle(ctx, source) {
  if (!source) return '#000000';
  if (source.type === 'solid') return source.color || '#000000';
  const opacity = source.opacity == null ? 1 : source.opacity;
  // addColorStop needs ascending offsets: sort regardless of how the stops were authored
  const stops = [...(source.stops || [])].sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0));
  let grad;
  if (source.type === 'radial') {
    const r = Math.hypot(source.endX - source.startX, source.endY - source.startY);
    grad = ctx.createRadialGradient(source.startX, source.startY, 0, source.startX, source.startY, Math.max(1e-6, r));
  } else {
    grad = ctx.createLinearGradient(source.startX, source.startY, source.endX, source.endY);
  }
  for (const s of stops) {
    try { grad.addColorStop(Math.max(0, Math.min(1, s.position || 0)), stopColor(s, opacity)); } catch { /* invalid colour: skip stop */ }
  }
  if (!stops.length) return 'rgba(0,0,0,0)';
  return grad;
}

export { fillRuleCanvas, blendName };
