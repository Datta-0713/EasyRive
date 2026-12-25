// Background-fill data-binding UI test: bind the artboard background fill to a view model colour
// property through State-mode Data Binding with real mouse/keyboard input, drive the colour from the
// preview control, check the live overrides + the rendered stage pixels, unbind/rebind, then compile the
// exported project with the official Rive CLI and compare CLI pixels with the bound colour.
//
//   node rea/v2-tests/bgbind.mjs        (needs `npm run build` and rea/ensure-servers.ps1)
//
// Document under test: BUILDERS.bg() from rea/tools/sm-doc.mjs (200x120 artboard, authored fill
// #14161b, one white 20x20 dot centred at (90,50), Idle animation, Entry -> Idle machine) with the
// pre-made background bind and its view model stripped, so the editor starts with no view models.
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { openEditor, ROOT } from '../v2-drive.mjs';
import { runRive } from '../tools/rive.mjs';
import { writeProject } from '../tools/export-rml.mjs';
import { decodePng } from '../tools/png.mjs';
import { BUILDERS } from '../tools/sm-doc.mjs';

let failures = 0;
const assert = (cond, msg) => {
  if (!cond) { failures += 1; console.error('FAIL -', msg); process.exitCode = 1; } else console.log('ok -', msg);
};

const startDoc = BUILDERS.bg();
startDoc.artboard.binds = [];
startDoc.viewModels = [];
startDoc.artboard.viewModelId = null;
startDoc.artboard.viewModelInstanceId = null;
const dotId = startDoc.artboard.children[0];
const BG_PLAIN = [20, 22, 27];    // authored #14161b
const BG_WHITE = [255, 255, 255]; // new colour property default #ffffffff
const BG_BLUE = [51, 102, 255];   // #3366ffff typed in the preview control
const BG_RED = [255, 51, 102];    // #FF3366 via --data=Color=FF3366
const BG_GREEN = [0, 255, 0];     // #00FF00 via --data=Color=00FF00

const ui = await openEditor({ name: 'bgbind', url: '/editor?fresh=1', doc: startDoc });
const { page } = ui;
const wait = (ms) => page.waitForTimeout(ms);
const doc = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__editor.state.doc)));
const overrides = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__v2.overrides())));
const SIDE = '[data-sm="side"]';
const BG_ROW = '[data-sm="bg-bind-row"]';
const ADD_BG = '[data-sm="add-bg-bind"]';
/** Screenshot the live page and read one pixel (viewport coordinates = PNG pixel at deviceScaleFactor 1). */
async function pagePixel(x, y) {
  const img = decodePng(await page.screenshot());
  const px = Math.max(0, Math.min(img.width - 1, Math.round(x)));
  const py = Math.max(0, Math.min(img.height - 1, Math.round(y)));
  const i = (py * img.width + px) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}
/** Sample the stage at an artboard point (converted through the live view transform). */
async function artPixel(ax, ay) {
  const p = await ui.artToPage(ax, ay);
  assert(p && Number.isFinite(p.x) && Number.isFinite(p.y), `artboard point (${ax},${ay}) maps to the page`);
  return pagePixel(p.x, p.y);
}
const same = (a, b, tol = 2) => a && a.length === 3 && Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;
const rgb = (a) => (a ? `rgb(${a.join(',')})` : 'none');
const isOpen = async (id) => (await page.locator(`[data-sm="${id}"]`).first().getAttribute('data-open')) === '1';
async function ensureOpen(id) {
  if (!(await page.locator(`[data-sm="${id}"]`).count())) return false;
  if (!(await isOpen(id))) { await page.locator(`[data-sm="${id}"] .v2-section-head`).click(); await wait(240); }
  return isOpen(id);
}
/** Type a colour into the preview side panel's control for the given view model property. */
async function typePreviewColor(vmId, propId, text) {
  const group = page.locator(`${SIDE} [data-sm="vm-ctl-group"][data-id="${vmId}"]`);
  const field = group.locator(`[data-sm="vm-ctl"][data-id="${propId}"] .v2-colorfield input.v2-input`);
  await field.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await wait(260);
}

