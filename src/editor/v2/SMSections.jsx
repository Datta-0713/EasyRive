// State mode inspector sections that live on the document / state machine rather than on the
// selected state: Inputs, Events, View Models, Converters, Listeners, Joysticks and node Data Binding.
import { useState } from 'react';
import * as S from '../scene/index.js';
import { useEditor } from './ctx.js';
import { TextInput, NumInput, Select, ColorInput } from './Inspector.jsx';
import {
  Sec, SRow, Check, Btn, Empty, Del, LISTENER_OPTIONS, ACTION_OPTIONS, VM_TYPE_OPTIONS, BIND_PROPS, CONVERTER_INTERP_OPTIONS,
  OPERATION_OPTIONS,
  vmPropOptions, parseVmProp, findVmProp, vmPropType, animOptions, nodeOptions, eventOptions, converterOptions,
  inputOptions, inputType, toColorInput, fromColorInput, colorAlpha,
} from './sm-common.jsx';

const defaultFor = (type) => ({ number: 0, boolean: false, string: '', color: '#ffffffff', trigger: undefined }[type] ?? '');
const ACTION_TYPES = ['vmSet', 'vmToggle', 'vmFire', 'inputSet', 'inputNumber', 'inputFire', 'alignTarget', 'fireEvent'];

// ---------------------------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------------------------
export function InputsSection({ machine, defaultOpen = true }) {
  const store = useEditor();
  const inputs = machine.inputs || [];
  return (
    <Sec id="sec-inputs" title="Inputs" badge={inputs.length} defaultOpen={defaultOpen}>
      <div className="sm-list">
        {!inputs.length && <Empty>No inputs. Inputs drive transitions and blend states from code, the preview panel or listeners.</Empty>}
        {inputs.map((inp) => (
          <div className="sm-item" key={inp.id} data-sm="input-row" data-id={inp.id}>
            <Select
              className="sm-type" value={inp.type || 'bool'}
              options={[{ value: 'bool', label: 'Bool' }, { value: 'number', label: 'Number' }, { value: 'trigger', label: 'Trigger' }]}
              onChange={(v) => store.updateInput(inp.id, { type: v, value: v === 'number' ? (Number(inp.value) || 0) : v === 'bool' ? !!inp.value : undefined })}
              title="Input type"
            />
            <TextInput value={inp.name} onCommit={(v) => store.updateInput(inp.id, { name: v || 'Input' })} id="input-name" title="Input name" />
            {inp.type === 'number' && <NumInput className="sm-narrow" value={Number(inp.value) || 0} onCommit={(v) => store.updateInput(inp.id, { value: v })} title="Default value" />}
            {inp.type === 'bool' && <Check id="input-default" checked={!!inp.value} onChange={(v) => store.updateInput(inp.id, { value: v })} title="Default value" />}
            <Del id="del-input" onClick={() => store.removeInput(inp.id)} title="Delete input" />
          </div>
        ))}
        <div className="sm-addline">
          <Btn id="add-input-bool" onClick={() => store.addInput('bool')}>+ Bool</Btn>
          <Btn id="add-input-number" onClick={() => store.addInput('number')}>+ Number</Btn>
          <Btn id="add-input-trigger" onClick={() => store.addInput('trigger')}>+ Trigger</Btn>
        </div>
      </div>
    </Sec>
  );
}

// ---------------------------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------------------------
export function EventsSection({ defaultOpen = false }) {
  const store = useEditor(); const doc = store.state.doc;
  const events = doc.events || [];
  return (
    <Sec
      id="sec-events" title="Events" badge={events.length} defaultOpen={defaultOpen}
      right={<Btn id="add-event-head" title="Add an event" onClick={() => store.addEvent()}>+</Btn>}
    >
      <div className="sm-list">
        {!events.length && <Empty>Events are fired by listeners, states and transitions and reported by the runtime.</Empty>}
        {events.map((ev) => (
          <div className="sm-item" key={ev.id} data-sm="event-row" data-id={ev.id}>
            <TextInput value={ev.name} onCommit={(v) => store.updateEvent(ev.id, { name: v || 'Event' })} id="event-name" />
            <Del id="del-event" onClick={() => store.removeEvent(ev.id)} />
          </div>
        ))}
        <Btn id="add-event" onClick={() => store.addEvent()}>+ Event</Btn>
      </div>
    </Sec>
  );
}

