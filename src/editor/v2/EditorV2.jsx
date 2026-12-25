// V2 editor shell. Layout: top bar / [Hierarchy | stage (+ tool rail, zoom) + Timeline | Inspector] / status bar.
// Talks to the scene core through the store (store.js) and the stage controller (stage.js); panels are
// plain React reading the store via useSyncExternalStore.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  MousePointer2, PenTool, Square, Circle, Triangle, Hexagon, Star, Type, Bone, Hand, Undo2, Redo2,
  Upload, FilePlus2, Code2, Save, ZoomIn, ZoomOut, Maximize, Play, Wand2, ChevronDown, Library,
} from 'lucide-react';
import * as S from '../scene/index.js';
import { exportRML } from '../scene/rml.js';
import { createEditorStore, starterDoc, loadSavedDoc } from './store.js';
import { createStageController } from './stage.js';
import { EditorCtx, useEditor, nodeTypeLabel } from './ctx.js';
import Hierarchy from './Hierarchy.jsx';
import Inspector from './Inspector.jsx';
import Timeline from './Timeline.jsx';
import StatePanel from './StatePanel.jsx';
import SMInspector from './SMInspector.jsx';
import AgentPanel from './AgentPanel.jsx';
import './v2.css';

const TOOLS = [
  { id: 'select', key: 'V', icon: MousePointer2, label: 'Select' },
  { id: 'pen', key: 'P', icon: PenTool, label: 'Pen' },
  null,
  { id: 'rect', key: 'R', icon: Square, label: 'Rectangle' },
  { id: 'ellipse', key: 'O', icon: Circle, label: 'Ellipse' },
  { id: 'triangle', key: 'L', icon: Triangle, label: 'Triangle' },
  { id: 'polygon', key: 'G', icon: Hexagon, label: 'Polygon' },
  { id: 'star', key: 'S', icon: Star, label: 'Star' },
  null,
  { id: 'text', key: 'T', icon: Type, label: 'Text' },
  { id: 'bone', key: 'B', icon: Bone, label: 'Bone' },
  { id: 'hand', key: 'H', icon: Hand, label: 'Pan' },
];
const TOOL_HINTS = {
  select: 'Click to select · Shift-click to add · drag to move · handles to scale/rotate · double-click a path to edit points · Space+drag to pan',
  pen: 'Click to add points · drag for bezier handles · click the first point or press Enter to finish · Esc cancels',
  rect: 'Drag on the stage to draw a rectangle · click for a default 100×80',
  ellipse: 'Drag on the stage to draw an ellipse · click for a default 100×100',
  triangle: 'Drag on the stage to draw a triangle · click for a default 100×80',
  polygon: 'Drag on the stage to draw a polygon · click for a default 100×100',
  star: 'Drag on the stage to draw a star · click for a default 100×100',
  text: 'Click on the stage to place a text layer',
  bone: 'Drag from the bone origin to its tip · click for a default 90px bone',
  hand: 'Drag to pan the stage · scroll to zoom',
};

