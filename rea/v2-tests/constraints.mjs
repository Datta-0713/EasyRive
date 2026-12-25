// Constraints in the v2 editor with real mouse/keyboard input (M2 follow-up):
//   Session 1: draw an ellipse (target) and a rect (follower) on the stage, add a Translation constraint from
//   the Inspector, pick the target, edit the copy factor, key the target's X in Animate mode, key the
//   constraint's own Strength through the Inspector diamond, then add Rotation / Scale / Transform / Distance /
//   Follow Path cards and edit their fields. World positions are checked with the scene module itself
//   (imported into the page from the static server on 4183) and with stage pixels. The editor-built document
//   is saved to rea/oracle/con-ui-doc.json, compiled by the official Rive CLI and pixel-compared with the clone.
//   Session 2: load the rig test doc, select the Fore bone, drive IK Strength (design + keyed in Animate mode),
//   toggle Invert, and check the exported RML carries a keyed IKConstraint.
// Run: node rea/v2-tests/constraints.mjs   (needs `npm run build`, rea/ensure-servers.ps1)
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openEditor, ROOT } from '../v2-drive.mjs';
import { runRive } from '../tools/rive.mjs';
import { writeProject } from '../tools/export-rml.mjs';
import { decodePng } from '../tools/png.mjs';
import { readPng } from '../tools/png.mjs';
import { diffImages } from '../tools/compare-frames.mjs';
import { renderDocFrames } from '../tools/render-doc.mjs';
import { buildRigTestDoc } from '../tools/rig-doc.mjs';
import * as S from '../../src/editor/scene/index.js';

let failures = 0;
const assert = (cond, msg) => { if (!cond) { failures += 1; console.error('FAIL -', msg); process.exitCode = 1; } else console.log('ok -', msg); };
const near = (a, b, eps, msg) => assert(Math.abs(a - b) <= eps, `${msg} (${Number(a).toFixed(4)} vs ${Number(b).toFixed(4)})`);
const r2 = (v) => Math.round(v * 100) / 100;
const STATIC = 'http://127.0.0.1:4183';

// =================================================================================================
// Session 1: draw, constrain, animate (fresh document)
// =================================================================================================
const ui = await openEditor({ name: 'constraints', url: '/editor?fresh=1', width: 1700, height: 1000 });
const { page } = ui;
const wait = (ms) => page.waitForTimeout(ms);
const S_ = () => ui.state();
const doc = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__editor.state.doc)));
const BG = [40, 40, 40]; // starter artboard fill #282828 (matches the real editor's new artboard)

/** World transforms as the scene module computes them for what the user is looking at right now. */
const world = () => page.evaluate(async (root) => {
  const M = await import(`${root}/src/editor/scene/index.js`);
  const st = window.__editor.state;
  const opts = st.mode === 'animate' && st.animId ? { animationId: st.animId, frame: st.frame } : {};
  const rc = M.buildRenderContext(st.doc, opts);
  const nodes = {};
  for (const id of Object.keys(st.doc.nodes)) {
    const c = M.decompose(rc.worldMatrix(id));
    nodes[id] = { x: c.x, y: c.y, rot: c.rotation, sx: c.scaleX, sy: c.scaleY };
  }
  const ikRot = {};
  if (rc.ikRot) for (const [k, v] of rc.ikRot) ikRot[k] = v;
  return { nodes, ikRot };
}, STATIC);
const fillRgb = (d, id) => { const p = (d.nodes[id].paints || []).find((x) => x.kind === 'fill'); const c = S.parseColor(p.source.color); return [c.r, c.g, c.b]; };
const sameRgb = (a, b, tol = 6) => !!a && !!b && Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;
/** Screenshot the live page (viewport px = PNG px at deviceScaleFactor 1). */
async function pixelAt(ax, ay) {
  const p = await ui.artToPage(ax, ay);
  const img = decodePng(await page.screenshot());
  const px = Math.max(0, Math.min(img.width - 1, Math.round(p.x)));
  const py = Math.max(0, Math.min(img.height - 1, Math.round(p.y)));
  const i = (py * img.width + px) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}
/** Type a number into an Inspector field by its row label, scoped to a CSS selector. */
async function setField(scopeSel, label, value) {
  const ok = await page.evaluate(([scope, lbl, val]) => {
    const root = document.querySelector(scope); if (!root) return false;
    const f = [...root.querySelectorAll('.v2-field')].find((el) => (el.querySelector('.v2-field-text')?.textContent || '').trim() === lbl);
    if (!f) return false;
    const inp = f.querySelector('input'); if (!inp) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    inp.focus(); setter.call(inp, String(val)); inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.blur();
    return true;
  }, [scopeSel, label, value]);
  await wait(140);
  return ok;
}
const card = (type) => `[data-sm="constraint-card"][data-con-type="${type}"]`;
async function pickTarget(type, value) {
  const sel = `${card(type)} [data-sm="constraint-target"]`;
  await page.locator(sel).selectOption(value);
  await wait(160);
}
async function toggleChk(type, prop) {
  await page.locator(`${card(type)} [data-con-prop="${prop}"]`).click();
  await wait(140);
}
/** Clear the selection so the stage draws no selection overlay (pixel checks read the artwork only). */
async function deselect(uiObj = ui, stateFn = null) {
  const read = stateFn || (() => uiObj.state());
  await uiObj.key('Escape');
  await uiObj.wait(140);
  let st = await read();
  if (st.sel.length) { const p = await uiObj.artToPage(25, 478); await uiObj.click(p.x, p.y); await uiObj.wait(140); st = await read(); }
  return st.sel.length === 0;
}
/** Select a layer by clicking its name in the Hierarchy. */
async function selectRow(uiObj, id) {
  const loc = uiObj.page.locator(`.v2-tree .v2-row[data-node="${id}"] .v2-row-name`);
  await loc.scrollIntoViewIfNeeded();
  await loc.click();
  await uiObj.wait(180);
}

