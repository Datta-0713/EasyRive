// Node checks for the M5 Motion Agent engine (src/editor/scene/agent.js). Run: node rea/tests/agent.test.mjs
// The engine is pure: every plan is deterministic and keyframes are verified against the track format
// the Timeline, the runtime and the RML exporter use.
import assert from 'node:assert/strict';
import {
  AGENT_PRESETS, AGENT_EASES, pickAgentPreset, planAgentMotion, agentDefaultTargets, restOf,
} from '../../src/editor/scene/agent.js';
import { sampleKeyframes, createDocument, createShape, addNode, createAnimation } from '../../src/editor/scene/index.js';

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed += 1; } catch (err) { failures.push({ name, err }); }
}
const near = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} expected ${a} ~ ${b} (eps ${eps})`);

// A 500x500 doc with two layers (u = min(w,h)/100 = 5) and explicit rest poses.
function fixtureDoc() {
  const doc = createDocument({ name: 'Agent test', width: 500, height: 500, fill: '#222222' });
  const a = createShape('rect', { name: 'Box' }); a.x = 100; a.y = 200; a.rotation = 0.25; a.scaleX = 1.5; a.scaleY = 0.8; a.opacity = 1;
  const b = createShape('ellipse', { name: 'Orb' }); b.x = 300; b.y = 150;
  addNode(doc, a, null, 0); addNode(doc, b, null, 0);
  return { doc, a, b };
}

test('every preset is well formed: unique ids, keywords, loop mode, default duration', () => {
  const ids = AGENT_PRESETS.map((p) => p.id);
  assert.deepEqual([...new Set(ids)].sort(), ['bounce', 'breathe', 'fade', 'float', 'pulse', 'shake', 'spin', 'sway', 'wave']);
  for (const p of AGENT_PRESETS) {
    assert.ok(p.label && p.hint && Array.isArray(p.keywords) && p.keywords.length >= 3, p.id);
    assert.ok(['loop', 'oneShot'].includes(p.loop), `${p.id} loop`);
    assert.ok(p.seconds >= 0.5 && p.seconds <= 4, `${p.id} seconds`);
    assert.equal(typeof p.tracks, 'function');
  }
  for (const e of Object.values(AGENT_EASES)) for (const k of ['x1', 'y1', 'x2', 'y2']) assert.ok(Number.isFinite(e[k]));
});

test('pickAgentPreset matches prompt keywords and falls back to the selected preset', () => {
  assert.equal(pickAgentPreset('bounce with a springy landing').preset.id, 'bounce');
  assert.equal(pickAgentPreset('Make it FLOAT weightlessly').preset.id, 'float');
  assert.equal(pickAgentPreset('a gentle glow').preset.id, 'pulse');
  assert.equal(pickAgentPreset('flag in the wind').preset.id, 'wave');
  const none = pickAgentPreset('do something nice', 'sway');
  assert.equal(none.preset.id, 'sway'); assert.equal(none.matched, false);
  // whole-word matching: "swaying" is not the keyword "sway", but "sway" inside another word is ignored
  assert.equal(pickAgentPreset('xspinx').preset.id, 'float');
  assert.equal(pickAgentPreset('spin').preset.id, 'spin');
});

test('prompt pacing words adjust duration, intensity and loop deterministically', () => {
  const slow = pickAgentPreset('slow gentle float');
  near(slow.mods.seconds, 1.6); near(slow.mods.intensity, 0.8);
  const fastBig = pickAgentPreset('fast big bounce');
  near(fastBig.mods.seconds, 0.6); near(fastBig.mods.intensity, 1.3);
  assert.equal(pickAgentPreset('subtle shake').mods.intensity, 0.7);
  assert.equal(pickAgentPreset('float forever').mods.loop, 'loop');
  assert.equal(pickAgentPreset('pulse once').mods.loop, 'oneShot');
  const plan = planAgentMotion({ doc: fixtureDoc().doc, targets: ['a'], preset: 'bounce', prompt: 'slow gentle bounce' });
  // 1.4 s * 1.6 = 2.24 s -> 134 frames; intensity 0.8
  assert.equal(plan.duration, 134); near(plan.intensity, 0.8);
});

test('bounce plan: 3 tracks per layer, keys sorted, relative to the rest pose, cubic eases on the start key', () => {
  const { doc, a, b } = fixtureDoc();
  const plan = planAgentMotion({ doc, targets: [a.id, b.id], preset: 'bounce', prompt: '' });
  assert.equal(plan.preset, 'bounce'); assert.equal(plan.loop, 'loop'); assert.equal(plan.duration, 84); assert.equal(plan.fps, 60);
  assert.deepEqual(plan.targets, [a.id, b.id]);
  assert.equal(plan.tracks.length, 6); assert.deepEqual(plan.tracks.slice(0, 3).map((t) => t.property), ['y', 'scaleX', 'scaleY']);
  const yA = plan.tracks[0].keyframes;
  assert.deepEqual(yA.map((k) => k.frame), [0, 25, 50, 66, 84]);
  near(yA[0].value, 200); near(yA[1].value, 200 - 22 * 5); near(yA[2].value, 200); near(yA[3].value, 200 - 22 * 5 * 0.35); near(yA[4].value, 200);
  assert.equal(yA[0].interp, 'cubic'); assert.deepEqual(yA[0].ease, AGENT_EASES.out);
  assert.deepEqual(yA[1].ease, AGENT_EASES.in);
  assert.deepEqual(yA[2].ease, AGENT_EASES.out);
  assert.equal(yA[4].interp, 'linear');
  // the second target keeps its own rest pose and scale
  const yB = plan.tracks[3].keyframes; near(yB[0].value, 150); near(yB[1].value, 150 - 110);
  // keys at 0, 44 (0.52), 50 (0.60), 57 (0.68), 71 (0.84), 84: squash at landing, stretch after
  const sxB = plan.tracks[4].keyframes; assert.deepEqual(sxB.map((k) => k.frame), [0, 44, 50, 57, 71, 84]);
  near(sxB[0].value, 1); near(sxB[1].value, 1); assert.ok(sxB[2].value > 1, 'squash wide at landing'); assert.ok(sxB[3].value < 1, 'stretch narrow after landing'); near(sxB[5].value, 1);
  // squash / stretch on the first target multiply its rest scale
  const syA = plan.tracks[2].keyframes; near(syA[0].value, 0.8); near(syA[2].value, 0.8 * 0.9); near(syA[3].value, 0.8 * 1.05);
  // intensity 2 doubles the jump height and needs no special case
  const big = planAgentMotion({ doc, targets: [a.id], preset: 'bounce', prompt: '', intensity: 2 });
  near(big.tracks[0].keyframes[1].value, 200 - 220);
  assert.equal(big.trackCount, 3);
});

test('float plan: periodic tracks are wrapped and closed, and consecutive layers are staggered', () => {
  const { doc, a, b } = fixtureDoc();
  const plan = planAgentMotion({ doc, targets: [a.id, b.id], preset: 'float', prompt: '' });
  assert.equal(plan.duration, 150); assert.equal(plan.loop, 'loop');
  // per target: y, rotation, scaleX, scaleY
  assert.equal(plan.tracks.length, 8);
  for (const tr of plan.tracks) {
    const fr = tr.keyframes.map((k) => k.frame);
    assert.deepEqual(fr, [...fr].sort((x, y) => x - y), `${tr.property} sorted`);
    assert.equal(new Set(fr).size, fr.length, 'no duplicate frames');
    assert.equal(fr[0], 0); assert.equal(fr[fr.length - 1], plan.duration);
    near(tr.keyframes[0].value, tr.keyframes[tr.keyframes.length - 1].value, 1e-9, `${tr.property} closes the loop`);
    for (const k of tr.keyframes) assert.ok(Number.isFinite(k.value));
    assert.equal(sampleKeyframes(tr.keyframes, 0), sampleKeyframes(tr.keyframes, plan.duration));
  }
  // target 0: y rest 200 -> 200 - 14*5 = 130 at mid cycle; symmetric inOut at the quarter point
  const y0 = plan.tracks[0].keyframes;
  assert.deepEqual(y0.map((k) => k.frame), [0, 75, 150]);
  near(y0[1].value, 130); near(sampleKeyframes(y0, 37.5), 165, 1e-3);
  // rotation rests at 0.25 rad and sways by 2.4 degrees
  const r0 = plan.tracks[1].keyframes; near(r0.find((k) => k.frame === 38).value, 0.25 + 2.4 * Math.PI / 180, 1e-9);
  near(r0.find((k) => k.frame === 113).value, 0.25 - 2.4 * Math.PI / 180, 1e-9);
  // target 1 is shifted by round(0.07 * 150) = 11 frames: no key at 0 from the pattern, but a cut key carries the sampled value
  const y1 = plan.tracks[4].keyframes;
  assert.equal(y1[0].frame, 0); assert.ok(y1[0].value < 150 && y1[0].value > 130, 'cut key holds the in-between value');
  near(y1[0].value, sampleKeyframes(y0.map((k) => ({ ...k, value: k.value - 50 })), 139), 1e-6);
  assert.ok(y1.some((k) => k.frame === 11), 'shifted pattern key');
  // a single target has no stagger: its pattern key stays at frame 0
  const solo = planAgentMotion({ doc, targets: [a.id], preset: 'float', prompt: '' });
  assert.equal(solo.tracks[0].keyframes[0].value, 200);
});

test('spin: one linear half-turn pair, full 2*PI from the rest rotation', () => {
  const { doc, a } = fixtureDoc();
  const plan = planAgentMotion({ doc, targets: [a.id], preset: 'spin', prompt: '' });
  assert.equal(plan.tracks.length, 1);
  const ks = plan.tracks[0].keyframes;
  assert.deepEqual(ks.map((k) => k.frame), [0, 120]);
  near(ks[0].value, 0.25); near(ks[1].value, 0.25 + 2 * Math.PI, 1e-9);
  assert.equal(ks[0].interp, 'linear'); assert.equal(ks[1].interp, 'linear');
  near(sampleKeyframes(ks, 30), 0.25 + Math.PI / 2, 1e-9);
});

test('fade: one-shot entrance from transparent to the rest opacity and position', () => {
  const { doc, a } = fixtureDoc();
  const plan = planAgentMotion({ doc, targets: [a.id], preset: 'fade', prompt: '', intensity: 1 });
  assert.equal(plan.loop, 'oneShot'); assert.equal(plan.duration, 72);
  const op = plan.tracks.find((t) => t.property === 'opacity').keyframes;
  assert.deepEqual(op.map((k) => k.frame), [0, 25, 72]); near(op[0].value, 0); near(op[1].value, 1); near(op[2].value, 1);
  assert.deepEqual(op[0].ease, AGENT_EASES.out);
  const y = plan.tracks.find((t) => t.property === 'y').keyframes; near(y[0].value, 200 + 50); near(y[1].value, 200);
  // forcing loop on a one-shot preset is ignored (and noted)
  const forced = planAgentMotion({ doc, targets: [a.id], preset: 'fade', prompt: '', loop: 'loop' });
  assert.equal(forced.loop, 'oneShot'); assert.ok(forced.notes.some((n) => /one-shot/.test(n)));
  // a layer with rest opacity 0.5 fades up to 0.5 (the rest value), not to 1
  const second = fixtureDoc(); second.b.opacity = 0.5;
  const half = planAgentMotion({ doc: second.doc, targets: [second.b.id], preset: 'fade', prompt: '' });
  const hop = half.tracks.find((t) => t.property === 'opacity').keyframes;
  near(hop[0].value, 0); near(hop[1].value, 0.5); near(hop[2].value, 0.5);
});

test('all presets on a two-layer doc: finite, sorted, in range, and nothing for a rest pose', () => {
  const { doc, a, b } = fixtureDoc();
  for (const p of AGENT_PRESETS) {
    const plan = planAgentMotion({ doc, targets: [a.id, b.id], preset: p.id, prompt: '' });
    assert.ok(plan.tracks.length >= 2, `${p.id} produced tracks`);
    assert.equal(plan.trackCount, plan.tracks.length);
    assert.equal(plan.keyCount, plan.tracks.reduce((n, t) => n + t.keyframes.length, 0));
    assert.ok(plan.summary.includes(p.label) && plan.summary.includes(`${plan.keyCount} keys`));
    for (const tr of plan.tracks) {
      assert.ok(['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'].includes(tr.property), `${p.id} ${tr.property}`);
      assert.ok(tr.keyframes.length >= 2, `${p.id} ${tr.property} keys`);
      const fr = tr.keyframes.map((k) => k.frame);
      assert.deepEqual(fr, [...fr].sort((x, y) => x - y), `${p.id} ${tr.property} sorted`);
      assert.equal(fr[0], 0, `${p.id} ${tr.property} starts at 0`);
      assert.ok(fr[fr.length - 1] <= plan.duration, `${p.id} ${tr.property} ends within duration`);
      assert.equal(fr[fr.length - 1], plan.duration, `${p.id} ${tr.property} ends at duration`);
      for (const k of tr.keyframes) {
        assert.ok(Number.isFinite(k.value), `${p.id} ${tr.property} value`);
        assert.ok(Number.isInteger(k.frame));
        assert.ok(['linear', 'cubic'].includes(k.interp));
        if (k.interp === 'cubic' && k !== tr.keyframes[tr.keyframes.length - 1]) assert.ok(k.ease && Number.isFinite(k.ease.x1));
      }
      // never an all-zero motion: every track actually moves
      assert.ok(tr.keyframes.some((k) => Math.abs(k.value - tr.keyframes[0].value) > 1e-6), `${p.id} ${tr.property} moves`);
    }
  }
});

test('intensity scales the motion; duration in seconds maps to frames at the plan fps', () => {
  const { doc, a } = fixtureDoc();
  const soft = planAgentMotion({ doc, targets: [a.id], preset: 'float', prompt: '', intensity: 0.5 });
  const strong = planAgentMotion({ doc, targets: [a.id], preset: 'float', prompt: '', intensity: 1.5 });
  // amplitude at mid-cycle (the float y track peaks at half the duration)
  const amp = (pl) => Math.abs(sampleKeyframes(pl.tracks[0].keyframes, pl.duration / 2) - 200);
  near(amp(strong), 3 * amp(soft), 1e-9);
  const fast = planAgentMotion({ doc, targets: [a.id], preset: 'pulse', prompt: '', duration: 1, fps: 30 });
  assert.equal(fast.duration, 30); assert.equal(fast.fps, 30); assert.equal(fast.seconds, 1);
  const clamped = planAgentMotion({ doc, targets: [a.id], preset: 'pulse', prompt: '', duration: 99, intensity: 50 });
  assert.equal(clamped.duration, 60 * 8); assert.equal(clamped.intensity, 2.5);
});

test('bones and unknown ids are not targets; an empty plan says so', () => {
  const doc = createDocument({ name: 'Bones', width: 400, height: 400, fill: '#000000' });
  const shape = createShape('rect', { name: 'Body' }); addNode(doc, shape, null, 0);
  doc.nodes.b1 = { id: 'b1', type: 'bone', name: 'Bone 1', x: 0, y: 0, w: 60, parent: null, children: [] };
  doc.artboard.children.unshift('b1');
  const plan = planAgentMotion({ doc, targets: ['b1', 'missing'], preset: 'float', prompt: '' });
  assert.equal(plan.trackCount, 0); assert.equal(plan.keyCount, 0);
  assert.ok(/nothing to animate/.test(plan.summary));
  const mixed = planAgentMotion({ doc, targets: ['b1', shape.id, shape.id], preset: 'pulse', prompt: '' });
  assert.deepEqual(mixed.targets, [shape.id]); assert.equal(mixed.trackCount, 2);
});

test('agentDefaultTargets leaves out backdrop-sized root layers and falls back to all roots', () => {
  const doc = createDocument({ name: 'Backdrop', width: 800, height: 800, fill: '#000000' });
  const mk = (name) => { const n = createShape('rect', { name }); addNode(doc, n, null, 0); return n; };
  const sky = mk('Sky'); const floor = mk('Floor'); const fox = mk('Fox'); const bubble = mk('Bubble');
  const boundsFor = { [sky.id]: { x: 0, y: 0, w: 800, h: 800 }, [floor.id]: { x: 0, y: 520, w: 800, h: 280 }, [fox.id]: { x: 250, y: 200, w: 300, h: 400 }, [bubble.id]: { x: 100, y: 80, w: 20, h: 20 } };
  const got = agentDefaultTargets(doc, (id) => boundsFor[id]);
  assert.deepEqual(got.sort(), [fox.id, bubble.id].sort());
  // everything is a backdrop: use all roots rather than nothing
  const all = agentDefaultTargets(doc, () => ({ x: 0, y: 0, w: 800, h: 800 }));
  assert.equal(all.length, 4);
  assert.deepEqual(agentDefaultTargets(doc, () => null).length, 4, 'unknown bounds are kept');
});

test('restOf fills scene defaults for missing properties', () => {
  assert.deepEqual(restOf({ id: 'n', type: 'shape' }), { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1 });
  assert.deepEqual(restOf(null), { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1 });
  const { a } = fixtureDoc();
  assert.deepEqual(restOf(a), { x: 100, y: 200, rotation: 0.25, scaleX: 1.5, scaleY: 0.8, opacity: 1 });
});

test('a plan applied to a fresh animation samples like any other track list', () => {
  // the store writes plan tracks into an animation; here check the same shape by hand
  const { doc, a } = fixtureDoc();
  const plan = planAgentMotion({ doc, targets: [a.id], preset: 'sway', prompt: 'sway', duration: 2 });
  const anim = createAnimation('Sway', 60, { loop: 'loop' });
  anim.duration = plan.duration; anim.tracks = plan.tracks.map((t) => ({ objectId: t.objectId, property: t.property, keyframes: t.keyframes.map((k) => ({ ...k })) }));
  const y = anim.tracks.find((t) => t.property === 'x').keyframes;
  // sway x: rest 100, +5*u*t = +25 at the quarter point, -25 at the three-quarter point, closed at both ends
  near(y.find((k) => k.frame === 30).value, 125); near(y.find((k) => k.frame === 90).value, 75);
  near(y[0].value, 100); near(y[y.length - 1].value, 100);
  near(sampleKeyframes(anim.tracks[0].keyframes, 0), 0.25);
});

if (failures.length) {
  for (const f of failures) {
    console.error(`FAIL  ${f.name}\n      ${String(f.err && f.err.message || f.err).split('\n').join('\n      ')}`);
  }
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`agent: ${passed} tests passed`);
