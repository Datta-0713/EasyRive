// Scene v2 sandbox: builds a "kitchen sink" document with the v2 factories, renders it through
// createStageView and wires the basic stage interactions (select, node edit, zoom, pan, scrub, play).
// This is a development harness for the new scene core, not the editor UI.
import {
  createDocument, createShape, createGroup, createText, createBone, createClip, addNode,
  createAnimation, upsertKeyframe, wrapTime, EASE_PRESETS, newId,
} from '/src/editor/scene/index.js';
import { createStageView } from '/src/editor/scene-view.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const canvas = $('canvas');

// ---------------------------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------------------------
const doc = createDocument({ name: 'Sandbox', width: 800, height: 600, fill: '#101018' });

// --- Backdrop: full-artboard gradient ---
const backdrop = createShape('rect', 400, 300, 800, 600, {
  name: 'Backdrop', noFill: false,
  gradient: { type: 'linear', startX: 0, startY: -300, endX: 0, endY: 300, stops: [
    { position: 0, color: '#1a1d3d' }, { position: 0.55, color: '#3b1f52' }, { position: 1, color: '#6b2a4a' },
  ] },
});

// --- Sun: radial gradient with fading outer stop ---
const sun = createShape('ellipse', 655, 118, 130, 130, {
  name: 'Sun',
  gradient: { type: 'radial', startX: 0, startY: 0, endX: 54, endY: 0, stops: [
    { position: 0, color: '#ffe08a' }, { position: 0.52, color: '#ff8a4c' }, { position: 1, color: '#ff5f8f00' },
  ] },
});

// --- Wave: points path with mirrored + asymmetric cubic vertices, round-capped stroke ---
const wave = createShape('points', 0, 0, 0, 0, {
  name: 'Wave', noFill: true, stroke: '#43e0c8', strokeWidth: 6, cap: 'round', join: 'round', closed: false,
  vertices: [
    { type: 'straight', x: 64, y: 548 },
    { type: 'mirrored', x: 230, y: 492, rotation: -0.6, distance: 46 },
    { type: 'asymmetric', x: 420, y: 548, rotation: 2.2, inDistance: 30, outDistance: 42 },
    { type: 'straight', x: 600, y: 505 },
  ],
});

// --- Hexagon: polygon with rounded corners + dashed stroke ---
const hex = createShape('polygon', 118, 402, 128, 128, {
  name: 'Hexagon', color: '#6c5ce7', stroke: '#a29bfe', strokeWidth: 3, join: 'round',
  dash: { offset: 0, dashes: [{ length: 14 }, { length: 8 }] },
  geometry: { points: 6, cornerRadius: 10 },
});

// --- Star: rounded star, gradient fill + trimmed stroke (draw-on) ---
const star = createShape('star', 158, 152, 146, 146, {
  name: 'Star', stroke: '#ffffff', strokeWidth: 5, cap: 'round', join: 'round',
  gradient: { type: 'linear', startX: -70, startY: 0, endX: 70, endY: 0, stops: [
    { position: 0, color: '#43e0c8' }, { position: 1, color: '#2f8bff' },
  ] },
  geometry: { points: 5, innerRadius: 0.46, cornerRadius: 5 },
});
star.paints[1].trim = { start: 0, end: 1, offset: 0, mode: 'sequential' };

// --- Card: group with a clipped, rotating gradient rectangle + visible mask outline ---
const card = createGroup('Card', { x: 655, y: 430, opacity: 0.95 });
const cardRect = createShape('rect', 0, 0, 190, 150, {
  name: 'Card fill', rotation: 0.2,
  gradient: { type: 'linear', startX: -95, startY: -75, endX: 95, endY: 75, stops: [
    { position: 0, color: '#12c2e9' }, { position: 0.5, color: '#c471ed' }, { position: 1, color: '#f64f59' },
  ] },
});
const mask = createShape('ellipse', 0, 0, 156, 112, { name: 'Mask', noFill: true, stroke: '#ffffff', strokeWidth: 2 });
// (children are attached below, once the group itself is in the document)