await wait(300);
let s = await S_();
assert(Object.keys(s.doc.nodes).length === 0 && s.doc.artboard.width === 500, 'fresh 500x500 document loaded');

// ---------------------------------------------------------------- 1. draw the target ellipse and follower rect
await ui.clickSel('[data-tool="ellipse"]');
let a = await ui.artToPage(300, 120); let b = await ui.artToPage(350, 160);
await ui.drag(a.x, a.y, b.x, b.y);
s = await S_();
const E = Object.values(s.doc.nodes).find((n) => n.type === 'shape' && (n.paths || []).some((p) => p.type === 'ellipse'));
assert(E && Math.abs(E.x - 325) < 2 && Math.abs(E.y - 140) < 2, 'ellipse drawn centred at (325,140)');
await ui.clickSel('[data-tool="rect"]');
a = await ui.artToPage(80, 330); b = await ui.artToPage(140, 370);
await ui.drag(a.x, a.y, b.x, b.y);
s = await S_();
const F = Object.values(s.doc.nodes).find((n) => n.type === 'shape' && (n.paths || []).some((p) => p.type === 'rect'));
assert(F && Math.abs(F.x - 110) < 2 && Math.abs(F.y - 350) < 2, 'rect drawn centred at (110,350)');
let d = await doc();
const C_E = fillRgb(d, E.id); const C_F = fillRgb(d, F.id);
console.log('colours', JSON.stringify({ E: C_E, F: C_F }));
assert(s.sel.length === 1 && s.sel[0] === F.id, 'the new rect is selected');
assert(C_F.join() !== C_E.join(), 'target and follower have distinct fills (palette)');

// ---------------------------------------------------------------- 2. Constraints section
const addBtns = await page.evaluate(() => [...document.querySelectorAll('.v2-insp [data-sm^="add-constraint-"]')].map((b) => b.getAttribute('data-sm')));
console.log('add buttons:', JSON.stringify(addBtns));
assert(addBtns.length === 6 && ['translation', 'rotation', 'scale', 'transform', 'distance', 'followPath'].every((t) => addBtns.includes(`add-constraint-${t}`)), 'Constraints section offers all six constraint types');
const secTitle = await page.evaluate(() => [...document.querySelectorAll('.v2-insp .v2-section-title')].map((t) => t.textContent.trim()));
assert(secTitle.includes('Constraints'), 'Inspector has a Constraints section');
await ui.shot('01-drawn');

// ---------------------------------------------------------------- 3. add a Translation constraint (target: None -> no-op)
await page.locator('[data-sm="add-constraint-translation"]').click();
await wait(180);
d = await doc();
const con = d.nodes[F.id].constraints && d.nodes[F.id].constraints[0];
console.log('translation constraint', JSON.stringify(con));
assert(con && con.type === 'translation' && con.name === 'Translation', 'Translation constraint created with a default name');
assert(con.targetId === null && con.strength === 1 && con.copyFactor === 1 && con.copyFactorY === 1 && con.doesCopy === true && con.doesCopyY === true && con.offset === false, 'Translation defaults match Rive (copy both axes, factor 1, strength 1, no offset)');
assert(await page.locator(card('translation')).count() === 1, 'constraint card rendered');
let w = await world();
near(w.nodes[F.id].x, 110, 0.01, 'unconstrained follower world x');
assert(await page.locator(`${card('translation')} [data-sm="constraint-target"]`).inputValue() === '', 'target select starts at None');
const optCount = await page.locator(`${card('translation')} [data-sm="constraint-target"] option`).count();
assert(optCount === 2, `target list = None + the other layer (${optCount} options; self is never offered)`);
assert(await deselect(), 'Escape clears the selection');
assert(sameRgb(await pixelAt(110, 350), C_F), 'with no target the follower stays at its own position (stage pixel, no selection overlay)');
await ui.shot('02-translation-added');
await selectRow(ui, F.id);

