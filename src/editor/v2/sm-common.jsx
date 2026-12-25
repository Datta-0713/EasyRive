// Shared primitives and lookups for the State mode UI (SMInspector, StatePanel and their editors).
// Everything reads/writes the scene document through the store (store.js); no local state lives here
// except the collapsible-section open flag.
import { useState } from 'react';
import * as S from '../scene/index.js';

export const STATE_TYPES = ['animation', 'blend1d', 'blendDirect'];
export const TYPE_LABEL = {
  animation: 'Animation', blend1d: 'Blend 1D', blendDirect: 'Blend Direct',
  entry: 'Entry', any: 'Any', exit: 'Exit',
};
export const OP_OPTIONS = [
  { value: 'equal', label: '=' },
  { value: 'notEqual', label: '≠' },
  { value: 'lessThan', label: '<' },
  { value: 'lessThanOrEqual', label: '≤' },
  { value: 'greaterThan', label: '>' },
  { value: 'greaterThanOrEqual', label: '≥' },
];
export const INTERP_OPTIONS = [
  { value: 'linear', label: 'Linear' },
  { value: 'cubic', label: 'Cubic' },
  { value: 'elastic', label: 'Elastic' },
];
// Range mapper converters (DataConverterRangeMapper interpolationType): the CLI also takes `hold` (snap to the
// max output for any u > 0) and `cubicValue` (stays linear on a range mapper); see docs/rive-spec-notes/
// m3-statemachine.md "Converters". Transitions keep INTERP_OPTIONS (hold there would freeze every blend).
export const CONVERTER_INTERP_OPTIONS = [
  { value: 'hold', label: 'Hold' },
  { value: 'linear', label: 'Linear' },
  { value: 'cubic', label: 'Cubic' },
  { value: 'cubicValue', label: 'Cubic value' },
  { value: 'elastic', label: 'Elastic' },
];
// DataConverterOperationValue operations (Rive's 19 names, in schema order).
export const OPERATION_OPTIONS = [
  { value: 'add', label: 'Add (+)' }, { value: 'subtract', label: 'Subtract (−)' }, { value: 'multiply', label: 'Multiply (×)' },
  { value: 'divide', label: 'Divide (÷)' }, { value: 'modulo', label: 'Modulo' }, { value: 'squareRoot', label: 'Square root' },
  { value: 'power', label: 'Power (x^y)' }, { value: 'exp', label: 'Exp (e^x)' }, { value: 'log', label: 'Log (ln)' },
  { value: 'cosine', label: 'Cos' }, { value: 'sine', label: 'Sin' }, { value: 'tangent', label: 'Tan' },
  { value: 'acosine', label: 'Acos' }, { value: 'asine', label: 'Asin' }, { value: 'atangent', label: 'Atan' },
  { value: 'atangent2', label: 'Atan2 (y=in, x=value)' }, { value: 'round', label: 'Round' }, { value: 'floor', label: 'Floor' },
  { value: 'ceil', label: 'Ceil' },
];
export const LISTENER_OPTIONS = [
  { value: 'click', label: 'Click' }, { value: 'down', label: 'Pointer down' }, { value: 'up', label: 'Pointer up' },
  { value: 'enter', label: 'Pointer enter' }, { value: 'exit', label: 'Pointer exit' }, { value: 'move', label: 'Pointer move' },
  { value: 'dragStart', label: 'Drag start' }, { value: 'drag', label: 'Drag' }, { value: 'dragEnd', label: 'Drag end' },
  { value: 'event', label: 'Event' }, { value: 'viewModel', label: 'View model trigger' },
];
export const ACTION_OPTIONS = [
  { value: 'vmSet', label: 'Set view model property' },
  { value: 'vmToggle', label: 'Toggle boolean property' },
  { value: 'vmFire', label: 'Fire trigger property' },
  { value: 'inputSet', label: 'Set state machine input' },
  { value: 'inputNumber', label: 'Set number input' },
  { value: 'inputFire', label: 'Fire trigger input' },
  { value: 'alignTarget', label: 'Align target to pointer' },
  { value: 'fireEvent', label: 'Fire event' },
];
export const VM_TYPE_OPTIONS = [
  { value: 'number', label: 'Number' }, { value: 'boolean', label: 'Boolean' }, { value: 'string', label: 'String' },
  { value: 'color', label: 'Color' }, { value: 'trigger', label: 'Trigger' },
];
/** Bindable scene properties offered in the Data Binding section (keys exist in RIVE_PROPERTY_KEYS). */
export const BIND_PROPS = [
  { value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'rotation', label: 'Rotation' },
  { value: 'scaleX', label: 'Scale X' }, { value: 'scaleY', label: 'Scale Y' }, { value: 'opacity', label: 'Opacity' },
  { value: 'width', label: 'Width' }, { value: 'height', label: 'Height' },
  { value: 'cornerRadiusTL', label: 'Corner radius TL' }, { value: 'cornerRadiusTR', label: 'Corner radius TR' },
  { value: 'cornerRadiusBL', label: 'Corner radius BL' }, { value: 'cornerRadiusBR', label: 'Corner radius BR' },
  { value: 'colorValue', label: 'Color' }, { value: 'fillRule', label: 'Fill rule' }, { value: 'thickness', label: 'Stroke thickness' },
];
const BIND_PROP_TYPE = { colorValue: 'color', fillRule: 'number' };

