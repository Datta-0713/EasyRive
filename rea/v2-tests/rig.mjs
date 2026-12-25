// Rigging in the v2 editor with real mouse/keyboard input:
// draw a bone, add a child bone from the Hierarchy footer, draw a points path with the pen,
// bind shape to both bones (skin + auto weights), drag the child bone on the stage and check the
// artwork deforms, undo, add an IK target shape, point the child bone's IK at it, toggle "Invert",
// drag the target and check the chain follows. Saves the editor-built doc to rea/oracle/rig-ui-doc.json
// so the official Rive CLI can build + render it (oracle validation of the editor's own rig).
// Run: node rea/v2-tests/rig.mjs   (needs the SPA server on 4182 + built dist)
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openEditor, ROOT } from '../v2-drive.mjs';
import * as S from '../../src/editor/scene/index.js';

const ui = await openEditor({ name: 'rig', url: '/editor?fresh=1', width: 1700, height: 1000 });
const { page } = ui;
const assert = (cond, msg) => { if (!cond) { console.error('ASSERT FAILED:', msg); process.exitCode = 1; } else { console.log('ok -', msg); } };
const P = async (x, y) => ui.artToPage(x, y);
const S_ = () => ui.state();
const near = (a, b, eps, msg) => assert(Math.abs(a - b) <= eps, `${msg} (${Number(a).toFixed(4)} vs ${Number(b).toFixed(4)})`);
const r2 = (v) => Math.round(v * 100) / 100;
const shiftClick = async (sel) => { await page.keyboard.down('Shift'); try { await ui.clickSel(sel); } finally { await page.keyboard.up('Shift'); } await page.waitForTimeout(80); };
const rigSection = () => page.evaluate(() => {
  const sec = [...document.querySelectorAll('.v2-insp .v2-section')].find((s) => s.querySelector('.v2-section-title')?.textContent === 'Bone & IK');
  if (!sec) return null;
  return {
    addChild: !!sec.querySelector('[data-rig="add-child-bone"]'),
    select: !!sec.querySelector('select'),
    invert: !!sec.querySelector('[data-rig="invert"]'),
    hint: (sec.querySelector('.v2-hint')?.textContent || '').trim(),
  };
});

await page.waitForTimeout(400);
let s = await S_();
assert(Object.keys(s.doc.nodes).length === 0 && s.doc.artboard.width === 500, 'fresh 500x500 document loaded');

// ---------------------------------------------------------------- 1. root bone by dragging the bone tool
await ui.clickSel('[data-tool="bone"]');
assert((await S_()).tool === 'bone', 'bone tool active');
let a = await P(120, 200); let b = await P(260, 200);
await ui.drag(a.x, a.y, b.x, b.y);
s = await S_();
const root = Object.values(s.doc.nodes).find((n) => n.type === 'bone');
console.log('root bone', JSON.stringify({ id: root.id, x: r2(root.x), y: r2(root.y), w: r2(root.w), rotation: r2(root.rotation), parent: root.parent }));
assert(root && root.parent === null, 'root bone created at artboard level');
near(root.w, 140, 3, 'root bone length = dragged length');
near(root.x, 120, 3, 'root bone base x'); near(root.y, 200, 3, 'root bone base y'); near(root.rotation, 0, 0.03, 'root bone points along +x');
assert(s.sel.length === 1 && s.sel[0] === root.id, 'new bone is selected');
assert(s.tool === 'select', 'tool returns to select after drawing the bone');

// ---------------------------------------------------------------- 2. child bone from the Hierarchy footer (hangs from the tip)
const addChildBtn = await page.evaluate(() => { const el = document.querySelector('[data-hier="add-child-bone"]'); return el ? { disabled: el.disabled, title: el.title } : null; });
console.log('hierarchy add-child-bone button:', JSON.stringify(addChildBtn));
assert(addChildBtn && !addChildBtn.disabled && /child bone/i.test(addChildBtn.title), 'hierarchy footer shows an enabled "add child bone" button for the selected bone');
await ui.clickSel('[data-hier="add-child-bone"]');
await page.waitForTimeout(150);
s = await S_();
const children = Object.values(s.doc.nodes).filter((n) => n.type === 'bone' && n.parent === root.id);
const child = children[0];
console.log('child bone', child && JSON.stringify({ id: child.id, name: child.name, x: child.x, y: child.y, w: child.w, parent: child.parent }));
assert(children.length === 1 && child.name === 'Bone 2', 'child bone created and named "Bone 2"');
assert(child.x === root.w && child.y === 0, 'child bone local position = parent tip (x = parent length, y = 0)');
near(child.w, Math.max(24, Math.round(root.w * 0.7)), 0.001, 'child bone length = 70% of the parent');
assert(s.sel.length === 1 && s.sel[0] === child.id, 'child bone selected after creation');
assert(s.doc.nodes[root.id].children.includes(child.id), 'child bone listed under its parent bone');