// ---------------------------------------------------------------- 4. pick the ellipse as target -> the rect snaps onto it
await pickTarget('translation', E.id);
d = await doc();
assert(d.nodes[F.id].constraints[0].targetId === E.id, 'target select writes the constraint targetId');
w = await world();
near(w.nodes[F.id].x, 325, 0.01, 'constrained follower world x = target x'); near(w.nodes[F.id].y, 140, 0.01, 'constrained follower world y = target y');
await deselect();
assert(sameRgb(await pixelAt(325, 140), C_F), 'stage: the follower is drawn on top of the target (follower colour at the target centre)');
assert(sameRgb(await pixelAt(110, 350), BG), 'stage: the follower left its old position');
await ui.shot('03-target-set');
await selectRow(ui, F.id);

// ---------------------------------------------------------------- 5. Copy factor X = 0.5
assert(await setField(card('translation'), 'Copy factor X', 0.5), 'Copy factor X field found');
d = await doc();
near(d.nodes[F.id].constraints[0].copyFactor, 0.5, 1e-9, 'Copy factor X writes copyFactor');
near(d.nodes[F.id].constraints[0].copyFactorY, 1, 1e-9, 'Copy factor Y untouched');
w = await world();
near(w.nodes[F.id].x, 162.5, 0.01, 'follower x = target x * copyFactor'); near(w.nodes[F.id].y, 140, 0.01, 'follower y still full copy');
await deselect();
assert(sameRgb(await pixelAt(163, 140), C_F), 'stage: follower drawn at the half-copied x');
assert(sameRgb(await pixelAt(325, 140), C_E), 'stage: the target is visible again at its own centre');

// ---------------------------------------------------------------- 6. Animate mode: key the target X, follower follows
await ui.clickSel('[data-mode="animate"]');
await wait(300);
s = await S_();
assert(s.mode === 'animate', 'animate mode on');
a = await ui.artToPage(325, 140);
await ui.click(a.x, a.y);
s = await S_();
assert(s.sel.length === 1 && s.sel[0] === E.id, 'target ellipse selected on the stage');
assert(await setField('.v2-insp', 'X', 320), 'Transform X field found for the target');
d = await doc();
let animD = d.animations.find((x) => x.id === s.animId);
let tx = animD.tracks.find((t) => t.objectId === E.id && t.property === 'x');
assert(tx && tx.keyframes.length === 1 && tx.keyframes[0].frame === 0 && Math.abs(tx.keyframes[0].value - 320) < 1e-9, 'editing X in Animate mode auto-keys the target at frame 0');
near(d.nodes[E.id].x, 325, 1e-9, 'auto-key leaves the authored target x untouched');
await ui.fillSel('.v2-frame-input', '30');
s = await S_();
near(s.frame, 30, 1e-6, 'frame input seeks to 30');
assert(await setField('.v2-insp', 'X', 420), 'target X edited at frame 30');
d = await doc();
animD = d.animations.find((x) => x.id === s.animId);
tx = animD.tracks.find((t) => t.objectId === E.id && t.property === 'x');
console.log('target x track', JSON.stringify(tx.keyframes.map((k) => [k.frame, k.value])));
assert(tx.keyframes.length === 2 && tx.keyframes[1].frame === 30 && Math.abs(tx.keyframes[1].value - 420) < 1e-9, 'second X key at frame 30');
await ui.fillSel('.v2-frame-input', '15');
s = await S_();
near(s.frame, 15, 1e-6, 'playhead at frame 15');
w = await world();
near(w.nodes[E.id].x, 370, 0.01, 'target world x at frame 15 = 370 (linear 320 -> 420)');
near(w.nodes[F.id].x, 185, 0.01, 'follower world x at frame 15 = 370 * 0.5');
near(w.nodes[F.id].y, 140, 0.01, 'follower world y at frame 15');
assert(sameRgb(await pixelAt(185, 140), C_F), 'stage: follower drawn at x 185 at frame 15');
await ui.shot('04-keyed-target-frame15');

// ---------------------------------------------------------------- 7. key the constraint's own Strength through the Inspector diamond
await selectRow(ui, F.id);
assert(await page.locator(card('translation')).count() === 1, 'selecting the follower shows its constraint card again');
await page.locator('.v2-field:has-text("Strength") .v2-keyd').first().click();
await wait(200);
s = await S_();
d = await doc();
animD = d.animations.find((x) => x.id === s.animId);
const strengthTrack = () => (d.animations.find((x) => x.id === s.animId).tracks.find((t) => t.objectId === con.id && t.property === 'strength'));
let stTr = strengthTrack();
console.log('strength track after diamond', JSON.stringify(stTr && stTr.keyframes.map((k) => [k.frame, k.value])));
assert(stTr && stTr.keyframes.length === 1 && stTr.keyframes[0].frame === 15 && Math.abs(stTr.keyframes[0].value - 1) < 1e-9, 'the Strength diamond keys the constraint object (con.id) at the playhead with its effective value');
assert(await setField(card('translation'), 'Strength', 0.2), 'Strength field found inside the translation card');
d = await doc();
stTr = d.animations.find((x) => x.id === s.animId).tracks.find((t) => t.objectId === con.id && t.property === 'strength');
console.log('strength keys', JSON.stringify(stTr.keyframes.map((k) => [k.frame, k.value])));
assert(stTr.keyframes.length === 1 && Math.abs(stTr.keyframes[0].value - 0.2) < 1e-9, 'editing Strength at frame 15 updates that key');
w = await world();
// A = own position (110,350); B = target * factor (185,140); w = lerp(A, B, strength 0.2)
near(w.nodes[F.id].x, 125, 0.01, 'follower x at strength 0.2 = lerp(110, 185, 0.2)');
near(w.nodes[F.id].y, 308, 0.01, 'follower y at strength 0.2 = lerp(350, 140, 0.2)');
await deselect();
assert(sameRgb(await pixelAt(125, 308), C_F), 'stage: follower drawn at the blended position');
assert(sameRgb(await pixelAt(370, 140), C_E), 'stage: the target shows at its frame-15 position (370,140) again');
assert(sameRgb(await pixelAt(185, 140), BG), 'stage: nothing is left at the full-copy position (185,140)');
await ui.shot('05-strength-keyed');
await selectRow(ui, F.id);