// ---------------------------------------------------------------------------------------------
// View models: properties, default instance values, instances
// ---------------------------------------------------------------------------------------------
export function ViewModelsSection({ defaultOpen = true }) {
  const store = useEditor(); const doc = store.state.doc;
  const vms = doc.viewModels || [];
  const valueEditor = (vm, p, value, onChange) => {
    if (p.type === 'number') return <NumInput className="sm-narrow" value={Number(value) || 0} onCommit={onChange} title="Default value" />;
    if (p.type === 'boolean') return <Check checked={!!value} onChange={onChange} title="Default value" />;
    if (p.type === 'color') return <ColorInput value={value || '#ffffffff'} onCommit={onChange} />;
    if (p.type === 'string') return <TextInput value={value ?? ''} onCommit={onChange} title="Default value" />;
    return <span className="sm-lbl">trigger</span>;
  };
  return (
    <Sec
      id="sec-vms" title="View Models" badge={vms.length} defaultOpen={defaultOpen}
      right={<Btn id="add-vm-head" title="Add a view model" onClick={() => store.addViewModel()}>+</Btn>}
    >
      <div className="sm-list">
        {!vms.length && <Empty>A view model holds typed properties that drive transitions, blend weights, listeners and data-bound layer properties.</Empty>}
        {vms.map((vm) => {
          const defInst = (vm.instances || []).find((i) => i.id === vm.defaultInstanceId) || (vm.instances || [])[0] || null;
          const isArtboardVm = doc.artboard.viewModelId === vm.id;
          return (
            <div className="sm-vm" key={vm.id} data-sm="vm-row" data-id={vm.id}>
              <div className="sm-line">
                <TextInput value={vm.name} onCommit={(v) => store.updateViewModel(vm.id, { name: v || 'ViewModel' })} id="vm-name" title="View model name" />
                <Del id="del-vm" onClick={() => store.removeViewModel(vm.id)} title="Delete view model" />
              </div>
              <div className="sm-line sm-wrap">
                <Check
                  id="vm-artboard" checked={isArtboardVm}
                  onChange={(v) => store.setArtboardVm(v ? vm.id : null, v ? (vm.defaultInstanceId || vm.instances?.[0]?.id) : undefined)}
                  label="Artboard default" title="Bind the artboard to this view model"
                />
                {isArtboardVm && (vm.instances || []).length > 1 && (
                  <Select
                    value={doc.artboard.viewModelInstanceId || ''} options={(vm.instances || []).map((i) => ({ value: i.id, label: i.name }))}
                    onChange={(v) => store.setArtboardVm(vm.id, v)} title="Artboard instance" id="vm-artboard-inst"
                  />
                )}
              </div>
              <div className="sm-sub">Properties</div>
              {(vm.properties || []).map((p) => (
                <div className="sm-item" key={p.id} data-sm="vm-prop-row" data-id={p.id}>
                  <Select
                    className="sm-type" value={p.type} options={VM_TYPE_OPTIONS}
                    onChange={(v) => {
                      store.updateVmProperty(vm.id, p.id, { type: v });
                      const dv = defaultFor(v);
                      store.update((d) => { const vv = (d.viewModels || []).find((x) => x.id === vm.id); for (const inst of vv?.instances || []) inst.values[p.id] = dv; });
                    }}
                    title="Property type"
                  />
                  <TextInput value={p.name} onCommit={(v) => store.updateVmProperty(vm.id, p.id, { name: v || 'Property' })} id="vm-prop-name" />
                  {defInst && valueEditor(vm, p, defInst.values ? defInst.values[p.id] : undefined, (v) => store.setVmDefault(vm.id, p.id, v))}
                  <Del id="del-vm-prop" onClick={() => store.removeVmProperty(vm.id, p.id)} title="Delete property" />
                </div>
              ))}
              <div className="sm-addline">
                <Btn id="add-vm-prop-number" onClick={() => store.addVmProperty(vm.id, 'number')}>+ Number</Btn>
                <Btn id="add-vm-prop-boolean" onClick={() => store.addVmProperty(vm.id, 'boolean')}>+ Boolean</Btn>
                <Btn id="add-vm-prop-trigger" onClick={() => store.addVmProperty(vm.id, 'trigger')}>+ Trigger</Btn>
                <Btn id="add-vm-prop-string" onClick={() => store.addVmProperty(vm.id, 'string')}>+ String</Btn>
                <Btn id="add-vm-prop-color" onClick={() => store.addVmProperty(vm.id, 'color')}>+ Color</Btn>
              </div>
              <div className="sm-sub">Instances</div>
              {(vm.instances || []).map((inst) => {
                const isDef = defInst && inst.id === defInst.id;
                return (
                  <div className="sm-item" key={inst.id} data-sm="vm-inst-row" data-id={inst.id}>
                    <TextInput value={inst.name} onCommit={(v) => store.updateVmInstance(vm.id, inst.id, { name: v || 'Instance' })} id="vm-inst-name" />
                    <Check
                      id="vm-inst-default" checked={isDef} title="Default instance (its values are the defaults)"
                      onChange={(v) => {
                        if (!v) return;
                        store.updateVmInstance(vm.id, inst.id, {});
                        store.update((d) => { const vv = d.viewModels.find((x) => x.id === vm.id); vv.defaultInstanceId = inst.id; if (d.artboard.viewModelId === vm.id) d.artboard.viewModelInstanceId = inst.id; });
                      }}
                    />
                    <Check id="vm-inst-exports" checked={inst.exports !== false} onChange={(v) => store.updateVmInstance(vm.id, inst.id, { exports: v })} title="Exported to the runtime" />
                    {(vm.instances || []).length > 1 && <Del id="del-vm-inst" onClick={() => store.removeVmInstance(vm.id, inst.id)} title="Delete instance" />}
                  </div>
                );
              })}
              <div className="sm-addline"><Btn id="add-vm-instance" onClick={() => store.addVmInstance(vm.id)}>+ Instance</Btn></div>
            </div>
          );
        })}
        <Btn id="add-vm" onClick={() => store.addViewModel()}>+ View model</Btn>
      </div>
    </Sec>
  );
}

