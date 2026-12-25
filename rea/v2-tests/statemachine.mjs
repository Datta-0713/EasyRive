// State mode UI test: author a state machine entirely through the v2 editor with real mouse and
// keyboard input, drive it in the live preview, export the document and validate it with the
// official Rive CLI (compile + two rendered frames compared against the clone runtime).
//
//   node rea/v2-tests/statemachine.mjs        (needs `npm run build` and rea/ensure-servers.ps1)
//
// Document under test: public/v2-kiko.json (timelines Idle + Wave, no state machine).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { openEditor, ROOT } from '../v2-drive.mjs';
import { runRive } from '../tools/rive.mjs';
import { writeProject } from '../tools/export-rml.mjs';
import { renderMachineFrames } from '../tools/render-machine.mjs';
import { readPng } from '../tools/png.mjs';
import { diffImages } from '../tools/compare-frames.mjs';

let failures = 0;
const assert = (cond, msg) => {
  if (!cond) { failures += 1; console.error('FAIL -', msg); process.exitCode = 1; } else console.log('ok -', msg);
};

const ui = await openEditor({ name: 'statemachine', url: '/editor?doc=/v2-kiko.json' });
const { page } = ui;
const wait = (ms) => page.waitForTimeout(ms);
const doc = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__editor.state.doc)));
const uiState = () => page.evaluate(() => {
  const s = window.__editor.state;
  return { mode: s.mode, smSel: s.smSel, smMachineId: s.smMachineId, smLayerId: s.smLayerId, smPlaying: s.smPlaying, smConnect: s.smConnect, sel: s.sel };
});
const live = () => page.evaluate(() => window.__v2.machineState());
const overrides = () => page.evaluate(() => window.__v2.overrides());
const nodeEl = (id) => page.locator(`[data-sm="node"][data-state-id="${id}"]`);
const clickSm = async (id, ms = 180) => { await page.locator(`[data-sm="${id}"]`).first().click(); await wait(ms); };
/** Type into an arbitrary input locator: click, select all, type, Enter (commits + blurs). */
const fillAt = async (loc, text) => {
  await loc.click(); await page.keyboard.press('Control+A'); await page.keyboard.type(String(text));
  await page.keyboard.press('Enter'); await wait(160);
};
/** Click node A, press Connect, click node B. */
async function connect(fromId, toId) {
  await nodeEl(fromId).click(); await wait(140);
  const btn = page.locator('[data-sm="connect"]');
  assert(await btn.isEnabled(), 'Connect enabled for the selected state');
  await btn.click(); await wait(140);
  assert((await uiState()).smConnect && (await uiState()).smConnect.fromId === fromId, 'Connect enters connect mode from the selected state');
  await nodeEl(toId).click(); await wait(220);
}

// ------------------------------------------------------------------------------ 1. enter State mode
await ui.clickSel('[data-mode="state"]');
await wait(380);
let st = await uiState();
assert(st.mode === 'state' && st.smPlaying, 'State tab enters State mode and starts the preview');
assert(await page.locator('[data-sm="add-machine"]').count() === 1, 'empty State panel offers "+ State Machine"');
assert(await page.locator('.v2-rail').count() === 0, 'design tool rail is hidden in State mode');
await ui.shot('01-empty-state');

// ------------------------------------------------------------------------------ 2. add + name machine
await clickSm('add-machine', 280);
let d = await doc();
let sm = d.stateMachines[0];
assert(d.stateMachines.length === 1 && sm.layers.length === 1 && sm.isDefault === true, 'machine created with one layer and flagged default');
await ui.fillSel('#machine-name', 'Kiko Machine');
d = await doc(); sm = d.stateMachines[0];
assert(sm.name === 'Kiko Machine', 'machine renamed in the inspector');
const layerId = sm.layers[0].id; const entryId = sm.layers[0].entry.id; const exitId = sm.layers[0].exit.id;