// ---------------------------------------------------------------------------------------------
// Lookups (all take the document, so they are safe to call during render)
// ---------------------------------------------------------------------------------------------
export function machineList(doc) { return doc.stateMachines || []; }
export function activeMachine(store) { return store.smMachine(); }
export function activeLayer(store) { return store.smLayer(); }

/** Flatten every view model property: [{ vmId, vm, prop, value: 'vmId:propId' }]. */
export function allVmProps(doc, types) {
  const out = [];
  for (const vm of doc.viewModels || []) {
    for (const prop of vm.properties || []) {
      if (types && !types.includes(prop.type)) continue;
      out.push({ vmId: vm.id, vm, prop, value: `${vm.id}:${prop.id}` });
    }
  }
  return out;
}
export function vmPropOptions(doc, types, emptyLabel = '—') {
  return [{ value: '', label: emptyLabel }, ...allVmProps(doc, types).map((x) => ({ value: x.value, label: `${x.vm.name} · ${x.prop.name}` }))];
}
export function parseVmProp(v) {
  if (!v) return { vmId: null, propertyId: null };
  const i = String(v).indexOf(':');
  if (i < 0) return { vmId: null, propertyId: null };
  return { vmId: v.slice(0, i), propertyId: v.slice(i + 1) };
}
export function findVmProp(doc, vmId, propId) {
  const vm = (doc.viewModels || []).find((v) => v.id === vmId);
  return vm ? (vm.properties || []).find((p) => p.id === propId) || null : null;
}
export function vmPropType(doc, vmId, propId) { return findVmProp(doc, vmId, propId)?.type || 'number'; }
export function vmPropLabel(doc, vmId, propId) {
  const vm = (doc.viewModels || []).find((v) => v.id === vmId); const p = findVmProp(doc, vmId, propId);
  if (!p) return '(no property)';
  return `${vm.name} · ${p.name}`;
}
export function animOptions(doc, emptyLabel = '—') {
  return [{ value: '', label: emptyLabel }, ...(doc.animations || []).map((a) => ({ value: a.id, label: a.name || 'Timeline' }))];
}
export function nodeOptions(doc, emptyLabel = 'Artboard') {
  const out = [{ value: '', label: emptyLabel }];
  for (const n of Object.values(doc.nodes || {})) {
    if (n.type === 'clip') continue;
    out.push({ value: n.id, label: `${n.name || 'Layer'} · ${n.type}` });
  }
  return out;
}
export function eventOptions(doc, emptyLabel = '—') {
  return [{ value: '', label: emptyLabel }, ...(doc.events || []).map((e) => ({ value: e.id, label: e.name || 'Event' }))];
}
export function converterOptions(doc) {
  return [{ value: '', label: 'None' }, ...(doc.converters || []).map((c) => ({ value: c.id, label: c.name || c.type }))];
}
/** Number-typed machine inputs (for blend 1D sources and blend direct weights). */
export function numberInputOptions(machine) {
  return [{ value: '', label: '—' }, ...((machine && machine.inputs) || []).filter((i) => i.type === 'number').map((i) => ({ value: i.id, label: i.name }))];
}
export function inputOptions(machine, type, emptyLabel = '—') {
  return [{ value: '', label: emptyLabel }, ...((machine && machine.inputs) || []).filter((i) => !type || i.type === type).map((i) => ({ value: i.id, label: i.name }))];
}
export function inputType(doc, machine, inputId) {
  const i = ((machine && machine.inputs) || []).find((x) => x.id === inputId);
  return i ? i.type : 'bool';
}
/** All states of a layer including the pseudo states, with a readable title. */
export function layerStates(layer) {
  if (!layer) return [];
  return [layer.entry, layer.any, ...(layer.states || []), layer.exit].filter(Boolean);
}
export function stateTitle(doc, st) {
  if (!st) return '(missing)';
  if (st.type === 'animation') {
    const a = (doc.animations || []).find((x) => x.id === st.animationId);
    return a ? (a.name || 'Timeline') : '(no animation)';
  }
  if (st.type === 'blend1d') return `Blend 1D (${(st.animations || []).length})`;
  if (st.type === 'blendDirect') return `Blend Direct (${(st.animations || []).length})`;
  return TYPE_LABEL[st.type] || st.type;
}
export function isRealState(st) { return !!st && STATE_TYPES.includes(st.type); }

