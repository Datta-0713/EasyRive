// Right-hand panel in State mode: header for the active state machine, the editor of whatever
// state-machine item is selected (state / transition / listener / joystick) and the document-level
// sections (inputs, events, view models, converters, listeners, joysticks, data binding).
import { useEditor } from './ctx.js';
import { TextInput } from './Inspector.jsx';
import { Sec, SRow, Check, Btn, Empty, Del, isRealState } from './sm-common.jsx';
import { StateEditor, TransitionEditor, PseudoStateEditor } from './SMStateEditors.jsx';
import {
  InputsSection, EventsSection, ViewModelsSection, ConvertersSection, ListenersSection, ListenerEditor,
  JoystickEditor, JoysticksSection, BindsSection,
} from './SMSections.jsx';

export default function SMInspector() {
  const store = useEditor(); const s = store.state; const doc = s.doc;
  const machine = store.smMachine(); const layer = store.smLayer();
  const sel = s.smSel; const kind = sel ? sel.kind : null;

  if (!machine) {
    return (
      <div className="v2-insp sm-insp" data-sm="inspector">
        <div className="sm-insp-head"><span className="v2-insp-title">State Machine</span></div>
        <Empty>This document has no state machine yet. A state machine plays animations in layers and switches between them with inputs, pointer listeners and view model properties.</Empty>
        <div className="sm-pad"><Btn id="add-machine-insp" kind="accent" onClick={() => store.addStateMachine()}>+ Add state machine</Btn></div>
      </div>
    );
  }

  return (
    <div className="v2-insp sm-insp" data-sm="inspector">
      <div className="sm-insp-head">
        <span className="v2-insp-title">State Machine</span>
        <span className="sm-insp-sub" title="Active state machine">{machine.name}</span>
      </div>

      <Sec id="sec-machine" title="Machine" defaultOpen={kind === 'machine' || !kind}>
        <SRow label="Name">
          <TextInput id="machine-name" value={machine.name} onCommit={(v) => store.updateMachine(machine.id, { name: v || 'State Machine' })} />
        </SRow>
        <div className="sm-line sm-wrap sm-pad-x">
          <Check id="machine-default" checked={!!machine.isDefault} onChange={(v) => store.setDefaultMachine(v ? machine.id : null)} label="Default for artboard" title="The artboard plays this machine when no machine is specified" />
          {(doc.stateMachines || []).length > 1 && <Del id="del-machine" title="Delete state machine" onClick={() => store.removeStateMachine(machine.id)} />}
        </div>
        {layer && (
          <div className="sm-kv">
            Layer <b>{layer.name}</b> · {(layer.states || []).length} state{(layer.states || []).length === 1 ? '' : 's'} · {(layer.entry?.transitions || []).length} entry transition{(layer.entry?.transitions || []).length === 1 ? '' : 's'}
          </div>
        )}
        {!(layer && (layer.entry?.transitions || []).length) && (
          <div className="sm-hint">The layer starts in <b>Entry</b>. Select Entry in the graph, press <b>Connect</b> and click the first state so the machine has somewhere to go.</div>
        )}
      </Sec>

      {kind === 'state' && (() => {
        const f = store.findStateIn(doc, sel.id);
        return f && isRealState(f.state)
          ? <StateEditor key={sel.id} stateId={sel.id} />
          : <PseudoStateEditor key={sel.id} stateId={sel.id} />;
      })()}
      {kind === 'transition' && <TransitionEditor key={sel.id} trId={sel.id} />}
      {kind === 'listener' && <ListenerEditor key={sel.id} listenerId={sel.id} />}
      {kind === 'joystick' && <JoystickEditor key={sel.id} joystickId={sel.id} />}

      <InputsSection machine={machine} defaultOpen />
      <ListenersSection machine={machine} defaultOpen />
      <ViewModelsSection defaultOpen={(doc.viewModels || []).length > 0} />
      <ConvertersSection key={`conv-${kind === 'converter'}`} defaultOpen={kind === 'converter'} />
      <JoysticksSection key={`joy-${kind === 'joystick'}`} defaultOpen={kind === 'joystick'} />
      <EventsSection defaultOpen={false} />
      <BindsSection />
    </div>
  );
}