// frame 0: target x = 320 (keyed) -> B.x = 160; a single strength key at frame 15 holds 0.2 for every frame
await ui.fillSel('.v2-frame-input', '0');
w = await world();
near(w.nodes[E.id].x, 320, 0.01, 'frame 0: target world x = 320 (keyed)');
near(w.nodes[F.id].x, 110 + (160 - 110) * 0.2, 0.01, 'frame 0: a single strength key at frame 15 holds 0.2, follower x = lerp(110, 160, 0.2)');

// ---------------------------------------------------------------- 8. back to Design mode: authored values
await ui.clickSel('[data-mode="design"]');
await wait(250);
s = await S_();
assert(s.mode === 'design', 'design mode on');
w = await world();
// authored target (325,140) -> B = (162.5,140); authored strength written by the key edit = 0.2; A = (110,350)
near(w.nodes[F.id].x, 110 + (162.5 - 110) * 0.2, 0.02, 'design mode: follower x from authored values');
near(w.nodes[F.id].y, 350 + (140 - 350) * 0.2, 0.02, 'design mode: follower y from authored values');

// snapshot for the CLI oracle (translation + keyed target + keyed strength)
const snap = await doc();
writeFileSync(join(ROOT, 'rea', 'oracle', 'con-ui-doc.json'), JSON.stringify(snap, null, 1), 'utf8');

// ---------------------------------------------------------------- 9. rotation / scale / transform / distance / followPath cards
await setField(card('translation'), 'Strength', 1); // full strength so the next constraints are easy to read
d = await doc();
near(d.nodes[F.id].constraints[0].strength, 1, 1e-9, 'Strength back to 1 in design mode');

await page.locator('[data-sm="add-constraint-rotation"]').click();
await wait(180);
d = await doc();
let c2 = d.nodes[F.id].constraints[1];
assert(c2 && c2.type === 'rotation' && c2.name === 'Rotation' && c2.copyFactor === 1 && c2.doesCopy === true && c2.targetId === null, 'Rotation card added with Rive defaults');
await pickTarget('rotation', E.id);
assert(await setField(card('rotation'), 'Copy factor', 0.5), 'Rotation Copy factor field found');
await toggleChk('rotation', 'doesCopy');
d = await doc();
assert(d.nodes[F.id].constraints[1].copyFactor === 0.5 && d.nodes[F.id].constraints[1].doesCopy === false, 'Rotation factor + Copy rotation checkbox write the constraint');
await toggleChk('rotation', 'doesCopy');

await page.locator('[data-sm="add-constraint-scale"]').click();
await wait(180);
d = await doc();
let c3 = d.nodes[F.id].constraints[2];
assert(c3 && c3.type === 'scale' && c3.name === 'Scale' && c3.doesCopy === true && c3.doesCopyY === true, 'Scale card added');
await pickTarget('scale', E.id);
assert(await setField(card('scale'), 'Copy factor X', 2), 'Scale Copy factor X field found');
d = await doc();
near(d.nodes[F.id].constraints[2].copyFactor, 2, 1e-9, 'Scale copyFactorX = 2');
w = await world();
// strengths are 1 here (translation was set back to 1 above): Scale copies the target's X scale of 1 times copyFactor 2
near(w.nodes[F.id].sx, 2, 0.001, 'follower world scaleX = target scale (1) x copyFactor (2)');
near(w.nodes[F.id].sy, 1, 0.001, 'follower world scaleY = target scale (1) x copyFactorY (1)');