function download(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const safeName = (s) => (String(s || 'untitled').trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').toLowerCase() || 'untitled');

function resolveInitialDoc() {
  const q = new URLSearchParams(window.location.search);
  if (q.get('fresh') === '1') return starterDoc();
  return loadSavedDoc() || starterDoc();
}

// ---------------------------------------------------------------------------------------------
// Top bar
// ---------------------------------------------------------------------------------------------
function TopBar({ store, onOpenFile, onSave, onExportRml, agentOpen, onAgent, onExample }) {
  useEditor();
  const s = store.state;
  const doc = s.doc;
  const [exOpen, setExOpen] = useState(false);
  const exRef = useRef(null);
  useEffect(() => {
    if (!exOpen) return undefined;
    const off = (e) => { if (exRef.current && !exRef.current.contains(e.target)) setExOpen(false); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [exOpen]);
  return (
    <header className="v2-top">
      <div className="v2-brand" title="Rive Clone — editor v2 (scene-core)">
        <span className="v2-logo">R</span>
        <span className="v2-brand-name">Rive Clone</span>
        <span className="v2-badge">v2</span>
      </div>
      <input
        className="v2-docname"
        value={doc.name || ''}
        spellCheck={false}
        title="Document / artboard name"
        onChange={(e) => { const v = e.target.value; store.update((d) => { d.name = v; }); }}
      />
      <div className="v2-modes" role="tablist" aria-label="Editor mode">
        <button
          className={`v2-mode-btn ${s.mode === 'design' ? 'on' : ''}`}
          role="tab" aria-selected={s.mode === 'design'} data-mode="design"
          onClick={() => { store.setMode('design'); store.set({ mode: 'design', playing: false }); }}
        >Design</button>
        <button
          className={`v2-mode-btn ${s.mode === 'animate' ? 'on' : ''}`}
          role="tab" aria-selected={s.mode === 'animate'} data-mode="animate"
          onClick={() => { store.setMode('animate'); store.set({ mode: 'animate' }); }}
        >Animate</button>
        <button
          className={`v2-mode-btn ${s.mode === 'state' ? 'on' : ''}`}
          role="tab" aria-selected={s.mode === 'state'} data-mode="state"
          title="State mode: state machines, inputs, view models and listeners — with a live preview on the stage"
          onClick={() => store.setMode('state')}
        >State</button>
      </div>
      <div className="v2-spacer" />
      <div className="v2-top-group">
        <button className="v2-icon-btn big" title="Undo (Ctrl+Z)" id="v2-undo" onClick={() => store.undo()}><Undo2 size={15} /></button>
        <button className="v2-icon-btn big" title="Redo (Ctrl+Shift+Z)" id="v2-redo" onClick={() => store.redo()}><Redo2 size={15} /></button>
      </div>
      <div className="v2-top-sep" />
      <div className="v2-top-group">
        <button
          className={`v2-top-btn v2-agent-toggle ${agentOpen ? 'on' : ''}`} id="v2-agent" data-agent="toggle"
          aria-pressed={agentOpen} title="Motion Agent: describe a motion, get real keyframes"
          onClick={onAgent}
        ><Wand2 size={13} /> Agent</button>
        <div className="v2-examples-wrap" ref={exRef}>
          <button className="v2-top-btn" id="v2-examples" data-example="toggle" aria-expanded={exOpen} title="Load an example document" onClick={() => setExOpen((v) => !v)}>
            <Library size={13} /> Examples <ChevronDown size={11} />
          </button>
          {exOpen && (
            <div className="v2-examples-menu" role="menu">
              <button role="menuitem" data-example="kiko" onClick={() => { setExOpen(false); onExample('kiko'); }}>
                <b>Kiko the Fox</b>
                <span>rigged fox &middot; Idle + Wave &middot; state machine &middot; view model</span>
              </button>
              <button role="menuitem" data-example="starter" onClick={() => { setExOpen(false); onExample('starter'); }}>
                <b>Blank starter</b>
                <span>empty 500 &times; 500 artboard</span>
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="v2-top-sep" />
      <div className="v2-top-group">
        <button className="v2-top-btn" id="v2-new" title="New document" onClick={() => { store.newDoc(); }}><FilePlus2 size={13} /> New</button>
        <label className="v2-top-btn" id="v2-open" title="Open a .json document (v2) or legacy project">
          <Upload size={13} /> Open
          <input type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files && e.target.files[0]; if (f) onOpenFile(f); e.target.value = ''; }} />
        </label>
        <button className="v2-top-btn" id="v2-save" title="Save the document as JSON" onClick={onSave}><Save size={13} /> Save</button>
        <button className="v2-top-btn accent" id="v2-export-rml" title="Export RML for the official Rive CLI" onClick={onExportRml}><Code2 size={13} /> Export RML</button>
      </div>
    </header>
  );
}

// ---------------------------------------------------------------------------------------------
// Stage (canvas + floating rail + zoom)
// ---------------------------------------------------------------------------------------------
function Stage({ canvasRef, zoom }) {
  const store = useEditor();
  const s = store.state;
  return (
    <div className="v2-stagewrap">
      <canvas id="v2-canvas" ref={canvasRef} tabIndex={0} />
      {s.mode !== 'state' && (
        <div className="v2-rail" role="toolbar" aria-label="Tools">
          {TOOLS.map((t, i) => (t == null ? <div key={`sep${i}`} className="v2-rail-sep" /> : (
            <button
              key={t.id}
              className={`v2-tool ${s.tool === t.id ? 'on' : ''}`}
              data-tool={t.id}
              title={`${t.label} (${t.key})`}
              aria-label={t.label}
              onClick={() => { store.set({ tool: t.id, nodeEdit: false, draft: null }); try { canvasRef.current?.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }}
            >
              <t.icon size={16} strokeWidth={1.8} />
              <span className="v2-tool-key">{t.key}</span>
            </button>
          )))}
        </div>
      )}
      <ZoomControls zoom={zoom} />
      {s.mode !== 'state' && s.nodeEdit && (
        <div className="v2-nodeedit-chip">
          <PenTool size={12} /> Editing points · <b>{s.doc.nodes[s.editShapeId]?.name}</b>
          <button onClick={() => store.set({ nodeEdit: false })}>Done (Esc)</button>
        </div>
      )}
      {s.mode === 'state' && (
        <div className="v2-nodeedit-chip sm-preview-chip" data-sm="preview-chip">
          {s.smPlaying ? <Play size={11} fill="currentColor" /> : null}
          {s.smPlaying ? 'State preview' : 'State preview (paused)'} · click, drag and hover layers to drive listeners · <b>Space</b> play/pause
        </div>
      )}
      {s.mode !== 'state' && s.playing && <div className="v2-playing-chip"><Play size={11} fill="currentColor" /> Playing · frame {Math.round(s.frame)}</div>}
    </div>
  );
}

function ZoomControls({ zoom }) {
  const stage = () => window.__stage;
  return (
    <div className="v2-zoom">
      <button title="Zoom out (-)" onClick={() => stage() && stage().zoomBy(1 / 1.25)}><ZoomOut size={14} /></button>
      <button className="v2-zoom-val" title="Zoom to 100% (0)" onClick={() => stage() && stage().zoom100()}>{Math.round((zoom || 1) * 100)}%</button>
      <button title="Zoom in (+)" onClick={() => stage() && stage().zoomBy(1.25)}><ZoomIn size={14} /></button>
      <span className="v2-zoom-sep" />
      <button title="Fit artboard (F)" onClick={() => stage() && stage().fit()}><Maximize size={13} /></button>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------------------------
export default function EditorV2() {
  const [store] = useState(() => createEditorStore({ doc: resolveInitialDoc() }));
  const canvasRef = useRef(null);
  const [zoom, setZoom] = useState(1);
  // M5: Motion Agent drawer (?agent=1 opens it, ?demo=1 loads the Kiko example first)
  const [agentOpen, setAgentOpen] = useState(() => new URLSearchParams(window.location.search).get('agent') === '1');
  const [agentPrompt, setAgentPrompt] = useState('');
  const demoRef = useRef(false);
  // Subscribe here too: the dock and right panel swap with the active mode.
  useSyncExternalStore(store.subscribe, store.getSnapshot);
  const s = store.state;

  // expose for harnesses / debugging
  useEffect(() => {
    window.__editor = store;
    window.__v2 = {
      store, exportRML: () => exportRML(store.state.doc),
      machineState: () => { try { return store.smLiveState(); } catch (e) { return null; } },
      overrides: () => { try { return store.smOverrides(); } catch (e) { return null; } },
    };
  }, [store]);

  // ?doc=<url> loads a document (v2 JSON, or a legacy project which is converted)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const url = q.get('doc');
    if (!url) return;
    let cancelled = false;
    fetch(url).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then((json) => {
      if (cancelled) return;
      const doc = json && json.version === 2 ? (S.ensureIds(json), json) : S.fromLegacyProject(json);
      if (doc) store.replaceDoc(doc);
    }).catch((e) => console.warn('doc load failed', e));
    return () => { cancelled = true; };
  }, [store]);

  // Examples (top-bar popover and ?demo=1): load the Kiko the Fox document or a blank starter.
  async function loadExample(kind) {
    if (kind === 'starter') { store.newDoc(); return; }
    try {
      // v2-kiko-example.json is the Kiko the Fox document authored through the editor UI (M4):
      // 41 nodes, Idle + Wave, the "Kiko" state machine and its "Kiko VM" view model.
      const r = await fetch('/v2-kiko-example.json');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const json = await r.json();
      if (!json || json.version !== 2) throw new Error('not a v2 document');
      S.ensureIds(json);
      store.replaceDoc(json);
      const idle = (json.animations || []).find((a) => /idle/i.test(a.name || '')) || (json.animations || [])[0];
      store.set({ mode: 'animate', tool: 'select', animId: idle ? idle.id : null, frame: 0, playing: false });
      setAgentPrompt((prev) => prev || 'float');
    } catch (e) { console.warn('example load failed', e); store.set({ status: `Could not load the example: ${e.message}` }); }
  }
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('demo') !== '1' || demoRef.current || q.get('doc')) return;
    demoRef.current = true;
    loadExample('kiko');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  // stage controller
  useEffect(() => {
    const stage = createStageController(canvasRef.current, store, {
      onZoom: (z) => setZoom((prev) => (Math.abs((prev || 1) - z) < 0.004 ? prev : z)),
    });
    window.__stage = stage;
    return () => { stage.dispose(); if (window.__stage === stage) window.__stage = null; };
  }, [store]);

  async function onOpenFile(file) {
    try {
      const json = JSON.parse(await file.text());
      const doc = json && json.version === 2 ? (S.ensureIds(json), json) : S.fromLegacyProject(json);
      if (!doc || !doc.nodes) throw new Error('not a recognisable document');
      store.replaceDoc(doc);
    } catch (e) { console.error('open failed', e); window.alert(`Could not open ${file.name}: ${e.message}`); }
  }
  function onSave() {
    const doc = store.state.doc;
    download(`${safeName(doc.name)}.json`, JSON.stringify(doc, null, 2), 'application/json');
  }
  function onExportRml() {
    const doc = store.state.doc;
    const xml = exportRML(doc);
    download(`${safeName(doc.name)}.rml`, xml, 'application/xml');
  }

  return (
    <EditorCtx.Provider value={store}>
      <div className="v2-app">
        <TopBar
          store={store} onOpenFile={onOpenFile} onSave={onSave} onExportRml={onExportRml}
          agentOpen={agentOpen} onAgent={() => setAgentOpen((v) => !v)} onExample={loadExample}
        />
        <div className="v2-main">
          <aside className="v2-left"><Hierarchy /></aside>
          <section className="v2-center">
            <Stage canvasRef={canvasRef} zoom={zoom} />
            {s.mode === 'state' ? <div className="v2-timeline-dock v2-state-dock"><StatePanel /></div> : <AnimateDock store={store} />}
          </section>
          <aside className="v2-right">{s.mode === 'state' ? <SMInspector /> : <Inspector />}</aside>
        </div>
        {agentOpen && <AgentPanel onClose={() => setAgentOpen(false)} prompt={agentPrompt} onPrompt={setAgentPrompt} />}
        <StatusBar store={store} />
      </div>
    </EditorCtx.Provider>
  );
}

function AnimateDock({ store }) {
  useEditor();
  const s = store.state;
  if (s.mode !== 'animate') return null;
  return <div className="v2-timeline-dock"><Timeline /></div>;
}

function StatusBar({ store }) {
  useEditor();
  const s = store.state;
  const n = s.sel.length === 1 ? s.doc.nodes[s.sel[0]] : null;
  const hint = s.mode === 'state'
    ? (s.smConnect ? 'Connect: click the target state in the graph · Esc cancels' : 'State mode: drag states in the graph · click an edge to edit its transition · the stage is a live preview')
    : s.nodeEdit ? 'Point edit: drag vertices and bezier handles · double-click or press Esc to finish' : (TOOL_HINTS[s.tool] || '');
  return (
    <footer className="v2-status">
      <span className="v2-status-hint">{hint}</span>
      <span className="v2-status-right">
        {n && <span className="v2-status-sel">{nodeTypeLabel(n)} · {n.name}</span>}
        {!n && s.sel.length > 1 && <span className="v2-status-sel">{s.sel.length} layers selected</span>}
        <span>{Object.keys(s.doc.nodes).length} objects</span>
        <span className="v2-status-mode">{s.mode === 'animate' ? `Animate · f ${Math.round(s.frame)} / ${store.anim()?.duration ?? 0}` : s.mode === 'state' ? `State · ${store.smMachine()?.name || 'no machine'}` : 'Design'}</span>
      </span>
    </footer>
  );
}