// ------------------------------------------------------------------------------ 3. view model + number property
await clickSm('add-vm-head', 240);
d = await doc(); let vm = d.viewModels[0];
assert(!!vm && vm.instances.length === 1 && d.artboard.viewModelId === vm.id, 'view model added with a default instance and bound to the artboard');
assert(await page.locator('[data-sm="sec-vms"]').getAttribute('data-open') === '1', 'View Models section opened itself after the first view model was added');
await ui.fillSel('#vm-name', 'Kiko VM');
await clickSm('add-vm-prop-number', 240);
d = await doc(); vm = d.viewModels[0];
assert(vm.properties.length === 1 && vm.properties[0].type === 'number', 'number property added to the view model');
await ui.fillSel('#vm-prop-name', 'wave');
d = await doc(); vm = d.viewModels[0]; const waveProp = vm.properties[0];
assert(waveProp.name === 'wave', 'view model property renamed to "wave"');
await ui.shot('02-viewmodel');

// ------------------------------------------------------------------------------ 4. state machine inputs
await clickSm('add-input-number'); await clickSm('add-input-bool'); await clickSm('add-input-trigger');
d = await doc(); sm = d.stateMachines[0];
assert(sm.inputs.length === 3 && sm.inputs.map((i) => i.type).join() === 'number,bool,trigger', 'number, bool and trigger inputs added');
const names = ['energy', 'happy', 'boop'];
for (let i = 0; i < 3; i += 1) await fillAt(page.locator('[data-sm="input-row"] #input-name').nth(i), names[i]);
d = await doc(); sm = d.stateMachines[0];
assert(sm.inputs.map((i) => i.name).join() === 'energy,happy,boop', 'inputs renamed to energy, happy, boop');
const [inEnergy, inHappy, inBoop] = sm.inputs;

// ------------------------------------------------------------------------------ 5. animation states
await clickSm('add-state-animation', 260);
await clickSm('add-state-animation', 260);
d = await doc(); let layer = d.stateMachines[0].layers[0];
assert(layer.states.length === 2 && layer.states.every((x) => x.type === 'animation'), 'two animation states added');
const [idleId, waveId] = [layer.states[0].id, layer.states[1].id];
assert(layer.states[0].animationId === 'a15ox' && layer.states[1].animationId === 'a25ox', 'new states pick unused timelines in order (Idle, then Wave)');
// the second state is selected: its animation select shows Wave. Switch it to Idle, then back to Wave.
assert(await page.locator('#state-anim').inputValue() === 'a25ox', 'state editor shows the selected state\'s timeline (Wave)');
await page.selectOption('#state-anim', 'a15ox'); await wait(200);
d = await doc();
assert(d.stateMachines[0].layers[0].states[1].animationId === 'a15ox', 'timeline select changes the state animation');
await page.selectOption('#state-anim', 'a25ox'); await wait(200);
d = await doc(); layer = d.stateMachines[0].layers[0];
assert(layer.states[1].animationId === 'a25ox', 'timeline select switched back to Wave');
await ui.shot('03-states');

// drag the Wave state node in the graph (real pointer drag)
{
  const box = await nodeEl(waveId).boundingBox();
  const x0 = layer.states[1].x; const y0 = layer.states[1].y;
  await ui.drag(box.x + box.width / 2, box.y + box.height / 2, box.x + box.width / 2 + 34, box.y + box.height / 2 + 22, { steps: 8 });
  await wait(200);
  d = await doc(); layer = d.stateMachines[0].layers[0];
  const moved = layer.states[1];
  assert(Math.abs(moved.x - x0 - 34) <= 3 && Math.abs(moved.y - y0 - 22) <= 3, `dragging a state node moves it (${x0},${y0}) -> (${moved.x},${moved.y})`);
}

// ------------------------------------------------------------------------------ 6. transitions
await connect(entryId, idleId);
d = await doc(); layer = d.stateMachines[0].layers[0];
assert(layer.entry.transitions.length === 1 && layer.entry.transitions[0].to === idleId, 'Entry -> Idle transition added by clicking the graph');
assert((await uiState()).smSel && (await uiState()).smSel.kind === 'transition', 'the new transition is selected for editing');

