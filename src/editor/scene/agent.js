// Motion Agent engine (M5): a local, deterministic motion designer.
//
// It is NOT a neural network and it does NOT call any external AI service. A prompt is matched
// against a keyword list and a small set of hand-designed motion presets; each preset writes real
// keyframes (x / y / rotation / scaleX / scaleY / opacity) relative to each target layer's rest
// pose, in the same track/key format the Timeline, the runtime and the RML exporter already use.
// The result is a plain plan object; the editor store's `agentApply(plan)` writes it into an
// animation as a single undo step.
//
// Pure ES module (no DOM, no window): unit-tested in Node by rea/tests/agent.test.mjs.
import { interpolateValue } from './timeline.js';

const DEG = Math.PI / 180;

// Cubic easing presets (docs/easing.md "Familiar equivalents"), stored like the editor's own keys.
export const AGENT_EASES = {
  inOut: { x1: 0.42, y1: 0, x2: 0.58, y2: 1 },
  out: { x1: 0, y1: 0, x2: 0.58, y2: 1 },
  in: { x1: 0.42, y1: 0, x2: 1, y2: 1 },
  soft: { x1: 0.37, y1: 0, x2: 0.63, y2: 1 },
};

/** Normalise a prompt: lowercase, collapse whitespace. */
export const normPrompt = (p) => String(p || '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Presets. Each preset declares its keywords (prompt matching), loop mode, a per-target stagger
 * (fraction of the duration added per target index, cyclic presets only), default duration in
 * seconds and a `tracks(ctx)` function returning `{ property, keys }` where `keys` are built with
 * the helpers below: `cyc` for periodic patterns (auto-closed and wrapped per target) and `lin`
 * for one-shot patterns.
 *
 * ctx = { b: rest values of the target, u: artboard unit (min(w,h)/100), t: intensity (0.5..1.8),
 *         frames: duration in frames, sec: duration in seconds, c: cubic easing table }
 */
export const AGENT_PRESETS = [
  {
    id: 'float', label: 'Float', hint: 'Weightless hover with a soft drift', loop: 'loop', stagger: 0.07, seconds: 2.5,
    keywords: ['float', 'hover', 'levitate', 'weightless', 'drift', 'fly', 'glide', 'floating'],
    tracks: ({ b, u, t, c }) => [
      { property: 'y', keys: c.cyc([[0, b.y], [0.5, b.y - 14 * u * t]], 'inOut') },
      { property: 'rotation', keys: c.cyc([[0, b.rotation], [0.25, b.rotation + 2.4 * DEG * t], [0.5, b.rotation], [0.75, b.rotation - 2.4 * DEG * t]], 'inOut') },
      { property: 'scaleX', keys: c.cyc([[0, b.scaleX], [0.5, b.scaleX * (1 + 0.035 * t)]], 'inOut') },
      { property: 'scaleY', keys: c.cyc([[0, b.scaleY], [0.5, b.scaleY * (1 + 0.035 * t)]], 'inOut') },
    ],
  },
  {
    id: 'pulse', label: 'Pulse', hint: 'Quick heartbeat scale, twice per cycle', loop: 'loop', stagger: 0.04, seconds: 1.6,
    keywords: ['pulse', 'beat', 'heartbeat', 'throb', 'glow', 'ping'],
    tracks: ({ b, t, c }) => {
      const s = 0.14 * t;
      return [
        { property: 'scaleX', keys: c.cyc([[0, b.scaleX], [0.25, b.scaleX * (1 + s)], [0.5, b.scaleX], [0.75, b.scaleX * (1 + s * 0.45)]], 'inOut') },
        { property: 'scaleY', keys: c.cyc([[0, b.scaleY], [0.25, b.scaleY * (1 + s)], [0.5, b.scaleY], [0.75, b.scaleY * (1 + s * 0.45)]], 'inOut') },
      ];
    },
  },
  {
    id: 'breathe', label: 'Breathe', hint: 'Calm, slow inhale and exhale', loop: 'loop', stagger: 0.05, seconds: 3.2,
    keywords: ['breathe', 'breath', 'breathing', 'inhale', 'exhale', 'calm', 'relax', 'sleep'],
    tracks: ({ b, u, t, c }) => [
      { property: 'scaleY', keys: c.cyc([[0, b.scaleY], [0.5, b.scaleY * (1 + 0.07 * t)]], 'soft') },
      { property: 'scaleX', keys: c.cyc([[0, b.scaleX], [0.5, b.scaleX * (1 + 0.025 * t)]], 'soft') },
      { property: 'y', keys: c.cyc([[0, b.y], [0.5, b.y - 3 * u * t]], 'soft') },
    ],
  },
  {
    id: 'sway', label: 'Sway', hint: 'Gentle side-to-side rocking', loop: 'loop', stagger: 0.1, seconds: 2.4,
    keywords: ['sway', 'swing', 'rock', 'tilt', 'wiggle', 'pendulum'],
    tracks: ({ b, u, t, c }) => [
      { property: 'rotation', keys: c.cyc([[0, b.rotation], [0.25, b.rotation + 5.7 * DEG * t], [0.5, b.rotation], [0.75, b.rotation - 5.7 * DEG * t]], 'inOut') },
      { property: 'x', keys: c.cyc([[0, b.x], [0.25, b.x + 5 * u * t], [0.5, b.x], [0.75, b.x - 5 * u * t]], 'inOut') },
    ],
  },
  {
    id: 'spin', label: 'Spin', hint: 'One steady full turn per cycle', loop: 'loop', stagger: 0, seconds: 2,
    keywords: ['spin', 'rotate', 'turn', 'twirl', 'whirl', 'roll'],
    tracks: ({ b, c }) => [
      { property: 'rotation', keys: c.cyc([[0, b.rotation], [1, b.rotation + 360 * DEG]], 'linear') },
    ],
  },
  {
    id: 'bounce', label: 'Bounce', hint: 'Jump, fall, squash and a smaller second hop', loop: 'loop', stagger: 0, seconds: 1.4,
    keywords: ['bounce', 'bouncy', 'jump', 'hop', 'spring', 'boing', 'jumpy'],
    tracks: ({ b, u, t, frames, c }) => {
      const h = 22 * u * t;
      return [
        { property: 'y', keys: c.lin(frames, [[0, b.y, 'out'], [0.30, b.y - h, 'in'], [0.60, b.y, 'out'], [0.78, b.y - h * 0.35, 'in'], [1, b.y]]) },
        { property: 'scaleX', keys: c.lin(frames, [[0, b.scaleX, 'inOut'], [0.52, b.scaleX, 'inOut'], [0.60, b.scaleX * (1 + 0.08 * t), 'inOut'], [0.68, b.scaleX * (1 - 0.04 * t), 'inOut'], [0.84, b.scaleX, 'inOut'], [1, b.scaleX]]) },
        { property: 'scaleY', keys: c.lin(frames, [[0, b.scaleY, 'inOut'], [0.52, b.scaleY, 'inOut'], [0.60, b.scaleY * (1 - 0.10 * t), 'inOut'], [0.68, b.scaleY * (1 + 0.05 * t), 'inOut'], [0.84, b.scaleY, 'inOut'], [1, b.scaleY]]) },
      ];
    },
  },
  {
    id: 'shake', label: 'Shake', hint: 'Fast nervous jitter with a small counter-rotation', loop: 'loop', stagger: 0.03, seconds: 0.8,
    keywords: ['shake', 'shaky', 'shiver', 'jitter', 'rattle', 'vibrate', 'tremble', 'nervous'],
    tracks: ({ b, u, t, c }) => {
      const a = 5 * u * t; const r = 1.2 * DEG * t;
      const xs = [0, 1, -1, 0.65, -0.65, 0.35, -0.35, 0];
      const rs = [0, -1, 1, -0.65, 0.65, -0.35, 0.35, 0];
      return [
        { property: 'x', keys: c.cyc(xs.map((v, i) => [i / 8, b.x + a * v]), 'linear') },
        { property: 'rotation', keys: c.cyc(rs.map((v, i) => [i / 8, b.rotation + r * v]), 'linear') },
      ];
    },
  },
  {
    id: 'fade', label: 'Fade in', hint: 'Fade up from transparent while settling into place', loop: 'oneShot', stagger: 0, seconds: 1.2,
    keywords: ['fade', 'fadein', 'appear', 'reveal', 'intro', 'enter', 'emerge', 'show'],
    tracks: ({ b, u, t, c }) => [
      { property: 'opacity', keys: c.lin(c.frames, [[0, 0, 'out'], [0.35, b.opacity, 'out'], [1, b.opacity]]) },
      { property: 'y', keys: c.lin(c.frames, [[0, b.y + 10 * u * t, 'out'], [0.45, b.y], [1, b.y]]) },
      { property: 'scaleX', keys: c.lin(c.frames, [[0, b.scaleX * 0.92, 'out'], [0.45, b.scaleX], [1, b.scaleX]]) },
      { property: 'scaleY', keys: c.lin(c.frames, [[0, b.scaleY * 0.92, 'out'], [0.45, b.scaleY], [1, b.scaleY]]) },
    ],
  },
  {
    id: 'wave', label: 'Wave', hint: 'A ripple of rotation and bob that travels across layers', loop: 'loop', stagger: 0.12, seconds: 2,
    keywords: ['wave', 'wavy', 'ripple', 'flag', 'flutter', 'wavey'],
    tracks: ({ b, u, t, c }) => [
      { property: 'rotation', keys: c.cyc([[0, b.rotation], [0.25, b.rotation + 8 * DEG * t], [0.5, b.rotation], [0.75, b.rotation - 8 * DEG * t]], 'inOut') },
      { property: 'y', keys: c.cyc([[0, b.y], [0.25, b.y - 5 * u * t], [0.5, b.y], [0.75, b.y + 5 * u * t]], 'inOut') },
    ],
  },
];

export const AGENT_PRESET_IDS = AGENT_PRESETS.map((p) => p.id);
export const DEFAULT_DURATION = 2;      // seconds
export const DEFAULT_INTENSITY = 1;
export const AGENT_FPS = 60;

const byId = (id) => AGENT_PRESETS.find((p) => p.id === id) || null;

/**
 * Pick a preset from a prompt. Returns `{ preset, matched }`: when a keyword appears in the prompt
 * the matching preset wins, otherwise the fallback (selected preset or the default).
 * A few pacing words adjust the result deterministically:
 *   slow/sluggish/gentle -> x1.6 seconds and x0.8 intensity; fast/quick/rapid -> x0.6 seconds
 *   big/strong/wild/energetic -> x1.3 intensity; subtle/slight/soft -> x0.7 intensity
 *   loop/repeat/forever -> loop, once/one shot/one-shot -> oneShot
 */
export function pickAgentPreset(prompt, fallback = 'float') {
  const text = normPrompt(prompt);
  let found = null;
  let keyword = null;
  for (const p of AGENT_PRESETS) {
    for (const k of p.keywords) {
      // whole-word match so "display" does not trigger "play" style false positives
      if (new RegExp(`(^|[^a-z])${k}([^a-z]|$)`).test(text)) { found = p; keyword = k; break; }
    }
    if (found) break;
  }
  if (!found) found = byId(fallback) || AGENT_PRESETS[0];
  const mods = { seconds: 1, intensity: 1, loop: null };
  const has = (re) => re.test(text);
  if (has(/(^|[^a-z])(slow|slowly|sluggish|gentle|gently)([^a-z]|$)/)) { mods.seconds *= 1.6; mods.intensity *= 0.8; }
  if (has(/(^|[^a-z])(fast|quick|quickly|rapid|rapidly|snappy)([^a-z]|$)/)) mods.seconds *= 0.6;
  if (has(/(^|[^a-z])(big|strong|strongly|wild|energetic|huge|large)([^a-z]|$)/)) mods.intensity *= 1.3;
  if (has(/(^|[^a-z])(subtle|slightly|slight|soft|softly|tiny)([^a-z]|$)/)) mods.intensity *= 0.7;
  if (has(/(^|[^a-z])(loop|looping|repeat|forever|endless)([^a-z]|$)/)) mods.loop = 'loop';
  if (has(/(^|[^a-z])(once|one shot|one-shot|single)([^a-z]|$)/)) mods.loop = 'oneShot';
  return { preset: found, matched: !!keyword, keyword, mods };
}

/**
 * Rest values of a layer node (what the animation is authored against). Missing values fall back to
 * the scene defaults: position 0, rotation 0, scale 1, opacity 1.
 */
export function restOf(node) {
  return {
    x: Number.isFinite(node?.x) ? node.x : 0,
    y: Number.isFinite(node?.y) ? node.y : 0,
    rotation: Number.isFinite(node?.rotation) ? node.rotation : 0,
    scaleX: Number.isFinite(node?.scaleX) ? node.scaleX : 1,
    scaleY: Number.isFinite(node?.scaleY) ? node.scaleY : 1,
    opacity: Number.isFinite(node?.opacity) ? node.opacity : 1,
  };
}

/** Sample a pattern key list (frames in pattern space, possibly fractional) at frame f. */
function samplePattern(keys, f) {
  if (f <= keys[0].frame) return keys[0].value;
  const last = keys[keys.length - 1];
  if (f >= last.frame) return last.value;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const a = keys[i]; const b = keys[i + 1];
    if (f >= a.frame && f <= b.frame) {
      const span = b.frame - a.frame;
      const u = span <= 0 ? 1 : (f - a.frame) / span;
      return interpolateValue(a.value, b.value, u, a.interp || 'linear', a.ease);
    }
  }
  return last.value;
}