// ------------------------------------------------------------------------------ 1. State mode, Data Binding
await ui.clickSel('[data-mode="state"]');
await wait(450);
assert((await ui.state()).mode === 'state', 'editor is in State mode');
assert(await page.locator('[data-sm="add-machine-insp"]').count() === 0, 'the fixture document already has a state machine, so the inspector sections are mounted');
assert(await page.locator('[data-sm="sec-binds"]').count() === 1, 'Data Binding section exists in the State inspector');
assert(!(await isOpen('sec-binds')), 'Data Binding starts collapsed when nothing is selected and the background is unbound');
await page.locator('[data-sm="sec-binds"] .v2-section-head').click();
await wait(240);
assert(await isOpen('sec-binds'), 'Data Binding opens');
assert(await page.locator('[data-sm="sec-binds"] .sm-sub').first().textContent() === 'Artboard background fill', 'the section leads with the Artboard background fill group');
assert(await page.locator(BG_ROW).count() === 0 && await page.locator('[data-sm="del-bg-bind"]').count() === 0, 'no background bind row while the background is unbound');
assert(await page.locator(ADD_BG).count() === 1, '"+ Bind background fill" button is offered');
assert((await page.locator(ADD_BG).textContent()).includes('(adds a Color property)'), 'the button says it will add a Color property (no colour property exists yet)');
let d = await doc();
assert((d.artboard.binds || []).length === 0 && (d.viewModels || []).length === 0, 'document starts with no binds and no view models');
assert(d.artboard.fill === '#14161b', 'authored artboard fill is #14161b');
// the unbound preview shows the authored fill at artboard (10,10) and the white dot at (90,50)
let bg = await artPixel(10, 10);
let dot = await artPixel(90, 50);
assert(same(bg, BG_PLAIN), `unbound stage shows the authored background fill ${rgb(BG_PLAIN)} (got ${rgb(bg)})`);
assert(same(dot, BG_WHITE), `dot renders white (got ${rgb(dot)})`);
assert((await overrides() || { __artboardFill: undefined }).__artboardFill === undefined, 'no artboard override while unbound');
await ui.shot('01-unbound');

// ------------------------------------------------------------------------------ 2. + Bind background fill
await page.locator(ADD_BG).click();
await wait(320);
d = await doc();
let bind = (d.artboard.binds || [])[0];
assert(d.artboard.binds.length === 1 && bind.property === 'fill' && bind.vmId && bind.propertyId, 'clicking the button adds an artboard bind { property: "fill", vmId, propertyId }');
let vm = (d.viewModels || [])[0];
assert(d.viewModels.length === 1 && vm.name === 'ViewModel' && vm.properties.length === 1, 'a view model with one property is created');
let prop = vm.properties[0];
assert(prop.type === 'color' && prop.name === 'Color', 'the property is a colour named "Color"');
assert(bind.vmId === vm.id && bind.propertyId === prop.id, 'the bind points at the new colour property');
assert(vm.instances[0].values[prop.id] === '#ffffffff', 'the default instance value is #ffffffff');
assert(d.artboard.viewModelId === vm.id && d.artboard.viewModelInstanceId === vm.instances[0].id, 'the artboard is bound to the new view model + its default instance');
assert(d.artboard.fill === '#14161b', 'the authored artboard fill is left untouched (the bind wins at runtime)');
assert(await page.locator(BG_ROW).count() === 1, 'one background bind row is rendered');
assert(await page.locator(`${BG_ROW} [data-sm="del-bg-bind"]`).count() === 1 && await page.locator(`${BG_ROW} #bg-bind-vm`).count() === 1, 'the row has a colour-property select and a delete button');
assert(await page.locator('#bg-bind-vm').inputValue() === `${vm.id}:${prop.id}`, 'the property select shows the bound colour property');
assert(await page.locator(ADD_BG).count() === 0, 'the add button disappears once the background is bound');
assert((await page.locator('[data-sm="sec-binds"] .sm-badge').first().textContent()) === '1', 'the section badge counts the background bind');
let ov = await overrides();
assert(ov && ov.__artboardFill && String(ov.__artboardFill.colorValue).toLowerCase() === '#ffffffff', 'the runtime reports the bound colour under __artboardFill.colorValue (#ffffffff)');
bg = await artPixel(10, 10);
assert(same(bg, BG_WHITE), `stage background follows the bound view model colour (expected ${rgb(BG_WHITE)}, got ${rgb(bg)})`);
dot = await artPixel(90, 50);
assert(same(dot, BG_WHITE), `dot is unaffected by the background bind (got ${rgb(dot)})`);
await ui.shot('02-bound-white');