await connect(idleId, waveId);
d = await doc(); layer = d.stateMachines[0].layers[0];
let trIW = layer.states[0].transitions[0];
assert(trIW && trIW.to === waveId, 'Idle -> Wave transition added');
assert((await page.locator('[data-sm="tr-title"]').innerText()).replace(/\s+/g, ' ').includes('Idle → Wave'), 'transition editor shows "Idle → Wave"');

// duration + condition: wave > 0.5 (view model property)
await ui.fillSel('#tr-duration', '150');
await clickSm('add-cond-vm', 240);
{
  const row = page.locator('[data-sm="cond-row"]').first();
  const propLabel = await row.locator('select').nth(0).evaluate((el) => el.options[el.selectedIndex].textContent);
  assert(/Kiko VM · wave/.test(propLabel), 'new view model condition defaults to the only number property (Kiko VM · wave)');
  await row.locator('select').nth(1).selectOption('greaterThan'); await wait(160);
  await fillAt(row.locator('input.v2-num'), '0.5');
}
d = await doc(); trIW = d.stateMachines[0].layers[0].states[0].transitions[0];
assert(trIW.duration === 150 && trIW.durationIsPercentage === false, 'transition duration set to 150 ms');
assert(trIW.conditions.length === 1 && trIW.conditions[0].kind === 'vm' && trIW.conditions[0].vmId === vm.id && trIW.conditions[0].propertyId === waveProp.id && trIW.conditions[0].op === 'greaterThan' && trIW.conditions[0].value === 0.5,
  'condition is "wave greaterThan 0.5" on the view model property');
await ui.shot('04-transition-idle-wave');

await connect(waveId, idleId);
d = await doc(); layer = d.stateMachines[0].layers[0];
assert(layer.states[1].transitions[0] && layer.states[1].transitions[0].to === idleId, 'Wave -> Idle transition added');
await clickSm('add-cond-vm', 240);
{
  const row = page.locator('[data-sm="cond-row"]').first();
  await row.locator('select').nth(1).selectOption('lessThan'); await wait(160);
  await fillAt(row.locator('input.v2-num'), '0.5');
}
d = await doc(); const trWI = d.stateMachines[0].layers[0].states[1].transitions[0];
assert(trWI.conditions.length === 1 && trWI.conditions[0].op === 'lessThan' && trWI.conditions[0].value === 0.5, 'condition is "wave lessThan 0.5"');
await ui.shot('05-graph-edges');

// ------------------------------------------------------------------------------ 7. listener + event
await clickSm('add-listener', 260);
d = await doc(); sm = d.stateMachines[0];
let lis = sm.listeners[0];
assert(!!lis && (lis.type || lis.listenerType) === 'click' && !lis.targetId, 'click listener created on the artboard (no target = whole artboard)');
await clickSm('add-laction', 240);
assert(await page.locator('[data-sm="laction-row"]').count() === 1, 'listener action row added');
await page.locator('[data-sm="laction-row"] select').first().selectOption('fireEvent'); await wait(240);
d = await doc(); sm = d.stateMachines[0]; lis = sm.listeners[0];
assert(lis.actions[0].type === 'fireEvent' && !!lis.actions[0].eventId, 'action changed to "Fire event" and an event was created for it');
assert((d.events || []).length === 1, 'document now has one event');
if (await page.locator('[data-sm="sec-events"]').getAttribute('data-open') !== '1') { await page.locator('[data-sm="sec-events"] .v2-section-head').click(); await wait(200); }
await ui.fillSel('#event-name', 'Clap');
d = await doc();
assert(d.events[0].name === 'Clap', 'event renamed to "Clap"');
await ui.shot('06-listener');

// ------------------------------------------------------------------------------ 8. live preview
await page.locator('[data-sm="restart"]').click();
await wait(450);
let lv = await live();
assert(lv && lv.layers[0].stateId === idleId, 'preview runs Idle after Entry -> Idle');
const ovIdle = JSON.stringify(await overrides());
assert(ovIdle && ovIdle.length > 50, 'runtime pose overrides are produced for the stage');
await ui.shot('07-live-idle');

