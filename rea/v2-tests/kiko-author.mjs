// Kiko the Fox, rebuilt from an empty document THROUGH THE EDITOR'S OWN UI: real tool selection,
// real pen drags and clicks on the stage, real Inspector fields typed with the keyboard, real
// Hierarchy clicks / Ctrl+G, real Timeline keys and KeyframeEditor fields, real State mode.
// No store calls that author content, no document injection: the only helpers are
// rea/v2-drive.mjs (mouse/keyboard) and rea/v2-tests/author-lib.mjs (locating visible controls).
//
//   node rea/v2-tests/kiko-author.mjs                     full build from a fresh starter document
//   node rea/v2-tests/kiko-author.mjs --only=groups       one phase on top of the previous checkpoint
//   node rea/v2-tests/kiko-author.mjs --from=groups       continue after an existing checkpoint
//   node rea/v2-tests/kiko-author.mjs --from=face --to=fix
//
// Checkpoints: rea/captures/v2-kiko-author/checkpoint-<phase>.json (the editor document after
// that phase). The exported project lands in rea/oracle/kiko-ui-doc/ (kiko.json, scene.rml).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openEditor, ROOT } from '../v2-drive.mjs';
import { makeAuthor } from './author-lib.mjs';
import * as spec from './kiko-spec.mjs';
import * as S from '../../src/editor/scene/index.js';
import { runRive } from '../tools/rive.mjs';
import { writeProject } from '../tools/export-rml.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(ROOT, 'rea', 'captures', 'v2-kiko-author');
const ORACLE_DIR = join(ROOT, 'rea', 'oracle', 'kiko-ui-doc');
mkdirSync(OUT, { recursive: true });

export const PHASES = ['artboard', 'backdrop', 'pen-back', 'pen-head', 'face', 'groups', 'fix', 'rig', 'reorder', 'anim-idle', 'anim-wave', 'statemachine', 'export'];
const args = process.argv.slice(2);
const argOf = (name) => { const a = args.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : null; };
const from = argOf('from');
const only = argOf('only');
const to = argOf('to');
const ckptFile = (phase) => join(OUT, `checkpoint-${phase}.json`);
const loadCkpt = (phase) => {
  if (!phase) return null;
  const f = ckptFile(phase);
  if (!existsSync(f)) throw new Error(`checkpoint not found for phase "${phase}": ${f}`);
  return JSON.parse(readFileSync(f, 'utf8'));
};

let startDoc = null;
let runList;
if (only) {
  if (!PHASES.includes(only)) { console.error(`unknown phase "${only}" (phases: ${PHASES.join(', ')})`); process.exit(2); }
  const i = PHASES.indexOf(only);
  startDoc = loadCkpt(i > 0 ? PHASES[i - 1] : null);
  runList = [only];
} else if (from) {
  if (!PHASES.includes(from)) { console.error(`unknown phase "${from}"`); process.exit(2); }
  const i = PHASES.indexOf(from);
  startDoc = loadCkpt(from);
  const end = to ? PHASES.indexOf(to) : PHASES.length - 1;
  runList = PHASES.slice(i + 1, end + 1);
} else {
  const end = to ? PHASES.indexOf(to) : PHASES.length - 1;
  runList = PHASES.slice(0, end + 1);
}
if (!runList.length) { console.error('nothing to run'); process.exit(2); }

const f5 = (v) => String(spec.round(v, 5));
const r3 = (v) => Math.round(v * 1000) / 1000;

const ui = await openEditor({ name: 'kiko-author', url: '/editor?fresh=1', width: 1920, height: 1080, doc: startDoc });
const A = makeAuthor(ui);
const page = ui.page;
const sleep = (ms) => page.waitForTimeout(ms);
const EXPECT = A.expect;

// -------------------------------------------------------------------------------------------
// Generic helpers
// -------------------------------------------------------------------------------------------
/** Click the n-th match of a CSS selector, select all, type, press Enter. */
async function typeNth(selector, index, value) {
  const loc = page.locator(selector).nth(index);
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  if (!b) throw new Error(`typeNth: no box for ${selector}[${index}]`);
  await ui.click(b.x + b.width / 2, b.y + b.height / 2);
  const ok = await page.evaluate(([sel, i]) => { const a = document.activeElement; return !!a && [...document.querySelectorAll(sel)].indexOf(a) === i; }, [selector, index]);
  if (!ok) throw new Error(`typeNth: ${selector}[${index}] did not take focus`);
  await page.keyboard.press('Control+A');
  await page.keyboard.type(String(value));
  await page.keyboard.press('Enter');
  await sleep(70);
}
const rootNames = (d) => d.artboard.children.map((id) => d.nodes[id]?.name);
const childrenNames = (d, name) => (A.need(d, name).children || []).map((id) => d.nodes[id]?.name);
const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function findAnim(d, name) { const a = d.animations.find((x) => x.name === name); if (!a) throw new Error(`animation not found: ${name}`); return a; }
function findTrack(d, animName, nodeName, prop) {
  const a = findAnim(d, animName); const n = A.need(d, nodeName);
  return a.tracks.find((t) => t.objectId === n.id && t.property === prop) || null;
}

// -------------------------------------------------------------------------------------------
// Paints: drive the Paints section of the Inspector (fill / stroke cards) to match the spec
// -------------------------------------------------------------------------------------------
const nearly = (a, b, tol = 1e-5) => Math.abs(a - b) <= tol;

async function verifyPaints(name, { pen = false } = {}) {
  const want = spec.paintSpec(name, { pen });
  const d = await A.doc(); const n = A.need(d, name);
  EXPECT((n.paints || []).length === want.length, `${name}: has ${(n.paints || []).length} paints, want ${want.length}`);
  want.forEach((w, i) => {
    const p = n.paints[i]; const src = p.source || {};
    EXPECT(p.kind === w.kind, `${name} paint ${i}: kind ${p.kind} != ${w.kind}`);
    if (w.solid) {
      EXPECT(src.type === 'solid', `${name} paint ${i}: source ${src.type}, want solid`);
      EXPECT(String(src.color).toLowerCase() === w.solid.toLowerCase(), `${name} paint ${i}: color ${src.color}, want ${w.solid}`);
    } else {
      EXPECT(src.type === w.gradient, `${name} paint ${i}: source ${src.type}, want ${w.gradient}`);
      const target = w.gradient === 'linear' ? [w.start[0], w.start[1], w.end[0], w.end[1]] : [w.center[0], w.center[1], w.radius[0], w.radius[1]];
      const got = [src.startX, src.startY, src.endX, src.endY];
      for (let k = 0; k < 4; k += 1) EXPECT(nearly(got[k], target[k]), `${name} paint ${i}: gradient coord ${k} is ${got[k]}, want ${target[k]}`);
      const gs = [...(src.stops || [])].sort((a, b) => a.position - b.position);
      EXPECT(gs.length === w.stops.length, `${name} paint ${i}: ${gs.length} stops, want ${w.stops.length}`);
      w.stops.forEach((ws, k) => {
        EXPECT(gs[k] && nearly(gs[k].position, ws.position, 1e-9), `${name} paint ${i} stop ${k}: position ${gs[k] && gs[k].position}, want ${ws.position}`);
        EXPECT(gs[k] && String(gs[k].color).toLowerCase() === ws.color.toLowerCase(), `${name} paint ${i} stop ${k}: color ${gs[k] && gs[k].color}, want ${ws.color}`);
      });
    }
    if (w.feather != null) {
      EXPECT(!!p.feather && nearly(p.feather.strength, w.feather, 1e-6), `${name} paint ${i}: feather strength ${p.feather && p.feather.strength}, want ${w.feather}`);
      EXPECT(p.fillRule === 'clockwise', `${name} paint ${i}: feather fill rule is ${p.fillRule}`);
    }
    if (w.fillRule) EXPECT(p.fillRule === w.fillRule, `${name} paint ${i}: fillRule ${p.fillRule}, want ${w.fillRule}`);
    if (w.kind === 'stroke') {
      EXPECT(nearly(p.thickness, w.thickness, 1e-6), `${name} stroke thickness ${p.thickness}, want ${w.thickness}`);
      EXPECT((p.cap || 'butt') === w.cap, `${name} stroke cap ${p.cap}, want ${w.cap}`);
      EXPECT((p.join || 'miter') === w.join, `${name} stroke join ${p.join}, want ${w.join}`);
    }
  });
}