// ------------------------------------------------------------------------------ 3. drive the colour from the preview control
assert(await page.locator(`${SIDE} [data-sm="vm-ctl-group"]`).count() === 1, 'the preview side panel lists the new view model');
const field = page.locator(`${SIDE} [data-sm="vm-ctl"][data-id="${prop.id}"] .v2-colorfield input.v2-input`);
assert(await field.count() === 1, 'the preview panel renders a colour control for the colour property');
await typePreviewColor(vm.id, prop.id, '#3366ffff');
ov = await overrides();
assert(String(ov.__artboardFill.colorValue).toLowerCase() === '#3366ffff', 'typing #3366ffff in the preview control updates the artboard override');
bg = await artPixel(10, 10);
assert(same(bg, BG_BLUE), `stage background repaints to #3366ff (expected ${rgb(BG_BLUE)}, got ${rgb(bg)})`);
dot = await artPixel(90, 50);
assert(same(dot, BG_WHITE), 'dot stays white while only the background is bound');
d = await doc();
assert(d.artboard.fill === '#14161b' && d.viewModels[0].instances[0].values[prop.id] === '#ffffffff', 'preview edits change the runtime only: authored fill and instance default are unchanged');
await ui.shot('03-bound-blue');

// ------------------------------------------------------------------------------ 4. layer group still works alongside
await page.evaluate((id) => window.__editor.select([id]), dotId);
await wait(260);
assert(await page.locator('[data-sm="bind-row"]').count() === 0 && await page.locator('#bind-prop').count() === 1 && await page.locator('[data-sm="add-bind"]').count() === 1, 'selecting a layer shows its layer binding controls');
assert(await page.locator(BG_ROW).count() === 1 && await page.locator('[data-sm="del-bg-bind"]').count() === 1, 'the background bind row stays while a layer is selected');
assert(await page.locator('[data-sm="add-bind"]').isDisabled(), 'the layer add button is disabled for a number property because only a colour property exists');
await page.evaluate(() => window.__editor.select([]));
await wait(240);

// ------------------------------------------------------------------------------ 5. unbind / rebind
await page.locator('[data-sm="del-bg-bind"]').click();
await wait(320);
d = await doc();
ov = await overrides();
assert(d.artboard.binds.length === 0, 'the delete button removes the background bind');
assert(!ov.__artboardFill, 'no artboard override after unbinding');
assert(await page.locator(BG_ROW).count() === 0 && await page.locator(ADD_BG).count() === 1, 'the row is replaced by the add button');
assert((await page.locator(ADD_BG).textContent()) === '+ Bind background fill', 'the add button no longer offers to add a property (a colour property now exists)');
bg = await artPixel(10, 10);
assert(same(bg, BG_PLAIN), `unbound stage returns to the authored fill ${rgb(BG_PLAIN)} (got ${rgb(bg)})`);
await ui.shot('04-unbound-again');
await page.locator(ADD_BG).click();
await wait(320);
d = await doc();
bind = (d.artboard.binds || [])[0];
assert(d.artboard.binds.length === 1 && d.viewModels.length === 1, 're-binding reuses the existing view model (no duplicate is created)');
assert(bind.vmId === vm.id && bind.propertyId === prop.id, 're-binding reuses the same colour property');
ov = await overrides();
assert(String(ov.__artboardFill.colorValue).toLowerCase() === '#ffffffff', 'the restarted preview seeds the background from the instance default again');
bg = await artPixel(10, 10);
assert(same(bg, BG_WHITE), `stage background is white again (got ${rgb(bg)})`);
await ui.shot('05-bound-again');
await typePreviewColor(vm.id, prop.id, '#3366ffff');
bg = await artPixel(10, 10);
assert(same(bg, BG_BLUE), `preview control still drives the background after re-binding (got ${rgb(bg)})`);