// ---------------------------------------------------------------------------------------------
// Converters (range mapper / boolean negate / to number / to string)
// ---------------------------------------------------------------------------------------------
export function ConvertersSection({ defaultOpen = false }) {
  const store = useEditor(); const doc = store.state.doc;
  const list = doc.converters || [];
  return (
    <Sec id="sec-converters" title="Converters" badge={list.length} defaultOpen={defaultOpen}>
      <div className="sm-list">
        {!list.length && <Empty>Converters remap values between a source and a target (e.g. 0..100 → 0..1, or boolean NOT).</Empty>}
        {list.map((c) => {
          const upd = (patch) => store.updateConverter(c.id, patch);
          return (
            <div className="sm-vm" key={c.id} data-sm="conv-row" data-id={c.id}>
              <div className="sm-line">
                <Select
                  value={c.type}
                  options={[{ value: 'rangeMapper', label: 'Range mapper' }, { value: 'negate', label: 'Boolean NOT' }, { value: 'toNumber', label: 'To number' }, { value: 'toString', label: 'To string' }, { value: 'operationValue', label: 'Math (value)' }]}
                  onChange={(v) => {
                    const patch = { type: v };
                    if (v === 'rangeMapper') Object.assign(patch, { minInput: c.minInput ?? 0, maxInput: c.maxInput ?? 100, minOutput: c.minOutput ?? 0, maxOutput: c.maxOutput ?? 100 });
                    if (v === 'operationValue') Object.assign(patch, { operationType: c.operationType ?? 'add', operationValue: c.operationValue ?? 1 });
                    upd(patch);
                  }}
                  title="Converter type"
                />
                <TextInput value={c.name} onCommit={(v) => upd({ name: v || 'Converter' })} id="conv-name" />
                <Del id="del-conv" onClick={() => store.removeConverter(c.id)} />
              </div>
              {c.type === 'rangeMapper' && (
                <>
                  <div className="sm-line">
                    <span className="sm-lbl">Input</span>
                    <NumInput value={Number(c.minInput ?? 0)} onCommit={(v) => upd({ minInput: v })} title="Min input" digits={3} />
                    <NumInput value={Number(c.maxInput ?? 100)} onCommit={(v) => upd({ maxInput: v })} title="Max input" digits={3} />
                  </div>
                  <div className="sm-line">
                    <span className="sm-lbl">Output</span>
                    <NumInput value={Number(c.minOutput ?? 0)} onCommit={(v) => upd({ minOutput: v })} title="Min output" digits={3} />
                    <NumInput value={Number(c.maxOutput ?? 100)} onCommit={(v) => upd({ maxOutput: v })} title="Max output" digits={3} />
                  </div>
                  <div className="sm-line sm-wrap">
                    <Check id="conv-clamp-low" checked={c.clampLower} onChange={(v) => upd({ clampLower: v })} label="Clamp low" />
                    <Check id="conv-clamp-high" checked={c.clampUpper} onChange={(v) => upd({ clampUpper: v })} label="Clamp high" />
                    <Check id="conv-modulo" checked={c.modulo} onChange={(v) => upd({ modulo: v })} label="Modulo" />
                    <Check id="conv-reverse" checked={c.reverse} onChange={(v) => upd({ reverse: v })} label="Reverse" />
                  </div>
                  <div className="sm-line sm-wrap">
                    <span className="sm-lbl">Ease</span>
                    <Select value={c.interpolationType || 'linear'} options={CONVERTER_INTERP_OPTIONS} onChange={(v) => upd({ interpolationType: v })} title="Interpolation" id="conv-interp" />
                  </div>
                  {(c.interpolationType === 'cubic' || c.interpolationType === 'cubicValue') && (
                    <div className="v2-grid2" data-sm="conv-ease-cubic">
                      <NumInput value={Number(c.ease?.x1 ?? 0.42)} step={0.05} digits={3} title="x1" onCommit={(v) => upd({ ease: { ...(c.ease || {}), x1: v } })} />
                      <NumInput value={Number(c.ease?.y1 ?? 0)} step={0.05} digits={3} title="y1" onCommit={(v) => upd({ ease: { ...(c.ease || {}), y1: v } })} />
                      <NumInput value={Number(c.ease?.x2 ?? 0.58)} step={0.05} digits={3} title="x2" onCommit={(v) => upd({ ease: { ...(c.ease || {}), x2: v } })} />
                      <NumInput value={Number(c.ease?.y2 ?? 1)} step={0.05} digits={3} title="y2" onCommit={(v) => upd({ ease: { ...(c.ease || {}), y2: v } })} />
                    </div>
                  )}
                  {c.interpolationType === 'cubicValue' && <div className="sm-hint">Cubic value is not eased by the Rive runtime on a range mapper (renders linear).</div>}
                  {c.interpolationType === 'elastic' && (
                    <div className="sm-line sm-wrap" data-sm="conv-ease-elastic">
                      <Select value={c.ease?.easingValue || 'easeOut'} options={['easeIn', 'easeOut', 'easeInOut']} onChange={(v) => upd({ ease: { ...(c.ease || {}), easingValue: v } })} title="Elastic easing" />
                      <NumInput value={Number(c.ease?.amplitude ?? 1)} step={0.1} digits={3} title="Amplitude" onCommit={(v) => upd({ ease: { ...(c.ease || {}), amplitude: v } })} />
                      <NumInput value={Number(c.ease?.period ?? 0.4)} step={0.05} digits={3} title="Period" onCommit={(v) => upd({ ease: { ...(c.ease || {}), period: v } })} />
                    </div>
                  )}
                </>
              )}
              {c.type === 'operationValue' && (
                <div className="sm-line sm-wrap">
                  <Select value={c.operationType || 'add'} options={OPERATION_OPTIONS} onChange={(v) => upd({ operationType: v })} title="Operation" id="conv-op-type" />
                  <NumInput value={Number(c.operationValue ?? 1)} onCommit={(v) => upd({ operationValue: v })} title="Operation value" digits={4} />
                </div>
              )}
              {c.type === 'toString' && (
                <div className="sm-line sm-wrap">
                  <NumInput value={Number(c.decimals ?? 0)} min={0} digits={0} onCommit={(v) => upd({ decimals: v })} title="Decimals" />
                  <Check id="conv-round" checked={c.round} onChange={(v) => upd({ round: v })} label="Round" />
                  <Check id="conv-trailing" checked={c.trailingZeros} onChange={(v) => upd({ trailingZeros: v })} label="Trailing zeros" />
                </div>
              )}
            </div>
          );
        })}
        <div className="sm-addline">
          <Btn id="add-conv-range" onClick={() => store.addConverter('rangeMapper')}>+ Range mapper</Btn>
          <Btn id="add-conv-negate" onClick={() => store.addConverter('negate')}>+ Boolean NOT</Btn>
          <Btn id="add-conv-math" onClick={() => store.addConverter('operationValue')}>+ Math</Btn>
          <Btn id="add-conv-to-number" onClick={() => store.addConverter('toNumber')}>+ To number</Btn>
          <Btn id="add-conv-to-string" onClick={() => store.addConverter('toString')}>+ To string</Btn>
        </div>
      </div>
    </Sec>
  );
}

