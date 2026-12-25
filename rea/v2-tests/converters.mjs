// Converter UI test: create a Math (operationValue) converter and a range mapper through the
// State-mode Converters section with real mouse/keyboard input, toggle the modulo/reverse flags,
// check the document + exported RML, and compile the exported project with the official Rive CLI.
//
//   node rea/v2-tests/converters.mjs        (needs `npm run build` and rea/ensure-servers.ps1)
//
// Document under test: public/v2-kiko.json (no converters initially).
import { writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { openEditor, ROOT } from '../v2-drive.mjs';
import { runRive } from '../tools/rive.mjs';
import { writeProject } from '../tools/export-rml.mjs';

let failures = 0;
const assert = (cond, msg) => {
  if (!cond) { failures += 1; console.error('FAIL -', msg); process.exitCode = 1; } else console.log('ok -', msg);
};

const ui = await openEditor({ name: 'converters', url: '/editor?doc=/v2-kiko.json' });
const { page } = ui;
const wait = (ms) => page.waitForTimeout(ms);
const doc = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__editor.state.doc)));

// ------------------------------------------------------------------------------ 1. open Converters
await ui.clickSel('[data-mode="state"]');
await wait(380);
// public/v2-kiko.json has no state machine, and the State inspector only shows its document-level
// sections (inputs, view models, converters, ...) once a machine exists. Add one through the UI.
assert(await page.locator('[data-sm="add-machine-insp"]').count() === 1, 'empty State inspector offers "+ Add state machine"');
await page.locator('[data-sm="add-machine-insp"]').click();
await wait(320);
assert(((await doc()).stateMachines || []).length === 1, 'state machine created so the inspector sections mount');
if (await page.locator('[data-sm="sec-converters"]').getAttribute('data-open') !== '1') {
  await page.locator('[data-sm="sec-converters"] .v2-section-head').click();
  await wait(220);
}
assert(await page.locator('[data-sm="sec-converters"]').getAttribute('data-open') === '1', 'Converters section opens in State mode');
assert(((await doc()).converters || []).length === 0, 'Kiko document starts with no converters');
assert(await page.locator('[data-sm="add-conv-math"]').count() === 1 && await page.locator('[data-sm="add-conv-to-number"]').count() === 1 && await page.locator('[data-sm="add-conv-to-string"]').count() === 1,
  'creator buttons for Math, To number and To string are offered');
await ui.shot('01-converters-empty');

// ------------------------------------------------------------------------------ 2. + Math (operationValue)
await page.locator('[data-sm="add-conv-math"]').click();
await wait(240);
let d = await doc();
let c = (d.converters || [])[0];
assert(d.converters.length === 1 && c.type === 'operationValue' && c.operationType === 'add' && c.operationValue === 1, '+ Math adds an operationValue converter (add, 1)');
assert(c.name === 'Math', 'Math converter is named "Math"');
let row = page.locator('[data-sm="conv-row"]').first();
assert(await row.locator('#conv-op-type').count() === 1 && await row.locator('input.v2-num').count() >= 1, 'Math row shows an operation select and a value field');
await row.locator('#conv-op-type').selectOption('atangent2');
await wait(220);
d = await doc();
assert(d.converters[0].operationType === 'atangent2', 'operation type changed to atangent2 through the select');
const valInput = row.locator('input.v2-num').first();
await valInput.click(); await page.keyboard.press('Control+A'); await page.keyboard.type('2'); await page.keyboard.press('Enter');
await wait(220);
d = await doc();
assert(d.converters[0].operationValue === 2, 'operation value typed as 2 commits to the document');
// rename
await row.locator('#conv-name').click(); await page.keyboard.press('Control+A'); await page.keyboard.type('Angle'); await page.keyboard.press('Enter');
await wait(200);
d = await doc();
assert(d.converters[0].name === 'Angle', 'converter renamed to "Angle"');
// switching the type keeps it a valid operationValue when switching back
await row.locator('select').first().selectOption('rangeMapper'); await wait(200);
await page.locator('[data-sm="conv-row"]').first().locator('select').first().selectOption('operationValue'); await wait(220);
d = await doc();
assert(d.converters[0].type === 'operationValue' && d.converters[0].operationType === 'atangent2' && d.converters[0].operationValue === 2, 'switching type away and back keeps the Math settings');

