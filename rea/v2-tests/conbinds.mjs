// Constraint data-binding UI test (real mouse/keyboard input, fresh document):
//   draw an ellipse E (target) and a rect F (follower) on the stage, add a Translation constraint on F and pick
//   E as its target, enter State mode, add a state machine + an Animation state and connect Entry -> state,
//   select F, open Data Binding, bind the constraint's Strength (propertyKey 172) to a new view model Number
//   property, drive the preview control (0 -> 0.5), bind Copy factor X (182) too, check the runtime overrides,
//   the scene module's world matrices and the stage pixels, check the exported RML carries the right
//   DataBindContext keys, delete a binding, and change a binding's property through the row select.
// Run: node rea/v2-tests/conbinds.mjs   (needs `npm run build`, rea/ensure-servers.ps1)
import { openEditor } from '../v2-drive.mjs';
import { decodePng } from '../tools/png.mjs';
import * as S from '../../src/editor/scene/index.js';

let failures = 0;
const assert = (cond, msg) => { if (!cond) { failures += 1; console.error('FAIL -', msg); process.exitCode = 1; } else console.log('ok -', msg); };
const near = (a, b, eps, msg) => assert(Math.abs(a - b) <= eps, `${msg} (${Number(a).toFixed(4)} vs ${Number(b).toFixed(4)})`);
const STATIC = 'http://127.0.0.1:4183';

const ui = await openEditor({ name: 'conbinds', url: '/editor?fresh=1', width: 1700, height: 1000 });
const { page } = ui;
const wait = (ms) => page.waitForTimeout(ms);
const S_ = () => ui.state();
const doc = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__editor.state.doc)));
const overrides = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__v2.overrides())));
const live = () => page.evaluate(() => window.__v2.machineState());
const rml = () => page.evaluate(() => window.__v2.exportRML());
const select = async (ids) => { await page.evaluate((x) => window.__editor.select(x), ids); await wait(260); };
const BG = [40, 40, 40]; // starter artboard fill #282828 (matches the real editor's new artboard)
const card = (type) => `[data-sm="constraint-card"][data-con-type="${type}"]`;
const GROUP = '[data-sm="con-bind-group"]';
const ROW = '[data-sm="con-bind-row"]';
const fillRgb = (d, id) => { const p = (d.nodes[id].paints || []).find((x) => x.kind === 'fill'); const c = S.parseColor(p.source.color); return { c: [c.r, c.g, c.b], hex: p.source.color }; };
const sameRgb = (a, b, tol = 6) => !!a && !!b && Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;
const rgb = (a) => (a ? `rgb(${a.join(',')})` : 'none');

/** World transforms of every node as the scene module computes them with the live runtime overrides. */
const world = () => page.evaluate(async (root) => {
  const M = await import(`${root}/src/editor/scene/index.js`);
  const st = window.__editor.state;
  const rc = M.buildRenderContext(st.doc, { overrides: (st.mode === 'state' && window.__v2.overrides()) || {} });
  const nodes = {};
  for (const id of Object.keys(st.doc.nodes)) { const c = M.decompose(rc.worldMatrix(id)); nodes[id] = { x: c.x, y: c.y }; }
  return nodes;
}, STATIC);
/** Screenshot the live page and read the pixel at an artboard point. */
async function pixelAt(ax, ay) {
  const p = await ui.artToPage(ax, ay);
  const img = decodePng(await page.screenshot());
  const px = Math.max(0, Math.min(img.width - 1, Math.round(p.x)));
  const py = Math.max(0, Math.min(img.height - 1, Math.round(p.y)));
  const i = (py * img.width + px) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}