// Inspector shows the Rig section for the selected bone
let rig = await rigSection();
console.log('rig section (child bone):', JSON.stringify(rig));
assert(rig && rig.addChild && rig.select && !rig.invert, 'Inspector shows Bone & IK (child bone button + IK target select, no IK yet)');
const hierRows = await page.evaluate(() => [...document.querySelectorAll('.v2-tree .v2-row')].map((r) => ({ name: r.getAttribute('data-name'), pad: r.style.paddingLeft })));
console.log('hierarchy rows:', JSON.stringify(hierRows));
assert(hierRows.some((r) => r.name === 'Bone') && hierRows.some((r) => r.name === 'Bone 2'), 'hierarchy lists both bones');

// ---------------------------------------------------------------- 3. closed points path drawn with the pen above the bones
await ui.clickSel('[data-tool="pen"]');
const band = [[90, 150], [250, 138], [385, 150], [385, 172], [250, 170], [90, 175]];
for (const [px, py] of band) { const p = await P(px, py); await ui.click(p.x, p.y); }
{ const p = await P(90, 150); await ui.click(p.x, p.y); } // click the first vertex again -> closed path
await page.waitForTimeout(200);
s = await S_();
const shape = Object.values(s.doc.nodes).find((n) => n.type === 'shape');
console.log('pen shape', shape && JSON.stringify({ id: shape.id, name: shape.name, type: shape.paths[0].type, closed: shape.paths[0].closed, verts: shape.paths[0].vertices.map((v) => [r2(v.x), r2(v.y)]), paints: shape.paints.map((p) => p.kind) }));
assert(shape && shape.paths[0].type === 'points' && shape.paths[0].closed === true && shape.paths[0].vertices.length === band.length, 'pen created a closed 6-vertex points path');
assert(s.sel.length === 1 && s.sel[0] === shape.id, 'new path selected');
await ui.shot('01-bones-and-path');

// ---------------------------------------------------------------- 4. bind the path to both bones (shape + 2 bones selected)
await shiftClick('[data-name="Bone"] .v2-row-name');
await shiftClick('[data-name="Bone 2"] .v2-row-name');
s = await S_();
assert(s.sel.length === 3 && s.sel.includes(shape.id) && s.sel.includes(root.id) && s.sel.includes(child.id), 'Shift-clicking in the hierarchy selects shape + 2 bones');
const bindBtn = await page.evaluate(() => { const el = document.querySelector('.v2-insp [data-rig="bind-multi"]'); return el ? { disabled: el.disabled, text: el.textContent.trim(), kv: el.closest('.v2-section').querySelector('.v2-kv b')?.textContent } : null; });
console.log('bind-multi button:', JSON.stringify(bindBtn));
assert(bindBtn && !bindBtn.disabled, 'multi-selection Inspector offers an enabled "Bind skin" button');
await ui.clickSel('.v2-insp [data-rig="bind-multi"]');
await page.waitForTimeout(200);
s = await S_();
const sh = s.doc.nodes[shape.id];
const skin = sh.paths[0].skin;
console.log('skin:', JSON.stringify(skin && { name: skin.name, tendons: skin.tendons.map((t) => ({ name: t.name, bone: s.doc.nodes[t.boneId]?.name, bind: t.bind })) }));
assert(skin && skin.tendons.length === 2 && skin.tendons[0].boneId === root.id && skin.tendons[1].boneId === child.id, 'path skin has 2 tendons bound to the root and child bone');
const badV = sh.paths[0].vertices.map((v, i) => ({ i, w: v.weights || [] })).filter(({ w }) => !w.length || Math.abs(w.reduce((n, x) => n + x.weight, 0) - 1) > 0.02 || w.some((x) => x.tendon < 0 || x.tendon > 1 || !(x.weight > 0)));
console.log('vertex weights:', JSON.stringify(sh.paths[0].vertices.map((v) => v.weights.map((w) => `${w.tendon}:${r2(w.weight)}`).join('+'))));
assert(badV.length === 0, 'every vertex is weighted, tendon indices valid, weights sum to 1');
// audit with the scene core itself
const audit = sh.paths[0].vertices.flatMap((v, i) => { const sum = (v.weights || []).reduce((n, x) => n + x.weight, 0); return Math.abs(sum - 1) > 0.02 ? [`v${i} sum ${sum}`] : []; });
assert(audit.length === 0, 'S.auditSkin-style check passes on the bound path');