// ---------------------------------------------------------------------------------------------
// Listeners
// ---------------------------------------------------------------------------------------------
function actionDefaults(type, doc, machine, l) {
  const vms = doc.viewModels || [];
  const findProp = (types) => {
    for (const vm of vms) { const p = (vm.properties || []).find((x) => types.includes(x.type)); if (p) return { vmId: vm.id, propertyId: p.id, ptype: p.type }; }
    return { vmId: null, propertyId: null, ptype: null };
  };
  const inputs = machine.inputs || [];
  switch (type) {
    case 'vmSet': { const p = findProp(['number', 'boolean', 'string', 'color']); return { type, vmId: p.vmId, propertyId: p.propertyId, value: defaultFor(p.ptype || 'number') }; }
    case 'vmToggle': { const p = findProp(['boolean']); return { type, vmId: p.vmId, propertyId: p.propertyId }; }
    case 'vmFire': { const p = findProp(['trigger']); return { type, vmId: p.vmId, propertyId: p.propertyId }; }
    case 'inputSet': { const i = inputs.find((x) => x.type === 'bool') || inputs[0] || null; return { type, inputId: i ? i.id : null, value: i && i.type === 'number' ? 0 : i && i.type === 'bool' ? 'toggle' : undefined }; }
    case 'inputNumber': { const i = inputs.find((x) => x.type === 'number') || null; return { type, inputId: i ? i.id : null, value: 0 }; }
    case 'inputFire': { const i = inputs.find((x) => x.type === 'trigger') || null; return { type, inputId: i ? i.id : null }; }
    case 'alignTarget': { const nid = l.targetId && doc.nodes[l.targetId] && doc.nodes[l.targetId].type !== 'clip' ? l.targetId : (Object.values(doc.nodes).find((n) => n.type === 'shape') || {}).id || null; return { type, targetId: nid, preserveOffset: true }; }
    case 'fireEvent': return { type, eventId: (doc.events || [])[0]?.id || null };
    default: return { type };
  }
}