// ------------------------------------------------------------------------------ 6. export + official CLI
const docOut = JSON.parse(JSON.stringify(await doc()));
const oracleDoc = resolve(ROOT, 'rea', 'oracle', 'bg-ui-doc.json');
writeFileSync(oracleDoc, JSON.stringify(docOut, null, 2), 'utf8');
const rmlInBrowser = await page.evaluate(() => window.__v2.exportRML());
const dir = resolve(ROOT, 'rea', 'oracle', 'bg-ui-doc');
if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
const rml = writeProject(dir, docOut, 'bg_ui_doc');
assert(rml === rmlInBrowser, 'exported RML matches what the editor downloads');
const bgBlock = /<Fill name="Background">\s*<SolidColor colorValue="FF14161B" name="Color" id="(0:\d+)">\s*<DataBindContext sourcePathIds="(0:\d+)-(0:\d+)" propertyKey="37"\/>\s*<\/SolidColor>\s*<\/Fill>/.exec(rml);
assert(bgBlock, 'RML background SolidColor is opened, gets an id and carries <DataBindContext ... propertyKey="37"/>');
assert((rml.match(/propertyKey="37"/g) || []).length === 1 && (rml.match(/<DataBindContext /g) || []).length === 1, 'the background bind is the only DataBindContext in the export');
assert(/<ViewModelPropertyColor name="Color" id="0:\d+"\/>/.test(rml) && /<ViewModelInstanceColor propertyValue="FFFFFFFF" viewModelPropertyId="0:\d+"\/>/.test(rml), 'RML keeps the colour property and its instance default FFFFFFFF (preview edits were runtime-only)');
assert(docOut.artboard.binds.length === 1 && docOut.artboard.binds[0].property === 'fill', 'exported doc carries the background bind');
await ui.shot('06-exported');

const cli1 = runRive([dir, '--advance=4', `--screenshot=${resolve(dir, 'cli-default.png')}`], { timeout: 90000 });
let built = /built \(([^)]*)\)/.exec(cli1.stderr);
assert(cli1.status === 0 && built && / 0 errors/.test(built[1]), `official CLI compiles the exported background-bind project (${built ? built[1] : cli1.stderr.slice(0, 240)})`);
function cliPixels(file) {
  const img = decodePng(readFileSync(file));
  const at = (x, y) => { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
  return { bg: at(8, 8), dot: at(90, 50), w: img.width, h: img.height };
}
const p1 = cliPixels(resolve(dir, 'cli-default.png'));
assert(p1.w === 200 && p1.h === 120, 'CLI rendered the 200x120 artboard');
assert(same(p1.bg, BG_WHITE), `CLI without --data paints the background with the view model default (expected ${rgb(BG_WHITE)}, got ${rgb(p1.bg)})`);
const cli2 = runRive([dir, '--data=Color=FF3366', '--advance=4', `--screenshot=${resolve(dir, 'cli-data.png')}`], { timeout: 90000 });
assert(cli2.status === 0, 'official CLI accepts --data=Color=FF3366 on the background bind');
const p2 = cliPixels(resolve(dir, 'cli-data.png'));
assert(same(p2.bg, BG_RED) && same(p2.dot, BG_WHITE), `CLI with --data=Color=FF3366 paints the background ${rgb(BG_RED)} and leaves the dot white (bg ${rgb(p2.bg)}, dot ${rgb(p2.dot)})`);
const cli3 = runRive([dir, '--advance=2', '--data=Color=00FF00', '--advance=2', `--screenshot=${resolve(dir, 'cli-mid.png')}`], { timeout: 90000 });
assert(cli3.status === 0, 'official CLI accepts a mid-run colour change');
const p3 = cliPixels(resolve(dir, 'cli-mid.png'));
assert(same(p3.bg, BG_GREEN), `mid-run --data=Color=00FF00 repaints the background ${rgb(BG_GREEN)} (got ${rgb(p3.bg)})`);

await ui.done();
assert(ui.pageErrors.length === 0, 'no page errors');
assert(ui.consoleErrors.filter((t) => !/fonts\.googleapis|fonts\.gstatic|ERR_NAME_NOT_RESOLVED|net::ERR/.test(t)).length === 0, 'no console errors');
console.log(failures ? `bgbind UI test: ${failures} FAILED` : 'bgbind UI test: all passed');