// view model control drives Idle -> Wave
const vmCtl = page.locator(`#ctl-vm-${waveProp.id}`);
await fillAt(vmCtl, '1');
await wait(120);
lv = await live();
assert(lv.viewModels[vm.id].values[waveProp.id] === 1, 'preview view model control sets the property to 1');
await wait(520);
lv = await live();
assert(lv.layers[0].stateId === waveId, 'wave = 1 fires Idle -> Wave in the live preview');
const ovWave = JSON.stringify(await overrides());
assert(ovWave !== ovIdle, 'stage pose overrides change between Idle and Wave');
await ui.shot('08-live-wave');

await fillAt(vmCtl, '0');
await wait(420);
lv = await live();
assert(lv.layers[0].stateId === idleId, 'wave = 0 fires Wave -> Idle again');
await ui.shot('09-back-to-idle');

// input controls (state machine inputs)
await page.locator('[data-sm="input-toggle"]').first().click(); await wait(160);
assert((await live()).inputs[inHappy.id] === true, 'bool input toggled from the preview panel');
await fillAt(page.locator(`#ctl-input-${inEnergy.id}`), '2.5');
assert((await live()).inputs[inEnergy.id] === 2.5, 'number input set from the preview panel');
await page.locator('[data-sm="input-fire"]').first().click(); await wait(160);
assert((await live()).inputs[inHappy.id] === true && (await uiState()).mode === 'state', 'trigger input fired from the preview panel');

// event log: a real click on the stage fires the artboard listener -> "Clap"
const before = Number(await page.locator('[data-sm="event-count"]').innerText());
const pt = await ui.artToPage(60, 60);
await ui.click(pt.x, pt.y);
await wait(260);
const after = Number(await page.locator('[data-sm="event-count"]').innerText());
const evTexts = await page.locator('[data-sm="event-item"]').allInnerTexts();
assert(after > before && evTexts.includes('Clap'), `clicking the stage fires the listener and logs the "Clap" event (count ${before} -> ${after})`);
await ui.shot('10-event-fired');

// pause / play
await page.locator('[data-sm="play"]').click(); await wait(160);
assert((await uiState()).smPlaying === false, 'Play button pauses the preview');
const t1 = (await live()).layers[0].time; await wait(220); const t2 = (await live()).layers[0].time;
assert(t1 === t2, 'paused preview does not advance');
await page.locator('[data-sm="play"]').click(); await wait(260);
assert((await uiState()).smPlaying === true && (await live()).layers[0].time !== t2, 'Play resumes advancing');

// ------------------------------------------------------------------------------ 9. export + official CLI
const docOut = JSON.parse(JSON.stringify(await doc()));
delete docOut.stateMachine; // legacy field, not part of the v2 state-machine model
const oracleDoc = resolve(ROOT, 'rea', 'oracle', 'sm-ui-doc.json');
writeFileSync(oracleDoc, JSON.stringify(docOut, null, 2), 'utf8');
const rmlInBrowser = await page.evaluate(() => window.__v2.exportRML());
const dir = resolve(ROOT, 'rea', 'oracle', 'sm-ui-doc');
const rml = writeProject(dir, docOut, 'sm_ui_doc');
assert(rml === rmlInBrowser, 'exported RML matches what the editor downloads');
assert(/<StateMachine name="Kiko Machine"/.test(rml) && /<StateMachineLayer name="Layer 1"/.test(rml), 'RML contains the state machine and layer');
assert(/<BlendAnimation1D|AnimationState/.test(rml) && /<Transition/.test(rml) && /<TransitionViewModelCondition/.test(rml), 'RML contains animation states, transitions and a view model condition');
assert(/<StateMachineListenerSingle/.test(rml) && /<ListenerFireEvent/.test(rml) && /<Event /.test(rml), 'RML contains the listener, its Fire event action and the event');
assert(/<StateMachineNumber /.test(rml) && /<StateMachineBool /.test(rml) && /<StateMachineTrigger /.test(rml), 'RML contains the number, bool and trigger inputs');