function ListenerActionRow({ listener, machine, doc, index, a }) {
  const store = useEditor();
  const upd = (patch) => store.updateListenerAction(listener.id, index, patch);
  const setType = (v) => {
    const next = actionDefaults(v, doc, machine, listener);
    if (v === 'fireEvent' && !next.eventId) { const ev = store.addEvent(); next.eventId = ev.id; }
    store.setListenerAction(listener.id, index, next);
  };
  const vmKey = a.vmId && a.propertyId ? `${a.vmId}:${a.propertyId}` : '';
  const setVmProp = (v) => { const p = parseVmProp(v); const t = v ? vmPropType(doc, p.vmId, p.propertyId) : 'number'; upd({ ...p, value: a.type === 'vmSet' ? defaultFor(t) : undefined }); };
  const inpType = a.inputId ? inputType(doc, machine, a.inputId) : 'bool';
  return (
    <div className="sm-item sm-item-col" data-sm="laction-row" data-idx={index}>
      <div className="sm-line">
        <Select value={a.type} options={ACTION_OPTIONS} onChange={setType} title="Action" />
        <Del id="del-laction" onClick={() => store.removeListenerAction(listener.id, index)} />
      </div>
      {(a.type === 'vmSet' || a.type === 'vmToggle' || a.type === 'vmFire') && (
        <div className="sm-line">
          <Select
            value={vmKey}
            options={vmPropOptions(doc, a.type === 'vmToggle' ? ['boolean'] : a.type === 'vmFire' ? ['trigger'] : ['number', 'boolean', 'string', 'color'])}
            onChange={setVmProp} title="View model property"
          />
          {a.type === 'vmSet' && (() => {
            const t = vmKey ? vmPropType(doc, a.vmId, a.propertyId) : 'number';
            if (t === 'boolean') return <Select value={a.value ? 'true' : 'false'} options={[{ value: 'true', label: 'On' }, { value: 'false', label: 'Off' }]} onChange={(v) => upd({ value: v === 'true' })} title="Value" />;
            if (t === 'string') return <TextInput value={a.value ?? ''} onCommit={(v) => upd({ value: v })} title="Value" />;
            if (t === 'color') return <ColorInput value={a.value || '#ffffffff'} onCommit={(v) => upd({ value: v })} />;
            return <NumInput className="sm-narrow" value={Number(a.value) || 0} onCommit={(v) => upd({ value: v })} title="Value" />;
          })()}
        </div>
      )}
      {(a.type === 'inputSet' || a.type === 'inputFire' || a.type === 'inputNumber') && (
        <div className="sm-line">
          <Select
            value={a.inputId || ''} options={inputOptions(machine, a.type === 'inputFire' ? 'trigger' : null)}
            onChange={(v) => { const t = v ? inputType(doc, machine, v) : 'bool'; upd({ inputId: v || null, value: a.type === 'inputNumber' ? 0 : t === 'number' ? (Number(a.value) || 0) : t === 'bool' ? (a.value && a.value !== 'toggle' ? a.value : 'toggle') : undefined }); }}
            title="State machine input"
          />
          {a.type === 'inputNumber' && <NumInput className="sm-narrow" value={Number(a.value) || 0} onCommit={(v) => upd({ value: v })} title="Value" />}
          {a.type === 'inputSet' && inpType === 'bool' && (
            <Select value={a.value === true || a.value === false ? String(a.value) : a.value === 'toggle' ? 'toggle' : 'toggle'} options={[{ value: 'toggle', label: 'Toggle' }, { value: 'true', label: 'Set on' }, { value: 'false', label: 'Set off' }]} onChange={(v) => upd({ value: v === 'toggle' ? 'toggle' : v === 'true' })} title="Value" />
          )}
          {a.type === 'inputSet' && inpType === 'number' && <NumInput className="sm-narrow" value={Number(a.value) || 0} onCommit={(v) => upd({ value: v })} title="Value" />}
          {a.type === 'inputSet' && inpType === 'trigger' && <span className="sm-lbl">fires the trigger</span>}
        </div>
      )}
      {a.type === 'alignTarget' && (
        <div className="sm-line sm-wrap">
          <Select value={a.targetId || ''} options={nodeOptions(doc, '(none)')} onChange={(v) => upd({ targetId: v || null })} title="Target layer" />
          <Check id="laction-preserve" checked={a.preserveOffset !== false} onChange={(v) => upd({ preserveOffset: v })} label="Preserve offset" title="Move by the pointer delta instead of snapping the origin to the pointer" />
        </div>
      )}
      {a.type === 'fireEvent' && (
        <div className="sm-line">
          <Select value={a.eventId || ''} options={eventOptions(doc)} onChange={(v) => upd({ eventId: v || null })} title="Event" />
        </div>
      )}
    </div>
  );
}

export function ListenerEditor({ listenerId }) {
  const store = useEditor(); const doc = store.state.doc;
  const f = store.findListenerIn(doc, listenerId);
  if (!f) return <Empty>This listener no longer exists.</Empty>;
  const l = f.listener; const machine = f.machine;
  const upd = (patch) => store.updateListener(listenerId, patch);
  const type = l.type || l.listenerType || 'click';
  const key = l.vmId && l.propertyId ? `${l.vmId}:${l.propertyId}` : '';
  return (
    <>
      <Sec id="listener-main" title="Listener" right={<Del id="del-listener" title="Delete listener" onClick={() => store.removeListener(listenerId)} />}>
        <SRow label="Name"><TextInput id="listener-name" value={l.name} onCommit={(v) => upd({ name: v || 'Listener' })} /></SRow>
        <SRow label="Trigger">
          <Select id="listener-type" value={type} options={LISTENER_OPTIONS} onChange={(v) => upd({ type: v, listenerType: v })} />
        </SRow>
        <SRow label="Target" title="Layer that receives the pointer event (Artboard = anywhere on the artboard)">
          <Select id="listener-target" value={l.targetId || ''} options={nodeOptions(doc, 'Artboard')} onChange={(v) => upd({ targetId: v || null })} />
        </SRow>
        {type === 'event' && (
          <SRow label="Event"><Select id="listener-event" value={l.eventId || ''} options={eventOptions(doc)} onChange={(v) => upd({ eventId: v || null })} /></SRow>
        )}
        {type === 'viewModel' && (
          <SRow label="Property" title="Only fire when this trigger property fires (empty = any trigger)">
            <Select id="listener-vmprop" value={key} options={vmPropOptions(doc, ['trigger'], 'Any trigger')} onChange={(v) => upd({ ...parseVmProp(v) })} />
          </SRow>
        )}
        <div className="sm-checks"><Check id="listener-enabled" checked={l.enabled !== false} onChange={(v) => upd({ enabled: v })} label="Enabled" /></div>
      </Sec>
      <Sec id="listener-actions" title="Actions" badge={(l.actions || []).length}>
        <div className="sm-list">
          {!(l.actions || []).length && <Empty>No actions yet.</Empty>}
          {(l.actions || []).map((a, i) => <ListenerActionRow key={i} listener={l} machine={machine} doc={doc} index={i} a={a} />)}
          <div className="sm-addline">
            <Btn
              id="add-laction"
              onClick={() => {
                const cur = l.actions || [];
                const next = ACTION_TYPES.find((t) => !cur.some((a) => a.type === t)) || 'vmSet';
                store.addListenerAction(listenerId, next);
              }}
            >+ Action</Btn>
          </div>
          <div className="sm-hint">The new action picks the first unused type. Change it with the dropdown on the action row.</div>
        </div>
      </Sec>
    </>
  );
}