async function applyPaintList(name, { pen = false } = {}) {
  const list = spec.paintSpec(name, { pen });
  for (const ps of list) {
    const kind = ps.kind;
    if (kind === 'fill') {
      if (ps.gradient) {
        await A.setSourceType('fill', ps.gradient);
        if (ps.gradient === 'linear') {
          await A.setPaintField('fill', 'Start X', f5(ps.start[0]));
          await A.setPaintField('fill', 'Start Y', f5(ps.start[1]));
          await A.setPaintField('fill', 'End X', f5(ps.end[0]));
          await A.setPaintField('fill', 'End Y', f5(ps.end[1]));
        } else {
          await A.setPaintField('fill', 'Center X', f5(ps.center[0]));
          await A.setPaintField('fill', 'Center Y', f5(ps.center[1]));
          await A.setPaintField('fill', 'Radius X', f5(ps.radius[0]));
          await A.setPaintField('fill', 'Radius Y', f5(ps.radius[1]));
        }
        await A.setStops('fill', ps.stops);
      } else {
        await A.setSourceType('fill', 'solid');
        await A.setPaintColor('fill', ps.solid);
      }
      if (ps.feather != null) {
        await A.setPaintButton('fill', 'Feather');
        await sleep(90);
        await A.setPaintField('fill', 'Strength', f5(ps.feather));
      }
    } else if (kind === 'stroke') {
      await A.setSourceType('stroke', 'solid');
      await A.setPaintColor('stroke', ps.solid);
      await A.setPaintField('stroke', 'Thickness', f5(ps.thickness));
    } else {
      throw new Error(`applyPaintList: unsupported paint kind ${kind}`);
    }
  }
  await verifyPaints(name, { pen });
}

// -------------------------------------------------------------------------------------------
// Pen: draw a closed / open path with the pen tool, then set every vertex in the Points panel
// -------------------------------------------------------------------------------------------
async function drawPenShape(name) {
  const { closed, verts } = spec.penData(name);
  await A.setTool('pen');
  for (const v of verts) {
    if (v.type === 'mirrored') {
      // press at the anchor and pull the tangent handle out in the handle direction
      await A.artDrag(v.x, v.y, v.x + Math.cos(v.rotation) * v.distance, v.y + Math.sin(v.rotation) * v.distance, { steps: 5 });
    } else {
      await A.artClick(v.x, v.y);
    }
  }
  await A.closePen(verts[0], closed);
  const drafted = (await A.state()).sel[0];
  await A.renameSelected(name);
  let d = await A.doc(); let n = A.need(d, name);
  EXPECT(n.id === drafted, `${name}: renaming hit the wrong node`);
  let p = n.paths[0];
  EXPECT(p.type === 'points', `${name}: pen created a ${p.type} path`);
  EXPECT(p.vertices.length === verts.length, `${name}: drew ${p.vertices.length} vertices, want ${verts.length}`);
  EXPECT(!!p.closed === closed, `${name}: closed=${p.closed}, want ${closed}`);
  EXPECT(n.x === 0 && n.y === 0 && !n.rotation, `${name}: a fresh pen shape sits at the artboard origin`);
  let pulled = 0;
  p.vertices.forEach((v, i) => { if (v.type === 'mirrored') { pulled += 1; EXPECT(v.distance > 1, `${name}: vertex ${i} was not pulled into a bezier`); } });

  // Points panel: click each anchor on the stage, type its exact numbers
  await A.enterNodeEdit();
  for (let i = 0; i < verts.length; i += 1) {
    const v = verts[i];
    const vs = await A.pickVertex(v.x, v.y);
    EXPECT(vs.vi === i, `${name}: clicked anchor ${i} but the editor picked vertex ${vs.vi}`);
    const props = [['X', f5(v.x)], ['Y', f5(v.y)]];
    if (v.type === 'mirrored') props.push(['Angle', f5(spec.toDeg(v.rotation))], ['Length', f5(v.distance)]);
    else props.push(['Radius', f5(v.radius || 0)]);
    await A.setVertexProps(props);
  }
  await A.leaveNodeEdit();

  d = await A.doc(); n = A.need(d, name); p = n.paths[0];
  verts.forEach((v, i) => {
    const g = p.vertices[i];
    EXPECT(g.type === v.type, `${name}: vertex ${i} type ${g.type} != ${v.type}`);
    EXPECT(nearly(g.x, v.x, 1e-4) && nearly(g.y, v.y, 1e-4), `${name}: vertex ${i} at (${g.x}, ${g.y}), want (${v.x}, ${v.y})`);
    if (v.type === 'mirrored') {
      EXPECT(nearly(g.rotation, v.rotation, 1e-5), `${name}: vertex ${i} handle angle ${g.rotation}, want ${v.rotation}`);
      EXPECT(nearly(g.distance, v.distance, 1e-3), `${name}: vertex ${i} handle length ${g.distance}, want ${v.distance}`);
    } else {
      EXPECT(nearly(g.radius || 0, v.radius || 0, 1e-6), `${name}: vertex ${i} radius ${g.radius}, want ${v.radius}`);
    }
  });
  await applyPaintList(name, { pen: true });
  A.note(`${name}: ${verts.length} vertices (${pulled} bezier) + ${n.paints.length} paint(s)`);
}