/** Compact number formatting for summaries (up to 3 decimals, no trailing zeros). */
export function round3(v) { const n = Number(v); return Number.isFinite(n) ? String(Math.round(n * 1000) / 1000) : '0'; }

/** Human summary of one transition condition. */
export function condSummary(doc, machine, c) {
  if (!c) return '';
  const op = (OP_OPTIONS.find((o) => o.value === c.op) || OP_OPTIONS[0]).label;
  if (c.kind === 'input') {
    const inp = ((machine && machine.inputs) || []).find((i) => i.id === c.inputId);
    if (!inp) return '(missing input)';
    if (inp.type === 'trigger') return `${inp.name} ${c.op === 'notEqual' ? 'not fired' : 'fires'}`;
    if (inp.type === 'bool') return `${inp.name} ${c.op === 'notEqual' ? 'is false' : 'is true'}`;
    return `${inp.name} ${op} ${round3(c.value)}`;
  }
  const p = findVmProp(doc, c.vmId, c.propertyId); const vm = (doc.viewModels || []).find((v) => v.id === c.vmId);
  const name = p && vm ? `${vm.name}.${p.name}` : '(missing property)';
  if (p && p.type === 'trigger') return `${name} ${c.op === 'notEqual' ? 'not fired' : 'fires'}`;
  if (p && p.type === 'boolean') return `${name} ${c.op === 'notEqual' ? 'is false' : 'is true'}`;
  return `${name} ${op} ${typeof c.value === 'string' && c.value.length > 14 ? `${c.value.slice(0, 12)}…` : (c.value ?? '')}`;
}
export function transitionSummary(doc, machine, tr) {
  const cs = tr.conditions || [];
  if (!cs.length) return tr.enableExitTime ? `after ${tr.exitTime || 0}${tr.exitTimeIsPercentage ? '%' : ' ms'}` : 'always';
  return cs.map((c) => condSummary(doc, machine, c)).join(' & ');
}

/** Colour helpers for VM colour properties (stores CSS strings like '#rrggbbaa'). */
export function toColorInput(v, fallback = '#ffffff') {
  const c = S.parseColor(v); if (!c) return fallback;
  const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}
export function fromColorInput(hex, alpha = 1) {
  const c = S.parseColor(hex) || { r: 255, g: 255, b: 255 };
  const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  const a = Math.max(0, Math.min(255, Math.round((alpha ?? 1) * 255)));
  return `#${h(c.r)}${h(c.g)}${h(c.b)}${h(a)}`;
}
export function colorAlpha(v) { const c = S.parseColor(v); return c && c.a != null ? c.a : 1; }

// ---------------------------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------------------------
export function Sec({ title, children, right, defaultOpen = true, id, badge }) {
  const [open, setOpen] = useState(defaultOpen);
  const [wantOpen, setWantOpen] = useState(defaultOpen);
  // Sections whose `defaultOpen` turns true (e.g. the first view model or event was just created)
  // open themselves; collapsing by hand still works afterwards.
  if (defaultOpen !== wantOpen) { setWantOpen(defaultOpen); if (defaultOpen && !open) setOpen(true); }
  return (
    <div className={`v2-section sm-sec ${open ? '' : 'closed'}`} data-sm={id || 'sec'} data-open={open ? '1' : '0'}>
      <div className="v2-section-head" onClick={() => setOpen(!open)}>
        <span className="v2-section-caret">{open ? '▾' : '▸'}</span>
        <span className="v2-section-title">{title}{badge != null && badge !== '' ? <span className="sm-badge">{badge}</span> : null}</span>
        <span className="v2-section-right" onClick={(e) => e.stopPropagation()}>{right}</span>
      </div>
      {open && <div className="v2-section-body">{children}</div>}
    </div>
  );
}

export function SRow({ label, children, wide, title }) {
  return (
    <div className={`v2-field sm-row ${wide ? 'wide' : ''}`} title={title}>
      <span className="v2-field-label"><span className="v2-field-text">{label}</span></span>
      <span className="v2-field-ctl">{children}</span>
    </div>
  );
}

export function Check({ checked, onChange, label, id, title }) {
  return (
    <label className="sm-check" title={title}>
      <input type="checkbox" checked={!!checked} id={id} data-sm={id || 'check'} onChange={(e) => onChange(e.target.checked)} />
      {label != null && <span>{label}</span>}
    </label>
  );
}

export function Btn({ children, onClick, kind = '', title, id, disabled, active }) {
  return (
    <button
      type="button"
      className={`sm-btn ${kind} ${active ? 'on' : ''}`}
      title={title}
      data-sm={id}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onClick && onClick(e); }}
    >{children}</button>
  );
}

export function Empty({ children }) {
  return <div className="sm-empty">{children}</div>;
}

/** A tiny "×" delete button used on list rows. */
export function Del({ onClick, title = 'Delete', id }) {
  return <button type="button" className="sm-del" title={title} data-sm={id || 'del'} onClick={(e) => { e.stopPropagation(); onClick(); }}>×</button>;
}