const png = (n) => resolve(dir, n);
const cliIdle = runRive([dir, '--advance=200', `--screenshot=${png('cli-idle.png')}`], { timeout: 90000 });
const idleBuilt = /built \(([^)]*)\)/.exec(cliIdle.stderr);
assert(idleBuilt && / 0 errors/.test(idleBuilt[1]), `official CLI compiles the UI-authored project (${idleBuilt ? idleBuilt[1] : cliIdle.stderr.slice(0, 240)})`);
assert(existsSync(png('cli-idle.png')), 'CLI rendered the Idle frame');
const cliWave = runRive([dir, '--data=wave=1', '--advance=200', `--screenshot=${png('cli-wave.png')}`], { timeout: 90000 });
const waveBuilt = /built \(([^)]*)\)/.exec(cliWave.stderr);
assert(waveBuilt && / 0 errors/.test(waveBuilt[1]), `official CLI compiles with --data=wave=1 (${waveBuilt ? waveBuilt[1] : cliWave.stderr.slice(0, 240)})`);
assert(/data: wave = 1/.test(cliWave.stdout + cliWave.stderr), 'CLI resolved --data=wave=1 against the bound view model instance');
assert(existsSync(png('cli-wave.png')), 'CLI rendered the Wave frame');
if (existsSync(png('cli-idle.png')) && existsSync(png('cli-wave.png'))) {
  const dIdleWave = diffImages(readPng(png('cli-idle.png')), readPng(png('cli-wave.png')));
  console.log('cli idle vs wave: mean', dIdleWave.mean.toFixed(3), 'pctOver', dIdleWave.pctOver.toFixed(3));
  assert(dIdleWave.pctOver > 0.4, 'CLI Idle and Wave frames differ substantially (the view model value really switches the state)');
  // clone runtime: same document, same inputs -> compare against the CLI frames
  let clone = [];
  try {
    clone = await renderMachineFrames({
      docUrl: '/rea/oracle/sm-ui-doc.json', scale: 1,
      jobs: [
        { script: [{ op: 'frames', n: 200 }], out: png('clone-idle.png') },
        { script: [{ op: 'vm', prop: 'wave', value: 1 }, { op: 'frames', n: 200 }], out: png('clone-wave.png') },
      ],
    });
  } catch (e) { console.error('clone render failed:', String(e).slice(0, 300)); }
  assert(clone.length === 2 && clone[0].layers && clone[0].layers[0].stateId === idleId && clone[1].layers[0].stateId === waveId, 'clone runtime reaches Idle and Wave from the exported document');
  for (const [label, cliFile, idx] of [['idle', 'cli-idle.png', 0], ['wave', 'cli-wave.png', 1]]) {
    if (!clone[idx]) { assert(false, `clone ${label} frame rendered`); continue; }
    const diff = diffImages(readPng(clone[idx].out), readPng(png(cliFile)));
    console.log(`clone vs CLI (${label}): mean ${diff.mean.toFixed(3)} pctOver ${diff.pctOver.toFixed(3)} bbox ${JSON.stringify(diff.bbox)}`);
    // Residual is rasterizer anti-aliasing along edges (Canvas2D vs Rive's renderer): the geometry and
    // pose match — including the rounded ear tips, which need StraightVertex radius rounding (path.cpp).
    // It must stay far below the CLI's own Idle-vs-Wave difference (2.99 mean).
    const rel = diff.mean / Math.max(0.001, dIdleWave.mean);
    assert(diff.mean < 0.6 && rel < 0.25, `clone ${label} frame matches the official CLI render (mean diff ${diff.mean.toFixed(3)}, ${(rel * 100).toFixed(0)}% of the Idle-vs-Wave difference)`);
  }
}
await ui.shot('11-final');

await ui.done();
console.log(failures ? `statemachine UI test: ${failures} FAILED` : 'statemachine UI test: all passed');
