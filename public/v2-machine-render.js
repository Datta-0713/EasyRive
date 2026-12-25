// Dev harness (M3): run a state machine script (advance / view model / inputs / pointer) with the
// clone's own runtime and render the final frame at exact artboard pixels.
//   /public/v2-machine-render.html?doc=/rea/oracle/sm-doc.json&script=<urlencoded JSON>[&scale=1]
// Script actions:
//   { op:'frames', n }                 advance n frames at 60 fps (n may be fractional)
//   { op:'ms', ms }                    advance milliseconds in one step
//   { op:'vm', vm?, prop, value }      set a view model property (by property name)
//   { op:'fire', vm?, prop }           fire a view model trigger property
//   { op:'vmInstance', vm, instance }  switch the active view model instance
//   { op:'input', name, value }        set a deprecated state machine input (true/false/'toggle'/number)
//   { op:'pointer', kind, x, y, x2?, y2?, steps? }  move|down|up|click|leave|drag (drag: CLI gesture, N-1 moves, default 8)
// Serve the project root with rea/static-serve.mjs (port 4183).
import { drawArtboard, hitTest, createMachineRuntime, artboardFill } from '/src/editor/scene/index.js';

const q = new URLSearchParams(location.search);
const docUrl = q.get('doc') || '/v2-kiko.json';
const scale = Math.max(0.25, Math.min(4, Number(q.get('scale') || 1)));
const script = JSON.parse(q.get('script') || '[]');
const canvas = document.getElementById('c');

function hitNode(rt, x, y) {
  const rc = { overrides: rt.getOverrides() };
  return hitTest(rt.doc, x, y, rc);
}

function pointerEvent(rt, kind, x, y) {
  const nodeId = hitNode(rt, x, y);
  rt.pointer(kind, { nodeId, x, y });
}

async function main() {
  const doc = await (await fetch(docUrl)).json();
  const ab = doc.artboard;
  canvas.width = Math.round(ab.width * scale);
  canvas.height = Math.round(ab.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const rt = createMachineRuntime(doc, {});
  const findVm = (name) => doc.viewModels.find((v) => v.name === name) || doc.viewModels.find((v) => v.properties.some((p) => p.name === name)) || doc.viewModels[0];
  for (const a of script) {
    if (a.op === 'frames') {
      const n = Number(a.n || 0);
      for (let i = 0; i < n; i += 1) rt.step(1000 / 60);
    } else if (a.op === 'ms') rt.step(Number(a.ms || 0));
    else if (a.op === 'vm') {
      const hit = (doc.viewModels || []).map((vm) => ({ vm, prop: vm.properties.find((p) => p.name === a.prop && (!a.vm || vm.name === a.vm)) })).find((h) => h.prop);
      if (!hit) throw new Error(`no view model property "${a.prop}"`);
      rt.vmSet(hit.vm.id, hit.prop.id, a.value);
    } else if (a.op === 'fire') {
      const hit = (doc.viewModels || []).map((vm) => ({ vm, prop: vm.properties.find((p) => p.name === a.prop && (!a.vm || vm.name === a.vm)) })).find((h) => h.prop);
      if (!hit) throw new Error(`no view model property "${a.prop}"`);
      rt.vmFire(hit.vm.id, hit.prop.id);
    } else if (a.op === 'vmInstance') {
      const vm = findVm(a.vm);
      if (vm) { rt.vmSetInstance(vm.id, a.instance); }
    } else if (a.op === 'input') rt.setInput(a.name, a.value);
    else if (a.op === 'pointer') {
      if (a.kind === 'leave') rt.pointer('leave', { nodeId: null, x: a.x ?? 0, y: a.y ?? 0 });
      else if (a.kind === 'click') {
        pointerEvent(rt, 'move', a.x, a.y); rt.step(1);
        pointerEvent(rt, 'down', a.x, a.y); rt.step(1);
        pointerEvent(rt, 'up', a.x, a.y);
      } else if (a.kind === 'drag') {
        // Mirrors the official CLI's `--pointer=drag@x1,y1>x2,y2:N` gesture: the CLI delivers N-1 moves,
        // ending at (N-1)/N of the delta (measured: :1 -> 0%, :2 -> 50%, :4 -> 75%, :8 -> 87.5%), then up.
        const steps = Math.max(1, Math.round(a.steps || 8));
        const dx = (a.x2 ?? a.x) - a.x; const dy = (a.y2 ?? a.y) - a.y;
        pointerEvent(rt, 'move', a.x, a.y);
        pointerEvent(rt, 'down', a.x, a.y);
        let lx = a.x; let ly = a.y;
        for (let i = 1; i < steps; i += 1) {
          const t = i / steps;
          lx = a.x + dx * t; ly = a.y + dy * t;
          pointerEvent(rt, 'move', lx, ly);
        }
        pointerEvent(rt, 'up', lx, ly);
      } else pointerEvent(rt, a.kind, a.x, a.y);
    } else if (a.op === 'listenersOff') rt.dispose();
  }
  // background first (after the script ran, so a data bind on the background fill is in effect)
  const overrides = rt.getOverrides();
  ctx.fillStyle = artboardFill(doc, overrides) || '#000000';
  ctx.fillRect(0, 0, ab.width, ab.height);
  drawArtboard(ctx, doc, { overrides });
  const st = rt.getState();
  window.__rendered = { w: canvas.width, h: canvas.height, layers: st.layers, joysticks: st.joysticks };
}
main().catch((e) => { window.__rendered = { error: String(e && e.stack ? e.stack : e) }; });