// -------------------------------------------------------------------------------------------
// Phase: artboard
// -------------------------------------------------------------------------------------------
async function phaseArtboard() {
  await A.selectNone();
  await A.typeQ({ section: 'Artboard', label: 'Name' }, 'Kiko the Fox');
  await A.typeQ({ section: 'Artboard', label: 'Size', index: 0 }, '800');
  await A.typeQ({ section: 'Artboard', label: 'Size', index: 1 }, '800');
  await A.typeQ({ section: 'Background', label: 'Fill', part: 'colorhex' }, '#0b1020');
  // The stage still shows the old 500 x 500 framing: press "Fit artboard" so the new 800 x 800
  // artboard fills the view (a real user step after resizing; also what the zoom bar's Fit does).
  await A.clickQ({ selector: '.v2-zoom button[title^="Fit artboard"]' });
  await sleep(220);
  const z = await page.evaluate(() => window.__stage.view.getView().zoom);
  EXPECT(z > 0.5 && z < 3, `stage zoom after Fit artboard is ${z}`);
  const d = await A.doc();
  EXPECT(d.name === 'Kiko the Fox', `document name is "${d.name}"`);
  EXPECT(d.artboard.width === 800 && d.artboard.height === 800, `artboard is ${d.artboard.width}x${d.artboard.height}`);
  EXPECT(String(d.artboard.fill).toLowerCase() === '#0b1020', `artboard fill is ${d.artboard.fill}`);
  EXPECT(Object.keys(d.nodes).length === 0, 'a fresh document starts empty');
}

// -------------------------------------------------------------------------------------------
// Phase: backdrop (Sky, Floor glow, Shadow, Bubble 1..5) — all at artboard root
// -------------------------------------------------------------------------------------------
const BUBBLES = [['Bubble 1', 126, 168, 44], ['Bubble 2', 688, 232, 28], ['Bubble 3', 652, 566, 60], ['Bubble 4', 92, 498, 22], ['Bubble 5', 232, 96, 14]];

async function drawEllipse(name, w, h, x, y, rot = 0, box = [300, 420, 380, 480]) {
  await A.drawParametric('ellipse', box[0], box[1], box[2], box[3], name);
  await A.setField('Geometry', 'Width', f5(w));
  await A.setField('Geometry', 'Height', f5(h));
  await A.setField('Transform', 'X', f5(x));
  await A.setField('Transform', 'Y', f5(y));
  if (rot) await A.setField('Transform', 'Rotate', f5(spec.toDeg(rot)));
}

async function phaseBackdrop() {
  // Sky: 800x800 rectangle centred on the artboard with a radial night gradient
  await A.drawParametric('rect', 120, 120, 680, 680, 'Sky');
  await A.setField('Geometry', 'Width', '800');
  await A.setField('Geometry', 'Height', '800');
  await A.setField('Transform', 'X', '400');
  await A.setField('Transform', 'Y', '400');
  await applyPaintList('Sky');

  // Floor glow: wide feathered ellipse
  await drawEllipse('Floor glow', 500, 130, 400, 680, 0, [220, 640, 580, 720]);
  await applyPaintList('Floor glow');

  // Shadow: feathered ellipse under the body
  await drawEllipse('Shadow', 330, 60, 404, 712, 0, [240, 684, 568, 740]);
  await applyPaintList('Shadow');

  // Bubbles: soft radial-gradient circles drifting in the background
  for (const [name, bx, by, r] of BUBBLES) {
    const s = Math.max(14, Math.min(r, 28));
    await drawEllipse(name, 2 * r, 2 * r, bx, by, 0, [bx - s, by - s, bx + s, by + s]);
    await applyPaintList(name);
  }
  const d = await A.doc();
  EXPECT(sameList(rootNames(d).slice().reverse(), ['Sky', 'Floor glow', 'Shadow', 'Bubble 1', 'Bubble 2', 'Bubble 3', 'Bubble 4', 'Bubble 5']), `backdrop root order is ${rootNames(d).join(', ')}`);
}

// -------------------------------------------------------------------------------------------
// Phases: pen-back / pen-head / face
// -------------------------------------------------------------------------------------------
const PEN_BACK = ['Tail shape', 'Body shape', 'Belly', 'ArmL shape', 'ArmR shape'];
const PEN_HEAD = ['EarL shape', 'EarL inner', 'EarR shape', 'EarR inner', 'Head shape', 'Muzzle', 'Mouth', 'Philtrum', 'Nose'];
const FACE = [['Forehead light', 132, 58], ['EyeL', 44, 54], ['EyeR', 44, 54], ['GlintL1', 16, 17], ['GlintL2', 7, 7], ['GlintR1', 16, 17], ['GlintR2', 7, 7]];

async function phasePenBack() { for (const name of PEN_BACK) await drawPenShape(name); }
async function phasePenHead() { for (const name of PEN_HEAD) await drawPenShape(name); }

async function phaseFace() {
  for (const [name, w, h] of FACE) {
    const t = spec.localTarget(name);
    await drawEllipse(name, w, h, t.x, t.y, t.rotation);
    await applyPaintList(name);
    A.note(`${name}: ellipse ${w}x${h} at (${f5(t.x)}, ${f5(t.y)})${t.rotation ? ` rot ${f5(t.rotation)}` : ''}`);
  }
}

// -------------------------------------------------------------------------------------------
// Phase: groups — Hierarchy clicks + Shift-clicks + Ctrl+G (and one deleted helper shape)
// -------------------------------------------------------------------------------------------
async function groupSelection(names, groupName) {
  await A.selectRows(names);
  await A.hotkey('Control+G');
  const s = await A.state();
  EXPECT(s.sel.length === 1, `${groupName}: Ctrl+G left ${s.sel.length} nodes selected`);
  const g = s.doc.nodes[s.sel[0]];
  EXPECT(g && g.type === 'node', `${groupName}: Ctrl+G did not create a group (selected a ${g && g.type})`);
  await A.renameSelected(groupName);
  const d = await A.doc();
  const got = childrenNames(d, groupName);
  EXPECT(sameList(got, names), `${groupName}: children are [${got.join(', ')}], want [${names.join(', ')}]`);
  A.note(`group ${groupName} = [${names.join(', ')}]`);
}

/** Group a single layer by selecting it together with a freshly drawn helper rectangle, then delete the helper. */
async function groupWithTemp(childName, groupName, tempName) {
  await A.drawParametric('rect', 24, 24, 56, 52, tempName);
  const d0 = await A.doc();
  const tmp = A.need(d0, tempName);
  EXPECT(sameList(rootNames(d0).slice(0, 1), [tempName]), `${tempName}: helper rect was not added at the root front`);
  await A.clickRow(childName);
  await A.clickRow(tempName, { shift: true });
  let s = await A.state();
  const child = A.need(s.doc, childName);
  EXPECT(sameList(s.sel, [child.id, tmp.id]), `${groupName}: selection is [${s.sel.map((id) => s.doc.nodes[id]?.name).join(', ')}], want [${childName}, ${tempName}]`);
  await A.hotkey('Control+G');
  s = await A.state();
  const g = s.sel.length === 1 ? s.doc.nodes[s.sel[0]] : null;
  EXPECT(g && g.type === 'node', `${groupName}: Ctrl+G did not create a group`);
  await A.renameSelected(groupName);
  let d = await A.doc();
  EXPECT(sameList(childrenNames(d, groupName), [childName, tempName]), `${groupName}: children are [${childrenNames(d, groupName).join(', ')}]`);
  await A.clickRow(tempName);
  await A.clickQ({ selector: '.v2-hier .v2-panel-foot button[title^="Delete (Del)"]' });
  d = await A.doc();
  EXPECT(!A.byName(d, tempName), `${tempName}: helper rect was not deleted`);
  EXPECT(sameList(childrenNames(d, groupName), [childName]), `${groupName}: children after deleting the helper are [${childrenNames(d, groupName).join(', ')}]`);
  A.note(`group ${groupName} = [${childName}] (helper ${tempName} grouped then deleted)`);
}