export function ListenersSection({ machine, defaultOpen = true }) {
  const store = useEditor(); const s = store.state; const doc = s.doc;
  const list = machine.listeners || [];
  const selNode = s.sel.length === 1 && doc.nodes[s.sel[0]] && doc.nodes[s.sel[0]].type !== 'clip' ? doc.nodes[s.sel[0]] : null;
  return (
    <Sec id="sec-listeners" title="Listeners" badge={list.length} defaultOpen={defaultOpen}>
      <div className="sm-list">
        {!list.length && <Empty>Listeners turn pointer events on a layer into actions: set inputs, set view model properties, fire events or move the layer.</Empty>}
        {list.map((l) => {
          const sel = s.smSel && s.smSel.kind === 'listener' && s.smSel.id === l.id;
          const target = l.targetId && doc.nodes[l.targetId] ? doc.nodes[l.targetId].name : 'Artboard';
          const lt = LISTENER_OPTIONS.find((o) => o.value === (l.type || 'click'));
          return (
            <div key={l.id} className={`sm-item sm-tr-row ${sel ? 'sel' : ''} ${l.enabled === false ? 'disabled' : ''}`} data-sm="listener-row" data-id={l.id} onClick={() => store.setSmSel({ kind: 'listener', id: l.id })}>
              <span className="sm-tr-from">{l.name || 'Listener'}</span>
              <span className="sm-tr-sum">{lt ? lt.label : l.type} · {target} · {(l.actions || []).length} action{(l.actions || []).length === 1 ? '' : 's'}</span>
              <Del id="del-listener-row" onClick={() => store.removeListener(l.id)} />
            </div>
          );
        })}
        <Btn id="add-listener" title="Creates a Click listener; the selected layer becomes its target" onClick={() => store.addListener(selNode ? selNode.id : null, 'click')}>
          + Listener{selNode ? ` on ${selNode.name}` : ''}
        </Btn>
      </div>
    </Sec>
  );
}

// ---------------------------------------------------------------------------------------------
// Joysticks
// ---------------------------------------------------------------------------------------------
const JOY_PROPS = [{ value: 'x', label: 'X value' }, { value: 'y', label: 'Y value' }, { value: 'posX', label: 'Position X' }, { value: 'posY', label: 'Position Y' }, { value: 'width', label: 'Width' }, { value: 'height', label: 'Height' }];

export function JoystickEditor({ joystickId }) {
  const store = useEditor(); const doc = store.state.doc;
  const j = (doc.joysticks || []).find((x) => x.id === joystickId);
  if (!j) return <Empty>This joystick no longer exists.</Empty>;
  const upd = (patch) => store.updateJoystick(joystickId, patch);
  const binds = j.binds || [];
  const num = (key, title, min, max) => <NumInput value={Number(j[key] ?? 0)} digits={3} min={min} max={max} step={key === 'originX' || key === 'originY' ? 0.1 : 1} onCommit={(v) => upd({ [key]: v })} title={title} />;
  return (
    <Sec id="joystick-main" title="Joystick" right={<Del id="del-joystick" onClick={() => store.removeJoystick(joystickId)} />}>
      <SRow label="Name"><TextInput id="joy-name" value={j.name} onCommit={(v) => upd({ name: v || 'Joystick' })} /></SRow>
      <SRow label="Position"><span className="sm-pair">{num('posX', 'Position X')}{num('posY', 'Position Y')}</span></SRow>
      <SRow label="Size"><span className="sm-pair">{num('width', 'Width')}{num('height', 'Height')}</span></SRow>
      <SRow label="Origin"><span className="sm-pair">{num('originX', 'Origin X (0..1)')}{num('originY', 'Origin Y (0..1)')}</span></SRow>
      <SRow label="Value"><span className="sm-pair">{num('x', 'X (-1..1)')}{num('y', 'Y (-1..1)')}</span></SRow>
      <SRow label="X timeline"><Select id="joy-x" value={j.xId || ''} options={animOptions(doc, '(none)')} onChange={(v) => upd({ xId: v || null })} /></SRow>
      <SRow label="Y timeline"><Select id="joy-y" value={j.yId || ''} options={animOptions(doc, '(none)')} onChange={(v) => upd({ yId: v || null })} /></SRow>
      <SRow label="Handle layer" title="When set, X and Y follow this layer's position inside the joystick box">
        <Select id="joy-handle" value={j.handleSourceId || ''} options={nodeOptions(doc, '(none)')} onChange={(v) => upd({ handleSourceId: v || null })} />
      </SRow>
      <div className="sm-checks">
        <Check id="joy-invert-x" checked={j.invertX} onChange={(v) => upd({ invertX: v })} label="Invert X" />
        <Check id="joy-invert-y" checked={j.invertY} onChange={(v) => upd({ invertY: v })} label="Invert Y" />
      </div>
      <div className="sm-sub">Binds (joystick → view model)</div>
      <div className="sm-list">
        {binds.map((b, i) => {
          const key = b.vmId && b.propertyId ? `${b.vmId}:${b.propertyId}` : '';
          return (
            <div className="sm-item" key={i} data-sm="joy-bind-row" data-idx={i}>
              <Select value={b.property} options={JOY_PROPS} onChange={(v) => store.updateJoystickBind(joystickId, i, { property: v })} title="Joystick field" />
              <Select value={key} options={vmPropOptions(doc, ['number'])} onChange={(v) => store.updateJoystickBind(joystickId, i, { ...parseVmProp(v) })} title="Number property" />
              <Del onClick={() => store.removeJoystickBind(joystickId, i)} />
            </div>
          );
        })}
        <Btn id="add-joy-bind" onClick={() => { const next = JOY_PROPS.find((p) => !binds.some((b) => b.property === p.value)); if (next) store.addJoystickBind(joystickId, next.value); }}>+ Bind</Btn>
      </div>
    </Sec>
  );
}

