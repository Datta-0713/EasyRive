// Bottom dock in State mode: the state graph of the active layer (Entry / Any / Exit + states,
// transitions as curved edges) and the live preview column (play/pause/reset, current state per
// layer, inputs, view model instance values and the event log). Everything edits the document via
// the store; preview values go through the store's live runtime.
import { useRef } from 'react';
import { Play, Pause, RotateCcw, RefreshCw } from 'lucide-react';
import { useEditor, fmt } from './ctx.js';
import { NumInput, TextInput, ColorInput } from './Inspector.jsx';
import { Btn, TYPE_LABEL, stateTitle, layerStates, isRealState } from './sm-common.jsx';

const GRAPH_H = 300;
const EDGE_GAP = 5; // arrow end offset from the target box

function boxOf(st) {
  const pseudo = !isRealState(st);
  return { st, id: st.id, type: st.type, x: Number(st.x) || 0, y: Number(st.y) || 0, w: pseudo ? 78 : 140, h: pseudo ? 34 : 50 };
}

/** Cubic bezier from the border of box a to the border of box b. */
function edgePath(a, b) {
  const acx = a.x + a.w / 2; const acy = a.y + a.h / 2;
  const bcx = b.x + b.w / 2; const bcy = b.y + b.h / 2;
  let sx; let sy; let ex; let ey; let c1x; let c1y; let c2x; let c2y; let lx; let ly;
  if (bcx >= acx - 8) {
    // target is to the right: leave from the right edge, arrive on the left edge
    const d = Math.max(44, (b.x - (a.x + a.w)) * 0.5);
    sx = a.x + a.w; sy = acy; ex = b.x - EDGE_GAP; ey = bcy;
    c1x = sx + d; c1y = sy; c2x = ex - d; c2y = ey;
    lx = (sx + ex) / 2; ly = (sy + ey) / 2 - 6;
  } else if (bcy > acy + 10) {
    // target is lower-left: leave from the bottom edge, arrive on the top edge
    sx = a.x + a.w * 0.62; sy = a.y + a.h; ex = b.x + b.w * 0.5; ey = b.y - EDGE_GAP;
    const d = Math.max(30, (ey - sy) * 0.5);
    c1x = sx; c1y = sy + d; c2x = ex; c2y = ey - d;
    lx = (sx + ex) / 2 + 10; ly = (sy + ey) / 2;
  } else {
    // target is up/left: leave from the left edge, arrive on the right edge
    sx = a.x; sy = acy; ex = b.x + b.w + EDGE_GAP; ey = bcy;
    const d = Math.max(44, (sx - ex) * 0.5);
    c1x = sx - d; c1y = sy; c2x = ex + d; c2y = ey;
    lx = (sx + ex) / 2; ly = (sy + ey) / 2 - 8;
  }
  return { d: `M ${sx} ${sy} C ${c1x} ${c1y} ${c2x} ${c2y} ${ex} ${ey}`, lx, ly };
}