async function phaseGroups() {
  await groupSelection(['GlintR2', 'GlintR1', 'GlintL2', 'GlintL1', 'EyeR', 'EyeL'], 'Eyes');
  await groupSelection(['EarL inner', 'EarL shape'], 'EarL');
  await groupSelection(['EarR inner', 'EarR shape'], 'EarR');
  await groupSelection(['Belly', 'Body shape'], 'Body');
  await groupWithTemp('ArmL shape', 'ArmL', 'TmpA');
  await groupWithTemp('ArmR shape', 'ArmR', 'TmpB');

  // Tail: draw a root bone with the bone tool (press at the tail root, drag along the tail), then
  // give it its exact length, group it with the tail art, and hang two child bones from its tip.
  const tail1 = spec.refNode('Tail 1');
  const ang = -0.64; const len = 76;
  await A.setTool('bone');
  await A.artDrag(480, 648, 480 + Math.cos(ang) * len, 648 + Math.sin(ang) * len, { steps: 8 });
  let s = await A.state();
  EXPECT(s.sel.length === 1 && s.doc.nodes[s.sel[0]].type === 'bone', 'bone tool: drag created and selected a bone');
  EXPECT(s.tool === 'select', `bone tool resets to Select after drawing (tool is ${s.tool})`);
  await A.renameSelected('Tail 1');
  await A.setField('Transform', 'Length', '76');
  let d = await A.doc();
  let t1 = A.need(d, 'Tail 1'); EXPECT(t1.w === 76, `Tail 1 length is ${t1.w}`);
  EXPECT(!t1.parent, 'Tail 1 starts at the artboard root');
  await groupSelection(['Tail 1', 'Tail shape'], 'Tail');
  await A.clickRow('Tail 1');
  await A.clickQ({ selector: '[data-hier="add-child-bone"]' });
  s = await A.state();
  let nb = s.sel.length === 1 ? s.doc.nodes[s.sel[0]] : null;
  EXPECT(nb && nb.type === 'bone' && nb.parent === t1.id, 'Child bone button adds a bone attached to Tail 1');
  await A.renameSelected('Tail 2');
  await A.setField('Transform', 'Length', '76');
  await A.clickRow('Tail 2');
  await A.clickQ({ selector: '[data-hier="add-child-bone"]' });
  s = await A.state();
  nb = s.sel.length === 1 ? s.doc.nodes[s.sel[0]] : null;
  EXPECT(nb && nb.type === 'bone' && nb.name === 'Bone', 'Child bone button adds a second child bone');
  await A.renameSelected('Tail 3');
  await A.setField('Transform', 'Length', '76');
  d = await A.doc();
  for (const nm of ['Tail 1', 'Tail 2', 'Tail 3']) {
    const b = A.need(d, nm);
    EXPECT(b.w === 76, `${nm} length is ${b.w}, want 76`);
    if (nm !== 'Tail 1') EXPECT(b.x === 76, `${nm} local x is ${b.x}, want 76 (parent tip)`);
  }
  A.note(`bones: Tail 1 (${t1.x.toFixed(2)}, ${t1.y.toFixed(2)}) rot ${t1.rotation.toFixed(4)} -> Tail 2 -> Tail 3, 76 px each`);

  await groupSelection(['Bubble 5', 'Bubble 4', 'Bubble 3', 'Bubble 2', 'Bubble 1'], 'Bubbles');
  await groupSelection(['Eyes', 'Nose', 'Philtrum', 'Mouth', 'Muzzle', 'Forehead light', 'Head shape', 'EarR', 'EarL'], 'Head');

  // Whole tree check: every node from the reference tree exists and every children list matches
  d = await A.doc();
  const tree = spec.refTree();
  const namesInDoc = new Set(Object.values(d.nodes).map((n) => n.name));
  const missing = Object.keys(tree).filter((nm) => !namesInDoc.has(nm));
  EXPECT(!missing.length, `nodes missing after grouping: ${missing.join(', ')}`);
  EXPECT(Object.keys(d.nodes).length === Object.keys(tree).length, `document has ${Object.keys(d.nodes).length} nodes, want ${Object.keys(tree).length}`);
  for (const [nm, kids] of Object.entries(tree)) {
    const got = childrenNames(d, nm);
    if (!sameList(got, kids)) throw new Error(`${nm}: children [${got.join(', ')}] != [${kids.join(', ')}]`);
  }
  A.note(`hierarchy complete: ${Object.keys(d.nodes).length} nodes, root = [${rootNames(d).join(', ')}]`);
}

// -------------------------------------------------------------------------------------------
// Phase: fix — type the exact Transform of every node (typed keyboard values in the Inspector)
// -------------------------------------------------------------------------------------------
function worldErrors(d) {
  const rc = S.buildRenderContext(d, {});
  const errs = [];
  for (const name of Object.keys(spec.refTree())) {
    const n = A.need(d, name);
    const got = rc.worldMatrix(n.id);
    const want = spec.PEN_SHAPES.includes(name) ? [1, 0, 0, 1, 0, 0] : spec.refWorld(name);
    let err = 0;
    for (let i = 0; i < 6; i += 1) err = Math.max(err, Math.abs(got[i] - want[i]));
    if (err > 3e-4) errs.push(`${name}: world matrix differs by ${err.toExponential(2)}`);
  }
  return errs;
}

async function phaseFix() {
  for (const name of Object.keys(spec.refTree())) {
    const t = spec.localTarget(name, { pen: spec.PEN_SHAPES.includes(name) });
    await A.selectRow(name);
    await A.setField('Transform', 'X', f5(t.x));
    await A.setField('Transform', 'Y', f5(t.y));
    await A.setField('Transform', 'Rotate', f5(spec.toDeg(t.rotation)));
  }
  // read back the stored locals (design mode = authored values)
  const d = await A.doc();
  let worst = 0; let worstName = '';
  for (const name of Object.keys(spec.refTree())) {
    const t = spec.localTarget(name, { pen: spec.PEN_SHAPES.includes(name) });
    const n = A.need(d, name);
    const e = Math.max(Math.abs(n.x - t.x), Math.abs(n.y - t.y), Math.abs((n.rotation || 0) - t.rotation));
    if (e > worst) { worst = e; worstName = name; }
  }
  EXPECT(worst < 2e-4, `stored local transform of ${worstName} is off by ${worst.toExponential(2)}`);
  const errs = worldErrors(d);
  EXPECT(!errs.length, `world matrices after fix:\n  ${errs.join('\n  ')}`);
  await A.selectNone();
  A.note(`all ${Object.keys(spec.refTree()).length} nodes have their target transforms (worst local error ${worst.toExponential(1)}, world matrices verified)`);
}

// -------------------------------------------------------------------------------------------
// Phase: rig — bind the tail art to the three tail bones with the Rig section
// -------------------------------------------------------------------------------------------
const TENDON_KEYS = ['xx', 'xy', 'yx', 'yy', 'tx', 'ty'];