export function JoysticksSection({ defaultOpen = false }) {
  const store = useEditor(); const s = store.state; const doc = s.doc;
  const list = doc.joysticks || [];
  return (
    <Sec
      id="sec-joysticks" title="Joysticks" badge={list.length} defaultOpen={defaultOpen}
      right={<Btn id="add-joystick-head" title="Add a joystick" onClick={() => store.addJoystick()}>+</Btn>}
    >
      <div className="sm-list">
        {!list.length && <Empty>Joysticks scrub two timelines (X/Y) from −1..1 and can feed view model properties.</Empty>}
        {list.map((j) => {
          const sel = s.smSel && s.smSel.id === j.id;
          return (
            <div key={j.id} className={`sm-item sm-tr-row ${sel ? 'sel' : ''}`} data-sm="joystick-row" data-id={j.id} onClick={() => store.setSmSel({ kind: 'joystick', id: j.id })}>
              <span className="sm-tr-from">{j.name || 'Joystick'}</span>
              <span className="sm-tr-sum">{(j.binds || []).length} bind{(j.binds || []).length === 1 ? '' : 's'}</span>
              <Del id="del-joystick-row" onClick={() => store.removeJoystick(j.id)} />
            </div>
          );
        })}
        <Btn id="add-joystick" onClick={() => store.addJoystick()}>+ Joystick</Btn>
      </div>
    </Sec>
  );
}

// ---------------------------------------------------------------------------------------------
// Data binding of the selected scene layer
// ---------------------------------------------------------------------------------------------
function AddBind({ nodeId, existing }) {
  const store = useEditor(); const doc = store.state.doc;
  const first = BIND_PROPS.find((p) => !existing.some((b) => b.property === p.value)) || BIND_PROPS[0];
  const [prop, setProp] = useState(first.value);
  const want = prop === 'colorValue' ? 'color' : 'number';
  const hasProp = (doc.viewModels || []).some((v) => (v.properties || []).some((p) => p.type === want));
  return (
    <div className="sm-addline">
      <Select value={prop} options={BIND_PROPS} onChange={setProp} title="Layer property" id="bind-prop" />
      <Btn id="add-bind" disabled={!hasProp} title={hasProp ? '' : `Add a ${want} property to a view model first`} onClick={() => store.addNodeBind(nodeId, prop)}>+ Bind</Btn>
    </div>
  );
}

/** Data binding rows for one constraint (or a bone's IK constraint). Bindable props: S.constraintBindProps
 *  (strength, copyFactor, limit values, distance, orient/offset, originX/Y, invertDirection). */
function ConstraintBinds({ holder, isIk = false, label }) {
  const store = useEditor(); const doc = store.state.doc;
  if (!holder || !holder.id) return null;
  const defs = S.constraintBindProps(holder, isIk);
  const binds = holder.binds || [];
  const first = defs.find((d) => !binds.some((b) => b.property === d.prop)) || defs[0];
  const [prop, setProp] = useState(first ? first.prop : '');
  const cur = defs.find((d) => d.prop === prop) || first;
  const want = cur ? cur.type : 'number';
  const hasProp = (doc.viewModels || []).some((v) => (v.properties || []).some((p) => p.type === want));
  const opts = defs.map((d) => ({ value: d.prop, label: d.type === 'boolean' ? `${d.prop} · bool` : d.prop }));
  return (
    <div className="sm-con-binds" data-sm="con-bind-group" data-id={holder.id}>
      <div className="sm-sub">{label}</div>
      {binds.map((b, i) => {
        const bdef = defs.find((d) => d.prop === b.property);
        const bw = bdef ? bdef.type : 'number';
        const key = b.vmId && b.propertyId ? `${b.vmId}:${b.propertyId}` : '';
        return (
          <div className="sm-item sm-item-col" key={i} data-sm="con-bind-row" data-idx={i}>
            <div className="sm-line">
              <Select value={b.property} options={opts} onChange={(v) => store.updateConstraintBind(holder.id, i, { property: v })} title="Constraint property" />
              <Del id="del-con-bind" title="Remove the constraint binding" onClick={() => store.removeConstraintBind(holder.id, i)} />
            </div>
            <div className="sm-line">
              <Select value={key} options={vmPropOptions(doc, [bw])} onChange={(v) => store.updateConstraintBind(holder.id, i, { ...parseVmProp(v) })} title="View model property" />
              <Select value={b.converterId || ''} options={converterOptions(doc)} onChange={(v) => store.updateConstraintBind(holder.id, i, { converterId: v || undefined })} title="Converter" />
            </div>
          </div>
        );
      })}
      <div className="sm-addline">
        <Select value={cur ? cur.prop : ''} options={opts} onChange={setProp} title="Constraint property to bind" id="con-bind-prop" />
        <Btn id="add-con-bind" title={hasProp ? 'Bind this constraint property to a view model property' : `Adds a ${want} property to a view model and binds it`} onClick={() => store.addConstraintBind(holder.id, cur ? cur.prop : undefined)}>+ Bind</Btn>
      </div>
    </div>
  );
}