// --- Rounded rect: the animated hero shape (selection target) ---
const rr = createShape('rect', 300, 310, 230, 140, {
  name: 'Rounded rect', stroke: '#ffffff', strokeWidth: 3, join: 'round',
  gradient: { type: 'linear', startX: 0, startY: -70, endX: 0, endY: 70, stops: [
    { position: 0, color: '#ff5f8f' }, { position: 1, color: '#ffb86b' },
  ] },
  geometry: { cornerRadius: 28 },
});

// --- Text ---
const title = createText(400, 56, 'Scene v2', { name: 'Title', fontSize: 36, fontWeight: 800 });

// --- Bone (rig overlay demo) ---
const bone = createBone(706, 560, 90, -0.5, { name: 'Bone' });

// artboard children are front-to-back; add back-to-front with index 0
for (const n of [backdrop, sun, wave, hex, star, card, rr, title, bone]) addNode(doc, n, null, 0);
// card children, back-to-front (index 0 = front): clip first so it sits in front, then mask, then the clipped fill
addNode(doc, cardRect, card.id, 0);
addNode(doc, mask, card.id, 0);
addNode(doc, createClip(mask.id, { name: 'Clip' }), card.id, 0);

// ---------------------------------------------------------------------------------------------
// Animations
// ---------------------------------------------------------------------------------------------
const show = doc.animations[0];
show.name = 'Showcase'; show.duration = 120; show.fps = 60; show.loop = 'loop';
const io = EASE_PRESETS.easeInOut;
upsertKeyframe(show, rr.id, 'x', 0, 300, { interp: 'cubic', ease: io });
upsertKeyframe(show, rr.id, 'x', 60, 530, { interp: 'cubic', ease: io });
upsertKeyframe(show, rr.id, 'x', 120, 300, { interp: 'linear' });
upsertKeyframe(show, rr.id, 'y', 0, 310, { interp: 'cubic', ease: io });
upsertKeyframe(show, rr.id, 'y', 60, 262, { interp: 'cubic', ease: io });
upsertKeyframe(show, rr.id, 'y', 120, 310, { interp: 'linear' });
upsertKeyframe(show, rr.id, 'rotation', 0, 0, { interp: 'cubic', ease: io });
upsertKeyframe(show, rr.id, 'rotation', 60, 0.14, { interp: 'cubic', ease: io });
upsertKeyframe(show, rr.id, 'rotation', 120, 0, { interp: 'linear' });
const rrStop0 = rr.paints[0].source.stops[0].id;
upsertKeyframe(show, rrStop0, 'colorValue', 0, '#ff5f8f', { interp: 'linear' });
upsertKeyframe(show, rrStop0, 'colorValue', 60, '#ffd93d', { interp: 'linear' });
upsertKeyframe(show, rrStop0, 'colorValue', 120, '#ff5f8f', { interp: 'linear' });
upsertKeyframe(show, star.id, 'rotation', 0, 0, { interp: 'linear' });
upsertKeyframe(show, star.id, 'rotation', 120, Math.PI * 2, { interp: 'linear' });
const starTrim = star.paints[1].trim.id;
upsertKeyframe(show, starTrim, 'end', 0, 0, { interp: 'cubic', ease: EASE_PRESETS.easeOut });
upsertKeyframe(show, starTrim, 'end', 48, 1, { interp: 'linear' });
upsertKeyframe(show, sun.id, 'y', 0, 118, { interp: 'cubic', ease: io });
upsertKeyframe(show, sun.id, 'y', 30, 92, { interp: 'cubic', ease: io });
upsertKeyframe(show, sun.id, 'y', 60, 118, { interp: 'cubic', ease: io });
upsertKeyframe(show, sun.id, 'y', 90, 92, { interp: 'cubic', ease: io });
upsertKeyframe(show, sun.id, 'y', 120, 118, { interp: 'linear' });
upsertKeyframe(show, cardRect.id, 'rotation', 0, 0.2, { interp: 'linear' });
upsertKeyframe(show, cardRect.id, 'rotation', 120, 0.8, { interp: 'linear' });

