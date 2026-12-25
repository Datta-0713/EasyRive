// Pen bezier handles + vertex property editor in the v2 editor, with real mouse/keyboard input:
// draw a closed 3-point path by click-dragging tangent handles (mirrored bezier vertices), click a
// straight vertex, give it a corner radius through the Inspector's Vertex panel, pick a bezier
// vertex, edit its angle/length, switch it to detached handles, then re-enter node edit on the
// rounded shape and confirm the vertex mapping still picks the right vertex.
// Run: node rea/v2-tests/pen-vertex.mjs   (needs the SPA server on 4182 + built dist)
import { openEditor } from '../v2-drive.mjs';

const ui = await openEditor({ name: 'pen-vertex', url: '/editor?fresh=1', width: 1700, height: 1000 });
const { page } = ui;
const assert = (cond, msg) => { if (!cond) { console.error('ASSERT FAILED:', msg); process.exitCode = 1; } else { console.log('ok -', msg); } };
const P = async (x, y) => ui.artToPage(x, y);
const S = () => ui.state();
const pick = (doc, fn) => Object.values(doc.nodes).find(fn);
const near = (a, b, eps = 0.02) => Math.abs(a - b) <= eps;

/** Real mouse click on the input of an Inspector field whose label matches, inside containerSel. */
async function typeField(containerSel, label, value) {
  const pt = await page.evaluate(([cs, lbl]) => {
    const root = document.querySelector(cs); if (!root) return null;
    const f = [...root.querySelectorAll('.v2-field')].find((el) => (el.querySelector('.v2-field-text')?.textContent || '').trim() === lbl);
    const inp = f && f.querySelector('input'); if (!inp) return null;
    inp.scrollIntoView({ block: 'center' });
    const r = inp.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, [containerSel, label]);
  if (!pt) { console.error('field not found:', containerSel, label); return false; }
  await ui.click(pt.x, pt.y);
  await page.keyboard.press('Control+A');
  await page.keyboard.type(String(value));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(90);
  return true;
}
async function clickVertex(ax, ay) {
  const p = await P(ax, ay);
  await ui.click(p.x, p.y);
  await page.waitForTimeout(120);
}
const editState = () => page.evaluate(() => { const s = window.__editor.state; return { nodeEdit: s.nodeEdit, editShapeId: s.editShapeId, sel: s.sel, vertSel: s.vertSel }; });

const before = Object.keys((await S()).doc.nodes).length;

// ---------------------------------------------------------------- draw a bezier blob with the pen
await ui.clickSel('[data-tool="pen"]');
await page.waitForTimeout(100);
// vertex 0: press at (120,140), drag the tangent to (170,110) -> rotation atan2(-30,50), length hypot(50,30)
let a = await P(120, 140); let b = await P(170, 110);
await ui.drag(a.x, a.y, b.x, b.y, { steps: 10 });
await ui.shot('01-pen-drag-handle');
// vertex 1: plain click (straight)
a = await P(250, 150); await ui.click(a.x, a.y);
// vertex 2: press at (200,230), drag to (150,240)
a = await P(200, 230); b = await P(150, 240);
await ui.drag(a.x, a.y, b.x, b.y, { steps: 10 });
// close by clicking the first vertex
a = await P(120, 140); await ui.click(a.x, a.y);
await page.waitForTimeout(200);

let s = await S();
assert(Object.keys(s.doc.nodes).length === before + 1, 'pen created exactly one new node');
const shape = pick(s.doc, (n) => n.type === 'shape' && n.paths?.[0]?.type === 'points' && (n.paths[0].vertices || []).length === 3);
assert(!!shape, 'closed 3-vertex points path exists');
if (shape) {
  const p = shape.paths[0];
  const [v0, v1, v2] = p.vertices;
  console.log('pen vertices:', JSON.stringify(p.vertices.map((v) => ({ t: v.type, x: v.x, y: v.y, r: v.rotation, d: v.distance }))));
  assert(p.closed === true, 'path is closed');
  assert(s.sel.length === 1 && s.sel[0] === shape.id, 'new path is selected');
  assert(v0.type === 'mirrored' && v1.type === 'straight' && v2.type === 'mirrored', 'dragged points became mirrored bezier vertices, the plain click stayed straight');
  assert(near(v0.x, 120) && near(v0.y, 140), 'v0 sits at the press point');
  assert(near(v0.rotation, Math.atan2(-30, 50), 0.01) && near(v0.distance, Math.hypot(50, 30), 0.3), 'v0 out-handle follows the drag (angle + length)');
  assert(near(v2.rotation, Math.atan2(10, -50), 0.01) && near(v2.distance, Math.hypot(50, 10), 0.3), 'v2 out-handle follows the drag');
  assert(near(v1.x, 250) && near(v1.y, 150, 0.01), 'v1 sits at the click point');
}

// ---------------------------------------------------------------- node edit: pick the straight vertex, set a radius
await page.keyboard.press('Enter');
await page.waitForTimeout(200);
let es = await editState();
assert(es.nodeEdit === true && es.editShapeId === shape.id, 'Enter switches to node edit for the new path');
await ui.shot('02-node-edit');

await clickVertex(250, 150);
es = await editState();
assert(es.vertSel && es.vertSel.vi === 1, 'clicking vertex 2 selects raw vertex index 1');
let vpanel = await page.$('.v2-vertex');
assert(!!vpanel && await page.$eval('.v2-vertex', (el) => el.dataset.vertexType) === 'straight', 'Inspector shows the Vertex panel for a straight vertex');
assert(await typeField('.v2-vertex', 'Radius', 14), 'Radius field accepts input');
s = await S();
let verts = Object.values(s.doc.nodes).find((n) => n.id === shape.id).paths[0].vertices;
assert(near(verts[1].radius, 14) && verts[1].type === 'straight', 'radius 14 stored on the straight vertex');
await ui.shot('03-vertex-radius');

// ---------------------------------------------------------------- pick bezier vertex 0, edit angle/length, switch to detached
await clickVertex(120, 140);
es = await editState();
assert(es.vertSel && es.vertSel.vi === 0, 'clicking the first vertex selects vertex index 0');
assert(await page.$eval('.v2-vertex', (el) => el.dataset.vertexType) === 'mirrored', 'Vertex panel shows mirrored bezier');
assert(await typeField('.v2-vertex', 'Length', 30), 'Length field accepts input');
assert(await typeField('.v2-vertex', 'Angle', 0), 'Angle field accepts input');
s = await S();
verts = Object.values(s.doc.nodes).find((n) => n.id === shape.id).paths[0].vertices;
assert(near(verts[0].distance, 30, 0.01) && near(verts[0].rotation, 0, 0.005), 'mirrored vertex angle/length edited in degrees -> radians');
// switch the handle type through the Type select
const typeSel = await page.$('.v2-vertex select');
assert(!!typeSel, 'Type select present');
await typeSel.selectOption('detached');
await page.waitForTimeout(150);
s = await S();
verts = Object.values(s.doc.nodes).find((n) => n.id === shape.id).paths[0].vertices;
assert(verts[0].type === 'detached' && near(verts[0].outRotation, 0, 0.005) && near(verts[0].inRotation, Math.PI, 0.01) && near(verts[0].inDistance, 30, 0.01) && near(verts[0].outDistance, 30, 0.01), 'switching to detached keeps both handles (in points backwards, same length)');
assert(await typeField('.v2-vertex', 'Out angle', 30), 'Out angle field accepts input');
s = await S();
verts = Object.values(s.doc.nodes).find((n) => n.id === shape.id).paths[0].vertices;
assert(near(verts[0].outRotation, Math.PI / 6, 0.005), 'detached out handle angle stored in radians');
await ui.shot('04-vertex-detached');

// ---------------------------------------------------------------- leave and re-enter node edit on the rounded path
await page.keyboard.press('Escape');
await page.waitForTimeout(120);
es = await editState();
assert(es.nodeEdit === false, 'Esc leaves node edit');
await ui.clickSel(`.v2-tree .v2-row[data-node="${shape.id}"] .v2-row-name`);
await page.keyboard.press('Enter');
await page.waitForTimeout(200);
es = await editState();
assert(es.nodeEdit === true, 'Enter re-enters node edit');
// vertex 2 is the one with radius 14 (contour would expand it into 2 points; raw index must stay 1)
await clickVertex(250, 150);
es = await editState();
assert(es.vertSel && es.vertSel.vi === 1, 'rounded straight vertex still maps to raw vertex index 1');
vpanel = await page.$('.v2-vertex');
assert(!!vpanel && await page.$eval('.v2-vertex input', () => true), 'Vertex panel still edits the rounded vertex');
const radiusVal = await page.evaluate(() => {
  const f = [...document.querySelectorAll('.v2-vertex .v2-field')].find((el) => (el.querySelector('.v2-field-text')?.textContent || '').trim() === 'Radius');
  return f ? f.querySelector('input').value : null;
});
assert(radiusVal != null && Math.abs(Number(radiusVal) - 14) < 0.01, 'Radius field shows 14 after re-entering node edit');

// exporting RML from the editor still works for the authored path
const xml = await page.evaluate(() => window.__v2.exportRML());
assert((xml.match(/<PointsPath /g) || []).length >= 1 && xml.includes('CubicMirroredVertex') && xml.includes('CubicDetachedVertex') && xml.includes('StraightVertex'), 'RML export contains the authored bezier + straight vertices');
await ui.shot('05-final');

await ui.done();