await page.locator('[data-sm="add-constraint-transform"]').click();
await wait(180);
d = await doc();
let c4 = d.nodes[F.id].constraints[3];
assert(c4 && c4.type === 'transform' && c4.name === 'Transform' && c4.originX === 0 && c4.originY === 0, 'Transform card added');
const beforeTransform = (await world()).nodes[F.id];
await pickTarget('transform', E.id);
w = await world();
// at strength 1 the Transform constraint replaces the follower's world transform with the target's
console.log('before transform', JSON.stringify({ x: r2(beforeTransform.x), y: r2(beforeTransform.y), sx: r2(beforeTransform.sx) }), 'after', JSON.stringify({ x: r2(w.nodes[F.id].x), y: r2(w.nodes[F.id].y), sx: r2(w.nodes[F.id].sx) }));
assert(Math.abs(beforeTransform.x - 162.5) < 0.01 && Math.abs(beforeTransform.y - 140) < 0.01, 'the follower sits at the half-copied target position before Transform is targeted');
near(w.nodes[F.id].x, 325, 0.02, 'transform constraint at strength 1 moves the follower onto the target x');
near(w.nodes[F.id].y, 140, 0.02, 'transform constraint at strength 1 moves the follower onto the target y');
near(w.nodes[F.id].sx, 1, 0.002, 'transform constraint replaces the follower scaleX with the target scale');
assert(await setField(card('transform'), 'Strength', 0.5), 'Transform Strength field found');
w = await world();
near(w.nodes[F.id].x, beforeTransform.x + (325 - beforeTransform.x) * 0.5, 0.02, 'transform constraint at 0.5 strength blends the follower half-way to the target');
near(w.nodes[F.id].sx, beforeTransform.sx + (1 - beforeTransform.sx) * 0.5, 0.002, 'transform strength 0.5 blends the scale too');
await setField(card('transform'), 'Strength', 1);

await page.locator('[data-sm="add-constraint-distance"]').click();
await wait(180);
d = await doc();
let c5 = d.nodes[F.id].constraints[4];
assert(c5 && c5.type === 'distance' && c5.name === 'Distance' && c5.mode === 'closer' && c5.distance === 100, 'Distance card added (closer, 100)');
await pickTarget('distance', E.id);
assert(await setField(card('distance'), 'Distance', 180), 'Distance field found');
await page.locator(`${card('distance')} [data-sm="con-mode"]`).selectOption('further');
await wait(150);
d = await doc();
assert(d.nodes[F.id].constraints[4].distance === 180 && d.nodes[F.id].constraints[4].mode === 'further', 'Distance + mode select write the constraint');
// exact mode (CLI schema 178: closer 0 / further 1 / exact 2): always projects onto the distance circle
const modeOpts = await page.evaluate((sel) => [...document.querySelectorAll(sel)].map((o) => o.value), `${card('distance')} [data-sm="con-mode"] option`);
assert(modeOpts.join() === 'closer,further,exact', 'Mode select offers Closer, Further and Exact');
// The Transform constraint above (strength 1) parks the follower exactly on the target; DistanceConstraint returns
// early when the two coincide (src/constraints/distance_constraint.cpp: currentDistance < 0.001f), so switch the
// Transform strength off while probing the exact circle and restore it afterwards.
assert(await setField(card('transform'), 'Strength', 0), 'Transform Strength field found (back to 0 for the distance check)');
await page.locator(`${card('distance')} [data-sm="con-mode"]`).selectOption('exact');
await wait(150);
d = await doc();
assert(d.nodes[F.id].constraints[4].mode === 'exact', 'Mode select writes mode "exact"');
w = await world();
near(Math.hypot(w.nodes[F.id].x - w.nodes[E.id].x, w.nodes[F.id].y - w.nodes[E.id].y), 180, 0.06, 'exact mode keeps the follower on the circle of radius 180 around the target');
near(w.nodes[F.id].x, 145, 0.06, 'exact mode projects the follower onto the ray from the target through its old position (145, 140)');
assert(await setField(card('transform'), 'Strength', 1), 'Transform Strength field found (restored to 1)');