async function phaseRig() {
  await A.selectRows(['Tail shape', 'Tail 1', 'Tail 2', 'Tail 3']);
  await A.typeQ({ section: 'Rig', label: 'Max influences' }, '2');
  let s = await A.state();
  EXPECT(s.doc && s.sel.length === 4, 'tail shape + three bones are selected');
  await A.clickQ({ selector: '[data-rig="bind-multi"]' });
  const d = await A.doc();
  const shape = A.need(d, 'Tail shape'); const p = shape.paths[0]; const skin = p.skin;
  EXPECT(skin && (skin.tendons || []).length === 3, 'Tail shape now carries a skin with 3 tendons');
  const tNames = skin.tendons.map((t) => d.nodes[t.boneId]?.name);
  EXPECT(sameList(tNames, ['Tail 1', 'Tail 2', 'Tail 3']), `tendons are [${tNames.join(', ')}], want [Tail 1, Tail 2, Tail 3]`);
  const I = [1, 0, 0, 1, 0, 0];
  for (let i = 0; i < 6; i += 1) EXPECT(Math.abs(skin.bind[TENDON_KEYS[i]] - I[i]) <= 3e-4, `skin.bind.${TENDON_KEYS[i]} is ${skin.bind[TENDON_KEYS[i]]}, want ${I[i]} (world-authored art binds at identity)`);
  skin.tendons.forEach((t, i) => {
    const bw = spec.refWorld(tNames[i]);
    for (let k = 0; k < 6; k += 1) EXPECT(Math.abs(t.bind[TENDON_KEYS[k]] - bw[k]) <= 3e-4, `tendon ${t.name} bind.${TENDON_KEYS[k]} is ${t.bind[TENDON_KEYS[k]]}, want ${bw[k].toFixed(5)}`);
  });
  // auto weights: every vertex weighted, at most 2 influences, weights sum to 1, same as the reference rig
  const refShape = spec.refNode('Tail shape'); const refPath = refShape.paths[0];
  const refBones = refPath.skin.tendons.map((t) => Object.values(spec.ref.nodes).find((n) => n.id === t.boneId).name);
  let maxW = 0;
  p.vertices.forEach((v, i) => {
    const ws = (v.weights || []).filter((w) => w.weight > 0);
    EXPECT(ws.length >= 1 && ws.length <= 2, `vertex ${i} has ${ws.length} influences, want 1..2`);
    const sum = ws.reduce((a, w) => a + w.weight, 0);
    EXPECT(Math.abs(sum - 1) <= 1e-3, `vertex ${i} weights sum to ${sum}`);
    const refW = refPath.vertices[i].weights;
    const refMap = {}; for (const rw of refW) refMap[refBones[rw.tendon]] = rw.weight;
    const gotMap = {}; for (const w of ws) gotMap[tNames[w.tendon]] = w.weight;
    for (const bn of new Set([...Object.keys(refMap), ...Object.keys(gotMap)])) {
      const diff = Math.abs((gotMap[bn] || 0) - (refMap[bn] || 0));
      if (diff > maxW) maxW = diff;
      EXPECT(diff <= 2e-4, `vertex ${i} weight for ${bn} is ${gotMap[bn] || 0}, reference ${refMap[bn] || 0}`);
    }
  });
  if (typeof S.auditSkin === 'function') {
    const probs = S.auditSkin(d, p);
    EXPECT(!probs.length, `skin audit: ${probs.join('; ')}`);
  }
  A.note(`Tail shape skinned to [${tNames.join(', ')}] with max 2 influences, ${p.vertices.length} vertices (max weight diff vs reference ${maxW.toExponential(1)})`);
}

// -------------------------------------------------------------------------------------------
// Phase: reorder — bring root layers into the final front-to-back order with "Bring forward"
// -------------------------------------------------------------------------------------------
async function phaseReorder() {
  const target = spec.REF_ROOT;
  for (let k = 0; k < target.length; k += 1) {
    let guard = 0;
    for (;;) {
      const d = await A.doc();
      const names = rootNames(d);
      const i = names.indexOf(target[k]);
      EXPECT(i >= 0, `root has no layer "${target[k]}"`);
      if (i <= k) break;
      guard += 1;
      if (guard > 24) throw new Error(`reorder stuck while moving "${target[k]}" forward (root = ${names.join(', ')})`);
      await A.selectRow(target[k]);
      await A.clickQ({ selector: '.v2-hier .v2-panel-foot button[title^="Bring forward"]' });
    }
  }
  const d = await A.doc();
  EXPECT(sameList(rootNames(d), target), `root order is [${rootNames(d).join(', ')}], want [${target.join(', ')}]`);
  const tree = spec.refTree();
  for (const [name, kids] of Object.entries(tree)) {
    const got = childrenNames(d, name);
    if (!sameList(got, kids)) throw new Error(`${name}: children [${got.join(', ')}] != [${kids.join(', ')}]`);
  }
  for (const name of target) {
    const n = A.need(d, name);
    if (!spec.PEN_SHAPES.includes(name)) {
      const t = spec.localTarget(name);
      const e = Math.max(Math.abs(n.x - t.x), Math.abs(n.y - t.y), Math.abs((n.rotation || 0) - t.rotation));
      if (e > 2e-4) throw new Error(`${name}: reordering changed its local transform (off by ${e})`);
    }
  }
  A.note(`root order = [${rootNames(d).join(', ')}]`);
}

// -------------------------------------------------------------------------------------------
// Animations: Timeline settings, Inspector Transform values, keyframe diamonds, KeyframeEditor
// -------------------------------------------------------------------------------------------
const FIELD_LABEL = { x: 'X', y: 'Y', rotation: 'Rotate', opacity: 'Opacity', scaleX: 'Scale X', scaleY: 'Scale Y' };
const TRACK_PROPS = { x: 'x', y: 'y', rotation: 'rotation', opacity: 'opacity', scaleX: 'scaleX', scaleY: 'scaleY' };

function verifyKey(key, tr, k, where) {
  const tol = tr.property === 'rotation' ? 2e-5 : 1e-5;
  EXPECT(Math.abs(key.value - k.value) <= tol, `${where}: value is ${key.value}, want ${k.value}`);
  const wi = k.interp || 'linear';
  const gi = key.interp || 'linear';
  EXPECT(gi === wi, `${where}: interpolation is ${gi}, want ${wi}`);
  if (wi === 'cubic' || wi === 'cubicValue') {
    for (const f of ['x1', 'y1', 'x2', 'y2']) {
      EXPECT(key.ease && Math.abs(key.ease[f] - k.ease[f]) <= 1e-9, `${where}: ease.${f} is ${key.ease && key.ease[f]}, want ${k.ease[f]}`);
    }
  } else if (wi === 'elastic') {
    EXPECT(key.ease && key.ease.easingValue === (k.ease.easingValue || 'easeOut'), `${where}: elastic easing is ${key.ease && key.ease.easingValue}, want ${k.ease.easingValue || 'easeOut'}`);
    for (const f of ['amplitude', 'period']) EXPECT(key.ease && Math.abs(key.ease[f] - k.ease[f]) <= 1e-9, `${where}: elastic ${f} is ${key.ease && key.ease[f]}, want ${k.ease[f]}`);
  } else {
    EXPECT(!key.ease, `${where}: ${wi} key should not carry an ease object (${JSON.stringify(key.ease)})`);
  }
}

