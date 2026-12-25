// Smoke test of the v2 editor with real mouse/keyboard events:
// draw rect/ellipse/star/pen/text/bone, select + move, edit via Inspector, animate + key + play.
// Run: node rea/v2-tests/ui-smoke.mjs
import { openEditor } from '../v2-drive.mjs';

const ui = await openEditor({ name: 'ui-smoke' });
const { page } = ui;
const assert = (cond, msg) => { if (!cond) { console.error('ASSERT FAILED:', msg); process.exitCode = 1; } else { console.log('ok -', msg); } };
const P = async (x, y) => ui.artToPage(x, y);
const S = () => ui.state();
const center = async (ax, ay) => { const c = await ui.canvasRect(); const p = await P(ax, ay); return { ...p, c }; };

// fit artboard first (the stage fits on load); artboard is 500x500
await page.waitForTimeout(300);
const c0 = await ui.canvasRect();
console.log('canvas', JSON.stringify(c0));

// ---------------------------------------------------------------- rectangle via drag
await ui.clickSel('[data-tool="rect"]');
assert((await S()).tool === 'rect', 'rect tool active');
let a = await P(120, 120); let b = await P(260, 230);
await ui.drag(a.x, a.y, b.x, b.y);
let s = await S();
let ids = Object.keys(s.doc.nodes);
assert(ids.length === 1, 'one node after rect drag');
let rect = s.doc.nodes[ids[0]];
console.log('rect', JSON.stringify({ name: rect.name, type: rect.type, x: rect.x, y: rect.y, path: rect.paths[0].type, w: rect.paths[0].width, h: rect.paths[0].height, paints: rect.paints.length }));
assert(rect.paths[0].type === 'rect' && rect.paths[0].width > 100 && rect.paths[0].height > 80, 'rect drawn at dragged size');
assert(s.sel[0] === rect.id, 'new rect selected');
await ui.shot('01-rect');

// ---------------------------------------------------------------- ellipse
await ui.clickSel('[data-tool="ellipse"]');
a = await P(300, 110); b = await P(400, 210);
await ui.drag(a.x, a.y, b.x, b.y);
s = await S();
const ell = Object.values(s.doc.nodes).find((n) => n.name === 'Ellipse');
assert(ell && ell.paths[0].type === 'ellipse' && ell.paths[0].width > 70, 'ellipse drawn');
console.log('ellipse', JSON.stringify({ x: ell.x, y: ell.y, w: ell.paths[0].width, h: ell.paths[0].height }));

// ---------------------------------------------------------------- star
await ui.clickSel('[data-tool="star"]');
a = await P(120, 310); b = await P(220, 410);
await ui.drag(a.x, a.y, b.x, b.y);
s = await S();
const star = Object.values(s.doc.nodes).find((n) => n.name === 'Star');
assert(star && star.paths[0].type === 'star' && star.paths[0].points === 5 && star.paths[0].innerRadius > 0, 'star drawn with 5 points + innerRadius');
await ui.shot('02-star');

// ---------------------------------------------------------------- pen (click points then Enter)
await ui.clickSel('[data-tool="pen"]');
for (const [px, py] of [[320, 300], [420, 320], [400, 420], [310, 400]]) { const p = await P(px, py); await ui.click(p.x, p.y); }
await ui.shot('03-pen-draft');
await ui.key('Enter');
s = await S();
const pen = Object.values(s.doc.nodes).find((n) => n.paths && n.paths[0].type === 'points');
assert(pen && pen.paths[0].vertices.length === 4, 'pen created a 4-vertex points path');
console.log('pen', JSON.stringify({ name: pen.name, closed: pen.paths[0].closed, verts: pen.paths[0].vertices.map((v) => [Math.round(v.x), Math.round(v.y)]) }));

// ---------------------------------------------------------------- text
await ui.clickSel('[data-tool="text"]');
a = await P(190, 60);
await ui.click(a.x, a.y);
s = await S();
const txt = Object.values(s.doc.nodes).find((n) => n.type === 'text');
assert(txt && txt.text === 'Text', 'text node placed');
await ui.shot('04-text');