await page.locator('[data-sm="add-constraint-followPath"]').click();
await wait(180);
d = await doc();
let c6 = d.nodes[F.id].constraints[5];
assert(c6 && c6.type === 'followPath' && c6.name === 'Follow Path' && c6.orient === true && c6.distance === 0, 'Follow Path card added (orient on, distance 0)');
const fpOpts = await page.evaluate((sel) => [...document.querySelectorAll(sel)].map((o) => o.value), `${card('followPath')} [data-sm="constraint-target"] option`);
const ePaths = d.nodes[E.id].paths.map((p) => p.id);
console.log('follow-path targets:', JSON.stringify(fpOpts.map((v) => (v === '' ? 'None' : v === E.id ? 'Ellipse (shape)' : ePaths.includes(v) ? 'Ellipse path' : v))));
assert(fpOpts.includes(E.id) && ePaths.every((pid) => fpOpts.includes(pid)) && fpOpts.length === 2 + ePaths.length, 'Follow Path target list = None + shapes + their paths');
await pickTarget('followPath', ePaths[0]); // target the Path object itself
assert(await setField(card('followPath'), 'Distance', 0.5), 'Follow Path Distance field found');
await wait(150);
w = await world();
const fp = w.nodes[F.id];
console.log('follower on the ellipse path', JSON.stringify({ x: r2(fp.x), y: r2(fp.y) }));
near(((fp.x - 325) / 25) ** 2 + ((fp.y - 140) / 20) ** 2, 1, 0.02, 'follow-path at 50% lands on the target ellipse (path-id target)');
await deselect();
assert(sameRgb(await pixelAt(fp.x, fp.y), C_F), 'stage: follower drawn on the path point');
await ui.shot('06-all-constraints');
await selectRow(ui, F.id);
await toggleChk('followPath', 'orient');
await toggleChk('followPath', 'offset');
d = await doc();
assert(d.nodes[F.id].constraints[5].orient === false && d.nodes[F.id].constraints[5].offset === true, 'Follow Path Orient / own-offset checkboxes write the constraint');
const rml1 = await page.evaluate(() => window.__v2.exportRML());
const rmlTypes = ['TranslationConstraint', 'RotationConstraint', 'ScaleConstraint', 'TransformConstraint', 'DistanceConstraint', 'FollowPathConstraint'].map((t) => (rml1.match(new RegExp(`<${t} `, 'g')) || []).length);
console.log('RML constraints exported:', JSON.stringify(rmlTypes), 'bytes', rml1.length);
assert(rmlTypes.every((n) => n === 1), 'exportRML emits one element of every constraint type');
assert(/<FollowPathConstraint [^>]*targetId="[^"]+"[^>]*distance="0.5"/.test(rml1) || /<FollowPathConstraint [^>]*distance="0.5"/.test(rml1), 'Follow Path distance exported');
assert(/<DistanceConstraint [^>]*modeValue="exact"/.test(rml1), 'Distance exact mode exported as modeValue="exact"');
assert((rml1.match(/<KeyedObject objectId="[^"]+">\s*<KeyedProperty property="strength">/g) || []).length === 1, 'the constraint strength track is exported as a KeyedObject on the constraint id');

// ---------------------------------------------------------------- 10. remove cards: doc + keyed tracks are cleaned up
for (const [type, idx] of [['followPath', 5], ['distance', 4], ['transform', 3]]) {
  await page.locator(`${card(type)} [data-sm="del-constraint"]`).click();
  await wait(150);
  d = await doc();
  assert(d.nodes[F.id].constraints.length === idx && !d.nodes[F.id].constraints.some((c) => c.type === type), `${type} card removed from the document`);
}
await page.locator(`${card('translation')} [data-sm="del-constraint"]`).click();
await wait(180);
d = await doc();
s = await S_();
const left = d.nodes[F.id].constraints.map((c) => c.type);
animD = d.animations.find((x) => x.id === s.animId);
console.log('after deleting Translation:', JSON.stringify({ left, tracks: animD.tracks.map((t) => t.objectId === con.id ? `${t.property}@${con.id}` : t.property) }));
assert(!left.includes('translation'), 'Translation card removed');
assert(!animD.tracks.some((t) => t.objectId === con.id), 'removing a constraint also removes its keyed tracks');
w = await world();
near(w.nodes[F.id].x, 110, 0.02, 'unconstrained follower is back at its own authored x');
near(w.nodes[F.id].y, 350, 0.02, 'unconstrained follower is back at its own authored y');
await ui.shot('07-removed');
await ui.done();

// ---------------------------------------------------------------- 11. CLI oracle for the editor-built snapshot
mkdirSync(join(ROOT, 'rea', 'oracle', 'con-ui-doc'), { recursive: true });
const projDir = join(ROOT, 'rea', 'oracle', 'con-ui-doc');
writeProject(projDir, snap, 'con_ui_doc');
const animName = snap.animations[0].name;
const cliOut = join(projDir, 'cli-f015.png');
const r = runRive([projDir, '--advance=15', `--screenshot=${cliOut}`], { timeout: 60000 });
const built = /built \(([^)]*)\)/.exec(r.stderr)?.[1] || '';
console.log('CLI built:', built, 'status', r.status);
assert(r.status === 0 && /0 errors/.test(built), 'official Rive CLI compiles the editor-built constraint document with 0 errors');
const cloneOut = join(projDir, 'clone-f015.png');
await renderDocFrames({ docUrl: '/rea/oracle/con-ui-doc.json', jobs: [{ anim: animName, frame: 15, out: cloneOut }] });
const diff = diffImages(readPng(cloneOut), readPng(cliOut));
console.log('clone vs CLI at frame 15:', JSON.stringify({ mean: +diff.mean.toFixed(3), pctOver: +diff.pctOver.toFixed(3) }));
assert(diff.mean < 2, `clone render matches the CLI render of the editor-built doc (mean ${diff.mean.toFixed(3)})`);
// the follower really is the red rect at (125,308) in the CLI capture too
const cliImg = readPng(cliOut);
const ci = (Math.round(308) * cliImg.width + Math.round(125)) * 4;
const cliPx = [cliImg.data[ci], cliImg.data[ci + 1], cliImg.data[ci + 2]];
assert(sameRgb(cliPx, C_F), `CLI capture shows the follower at the keyed blended position (rgb ${cliPx.join(',')})`);

// =================================================================================================
// Session 2: IK strength + invert on the rig test document
// =================================================================================================
const rigDoc = buildRigTestDoc();
S.ensureIds(rigDoc);
const foreId = Object.values(rigDoc.nodes).find((n) => n.name === 'Fore').id;
const ui2 = await openEditor({ name: 'constraints-ik', url: '/editor?fresh=1', doc: rigDoc, width: 1700, height: 1000 });
const p2 = ui2.page;
const w2 = (ms) => p2.waitForTimeout(ms);
const doc2 = () => p2.evaluate(() => JSON.parse(JSON.stringify(window.__editor.state.doc)));
/** IK solve state + the skinned Arm's world centroid (the artwork the user sees) for the current mode/frame. */
const world2 = () => p2.evaluate(async (root) => {
  const M = await import(`${root}/src/editor/scene/index.js`);
  const st = window.__editor.state;
  const opts = st.mode === 'animate' && st.animId ? { animationId: st.animId, frame: st.frame } : {};
  const rc = M.buildRenderContext(st.doc, opts);
  const ikRot = {}; if (rc.ikRot) for (const [k, v] of rc.ikRot) ikRot[k] = v;
  const armNode = Object.values(st.doc.nodes).find((n) => n.name === 'Arm');
  let a = 0; let cx = 0; let cy = 0;
  for (const c of M.shapeSkinnedWorldContours(armNode, rc)) {
    const pts = c.verts || [];
    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i]; const q = pts[(i + 1) % pts.length];
      const cr = p.x * q.y - q.x * p.y; a += cr; cx += (p.x + q.x) * cr; cy += (p.y + q.y) * cr;
    }
  }
  return { ikRot, arm: { x: cx / (3 * a), y: cy / (3 * a) }, frame: st.frame, mode: st.mode };
}, STATIC);
await w2(300);
await selectRow(ui2, foreId);
let s2 = await ui2.state();
assert(s2.sel.length === 1 && s2.sel[0] === foreId, 'Fore bone selected from the Hierarchy');
assert(await p2.locator('#ik-strength').count() === 1, 'Rig section shows an IK Strength field');
assert(await p2.locator('#ik-strength').inputValue() === '1', 'IK Strength starts at 1');
let ww = await world2();
const authored = rigDoc.nodes[foreId].rotation;
assert(Math.abs(ww.ikRot[foreId] - authored) > 0.1, 'at strength 1 the solver bends the forearm away from its FK rotation');
const armIk = ww.arm;
console.log('arm centroid with IK', JSON.stringify({ x: r2(armIk.x), y: r2(armIk.y) }));
await ui2.shot('01-ik-strength-1');