function verifyTrack(d, animName, tr) {
  const where = `${animName} ${tr.node}.${tr.property}`;
  const track = findTrack(d, animName, tr.node, tr.property);
  EXPECT(track, `${where}: track is missing`);
  const wantKeys = [...tr.keys].sort((a, b) => a.frame - b.frame);
  const frames = track.keyframes.map((k) => k.frame).join(',');
  EXPECT(track.keyframes.length === wantKeys.length, `${where}: ${track.keyframes.length} keys, want ${wantKeys.length} (frames ${frames})`);
  EXPECT(frames === wantKeys.map((k) => k.frame).join(','), `${where}: key frames are [${frames}], want [${wantKeys.map((k) => k.frame).join(',')}]`);
  wantKeys.forEach((wk, i) => verifyKey(track.keyframes[i], tr, wk, `${where} @ ${wk.frame}`));
}

async function configureKey(animName, tr, k) {
  const where = `${animName} ${tr.node}.${tr.property} @ ${k.frame}`;
  const want = k.interp || 'linear';
  const ed = { scope: '.v2-keyframe-editor' };
  const cur = await page.evaluate(() => document.querySelector('.v2-keyframe-editor select')?.value ?? null);
  EXPECT(cur != null, `${where}: KeyframeEditor is not showing`);
  if (cur !== want) await A.selectOptionQ({ ...ed, label: 'Interpolation' }, want);
  if (want === 'cubic' || want === 'cubicValue') {
    const def = { x1: 0.42, y1: 0, x2: 0.58, y2: 1 };
    for (const f of ['x1', 'y1', 'x2', 'y2']) await A.setScopeField('.v2-keyframe-editor', f, String(k.ease[f] ?? def[f]));
  } else if (want === 'elastic') {
    await A.selectOptionQ({ ...ed, label: 'Easing' }, k.ease.easingValue || 'easeOut');
    await A.setScopeField('.v2-keyframe-editor', 'Amplitude', String(k.ease.amplitude ?? 1));
    await A.setScopeField('.v2-keyframe-editor', 'Period', String(k.ease.period ?? 0.4));
  }
  const d = await A.doc();
  const key = findTrack(d, animName, tr.node, tr.property)?.keyframes.find((x) => x.frame === k.frame);
  EXPECT(key, `${where}: key disappeared while editing`);
  verifyKey(key, tr, k, where);
}

/** Type every key of every track into the Timeline through real Inspector edits and the KeyframeEditor. */
async function authorTracks(animName, tracks) {
  for (const tr of tracks) {
    const label = FIELD_LABEL[tr.property];
    const trackName = `${tr.node}.${tr.property}`;
    const keys = [...tr.keys].sort((a, b) => a.frame - b.frame); // author in time order
    await A.selectRow(tr.node);
    for (let ki = 0; ki < keys.length; ki += 1) {
      const k = keys[ki];
      await A.seek(k.frame);
      // Typing a value into an Animate-mode Inspector field auto-keys a layer transform at the playhead
      // (the rest pose is not touched). A property that does not auto-key gets its first key from the
      // Inspector's keyframe diamond instead. Later keys: typing upserts a key at the playhead.
      if (ki === 0) {
        const before = await A.doc();
        EXPECT(!findTrack(before, animName, tr.node, tr.property), `${animName} ${trackName}: a track already existed before the first key`);
      }
      await A.setField('Transform', label, spec.fieldValue(tr.property, k.value));
      if (ki === 0) {
        const after = await A.doc();
        const auto = findTrack(after, animName, tr.node, tr.property);
        if (auto) {
          EXPECT(auto.keyframes.some((x) => x.frame === k.frame), `${animName} ${trackName}: auto-key did not write frame ${k.frame} (frames: ${auto.keyframes.map((x) => x.frame).join(',')})`);
          EXPECT(auto.keyframes.length === 1, `${animName} ${trackName}: auto-key wrote ${auto.keyframes.length} keys, want 1`);
        } else {
          await A.clickQ({ section: 'Transform', label, part: 'keyd' });
        }
      }
      const d = await A.doc();
      const track = findTrack(d, animName, tr.node, tr.property);
      const key = track && track.keyframes.find((x) => x.frame === k.frame);
      EXPECT(key, `${animName} ${trackName}: no key at frame ${k.frame} after typing (frames: ${track ? track.keyframes.map((x) => x.frame).join(',') : 'no track'})`);
      await A.clickTimelineKey(trackName, k.frame);
      await configureKey(animName, tr, k);
    }
    verifyTrack(await A.doc(), animName, tr);
    A.note(`${animName} · ${trackName}: ${tr.keys.length} key(s)`);
  }
}

async function phaseAnimIdle() {
  const want = spec.ANIMS.find((a) => a.name === 'Idle');
  EXPECT(want, 'spec has an Idle animation');
  await A.setMode('animate');
  await ui.fillSel('.v2-anim-name', 'Idle');
  // The drifting bubbles have keys past the 120-frame loop point, so author on an extended timeline
  // and trim it back afterwards (the keys stay on their tracks).
  await typeNth('.v2-tiny-num', 0, '150');
  await typeNth('.v2-tiny-num', 1, '60');
  await page.selectOption('.v2-loop-select', 'loop');
  await sleep(140);
  let d = await A.doc(); let a = d.animations[0];
  EXPECT(d.animations.length === 1 && a.name === 'Idle', `animations[0] is "${a.name}"`);
  EXPECT(a.duration === 150 && (a.fps || 60) === 60 && a.loop === 'loop', `Idle settings: duration ${a.duration}, fps ${a.fps}, loop ${a.loop}`);
  await authorTracks('Idle', want.tracks);
  await typeNth('.v2-tiny-num', 0, '120');
  d = await A.doc(); a = d.animations[0];
  EXPECT(a.duration === 120, `Idle duration is ${a.duration}, want 120`);
  EXPECT(a.tracks.length === want.tracks.length, `Idle has ${a.tracks.length} tracks, want ${want.tracks.length}`);
  for (const tr of want.tracks) verifyTrack(d, 'Idle', tr);
  const late = want.tracks.reduce((n, t) => n + t.keys.filter((k) => k.frame > 120).length, 0);
  A.note(`Idle: ${a.tracks.length} tracks, ${a.tracks.reduce((n, t) => n + t.keyframes.length, 0)} keys (${late} beyond the loop point), duration ${a.duration}, fps ${a.fps}, ${a.loop}`);
}