// skinned rest contour (should equal the drawn path)
const skinned = (doc, shapeId) => { const rc = S.buildRenderContext(doc, {}); const n = doc.nodes[shapeId]; return S.shapeSkinnedWorldContours(n, rc)[0].verts.map((p) => ({ x: p.x, y: p.y })); };
const rest = skinned(s.doc, shape.id);
const drawn = sh.paths[0].vertices.map((v) => ({ x: v.x, y: v.y }));
const restErr = Math.max(...rest.map((p, i) => Math.hypot(p.x - drawn[i].x, p.y - drawn[i].y)));
console.log('rest pose error vs drawn vertices:', restErr.toExponential(2));
assert(restErr < 1e-6, 'skinned rest pose reproduces the drawn path exactly');
await ui.shot('02-bound');

// ---------------------------------------------------------------- 5. drag the child bone on the stage -> artwork deforms
a = await P(310, 200);
await ui.click(a.x, a.y);
s = await S_();
console.log('click child glyph -> sel', JSON.stringify(s.sel), 'expected', child.id);
assert(s.sel.length === 1 && s.sel[0] === child.id, 'clicking the child bone glyph on the stage selects the child bone');
rig = await rigSection();
assert(rig && rig.addChild && rig.select, 'Inspector shows Bone & IK for the child bone');
a = await P(310, 200); b = await P(260, 262); // aim from the joint (260,200) to straight down -> +90 deg
await ui.drag(a.x, a.y, b.x, b.y, { steps: 14 });
s = await S_();
const childRot = s.doc.nodes[child.id].rotation;
console.log('child bone rotation after drag:', r2(childRot * 180 / Math.PI), 'deg');
near(childRot, Math.PI / 2, 0.06, 'dragging a child bone rotates it (aimed at the pointer, +90deg)');
near(s.doc.nodes[child.id].x, s.doc.nodes[root.id].w, 1e-9, 'child bone x stays pinned to the parent length');
near(s.doc.nodes[root.id].rotation, 0, 1e-9, 'drag did not rotate the root bone');
const moved = skinned(s.doc, shape.id);
const disp = moved.map((p, i) => Math.hypot(p.x - rest[i].x, p.y - rest[i].y));
console.log('vertex displacement (px):', JSON.stringify(disp.map(r2)));
// auto-weights blend near the joint, so the left end follows the root bone for the most part while the far end
// swings fully with the child bone (order-of-magnitude difference).
assert(Math.max(disp[0], disp[5]) < 60 && Math.max(disp[0], disp[5]) > 0, 'root-weighted vertices (left end) mostly stay with the root bone');
assert(Math.max(disp[2], disp[3]) > 3 * Math.max(disp[0], disp[5]), 'child-weighted vertices (far end) swing much further than the root end');
await ui.shot('03-child-bone-rotated');

// undo the drag -> rotation back to 0 and the artwork back at rest
await ui.clickSel('#v2-undo');
await page.waitForTimeout(150);
s = await S_();
near(s.doc.nodes[child.id].rotation, 0, 1e-6, 'undo restores the child bone rotation');
const back = skinned(s.doc, shape.id);
assert(Math.max(...back.map((p, i) => Math.hypot(p.x - rest[i].x, p.y - rest[i].y))) < 1e-6, 'undo restores the artwork');
void moved;