const pop = createAnimation('Pop', 48, { loop: 'oneShot' });
const elastic = { amplitude: 1, period: 0.45, easingValue: 'easeOut' };
upsertKeyframe(pop, rr.id, 'scaleX', 0, 0.55, { interp: 'elastic', ease: elastic });
upsertKeyframe(pop, rr.id, 'scaleX', 48, 1, { interp: 'linear' });
upsertKeyframe(pop, rr.id, 'scaleY', 0, 0.55, { interp: 'elastic', ease: elastic });
upsertKeyframe(pop, rr.id, 'scaleY', 48, 1, { interp: 'linear' });
doc.animations.push(pop);

// ---------------------------------------------------------------------------------------------
// Stage + UI state
// ---------------------------------------------------------------------------------------------
const view = createStageView(canvas, { doc });
const state = {
  animId: params.get('anim') === 'pop' ? pop.id : show.id,
  frame: params.has('frame') ? Number(params.get('frame')) : 36,
  playing: params.get('play') === '1',
  mode: params.get('mode') || 'design',
  // `sel` is a node name (ids are generated at runtime): ?sel=Star
  selectedId: (Object.values(doc.nodes).find((n) => n.name === (params.get('sel') || 'Rounded rect')) || rr).id,
  overlays: params.get('overlays') !== '0',
  bones: params.get('bones') === '1',
  panning: false, spaceDown: false,
};

const animSel = $('anim');
for (const a of doc.animations) {
  const o = document.createElement('option');
  o.value = a.id; o.textContent = `${a.name} · ${a.duration}f`;
  animSel.appendChild(o);
}
animSel.value = state.animId;
$('mode').value = state.mode;
$('overlays').checked = state.overlays;
$('bones').checked = state.bones;

function currentAnim() { return doc.animations.find((a) => a.id === state.animId) || doc.animations[0]; }

function draw() {
  const tl = currentAnim();
  const wrapped = wrapTime(tl, state.frame);
  view.render({
    animationId: tl.id, frame: wrapped,
    selectedId: state.selectedId, mode: state.mode,
    showOverlays: state.overlays, drawBones: state.bones,
    title: 'Artboard 1', active: true,
  });
  $('zoom').textContent = `${Math.round(view.getView().zoom * 100)}%`;
  const sel = state.selectedId && doc.nodes[state.selectedId];
  $('selected').textContent = sel ? sel.name : '–';
  $('hitstack').textContent = state.hitNames && state.hitNames.length ? `stack: ${state.hitNames.join(' › ')}` : '';
  $('scrub').max = String(tl.duration);
  $('scrub').value = String(state.frame);
  $('frameLabel').textContent = `f ${wrapped.toFixed(wrapped % 1 ? 1 : 0)}`;
  $('play').textContent = state.playing ? 'Pause' : 'Play';
  $('play').classList.toggle('on', state.playing);
}

// --- playback loop ---
let lastT = 0;
function tick(t) {
  const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0;
  lastT = t;
  if (state.playing) {
    const tl = currentAnim();
    state.frame += dt * (tl.fps || 60);
    if (tl.loop === 'oneShot' && state.frame >= tl.duration) { state.frame = tl.duration; state.playing = false; }
    draw();
  }
  requestAnimationFrame(tick);
}

// --- events ---
function canvasPoint(ev) {
  const r = canvas.getBoundingClientRect();
  return { x: ev.clientX - r.left, y: ev.clientY - r.top };
}

canvas.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  const p = canvasPoint(ev);
  view.zoomAt(p.x, p.y, Math.exp(-ev.deltaY * 0.0015));
  draw();
}, { passive: false });