async function phaseAnimWave() {
  const want = spec.ANIMS.find((a) => a.name === 'Wave');
  EXPECT(want, 'spec has a Wave animation');
  await A.setMode('animate');
  await A.clickQ({ selector: '.v2-tl-head button[title="New animation"]' });
  await sleep(160);
  let d = await A.doc(); let s = await A.state();
  EXPECT(d.animations.length === 2, `New animation: document has ${d.animations.length} animations`);
  EXPECT(s.animId === d.animations[1].id, 'the new animation is the active one');
  await ui.fillSel('.v2-anim-name', 'Wave');
  await typeNth('.v2-tiny-num', 0, '90');
  await typeNth('.v2-tiny-num', 1, '60');
  await page.selectOption('.v2-loop-select', 'oneShot');
  await sleep(140);
  d = await A.doc(); let a = d.animations[1];
  EXPECT(a.name === 'Wave' && a.duration === 90 && (a.fps || 60) === 60 && a.loop === 'oneShot', `Wave settings: name ${a.name}, duration ${a.duration}, fps ${a.fps}, loop ${a.loop}`);
  await authorTracks('Wave', want.tracks);
  d = await A.doc(); a = d.animations[1];
  EXPECT(a.tracks.length === want.tracks.length, `Wave has ${a.tracks.length} tracks, want ${want.tracks.length}`);
  for (const tr of want.tracks) verifyTrack(d, 'Wave', tr);
  A.note(`Wave: ${a.tracks.length} tracks, ${a.tracks.reduce((n, t) => n + t.keyframes.length, 0)} keys, duration ${a.duration}, fps ${a.fps}, ${a.loop}`);
}

// -------------------------------------------------------------------------------------------
// Phase: statemachine — State mode: machine, view model, two animation states, transitions
// -------------------------------------------------------------------------------------------
async function phaseStatemachine() {
  const smUi = () => page.evaluate(() => { const s = window.__editor.state; return { mode: s.mode, smSel: s.smSel || null, smPlaying: !!s.smPlaying, smConnect: s.smConnect || null }; });
  const nodeEl = (id) => page.locator(`[data-sm="node"][data-state-id="${id}"]`);
  const clickSm = async (id, ms = 230) => { await page.locator(`[data-sm="${id}"]`).first().click(); await sleep(ms); };
  const fillAt = async (loc, text) => {
    await loc.click(); await page.keyboard.press('Control+A'); await page.keyboard.type(String(text));
    await page.keyboard.press('Enter'); await sleep(170);
  };
  const connect = async (fromId, toId) => {
    await nodeEl(fromId).click(); await sleep(160);
    const btn = page.locator('[data-sm="connect"]');
    EXPECT(await btn.isEnabled(), 'Connect button is enabled for the selected state');
    await btn.click(); await sleep(160);
    const st0 = await smUi();
    EXPECT(st0.smConnect && st0.smConnect.fromId === fromId, 'Connect enters connect mode from the selected state');
    await nodeEl(toId).click(); await sleep(260);
  };

  await A.clickQ({ selector: '[data-mode="state"]' });
  await sleep(400);
  let st = await smUi();
  EXPECT(st.mode === 'state' && st.smPlaying, 'State tab enters State mode and starts the preview');
  EXPECT(await page.locator('[data-sm="add-machine"]').count() === 1, 'empty State panel offers "+ State Machine"');

  await clickSm('add-machine', 320);
  await ui.fillSel('#machine-name', 'Kiko');
  await clickSm('add-vm-head', 260);
  await ui.fillSel('#vm-name', 'Kiko VM');
  await clickSm('add-vm-prop-number', 260);
  await ui.fillSel('#vm-prop-name', 'wave');
  await clickSm('add-state-animation', 300);
  await clickSm('add-state-animation', 300);

  let d = await A.doc();
  let sm = d.stateMachines[0]; let layer = sm.layers[0];
  const idleId = d.animations.find((a) => a.name === 'Idle').id;
  const waveIdA = d.animations.find((a) => a.name === 'Wave').id;
  const entryId = layer.entry.id;
  EXPECT(sm.name === 'Kiko' && sm.isDefault === true && sm.layers.length === 1, `machine is "${sm.name}" with one default layer`);
  EXPECT(layer.states.length === 2 && layer.states.every((s2) => s2.type === 'animation'), `two animation states exist (${layer.states.length})`);
  const idleState = layer.states[0].id; const waveState = layer.states[1].id;
  EXPECT(layer.states[0].animationId === idleId && layer.states[1].animationId === waveIdA, 'new animation states pick Wave/Idle in timeline order: first Idle, then Wave');
  const vm = d.viewModels[0]; const waveProp = vm && vm.properties[0];
  EXPECT(vm && vm.name === 'Kiko VM' && vm.properties.length === 1 && waveProp.name === 'wave' && waveProp.type === 'number', 'view model "Kiko VM" has one number property "wave"');

  await connect(entryId, idleState);
  await connect(idleState, waveState);
  await ui.fillSel('#tr-duration', '150');
  await clickSm('add-cond-vm', 280);
  {
    const row = page.locator('[data-sm="cond-row"]').first();
    const propLabel = await row.locator('select').nth(0).evaluate((el) => el.options[el.selectedIndex].textContent);
    EXPECT(/Kiko VM . wave/.test(propLabel), `view model condition defaults to "Kiko VM · wave" (is "${propLabel}")`);
    await row.locator('select').nth(1).selectOption('greaterThan'); await sleep(170);
    await fillAt(row.locator('input.v2-num'), '0.5');
  }
  await connect(waveState, idleState);
  await clickSm('add-cond-vm', 280);
  {
    const row = page.locator('[data-sm="cond-row"]').first();
    await row.locator('select').nth(1).selectOption('lessThan'); await sleep(170);
    await fillAt(row.locator('input.v2-num'), '0.5');
  }

  d = await A.doc(); sm = d.stateMachines[0]; layer = sm.layers[0];
  expectSm(layer, entryId, idleState, waveState, vm.id, waveProp.id);
  await sleep(300);
  const live = await page.evaluate(() => window.__v2.machineState());
  EXPECT(live && live.layers && live.layers[0].stateId === idleState, 'live preview settles in Idle after Entry -> Idle');
  A.note(`machine "Kiko": Entry -> Idle -> Wave (wave > 0.5, 150 ms blend) -> Idle (wave < 0.5); preview state ${live && live.layers[0].stateId === idleState ? 'Idle' : '?'}`);
}

function expectSm(layer, entryId, idleState, waveState, vmId, propId) {
  EXPECT(layer.entry.id === entryId && layer.entry.transitions.length === 1 && layer.entry.transitions[0].to === idleState, 'Entry has one transition to the Idle state');
  const s0 = layer.states.find((x) => x.id === idleState); const s1 = layer.states.find((x) => x.id === waveState);
  EXPECT(s0.transitions.length === 1 && s0.transitions[0].to === waveState, 'Idle -> Wave transition exists');
  const t01 = s0.transitions[0];
  EXPECT(t01.duration === 150 && t01.durationIsPercentage === false, `Idle -> Wave blend time is ${t01.duration}${t01.durationIsPercentage ? '%' : ' ms'}, want 150 ms`);
  const c01 = t01.conditions[0];
  EXPECT(t01.conditions.length === 1 && c01.kind === 'vm' && c01.vmId === vmId && c01.propertyId === propId && c01.op === 'greaterThan' && c01.value === 0.5, `Idle -> Wave condition is ${JSON.stringify(c01)}`);
  EXPECT(s1.transitions.length === 1 && s1.transitions[0].to === idleState, 'Wave -> Idle transition exists');
  const t10 = s1.transitions[0]; const c10 = t10.conditions[0];
  EXPECT(c10 && c10.kind === 'vm' && c10.vmId === vmId && c10.propertyId === propId && c10.op === 'lessThan' && c10.value === 0.5, `Wave -> Idle condition is ${JSON.stringify(c10)}`);
}

