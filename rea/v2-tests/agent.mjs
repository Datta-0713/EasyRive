// M5 Motion Agent UI test: real mouse/keyboard against the built editor (needs :4182 + :4183 up,
// `npm run build` first, and DevTools closed on the server side only if ports are busy).
//   node rea/v2-tests/agent.mjs
// 1) draw two shapes, open the Agent drawer from the top bar, type a prompt, generate a Bounce animation
// 2) check the generated keys, play it, undo/redo through the top bar
// 3) write a Fade into the current animation (replaces the layers' tracks), undo it
// 4) close the drawer; load the Kiko example from the Examples popover
// 5) open /editor?agent=1&demo=1: Kiko loads with the Agent open and a "float" prompt; generate Float
// 6) CLI oracle: export the agent-authored doc to RML, the official CLI compiles it and renders frames
//    that match the clone and actually move over time; the Kiko + Float doc compiles with --verify
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { openEditor, ROOT } from '../v2-drive.mjs';
import { writeProject } from '../tools/export-rml.mjs';
import { runRive } from '../tools/rive.mjs';
import { renderDocFrames } from '../tools/render-doc.mjs';
import { readPng, writePng } from '../tools/png.mjs';
import { diffImages, diffImage } from '../tools/compare-frames.mjs';

let checks = 0; let failed = 0;
const assert = (cond, msg, extra) => {
  checks += 1;
  if (cond) { console.log('ok -', msg); return true; }
  failed += 1; process.exitCode = 1;
  console.error('ASSERT FAILED:', msg, extra !== undefined ? JSON.stringify(extra) : '');
  return false;
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const nn = (f) => String(f).padStart(3, '0');
const S = (ui) => ui.state();
const txt = (ui, sel) => ui.page.evaluate((s) => { const el = document.querySelector(s); return el ? (el.value != null && el.tagName !== 'BUTTON' ? String(el.value) : el.textContent) : null; }, sel);
const exists = (ui, sel) => ui.page.evaluate((s) => !!document.querySelector(s), sel);
const attr = (ui, sel, a) => ui.page.evaluate(([s, k]) => { const el = document.querySelector(s); return el ? el.getAttribute(k) : null; }, [sel, a]);
const prop = (ui, id, p) => ui.page.evaluate(([i, k]) => { const v = window.__editor.getProp(i, k); return v === undefined ? null : v; }, [id, p]);
const setFrame = async (ui, f) => { await ui.fillSel('.v2-frame-input', String(f)); await ui.page.waitForTimeout(120); };
const waitFor = async (ui, fn, ms = 8000, step = 100) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await ui.page.waitForTimeout(step); } return false; };
// Bring an element inside the scrollable drawer body into view (the result card sits below the fold).
const scrollPanel = async (ui, sel) => {
  await ui.page.evaluate((s) => {
    const body = document.querySelector('.v2-agent-body'); const el = document.querySelector(s);
    if (body && el) { const br = body.getBoundingClientRect(); const er = el.getBoundingClientRect(); body.scrollTop += (er.top - br.top) - (br.height - er.height) / 2; }
  }, sel);
  await ui.page.waitForTimeout(180);
};

const sortOk = (keys) => keys.every((k, i) => i === 0 || keys[i - 1].frame <= k.frame);
const REST_KEYS = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'];
const restVal = (n, p) => (n[p] !== undefined ? n[p] : p === 'rotation' || p === 'x' || p === 'y' ? 0 : 1);

// =================================================================================================
// Page 1: draw, generate, undo/redo, current-animation replace, examples
// =================================================================================================
const ui = await openEditor({ name: 'agent', url: '/editor?fresh=1' });
const { page } = ui;
const P = (x, y) => ui.artToPage(x, y);

// ---------------------------------------------------------------- two shapes drawn with real drags
await ui.clickSel('[data-tool="rect"]');
let a = await P(120, 130); let b = await P(260, 240);
await ui.drag(a.x, a.y, b.x, b.y);
await ui.clickSel('[data-tool="ellipse"]');
a = await P(300, 120); b = await P(400, 220);
await ui.drag(a.x, a.y, b.x, b.y);
let s = await S(ui);
const rect = Object.values(s.doc.nodes).find((n) => n.paths && n.paths[0].type === 'rect');
const ell = Object.values(s.doc.nodes).find((n) => n.paths && n.paths[0].type === 'ellipse');
assert(!!rect && !!ell, 'rectangle and ellipse drawn with the tools', { rect: !!rect, ell: !!ell });
assert(s.doc.artboard.width === 500 && s.doc.artboard.height === 500, 'starter artboard is 500 x 500 (motion unit u = 5 px)');