export function BindsSection() {
  const store = useEditor(); const s = store.state; const doc = s.doc;
  const id = s.sel.length === 1 ? s.sel[0] : null; const n = id ? doc.nodes[id] : null;
  const abBinds = doc.artboard.binds || [];
  const binds = (n && n.binds) || [];
  const cons = (n && n.constraints) || [];
  const ik = n && n.type === 'bone' && n.ik && n.ik.id ? n.ik : null;
  const conBindCount = cons.reduce((a, c) => a + ((c.binds || []).length), 0) + (ik ? (ik.binds || []).length : 0);
  const hasColor = (doc.viewModels || []).some((v) => (v.properties || []).some((p) => p.type === 'color'));
  return (
    <Sec
      id="sec-binds" title={n ? `Data Binding · ${n.name || 'Layer'}` : 'Data Binding'}
      badge={(n ? binds.length : 0) + conBindCount + abBinds.length} defaultOpen={!!n || abBinds.length > 0}
    >
      <div className="sm-list">
        <div className="sm-sub">Artboard background fill</div>
        {!abBinds.length && (
          <Empty>The background is not bound: it keeps the artboard's fill colour. Bind it to a view model colour property and the background follows the instance at runtime (in the preview and in exported RML).</Empty>
        )}
        {abBinds.map((b, i) => {
          const key = b.vmId && b.propertyId ? `${b.vmId}:${b.propertyId}` : '';
          return (
            <div className="sm-item sm-item-col" key={`bg-${i}`} data-sm="bg-bind-row" data-idx={i}>
              <div className="sm-line">
                <span className="sm-tr-from">Background fill</span>
                <Del id="del-bg-bind" title="Remove the background binding" onClick={() => store.removeArtboardBind(i)} />
              </div>
              <div className="sm-line">
                <Select value={key} options={vmPropOptions(doc, ['color'])} onChange={(v) => store.updateArtboardBind(i, { ...parseVmProp(v) })} title="View model colour property" id="bg-bind-vm" />
              </div>
            </div>
          );
        })}
        {!abBinds.some((b) => b.property === 'fill') && (
          <div className="sm-addline">
            <Btn id="add-bg-bind" onClick={() => store.addArtboardBind()} title="Bind the artboard background fill to a view model colour property">
              {hasColor ? '+ Bind background fill' : '+ Bind background fill (adds a Color property)'}
            </Btn>
          </div>
        )}
        <div className="sm-sub">Selected layer</div>
        {!n && <Empty>Select one layer (on the stage or in the Hierarchy) to bind its properties to view model properties.</Empty>}
        {n && !binds.length && <Empty>No bindings on this layer. Bound properties follow the view model instance at runtime and in the preview.</Empty>}
        {n && binds.map((b, i) => {
          const want = b.property === 'colorValue' ? 'color' : 'number';
          const key = b.vmId && b.propertyId ? `${b.vmId}:${b.propertyId}` : '';
          return (
            <div className="sm-item sm-item-col" key={i} data-sm="bind-row" data-idx={i}>
              <div className="sm-line">
                <Select value={b.property} options={BIND_PROPS} onChange={(v) => store.updateNodeBind(n.id, i, { property: v })} title="Layer property" />
                <Del id="del-bind" onClick={() => store.removeNodeBind(n.id, i)} />
              </div>
              <div className="sm-line">
                <Select value={key} options={vmPropOptions(doc, [want])} onChange={(v) => store.updateNodeBind(n.id, i, { ...parseVmProp(v) })} title="View model property" />
                <Select value={b.converterId || ''} options={converterOptions(doc)} onChange={(v) => store.updateNodeBind(n.id, i, { converterId: v || undefined })} title="Converter" />
              </div>
            </div>
          );
        })}
        {n && <AddBind nodeId={n.id} existing={binds} />}
        {cons.map((c) => {
          const tn = S.CONSTRAINT_LABELS[c.type] || c.type;
          return <ConstraintBinds key={c.id} holder={c} label={c.name && c.name !== tn ? `${tn} · ${c.name}` : tn} />;
        })}
        {ik && <ConstraintBinds holder={ik} isIk label={ik.name && ik.name !== 'IK' ? `IK · ${ik.name}` : 'IK'} />}
      </div>
    </Sec>
  );
}