await ui2.fillSel('#ik-strength', '0');
await w2(200);
let d2 = await doc2();
near(d2.nodes[foreId].ik.strength, 0, 1e-9, 'Strength field writes ik.strength');
ww = await world2();
near(ww.ikRot[foreId], authored, 1e-9, 'strength 0 = pure FK (solver keeps the authored rotation)');
const armFk = ww.arm;
const armShift = Math.hypot(armFk.x - armIk.x, armFk.y - armIk.y);
console.log('arm centroid with strength 0 (FK)', JSON.stringify({ x: r2(armFk.x), y: r2(armFk.y) }), 'shift', r2(armShift));
assert(armShift > 10, `the skinned artwork visibly moves from the IK pose to the FK pose at strength 0 (centroid shift ${armShift.toFixed(1)}px)`);
await ui2.shot('02-ik-strength-0');

await ui2.fillSel('#ik-strength', '1');
await w2(200);
ww = await world2();
assert(Math.abs(ww.ikRot[foreId] - authored) > 0.1, 'strength back to 1 solves again');
near(Math.hypot(ww.arm.x - armIk.x, ww.arm.y - armIk.y), 0, 0.01, 'arm centroid returns to the IK pose');

// invert toggles the authored flag (no track yet)
await p2.locator('[data-rig="invert"]').click();
await w2(180);
d2 = await doc2();
assert(d2.nodes[foreId].ik.invertDirection === true, 'Invert checkbox sets ik.invertDirection');
await p2.locator('[data-rig="invert"]').click();
await w2(180);
d2 = await doc2();
assert(d2.nodes[foreId].ik.invertDirection === false, 'Invert checkbox clears ik.invertDirection');