function segmentAt(keys, f) {
  let hit = keys[0];
  for (const k of keys) if (k.frame <= f) hit = k;
  return hit;
}

/**
 * Build a periodic track from a pattern of `[phase, value, easeName?]` points in 0..1, shift it by
 * `shiftFrames` (the per-target stagger, wrapped around the duration) and close it so frame 0 and
 * frame `frames` carry the same value. That makes loop playback seamless for every target, even
 * when the shift moves a key past the end of the timeline.
 */
function cyclic(frames, shiftFrames, points, easeTable, defaultEase = 'inOut', interp = 'cubic') {
  const mk = (frame, value, ease) => (interp === 'linear'
    ? { frame, value, interp: 'linear' }
    : { frame, value, interp: 'cubic', ease: { ...(easeTable[ease || defaultEase] || easeTable.inOut) } });
  const pts = points.filter((p) => p[0] >= 0 && p[0] < 1);
  const pat = pts.map(([p, value, ease]) => mk(p * frames, value, ease));
  // the pattern's closing key (phase 1): equal to the first value for periodic motion, or the end
  // value for a pattern that travels (spin: +360 degrees). It is never shifted; it closes the track.
  const lastPt = points[points.length - 1];
  const closing = lastPt && Math.abs(lastPt[0] - 1) < 1e-9 ? lastPt[1] : pat[0].value;
  pat.push({ frame: frames, value: closing, interp: 'linear' });
  const shift = ((Math.round(shiftFrames) % frames) + frames) % frames;
  const out = [];
  if (shift !== 0) {
    // cut point: frame 0 corresponds to pattern phase (frames - shift)
    const cf = frames - shift;
    const seg = segmentAt(pat, cf);
    out.push({ frame: 0, value: samplePattern(pat, cf), interp: 'linear', ...(seg.interp === 'cubic' && seg.ease ? { interp: 'cubic', ease: { ...seg.ease } } : {}) });
  }
  for (const k of pat) {
    if (k.frame >= frames) continue; // closing key handled below
    const f = (Math.round(k.frame) + shift) % frames;
    if (out.some((o) => o.frame === f)) continue; // rounding collision: the key already placed keeps its slot
    out.push({ ...k, frame: f, ...(k.ease ? { ease: { ...k.ease } } : {}) });
  }
  out.sort((a, b) => a.frame - b.frame);
  const firstValue = out[0].frame === 0 ? out[0].value : samplePattern(pat, frames - shift);
  out.push({ frame: frames, value: shift === 0 ? closing : firstValue, interp: 'linear' });
  return out;
}