// click empty stage to clear the selection: the agent then targets every non-backdrop root layer
a = await P(460, 440); await ui.click(a.x, a.y);
s = await S(ui);
assert(s.sel.length === 0, 'clicking the empty stage clears the selection');

// ---------------------------------------------------------------- open the drawer from the top bar
assert(!(await exists(ui, '[data-agent="panel"]')), 'Agent drawer starts closed');
await ui.clickSel('[data-agent="toggle"]');
await page.waitForTimeout(250);
assert(await exists(ui, '[data-agent="panel"]'), 'top-bar Agent button opens the Motion Agent drawer');
assert(await attr(ui, '[data-agent="toggle"]', 'aria-pressed') === 'true', 'Agent button shows pressed state');
let targetsTxt = await txt(ui, '[data-agent="targets"]');
assert(/2 layers/.test(targetsTxt) && targetsTxt.includes(rect.name) && targetsTxt.includes(ell.name) && /no selection/.test(targetsTxt), 'targets: both root layers (no selection, nothing backdrop-sized)', targetsTxt);
assert((await txt(ui, '[data-agent="summary"]')).includes('Float') && (await txt(ui, '[data-agent="summary"]')).includes('8 tracks'), 'default plan: Float over 2 layers = 8 tracks', await txt(ui, '[data-agent="summary"]'));
await ui.shot('01-agent-open');

// ---------------------------------------------------------------- prompt typed with the real keyboard
await ui.clickSel('#v2-agent-prompt');
await page.keyboard.type('bounce with a springy landing');
await page.waitForTimeout(200);
assert((await txt(ui, '#v2-agent-prompt')) === 'bounce with a springy landing', 'prompt typed into the textarea');
assert((await attr(ui, '[data-preset="bounce"]', 'class')).includes('on'), 'typing "bounce" selects the Bounce preset');
let summary = await txt(ui, '[data-agent="summary"]');
assert(summary.includes('Bounce') && summary.includes('2 layers') && summary.includes('6 tracks') && summary.includes('1.4 s') && summary.includes('loop'), 'plan summary: Bounce, 2 layers, 6 tracks, 1.4 s, loop', summary);
let notes = await txt(ui, '[data-agent="notes"]');
assert(notes && /prompt matched "bounce"/.test(notes), 'notes say which keyword matched', notes);
assert((await txt(ui, '[data-agent="seconds-val"]')) === '1.40 s', 'selecting the preset set the duration slider to its default (1.4 s)', await txt(ui, '[data-agent="seconds-val"]'));
await page.waitForTimeout(100);
await ui.shot('02-agent-prompt');

// a quick chip replaces the prompt and re-picks the preset
await page.evaluate(() => { const c = [...document.querySelectorAll('[data-agent="chip"]')].find((x) => /Nervous shake/.test(x.textContent)); c.click(); });
await page.waitForTimeout(200);
assert((await attr(ui, '[data-preset="shake"]', 'class')).includes('on'), 'a quick prompt chip picks its preset (Nervous shake -> Shake)');
// back to the typed prompt: click the textarea, select all, type the bounce prompt again
await ui.clickSel('#v2-agent-prompt');
await page.keyboard.press('Control+A');
await page.keyboard.type('bounce with a springy landing');
await page.waitForTimeout(200);
assert((await attr(ui, '[data-preset="bounce"]', 'class')).includes('on'), 'prompt typed again -> Bounce preset');
assert((await attr(ui, '[data-agent="dest-new"]', 'class')).includes('on'), 'destination defaults to a new animation');

