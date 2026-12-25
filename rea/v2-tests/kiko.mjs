// Kiko the Fox in the v2 editor with real mouse/keyboard input:
// load the character doc, inspect layers, switch to the Wave animation, scrub frames, play,
// key the selected layer at a frame, edit it through the Inspector, undo.
// Run: node rea/v2-tests/kiko.mjs   (needs the SPA server on 4182 + built dist with v2-kiko.json)
import { openEditor } from '../v2-drive.mjs';

const ui = await openEditor({ name: 'kiko', url: '/editor?doc=/v2-kiko.json&fresh=1', width: 1700, height: 1000 });
const { page } = ui;
const assert = (cond, msg) => { if (!cond) { console.error('ASSERT FAILED:', msg); process.exitCode = 1; } else { console.log('ok -', msg); } };
const S = () => ui.state();
const anim = async () => { const s = await S(); return s.doc.animations.find((a) => a.id === s.animId); };

// wait for the ?doc= fetch to replace the starter document
await page.waitForFunction(() => window.__editor && window.__editor.state.doc.name === 'Kiko the Fox', null, { timeout: 15000 });
await page.waitForTimeout(600);
let s = await S();
const nodes = Object.values(s.doc.nodes);
const shapes = nodes.filter((n) => n.type === 'shape');
const groups = nodes.filter((n) => n.type === 'node');
console.log('loaded', JSON.stringify({ name: s.doc.name, nodes: nodes.length, shapes: shapes.length, groups: groups.length, anims: s.doc.animations.map((a) => `${a.name}:${a.duration}f/${a.tracks.length}tr`) }));
assert(s.doc.artboard.width === 800 && s.doc.artboard.height === 800, 'artboard is 800x800');
assert(shapes.length === 29 && groups.length === 9, '29 shapes + 9 groups loaded');
assert(s.doc.animations.length === 2 && s.doc.animations[1].name === 'Wave', 'Idle + Wave animations present');
await ui.shot('01-kiko-design');

// hierarchy shows the character's layers
const rows = await page.evaluate(() => [...document.querySelectorAll('.v2-tree .v2-row')].map((r) => r.getAttribute('data-name')));
console.log('hierarchy rows:', rows.length, rows.slice(0, 12).join(', '), '…');
assert(rows.includes('Head') && rows.includes('Tail') && rows.includes('ArmR') && rows.includes('Shadow'), 'hierarchy lists Kiko layers');

// select the Head group via a real click in the hierarchy
await ui.clickSel('[data-name="Head"] .v2-row-name');
s = await S();
const head = nodes.find((n) => n.name === 'Head');
assert(s.sel.length === 1 && s.sel[0] === head.id, 'clicking the Head row selects the Head group');
await ui.shot('02-head-selected');

// animate mode + choose Wave
await ui.clickSel('[data-mode="animate"]');
await page.waitForTimeout(200);
await page.selectOption('.v2-anim-select', { label: 'Wave' });
await page.waitForTimeout(250);
s = await S();
let a = await anim();
assert(s.mode === 'animate' && a.name === 'Wave' && s.frame === 0, 'Wave animation selected in animate mode');

// scrub Wave with the frame input
for (const f of [20, 40, 64]) {
  await ui.fillSel('.v2-frame-input', String(f));
  s = await S();
  assert(Math.abs(s.frame - f) < 0.01, `scrubbed to frame ${f}`);
  if (f === 20) await ui.shot('03-wave-f20');
  if (f === 40) await ui.shot('04-wave-f40');
  if (f === 64) await ui.shot('05-wave-f64');
}

// play from frame 70 -> one-shot ends at 90
await ui.fillSel('.v2-frame-input', '70');
await page.evaluate(() => { const b = document.querySelector('.v2-play-btn'); b && b.click(); });
await page.waitForTimeout(250);
const mid = await S();
await page.waitForTimeout(900);
const end = await S();
console.log('wave play', JSON.stringify({ mid: Math.round(mid.frame * 10) / 10, midPlaying: mid.playing, end: end.frame, endPlaying: end.playing }));
assert(mid.playing && mid.frame > 70, 'Wave plays forward from frame 70');
assert(end.playing === false && end.frame === 90, 'one-shot Wave stops at frame 90');

// key the Nose layer through the UI at frame 40, then move it with the Inspector
await ui.fillSel('.v2-frame-input', '40');
await ui.clickSel('[data-name="Nose"] .v2-row-name');
s = await S();
const nose = nodes.find((n) => n.name === 'Nose');
assert(s.sel.length === 1 && s.sel[0] === nose.id, 'clicking the Nose row selects the Nose shape');
a = await anim();
const beforeTracks = a.tracks.length;
await ui.clickSel('.v2-tl-head button.v2-btn');   // "Key transform"
await page.waitForTimeout(200);
a = await anim();
const noseTracks = a.tracks.filter((t) => t.objectId === nose.id);
console.log('key transform on Nose:', noseTracks.map((t) => `${t.property}@${t.keyframes.map((k) => k.frame)}`).join(' '));
assert(a.tracks.length === beforeTracks + 6 && noseTracks.every((t) => t.keyframes.some((k) => k.frame === 40)), 'Key transform added 6 tracks for Nose with a key at frame 40');
assert(noseTracks.every((t) => t.keyframes.length === 1), 'new tracks hold a single key each');

// edit X via the Inspector (the x track already has a key at 40 -> it is updated in place)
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
assert(await setField('X', 34), 'Inspector X field found for Nose');
a = await anim();
const xt = a.tracks.find((t) => t.objectId === nose.id && t.property === 'x');
const yt = a.tracks.find((t) => t.objectId === nose.id && t.property === 'y');
console.log('Nose x track:', JSON.stringify(xt.keyframes.map((k) => [k.frame, Math.round(k.value * 100) / 100])), 'y track:', JSON.stringify(yt.keyframes.map((k) => [k.frame, Math.round(k.value * 100) / 100])));
assert(xt && xt.keyframes.length === 1 && Math.abs(xt.keyframes[0].value - 34) < 0.01 && xt.keyframes[0].frame === 40, 'editing X at frame 40 updates the key there (value 34)');
assert(yt.keyframes.length === 1 && yt.keyframes[0].frame === 40, 'y key stays at frame 40');
await ui.shot('06-nose-keyed');

// undo restores Wave (two undos: the X edit + the key transform)
await ui.clickSel('#v2-undo');
await ui.clickSel('#v2-undo');
await page.waitForTimeout(120);
a = await anim();
assert(a.tracks.length === beforeTracks, 'undo removes the newly added Nose tracks');

// export RML straight from the editor page and sanity-check it mentions the character
const xml = await page.evaluate(() => window.__v2.exportRML());
console.log('RML from editor:', xml.length, 'bytes; shapes:', (xml.match(/<Shape /g) || []).length, 'animations:', (xml.match(/<LinearAnimation /g) || []).length);
assert(xml.includes('name="Kiko the Fox"') && xml.includes('name="Wave"') && (xml.match(/<Shape /g) || []).length === 29, 'editor exportRML emits all 29 shapes and the Wave animation');

await ui.done();
