// Timelines: tracks keyed by object id + property name, sampled by frame.
// Rive rules (docs/easing.md, docs/format.md):
//   - keyframes are sorted by whole frame numbers; keys hold absolute values
//   - the START keyframe's interpolation shapes the segment to the next key
//   - frame = keyframe.frame, duration/fps in frames; loop = oneShot | loop | pingPong
import { interpolate, easeFactor, clamp01 } from './easing.js';

export function parseColor(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const n = value >>> 0;
    return { r: (n >>> 16) & 255, g: (n >>> 8) & 255, b: n & 255, a: ((n >>> 24) & 255) / 255 };
  }
  if (typeof value !== 'string') return null;
  const s = value.trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
    if (h.length === 6) h += 'ff';
    if (h.length !== 8) return null;
    return {
      r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16),
      a: parseInt(h.slice(6, 8), 16) / 255,
    };
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (rgb) {
    const p = rgb[1].split(',').map((v) => parseFloat(v));
    if (p.length >= 3 && p.slice(0, 3).every(Number.isFinite)) {
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 && Number.isFinite(p[3]) ? p[3] : 1 };
    }
  }
  return null;
}

const hex2 = (v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');

export function formatColor({ r, g, b, a = 1 }) {
  const base = `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  return a >= 0.999 ? base : `${base}${hex2(a * 255)}`;
}

/** Rive/RML bare hex: 8 digits AARRGGBB (or 6 RGB -> opaque). */
export function toRiveColor(value) {
  const c = parseColor(value);
  if (!c) return 'FFFFFFFF';
  return `${hex2(c.a * 255)}${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`.toUpperCase();
}
export function fromRiveColor(hex) {
  const h = String(hex || '').replace(/^#/, '');
  if (h.length === 6) return `#${h.toLowerCase()}`;
  if (h.length === 8) {
    const rgb = h.slice(2).toLowerCase();
    const a = h.slice(0, 2).toLowerCase();
    return a === 'ff' ? `#${rgb}` : `#${rgb}${a}`;
  }
  return value6(h);
}
function value6(h) { return `#${(h || 'ffffff').toLowerCase()}`; }

export function isColorValue(v) {
  return typeof v === 'string' && v.trim().startsWith('#');
}

export function lerpColor(a, b, f) {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return f >= 1 ? b : a;
  return formatColor({
    r: ca.r + (cb.r - ca.r) * f, g: ca.g + (cb.g - ca.g) * f, b: ca.b + (cb.b - ca.b) * f,
    a: ca.a + (cb.a - ca.a) * f,
  });
}

/** Interpolate any keyframe value (number, colour string, otherwise hold). */
export function interpolateValue(from, to, u, interp = 'hold', ease) {
  if (typeof from === 'number' && typeof to === 'number') return interpolate(from, to, u, interp, ease);
  if (isColorValue(from) || isColorValue(to)) {
    const f = easeFactor(u, interp === 'cubicValue' ? 'cubic' : interp, ease);
    return lerpColor(from, to, f);
  }
  return u >= 1 ? to : from;
}

/**
 * Sample a keyframe list at a (possibly fractional) frame.
 * Works on logical time order, not array order: keys written by the editor are sorted, but timelines
 * built by scripts/factories need not be (the reference Kiko "Bubble 4.y" track stores frames
 * [0, 91, 133, 120]). The bracketing pair is chosen by frame number, so both give the same curve.
 */
export function sampleKeyframes(keyframes, frame) {
  if (!keyframes || !keyframes.length) return undefined;
  let first = keyframes[0];
  let last = keyframes[0];
  for (let i = 1; i < keyframes.length; i += 1) {
    const k = keyframes[i];
    if (k.frame < first.frame) first = k;
    if (k.frame > last.frame) last = k;
  }
  if (frame <= first.frame) return first.value;
  if (frame >= last.frame) return last.value;
  let a = first;
  let b = last;
  for (const k of keyframes) {
    if (k.frame <= frame && k.frame > a.frame) a = k;
    else if (k.frame >= frame && k.frame < b.frame) b = k;
  }
  const span = b.frame - a.frame;
  if (span <= 0) return b.value;
  const u = (frame - a.frame) / span;
  return interpolateValue(a.value, b.value, u, a.interp || 'hold', a.ease);
}

export function sampleTrack(track, frame) {
  return sampleKeyframes(track?.keyframes, frame);
}

/** Sample every track of a timeline at `frame` -> { [objectId]: { [property]: value } }. */
export function sampleTimeline(timeline, frame) {
  const out = {};
  if (!timeline) return out;
  for (const tr of timeline.tracks || []) {
    const v = sampleKeyframes(tr.keyframes, frame);
    if (v === undefined) continue;
    if (!out[tr.objectId]) out[tr.objectId] = {};
    out[tr.objectId][tr.property] = v;
  }
  return out;
}

/** Apply the timeline's loop mode to a raw frame. oneShot clamps to [0, duration] (holds last frame). */
export function wrapTime(timeline, frame) {
  const d = Math.max(1, timeline?.duration || 1);
  const loop = timeline?.loop || 'oneShot';
  if (loop === 'loop') {
    // Rive wraps only once time passes the duration (runtime `if (time > duration) fmod`), so at exactly
    // `duration` the end pose is still shown. Verified against the CLI: a 60f loop at --advance=60 renders
    // the final key values, not frame 0 (rea/oracle/rig-1).
    if (frame === d) return d;
    const x = frame % d;
    return x < 0 ? x + d : x;
  }
  if (loop === 'pingPong') {
    const x = frame % (2 * d);
    const m = x < 0 ? x + 2 * d : x;
    return m <= d ? m : 2 * d - m;
  }
  return Math.max(0, Math.min(d, frame));
}

export function secondsAtFrame(timeline, frame) {
  return frame / (timeline?.fps || 60);
}
export function frameAtSeconds(timeline, seconds) {
  return seconds * (timeline?.fps || 60);
}

export function findTrack(timeline, objectId, property) {
  return (timeline?.tracks || []).find((t) => t.objectId === objectId && t.property === property) || null;
}

/** Insert or replace the key at `frame`. `opts`: { interp, ease }. Keeps the start-key interpolation rule intact. */
export function upsertKeyframe(timeline, objectId, property, frame, value, opts = {}) {
  let track = findTrack(timeline, objectId, property);
  if (!track) {
    track = { objectId, property, keyframes: [] };
    timeline.tracks = timeline.tracks || [];
    timeline.tracks.push(track);
  }
  const f = Math.round(frame);
  const existing = track.keyframes.find((k) => k.frame === f);
  if (existing) {
    existing.value = value;
    if (opts.interp) existing.interp = opts.interp;
    if (opts.ease) existing.ease = { ...opts.ease };
    if (opts.interp && opts.interp !== 'cubic' && opts.interp !== 'cubicValue' && opts.interp !== 'elastic') delete existing.ease;
    return existing;
  }
  // default: the previous key keeps its own interpolation unless told otherwise; new keys default to linear
  const prev = [...track.keyframes].reverse().find((k) => k.frame < f);
  const key = { frame: f, value };
  if (opts.interp) key.interp = opts.interp;
  else if (!prev) key.interp = 'linear';
  else key.interp = prev.interp === 'hold' ? 'hold' : prev.interp === 'linear' ? 'linear' : prev.interp;
  if (opts.ease) key.ease = { ...opts.ease };
  else if (prev && prev.ease && (key.interp === 'cubic' || key.interp === 'cubicValue' || key.interp === 'elastic')) key.ease = { ...prev.ease };
  track.keyframes.push(key);
  track.keyframes.sort((a, b) => a.frame - b.frame);
  return key;
}

export function removeKeyframeAt(timeline, objectId, property, frame) {
  const track = findTrack(timeline, objectId, property);
  if (!track) return false;
  const before = track.keyframes.length;
  track.keyframes = track.keyframes.filter((k) => k.frame !== Math.round(frame));
  if (!track.keyframes.length) timeline.tracks = timeline.tracks.filter((t) => t !== track);
  return track.keyframes.length !== before;
}

/** Change a key's interpolation (and ease). Applies to the segment starting at that key. */
export function setKeyframeInterp(timeline, objectId, property, frame, interp, ease) {
  const track = findTrack(timeline, objectId, property);
  const key = track?.keyframes.find((k) => k.frame === Math.round(frame));
  if (!key) return null;
  key.interp = interp;
  if (ease) key.ease = { ...ease };
  else if (interp !== 'cubic' && interp !== 'cubicValue' && interp !== 'elastic') delete key.ease;
  return key;
}

/** Move a key to a new frame; merges into an existing key at the destination. */
export function moveKeyframe(timeline, objectId, property, fromFrame, toFrame) {
  const track = findTrack(timeline, objectId, property);
  if (!track) return false;
  const key = track.keyframes.find((k) => k.frame === Math.round(fromFrame));
  if (!key) return false;
  const dest = Math.max(0, Math.round(toFrame));
  const clash = track.keyframes.find((k) => k !== key && k.frame === dest);
  if (clash) track.keyframes = track.keyframes.filter((k) => k !== key);
  else key.frame = dest;
  track.keyframes.sort((a, b) => a.frame - b.frame);
  return true;
}

/** Ensure every pose in a blend set keys the same properties (docs/easing.md "Key every blended property"). */
export function keyedProperties(timeline) {
  const seen = new Map();
  for (const tr of timeline?.tracks || []) {
    if (!seen.has(tr.objectId)) seen.set(tr.objectId, new Set());
    seen.get(tr.objectId).add(tr.property);
  }
  return seen;
}

export { clamp01 };