// intensity slider: real drag with the mouse on the range input (0.3 .. 2, step 0.05) from 1.00 to about 1.5
const rangeBox = await page.evaluate(() => { const r = document.querySelector('[data-agent="intensity"]').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
await ui.drag(rangeBox.x + rangeBox.w * 0.41, rangeBox.y + rangeBox.h / 2, rangeBox.x + rangeBox.w * 0.70, rangeBox.y + rangeBox.h / 2, { steps: 6 });
await page.waitForTimeout(150);
const intenVal = parseFloat(await txt(ui, '[data-agent="intensity-val"]'));
assert(intenVal > 1.2 && intenVal <= 2, 'dragging the intensity slider raises the intensity', intenVal);
// set it exactly with the keyboard (Home, then 10 steps of 0.05 -> 0.8; then End and 6 steps left -> 1.7 ... simpler: click the middle = ~1.15)
// Home jumps to the minimum (0.30), then 14 steps of 0.05 land exactly on 1.00
await page.evaluate(() => { const el = document.querySelector('[data-agent="intensity"]'); el.focus(); });
await page.keyboard.press('Home');
for (let i = 0; i < 14; i += 1) await page.keyboard.press('ArrowRight');
await page.waitForTimeout(150);
assert((await txt(ui, '[data-agent="intensity-val"]')) === '1.00×', 'arrow keys set the intensity back to exactly 1.00x', await txt(ui, '[data-agent="intensity-val"]'));

// ---------------------------------------------------------------- generate
const before = await S(ui);
const beforeAnimCount = before.doc.animations.length;
await ui.clickSel('[data-agent="generate"]');
await page.waitForTimeout(350);
s = await S(ui);
const bounceAnim = s.doc.animations.find((x) => x.name === 'Bounce');
assert(s.doc.animations.length === beforeAnimCount + 1 && !!bounceAnim, 'Generate created one new animation named Bounce', s.doc.animations.map((x) => x.name));
assert(s.mode === 'animate' && s.animId === bounceAnim.id && Math.round(s.frame) === 0 && s.playing === false, 'editor switched to Animate mode on the new animation at frame 0');
assert(bounceAnim.duration === 84 && bounceAnim.fps === 60 && bounceAnim.loop === 'loop', 'Bounce animation: 84 frames, 60 fps, loop', { d: bounceAnim.duration, fps: bounceAnim.fps, loop: bounceAnim.loop });
assert(bounceAnim.tracks.length === 6, 'Bounce has 6 tracks (y, scaleX, scaleY for each layer)', bounceAnim.tracks.map((t) => `${t.property}`));
for (const id of [rect.id, ell.id]) {
  const trs = bounceAnim.tracks.filter((t) => t.objectId === id);
  assert(trs.map((t) => t.property).join(',') === 'y,scaleX,scaleY', `${s.doc.nodes[id].name}: tracks y, scaleX, scaleY`, trs.map((t) => t.property));
  for (const t of trs) {
    const fr = t.keyframes.map((k) => k.frame);
    assert(sortOk(t.keyframes) && fr[0] === 0 && fr[fr.length - 1] === 84, `${s.doc.nodes[id].name}.${t.property}: keys sorted, spanning 0..84`, fr);
    const n = s.doc.nodes[id];
    const base = restVal(n, t.property);
    assert(near(t.keyframes[0].value, base, 1e-9) && near(t.keyframes[t.keyframes.length - 1].value, base, 1e-9), `${s.doc.nodes[id].name}.${t.property}: first and last key equal the rest value ${base}`, [t.keyframes[0].value, t.keyframes[t.keyframes.length - 1].value]);
  }
  const yTr = trs.find((t) => t.property === 'y');
  assert(yTr.keyframes.map((k) => k.frame).join(',') === '0,25,50,66,84', `${s.doc.nodes[id].name}.y: bounce keys at 0, 25, 50, 66, 84`, yTr.keyframes.map((k) => k.frame));
  assert(near(yTr.keyframes[1].value, restVal(s.doc.nodes[id], 'y') - 110, 1e-9), `${s.doc.nodes[id].name}.y: jump height 22 * u = 110 px at frame 25`, yTr.keyframes[1].value);
  assert(yTr.keyframes[0].interp === 'cubic' && yTr.keyframes[0].ease.x1 === 0 && yTr.keyframes[0].ease.y2 === 1 && yTr.keyframes[1].ease.x1 === 0.42, `${s.doc.nodes[id].name}.y: rise uses cubic ease-out, fall ease-in`, yTr.keyframes.slice(0, 2));
  const sxTr = trs.find((t) => t.property === 'scaleX');
  assert(sxTr.keyframes[2].value > 1 && sxTr.keyframes[3].value < 1, `${s.doc.nodes[id].name}.scaleX: squash wide at landing (f50), stretch narrow after (f57)`);
}
// the rest pose of the layers is untouched by Animate-mode generation (the agent never writes rest values)
assert(near(s.doc.nodes[rect.id].y, rect.y, 1e-9) && near(s.doc.nodes[ell.id].y, ell.y, 1e-9), 'rest pose of both layers unchanged by the agent animation');
let resultTxt = await txt(ui, '[data-agent="result"]');
assert(/Bounce/.test(resultTxt) && /created/.test(resultTxt) && /84 frames/.test(resultTxt), 'result card: Bounce created, 84 frames', resultTxt);
await ui.shot('03-agent-generated');

// ---------------------------------------------------------------- the animation really drives the layers at frame 25
await setFrame(ui, 25);
const yAt25 = await prop(ui, rect.id, 'y'); const xAt25 = await prop(ui, rect.id, 'x');
assert(near(yAt25, rect.y - 110, 1e-6), 'at frame 25 the rectangle sits 110 px above its rest y (from the timeline)', { yAt25, rest: rect.y });
assert(near(xAt25, rect.x, 1e-9), 'x stays at rest during Bounce');
const eyeAt25 = await prop(ui, ell.id, 'y');
assert(near(eyeAt25, ell.y - 110, 1e-6), 'the ellipse is lifted by 110 px at frame 25 too');
await setFrame(ui, 50);
const sxAt50 = await prop(ui, rect.id, 'scaleX'); const syAt50 = await prop(ui, rect.id, 'scaleY');
assert(sxAt50 > 1 && syAt50 < 1, 'at frame 50 (landing) the rectangle is squashed: wider, shorter', { sxAt50, syAt50 });
await ui.shot('04-agent-f25');
await setFrame(ui, 25);

// ---------------------------------------------------------------- Play from the result card
await scrollPanel(ui, '[data-agent="play"]');
await ui.clickSel('[data-agent="play"]');
await page.waitForTimeout(420);
s = await S(ui);
assert(s.playing === true && s.frame > 25, 'Play runs the Bounce animation forward from the current frame', { playing: s.playing, frame: s.frame });
await page.evaluate(() => window.__editor.pause());
await page.waitForTimeout(80);
s = await S(ui);
assert(s.playing === false, 'pause stops playback');

// ---------------------------------------------------------------- undo / redo through the top bar
await ui.clickSel('#v2-undo');
await page.waitForTimeout(200);
s = await S(ui);
assert(s.doc.animations.length === beforeAnimCount && !s.doc.animations.some((x) => x.name === 'Bounce'), 'Undo removes the generated animation in one step');
assert(s.animId === s.doc.animations[0].id, 'after undo the editor falls back to the first animation');
await ui.clickSel('#v2-redo');
await page.waitForTimeout(200);
s = await S(ui);
const bounce2 = s.doc.animations.find((x) => x.name === 'Bounce');
assert(s.doc.animations.length === beforeAnimCount + 1 && bounce2 && bounce2.tracks.length === 6
  && bounce2.tracks.every((t) => t.keyframes.length === (t.property === 'y' ? 5 : 6)), 'Redo restores the Bounce animation with all its keys (y: 5, scale: 6 per layer)');

// select Bounce in the Timeline's animation picker (after undo/redo the playhead is on the first animation)
await page.selectOption('.v2-anim-select', bounce2.id);
await page.waitForTimeout(200);
s = await S(ui);
assert(s.animId === bounce2.id, 'Bounce selected in the Timeline animation picker');

// ---------------------------------------------------------------- write a Fade into the current animation
await ui.clickSel('#v2-agent-prompt');
await page.keyboard.press('Control+A');
await page.keyboard.press('Backspace');
await page.waitForTimeout(120);
await ui.clickSel('[data-preset="fade"]');
await page.waitForTimeout(150);
await ui.clickSel('[data-agent="dest-current"]');
await page.waitForTimeout(150);
summary = await txt(ui, '[data-agent="summary"]');
assert(summary.includes('Fade in') && summary.includes('8 tracks') && summary.includes('24 keys') && summary.includes('72') === false && summary.includes('1.2 s') && summary.includes('oneShot'), 'Fade plan: 2 layers x 4 tracks = 8 tracks, 24 keys, 1.2 s, oneShot', summary);
assert((await attr(ui, '[data-agent="dest-current"]', 'class')).includes('on'), 'destination: current animation selected');
await ui.clickSel('[data-agent="generate"]');
await page.waitForTimeout(300);
s = await S(ui);
const cur = s.doc.animations.find((x) => x.id === bounce2.id);
assert(s.doc.animations.length === beforeAnimCount + 1, 'writing into the current animation adds no animation', s.doc.animations.map((x) => x.name));
assert(cur.name === 'Bounce' && cur.duration === 72 && cur.loop === 'oneShot' && cur.fps === 60, 'current animation kept its name and took the plan duration/loop (72 frames, oneShot)', { d: cur.duration, loop: cur.loop });
assert(cur.tracks.length === 8, 'the layers\' old tracks were replaced: 8 tracks', cur.tracks.map((t) => t.property));
for (const id of [rect.id, ell.id]) {
  const trs = cur.tracks.filter((t) => t.objectId === id);
  assert(trs.map((t) => t.property).sort().join(',') === 'opacity,scaleX,scaleY,y', `${s.doc.nodes[id].name}: fade tracks opacity, y, scaleX, scaleY`, trs.map((t) => t.property));
  for (const t of trs) assert(sortOk(t.keyframes) && t.keyframes[0].frame === 0 && t.keyframes[t.keyframes.length - 1].frame === 72, `${s.doc.nodes[id].name}.${t.property}: keys sorted in 0..72`, t.keyframes.map((k) => k.frame));
  const op = trs.find((t) => t.property === 'opacity');
  assert(op.keyframes[0].value === 0 && near(op.keyframes[1].value, restVal(s.doc.nodes[id], 'opacity'), 1e-9) && op.keyframes[1].frame === 25, `${s.doc.nodes[id].name}.opacity: 0 at frame 0, rest opacity at frame 25`);
}
resultTxt = await txt(ui, '[data-agent="result"]');
assert(/updated/.test(resultTxt) && /72 frames/.test(resultTxt), 'result card says the animation was updated', resultTxt);
await setFrame(ui, 0);
assert((await prop(ui, rect.id, 'opacity')) === 0, 'at frame 0 the layers are transparent (fade start) from the timeline');
await setFrame(ui, 25);
assert(near(await prop(ui, rect.id, 'opacity'), restVal(rect, 'opacity'), 1e-9), 'at frame 25 opacity reaches the rest value');
await setFrame(ui, 32);
assert(near(await prop(ui, rect.id, 'y'), restVal(rect, 'y'), 1e-9), 'at frame 32 (fade key) the layers are back at their rest y: the bounce y keys are gone');
await setFrame(ui, 25);
await ui.shot('05-agent-fade-current');

// undo the fade from the result card (it is one undo step): the Bounce animation comes back
await scrollPanel(ui, '[data-agent="undo"]');
await ui.clickSel('[data-agent="undo"]');
await page.waitForTimeout(250);
s = await S(ui);
const back = s.doc.animations.find((x) => x.id === bounce2.id);
assert(back && back.duration === 84 && back.loop === 'loop' && back.tracks.length === 6 && back.tracks.filter((t) => t.property === 'y').length === 2, 'Undo from the result card restores the Bounce animation (6 tracks, 84 frames, loop)');
assert(!(await exists(ui, '[data-agent="result"]')), 'result card disappears after undo');
// keep the two-shape doc with the Bounce animation for the CLI oracle section (the Kiko example replaces `s` below)
const p1doc = JSON.parse(JSON.stringify((await S(ui)).doc));

// ---------------------------------------------------------------- close the drawer
await ui.clickSel('[data-agent="close"]');
await page.waitForTimeout(200);
assert(!(await exists(ui, '[data-agent="panel"]')), 'the close button hides the Motion Agent drawer');
await ui.shot('06-agent-closed');

// ---------------------------------------------------------------- Examples popover: Kiko the Fox
await ui.clickSel('#v2-examples');
await page.waitForTimeout(200);
assert(await exists(ui, '.v2-examples-menu [data-example="kiko"]'), 'Examples menu opens with the Kiko entry');
await ui.shot('07-examples-menu');
await ui.clickSel('[data-example="kiko"]');
const kikoLoaded = await waitFor(ui, async () => (await page.evaluate(() => window.__editor.state.doc.name)) === 'Kiko the Fox');
s = await S(ui);
assert(kikoLoaded && Object.keys(s.doc.nodes).length === 41, 'Kiko the Fox example loads from the Examples menu (41 nodes)', Object.keys(s.doc.nodes).length);
const exM = (s.doc.stateMachines || [])[0];
assert(s.doc.animations.map((x) => `${x.name}:${x.tracks.length}`).join(',') === 'Idle:28,Wave:18' && (s.doc.stateMachines || []).length === 1 && exM.name === 'Kiko' && exM.layers.length === 1 && exM.layers[0].states.length === 2, 'example keeps Idle (28 tracks), Wave (18 tracks) and the "Kiko" state machine (2 states)', exM && { name: exM.name, states: exM.layers[0].states.length });
assert(s.mode === 'animate' && s.animId === s.doc.animations[0].id && !(await exists(ui, '.v2-examples-menu')), 'the menu closes and the editor shows the Idle timeline');
await page.waitForTimeout(350);
await ui.shot('08-example-kiko');

// =================================================================================================
// Page 2: /editor?agent=1&demo=1  -> Kiko loads with the Agent open and a prepared "float" prompt
// =================================================================================================
const ui2 = await openEditor({ name: 'agent-demo', url: '/editor?agent=1&demo=1' });
const page2 = ui2.page;
assert(await waitFor(ui2, async () => (await page2.evaluate(() => window.__editor.state.doc.name)) === 'Kiko the Fox'), '/editor?agent=1&demo=1 loads the Kiko the Fox example');
assert(await exists(ui2, '[data-agent="panel"]'), '?agent=1 opens the Motion Agent drawer');
assert((await txt(ui2, '#v2-agent-prompt')) === 'float', 'the demo prepares the prompt "float"');
assert((await attr(ui2, '[data-preset="float"]', 'class')).includes('on'), 'the Float preset is selected');
const kTargets = await txt(ui2, '[data-agent="targets"]');
assert(/layers/.test(kTargets) && kTargets.includes('Head') && !/\bSky\b/.test(kTargets) && !kTargets.includes('Floor glow'), 'targets skip the backdrop (Sky, Floor glow) and include the character layers', kTargets);
const kSummary = await txt(ui2, '[data-agent="summary"]');
console.log('kiko demo plan:', kSummary);
const kLayers = parseInt((/^(\d+) layers/.exec(kTargets) || [])[1] || '0', 10);
assert(kLayers >= 4 && kSummary.includes(`${kLayers * 4} tracks`), 'Kiko demo plan: 4 tracks per target layer', { kLayers, kSummary });
const s2before = await S(ui2);
const promptBefore = await txt(ui2, '[data-agent="notes"]');
assert(promptBefore && /prompt matched "float"/.test(promptBefore), 'notes report the keyword match', promptBefore);
await ui2.shot('09-demo-agent-open');
await ui2.clickSel('[data-agent="generate"]');
await page2.waitForTimeout(400);
const s2 = await S(ui2);
const floatAnim = s2.doc.animations.find((x) => x.name === 'Float');
assert(s2.doc.animations.length === s2before.doc.animations.length + 1 && !!floatAnim, 'Generate adds a new "Float" animation to the Kiko document', s2.doc.animations.map((x) => x.name));
assert(floatAnim.duration === 150 && floatAnim.fps === 60 && floatAnim.loop === 'loop' && floatAnim.tracks.length === kLayers * 4, 'Float: 150 frames (2.5 s), 60 fps, loop, 4 tracks per target', { d: floatAnim.duration, tracks: floatAnim.tracks.length });
const targetIds = new Set(floatAnim.tracks.map((t) => t.objectId));
assert([...targetIds].every((id) => s2.doc.nodes[id] && s2.doc.nodes[id].parent == null && s2.doc.nodes[id].type !== 'bone'), 'every target is a root, non-bone layer');
let floatOk = true; const floatProps = new Set();
for (const t of floatAnim.tracks) {
  floatProps.add(t.property);
  const fr = t.keyframes.map((k) => k.frame);
  if (!sortOk(t.keyframes) || fr[0] !== 0 || fr[fr.length - 1] !== 150) floatOk = false;
  if (Math.abs(t.keyframes[0].value - t.keyframes[t.keyframes.length - 1].value) > 1e-9) floatOk = false;
  if (!t.keyframes.some((k) => Math.abs(k.value - t.keyframes[0].value) > 1e-6)) floatOk = false;
}
assert(floatOk, 'Float tracks: sorted keys 0..150, closed loop (first = last value), and every track actually moves');
assert([...floatProps].sort().join(',') === 'rotation,scaleX,scaleY,y', 'Float keys y, rotation, scaleX, scaleY', [...floatProps]);
// the staggered layers are out of phase: the first key after 0 of the second target sits at a shifted frame
const yTracks = floatAnim.tracks.filter((t) => t.property === 'y');
const shifted = yTracks.filter((t) => t.keyframes.some((k) => k.frame === 11));
assert(yTracks.length === kLayers && shifted.length >= Math.min(1, kLayers - 1) && yTracks.some((t) => t.keyframes[1].frame !== yTracks[0].keyframes[1].frame), 'layers are staggered (a later target has its pattern key shifted by 11 frames)', yTracks.map((t) => t.keyframes[1].frame));
// Kiko's own animations are untouched, and the state machine still points at Idle/Wave
assert(s2.doc.animations.find((x) => x.name === 'Idle').tracks.length === 28 && s2.doc.animations.find((x) => x.name === 'Wave').tracks.length === 18, 'Idle and Wave are untouched by the agent');
assert(s2.mode === 'animate' && s2.animId === floatAnim.id && Math.round(s2.frame) === 0, 'editor switched to the Float animation');
const result2 = await txt(ui2, '[data-agent="result"]');
assert(/Float/.test(result2) && /created/.test(result2) && /150 frames/.test(result2) && /loop/.test(result2), 'result card: Float created, 150 frames, loop', result2);
await page2.waitForTimeout(150);
await ui2.shot('10-demo-agent-generated');
// the eye-check: frame 75 (the float apex) really lifts the Head group on the stage
const headNode = Object.values(s2.doc.nodes).find((n) => n.name === 'Head' && n.parent == null);
const headTr = floatAnim.tracks.find((t) => t.objectId === headNode.id && t.property === 'y');
if (headTr) {
  await ui2.fillSel('.v2-frame-input', '75');
  await page2.waitForTimeout(150);
  const hy = await ui2.page.evaluate((id) => window.__editor.getProp(id, 'y'), headNode.id);
  assert(near(hy, headTr.keyframes[headTr.keyframes.length - 2].value, 1e-6) && hy < restVal(headNode, 'y'), 'at frame 75 the Head group floats up to the keyed apex', { hy, rest: headNode.y });
  await ui2.shot('11-demo-float-f75');
}

// =================================================================================================
// CLI oracle for the agent-authored documents
// =================================================================================================
const CLIDIR = resolve(ROOT, 'rea', 'captures', 'v2-agent-cli');
const KIKODIR = resolve(ROOT, 'rea', 'captures', 'v2-agent-kiko-cli');
const VAL = join(CLIDIR, 'validate');
rmSync(CLIDIR, { recursive: true, force: true }); rmSync(KIKODIR, { recursive: true, force: true });
mkdirSync(VAL, { recursive: true });

// a) the two-shape Bounce doc: put Bounce first so the CLI's default state machine plays it
const bounceFinal = p1doc.animations.find((x) => x.name === 'Bounce');
const oracleDoc = { ...p1doc, name: 'Agent Bounce', animations: [bounceFinal, ...p1doc.animations.filter((x) => x.id !== bounceFinal.id)] };
const docOut = resolve(ROOT, 'rea', 'captures', 'v2-agent-doc.json');
writeFileSync(docOut, JSON.stringify(oracleDoc), 'utf8');
const xml = writeProject(CLIDIR, oracleDoc, 'v2-agent');
assert(/<LinearAnimation[^>]*name="Bounce"/.test(xml) && /<CubicEaseInterpolator x1="0" y1="0" x2="0.58" y2="1"\/>/.test(xml), 'exported RML contains the Bounce animation with cubic ease interpolators');
const frames = [0, 13, 25, 40, 54, 84];
let built = null; let cliOk = true;
for (const f of frames) {
  const out = join(VAL, `cli-f${nn(f)}.png`);
  const r = runRive([CLIDIR, `--advance=${f}`, `--screenshot=${out}`], { cwd: CLIDIR, timeout: 120000 });
  const m = /built \(([^)]*)\)/.exec(r.stderr || '');
  if (m) built = m[1];
  if (r.status !== 0 || !m || !/0 errors, 0 warnings/.test(m[1])) { cliOk = false; console.error(`CLI f${f}: exit ${r.status} ${(r.stderr || '').slice(-300)}`); }
}
assert(cliOk && /0 errors, 0 warnings/.test(built || ''), 'official Rive CLI compiles the agent-authored project with 0 errors, 0 warnings', built);
console.log('CLI build:', built);

const jobs = frames.map((f) => ({ anim: 'Bounce', frame: f, out: join(VAL, `clone-f${nn(f)}.png`) }));
await renderDocFrames({ docUrl: '/rea/captures/v2-agent-doc.json', jobs, scale: 1 });
const rows = [];
let cloneVsCliOk = true;
for (const f of frames) {
  const cli = readPng(join(VAL, `cli-f${nn(f)}.png`)); const clone = readPng(join(VAL, `clone-f${nn(f)}.png`));
  writePng(join(VAL, `diff-f${nn(f)}.png`), diffImage(clone, cli));
  const d = diffImages(clone, cli);
  rows.push({ f, mean: d.mean, pctOver: d.pctOver });
  console.log(`  Bounce f${nn(f)}: clone vs CLI mean ${d.mean.toFixed(4)}/255, pixels>24 ${d.pctOver.toFixed(3)}%, diff bbox ${JSON.stringify(d.bbox)}`);
  if (!(d.mean <= 0.6)) cloneVsCliOk = false;
}
assert(cloneVsCliOk, 'clone runtime matches the official CLI on every Bounce frame (mean <= 0.6/255)', rows);

// motion: the CLI's own frames differ strongly between rest (f0) and the jump apex (f25), and the loop closes at f84
const png = (f) => readPng(join(VAL, `cli-f${nn(f)}.png`));
const move = diffImages(png(0), png(25));
const seam = diffImages(png(0), png(84));
console.log(`  CLI Bounce f0 vs f25: mean ${move.mean.toFixed(3)}, bbox ${JSON.stringify(move.bbox)}; f0 vs f84 (loop seam): mean ${seam.mean.toFixed(4)}`);
assert(move.mean > 0.5 && move.bbox && move.bbox[2] - move.bbox[0] >= 100, 'CLI frames move: rest frame vs jump apex differ by mean > 0.5 across the two shapes', move.mean);
assert(seam.mean < 0.05, 'CLI loop seam: frame 84 equals frame 0 (loop of 84 frames)', seam.mean);
// and the clone frames show the same motion
const cmove = diffImages(readPng(join(VAL, 'clone-f000.png')), readPng(join(VAL, 'clone-f025.png')));
assert(Math.abs(cmove.mean - move.mean) < 0.25 * Math.max(move.mean, 1) && cmove.mean > 0.5, 'the clone frames move as much as the CLI frames between f0 and f25', { clone: cmove.mean, cli: move.mean });

// b) the Kiko + Float document: offline runtime-build check by the official CLI
const kikoFinal = s2.doc;
writeFileSync(resolve(ROOT, 'rea', 'captures', 'v2-agent-kiko-doc.json'), JSON.stringify(kikoFinal), 'utf8');
const kxml = writeProject(KIKODIR, kikoFinal, 'kiko-agent');
assert(/<LinearAnimation[^>]*name="Float"/.test(kxml), 'Kiko + Float RML contains the Float animation');
const kv = runRive([KIKODIR, '--verify'], { cwd: KIKODIR, timeout: 120000 });
const kbuilt = /(?:built|verified) \(([^)]*)\)/.exec((kv.stderr || '') + (kv.stdout || ''));
console.log('Kiko + Float --verify:', kv.status, kbuilt ? kbuilt[1] : (kv.stderr || '').slice(-200));
assert(kv.status === 0 && kbuilt && /0 errors, 0 warnings/.test(kbuilt[1]), 'official Rive CLI --verify compiles the Kiko + Float document (runtime build) with 0 errors, 0 warnings', kbuilt && kbuilt[1]);

// ---------------------------------------------------------------- console hygiene + summary
await ui.done();
await ui2.done();
console.log(`agent UI: ${checks} checks, ${failed} failed`);
if (failed) process.exitCode = 1;