/**
 * Build a one-shot track from `[phase, value, easeName?]` points (phases in 0..1, ascending).
 * Intermediate keys use `cubic` with the named ease carried by that key (it shapes the segment to
 * the next key); the last key is linear.
 */
function linearPattern(frames, points, easeTable, interp = 'cubic') {
  const out = [];
  for (let i = 0; i < points.length; i += 1) {
    const [p, value, ease] = points[i];
    const k = { frame: Math.round(p * frames), value };
    if (i === points.length - 1 || interp === 'linear') k.interp = 'linear';
    else { k.interp = interp; k.ease = { ...(easeTable[ease || 'inOut'] || easeTable.inOut) }; }
    out.push(k);
  }
  out.sort((a, b) => a.frame - b.frame);
  return out;
}

/**
 * Plan an agent motion.
 *
 *   planAgentMotion({ doc, targets, preset = 'float', prompt = '', intensity = 1, duration = 2,
 *                     fps = 60, loop, animationName })
 *
 * `targets`: array of node ids or node objects (layer nodes with x/y/rotation/scaleX/scaleY/opacity).
 * `preset` is the fallback when the prompt names no preset; `duration` is in seconds.
 * Returns a plan: { preset, presetLabel, prompt, matched, keyword, intensity, duration (frames), fps,
 *   seconds, loop, animationName, targets: [ids], tracks: [{ objectId, property, keyframes }],
 *   trackCount, keyCount, summary }.
 */