export default function StatePanel() {
  const store = useEditor();
  const s = store.state; const doc = s.doc;
  const machine = store.smMachine();
  const layer = store.smLayer();
  const dragRef = useRef(null);

  if (!machine || !layer) {
    return (
      <div className="v2-statepanel sm-empty-panel" data-sm="statepanel">
        <div className="sm-empty-title">State Machine</div>
        <p>State machines play your timelines in layers and switch between them using inputs, pointer listeners and view model properties.</p>
        <Btn id="add-machine" kind="accent" onClick={() => store.addStateMachine()}>+ State Machine</Btn>
      </div>
    );
  }

  // ---- live preview snapshot (state per layer) ------------------------------------------------
  let live = null;
  if (s.smRuntime) { try { live = store.smLiveState(); } catch (e) { live = null; } }
  const liveIds = new Set();
  if (live) for (const l of live.layers) if (l.stateId) liveIds.add(l.stateId);

  // ---- graph geometry ------------------------------------------------------------------------
  const boxes = layerStates(layer).map(boxOf);
  const boxById = new Map(boxes.map((b) => [b.id, b]));
  const graphW = Math.max(900, ...boxes.map((b) => b.x + b.w + 90));
  const graphH = Math.max(GRAPH_H, ...boxes.map((b) => b.y + b.h + 70));
  const edges = [];
  for (const b of boxes) {
    for (const tr of b.st.transitions || []) {
      const to = boxById.get(tr.to);
      if (to) edges.push({ tr, from: b, to, ...edgePath(b, to) });
    }
  }

  const animName = (id) => (doc.animations || []).find((a) => a.id === id)?.name || '(none)';
  const nodeText = (st) => (st.type === 'animation' ? animName(st.animationId) : ((st.animations || []).map((b) => animName(b.animationId)).join(' / ') || '(no animations)'));

  const selId = s.smSel && ['state', 'connect'].includes(s.smSel.kind) ? s.smSel.id : null;
  const selNode = selId ? boxById.get(selId) : null;
  const canConnect = !!selNode && selNode.type !== 'exit';
  const canDelete = !!s.smSel && ((s.smSel.kind === 'state' && selNode && isRealState(selNode.st)) || s.smSel.kind === 'transition');

  // ---- node interactions ---------------------------------------------------------------------
  function onNodeDown(e, b) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const st0 = store.state;
    if (st0.smConnect) {
      const from = st0.smConnect.fromId;
      if (b.id === from) { store.smCancelConnect(); return; }
      if (b.type === 'entry' || b.type === 'any') return; // only states and Exit can be transition targets
      store.addTransition(st0.smConnect.layerId, from, b.id);
      return;
    }
    if (st0.smSel && st0.smSel.kind === 'transition' && st0.smSel.id) store.setSmSel({ kind: 'state', id: b.id });
    else if (!(st0.smSel && st0.smSel.id === b.id)) store.setSmSel({ kind: 'state', id: b.id });
    dragRef.current = { id: b.id, sx: e.clientX, sy: e.clientY, x0: b.x, y0: b.y, moved: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  }
  function onNodeMove(e, b) {
    const d = dragRef.current; if (!d || d.id !== b.id) return;
    const dx = e.clientX - d.sx; const dy = e.clientY - d.sy;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < 3) return;
      d.moved = true;
      store.begin(); // one undo step for the whole drag
    }
    store.smMoveState(d.id, Math.max(0, d.x0 + dx), Math.max(0, d.y0 + dy), true);
  }
  function onNodeUp(e, b) {
    const d = dragRef.current;
    if (d && d.id === b.id) dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  }

  const machineOpts = (doc.stateMachines || []).map((m) => ({ value: m.id, label: m.name || 'State Machine' }));
  const curSelText = s.smConnect ? (stateTitle(doc, boxById.get(s.smConnect.fromId)?.st || { type: 'entry' })) : '';

  return (
    <div className="v2-statepanel" data-sm="statepanel">
      <div className="sm-bar">
        <span className="sm-bar-title">Machine</span>
        <select className="sm-select sm-machine-select" data-sm="machine-select" value={machine.id} title="Active state machine" onChange={(e) => store.selectMachine(e.target.value)}>
          {machineOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <Btn id="add-machine" title="Add a state machine" onClick={() => store.addStateMachine()}>+ Machine</Btn>
        <span className="sm-sep" />
        <span className="sm-bar-title">Layer</span>
        <span className="sm-layers">
          {(machine.layers || []).map((l) => (
            <button
              key={l.id} type="button" data-sm="layer-chip" data-id={l.id}
              className={`sm-layer-chip ${l.id === layer.id ? 'on' : ''}`}
              title={l.name}
              onClick={() => store.selectLayer(l.id)}
              onDoubleClick={() => { const name = window.prompt('Layer name', l.name); if (name) store.updateLayer(machine.id, l.id, { name }); }}
            >{l.name}</button>
          ))}
        </span>
        <Btn id="add-layer" title="Add a layer" onClick={() => store.addLayer(machine.id)}>+</Btn>
        {(machine.layers || []).length > 1 && <Btn id="del-layer" title="Remove the active layer" onClick={() => store.removeLayer(machine.id, layer.id)}>−</Btn>}
        <span className="sm-spacer" />
        <Btn id="add-state-animation" kind="accent" title="Add an Animation state (plays one timeline)" onClick={() => store.addState(layer.id, 'animation')}>+ Animation</Btn>
        <Btn id="add-state-blend1d" title="Add a Blend state 1D (blends two animations on one number axis)" onClick={() => store.addState(layer.id, 'blend1d')}>+ Blend 1D</Btn>
        <Btn id="add-state-blendDirect" title="Add a Blend state Direct (per-animation weights or inputs)" onClick={() => store.addState(layer.id, 'blendDirect')}>+ Blend Direct</Btn>
        <span className="sm-sep" />
        <Btn
          id="connect" active={!!s.smConnect} disabled={!canConnect && !s.smConnect}
          title={s.smConnect ? 'Cancel adding a transition (Esc)' : canConnect ? 'Add a transition from the selected state: click, then click the target state' : 'Select a state, Entry or Any in the graph first'}
          onClick={() => { if (store.state.smConnect) store.smCancelConnect(); else store.smStartConnect(selId); }}
        >Connect</Btn>
        <Btn id="del-sel" title="Delete the selected state or transition (Delete)" disabled={!canDelete} onClick={() => store.smDeleteSelected()}>Delete</Btn>
      </div>

      <div className="sm-body">
        <div className={`sm-graphwrap ${s.smConnect ? 'connecting' : ''}`} data-sm="graphwrap">
          <div className="sm-graph" data-sm="graph" style={{ width: graphW, height: graphH }} onPointerDown={() => { if (store.state.smConnect) store.smCancelConnect(); else store.setSmSel(null); }}>
            <svg className="sm-edges" width={graphW} height={graphH} viewBox={`0 0 ${graphW} ${graphH}`}>
              <defs>
                <marker id="sm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#7b8296" /></marker>
                <marker id="sm-arrow-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#6ea8ff" /></marker>
                <marker id="sm-arrow-live" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#3ecf8e" /></marker>
              </defs>
              {edges.map(({ tr, from, to, d }) => {
                const sel = s.smSel && s.smSel.kind === 'transition' && s.smSel.id === tr.id;
                return (
                  <g key={tr.id} className={`sm-edge ${sel ? 'sel' : ''} ${tr.disabled ? 'disabled' : ''}`} data-sm="edge" data-id={tr.id} data-from={from.id} data-to={to.id}>
                    <path d={d} className="sm-edge-hit" onPointerDown={(e) => { e.stopPropagation(); store.setSmSel({ kind: 'transition', id: tr.id }); }} />
                    <path d={d} className="sm-edge-line" markerEnd={`url(#${sel ? 'sm-arrow-sel' : 'sm-arrow'})`} />
                  </g>
                );
              })}
            </svg>
            {boxes.map((b) => {
              const pseudo = !isRealState(b.st);
              const sel = selId === b.id;
              const liveOn = liveIds.has(b.id);
              const connectingFrom = s.smConnect && s.smConnect.fromId === b.id;
              const connectTarget = !!s.smConnect && !connectingFrom && b.type !== 'entry' && b.type !== 'any';
              return (
                <div
                  key={b.id}
                  className={`sm-node sm-type-${b.type} ${pseudo ? 'pseudo' : 'state'} ${sel ? 'sel' : ''} ${liveOn ? 'live' : ''} ${connectingFrom ? 'connecting' : ''} ${connectTarget ? 'connect-target' : ''}`}
                  data-sm="node" data-state-id={b.id} data-state-type={b.type}
                  style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
                  title={pseudo ? TYPE_LABEL[b.type] : `${TYPE_LABEL[b.type]} · ${nodeText(b.st)}`}
                  onPointerDown={(e) => onNodeDown(e, b)}
                  onPointerMove={(e) => onNodeMove(e, b)}
                  onPointerUp={(e) => onNodeUp(e, b)}
                >
                  {pseudo ? (
                    <span className="sm-node-only">{TYPE_LABEL[b.type]}</span>
                  ) : (
                    <>
                      <span className="sm-node-kind">{TYPE_LABEL[b.st.type]}</span>
                      <span className="sm-node-name">{nodeText(b.st)}</span>
                    </>
                  )}
                  {liveOn && <span className="sm-live-dot" title="Active in the preview" />}
                </div>
              );
            })}
          </div>
          {s.smConnect && (
            <div className="sm-connect-chip" data-sm="connect-chip">
              Add transition from <b>{curSelText}</b> → click a target state or Exit · <button type="button" onClick={(e) => { e.stopPropagation(); store.smCancelConnect(); }}>Cancel (Esc)</button>
            </div>
          )}
        </div>
        <PreviewSide store={store} live={live} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Preview column
// ---------------------------------------------------------------------------------------------
function PreviewSide({ store, live }) {
  const s = store.state; const doc = s.doc; const machine = store.smMachine();
  const rt = s.smRuntime;
  const inputs = machine.inputs || [];
  const vms = doc.viewModels || [];
  const evs = rt ? rt.events : [];
  return (
    <div className="sm-side" data-sm="side">
      <div className="sm-side-head">
        <button type="button" className={`sm-play ${s.smPlaying ? 'on' : ''}`} data-sm="play" title="Play / Pause (Space)" onClick={() => store.smTogglePlay()}>
          {s.smPlaying ? <Pause size={13} /> : <Play size={13} />}
        </button>
        <button type="button" className="sm-play" data-sm="reset" title="Restart from Entry and pause" onClick={() => store.smReset()}><RotateCcw size={13} /></button>
        <button type="button" className="sm-play" data-sm="restart" title="Restart from Entry and play" onClick={() => store.smRestart()}><RefreshCw size={13} /></button>
        <span className="sm-side-title">Preview</span>
        <span className="sm-spacer" />
        <span className={`sm-clock ${s.smPlaying ? 'on' : ''}`} data-sm="clock">{s.smPlaying ? '● live' : 'paused'}</span>
      </div>
      <div className="sm-side-scroll">
        {live && live.layers.map((l) => {
          const ly = (machine.layers || []).find((x) => x.id === l.layerId);
          const st = layerStates(ly).find((x) => x.id === l.stateId);
          return (
            <div className="sm-live" key={l.layerId} data-sm="live">
              <span className="sm-live-name">{l.name}</span>
              <span className="sm-live-state" data-sm="live-state" data-state-id={l.stateId || ''}>{st ? (isRealState(st) ? stateTitle(doc, st) : TYPE_LABEL[st.type]) : '—'}</span>
              <span className="sm-live-time">{Math.round(l.time)} ms{l.mixing ? ` · mix ${fmt(l.mixing.elapsed || 0, 0)}/${fmt(l.mixing.duration || 0, 0)}` : ''}</span>
            </div>
          );
        })}

        <div className="sm-side-sec">
          <div className="sm-side-h">Inputs</div>
          {!inputs.length && <div className="sm-hint">No inputs on this machine.</div>}
          {inputs.map((inp) => {
            const v = rt ? rt.inputValue(inp.id) : inp.value;
            return (
              <div className="sm-ctl" key={inp.id} data-sm="input-ctl" data-id={inp.id}>
                <span className="sm-ctl-name" title={`${inp.name} (${inp.type})`}>{inp.name}</span>
                {inp.type === 'bool' && (
                  <button type="button" className={`sm-toggle ${v ? 'on' : ''}`} data-sm="input-toggle" data-id={inp.id} onClick={() => store.smInput(inp.id, !v)}>{v ? 'On' : 'Off'}</button>
                )}
                {inp.type === 'number' && (
                  <NumInput className="sm-narrow" id={`ctl-input-${inp.id}`} title={inp.name} value={Number(v) || 0} onCommit={(nv) => store.smInput(inp.id, nv)} />
                )}
                {inp.type === 'trigger' && (
                  <button type="button" className="sm-toggle trigger" data-sm="input-fire" data-id={inp.id} onClick={() => store.smFireInput(inp.id)}>Fire</button>
                )}
              </div>
            );
          })}
        </div>

        {vms.map((vm) => {
          const cur = live && live.viewModels ? live.viewModels[vm.id] : null;
          const instId = cur ? cur.instanceId : '';
          return (
            <div className="sm-side-sec" key={vm.id} data-sm="vm-ctl-group" data-id={vm.id}>
              <div className="sm-side-h">
                <span className="sm-side-h-name" title={vm.name}>{vm.name}</span>
                {(vm.instances || []).length > 1 && (
                  <select className="sm-mini-select" data-sm="vm-instance" data-id={vm.id} value={instId || ''} title="View model instance used by the preview" onChange={(e) => store.smSetVmInstance(vm.id, e.target.value, true)}>
                    {(vm.instances || []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                )}
              </div>
              {!(vm.properties || []).length && <div className="sm-hint">No properties.</div>}
              {(vm.properties || []).map((p) => {
                const v = rt ? rt.vmGet(vm.id, p.id) : undefined;
                return (
                  <div className="sm-ctl" key={p.id} data-sm="vm-ctl" data-id={p.id}>
                    <span className="sm-ctl-name" title={`${p.name} (${p.type})`}>{p.name}</span>
                    {p.type === 'boolean' && (
                      <button type="button" className={`sm-toggle ${v ? 'on' : ''}`} data-sm="vm-toggle" data-id={p.id} onClick={() => store.smVmSet(vm.id, p.id, !v)}>{v ? 'On' : 'Off'}</button>
                    )}
                    {p.type === 'number' && (
                      <NumInput className="sm-narrow" id={`ctl-vm-${p.id}`} title={p.name} value={Number(v) || 0} onCommit={(nv) => store.smVmSet(vm.id, p.id, nv)} />
                    )}
                    {p.type === 'string' && (
                      <TextInput id={`ctl-vm-${p.id}`} title={p.name} value={v ?? ''} onCommit={(nv) => store.smVmSet(vm.id, p.id, nv)} />
                    )}
                    {p.type === 'color' && <ColorInput value={v || '#ffffffff'} onCommit={(nv) => store.smVmSet(vm.id, p.id, nv)} />}
                    {p.type === 'trigger' && (
                      <button type="button" className="sm-toggle trigger" data-sm="vm-fire" data-id={p.id} onClick={() => store.smVmFire(vm.id, p.id)}>Fire</button>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}

        <div className="sm-side-sec">
          <div className="sm-side-h">Events <span className="sm-count" data-sm="event-count">{evs.length}</span></div>
          {evs.length ? (
            <div className="sm-events" data-sm="events">
              {evs.slice(-6).reverse().map((e, i) => <span key={evs.length - i} className="sm-event" data-sm="event-item">{e.name}</span>)}
            </div>
          ) : <div className="sm-hint">No events fired yet.</div>}
        </div>
      </div>
    </div>
  );
}
