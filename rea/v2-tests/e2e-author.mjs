// End-to-end parity authoring run (clone side of the Ultimate REA desktop capture
// desktop-rea-e2e-01-author): create a blank file, add a 500x500 artboard, draw a rectangle with the R
// shortcut, draw an ellipse with the O shortcut, select the rectangle. Viewport 1707x960 = the real Rive
// window rect, so the screenshots can be put side by side with the real editor's.
// Run: node rea/v2-tests/e2e-author.mjs   (needs `npm run build`, rea/ensure-servers.ps1)
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openEditor } from '../v2-drive.mjs';

const ui = await openEditor({ name: 'e2e', url: '/editor?fresh=1', width: 1707, height: 960 });
const { page } = ui;
const doc = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__editor.state.doc)));
const snap = async (tag) => {
  const d = await doc();
  const s = await ui.state();
  const info = await page.evaluate(() => {
    const c = document.getElementById('v2-canvas').getBoundingClientRect();
    return { zoom: window.__stage.view.getView().zoom, canvas: { x: c.x, y: c.y, w: c.width, h: c.height }, text: document.body.innerText };
  });
  return {
    tag,
    artboard: { w: d.artboard.width, h: d.artboard.height, fill: d.artboard.fill, children: d.artboard.children.slice() },
    nodes: Object.values(d.nodes).map((n) => ({ id: n.id, type: n.type, name: n.name, x: n.x, y: n.y, w: n.w, h: n.h, fills: (n.paints || []).filter((p) => p.type === 'fill').map((p) => p.color) })),
    sel: s.sel, tool: s.tool, mode: s.mode, zoom: info.zoom, canvas: info.canvas, text: info.text,
  };
};

const out = [];
await ui.wait(400);
out.push(await snap('01-fresh'));
await ui.shot('01-fresh');

// rectangle (R) at artboard (100,100)-(260,220)
await ui.clickSel('#v2-canvas');
await ui.key('r'); await ui.wait(140);
let a = await ui.artToPage(100, 100); let b = await ui.artToPage(260, 220);
await ui.drag(a.x, a.y, b.x, b.y);
await ui.wait(320);
out.push(await snap('02-rect'));
await ui.shot('02-rect');

// ellipse (O) at artboard (300,140)-(380,220)
await ui.key('o'); await ui.wait(140);
a = await ui.artToPage(300, 140); b = await ui.artToPage(380, 220);
await ui.drag(a.x, a.y, b.x, b.y);
await ui.wait(320);
out.push(await snap('03-ellipse'));
await ui.shot('03-ellipse');

// select the rectangle on the stage (V, click its centre)
await ui.key('v'); await ui.wait(140);
a = await ui.artToPage(180, 160);
await ui.click(a.x, a.y);
await ui.wait(320);
out.push(await snap('04-rect-selected'));
await ui.shot('04-rect-selected');

writeFileSync(join(ui.outDir, 'e2e-clone.json'), JSON.stringify(out, null, 2), 'utf8');
for (const s of out) {
  console.log(`== ${s.tag}: zoom=${Number(s.zoom).toFixed(3)} tool=${s.tool} sel=${JSON.stringify(s.sel)} artboard=${s.artboard.w}x${s.artboard.h} fill=${s.artboard.fill} children=${JSON.stringify(s.artboard.children)}`);
  for (const n of s.nodes) console.log(`   node ${n.type} ${n.name} (${n.x},${n.y}) ${n.w}x${n.h} fills=${JSON.stringify(n.fills)}`);
}
console.log('--- inspector text (04) ---\n' + out[out.length - 1].text.split('\n').slice(0, 60).join(' | '));
await ui.done();