canvas.addEventListener('pointerdown', (ev) => {
  canvas.focus();
  const p = canvasPoint(ev);
  if (ev.button === 1 || (ev.button === 0 && state.spaceDown)) {
    state.panning = { x: p.x, y: p.y, vx: view.getView().x, vy: view.getView().y };
    canvas.setPointerCapture(ev.pointerId);
    ev.preventDefault();
    return;
  }
  if (ev.button !== 0) return;
  const a = view.toArtboard(p.x, p.y);
  const tl = currentAnim();
  const rc = view.rc;
  const opts = { rc };
  const stack = view.hitAll(a.x, a.y, opts);
  state.hitNames = stack.map((id) => doc.nodes[id]?.name || id);
  if (ev.shiftKey && stack.length) {
    const i = stack.indexOf(state.selectedId);
    state.selectedId = stack[(i + 1) % stack.length];
  } else {
    state.selectedId = view.hit(a.x, a.y, opts);
  }
  if (!state.selectedId) state.hitNames = [];
  void tl;
  draw();
});

canvas.addEventListener('pointermove', (ev) => {
  const r = canvas.getBoundingClientRect();
  const p = { x: ev.clientX - r.left, y: ev.clientY - r.top };
  if (state.panning) {
    view.setView({ x: state.panning.vx + (p.x - state.panning.x), y: state.panning.vy + (p.y - state.panning.y) });
    draw();
    return;
  }
  const a = view.toArtboard(p.x, p.y);
  $('cursor').textContent = `${Math.round(a.x)}, ${Math.round(a.y)}`;
});

const endPan = () => { state.panning = false; };
canvas.addEventListener('pointerup', endPan);
canvas.addEventListener('pointercancel', endPan);

canvas.addEventListener('dblclick', (ev) => {
  const p = canvasPoint(ev);
  const a = view.toArtboard(p.x, p.y);
  if (!view.hit(a.x, a.y)) { view.fit(); draw(); }
});

const SHAPE_KEYS = [rr, star, hex, wave, sun, card, cardRect, title, bone];
function setMode(mode) { state.mode = mode; $('mode').value = mode; }
window.addEventListener('keydown', (ev) => {
  if (ev.code === 'Space' && ev.target === canvas) { state.spaceDown = true; ev.preventDefault(); }
  const k = ev.key.toLowerCase();
  if (k === 'f') { view.fit(); draw(); return; }
  if (k === 'n' && ev.target === canvas) { setMode(state.mode === 'node' ? 'design' : 'node'); draw(); return; }
  if (k === 'b' && ev.target === canvas) { state.bones = !state.bones; $('bones').checked = state.bones; draw(); return; }
  if (k === 'o' && ev.target === canvas) { state.overlays = !state.overlays; $('overlays').checked = state.overlays; draw(); return; }
  if (k === 'p' && ev.target === canvas) { $('play').click(); return; }
  if (/^[1-9]$/.test(k) && ev.target === canvas) { state.selectedId = SHAPE_KEYS[Number(k) - 1].id; draw(); return; }
  if (ev.key === 'Shift') { setMode(state.mode === 'node' ? 'design' : 'node'); draw(); }
});
window.addEventListener('keyup', (ev) => {
  if (ev.code === 'Space') state.spaceDown = false;
});

animSel.addEventListener('change', () => { state.animId = animSel.value; state.frame = 0; state.playing = false; draw(); });
$('play').addEventListener('click', () => {
  const tl = currentAnim();
  if (!state.playing && tl.loop === 'oneShot' && state.frame >= tl.duration) state.frame = 0;
  if (!state.playing && tl.loop === 'loop' && state.frame >= tl.duration) state.frame = 0;
  state.playing = !state.playing; lastT = 0; draw();
});
$('scrub').addEventListener('input', () => { state.playing = false; state.frame = Number($('scrub').value); draw(); });
$('mode').addEventListener('change', () => { state.mode = $('mode').value; draw(); });
$('overlays').addEventListener('change', () => { state.overlays = $('overlays').checked; draw(); });
$('bones').addEventListener('change', () => { state.bones = $('bones').checked; draw(); });
$('fit').addEventListener('click', () => { view.fit(); draw(); });
new ResizeObserver(() => draw()).observe(canvas);

// expose for debugging / checks
window.__sandbox = { doc, view, state, draw, shapes: { backdrop, sun, wave, hex, star, card, cardRect, mask, rr, title, bone }, anims: { show, pop } };

// initial view: fit, then show the selection
requestAnimationFrame(() => {
  view.fit(48);
  draw();
  requestAnimationFrame(tick);
});