// ---------------------------------------------------------------- 6. IK target shape + IK constraint on the child bone
await ui.clickSel('[data-tool="ellipse"]');
// inside the chain's reach from the shoulder (120,200): |target - shoulder| = 205.9 < 140 + 98 = 238, so the elbow bends.
a = await P(280, 280); b = await P(320, 320);
await ui.drag(a.x, a.y, b.x, b.y);
await page.waitForTimeout(150);
s = await S_();
const target = Object.values(s.doc.nodes).find((n) => n.type === 'shape' && n.id !== shape.id);
console.log('IK target shape', JSON.stringify({ id: target.id, name: target.name, x: r2(target.x), y: r2(target.y), type: target.paths[0].type }));
assert(target && target.paths[0].type === 'ellipse' && Math.abs(target.x - 300) < 3 && Math.abs(target.y - 300) < 3, 'ellipse IK target drawn at (300,300)');

a = await P(310, 200);
await ui.click(a.x, a.y);
s = await S_();
assert(s.sel.length === 1 && s.sel[0] === child.id, 'child bone selected again by clicking its glyph');
const selHandle = await page.evaluateHandle(() => {
  const sec = [...document.querySelectorAll('.v2-insp .v2-section')].find((x) => x.querySelector('.v2-section-title')?.textContent === 'Bone & IK');
  return sec.querySelector('select');
});
const optLabels = await page.evaluate((el) => [...el.options].map((o) => o.textContent), selHandle);
console.log('IK target options:', JSON.stringify(optLabels));
assert(optLabels.includes('None') && optLabels.some((t) => t.includes('Ellipse')), 'IK target select lists None + the ellipse');
await selHandle.selectOption(target.id);
await page.waitForTimeout(200);
s = await S_();
const ik = s.doc.nodes[child.id].ik;
console.log('ik:', JSON.stringify(ik));
assert(ik && ik.targetId === target.id && ik.parentBoneCount === 1 && ik.invertDirection === false, 'IK constraint set on the child bone (target = ellipse, two-bone solve)');
rig = await rigSection();
console.log('rig section (with IK):', JSON.stringify(rig));
assert(rig && rig.invert && /Two-bone solve: Bone and Bone 2/.test(rig.hint), 'Inspector shows Invert + two-bone hint');
const tipOfChild = (doc) => { const rc = S.buildRenderContext(doc, {}); const c = doc.nodes[child.id]; return S.matApply(rc.worldMatrix(child.id), c.w, 0); };
const elbowOf = (doc) => { const rc = S.buildRenderContext(doc, {}); const r = doc.nodes[root.id]; return S.matApply(rc.worldMatrix(root.id), r.w, 0); };
const solvedRootRot = (doc) => S.matRotation(S.buildRenderContext(doc, {}).worldMatrix(root.id));
let tip = tipOfChild(s.doc);
console.log('IK tip after set:', JSON.stringify({ x: r2(tip.x), y: r2(tip.y) }), 'target', JSON.stringify({ x: target.x, y: target.y }), 'root rest rot', r2(s.doc.nodes[root.id].rotation * 180 / Math.PI), 'solved root rot', r2(solvedRootRot(s.doc) * 180 / Math.PI), 'deg');
near(tip.x, target.x, 0.01, 'IK tip reaches the target x'); near(tip.y, target.y, 0.01, 'IK tip reaches the target y');
// the solver is purely a render-time pose: stored rotations stay at rest, the solved world rotation differs
near(s.doc.nodes[root.id].rotation, 0, 1e-9, 'IK does not overwrite the stored rest rotation');
assert(Math.abs(solvedRootRot(s.doc)) > 0.1, 'the two-bone solver bends the root bone to reach the target');
const side = (doc) => { const e = elbowOf(doc); const base = { x: doc.nodes[root.id].x, y: doc.nodes[root.id].y }; return Math.sign((target.x - base.x) * (e.y - base.y) - (target.y - base.y) * (e.x - base.x)); };
const side0 = side(s.doc);
const skinnedIk0 = skinned(s.doc, shape.id);
assert(Math.max(...skinnedIk0.map((p, i) => Math.hypot(p.x - rest[i].x, p.y - rest[i].y))) > 5, 'the skinned artwork is deformed by the IK-bent bones');
await ui.shot('04-ik-set');