// key strength in Animate mode
await ui2.clickSel('[data-mode="animate"]');
await w2(300);
assert((await ui2.state()).mode === 'animate', 'animate mode on (rig doc)');
ww = await world2();
const fullAngle = ww.ikRot[foreId];
await p2.locator('.v2-field:has(#ik-strength) .v2-keyd').click();
await w2(220);
s2 = await ui2.state();
d2 = await doc2();
const ikTrack = (dd, property) => dd.animations.find((x) => x.id === s2.animId).tracks.find((t) => t.objectId === d2.nodes[foreId].ik.id && t.property === property);
let tr = ikTrack(d2, 'strength');
console.log('IK strength track', JSON.stringify(tr && tr.keyframes.map((k) => [k.frame, k.value])), 'ik.id', d2.nodes[foreId].ik.id);
assert(tr && tr.keyframes.length === 1 && tr.keyframes[0].frame === 0 && Math.abs(tr.keyframes[0].value - 1) < 1e-9, 'Strength diamond keys the IKConstraint (ik.id) at frame 0 with value 1');
await ui2.fillSel('.v2-frame-input', '30');
await ui2.fillSel('#ik-strength', '0.5');
await w2(220);
d2 = await doc2();
tr = ikTrack(d2, 'strength');
console.log('IK strength keys', JSON.stringify(tr.keyframes.map((k) => [k.frame, k.value])));
assert(tr.keyframes.length === 2 && tr.keyframes[1].frame === 30 && Math.abs(tr.keyframes[1].value - 0.5) < 1e-9, 'editing Strength at frame 30 adds a 0.5 key');
ww = await world2();
// The solver blends every bone of the chain from FK toward its solved local angle, so check the frame-30 pose
// against the same runtime solving the SAME document with strength authored as 0.5 (no keyed strength), and
// against the full solve (strength 1, no key) at frame 30.
const ikWith = (strength) => p2.evaluate(async ([root, sVal]) => {
  const M = await import(`${root}/src/editor/scene/index.js`);
  const st = window.__editor.state;
  const dd = JSON.parse(JSON.stringify(st.doc));
  const fore = Object.values(dd.nodes).find((n) => n.name === 'Fore');
  // drop only the strength track and author the requested strength (invertDirection is still keyed at 30: true)
  for (const a of dd.animations || []) a.tracks = a.tracks.filter((t) => !(t.objectId === fore.ik.id && t.property === 'strength'));
  fore.ik.strength = sVal;
  const rc = M.buildRenderContext(dd, { animationId: st.animId, frame: st.frame });
  return rc.ikRot ? rc.ikRot.get(fore.id) : null;
}, [STATIC, strength]);
const authored05 = await ikWith(0.5);
const full30 = await ikWith(1);
const fk30 = await ikWith(0);
console.log('IK frame 30', JSON.stringify({ keyed05: ww.ikRot[foreId], authored05, full30, fk30 }));
near(ww.ikRot[foreId], authored05, 1e-9, 'frame 30: a keyed strength of 0.5 gives exactly the pose of an authored strength 0.5');
near(fk30 == null ? authored : fk30, authored, 1e-9, 'strength 0 at frame 30 is the plain FK pose');
const frac = S.wrapAngleDiff(full30 - fk30) !== 0 ? S.wrapAngleDiff(ww.ikRot[foreId] - fk30) / S.wrapAngleDiff(full30 - fk30) : 0;
assert(Math.abs(frac - 0.5) < 0.02, `frame 30: forearm rotation is half-way from FK toward the full solve (fraction ${frac.toFixed(4)})`);
await ui2.shot('03-ik-strength-keyed');

// keyed invertDirection: back to frame 0, key false through the diamond next to Invert, then toggle at 30
await ui2.fillSel('.v2-frame-input', '0');
await w2(180);
assert(await p2.locator('[data-rig="invert"]').isChecked() === false, 'at frame 0 the Invert checkbox is off');
await p2.locator('.v2-field:has([data-rig="invert"]) .v2-keyd').click();
await w2(200);
d2 = await doc2();
let ti = ikTrack(d2, 'invertDirection');
assert(ti && ti.keyframes.length === 1 && ti.keyframes[0].frame === 0 && ti.keyframes[0].value === false, 'Invert diamond keys invertDirection (false) at frame 0');
await ui2.fillSel('.v2-frame-input', '30');
await w2(180);
assert(await p2.locator('[data-rig="invert"]').isChecked() === false, 'at frame 30 (before any key there) Invert is still off');
await p2.locator('[data-rig="invert"]').click();
await w2(200);
d2 = await doc2();
ti = ikTrack(d2, 'invertDirection');
console.log('IK invert keys', JSON.stringify(ti && ti.keyframes.map((k) => [k.frame, k.value])));
assert(ti && ti.keyframes.length === 2 && ti.keyframes[1].frame === 30 && ti.keyframes[1].value === true, 'toggling Invert at frame 30 updates the keyed invertDirection');
assert(await p2.locator('[data-rig="invert"]').isChecked() === true, 'Invert checkbox reflects the keyed value at frame 30');

const xml2 = await p2.evaluate(() => window.__v2.exportRML());
const ikMatch = /<IKConstraint targetId="[^"]+" parentBoneCount="1"[^>]*id="([^"]+)"/.exec(xml2);
const kObj = ikMatch ? new RegExp(`<KeyedObject objectId="${ikMatch[1]}">[\\s\\S]*?property="strength"[\\s\\S]*?property="invertDirection"`).test(xml2) : false;
console.log('RML IK:', JSON.stringify({ ikId: ikMatch && ikMatch[1], keyedBoth: kObj, invertKeyBool: /KeyFrameBool value="true"/.test(xml2) }));
assert(ikMatch && kObj && /KeyFrameBool value="true"/.test(xml2), 'editor exportRML keys strength + invertDirection on the IKConstraint id (KeyFrameBool for invertDirection)');
await ui2.done();

console.log(failures ? `\nFAILURES: ${failures}` : '\nall constraints UI checks passed');