// -------------------------------------------------------------------------------------------
// Phase: export — save the editor document + RML, compile and render with the official Rive CLI
// -------------------------------------------------------------------------------------------
async function phaseExport() {
  const d = await A.doc();
  const docOut = JSON.parse(JSON.stringify(d));
  delete docOut.stateMachine; // legacy singular key from createDocument; not part of the v2 state-machine model
  mkdirSync(ORACLE_DIR, { recursive: true });
  writeFileSync(join(ORACLE_DIR, 'kiko.json'), JSON.stringify(docOut, null, 2), 'utf8');
  writeFileSync(join(ROOT, 'rea', 'oracle', 'kiko-ui-doc.json'), JSON.stringify(docOut, null, 2), 'utf8');
  const rmlInBrowser = await page.evaluate(() => window.__v2.exportRML());
  const rml = writeProject(ORACLE_DIR, docOut, 'kiko_ui_doc');
  EXPECT(rml === rmlInBrowser, 'scene.rml differs from what the editor exports (exportRML)');
  for (const [pat, what] of [
    [/<StateMachine name="Kiko"/, 'state machine "Kiko"'], [/<AnimationState /, 'animation states'], [/<StateTransition /, 'transitions'],
    [/<TransitionViewModelCondition /, 'view model condition'], [/<Skin /, 'skin'], [/<Tendon /, 'tendons'], [/<Weight |<CubicWeight /, 'skin weights'],
  ]) EXPECT(pat.test(rml), `RML contains ${what}`);

  const png = (n) => join(ORACLE_DIR, n);
  const cliIdle = runRive([ORACLE_DIR, '--advance=200', `--screenshot=${png('cli-idle.png')}`], { timeout: 120000 });
  const idleBuilt = /built \(([^)]*)\)/.exec(cliIdle.stderr);
  writeFileSync(join(OUT, 'export-cli-idle.log'), `status ${cliIdle.status}\n--- stdout ---\n${cliIdle.stdout}\n--- stderr ---\n${cliIdle.stderr}\n`, 'utf8');
  EXPECT(cliIdle.status === 0, `official CLI exited with ${cliIdle.status}: ${cliIdle.stderr.slice(-600)}`);
  EXPECT(idleBuilt && / 0 errors/.test(idleBuilt[1]), `official CLI compiles the UI-authored Kiko (${idleBuilt ? idleBuilt[1] : cliIdle.stderr.slice(0, 400)})`);
  EXPECT(existsSync(png('cli-idle.png')), 'CLI rendered the Idle frame');
  const cliWave = runRive([ORACLE_DIR, '--data=wave=1', '--advance=200', `--screenshot=${png('cli-wave.png')}`], { timeout: 120000 });
  const waveBuilt = /built \(([^)]*)\)/.exec(cliWave.stderr);
  writeFileSync(join(OUT, 'export-cli-wave.log'), `status ${cliWave.status}\n--- stdout ---\n${cliWave.stdout}\n--- stderr ---\n${cliWave.stderr}\n`, 'utf8');
  EXPECT(cliWave.status === 0, `official CLI with --data=wave=1 exited with ${cliWave.status}: ${cliWave.stderr.slice(-600)}`);
  EXPECT(waveBuilt && / 0 errors/.test(waveBuilt[1]), `official CLI compiles with --data=wave=1 (${waveBuilt ? waveBuilt[1] : cliWave.stderr.slice(0, 400)})`);
  EXPECT(/data: wave = 1/.test(cliWave.stdout + cliWave.stderr), 'CLI resolved --data=wave=1 against the bound view model');
  EXPECT(existsSync(png('cli-wave.png')), 'CLI rendered the Wave frame');
  A.note(`export: rea/oracle/kiko-ui-doc/kiko.json + scene.rml (${rml.length} chars), CLI build ${idleBuilt ? idleBuilt[1] : '?'}`);
  A.note(`CLI --data=wave=1 build ${waveBuilt ? waveBuilt[1] : '?'}`);
}

// -------------------------------------------------------------------------------------------
// Runner
// -------------------------------------------------------------------------------------------
const PHASE_FN = {
  artboard: phaseArtboard, backdrop: phaseBackdrop, 'pen-back': phasePenBack, 'pen-head': phasePenHead, face: phaseFace,
  groups: phaseGroups, fix: phaseFix, rig: phaseRig, reorder: phaseReorder,
  'anim-idle': phaseAnimIdle, 'anim-wave': phaseAnimWave, statemachine: phaseStatemachine, export: phaseExport,
};

const report = { phases: {}, startedAt: new Date().toISOString(), runList };
let current = null;
console.log(`kiko-author: phases ${runList.join(' -> ')} (${startDoc ? 'from checkpoint' : 'from a fresh document'})`);
try {
  for (const phase of runList) {
    current = phase;
    const t0 = Date.now();
    await PHASE_FN[phase]();
    const d = await A.doc();
    writeFileSync(ckptFile(phase), JSON.stringify(d, null, 2), 'utf8');
    const secs = Number(((Date.now() - t0) / 1000).toFixed(1));
    report.phases[phase] = {
      seconds: secs, nodes: Object.keys(d.nodes).length,
      animations: d.animations.map((a) => ({ name: a.name, duration: a.duration, fps: a.fps || 60, loop: a.loop || 'oneShot', tracks: a.tracks.length, keys: a.tracks.reduce((n, t) => n + t.keyframes.length, 0) })),
      stateMachines: (d.stateMachines || []).length,
    };
    console.log(`== phase ${phase} ok (${secs}s) — ${Object.keys(d.nodes).length} nodes, animations [${report.phases[phase].animations.map((a) => `${a.name} ${a.tracks} tracks/${a.keys} keys`).join(', ')}], state machines ${(d.stateMachines || []).length}\n`);
  }
} catch (e) {
  const msg = e && e.message ? e.message : String(e);
  console.error(`\n!! phase ${current} FAILED: ${msg}`);
  if (e && e.stack) console.error(e.stack.split('\n').slice(0, 7).join('\n'));
  report.failed = { phase: current, message: msg };
  writeFileSync(join(OUT, 'author-report.json'), JSON.stringify(report, null, 2), 'utf8');
  try { await ui.shot(`fail-${current}`); console.error('screenshot:', join(ui.outDir, `fail-${current}.png`)); } catch { /* ignore */ }
  await ui.done({ expectClean: false });
  process.exit(1);
}
report.ok = true; report.finishedAt = new Date().toISOString();
writeFileSync(join(OUT, 'author-report.json'), JSON.stringify(report, null, 2), 'utf8');
await ui.done();
if (process.exitCode) { console.error('kiko-author: finished, but the page reported errors (see above)'); process.exit(1); }
console.log(`kiko-author: ${runList.join(' -> ')} OK`);