// invert direction flips which side the elbow bends to
await ui.clickSel('.v2-insp [data-rig="invert"]');
await page.waitForTimeout(200);
s = await S_();
assert(s.doc.nodes[child.id].ik.invertDirection === true, 'Invert checkbox sets invertDirection');
const side1 = side(s.doc);
tip = tipOfChild(s.doc);
console.log('invert:', JSON.stringify({ sideBefore: side0, sideAfter: side1, tip: [r2(tip.x), r2(tip.y)] }));
assert(side1 === -side0 && side0 !== 0, 'invertDirection bends the elbow to the other side');
near(tip.x, target.x, 0.01, 'inverted solve still reaches the target');

// ---------------------------------------------------------------- 7. drag the target on the stage -> chain follows (elbow bends more)
const rBefore = solvedRootRot(s.doc);
const tpos = { x: s.doc.nodes[target.id].x, y: s.doc.nodes[target.id].y };
a = await P(tpos.x, tpos.y); b = await P(225, 335);
await ui.drag(a.x, a.y, b.x, b.y, { steps: 14 });
s = await S_();
const t2 = s.doc.nodes[target.id];
tip = tipOfChild(s.doc);
console.log('target dragged to', JSON.stringify({ x: r2(t2.x), y: r2(t2.y) }), 'tip', JSON.stringify({ x: r2(tip.x), y: r2(tip.y) }), 'solved root rot', r2(rBefore * 180 / Math.PI), '->', r2(solvedRootRot(s.doc) * 180 / Math.PI));
assert(Math.abs(t2.x - 225) < 4 && Math.abs(t2.y - 335) < 4, 'dragging on the stage moves the IK target shape');
near(tip.x, t2.x, 0.01, 'IK tip follows the dragged target x'); near(tip.y, t2.y, 0.01, 'IK tip follows the dragged target y');
assert(Math.abs(solvedRootRot(s.doc) - rBefore) > 0.05, 'moving the target re-solves the chain (solved root bone rotation changed)');
const skinnedIk1 = skinned(s.doc, shape.id);
assert(Math.max(...skinnedIk1.map((p, i) => Math.hypot(p.x - skinnedIk0[i].x, p.y - skinnedIk0[i].y))) > 5, 'the skinned artwork follows the IK-driven motion');
await ui.shot('05-target-dragged');

// ---------------------------------------------------------------- 8. RML export from the editor
const xml = await page.evaluate(() => window.__v2.exportRML());
console.log('RML from editor:', xml.length, 'bytes;', (xml.match(/<Weight /g) || []).length, 'weights,', (xml.match(/<IKConstraint/g) || []).length, 'IK');
const rmlChecks = {
  rootBone: /<RootBone [^>]*length="140"[^>]*name="Bone"/.test(xml),
  childBone: /<Bone [^>]*length="98"[^>]*name="Bone 2"/.test(xml),
  ik: /<IKConstraint targetId="[^"]+" parentBoneCount="1" invertDirection="true"/.test(xml),
  skin: /<Skin [^>]*name="Skin"/.test(xml),
  tendons: (xml.match(/<Tendon boneId="[^"]+"[^>]*name="(Bone|Bone 2)"/g) || []).length === 2,
  weights: (xml.match(/<Weight values="\d+" indices="\d+"\/>/g) || []).length === 6,
};
console.log('RML checks:', JSON.stringify(rmlChecks));
assert(Object.values(rmlChecks).every(Boolean), 'editor exportRML emits the bone chain, IK constraint, skin, tendons and all 6 vertex weights');
// the IK targetId and tendon boneIds are resolved to real element ids that exist in the document
const ids = new Set([...xml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const refs = [...xml.matchAll(/targetId="([^"]+)"/g), ...xml.matchAll(/<Tendon boneId="([^"]+)"/g)].map((m) => m[1]);
console.log('rig refs:', JSON.stringify(refs), 'all resolve:', refs.every((r) => ids.has(r)));
assert(refs.length === 3 && refs.every((r) => ids.has(r)), 'every targetId / boneId resolves to an id defined in the exported RML');

// save the editor-built document for the CLI oracle
mkdirSync(join(ROOT, 'rea', 'oracle'), { recursive: true });
writeFileSync(join(ROOT, 'rea', 'oracle', 'rig-ui-doc.json'), JSON.stringify(s.doc, null, 1), 'utf8');
console.log('saved rea/oracle/rig-ui-doc.json');

await ui.done();