const isOpen = async (id) => (await page.locator(`[data-sm="${id}"]`).first().getAttribute('data-open')) === '1';
async function ensureOpen(id) {
  if (!(await page.locator(`[data-sm="${id}"]`).count())) return false;
  if (!(await isOpen(id))) { await page.locator(`[data-sm="${id}"] .v2-section-head`).click(); await wait(240); }
  return isOpen(id);
}
const nodeEl = (id) => page.locator(`[data-sm="node"][data-state-id="${id}"]`);
/** Type a number into the preview side panel's control for the given view model property. */
async function typePreviewNumber(vmId, propId, text) {
  const field = page.locator(`[data-sm="side"] [data-sm="vm-ctl-group"][data-id="${vmId}"] [data-sm="vm-ctl"][data-id="${propId}"] input.v2-input`);
  await field.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(String(text));
  await page.keyboard.press('Enter');
  await wait(320);
}
const conElement = (xml) => {
  const m = /<TranslationConstraint[^>]*>([\s\S]*?)<\/TranslationConstraint>/.exec(xml);
  return m ? m[1] : null;
};

await wait(300);
let s = await S_();
assert(Object.keys(s.doc.nodes).length === 0 && s.doc.artboard.width === 500, 'fresh 500x500 document loaded');

// ------------------------------------------------------------------ 1. draw E (target) and F (follower), add the constraint
await ui.clickSel('[data-tool="ellipse"]');
let a = await ui.artToPage(300, 120); let b = await ui.artToPage(350, 160);
await ui.drag(a.x, a.y, b.x, b.y);
await ui.clickSel('[data-tool="rect"]');
a = await ui.artToPage(80, 330); b = await ui.artToPage(140, 370);
await ui.drag(a.x, a.y, b.x, b.y);
let d = await doc();
const E = Object.values(d.nodes).find((n) => n.type === 'shape' && (n.paths || []).some((p) => p.type === 'ellipse'));
const F = Object.values(d.nodes).find((n) => n.type === 'shape' && (n.paths || []).some((p) => p.type === 'rect'));
assert(E && Math.abs(E.x - 325) < 2 && Math.abs(E.y - 140) < 2, 'ellipse drawn centred at (325,140)');
assert(F && Math.abs(F.x - 110) < 2 && Math.abs(F.y - 350) < 2, 'rect drawn centred at (110,350)');
const C_E = fillRgb(d, E.id); const C_F = fillRgb(d, F.id);
assert(C_E.c.join() !== C_F.c.join(), 'target and follower have distinct fills');
await page.locator('[data-sm="add-constraint-translation"]').click();
await wait(180);
await page.locator(`${card('translation')} [data-sm="constraint-target"]`).selectOption(E.id);
await wait(180);
d = await doc();
const con = d.nodes[F.id].constraints && d.nodes[F.id].constraints[0];
assert(con && con.type === 'translation' && con.targetId === E.id, 'Translation constraint on F targets E');
assert(Array.isArray(con.binds) && con.binds.length === 0, 'a fresh constraint has an empty binds array');
await ui.shot('01-constrained');