// ---------------------------------------------------------------- bone
await ui.clickSel('[data-tool="bone"]');
a = await P(250, 440); b = await P(250, 330);
await ui.drag(a.x, a.y, b.x, b.y);
s = await S();
const bone = Object.values(s.doc.nodes).find((n) => n.type === 'bone');
assert(bone && bone.w > 60, 'bone created by drag');
console.log('bone', JSON.stringify({ name: bone.name, x: bone.x, y: bone.y, w: bone.w, rotation: bone.rotation }));

// ---------------------------------------------------------------- select + move the ellipse
await ui.clickSel('[data-tool="select"]');
a = await P(350, 160);
await ui.click(a.x, a.y);
s = await S();
assert(s.sel.length === 1 && s.sel[0] === ell.id, 'click selects ellipse on stage');
const before = { x: ell.x, y: ell.y };
a = await P(350, 160); b = await P(380, 185);
await ui.drag(a.x, a.y, b.x, b.y);
s = await S();
const ell2 = s.doc.nodes[ell.id];
console.log('ellipse moved', JSON.stringify({ before, after: { x: ell2.x, y: ell2.y } }));
assert(Math.abs(ell2.x - before.x - 30) < 4 && Math.abs(ell2.y - before.y - 25) < 4, 'drag moves ellipse by ~30,25');
await ui.shot('05-selected');

// ---------------------------------------------------------------- inspector edit (rotation + opacity + radius)
const setField = async (label, value) => {
  const ok = await page.evaluate(([lbl, val]) => {
    const fields = [...document.querySelectorAll('.v2-insp .v2-field')];
    const f = fields.find((el) => (el.querySelector('.v2-field-text')?.textContent || '').trim() === lbl);
    if (!f) return false;
    const inp = f.querySelector('input'); if (!inp) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    inp.focus(); setter.call(inp, String(val)); inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.blur();
    return true;
  }, [label, value]);
  await page.waitForTimeout(90);
  return ok;
};
assert(await setField('Rotate', 30), 'inspector Rotate field found');
assert(await setField('Opacity', 80), 'inspector Opacity field found');
s = await S();
const ell3 = s.doc.nodes[ell.id];
console.log('ellipse edited', JSON.stringify({ rotation: ell3.rotation, opacity: ell3.opacity, rotationDeg: (ell3.rotation * 180) / Math.PI }));
assert(Math.abs(ell3.rotation - Math.PI / 6) < 0.01 && Math.abs(ell3.opacity - 0.8) < 0.01, 'inspector edits applied (rotate 30deg, opacity 80%)');
await ui.shot('06-inspector-edit');

// ---------------------------------------------------------------- palette: change fill solid -> linear gradient
const palOk = await page.evaluate(() => {
  const card = document.querySelector('.v2-insp .v2-paint');
  if (!card) return false;
  const btn = [...card.querySelectorAll('.v2-source-seg button')].find((b) => b.textContent === 'Linear');
  if (!btn) return false; btn.click(); return true;
});
await page.waitForTimeout(150);
s = await S();
console.log('paint source after Linear:', s.doc.nodes[ell.id].paints[0].source.type, 'stops', (s.doc.nodes[ell.id].paints[0].source.stops || []).length);
assert(palOk && s.doc.nodes[ell.id].paints[0].source.type === 'linear', 'fill switched to linear gradient');
await ui.shot('07-gradient');

// ---------------------------------------------------------------- animate mode: key transform, move at frame, play
await ui.clickSel('[data-mode="animate"]');
await page.waitForTimeout(250);
s = await S();
assert(s.mode === 'animate', 'animate mode on');
const keyBtn = await page.evaluate(() => { const b = [...document.querySelectorAll('.v2-tl button')].find((x) => /Key transform/.test(x.textContent)); if (!b) return false; b.click(); return true; });
await page.waitForTimeout(200);
s = await S();
const a0 = s.doc.animations.find((x) => x.id === s.animId);
console.log('tracks after key transform', a0.tracks.map((t) => `${t.property}@${t.keyframes.map((k) => k.frame)}`).join(' '));
assert(keyBtn && a0.tracks.length === 6, 'Key transform created 6 tracks');
await ui.shot('08-animate-keys');