// ------------------------------------------------------------------------------ 3. + Range mapper with flags
await page.locator('[data-sm="add-conv-range"]').click();
await wait(240);
d = await doc();
c = d.converters[1];
assert(d.converters.length === 2 && c.type === 'rangeMapper' && c.modulo === false && c.reverse === false && c.name === 'Range Mapper', '+ Range mapper adds a range mapper with modulo/reverse off');
row = page.locator('[data-sm="conv-row"]').nth(1);
assert(await row.locator('#conv-modulo').count() === 1 && await row.locator('#conv-reverse').count() === 1, 'range mapper row shows Modulo and Reverse checkboxes');
await row.locator('#conv-modulo').check();
await wait(180);
await row.locator('#conv-reverse').check();
await wait(220);
d = await doc();
assert(d.converters[1].modulo === true && d.converters[1].reverse === true, 'Modulo and Reverse checkboxes set the flags');
await row.locator('#conv-clamp-low').check();
await wait(180);
await row.locator('#conv-modulo').uncheck();
await wait(200);
d = await doc();
assert(d.converters[1].clampLower === true && d.converters[1].modulo === false && d.converters[1].reverse === true, 'flags are independent (clampLower on, modulo off, reverse on)');
await row.locator('#conv-modulo').check();
await wait(200);
await ui.shot('02-converters-configured');

// ------------------------------------------------------------------------------ 4. export + official CLI
const docOut = JSON.parse(JSON.stringify(await doc()));
delete docOut.stateMachine; // legacy field, not part of the v2 state-machine model
assert((docOut.stateMachines || []).length === 1 && docOut.converters.length === 2, 'exported doc carries the authored machine and both converters');
const oracleDoc = resolve(ROOT, 'rea', 'oracle', 'conv-ui-doc.json');
writeFileSync(oracleDoc, JSON.stringify(docOut, null, 2), 'utf8');
const rmlInBrowser = await page.evaluate(() => window.__v2.exportRML());
const dir = resolve(ROOT, 'rea', 'oracle', 'conv-ui-doc');
if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
const rml = writeProject(dir, docOut, 'conv_ui_doc');
assert(rml === rmlInBrowser, 'exported RML matches what the editor downloads');
assert(/<DataConverterOperationValue operationType="atangent2" operationValue="2" name="Angle" id="[^"]+"\/>/.test(rml), 'RML contains the Math converter (atangent2, 2)');
assert(/<DataConverterRangeMapper [^>]*clampLower="true"[^>]*modulo="true" reverse="true"[^>]*name="Range Mapper"/.test(rml), 'RML contains the range mapper with clampLower, modulo and reverse');
const cli = runRive([dir, '--advance=10', `--screenshot=${resolve(dir, 'cli.png')}`], { timeout: 90000 });
const built = /built \(([^)]*)\)/.exec(cli.stderr);
assert(built && / 0 errors/.test(built[1]), `official CLI compiles the exported converters project (${built ? built[1] : cli.stderr.slice(0, 240)})`);
assert(existsSync(resolve(dir, 'cli.png')), 'CLI rendered the project with converters');

// ------------------------------------------------------------------------------ 5. Ease select offers all five runtime types
// (the range mapper's ease list was closed in the 2026-12-25 pass: hold / linear / cubic / cubicValue / elastic; the
// runtime renders cubicValue as linear on a range mapper, so that option carries a hint - see m3-statemachine.md)
row = page.locator('[data-sm="conv-row"]').nth(1);
const interpSel = row.locator('#conv-interp');
const interpOpts = await interpSel.locator('option').evaluateAll((els) => els.map((e) => e.value));
console.log('converter ease options:', JSON.stringify(interpOpts));
assert(JSON.stringify(interpOpts) === JSON.stringify(['hold', 'linear', 'cubic', 'cubicValue', 'elastic']), 'Ease select lists hold, linear, cubic, cubicValue, elastic');
await interpSel.selectOption('cubicValue'); await wait(220);
d = await doc();
assert(d.converters[1].interpolationType === 'cubicValue' && await row.locator('[data-sm="conv-ease-cubic"]').count() === 1 && await row.locator('[data-sm="conv-ease-elastic"]').count() === 0,
  'Cubic value stores interpolationType and reveals the cubic x1/y1/x2/y2 inputs only');
assert(/renders linear/i.test(await row.innerText()), 'Cubic value shows the hint that the runtime renders it linear');
await interpSel.selectOption('elastic'); await wait(220);
d = await doc();
assert(d.converters[1].interpolationType === 'elastic' && await row.locator('[data-sm="conv-ease-elastic"]').count() === 1 && await row.locator('[data-sm="conv-ease-cubic"]').count() === 0,
  'Elastic reveals the elastic inputs (easing value, amplitude, period) and hides the cubic ones');
await interpSel.selectOption('linear'); await wait(220);
d = await doc();
assert(d.converters[1].interpolationType === 'linear' && await row.locator('[data-sm="conv-ease-cubic"]').count() === 0 && await row.locator('[data-sm="conv-ease-elastic"]').count() === 0,
  'Linear hides both input groups');

await ui.done();
console.log(failures ? `converters UI test: ${failures} FAILED` : 'converters UI test: all passed');
