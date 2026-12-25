// State mode inspector editors: a state (animation / blend 1D / blend direct), its outgoing
// transitions, a transition (timing, conditions, actions) and the fire-event action list.
import * as S from '../scene/index.js';
import { useEditor } from './ctx.js';
import { TextInput, NumInput, Select, ColorInput } from './Inspector.jsx';
import {
  Sec, SRow, Check, Btn, Empty, Del, STATE_TYPES, TYPE_LABEL, OP_OPTIONS, INTERP_OPTIONS,
  allVmProps, vmPropOptions, parseVmProp, animOptions, eventOptions, converterOptions, inputOptions,
  numberInputOptions, findVmProp, vmPropType, stateTitle, layerStates, isRealState, transitionSummary,
  toColorInput, fromColorInput, colorAlpha,
} from './sm-common.jsx';

const defaultFor = (type) => ({ number: 0, boolean: false, string: '', color: '#ffffffff', trigger: undefined }[type] ?? '');

// ---------------------------------------------------------------------------------------------
// Fire-event actions on a state / transition ("StateMachineFireEvent")
// ---------------------------------------------------------------------------------------------
export function ActionsEditor({ owner, ownerId, prefix }) {
  const store = useEditor(); const doc = store.state.doc;
  const actions = owner.actions || [];
  return (
    <div className="sm-list" data-sm={`${prefix}-actions`}>
      {!actions.length && <Empty>No actions. States and transitions can fire events at their start or end.</Empty>}
      {actions.map((a, i) => (
        <div className="sm-item" key={i} data-sm="action-row" data-idx={i}>
          <Select value={a.eventId || ''} options={eventOptions(doc)} onChange={(v) => store.updateOwnerAction(ownerId, i, { eventId: v || null })} title="Event" />
          <Select value={a.occurs || 'atStart'} options={[{ value: 'atStart', label: 'At start' }, { value: 'atEnd', label: 'At end' }]} onChange={(v) => store.updateOwnerAction(ownerId, i, { occurs: v })} title="When" />
          <Del onClick={() => store.removeOwnerAction(ownerId, i)} id="del-action" />
        </div>
      ))}
      <Btn id={`${prefix}-add-event`} onClick={() => store.addOwnerAction(ownerId, 'fireEvent')}>+ Fire event</Btn>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Outgoing transitions of a state / entry / any (click selects the transition for editing)
// ---------------------------------------------------------------------------------------------
export function TransitionsList({ layer, limitTo = null }) {
  const store = useEditor(); const s = store.state; const doc = s.doc;
  const m = store.smMachine();
  const rows = [];
  for (const o of layerStates(layer)) {
    if (limitTo && o.id !== limitTo) continue;
    for (const tr of o.transitions || []) rows.push({ from: o, tr });
  }
  if (!rows.length) return <Empty>No transitions yet. Select a state and press Connect, then click the target state in the graph.</Empty>;
  return (
    <div className="sm-list">
      {rows.map(({ from, tr }) => {
        const to = layerStates(layer).find((x) => x.id === tr.to) || null;
        const sel = s.smSel && s.smSel.kind === 'transition' && s.smSel.id === tr.id;
        return (
          <div
            key={tr.id} className={`sm-item sm-tr-row ${sel ? 'sel' : ''} ${tr.disabled ? 'disabled' : ''}`}
            data-sm="tr-row" data-id={tr.id}
            onClick={() => store.setSmSel({ kind: 'transition', id: tr.id })}
          >
            <span className="sm-tr-from">{stateTitle(doc, from)}</span>
            <span className="sm-arrow">→</span>
            <span className="sm-tr-to">{to ? stateTitle(doc, to) : '(missing)'}</span>
            <span className="sm-tr-sum">{transitionSummary(doc, m, tr)}</span>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// State editor (selected state)
// ---------------------------------------------------------------------------------------------
function firstNumberVm(doc) {
  const p = allVmProps(doc, ['number'])[0];
  return p ? { vmId: p.vmId, propertyId: p.prop.id } : { vmId: null, propertyId: null };
}

export function StateEditor({ stateId }) {
  const store = useEditor(); const s = store.state; const doc = s.doc;
  const found = store.findStateIn(doc, stateId);
  const st = found && found.state; const layer = found && found.layer; const machine = found && found.machine;
  if (!isRealState(st)) return <Empty>This item cannot be edited.</Empty>;
  const upd = (patch) => store.updateState(stateId, patch);

  const anims = st.animations || [];
  const setAnims = (next) => upd({ animations: next });
  const unusedAnim = () => {
    const used = new Set(anims.map((a) => a.animationId));
    return (doc.animations || []).find((a) => !used.has(a.id)) || (doc.animations || [])[0] || null;
  };
  const addBlendAnim = (extra = {}) => {
    const a = unusedAnim(); if (!a) return;
    const nextVal = anims.length ? Math.max(...anims.map((b) => Number(b.value) || 0)) + 100 : 0;
    setAnims([...anims, { id: S.newId('ba'), animationId: a.id, value: nextVal, ...extra }]);
  };

  return (
    <>
      <Sec id="state-main" title={`${TYPE_LABEL[st.type] || 'State'}`} right={<Del id="del-state" title="Delete state" onClick={() => store.removeState(stateId)} />}>
        <div className="sm-kv" data-sm="state-type">{TYPE_LABEL[st.type] || st.type} state</div>
        {st.type === 'animation' && (
          <>
            <SRow label="Animation">
              <Select id="state-anim" value={st.animationId || ''} options={animOptions(doc, '(none)')} onChange={(v) => upd({ animationId: v || null })} />
            </SRow>
            <SRow label="Speed">
              <NumInput id="state-speed" value={Number(st.speed ?? 1)} step={0.1} digits={3} onCommit={(v) => upd({ speed: v })} />
            </SRow>
            <div className="sm-checks">
              <Check id="state-reset" checked={st.reset} onChange={(v) => upd({ reset: v })} label="Reset on re-entry" title="Restart the clip when the state is entered again (otherwise it resumes)" />
              <Check id="state-random" checked={st.random} onChange={(v) => upd({ random: v })} label="Random start" title="Start the clip at a random time" />
            </div>
          </>
        )}
        {st.type === 'blend1d' && (() => {
          const src = st.source || { kind: 'vm' };
          const byInput = src.kind === 'input';
          const key = !byInput && src.vmId && src.propertyId ? `${src.vmId}:${src.propertyId}` : '';
          return (
            <>
              <SRow label="Source">
                <Select
                  id="b1-source-kind" value={byInput ? 'input' : 'vm'}
                  options={[{ value: 'input', label: 'Number input' }, { value: 'vm', label: 'View model property' }]}
                  onChange={(v) => {
                    if (v === 'input') {
                      const inp = (machine.inputs || []).find((i) => i.type === 'number');
                      upd({ source: { kind: 'input', inputId: inp ? inp.id : null } });
                    } else upd({ source: { kind: 'vm', ...firstNumberVm(doc) } });
                  }}
                />
              </SRow>
              {byInput ? (
                <SRow label="Input">
                  <Select id="b1-source-input" value={src.inputId || ''} options={numberInputOptions(machine)} onChange={(v) => upd({ source: { kind: 'input', inputId: v || null } })} />
                </SRow>
              ) : (
                <>
                  <SRow label="Property">
                    <Select id="b1-source-vm" value={key} options={vmPropOptions(doc, ['number'])} onChange={(v) => upd({ source: { kind: 'vm', ...parseVmProp(v), converterId: src.converterId } })} />
                  </SRow>
                  <SRow label="Converter">
                    <Select id="b1-source-conv" value={src.converterId || ''} options={converterOptions(doc)} onChange={(v) => upd({ source: { ...src, kind: 'vm', converterId: v || undefined } })} />
                  </SRow>
                </>
              )}
              <div className="sm-checks"><Check id="state-reset" checked={st.reset} onChange={(v) => upd({ reset: v })} label="Reset on re-entry" /></div>
            </>
          );
        })()}
        {st.type === 'blendDirect' && (
          <div className="sm-checks"><Check id="state-reset" checked={st.reset} onChange={(v) => upd({ reset: v })} label="Reset on re-entry" /></div>
        )}
        {!doc.animations?.length && <Empty>Create timelines in Animate mode first: states reference animations.</Empty>}
      </Sec>

      {(st.type === 'blend1d' || st.type === 'blendDirect') && (
        <Sec id="state-anims" title={st.type === 'blend1d' ? 'Blend animations (ascending value)' : 'Blend animations'} badge={anims.length}>
          <div className="sm-list">
            {st.type === 'blend1d' && anims.map((ba, i) => (
              <div className="sm-item" key={ba.id || i} data-sm="b1-row" data-idx={i}>
                <Select value={ba.animationId || ''} options={animOptions(doc, '(none)')} onChange={(v) => setAnims(anims.map((x, j) => (j === i ? { ...x, animationId: v || null } : x)))} title="Animation" />
                <NumInput className="sm-narrow" value={Number(ba.value) || 0} onCommit={(v) => setAnims(anims.map((x, j) => (j === i ? { ...x, value: v } : x)))} title="Axis value" id={`b1-value-${i}`} />
                <Del onClick={() => setAnims(anims.filter((_, j) => j !== i))} />
              </div>
            ))}
            {st.type === 'blendDirect' && anims.map((ba, i) => {
              const src = ba.source || 'mixValue';
              const vmKey = ba.vmId && ba.propertyId ? `${ba.vmId}:${ba.propertyId}` : '';
              const setRow = (patch) => setAnims(anims.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div className="sm-item sm-item-col" key={ba.id || i} data-sm="bd-row" data-idx={i}>
                  <div className="sm-line">
                    <Select value={ba.animationId || ''} options={animOptions(doc, '(none)')} onChange={(v) => setRow({ animationId: v || null })} title="Animation" />
                    <Del onClick={() => setAnims(anims.filter((_, j) => j !== i))} />
                  </div>
                  <div className="sm-line">
                    <Select
                      value={src} options={[{ value: 'mixValue', label: 'Mix value' }, { value: 'input', label: 'Input' }, { value: 'vm', label: 'Property' }]}
                      onChange={(v) => {
                        if (v === 'input') setRow({ source: 'input', inputId: (machine.inputs || []).find((x) => x.type === 'number')?.id || null });
                        else if (v === 'vm') setRow({ source: 'vm', ...firstNumberVm(doc) });
                        else setRow({ source: 'mixValue', mixValue: ba.mixValue ?? 100 });
                      }}
                      title="Blend source"
                    />
                    {src === 'mixValue' && (
                      <NumInput id={`bd-mix-${i}`} className="sm-narrow" value={Number(ba.mixValue ?? 100)} min={0} max={100} digits={2} onCommit={(v) => setRow({ mixValue: v })} title="Mix (0..100)" />
                    )}
                    {src === 'input' && (
                      <Select value={ba.inputId || ''} options={numberInputOptions(machine)} onChange={(v) => setRow({ inputId: v || null })} title="Number input" />
                    )}
                    {src === 'vm' && (
                      <Select value={vmKey} options={vmPropOptions(doc, ['number'])} onChange={(v) => setRow({ ...parseVmProp(v) })} title="Number property" />
                    )}
                  </div>
                  {src === 'vm' && (
                    <div className="sm-line">
                      <span className="sm-lbl">Converter</span>
                      <Select value={ba.converterId || ''} options={converterOptions(doc)} onChange={(v) => setRow({ converterId: v || undefined })} />
                    </div>
                  )}
                </div>
              );
            })}
            <Btn
              id="state-add-blend-anim"
              disabled={!(doc.animations || []).length}
              onClick={() => {
                if (st.type === 'blend1d') addBlendAnim();
                else {
                  const a = unusedAnim(); if (!a) return;
                  const src = (machine.inputs || []).some((x) => x.type === 'number') && anims.length ? { source: 'input', inputId: (machine.inputs || []).find((x) => x.type === 'number').id } : { source: 'mixValue', mixValue: 100 };
                  setAnims([...anims, { id: S.newId('ba'), animationId: a.id, ...src }]);
                }
              }}
            >+ Blend animation</Btn>
          </div>
        </Sec>
      )}

      <Sec id="state-transitions" title="Transitions from this state" badge={(st.transitions || []).length}>
        <TransitionsList layer={layer} limitTo={stateId} />
      </Sec>

      <Sec id="state-actions" title="Actions" badge={(st.actions || []).length} defaultOpen={!!(st.actions || []).length}>
        <ActionsEditor owner={st} ownerId={stateId} prefix="state" />
      </Sec>
    </>
  );
}

/** Entry / Any / Exit pseudo states: they cannot be edited as states, but Entry and Any own outgoing transitions. */
export function PseudoStateEditor({ stateId }) {
  const store = useEditor(); const doc = store.state.doc;
  const found = store.findStateIn(doc, stateId);
  const st = found && found.state; const layer = found && found.layer;
  if (!st) return <Empty>This item no longer exists.</Empty>;
  if (st.type === 'exit') {
    return (
      <Sec id="state-main" title="Exit">
        <Empty>The Exit state ends the layer. Nothing is drawn while it is active; transitions cannot leave it.</Empty>
      </Sec>
    );
  }
  return (
    <Sec id="state-main" title={TYPE_LABEL[st.type] || 'State'}>
      <div className="sm-hint">
        {st.type === 'entry'
          ? 'Entry decides where the layer starts. Its transitions fire immediately when the machine starts or restarts; add conditions to choose between several start states.'
          : 'Any transitions are checked from every state, before that state’s own transitions. Use them for global interrupts.'}
      </div>
      <div className="sm-sub">Transitions from {TYPE_LABEL[st.type]}</div>
      <TransitionsList layer={layer} limitTo={stateId} />
    </Sec>
  );
}

// ---------------------------------------------------------------------------------------------
// Condition row
// ---------------------------------------------------------------------------------------------
function ConditionRow({ trId, index, c, machine, doc }) {
  const store = useEditor();
  const upd = (patch) => store.updateCondition(trId, index, patch);
  if (c.kind === 'input') {
    const inp = ((machine.inputs) || []).find((i) => i.id === c.inputId) || null;
    const type = inp ? inp.type : 'bool';
    return (
      <div className="sm-item sm-item-col" data-sm="cond-row" data-idx={index}>
        <div className="sm-line">
          <span className="sm-tag">Input</span>
          <Select
            value={c.inputId || ''} options={inputOptions(machine)}
            onChange={(v) => {
              const ni = (machine.inputs || []).find((i) => i.id === v);
              upd({ inputId: v || null, value: ni && ni.type === 'bool' ? true : ni && ni.type === 'number' ? 0 : undefined, op: 'equal' });
            }}
          />
          <Del id="del-cond" onClick={() => store.removeCondition(trId, index)} />
        </div>
        <div className="sm-line">
          {type === 'trigger' ? (
            <Select value={c.op === 'notEqual' ? 'notEqual' : 'equal'} options={[{ value: 'equal', label: 'Fires' }, { value: 'notEqual', label: 'Not fired' }]} onChange={(v) => upd({ op: v })} title="Trigger condition" />
          ) : type === 'bool' ? (
            <>
              <Select value={c.op === 'notEqual' ? 'notEqual' : 'equal'} options={[{ value: 'equal', label: 'Is' }, { value: 'notEqual', label: 'Is not' }]} onChange={(v) => upd({ op: v })} title="Boolean condition" />
              <Select value={c.value === false ? 'false' : 'true'} options={[{ value: 'true', label: 'On' }, { value: 'false', label: 'Off' }]} onChange={(v) => upd({ value: v === 'true' })} title="Value" />
            </>
          ) : (
            <>
              <Select value={S.opName(c.op)} options={OP_OPTIONS} onChange={(v) => upd({ op: v })} title="Comparison" />
              <NumInput value={Number(c.value) || 0} onCommit={(v) => upd({ value: v })} title="Value" />
            </>
          )}
        </div>
      </div>
    );
  }
  const key = c.vmId && c.propertyId ? `${c.vmId}:${c.propertyId}` : '';
  const type = key ? vmPropType(doc, c.vmId, c.propertyId) : 'number';
  return (
    <div className="sm-item sm-item-col" data-sm="cond-row" data-idx={index}>
      <div className="sm-line">
        <span className="sm-tag vm">Property</span>
        <Select
          value={key} options={vmPropOptions(doc)}
          onChange={(v) => {
            const p = parseVmProp(v);
            const nt = v ? vmPropType(doc, p.vmId, p.propertyId) : 'number';
            upd({ ...p, op: 'equal', value: defaultFor(nt), converterId: undefined });
          }}
        />
        <Del id="del-cond" onClick={() => store.removeCondition(trId, index)} />
      </div>
      <div className="sm-line">
        {type === 'trigger' ? (
          <Select value={c.op === 'notEqual' ? 'notEqual' : 'equal'} options={[{ value: 'equal', label: 'Fires' }, { value: 'notEqual', label: 'Not fired' }]} onChange={(v) => upd({ op: v })} title="Trigger condition" />
        ) : type === 'boolean' ? (
          <>
            <Select value={c.op === 'notEqual' ? 'notEqual' : 'equal'} options={[{ value: 'equal', label: 'Is' }, { value: 'notEqual', label: 'Is not' }]} onChange={(v) => upd({ op: v })} title="Boolean condition" />
            <Select value={c.value === false ? 'false' : 'true'} options={[{ value: 'true', label: 'On' }, { value: 'false', label: 'Off' }]} onChange={(v) => upd({ value: v === 'true' })} title="Value" />
          </>
        ) : type === 'string' ? (
          <>
            <Select value={S.opName(c.op)} options={[{ value: 'equal', label: '=' }, { value: 'notEqual', label: '≠' }]} onChange={(v) => upd({ op: v })} title="Comparison" />
            <TextInput value={c.value ?? ''} onCommit={(v) => upd({ value: v })} title="Value" />
          </>
        ) : type === 'color' ? (
          <ColorInput value={c.value || '#ffffffff'} onCommit={(v) => upd({ value: v })} />
        ) : (
          <>
            <Select value={S.opName(c.op)} options={OP_OPTIONS} onChange={(v) => upd({ op: v })} title="Comparison" />
            <NumInput value={Number(c.value) || 0} onCommit={(v) => upd({ value: v })} title="Value" />
          </>
        )}
      </div>
      <div className="sm-line">
        <span className="sm-lbl">Converter</span>
        <Select value={c.converterId || ''} options={converterOptions(doc)} onChange={(v) => upd({ converterId: v || undefined })} title="Applied to the property value before comparing" />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Transition editor
// ---------------------------------------------------------------------------------------------
export function TransitionEditor({ trId }) {
  const store = useEditor(); const doc = store.state.doc;
  const f = store.findTransitionIn(doc, trId);
  if (!f) return <Empty>This transition no longer exists.</Empty>;
  const { tr, owner, layer, machine } = f;
  const to = layerStates(layer).find((x) => x.id === tr.to) || null;
  const upd = (patch) => store.updateTransition(trId, patch);
  const conds = tr.conditions || [];
  return (
    <>
      <Sec id="tr-main" title="Transition" right={<Del id="del-transition" title="Delete transition" onClick={() => store.removeTransition(trId)} />}>
        <div className="sm-kv" data-sm="tr-title">
          <b>{stateTitle(doc, owner)}</b> <span className="sm-arrow">→</span> <b>{to ? stateTitle(doc, to) : '(missing state)'}</b>
        </div>
        <SRow label="Duration">
          <NumInput id="tr-duration" value={Number(tr.duration) || 0} min={0} digits={2} onCommit={(v) => upd({ duration: v })} title="Blend time in ms (or % of the exit clip when the % box is checked)" />
          <Check id="tr-duration-pct" checked={tr.durationIsPercentage} onChange={(v) => upd({ durationIsPercentage: v })} label="%" title="Duration is a percentage of the exit animation" />
        </SRow>
        <SRow label="Exit time">
          <Check id="tr-exit-enable" checked={tr.enableExitTime} onChange={(v) => upd({ enableExitTime: v })} label="" title="Wait until the source animation reaches this time before the transition can fire" />
          <NumInput id="tr-exit" value={Number(tr.exitTime) || 0} min={0} digits={2} disabled={!tr.enableExitTime} onCommit={(v) => upd({ exitTime: v })} title="Exit time (ms or %)" />
          <Check id="tr-exit-pct" checked={tr.exitTimeIsPercentage} onChange={(v) => upd({ exitTimeIsPercentage: v })} label="%" title="Exit time is a percentage of the source animation" />
        </SRow>
        <SRow label="Easing">
          <Select id="tr-interp" value={tr.interpolationType || 'linear'} options={INTERP_OPTIONS} onChange={(v) => upd({ interpolationType: v })} title="Interpolation of the blend" />
        </SRow>
        <SRow label="Random weight">
          <NumInput id="tr-weight" value={Number(tr.randomWeight ?? 1)} min={0} digits={0} onCommit={(v) => upd({ randomWeight: v })} title="Weight when several transitions are eligible at once" />
        </SRow>
        <div className="sm-checks">
          <Check id="tr-disabled" checked={tr.disabled} onChange={(v) => upd({ disabled: v })} label="Disabled" />
          <Check id="tr-pause" checked={tr.pauseOnExit} onChange={(v) => upd({ pauseOnExit: v })} label="Pause on exit" title="Freeze the outgoing animation while blending" />
          <Check id="tr-early" checked={tr.enableEarlyExit} onChange={(v) => upd({ enableEarlyExit: v })} label="Early exit" title="Allow another transition to interrupt this blend" />
        </div>
      </Sec>

      <Sec id="tr-conditions" title="Conditions" badge={conds.length}>
        <div className="sm-list">
          {!conds.length && <Empty>No conditions: fires as soon as the exit time (if any) allows it.</Empty>}
          {conds.map((c, i) => <ConditionRow key={i} trId={trId} index={i} c={c} machine={machine} doc={doc} />)}
          <div className="sm-line sm-addline">
            <Btn id="add-cond-input" onClick={() => store.addCondition(trId, 'input')}>+ Input</Btn>
            <Btn id="add-cond-vm" onClick={() => store.addCondition(trId, 'vm')}>+ View model property</Btn>
          </div>
        </div>
      </Sec>

      <Sec id="tr-actions" title="Actions" badge={(tr.actions || []).length} defaultOpen={!!(tr.actions || []).length}>
        <ActionsEditor owner={tr} ownerId={trId} prefix="tr" />
      </Sec>
    </>
  );
}