// move playhead to frame 30 by clicking the ruler
const ruler = await page.evaluate(() => { const r = document.querySelector('.v2-tl-ruler'); const b = r.getBoundingClientRect(); const ppf = (r.querySelector('.v2-tl-tick') && 1) || 1; return { x: b.x, y: b.y, w: b.width, h: b.height }; });
// compute ppf from tick spacing: ticks exist in DOM; instead use frame input
await ui.fillSel('.v2-frame-input', '30');
s = await S();
console.log('frame', s.frame);
assert(Math.abs(s.frame - 30) < 0.01, 'frame input seeks to 30');

// move the ellipse at frame 30 on the stage -> auto keys because tracks exist
const e30 = await P(ell2.x + 30, ell2.y + 25);
await ui.click(e30.x, e30.y);
s = await S();
const selNow = s.sel[0];
a = await P(ell2.x + 30, ell2.y + 25); b = await P(ell2.x - 50, ell2.y + 25);
await ui.drag(a.x, a.y, b.x, b.y);
s = await S();
const a1 = s.doc.animations.find((x) => x.id === s.animId);
const tx = a1.tracks.find((t) => t.objectId === selNow && t.property === 'x');
console.log('x track', JSON.stringify(tx && tx.keyframes.map((k) => [k.frame, Math.round(k.value)])));
assert(tx && tx.keyframes.some((k) => k.frame === 30), 'moving at frame 30 added an x key');
await ui.shot('09-key-at-30');

// play (loop mode) and observe frame advance
await page.selectOption('.v2-loop-select', 'loop');
await ui.clickSel('.v2-transport button[title="Go to start"]');
await page.waitForTimeout(120);
await page.evaluate(() => { const b = document.querySelector('.v2-play-btn'); b && b.click(); });
await page.waitForTimeout(320);
const f1 = (await S()).frame; const playing1 = (await S()).playing;
await page.waitForTimeout(300);
const f2 = (await S()).frame; const playing2 = (await S()).playing;
console.log('play(loop)', JSON.stringify({ playing1, f1, f2, playing2 }));
assert(playing1 && playing2 && f2 > f1 && f2 - f1 > 5, 'loop playback advances frames (~18 frames in 300ms at 60fps)');
await ui.shot('10-playing');
await page.evaluate(() => { const b = document.querySelector('.v2-play-btn'); b && b.click(); });
await page.waitForTimeout(120);
const pausedF = (await S()).frame; await page.waitForTimeout(200);
assert((await S()).playing === false && (await S()).frame === pausedF, 'pause stops playback');
// one-shot: jump near the end and play -> stops at duration
await page.selectOption('.v2-loop-select', 'oneShot');
await ui.fillSel('.v2-frame-input', '56');
await page.evaluate(() => { const b = document.querySelector('.v2-play-btn'); b && b.click(); });
await page.waitForTimeout(500);
const endS = await S();
console.log('play(oneShot)', JSON.stringify({ frame: endS.frame, playing: endS.playing }));
assert(endS.playing === false && endS.frame === 60, 'one-shot playback stops at the last frame');

// undo/redo sanity via top bar
const snap = async () => JSON.stringify((await S()).doc.animations);
const beforeUndo = await snap();
await ui.clickSel('#v2-undo');
const afterUndo = await snap();
await ui.clickSel('#v2-redo');
const afterRedo = await snap();
console.log('undo/redo', { changed: beforeUndo !== afterUndo, restored: afterRedo === beforeUndo });
assert(beforeUndo !== afterUndo && afterRedo === beforeUndo, 'undo then redo restores state');

await ui.done();