export function planAgentMotion(opts = {}) {
  const doc = opts.doc || {};
  const artboard = doc.artboard || { width: 500, height: 500 };
  const width = Number.isFinite(artboard.width) ? artboard.width : 500;
  const height = Number.isFinite(artboard.height) ? artboard.height : 500;
  const u = Math.min(width, height) / 100;
  const fps = Math.max(1, Math.round(opts.fps || AGENT_FPS));
  const notes = [];
  const pick = pickAgentPreset(opts.prompt || '', opts.preset || 'float');
  const spec = pick.preset;
  if (pick.matched) notes.push(`prompt matched "${pick.keyword}" -> ${spec.label}`);
  else if (opts.prompt && opts.prompt.trim()) notes.push(`no preset keyword in the prompt, using ${spec.label}`);

  let seconds = opts.duration != null && opts.duration !== '' ? Number(opts.duration) : spec.seconds;
  if (!Number.isFinite(seconds)) seconds = spec.seconds;
  seconds *= pick.mods.seconds;
  seconds = Math.max(0.25, Math.min(8, seconds));
  let intensity = opts.intensity != null && opts.intensity !== '' ? Number(opts.intensity) : DEFAULT_INTENSITY;
  if (!Number.isFinite(intensity)) intensity = DEFAULT_INTENSITY;
  intensity = Math.max(0.2, Math.min(2.5, intensity * pick.mods.intensity));
  const frames = Math.max(1, Math.round(seconds * fps));
  let loop = opts.loop || pick.mods.loop || spec.loop;
  if (spec.loop === 'oneShot' && loop !== 'oneShot') { loop = 'oneShot'; notes.push(`${spec.label} is a one-shot entrance`); }

  const list = [];
  for (const t of opts.targets || []) {
    const node = typeof t === 'string' ? (doc.nodes || {})[t] : t;
    if (!node || !node.id || node.type === 'bone') continue; // bones drive skins; they are not animated by presets
    if (!list.some((n) => n.id === node.id)) list.push(node);
  }
  if (!list.length) notes.push('no target layers');

  const tracks = [];
  list.forEach((node, index) => {
    const b = restOf(node);
    const shift = spec.stagger ? Math.round(index * spec.stagger * frames) : 0;
    const c = {
      frames,
      cyc: (points, ease) => cyclic(frames, shift, points, AGENT_EASES, ease, ease === 'linear' ? 'linear' : 'cubic'),
      lin: (f, points) => linearPattern(f, points, AGENT_EASES),
    };
    for (const tr of spec.tracks({ b, u, t: intensity, frames, sec: frames / fps, c })) {
      // drop tracks that would not move at all (e.g. a fade of an invisible layer)
      if (!tr.keys.some((k) => Math.abs(k.value - tr.keys[0].value) > 1e-9)) continue;
      tracks.push({ objectId: node.id, property: tr.property, keyframes: tr.keys });
    }
  });

  const keyCount = tracks.reduce((n, t) => n + t.keyframes.length, 0);
  const label = opts.animationName || spec.label;
  const plan = {
    kind: 'agent-motion', preset: spec.id, presetLabel: spec.label, prompt: String(opts.prompt || ''),
    matched: pick.matched, keyword: pick.keyword || null, intensity: Math.round(intensity * 1000) / 1000,
    duration: frames, fps, seconds: Math.round((frames / fps) * 1000) / 1000, loop,
    animationName: label, targets: list.map((n) => n.id), tracks, trackCount: tracks.length, keyCount,
    notes,
  };
  plan.summary = tracks.length
    ? `${spec.label}: ${list.length} layer${list.length === 1 ? '' : 's'}, ${tracks.length} track${tracks.length === 1 ? '' : 's'}, ${keyCount} keys, ${plan.seconds} s, ${loop}`
    : `${spec.label}: nothing to animate (${notes.join('; ')})`;
  return plan;
}

/**
 * Choose default targets when the selection is empty: the root layers of the artboard, leaving out
 * backdrop-sized layers (world bounds covering at least 85% of the artboard width or height, such
 * as a full-artboard sky or floor). Returns node ids. `bounds(id)` must return world bounds or null.
 */
export function agentDefaultTargets(doc, bounds) {
  const artboard = doc.artboard || {};
  const aw = Number(artboard.width) || 500; const ah = Number(artboard.height) || 500;
  const roots = (artboard.children || []).map((id) => (doc.nodes || {})[id]).filter((n) => n && n.type !== 'bone' && !n.locked);
  const small = roots.filter((n) => {
    const b = bounds ? bounds(n.id) : null;
    if (!b) return true;
    return !(b.w >= aw * 0.85 && b.h >= ah * 0.85) && !(b.w >= aw * 0.92) && !(b.h >= ah * 0.92);
  });
  const chosen = small.length ? small : roots;
  return chosen.map((n) => n.id);
}