// ------------------------------------------------------------------ 1b. stage gizmo: selected follower -> constraint target
// F is selected with the select tool and has a Translation constraint targeting E, so the stage links the two:
// a dashed connector, a ring + crosshair on the target and a label pill naming the constraint and the target.
const gizLinks = await page.evaluate(() => window.__stage.links.map((l) => ({ from: l.fromId, to: l.targetId, kind: l.kind, name: l.name, fx: l.fx, fy: l.fy, tx: l.tx, ty: l.ty })));
assert(gizLinks.length === 1 && gizLinks[0].from === F.id && gizLinks[0].to === E.id && gizLinks[0].kind === 'translation' && gizLinks[0].name === 'Translation', 'stage links F -> E for its Translation constraint');
near(gizLinks[0].tx, E.x, 0.02, 'link target sits on E\'s world origin'); near(gizLinks[0].ty, E.y, 0.02, 'link target y = E y');
const pxOf = (img, x, y) => { const i = (Math.round(y) * img.width + Math.round(x)) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
const pE = await ui.artToPage(E.x, E.y);
let gizImg = decodePng(await page.screenshot());
const pillPx = pxOf(gizImg, pE.x + 15, pE.y - 23);
assert(pillPx[0] < 50 && pillPx[1] < 50 && pillPx[2] < 60, `target label pill is drawn above-right of the target ring (pixel ${pillPx.join(',')})`);
const ringPx = pxOf(gizImg, pE.x + 7, pE.y);
const innerPx = pxOf(gizImg, pE.x + 7, pE.y + 4); // inside the ring, off the crosshair: the target's own fill
assert(ringPx[2] - ringPx[1] > innerPx[2] - innerPx[1] + 25, `violet target ring/crosshair is drawn at radius 7 around the target (ring pixel ${ringPx.join(',')} vs fill ${innerPx.join(',')})`);
await ui.shot('01b-gizmo-link');
// a covering shape on top of the target: a plain click would hit the cover, the target marker must win
await ui.clickSel('[data-tool="rect"]');
let ca = await ui.artToPage(318, 128); let cb = await ui.artToPage(332, 142);
await ui.drag(ca.x, ca.y, cb.x, cb.y);
d = await doc();
const coverG = Object.values(d.nodes).find((n) => n.type === 'shape' && (n.paths || []).some((p) => p.type === 'rect') && Math.abs(n.x - 325) < 2);
assert(coverG && coverG.id !== F.id, 'covering rect drawn on top of the target');
await select([F.id]);
assert((await page.evaluate(() => window.__stage.links.length)) === 1, 're-selecting F brings the link back');
let pp = await ui.artToPage(E.x, E.y);
await page.mouse.click(pp.x, pp.y);
await wait(260);
s = await S_();
assert(s.sel.length === 1 && s.sel[0] === E.id, 'clicking the target marker selects the constraint target, not the shape covering it');
assert((await page.evaluate(() => window.__stage.links.length)) === 0, 'the target (no constraints of its own) has no links');
// remove the cover by keyboard (canvas focused) so the rest of the flow sees the original two shapes
await select([coverG.id]);
await page.evaluate(() => document.querySelector('canvas').focus());
await page.keyboard.press('Delete');
await wait(220);
d = await doc();
assert(!d.nodes[coverG.id] && d.nodes[F.id] && d.nodes[E.id], 'cover removed with Delete; E and F remain');
await select([F.id]);

// ------------------------------------------------------------------ 2. State mode: machine + animation state + Entry -> state
await ui.clickSel('[data-mode="state"]');
await wait(420);
s = await S_();
assert(s.mode === 'state', 'State mode on');
await page.locator('[data-sm="add-machine"]').first().click();
await wait(280);
await page.locator('[data-sm="add-state-animation"]').first().click();
await wait(280);
d = await doc();
let sm = d.stateMachines[0]; let layer = sm.layers[0];
const entryId = layer.entry.id; const animStateId = layer.states[0].id;
assert(layer.states.length === 1 && layer.states[0].type === 'animation' && layer.states[0].animationId === d.animations[0].id, 'animation state created playing Timeline 1');
await nodeEl(entryId).click(); await wait(140);
await page.locator('[data-sm="connect"]').click(); await wait(140);
await nodeEl(animStateId).click(); await wait(260);
d = await doc(); layer = d.stateMachines[0].layers[0];
assert(layer.entry.transitions.length === 1 && layer.entry.transitions[0].to === animStateId, 'Entry -> Animation transition added');
await wait(300);
const lv = await live();
assert(lv && lv.layers[0].stateId === animStateId, 'preview runtime is playing the animation state');
let ov = await overrides();
assert(ov && !ov[con.id], 'no override for the constraint before any bind');
let w = await world();
near(w[F.id].x, 325, 0.02, 'unbound: follower world x = target x (full copy, strength 1)');
near(w[F.id].y, 140, 0.02, 'unbound: follower world y = target y');

// ------------------------------------------------------------------ 3. select F: the constraint bind group is offered
await select([F.id]);
assert(await page.locator('[data-sm="sec-binds"]').count() === 1, 'Data Binding section exists in the State inspector');
assert(await ensureOpen('sec-binds'), 'Data Binding section is open');
assert(await page.locator(GROUP).count() === 1, 'one constraint bind group is rendered for F\'s Translation constraint');
assert(await page.locator(GROUP).getAttribute('data-id') === con.id, 'the group is tied to the constraint id');
assert((await page.locator(`${GROUP} .sm-sub`).textContent()).startsWith('Translation'), 'the group is labelled Translation');
assert((await page.locator('[data-sm="sec-binds"] .sm-badge').first().textContent()) === '0', 'badge starts at 0');
const propSel = page.locator('#con-bind-prop');
assert(await propSel.count() === 1 && await page.locator('[data-sm="add-con-bind"]').count() === 1, 'constraint bind add line rendered');
const propOpts = await propSel.locator('option').evaluateAll((els) => els.map((e) => e.value));
console.log('bindable props:', JSON.stringify(propOpts));
assert(propOpts.join() === 'strength,copyFactor,copyFactorY,minValue,maxValue,minValueY,maxValueY', 'Translation offers strength, copy factors and limits');
assert(!propOpts.includes('offset') && !propOpts.includes('targetId'), 'offset (188) and targetId (173) are not offered as bindable');
assert(await propSel.inputValue() === 'strength', 'the add line starts on strength');
assert(!(await page.locator('[data-sm="add-con-bind"]').isDisabled()), '+ Bind is enabled');
assert(await page.locator(ROW).count() === 0, 'no bind rows yet');
await ui.shot('02-bind-group');

// ------------------------------------------------------------------ 4. + Bind strength -> new Number property
await page.locator('[data-sm="add-con-bind"]').click();
await wait(320);
d = await doc();
let conD = d.nodes[F.id].constraints[0];
assert(conD.binds.length === 1 && conD.binds[0].property === 'strength', 'clicking + Bind adds a strength bind');
let vm = (d.viewModels || [])[0];
assert(d.viewModels.length === 1 && vm.properties.length === 1 && vm.properties[0].type === 'number', 'a view model with one Number property is created');
const prop = vm.properties[0];
assert(conD.binds[0].vmId === vm.id && conD.binds[0].propertyId === prop.id, 'the bind points at the new Number property');
assert(vm.instances[0].values[prop.id] === 0, 'the default instance value is 0');
assert(d.artboard.viewModelId === vm.id && d.artboard.viewModelInstanceId === vm.instances[0].id, 'the artboard is bound to the new view model + its default instance');
assert(await page.locator(ROW).count() === 1 && await page.locator(`${ROW} [data-sm="del-con-bind"]`).count() === 1, 'one bind row with a delete button is rendered');
assert(await page.locator(`${ROW} select`).first().inputValue() === 'strength', 'the row shows the bound property (strength)');
assert(await page.locator(`${ROW} select`).nth(1).inputValue() === `${vm.id}:${prop.id}`, 'the row shows the bound view model property');
assert((await page.locator('[data-sm="sec-binds"] .sm-badge').first().textContent()) === '1', 'the section badge counts the constraint bind');
ov = await overrides();
assert(ov && ov[con.id] && ov[con.id].strength === 0, 'the runtime reports overrides[constraint.id].strength = 0 (the property default)');
w = await world();
near(w[F.id].x, 110, 0.02, 'strength 0: the follower stays at its own x');
near(w[F.id].y, 350, 0.02, 'strength 0: the follower stays at its own y');
await ui.shot('03-bound-strength-zero');

// ------------------------------------------------------------------ 5. drive the preview control to 0.5
const ctl = page.locator(`[data-sm="side"] [data-sm="vm-ctl-group"][data-id="${vm.id}"] [data-sm="vm-ctl"][data-id="${prop.id}"]`);
assert(await ctl.count() === 1 && await ctl.locator('input.v2-input').count() === 1, 'the preview side panel renders a number control for the new property');
await typePreviewNumber(vm.id, prop.id, 0.5);
ov = await overrides();
assert(ov[con.id] && ov[con.id].strength === 0.5, 'typing 0.5 in the preview control sets overrides[constraint.id].strength = 0.5');
w = await world();
// A = own position (110,350); B = target (325,140); w = lerp(A, B, 0.5)
near(w[F.id].x, 217.5, 0.02, 'follower world x = lerp(110, 325, 0.5) = 217.5');
near(w[F.id].y, 245, 0.02, 'follower world y = lerp(350, 140, 0.5) = 245');
await select([]);
assert(sameRgb(await pixelAt(218, 245), C_F.c, 8), `stage: follower drawn at the blended position (${rgb(C_F.c)} expected, got ${rgb(await pixelAt(218, 245))})`);
// (110,350) is near the bottom of the artboard and can sit under the State panel; what matters is that the
// follower colour is no longer drawn there (the panel shows its own dark colour instead).
assert(!sameRgb(await pixelAt(110, 350), C_F.c, 8), `stage: follower no longer drawn at its old position (got ${rgb(await pixelAt(110, 350))})`);
assert(sameRgb(await pixelAt(325, 140), C_E.c, 8), `stage: target visible at its own centre (got ${rgb(await pixelAt(325, 140))})`);
await ui.shot('04-strength-half');

// doc values are untouched by preview edits
d = await doc();
assert(d.nodes[F.id].constraints[0].strength === 1 && d.viewModels[0].instances[0].values[prop.id] === 0, 'preview edits change the runtime only (authored strength 1, instance default 0)');

// ------------------------------------------------------------------ 6. second bind: copyFactor -> reuses the same Number property
await select([F.id]);
await ensureOpen('sec-binds');
await page.locator('#con-bind-prop').selectOption('copyFactor');
await wait(160);
await page.locator('[data-sm="add-con-bind"]').click();
await wait(320);
d = await doc();
conD = d.nodes[F.id].constraints[0];
assert(conD.binds.length === 2 && conD.binds[1].property === 'copyFactor', 'a second bind row binds copyFactor');
assert(d.viewModels.length === 1 && d.viewModels[0].properties.length === 1, 'the existing Number property is reused (no duplicate view model / property)');
assert(conD.binds[1].vmId === vm.id && conD.binds[1].propertyId === prop.id, 'copyFactor binds to the same Number property');
assert(await page.locator(ROW).count() === 2, 'two bind rows are rendered');
assert((await page.locator('[data-sm="sec-binds"] .sm-badge').first().textContent()) === '2', 'badge counts both constraint binds');
await page.locator(GROUP).scrollIntoViewIfNeeded();
await wait(160);
await ui.shot('03b-two-binds-panel');
ov = await overrides();
assert(ov[con.id] && ov[con.id].strength === 0 && ov[con.id].copyFactor === 0, 'the restarted preview reports strength 0 and copyFactor 0');
w = await world();
near(w[F.id].x, 110, 0.02, 'strength 0: follower back at its own x');

// export with both binds: DataBindContext children with keys 172 and 182
let xml = await rml();
let el = conElement(xml);
assert(!!el, 'exported RML opens <TranslationConstraint> with children');
assert(el.includes('propertyKey="172"') && el.includes('propertyKey="182"'), 'RML emits propertyKey 172 (strength) and 182 (copyFactor)');
assert((el.match(/<DataBindContext /g) || []).length === 2, 'exactly two DataBindContext children on the constraint');
const srcPaths = [...el.matchAll(/sourcePathIds="(\d+:\d+)-(\d+:\d+)"/g)].map((m) => [m[1], m[2]]);
assert(srcPaths.length === 2 && srcPaths[0][0] === srcPaths[1][0] && srcPaths[0][1] === srcPaths[1][1], 'both binds share one RML sourcePathIds (view model - property)');
assert(xml.includes(`<ViewModelInstanceNumber propertyValue="0" viewModelPropertyId="${srcPaths[0][1]}"/>`), 'sourcePathIds point at the new Number property, exported with its instance default 0');
assert(new RegExp(`<ViewModelPropertyNumber name="${prop.name}" id="\\d+:\\d+"/>`).test(xml), 'RML keeps the Number property definition');
assert(!el.includes('propertyKey="188"'), 'no offset (188) key is emitted');

// drive the preview to 0.5: strength 0.5 and copyFactor 0.5
await typePreviewNumber(vm.id, prop.id, 0.5);
ov = await overrides();
assert(ov[con.id] && ov[con.id].strength === 0.5 && ov[con.id].copyFactor === 0.5, 'preview control drives both bound properties (0.5 / 0.5)');
w = await world();
// B = (T.x * 0.5, T.y * 1) = (162.5, 140); A = (110, 350); w = lerp(A, B, 0.5) = (136.25, 245)
near(w[F.id].x, 136.25, 0.02, 'follower world x = lerp(110, 325 * 0.5, 0.5) = 136.25');
near(w[F.id].y, 245, 0.02, 'follower world y = lerp(350, 140 * 1, 0.5) = 245');
await select([]);
assert(sameRgb(await pixelAt(136, 245), C_F.c, 8), `stage: follower drawn at the half-copied position (got ${rgb(await pixelAt(136, 245))})`);
assert(sameRgb(await pixelAt(218, 245), BG, 8), `stage: nothing left at the old blended position (got ${rgb(await pixelAt(218, 245))})`);
await ui.shot('05-strength-and-copy-half');

// ------------------------------------------------------------------ 7. delete the copyFactor binding
await select([F.id]);
await ensureOpen('sec-binds');
assert(await page.locator(`${ROW}[data-idx="1"] select`).first().inputValue() === 'copyFactor', 'the second row shows copyFactor');
await page.locator(`${ROW}[data-idx="1"] [data-sm="del-con-bind"]`).click();
await wait(320);
d = await doc();
conD = d.nodes[F.id].constraints[0];
assert(conD.binds.length === 1 && conD.binds[0].property === 'strength', 'the delete button removes only the copyFactor bind');
assert(await page.locator(ROW).count() === 1, 'one bind row remains');
assert((await page.locator('[data-sm="sec-binds"] .sm-badge').first().textContent()) === '1', 'badge drops to 1');
ov = await overrides();
assert(ov[con.id] && ov[con.id].strength === 0 && ov[con.id].copyFactor === undefined, 'copyFactor override is gone after deleting the bind');
xml = await rml();
el = conElement(xml);
assert(el.includes('propertyKey="172"') && !el.includes('propertyKey="182"') && (el.match(/<DataBindContext /g) || []).length === 1, 'RML keeps 172 and drops 182');

// ------------------------------------------------------------------ 8. change the bound property through the row select
await page.locator(`${ROW}[data-idx="0"] select`).first().selectOption('minValue');
await wait(320);
d = await doc();
conD = d.nodes[F.id].constraints[0];
assert(conD.binds.length === 1 && conD.binds[0].property === 'minValue' && conD.binds[0].vmId === vm.id && conD.binds[0].propertyId === prop.id, 'the row select rewrites the bound property (strength -> minValue) keeping the view model property');
xml = await rml();
el = conElement(xml);
assert(el.includes('propertyKey="183"') && !el.includes('propertyKey="172"'), 'RML now emits propertyKey 183 (minValue)');
await page.locator(`${ROW}[data-idx="0"] select`).first().selectOption('strength');
await wait(320);
d = await doc();
assert(d.nodes[F.id].constraints[0].binds[0].property === 'strength', 'switching back restores the strength bind');
await typePreviewNumber(vm.id, prop.id, 0.5);
w = await world();
near(w[F.id].x, 217.5, 0.02, 'strength 0.5 again: follower world x = 217.5');
await ui.shot('06-final');

await ui.done();
assert(ui.pageErrors.length === 0, 'no page errors');
assert(ui.consoleErrors.filter((t) => !/fonts\.googleapis|fonts\.gstatic|ERR_NAME_NOT_RESOLVED|net::ERR/.test(t)).length === 0, 'no console errors');
console.log(failures ? `conbinds UI test: ${failures} FAILED` : 'conbinds UI test: all passed');
