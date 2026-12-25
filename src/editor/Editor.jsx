import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowLeftRight, Bone, Braces, Check, ChevronDown, ChevronLeft, ChevronRight, Circle, Code2, Copy, CornerDownRight, Database, Diamond, Download, Eye, EyeOff, FileJson, Film, FlaskConical, Frame, GitBranch, Home, Image as ImageIcon, ImagePlus, Layers, Link2, Lock, Maximize2, Menu, Minus, MoreHorizontal, MousePointer2, Music, Pause, PenTool, Play, Plus, Redo2, Save, Share2, SlidersHorizontal, Sparkles, Square, Star, Terminal, Trash2, Type, Undo2, Unlock, Unlink, Volume2, Workflow, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import {
  ARTBOARD_ID, BINDABLE_PROPS, PROP_KEYS, TRACK_ROWS, VM_PROP_TYPES, bindingCompatible, checkTracksSample, computeRig, conditionLabel, createAnimation, createBone, createImage, createInitialProject, createShape, createText, defaultValueForType, descendantIds, extractPalette, filterTrack, findVmProp, generateAgentAnimation, getAnim, getFrame, getTrackCount, isAncestor, moveKeyTime, normalizeProject, pickPreset, removeKeyAt, setKeyEase, setPropertyInProject, simulateEntry, smEvaluate, transformLayerInProject, uid, upsertKey, validateProject, withLayerTrack,
} from './model.js';
import { computeView, cropRect, drawScene, hitHandle, hitTest, screenToArtboard } from './render.js';
import { buildPlayerHtml } from './player.js';
import Timeline from './Timeline.jsx';
import AgentPanel from './AgentPanel.jsx';
import { CheckRow, Field, StateMachinePanel, StatusPanel } from './panels.jsx';
import './editor.css';

const goHome = () => { window.history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); };
const TOOL_LABELS = { select: 'Select', artboard: 'Artboard', pen: 'Pen', text: 'Text', shape: 'Shape', star: 'Star', image: 'Image', code: 'Scripting', hand: 'Pan', present: 'Present' };
const SHAPE_KINDS = [
  { id: 'rect', label: 'Rectangle', icon: Square }, { id: 'ellipse', label: 'Ellipse', icon: Circle }, { id: 'star', label: 'Star', icon: Star }, { id: 'triangle', label: 'Triangle', icon: CornerDownRight },
];
const DEFAULT_INTERP = ['hold', 'linear', 'easeIn', 'easeOut', 'easeInOut'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = (ms) => new Promise((r) => window.setTimeout(r, ms));

/* ---------- local persistence ---------- */
const LS_AUTOSAVE = 'riveclone:autosave';
const LS_FILES = 'riveclone:files';
const slugify = (name) => (name || 'untitled').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'untitled';
const readLS = (key, fallback) => { try { const raw = window.localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; } };
const writeLS = (key, value) => { try { window.localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
const encodeShare = (obj) => {
  const bytes = new TextEncoder().encode(JSON.stringify(obj)); let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const decodeShare = (s) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(b64);
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
};

function loadInitialState(params) {
  const fresh = params.get('fresh') === '1' || params.get('demo') === '1' || params.get('agent') === '1';
  const blank = { project: createInitialProject(), activeAnimId: 'anim-timeline-1', slug: 'untitled', source: 'new' };
  try {
    const share = params.get('share');
    if (share) return { ...blank, project: normalizeProject(decodeShare(share)), activeAnimId: null, slug: 'shared-file', source: 'share' };
    const file = params.get('file');
    if (file) { const rec = readLS(LS_FILES, {})[file]; if (rec?.project) return { project: normalizeProject(rec.project), activeAnimId: rec.activeAnimId, slug: file, source: 'file' }; }
    // ?project=<url> is fetched after mount (see the loader effect) — start blank and do not read autosave
    if (params.get('project')) return { ...blank, source: 'url' };
    if (!fresh) { const auto = readLS(LS_AUTOSAVE, null); if (auto?.project) return { project: normalizeProject(auto.project), activeAnimId: auto.activeAnimId, slug: auto.slug || 'untitled', source: 'autosave' }; }
  } catch { /* corrupt storage or link: start from a blank document */ }
  return blank;
}

function layerIcon(layer, size = 13) {
  if (layer.type === 'bone') return <Bone size={size} />;
  if (layer.type === 'image') return <ImageIcon size={size} />;
  if (layer.type === 'text') return <Type size={size} />;
  if (layer.type === 'particle') return <Sparkles size={size} />;
  if (layer.type === 'path') return <PenTool size={size} />;
  if (layer.shapeKind === 'ellipse') return <Circle size={size} />;
  if (layer.shapeKind === 'star') return <Star size={size} />;
  return <Square size={size} />;
}

async function inspectImageSource(src, name) {
  const img = new Image();
  img.src = src;
  await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('Could not load image')); });
  return { dataUrl: src, width: img.naturalWidth || 640, height: img.naturalHeight || 640, name, palette: extractPalette(img) };
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(new Error('Could not read file'));
    fr.readAsDataURL(file);
  });
}

async function fileToImageInfo(file) {
  if (!file.type.startsWith('image/') && !/\.(svg|png|jpe?g|webp|gif)$/i.test(file.name)) throw new Error('Please choose an image file');
  const dataUrl = await readFileAsDataUrl(file);
  return inspectImageSource(dataUrl, file.name.replace(/\.[^.]+$/, '') || 'Image');
}

function makeRml(project) {
  const ab = project.artboard;
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const lines = [`<Artboard name="${esc(ab.name)}" width="${ab.width}" height="${ab.height}" fill="${ab.fill}">`];
  project.layers.forEach((l) => {
    const parent = l.parentId ? ` parent="${esc(project.layers.find((x) => x.id === l.parentId)?.name || '')}"` : '';
    const common = `name="${esc(l.name)}" x="${Math.round(l.x)}" y="${Math.round(l.y)}" rotation="${+(l.rotation || 0).toFixed(1)}"${parent}`;
    if (l.type === 'bone') lines.push(`  <Bone ${common} length="${Math.round(l.w)}"${l.ik ? ` ikTarget="${esc(project.layers.find((x) => x.id === l.ik.targetId)?.name || '')}" ikLower="${esc(project.layers.find((x) => x.id === l.ik.lowerId)?.name || '')}"` : ''} />`);
    else if (l.type === 'image') lines.push(`  <Image ${common} width="${Math.round(l.w)}" height="${Math.round(l.h)}" radius="${l.radius || 0}"${l.imageFrom ? ` src="${esc(project.assets?.[l.imageFrom]?.name || l.imageFrom)}"` : ''}${l.crop ? ` crop="${Math.round(l.crop.x)},${Math.round(l.crop.y)},${Math.round(l.crop.w)},${Math.round(l.crop.h)}"` : ''} />`);
    else if (l.type === 'text') lines.push(`  <Text ${common} width="${Math.round(l.w)}" height="${Math.round(l.h)}" fontSize="${l.fontSize}" fill="${l.fill}">${esc(l.text)}</Text>`);
    else if (l.type === 'particle') lines.push(`  <Shape ${common} kind="${l.shapeKind}" fill="${l.fill}" />`);
    else if (l.type === 'path') lines.push(`  <Path ${common} closed="${l.closed !== false}" fill="${l.fill}" stroke="${l.stroke}" strokeWidth="${l.strokeWidth}" points="${(l.points || []).map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' ')}" />`);
    else lines.push(`  <Shape ${common} width="${Math.round(l.w)}" height="${Math.round(l.h)}" kind="${l.shapeKind}" fill="${l.fill}" radius="${l.radius || 0}" />`);
    (l.bindings || []).forEach((b) => {
      const f = findVmProp(project, b.vmId, b.propId);
      if (f) lines.push(`  <DataBinding layer="${esc(l.name)}" property="${b.prop}" viewModel="${esc(f.vm.name)}" prop="${esc(f.prop.name)}" />`);
    });
  });
  project.animations.forEach((a) => {
    lines.push(`  <LinearAnimation name="${esc(a.name)}" duration="${Math.round(a.duration / (1000 / 60))}">`);
    Object.entries(a.tracks).forEach(([layerId, track]) => {
      const layer = project.layers.find((l) => l.id === layerId);
      Object.entries(track).forEach(([prop, keys]) => {
        if (!keys?.length) return;
        lines.push(`    <KeyframeTrack layer="${esc(layer?.name || layerId)}" property="${prop}">`);
        keys.forEach((k) => lines.push(`      <Key time="${k.t.toFixed(4)}" value="${Number(k.value).toFixed(3)}" interpolation="${k.ease || (k.mode === 'linear' ? 'linear' : 'easeInOut')}" />`));
        lines.push('    </KeyframeTrack>');
      });
    });
    lines.push('  </LinearAnimation>');
  });
  const sm = project.stateMachine;
  const nm = (id) => (id === 'entry' ? 'Entry' : id === 'any' ? 'Any State' : id === 'exit' ? 'Exit' : (project.animations.find((a) => a.id === id)?.name || 'missing'));
  lines.push(`  <StateMachine name="${esc(sm.name)}">`);
  (sm.inputs || []).forEach((i) => lines.push(`    <Input name="${esc(i.name)}" type="${i.type}" />`));
  (sm.transitions || []).forEach((t) => lines.push(`    <Transition from="${esc(nm(t.from))}" to="${esc(nm(t.to))}" condition="${t.condition}"${t.inputId ? ` input="${esc((sm.inputs || []).find((i) => i.id === t.inputId)?.name || '')}"` : ''} />`));
  lines.push('  </StateMachine>', '</Artboard>');
  return lines.join('\n');
}

const fmtShort = (ms) => `${(ms / 1000).toFixed(2)}s`;
const m2tab = (mode) => (mode === 'design' ? 'animations' : 'hierarchy');
const fmtConsoleValue = (v) => {
  if (v === undefined) return 'undefined';
  if (v === null) return 'null';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try { const s = JSON.stringify(v, null, 1); return s.length > 1400 ? `${s.slice(0, 1400)}…` : s; } catch { return String(v); }
};

/* ============================= editor ============================= */
export default function Editor() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialAgent = params.get('agent') === '1';
  const initialDemo = params.get('demo') === '1';
  const boot = useMemo(() => loadInitialState(params), [params]);
  const bootAnimId = boot.project.animations.some((a) => a.id === boot.activeAnimId) ? boot.activeAnimId : boot.project.animations[0].id;

  /* ---------- core document state ---------- */
  const [project, setProject] = useState(boot.project);
  const projectRef = useRef(project); projectRef.current = project;
  const [activeAnimId, setActiveAnimId] = useState(bootAnimId);
  const anim = getAnim(project, activeAnimId);
  const animRef = useRef(anim); animRef.current = anim;
  const [docSlug, setDocSlug] = useState(boot.slug || slugify(boot.project.name));
  const docSlugRef = useRef(docSlug); docSlugRef.current = docSlug;
  const [savedAt, setSavedAt] = useState(null);
  const [unsaved, setUnsaved] = useState(false);
  const savedJsonRef = useRef(JSON.stringify(boot.project));
  const [storageNote, setStorageNote] = useState('');

  const [selectedId, setSelectedId] = useState(null);
  const selectedIdRef = useRef(selectedId); selectedIdRef.current = selectedId;
  const [mode, setMode] = useState(initialAgent ? 'animate' : 'design');
  const [tool, setTool] = useState('select');
  const toolRef = useRef(tool); toolRef.current = tool;
  const [shapeKind, setShapeKind] = useState('rect');
  const [shapeMenu, setShapeMenu] = useState(false);
  const [leftTab, setLeftTab] = useState(initialAgent ? 'agent' : 'hierarchy');
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom); zoomRef.current = zoom;
  const [zoomOpen, setZoomOpen] = useState(false);
  const [playheadMs, setPlayheadMs] = useState(0);
  const playheadMsRef = useRef(playheadMs); playheadMsRef.current = playheadMs;
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(playing); playingRef.current = playing;
  const [loop, setLoop] = useState(true);
  const loopRef = useRef(loop); loopRef.current = loop;
  const [statusPanel, setStatusPanel] = useState(null);
  const [draft, setDraft] = useState(null);
  const [logs, setLogs] = useState([{ time: new Date().toLocaleTimeString([], { hour12: false }), type: 'info', msg: `Rive Editor 0.9.1325 initialized · document "${boot.project.name}"` }]);
  const [changes, setChanges] = useState([]);
  const [toast, setToast] = useState('');
  const [modal, setModal] = useState(null);
  const [exportTab, setExportTab] = useState('json');
  const [stageSize, setStageSize] = useState({ w: 800, h: 400 });
  const [imageVersion, setImageVersion] = useState(0);
  const [testResults, setTestResults] = useState(null);
  const [filesList, setFilesList] = useState([]);
  const [publishedLink, setPublishedLink] = useState('');
  const [bindProp, setBindProp] = useState('opacity');
  const [bindTarget, setBindTarget] = useState('');
  const [hoverHandle, setHoverHandle] = useState(null);

  /* ---------- state machine runtime ---------- */
  const [smActive, setSmActive] = useState(false);
  const [smStateId, setSmStateId] = useState(null);
  const [smTrace, setSmTrace] = useState([]);
  const smRunRef = useRef({ active: false, state: 'start', time: 0, done: false, pointerDown: false, fired: new Set(), trace: [] });

  /* ---------- agent state ---------- */
  const [agentImage, setAgentImage] = useState(null);
  const [preset, setPreset] = useState('float');
  const [prompt, setPrompt] = useState('');
  const [intensity, setIntensity] = useState(1);
  const [agentDuration, setAgentDuration] = useState(3000);
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentStep, setAgentStep] = useState(0);
  const [agentResult, setAgentResult] = useState(null);
  const [generated, setGenerated] = useState(false);
  const [pendingAuto, setPendingAuto] = useState(false);
  const [aiTargets, setAiTargets] = useState({});
  const agentLayerIdRef = useRef(null);
  const demoStartedRef = useRef(false);

  /* ---------- history ---------- */
  const historyRef = useRef([]);
  const futureRef = useRef([]);
  const [historyVersion, setHistoryVersion] = useState(0);

  /* ---------- refs ---------- */
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const toolbarInputRef = useRef(null);
  const audioInputRef = useRef(null);
  const imagesRef = useRef(new Map());
  const dragRef = useRef(null);
  const toastTimer = useRef(null);
  const audioElRef = useRef(null);
  const logsRef = useRef(logs); logsRef.current = logs;

  const selectedLayer = project.layers.find((l) => l.id === selectedId) || null;
  const tNorm = clamp(playheadMs / anim.duration, 0, 1);
  const issues = useMemo(() => validateProject(project), [project]);
  const problemCount = issues.filter((i) => i.level !== 'info').length;

  const notify = useCallback((msg) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2600);
  }, []);

  const log = useCallback((msg, type = 'info') => {
    const entry = { time: new Date().toLocaleTimeString([], { hour12: false }), type, msg: String(msg) };
    setLogs((prev) => [...prev.slice(-160), entry]);
  }, []);

  /** Record a user-visible change for the Changes panel; consecutive edits of the same thing coalesce. */
  const recordChange = useCallback((text, key) => {
    setChanges((prev) => {
      const now = Date.now();
      if (key && prev[0] && prev[0].key === key && now - prev[0].at < 5000) {
        const merged = { ...prev[0], text, at: now, count: (prev[0].count || 1) + 1 };
        return [merged, ...prev.slice(1)].slice(0, 120);
      }
      return [{ id: uid('ch'), text, key, at: now }, ...prev].slice(0, 120);
    });
  }, []);

  const pushHistory = useCallback(() => {
    historyRef.current.push(JSON.stringify(projectRef.current));
    if (historyRef.current.length > 50) historyRef.current.shift();
    futureRef.current = [];
    setHistoryVersion((v) => v + 1);
  }, []);

  const sanitizeSelection = (restored) => setSelectedId((id) => (id === ARTBOARD_ID || restored.layers.some((l) => l.id === id) ? id : null));

  const undo = useCallback(() => {
    if (!historyRef.current.length) return;
    const prev = historyRef.current.pop();
    futureRef.current.push(JSON.stringify(projectRef.current));
    const restored = JSON.parse(prev);
    if (smRunRef.current.active) { smRunRef.current.active = false; setSmActive(false); setPlaying(false); setSmStateId(null); }
    setProject(restored);
    sanitizeSelection(restored);
    setHistoryVersion((v) => v + 1);
    notify('Undo');
  }, [notify]);

  const redo = useCallback(() => {
    if (!futureRef.current.length) return;
    const next = futureRef.current.pop();
    historyRef.current.push(JSON.stringify(projectRef.current));
    const restored = JSON.parse(next);
    if (smRunRef.current.active) { smRunRef.current.active = false; setSmActive(false); setPlaying(false); setSmStateId(null); }
    setProject(restored);
    sanitizeSelection(restored);
    setHistoryVersion((v) => v + 1);
    notify('Redo');
  }, [notify]);

  /* ---------- keep active animation valid + track unsaved edits + autosave ---------- */
  useEffect(() => {
    if (!project.animations.some((a) => a.id === activeAnimId)) setActiveAnimId(project.animations[0].id);
  }, [project.animations, activeAnimId]);

  useEffect(() => {
    const json = JSON.stringify(project);
    setUnsaved(json !== savedJsonRef.current);
    const id = window.setTimeout(() => {
      const ok = writeLS(LS_AUTOSAVE, { project, activeAnimId: animRef.current.id, slug: docSlugRef.current, at: Date.now() });
      if (!ok) setStorageNote('Autosave skipped — this document is too large for browser storage. Use Export to keep it.');
      else setStorageNote('');
    }, 700);
    return () => window.clearTimeout(id);
  }, [project, activeAnimId]);

  /* ---------- stage resize observer ---------- */
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const update = () => { const r = el.getBoundingClientRect(); setStageSize({ w: Math.max(80, Math.round(r.width)), h: Math.max(80, Math.round(r.height)) }); };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* ---------- image cache ---------- */
  useEffect(() => {
    let added = false;
    const assets = project.assets || {};
    const load = (data) => { if (!data || imagesRef.current.has(data)) return; const img = new Image(); img.onload = () => setImageVersion((v) => v + 1); img.src = data; imagesRef.current.set(data, img); added = true; };
    Object.values(assets).forEach((a) => load(a?.dataUrl));
    project.layers.forEach((l) => { if (l.type === 'image') load(l.imageFrom ? assets[l.imageFrom]?.dataUrl : l.imageData); });
    if (agentImage && !imagesRef.current.has(agentImage.dataUrl)) {
      const img = new Image(); img.onload = () => setImageVersion((v) => v + 1); img.src = agentImage.dataUrl; imagesRef.current.set(agentImage.dataUrl, img);
    }
    if (added) setImageVersion((v) => v + 1);
  }, [project.layers, agentImage]);

  /* ---------- draw ---------- */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cw = stageSize.w; const ch = stageSize.h;
    if (cw < 10 || ch < 10) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    const ctx = canvas.getContext('2d');
    drawScene(ctx, { cw, ch, dpr, project, selectedId, playheadMs, zoom, images: imagesRef.current, draft, mode, animId: activeAnimId, activeHandle: dragRef.current?.handle || hoverHandle, playing: playingRef.current });
  }, [project, selectedId, playheadMs, zoom, stageSize, draft, mode, imageVersion, activeAnimId, hoverHandle, playing]);

  /* ---------- audio element ---------- */
  const getAudioEl = useCallback(() => {
    if (!audioElRef.current) { const el = new Audio(); el.preload = 'auto'; audioElRef.current = el; }
    return audioElRef.current;
  }, []);

  const fireAudioEvents = useCallback((prev, next, wrapped, dur) => {
    const evs = projectRef.current.audioEvents || [];
    if (!evs.length) return;
    evs.forEach((ev) => {
      const tMs = ev.t * dur;
      const hit = wrapped ? (tMs > prev || tMs <= next) : (tMs > prev && tMs <= next);
      if (hit) log(`Audio event "${ev.name}" fired at ${(tMs / 1000).toFixed(2)}s`);
    });
  }, [log]);

  const stepSm = useCallback((dt) => {
    const run = smRunRef.current; const p = projectRef.current;
    const consume = (tr) => {
      if (tr.condition === 'trigger' && tr.inputId) {
        setProject((pr) => ({ ...pr, stateMachine: { ...pr.stateMachine, inputs: pr.stateMachine.inputs.map((i) => (i.id === tr.inputId ? { ...i, value: false } : i)) } }));
      }
      if (tr.condition === 'pointerDown') run.pointerDown = false;
    };
    const pushTrace = (tr) => {
      const nm = (id) => (id === 'exit' ? 'Exit' : (p.animations.find((a) => a.id === id)?.name || id));
      run.trace = [`${nm(tr.from)} → ${nm(tr.to)} · ${conditionLabel(p.stateMachine, tr)}`, ...run.trace].slice(0, 8);
      setSmTrace([...run.trace]);
    };
    const finish = (stateId) => {
      run.state = stateId; run.time = 0; run.done = false; run.fired = new Set(); run.active = false;
      setSmActive(false); setSmStateId(stateId); setPlaying(false);
    };
    // 1) immediate transitions: Entry, Any State, pointer/toggle/trigger — hop limit prevents zero-time loops
    let pEff = p; const skip = new Set();
    for (let hop = 0; hop < 6; hop += 1) {
      const res = smEvaluate(pEff, { state: run.state, done: run.done, pointerDown: run.pointerDown, fired: run.fired, immediate: true, skip });
      if (!res.firedTransition) break;
      const tr = res.firedTransition; skip.add(tr.id);
      consume(tr);
      // a fired trigger is consumed immediately for the remaining hops of this tick (state updates land later)
      if (tr.condition === 'trigger' && tr.inputId) pEff = { ...pEff, stateMachine: { ...pEff.stateMachine, inputs: pEff.stateMachine.inputs.map((i) => (i.id === tr.inputId ? { ...i, value: false } : i)) } };
      pushTrace(tr);
      if (res.state === 'exit') { finish('exit'); log('State machine reached Exit'); return; }
      const na = p.animations.find((x) => x.id === res.state);
      if (!na) { finish(run.state); return; }
      run.state = na.id; run.time = 0; run.done = false; run.fired = new Set();
      animRef.current = na; setActiveAnimId(na.id); setSmStateId(na.id); setPlayheadMs(0);
    }
    if (run.state === 'start' || run.state === 'exit') { if (run.state !== 'start') finish('exit'); return; }
    const a = p.animations.find((x) => x.id === run.state);
    if (!a) { finish(run.state); return; }
    if (run.done) return;
    run.time += dt;
    if (run.time >= a.duration) {
      run.time = a.duration; run.done = true;
      // 2) completion: give on-complete transitions a chance
      const res = smEvaluate(p, { state: run.state, done: true, pointerDown: false, fired: run.fired, immediate: false });
      if (res.firedTransition) {
        const tr = res.firedTransition; pushTrace(tr);
        if (res.state === 'exit') { setPlayheadMs(a.duration); finish('exit'); log('State machine reached Exit'); return; }
        const na = p.animations.find((x) => x.id === res.state);
        if (!na) { finish(run.state); return; }
        run.state = na.id; run.time = 0; run.done = false; run.fired = new Set();
        animRef.current = na; setActiveAnimId(na.id); setSmStateId(na.id); setPlayheadMs(0);
        return;
      }
      const hasComplete = (p.stateMachine.transitions || []).some((t) => t.condition === 'onComplete' && (t.from === 'any' || t.from === run.state));
      if (hasComplete) { /* stay at the end and keep evaluating the on-complete condition each tick */ }
      else if (loopRef.current) { run.time = 0; run.done = false; }
    }
    setPlayheadMs(run.done ? a.duration : run.time);
  }, [log]);

  /* ---------- playback tick (timeline or state machine) ---------- */
  useEffect(() => {
    if (!playing) return undefined;
    let raf = 0; let last = performance.now();
    playheadMsRef.current = playheadMsRef.current;
    const tick = (now) => {
      const dt = Math.min(64, now - last); last = now;
      const run = smRunRef.current;
      if (run.active) stepSm(dt);
      else {
        const dur = animRef.current.duration; const prev = playheadMsRef.current;
        let next = prev + dt; let wrapped = false;
        if (next >= dur) { if (loopRef.current) { next = next % dur; wrapped = true; } else next = dur; }
        playheadMsRef.current = next; setPlayheadMs(next);
        fireAudioEvents(prev, next, wrapped, dur);
        if (wrapped) { const el = audioElRef.current; if (el && projectRef.current.audio) el.currentTime = 0; }
        if (!loopRef.current && next >= dur) setPlaying(false);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, stepSm, fireAudioEvents]);

  /* ---------- audio playback sync ---------- */
  useEffect(() => {
    const el = audioElRef.current; const audio = projectRef.current.audio;
    if (!el || !audio) return;
    if (el.dataset.url !== audio.dataUrl) { el.src = audio.dataUrl; el.dataset.url = audio.dataUrl; }
    if (playing && !smRunRef.current.active) {
      try { el.currentTime = Math.min(audio.duration, playheadMsRef.current) / 1000; } catch { /* metadata not ready yet */ }
      const pr = el.play(); if (pr?.catch) pr.catch(() => {});
    } else el.pause();
  }, [playing]);

  /* ---------- playback controls ---------- */
  const seek = useCallback((ms) => {
    const v = clamp(ms, 0, animRef.current.duration);
    playheadMsRef.current = v; setPlayheadMs(v);
    const el = audioElRef.current; const run = smRunRef.current;
    if (run.active) { run.time = v; run.done = v >= animRef.current.duration; }
    else if (el && playingRef.current && projectRef.current.audio) { try { el.currentTime = v / 1000; } catch { /* ignore */ } }
  }, []);
  const togglePlay = useCallback(() => { setPlaying((p) => !p); }, []);
  const stop = useCallback(() => {
    const run = smRunRef.current; run.active = false; run.state = 'start'; run.time = 0; run.done = false; run.pointerDown = false;
    setSmActive(false); setSmStateId(null); setPlaying(false); playheadMsRef.current = 0; setPlayheadMs(0);
  }, []);

  /* ---------- layers ---------- */
  const selectLayer = useCallback((id) => { setSelectedId(id); if (id) setTool('select'); }, []);

  const addLayer = useCallback((layer, { top = true, silent = false } = {}) => {
    pushHistory();
    setProject((p) => ({ ...p, layers: top ? [layer, ...p.layers] : [...p.layers, layer] }));
    setSelectedId(layer.id);
    setTool('select');
    if (!silent) { recordChange(`Created ${layer.type} layer "${layer.name}"`); log(`Created ${layer.type} layer "${layer.name}"`); }
    return layer;
  }, [pushHistory, log, recordChange]);

  const deleteLayer = useCallback((id) => {
    if (!id || id === ARTBOARD_ID) return;
    const layer = projectRef.current.layers.find((l) => l.id === id);
    pushHistory();
    setProject((p) => {
      const animations = p.animations.map((a) => { if (!a.tracks[id]) return a; const tracks = { ...a.tracks }; delete tracks[id]; return { ...a, tracks }; });
      const layers = p.layers.filter((l) => l.id !== id).map((l) => {
        let n = l;
        if (n.parentId === id) n = { ...n, parentId: null };
        if (n.ik && (n.ik.lowerId === id || n.ik.targetId === id)) n = { ...n, ik: null };
        return n;
      });
      return { ...p, layers, animations };
    });
    setSelectedId(null);
    recordChange(`Deleted layer "${layer?.name || id}"`);
    log(`Deleted layer "${layer?.name || id}"`, 'warn');
    notify(`Deleted ${layer?.name || 'layer'}`);
  }, [pushHistory, recordChange, log, notify]);

  const duplicateLayer = useCallback((id) => {
    const layer = projectRef.current.layers.find((l) => l.id === id);
    if (!layer) return;
    const copy = layer.type === 'bone'
      ? { ...layer, id: uid('bone'), name: `${layer.name} copy`, y: layer.y + 36, ik: null }
      : { ...layer, id: uid(layer.type), name: `${layer.name} copy`, x: layer.x + 18, y: layer.y + 18 };
    delete copy.meta;
    if (copy.bindings) copy.bindings = copy.bindings.map((b) => ({ ...b }));
    pushHistory();
    setProject((p) => ({ ...p, layers: [copy, ...p.layers] }));
    setSelectedId(copy.id);
    recordChange(`Duplicated layer "${layer.name}"`);
    notify('Layer duplicated');
  }, [pushHistory, recordChange, notify]);

  const updateProperty = useCallback((id, prop, value, { history = true, change = true } = {}) => {
    if (history) pushHistory();
    setProject((p) => setPropertyInProject(p, id, prop, value, clamp(playheadMsRef.current / (getAnim(p, animRef.current.id)?.duration || 3000), 0, 1), true, animRef.current.id));
    if (change) {
      const l = projectRef.current.layers.find((x) => x.id === id);
      recordChange(prop === 'name' ? `Renamed layer to "${value}"` : `Changed "${l?.name}" · ${prop} → ${value}`, `${id}:${prop}`);
    }
  }, [pushHistory, recordChange]);

  const reorderLayer = useCallback((id, dir) => {
    const p = projectRef.current; const idx = p.layers.findIndex((l) => l.id === id); const to = idx + dir;
    if (idx < 0 || to < 0 || to >= p.layers.length) return;
    pushHistory();
    setProject((pr) => { const layers = [...pr.layers]; const [item] = layers.splice(idx, 1); layers.splice(to, 0, item); return { ...pr, layers }; });
    recordChange(`Moved "${p.layers[idx].name}" ${dir < 0 ? 'forward' : 'backward'} in the layer order`);
  }, [pushHistory, recordChange]);

  /* ---------- keyframes ---------- */
  const toggleKey = useCallback((row) => {
    const layer = projectRef.current.layers.find((l) => l.id === selectedIdRef.current);
    if (!layer) { notify('Select a layer first'); return; }
    pushHistory();
    const a = animRef.current; const dur = a.duration; const t = clamp(playheadMsRef.current / dur, 0, 1);
    const existing = a.tracks[layer.id]?.[row.key] || [];
    const at = existing.some((k) => Math.abs(k.t - t) < 0.004);
    let nextKeys;
    if (at) nextKeys = removeKeyAt(existing, t);
    else {
      const f = getFrame(layer, filterTrack(a.tracks, layer.id), t);
      const value = row.key === 'scaleX' || row.key === 'scaleY' ? Number(f[row.key] ?? 1) : Number(f[row.key] ?? 0);
      const defEase = DEFAULT_INTERP.includes(projectRef.current.artboard.interpolation) ? projectRef.current.artboard.interpolation : 'easeInOut';
      nextKeys = upsertKey(existing, t, value, defEase);
    }
    setProject((p) => withLayerTrack(p, a.id, layer.id, row.key, nextKeys));
    recordChange(`${at ? 'Removed' : 'Added'} ${row.label} keyframe on "${layer.name}" at ${(t * dur / 1000).toFixed(2)}s`, `${layer.id}:${row.key}:toggle`);
  }, [pushHistory, notify, recordChange]);

  const removeKey = useCallback((prop, time) => {
    const layer = projectRef.current.layers.find((l) => l.id === selectedIdRef.current);
    if (!layer) return;
    const a = animRef.current; const existing = a.tracks[layer.id]?.[prop]; if (!existing) return;
    pushHistory();
    setProject((p) => withLayerTrack(p, a.id, layer.id, prop, removeKeyAt(existing, time)));
    recordChange(`Removed keyframe on "${layer.name}" · ${prop} at ${(time * a.duration / 1000).toFixed(2)}s`);
    notify('Keyframe removed');
  }, [pushHistory, notify, recordChange]);

  const moveKey = useCallback((prop, fromT, toT) => {
    const layer = projectRef.current.layers.find((l) => l.id === selectedIdRef.current);
    if (!layer) return;
    const a = animRef.current; const existing = a.tracks[layer.id]?.[prop]; if (!existing) return;
    setProject((p) => withLayerTrack(p, a.id, layer.id, prop, moveKeyTime(existing, fromT, toT)));
    recordChange(`Retimed keyframe on "${layer.name}" · ${prop} → ${(toT * a.duration / 1000).toFixed(2)}s`, `${layer.id}:${prop}:move`);
  }, [recordChange]);

  const setEase = useCallback((prop, time, easeId) => {
    const layer = projectRef.current.layers.find((l) => l.id === selectedIdRef.current);
    if (!layer) return;
    const a = animRef.current; const existing = a.tracks[layer.id]?.[prop]; if (!existing) return;
    pushHistory();
    setProject((p) => withLayerTrack(p, a.id, layer.id, prop, setKeyEase(existing, time, easeId)));
    recordChange(`Set ${prop} keyframe easing on "${layer.name}" to ${easeId}`);
  }, [pushHistory, recordChange]);

  /* ---------- animations ---------- */
  const selectAnimation = useCallback((id) => {
    if (smRunRef.current.active) return;
    const a = getAnim(projectRef.current, id); if (!a) return;
    setActiveAnimId(a.id); animRef.current = a;
    setPlayheadMs((ms) => Math.min(ms, a.duration)); playheadMsRef.current = Math.min(playheadMsRef.current, a.duration);
    setPlaying(false);
  }, []);

  const addAnimation = useCallback(() => {
    const p = projectRef.current; let n = p.animations.length + 1;
    let name = `Timeline ${n}`; while (p.animations.some((a) => a.name === name)) { n += 1; name = `Timeline ${n}`; }
    const a = createAnimation(name, 3000);
    pushHistory();
    setProject((pr) => ({ ...pr, animations: [...pr.animations, a] }));
    setActiveAnimId(a.id); animRef.current = a; setMode('animate'); setPlayheadMs(0);
    recordChange(`Added animation "${name}"`);
    notify(`Added ${name} — now a state in the machine`);
  }, [pushHistory, recordChange, notify]);

  const updateAnimation = useCallback((id, patch) => {
    pushHistory();
    setProject((p) => ({ ...p, animations: p.animations.map((a) => (a.id === id ? { ...a, ...patch } : a)) }));
    if (patch.name) recordChange(`Renamed animation to "${patch.name}"`);
    if (patch.duration) { recordChange(`Set animation duration to ${(patch.duration / 1000).toFixed(1)}s`); setPlayheadMs((ms) => Math.min(ms, patch.duration)); }
  }, [pushHistory, recordChange]);

  const deleteAnimation = useCallback((id) => {
    const p = projectRef.current;
    if (p.animations.length <= 1) { notify('A project needs at least one animation'); return; }
    const gone = p.animations.find((a) => a.id === id);
    pushHistory();
    setProject((pr) => ({
      ...pr,
      animations: pr.animations.filter((a) => a.id !== id),
      stateMachine: {
        ...pr.stateMachine,
        transitions: pr.stateMachine.transitions.filter((t) => t.from !== id && t.to !== id).map((t) => (t.from === 'entry' && t.to === id ? { ...t, to: '' } : t)),
      },
    }));
    // an Entry transition that pointed at the removed state is re-pointed at the first remaining animation
    setProject((pr) => {
      const first = pr.animations[0];
      if (!first) return pr;
      const transitions = pr.stateMachine.transitions.map((t) => (t.from === 'entry' && (t.to === id || !t.to)) ? { ...t, to: first.id } : t);
      const s = { ...pr.stateMachine, transitions };
      const still = pr.animations.some((a) => a.id === activeAnimId);
      if (!still) { setActiveAnimId(first.id); animRef.current = first; }
      return { ...pr, stateMachine: s };
    });
    setSmStateId((s) => (s === id ? null : s));
    setPlayheadMs(0);
    recordChange(`Deleted animation "${gone?.name || id}"`);
  }, [pushHistory, recordChange, notify, activeAnimId]);

  /* ---------- state machine config ---------- */
  const smName = (p, id) => (id === 'entry' ? 'Entry' : id === 'any' ? 'Any State' : id === 'exit' ? 'Exit' : (p.animations.find((a) => a.id === id)?.name || 'missing'));

  const addTransition = useCallback(({ from, to, condition, inputId }) => {
    const p = projectRef.current; const sm = p.stateMachine;
    if (from === to) { notify('A transition needs two different states'); return; }
    if ((condition === 'bool' || condition === 'trigger') && !(sm.inputs || []).some((i) => i.id === inputId)) { notify('Add a matching input first'); return; }
    pushHistory();
    setProject((pr) => ({ ...pr, stateMachine: { ...pr.stateMachine, transitions: [...pr.stateMachine.transitions, { id: uid('tr'), from, to, condition, inputId: inputId || null }] } }));
    recordChange(`State machine: ${smName(p, from)} → ${smName(p, to)} (${conditionLabel(sm, { condition, inputId })})`);
    notify(`Transition ${smName(p, from)} → ${smName(p, to)} added`);
  }, [pushHistory, recordChange, notify]);

  const removeTransition = useCallback((id) => {
    const p = projectRef.current; const tr = p.stateMachine.transitions.find((t) => t.id === id);
    pushHistory();
    setProject((pr) => ({ ...pr, stateMachine: { ...pr.stateMachine, transitions: pr.stateMachine.transitions.filter((t) => t.id !== id) } }));
    if (tr) recordChange(`State machine: removed ${smName(p, tr.from)} → ${smName(p, tr.to)}`);
  }, [pushHistory, recordChange]);

  const addInput = useCallback((type) => {
    const p = projectRef.current; const sm = p.stateMachine; const n = (sm.inputs || []).filter((i) => i.type === type).length + 1;
    const used = new Set((sm.inputs || []).map((i) => i.name));
    let name = type === 'boolean' ? `isFlag${n}` : `trigger${n}`; let k = n; while (used.has(name)) { k += 1; name = type === 'boolean' ? `isFlag${k}` : `trigger${k}`; }
    pushHistory();
    setProject((pr) => ({ ...pr, stateMachine: { ...pr.stateMachine, inputs: [...pr.stateMachine.inputs, { id: uid('inp'), name, type, value: false }] } }));
    recordChange(`State machine: added ${type} input "${name}"`);
  }, [pushHistory, recordChange]);

  const removeInput = useCallback((id) => {
    const p = projectRef.current; const inp = p.stateMachine.inputs.find((i) => i.id === id);
    pushHistory();
    setProject((pr) => ({ ...pr, stateMachine: { ...pr.stateMachine, inputs: pr.stateMachine.inputs.filter((i) => i.id !== id), transitions: pr.stateMachine.transitions.filter((t) => t.inputId !== id) } }));
    if (inp) recordChange(`State machine: removed input "${inp.name}" and its transitions`);
  }, [pushHistory, recordChange]);

  const toggleInput = useCallback((id) => {
    const p = projectRef.current; const inp = p.stateMachine.inputs.find((i) => i.id === id); if (!inp) return;
    pushHistory();
    setProject((pr) => ({ ...pr, stateMachine: { ...pr.stateMachine, inputs: pr.stateMachine.inputs.map((i) => (i.id === id ? { ...i, value: !i.value } : i)) } }));
    recordChange(`State machine: ${inp.name} = ${!inp.value}`);
  }, [pushHistory, recordChange]);

  const fireTrigger = useCallback((id) => {
    const p = projectRef.current; const inp = p.stateMachine.inputs.find((i) => i.id === id); if (!inp) return;
    pushHistory();
    setProject((pr) => ({ ...pr, stateMachine: { ...pr.stateMachine, inputs: pr.stateMachine.inputs.map((i) => (i.id === id ? { ...i, value: true } : i)) } }));
    log(`Trigger "${inp.name}" fired${smRunRef.current.active ? '' : ' (state machine is stopped — press Play to run it)'}`);
    if (!smRunRef.current.active) notify('Trigger set — press Play to run the state machine');
  }, [pushHistory, log, notify]);

  const startSM = useCallback(() => {
    const p = projectRef.current; const sm = p.stateMachine;
    const entry = (sm.transitions || []).find((t) => t.from === 'entry');
    if (!entry || !p.animations.some((a) => a.id === entry.to)) { notify('No Entry transition — add one in the state machine first'); log('State machine: Entry has no valid transition', 'warn'); return; }
    const run = smRunRef.current; run.active = true; run.state = 'start'; run.time = 0; run.done = false; run.pointerDown = false; run.fired = new Set(); run.trace = [];
    setSmActive(true); setSmStateId(null); setSmTrace([]); setMode('design'); setPlaying(true);
    log('State machine started from Entry');
  }, [log, notify]);

  const stopSM = useCallback(() => {
    const run = smRunRef.current; run.active = false; run.state = 'start'; run.time = 0; run.done = false; run.pointerDown = false;
    setSmActive(false); setSmStateId(null); setPlaying(false); playheadMsRef.current = 0; setPlayheadMs(0);
  }, []);

  /* ---------- rigging ---------- */
  const addBone = useCallback((parentBoneId = null) => {
    const p = projectRef.current; const ab = p.artboard;
    const parent = parentBoneId ? p.layers.find((l) => l.id === parentBoneId) : null;
    const count = p.layers.filter((l) => l.type === 'bone').length + 1;
    const bone = parent
      ? createBone(parent.w / 2 + 46, 0, 92, 0, { parentId: parent.id, name: `Bone ${count}` })
      : createBone(ab.width / 2, ab.height / 2 + 24, 104, 0, { name: `Bone ${count}` });
    pushHistory();
    setProject((pr) => ({ ...pr, layers: [bone, ...pr.layers] }));
    setSelectedId(bone.id); setTool('select'); setLeftTab('hierarchy');
    recordChange(parent ? `Added child bone "${bone.name}" under "${parent.name}"` : `Added bone "${bone.name}"`);
    log(`Added bone "${bone.name}"${parent ? ` parented to "${parent.name}" (pivot at the parent's tip)` : ''}`);
    return bone;
  }, [pushHistory, recordChange, log]);

  const setParent = useCallback((layerId, parentId) => {
    const p = projectRef.current; const a = animRef.current;
    const layer = p.layers.find((l) => l.id === layerId); if (!layer) return;
    if (parentId && isAncestor(p, layerId, parentId)) { notify('A layer cannot be parented to its own descendant'); return; }
    const t = clamp(playheadMsRef.current / a.duration, 0, 1);
    const { world } = computeRig(p, a, t);
    pushHistory();
    setProject((pr) => {
      const w0 = world.get(layerId); const pw = parentId ? world.get(parentId) : null;
      const patch = { parentId: parentId || null };
      if (w0 && pw) {
        // keep the layer exactly where it is on screen: express its world position in the new parent's local space
        const dx = w0.x - pw.x; const dy = w0.y - pw.y; const r = -(pw.rot * Math.PI) / 180;
        patch.x = +((dx * Math.cos(r) - dy * Math.sin(r)) / (pw.sx || 1)).toFixed(2);
        patch.y = +((dx * Math.sin(r) + dy * Math.cos(r)) / (pw.sy || 1)).toFixed(2);
        patch.rotation = +(w0.rot - pw.rot).toFixed(2);
      } else if (w0) { patch.x = +w0.x.toFixed(2); patch.y = +w0.y.toFixed(2); patch.rotation = +w0.rot.toFixed(2); }
      return { ...pr, layers: pr.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l)) };
    });
    const parent = parentId ? p.layers.find((l) => l.id === parentId) : null;
    recordChange(`Parented "${layer.name}" to ${parent ? `"${parent.name}"` : 'artboard'}`);
    log(`"${layer.name}" parent → ${parent ? `"${parent.name}"` : 'artboard'}`);
  }, [pushHistory, recordChange, log, notify]);

  const setBoneIK = useCallback((upperId, lowerId, targetId, bend = 1) => {
    const p = projectRef.current; const upper = p.layers.find((l) => l.id === upperId); if (!upper) return;
    pushHistory();
    setProject((pr) => ({ ...pr, layers: pr.layers.map((l) => (l.id === upperId ? { ...l, ik: targetId ? { lowerId, targetId, bend } : null } : l)) }));
    const nm = (id) => p.layers.find((l) => l.id === id)?.name || id;
    recordChange(targetId ? `IK: "${upper.name}" + "${nm(lowerId)}" now aim at "${nm(targetId)}"` : `IK removed from "${upper.name}"`);
  }, [pushHistory, recordChange]);

  /* ---------- data binding ---------- */
  const addVm = useCallback(() => {
    const p = projectRef.current; const n = p.viewModels.length + 1;
    const vm = { id: uid('vm'), name: `ViewModel ${n}`, props: [{ id: uid('prop'), name: 'progress', type: 'number', value: 50 }, { id: uid('prop'), name: 'visible', type: 'boolean', value: true }, { id: uid('prop'), name: 'label', type: 'string', value: 'Hello' }] };
    pushHistory();
    setProject((pr) => ({ ...pr, viewModels: [...pr.viewModels, vm] }));
    recordChange(`Added view model "${vm.name}" (progress, visible, label)`);
  }, [pushHistory, recordChange]);

  const removeVm = useCallback((vmId) => {
    const p = projectRef.current; const vm = p.viewModels.find((v) => v.id === vmId); if (!vm) return;
    pushHistory();
    setProject((pr) => ({
      ...pr,
      viewModels: pr.viewModels.filter((v) => v.id !== vmId),
      layers: pr.layers.map((l) => (l.bindings?.some((b) => b.vmId === vmId) ? { ...l, bindings: l.bindings.filter((b) => b.vmId !== vmId) } : l)),
    }));
    recordChange(`Removed view model "${vm.name}" and its bindings`);
  }, [pushHistory, recordChange]);

  const addVmProp = useCallback((vmId) => {
    const p = projectRef.current; const vm = p.viewModels.find((v) => v.id === vmId); if (!vm) return;
    const used = new Set(vm.props.map((x) => x.name)); let n = vm.props.length + 1; let name = `value${n}`; while (used.has(name)) { n += 1; name = `value${n}`; }
    pushHistory();
    setProject((pr) => ({ ...pr, viewModels: pr.viewModels.map((v) => (v.id === vmId ? { ...v, props: [...v.props, { id: uid('prop'), name, type: 'number', value: 50 }] } : v)) }));
    recordChange(`Added property "${name}" to "${vm.name}"`);
  }, [pushHistory, recordChange]);

  const removeVmProp = useCallback((vmId, propId) => {
    const p = projectRef.current; const vm = p.viewModels.find((v) => v.id === vmId); const pr0 = vm?.props.find((x) => x.id === propId); if (!vm || !pr0) return;
    pushHistory();
    setProject((pr) => ({
      ...pr,
      viewModels: pr.viewModels.map((v) => (v.id === vmId ? { ...v, props: v.props.filter((x) => x.id !== propId) } : v)),
      layers: pr.layers.map((l) => (l.bindings?.some((b) => b.propId === propId) ? { ...l, bindings: l.bindings.filter((b) => b.propId !== propId) } : l)),
    }));
    recordChange(`Removed property "${pr0.name}" from "${vm.name}"`);
  }, [pushHistory, recordChange]);

  const setVmProp = useCallback((vmId, propId, patch) => {
    const p = projectRef.current; const f = findVmProp(p, vmId, propId); if (!f) return;
    pushHistory();
    setProject((pr) => ({ ...pr, viewModels: pr.viewModels.map((v) => (v.id === vmId ? { ...v, props: v.props.map((x) => (x.id === propId ? { ...x, ...patch } : x)) } : v)) }));
    recordChange(`${f.vm.name}.${patch.name ?? f.prop.name} = ${patch.value !== undefined ? patch.value : f.prop.value}`, `vm:${propId}`);
  }, [pushHistory, recordChange]);

  const addBinding = useCallback((layerId, prop, vmId, propId) => {
    const p = projectRef.current; const layer = p.layers.find((l) => l.id === layerId); const f = findVmProp(p, vmId, propId);
    if (!layer || !f) { notify('Pick a layer and a view-model property'); return; }
    if (!bindingCompatible({ prop }, f.prop)) { notify(`${f.vm.name}.${f.prop.name} (${f.prop.type}) cannot drive ${prop}`); return; }
    pushHistory();
    setProject((pr) => ({ ...pr, layers: pr.layers.map((l) => (l.id === layerId ? { ...l, bindings: [...(l.bindings || []).filter((b) => b.prop !== prop), { prop, vmId, propId }] } : l)) }));
    recordChange(`Bound "${layer.name}" ${prop} ← ${f.vm.name}.${f.prop.name}`);
    notify(`Bound ${prop} ← ${f.vm.name}.${f.prop.name}`);
  }, [pushHistory, recordChange, notify]);

  const removeBinding = useCallback((layerId, prop) => {
    const p = projectRef.current; const layer = p.layers.find((l) => l.id === layerId); if (!layer) return;
    pushHistory();
    setProject((pr) => ({ ...pr, layers: pr.layers.map((l) => (l.id === layerId ? { ...l, bindings: (l.bindings || []).filter((b) => b.prop !== prop) } : l)) }));
    recordChange(`Unbound ${prop} on "${layer.name}"`);
  }, [pushHistory, recordChange]);

  /* ---------- audio ---------- */
  const handleAudioFile = async (file) => {
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) throw new Error('Web Audio is not available in this browser');
      const buffer = await new Promise((resolve, reject) => {
        const ctx = new Ctx();
        file.arrayBuffer().then((ab) => ctx.decodeAudioData(ab.slice(0), (b) => { resolve(b); try { ctx.close(); } catch { /* ignore */ } }, () => { reject(new Error('Could not decode that audio file')); try { ctx.close(); } catch { /* ignore */ } })).catch(reject);
      });
      const data = buffer.getChannelData(0); const buckets = 72; const peaks = [];
      for (let i = 0; i < buckets; i += 1) {
        const s = Math.floor((i / buckets) * data.length); const e2 = Math.max(s + 1, Math.floor(((i + 1) / buckets) * data.length)); const step = Math.max(1, Math.floor((e2 - s) / 300));
        let m = 0;
        for (let j = s; j < e2; j += step) m = Math.max(m, Math.abs(data[j]));
        peaks.push(Math.max(0.03, Math.min(1, m)));
      }
      const audio = { name: file.name, dataUrl, duration: Math.round(buffer.duration * 1000), peaks };
      pushHistory();
      setProject((p) => ({ ...p, audio, audioEvents: [] }));
      recordChange(`Imported audio "${file.name}" (${buffer.duration.toFixed(2)}s, ${buffer.numberOfChannels} ch)`);
      log(`Audio "${file.name}" decoded · ${buffer.duration.toFixed(2)}s · ${buffer.numberOfChannels} channel(s) · ${peaks.length} peaks`);
      notify(`Audio "${file.name}" attached · waveform decoded`);
    } catch (err) { log(`Audio import failed: ${err.message}`, 'error'); notify(err.message || 'Could not read that audio file'); }
  };

  const addAudioEvent = useCallback(() => {
    const p = projectRef.current; if (!p.audio) { notify('Import an audio file first'); return; }
    const t = clamp(playheadMsRef.current / animRef.current.duration, 0, 1);
    const ev = { id: uid('ev'), name: `Event ${p.audioEvents.length + 1}`, t: +t.toFixed(4) };
    pushHistory();
    setProject((pr) => ({ ...pr, audioEvents: [...pr.audioEvents, ev].sort((a, b) => a.t - b.t) }));
    recordChange(`Added audio event "${ev.name}" at ${(t * animRef.current.duration / 1000).toFixed(2)}s`);
    log(`Audio event "${ev.name}" placed at ${(t * animRef.current.duration / 1000).toFixed(2)}s`);
    notify(`${ev.name} added at ${(t * animRef.current.duration / 1000).toFixed(2)}s`);
  }, [pushHistory, recordChange, log, notify]);

  const removeAudioEvent = useCallback((id) => {
    const ev = projectRef.current.audioEvents.find((e) => e.id === id);
    pushHistory();
    setProject((pr) => ({ ...pr, audioEvents: pr.audioEvents.filter((e) => e.id !== id) }));
    if (ev) recordChange(`Removed audio event "${ev.name}"`);
  }, [pushHistory, recordChange]);

  /* ---------- document: save / open / new / publish ---------- */
  const newFile = useCallback(() => {
    const fresh = createInitialProject();
    historyRef.current = []; futureRef.current = []; setHistoryVersion((v) => v + 1);
    const run = smRunRef.current; run.active = false; run.state = 'start'; run.time = 0; run.done = false;
    if (audioElRef.current) audioElRef.current.pause();
    setProject(fresh); setActiveAnimId(fresh.animations[0].id); animRef.current = fresh.animations[0];
    setSelectedId(null); setPlaying(false); playheadMsRef.current = 0; setPlayheadMs(0);
    setSmActive(false); setSmStateId(null); setSmTrace([]);
    setGenerated(false); setAgentResult(null); setAgentImage(null); setAgentBusy(false); agentLayerIdRef.current = null;
    setLeftTab('hierarchy'); setMode('design'); setTool('select'); setDraft(null); setChanges([]); setTestResults(null); setModal(null); setExportTab('json'); setPublishedLink('');
    setDocSlug('untitled'); docSlugRef.current = 'untitled'; savedJsonRef.current = JSON.stringify(fresh); setSavedAt(null);
    log('New blank file created');
  }, [log]);

  const saveDoc = useCallback(({ silent = false } = {}) => {
    const p = projectRef.current; const slug = slugify(p.name || 'untitled');
    const files = readLS(LS_FILES, {});
    files[slug] = { slug, name: p.name || 'Untitled', updatedAt: Date.now(), activeAnimId: animRef.current.id, project: p };
    const ok = writeLS(LS_FILES, files) && writeLS(LS_AUTOSAVE, { project: p, activeAnimId: animRef.current.id, slug, at: Date.now() });
    setDocSlug(slug); docSlugRef.current = slug;
    if (!ok) { notify('Browser storage is full — use Export to download the project'); log('Save failed: browser storage is full', 'error'); return false; }
    savedJsonRef.current = JSON.stringify(p); setUnsaved(false); setSavedAt(Date.now()); setStorageNote('');
    if (!silent) notify(`Saved "${p.name}" in this browser`); log(`Saved "${p.name}" → local file "${slug}" · ${p.layers.length} layers · ${getTrackCount(animRef.current)} keys`);
    return true;
  }, [log, notify]);

  /** Replace the whole document (local file, remote project URL). Resets history, playback and panels. */
  const loadDocument = useCallback((p, { slug, savedAt: at = null, animId = null, logMessage, notifyMessage } = {}) => {
    historyRef.current = []; futureRef.current = []; setHistoryVersion((v) => v + 1);
    const run = smRunRef.current; run.active = false; run.state = 'start'; run.time = 0; run.done = false;
    if (audioElRef.current) audioElRef.current.pause();
    const first = p.animations.find((a) => a.id === animId) || p.animations[0];
    setProject(p); setActiveAnimId(first.id); animRef.current = first; setSelectedId(null); setPlaying(false); playheadMsRef.current = 0; setPlayheadMs(0);
    setSmActive(false); setSmStateId(null); setSmTrace([]);
    setDocSlug(slug); docSlugRef.current = slug; savedJsonRef.current = JSON.stringify(p); setUnsaved(false); setSavedAt(at);
    setChanges([]); setTestResults(null); setModal(null); setPublishedLink('');
    setGenerated(false); setAgentResult(null); setAgentImage(null); agentLayerIdRef.current = null;
    if (logMessage) log(logMessage);
    if (notifyMessage) notify(notifyMessage);
  }, [log, notify]);

  const openFile = useCallback((slug) => {
    const rec = readLS(LS_FILES, {})[slug];
    if (!rec?.project) { notify('That file is no longer in this browser'); return; }
    const p = normalizeProject(rec.project);
    loadDocument(p, { slug, savedAt: rec.updatedAt || null, animId: rec.activeAnimId, logMessage: `Opened "${p.name}" from local file "${slug}" · ${p.layers.length} layers · ${p.animations.length} animations`, notifyMessage: `Opened "${p.name}"` });
  }, [loadDocument, notify]);

  // ?project=<url> — open a project baked at a URL (e.g. /demo/dipanjan-reel.json), the same shape as project.json export
  useEffect(() => {
    const url = params.get('project');
    if (!url) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        const p = normalizeProject(data.project || data);
        loadDocument(p, { slug: slugify(p.name || 'project'), savedAt: null, logMessage: `Opened "${p.name}" from project URL ${url} · ${p.layers.length} layers · ${p.animations.length} animations`, notifyMessage: `Opened "${p.name}"` });
      } catch (err) {
        if (!cancelled) { log(`Could not open project from ${url}: ${err.message}`, 'error'); notify(`Could not open ${url}`); }
      }
    })();
    return () => { cancelled = true; };
  }, [params, loadDocument, log, notify]);

  const openFilesModal = useCallback(() => {
    setFilesList(Object.values(readLS(LS_FILES, {})).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
    setModal('files');
  }, []);

  const deleteSavedFile = useCallback((slug) => {
    const files = readLS(LS_FILES, {}); delete files[slug]; writeLS(LS_FILES, files);
    setFilesList(Object.values(files).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
    log(`Deleted local file "${slug}"`);
  }, [log]);

  // Snapshot links carry the whole document in the query string. Most static servers (Node's http server caps the
  // request line at 16 KB, nginx/Apache at 8 KB) reject anything longer, so oversized documents fall back to a link
  // to the copy saved in this browser — Export -> player.html is the portable path for those.
  const SNAPSHOT_URL_LIMIT = 7500;
  const buildSnapshotLink = (p) => {
    try {
      const encoded = encodeShare(p);
      const url = `${window.location.origin}/editor?share=${encoded}`;
      return url.length <= SNAPSHOT_URL_LIMIT ? url : null;
    } catch { return null; }
  };

  const publishDoc = useCallback(async () => {
    const p = projectRef.current; const slug = slugify(p.name || 'untitled');
    const files = readLS(LS_FILES, {});
    files[slug] = { slug, name: p.name || 'Untitled', updatedAt: Date.now(), activeAnimId: animRef.current.id, project: p };
    const saved = writeLS(LS_FILES, files);
    const snapshot = buildSnapshotLink(p);
    const link = snapshot || `${window.location.origin}/editor?file=${slug}`;
    savedJsonRef.current = JSON.stringify(p); setUnsaved(false); setSavedAt(Date.now());
    setPublishedLink(link);
    let copied = false;
    try { await navigator.clipboard.writeText(link); copied = true; } catch { /* clipboard blocked: the link stays visible in the modal */ }
    log(`Published "${p.name}" → ${snapshot ? 'self-contained snapshot link' : 'local file link'} (${link.length} chars, copied: ${copied})`);
    if (!saved && !snapshot) notify('Storage is full and the project is too large for a snapshot link — use Export');
    else notify(copied ? `Published "${p.name}" · link copied` : `Published "${p.name}" · copy the link from the dialog`);
  }, [log, notify]);

  const copyText = async (text, msg) => {
    try { await navigator.clipboard.writeText(text); } catch { try { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); } catch { /* ignore */ } }
    notify(msg);
  };

  const download = (name, text, mime = 'text/plain') => {
    const blob = new Blob([text], { type: mime }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    log(`Downloaded ${name} (${text.length.toLocaleString()} chars)`);
  };

  /* ---------- console ---------- */
  const runConsole = useCallback((code) => {
    const src = String(code || '').trim(); if (!src) return;
    log(`› ${src}`, 'input');
    const p = projectRef.current;
    const findLayer = (target) => p.layers.find((l) => l.name === target || l.id === target);
    const api = {
      get layers() { return projectRef.current.layers.map((l) => ({ id: l.id, name: l.name, type: l.type, x: +l.x.toFixed(1), y: +l.y.toFixed(1), w: Math.round(l.w), h: Math.round(l.h), rotation: +(l.rotation || 0).toFixed(1), parent: l.parentId || null })); },
      get anim() { const a = animRef.current; return { id: a.id, name: a.name, duration: a.duration, keyframes: getTrackCount(a) }; },
      get animations() { return projectRef.current.animations.map((a) => `${a.name} · ${getTrackCount(a)} keys · ${a.duration}ms`); },
      get viewModels() { return projectRef.current.viewModels.map((v) => ({ name: v.name, props: Object.fromEntries(v.props.map((x) => [x.name, x.value])) })); },
      get stateMachine() { const sm = projectRef.current.stateMachine; return { inputs: sm.inputs.map((i) => `${i.name}=${i.value}`), transitions: sm.transitions.map((t) => `${t.from} → ${t.to} (${t.condition})`) }; },
      get audio() { const a = projectRef.current.audio; return a ? { name: a.name, duration: a.duration, events: projectRef.current.audioEvents.map((e) => `${e.name}@${e.t.toFixed(2)}`) } : null; },
      layer(target) { return findLayer(target) || null; },
      add(kind = 'rect', name) {
        const ab = projectRef.current.artboard; const w = kind === 'star' ? 120 : 140; const h = kind === 'star' ? 120 : 110;
        const layer = createShape(kind, ab.width / 2, ab.height / 2, w, h, kind === 'star' ? '#a5ff2a' : kind === 'ellipse' ? '#2c96ff' : '#ff6a1a', name ? { name } : {});
        addLayer(layer); return `added ${layer.name}`;
      },
      move(target, x, y) {
        const l = findLayer(target); if (!l) return `no layer named "${target}"`;
        pushHistory();
        setProject((pr) => transformLayerInProject(pr, l.id, clamp(playheadMsRef.current / animRef.current.duration, 0, 1), { x: Number(x), y: Number(y) }, animRef.current.id));
        recordChange(`Console: moved "${l.name}" to ${x}, ${y}`, `${l.id}:move`);
        return `${l.name} → (${x}, ${y})`;
      },
      set(target, prop, value) {
        const l = findLayer(target); if (!l) return `no layer named "${target}"`;
        const num = ['x', 'y', 'w', 'h', 'rotation', 'opacity', 'fontSize', 'radius', 'strokeWidth'].includes(prop);
        updateProperty(l.id, prop, num ? Number(value) : value);
        return `${l.name}.${prop} = ${value}`;
      },
      parent(child, parentName) {
        const c = findLayer(child); if (!c) return `no layer named "${child}"`;
        const par = parentName ? findLayer(parentName) : null;
        if (parentName && !par) return `no layer named "${parentName}"`;
        setParent(c.id, par ? par.id : null); return `${c.name} → parent ${par ? par.name : 'artboard'}`;
      },
      bone(name) { const b = addBone(); if (name) updateProperty(b.id, 'name', name, { history: false, change: false }); return `added ${name || b.name}`; },
      /** Slice a sheet: duplicate an image layer and show only a source rectangle (x, y, w, h in image pixels). */
      crop(target, x, y, w, h, name) {
        const l = findLayer(target); if (!l) return `no layer named "${target}"`;
        if (l.type !== 'image') return `"${l.name}" is not an image layer`;
        const pr = projectRef.current; const assets = { ...(pr.assets || {}) };
        let key = l.imageFrom || Object.keys(assets).find((k) => assets[k].dataUrl === l.imageData) || null;
        const fresh = key ? null : { name: l.name, dataUrl: l.imageData, width: 0, height: 0 };
        if (!key) { key = uid('img'); assets[key] = fresh; }
        const copy = { ...l, id: uid('image'), name: name || `${l.name} crop`, x: Number(x) + Number(w) / 2, y: Number(y) + Number(h) / 2, w: Number(w), h: Number(h), crop: { x: Number(x), y: Number(y), w: Number(w), h: Number(h) }, radius: 0, imageFrom: key };
        delete copy.meta; delete copy.imageData;
        pushHistory();
        // the bitmap lives once in project.assets; every slice references it by imageFrom
        setProject((p) => ({ ...p, assets: { ...(p.assets || {}), ...(fresh ? { [key]: fresh } : {}) }, layers: [copy, ...p.layers] }));
        setSelectedId(copy.id);
        recordChange(`Console: sliced "${copy.name}" from "${l.name}" at ${x},${y} ${w}×${h}`);
        return `cropped "${l.name}" → "${copy.name}" ${w}×${h} at (${x}, ${y})`;
      },
      key(prop = 'rotation', value, ms) {
        const l = projectRef.current.layers.find((x) => x.id === selectedIdRef.current); if (!l) return 'select a layer first';
        const a = animRef.current; const t = clamp(ms === undefined ? playheadMsRef.current / a.duration : ms / a.duration, 0, 1); const v = value === undefined ? Number(getFrame(l, filterTrack(a.tracks, l.id), t)[prop] ?? 0) : Number(value);
        pushHistory(); setProject((pr) => withLayerTrack(pr, a.id, l.id, prop, upsertKey(a.tracks[l.id]?.[prop] || [], t, v, 'easeInOut')));
        recordChange(`Console: keyed "${l.name}" ${prop}=${v} at ${(t * a.duration / 1000).toFixed(2)}s`, `${l.id}:${prop}:toggle`);
        return `${l.name}.${prop} key @ ${(t * a.duration / 1000).toFixed(2)}s = ${v}`;
      },
      state(name) { const a = projectRef.current.animations.find((x) => x.name === name || x.id === name); if (!a) return `no animation named "${name}"`; selectAnimation(a.id); return `active animation → ${a.name}`; },
      play() { setPlaying(true); return 'playing'; },
      pause() { setPlaying(false); return 'paused'; },
      seek(ms) { seek(Number(ms)); return `playhead → ${ms}ms`; },
      save() { return saveDoc() ? 'saved' : 'save failed'; },
      help() { return ['api.layers', 'api.anim', 'api.animations', 'api.viewModels', 'api.stateMachine', 'api.audio', 'api.layer("Rectangle")', 'api.add("star", "My Star")', 'api.move("Rectangle", 200, 120)', 'api.set("Rectangle", "opacity", 0.5)', 'api.parent("Rectangle", "Bone 1")', 'api.bone("Arm")', 'api.crop("Sheet", 100, 60, 140, 350, "Front view")  // slice a source region into a new image layer', 'api.key("rotation", 45, 1000)  // keys the selected layer', 'api.state("Timeline 1")', 'api.play() · api.pause() · api.seek(1200)', 'api.save()']; },
    };
    try {
      let fn;
      try { fn = new Function('api', `"use strict"; return (${src});`); } catch { fn = new Function('api', `"use strict"; ${src}`); }
      const result = fn(api);
      log(`← ${fmtConsoleValue(result)}`, 'result');
    } catch (err) { log(`✕ ${err.name}: ${err.message}`, 'error'); }
  }, [log, addLayer, pushHistory, recordChange, updateProperty, setParent, addBone, selectAnimation, seek, saveDoc]);

  /* ---------- preview checks ---------- */
  const runChecks = useCallback(() => {
    const p = projectRef.current; const list = validateProject(p);
    const errors = list.filter((i) => i.level === 'error');
    const s = checkTracksSample(p); const entry = simulateEntry(p);
    const bindIssues = list.filter((i) => i.code.startsWith('binding-'));
    const bindings = p.layers.reduce((n, l) => n + (l.bindings?.length || 0), 0);
    const rigCount = p.layers.filter((l) => l.type === 'bone').length; const ikCount = p.layers.filter((l) => l.ik && l.ik.lowerId).length;
    const sm = p.stateMachine; const trCount = (sm.transitions || []).length;
    const res = [
      { label: 'Artboard & layer geometry valid', ok: errors.length === 0, detail: errors.length ? errors[0].msg : `${p.artboard.width}×${p.artboard.height} artboard · ${p.layers.length} layers · ${rigCount} bone${rigCount === 1 ? '' : 's'}${ikCount ? ` · ${ikCount} IK chain${ikCount === 1 ? '' : 's'}` : ''}` },
      { label: 'Keyframe tracks sample cleanly at 60 fps', ok: s.bad === 0, detail: `${s.tracks} track${s.tracks === 1 ? '' : 's'} · ${s.samples} samples evaluated · ${s.bad} invalid` },
      { label: 'State machine starts from Entry', ok: entry.ok, detail: entry.ok ? `Entry → ${entry.name} · ${trCount} transition${trCount === 1 ? '' : 's'} · ${(sm.inputs || []).length} input${(sm.inputs || []).length === 1 ? '' : 's'}` : entry.reason },
      { label: 'Data bindings resolve', ok: bindIssues.length === 0, detail: bindIssues.length ? bindIssues[0].msg : `${bindings} binding${bindings === 1 ? '' : 's'} across ${p.viewModels.length} view model${p.viewModels.length === 1 ? '' : 's'}` },
    ];
    setTestResults(res);
    const passed = res.filter((r) => r.ok).length;
    log(`Preview checks: ${passed}/${res.length} passed`);
    notify(`${passed}/${res.length} checks passed`);
  }, [log, notify]);

  const selectIssue = useCallback((issue) => {
    if (issue.layerId && projectRef.current.layers.some((l) => l.id === issue.layerId)) { setSelectedId(issue.layerId); setTool('select'); log(`Selected "${projectRef.current.layers.find((l) => l.id === issue.layerId)?.name}" for ${issue.code}`); }
    else { setLeftTab(issue.code.startsWith('sm-') ? 'hierarchy' : 'animations'); log(`${issue.code}: ${issue.msg}`); }
  }, [log]);

  /* ---------- agent ---------- */
  const addDefaultShape = useCallback((kind, x, y, w = 140, h = 120) => {
    const palette = agentImage?.palette || [{ hex: '#ff6a1a' }, { hex: '#2c96ff' }, { hex: '#a5ff2a' }];
    const fill = kind === 'star' ? palette[2]?.hex || '#a5ff2a' : kind === 'ellipse' ? palette[1]?.hex || '#2c96ff' : palette[0]?.hex || '#ff6a1a';
    const ab = projectRef.current.artboard;
    const layer = createShape(kind, clamp(x, w / 2, ab.width - w / 2), clamp(y, h / 2, ab.height - h / 2), w, h, fill, { radius: kind === 'rect' ? 14 : 0 });
    addLayer(layer);
  }, [agentImage, addLayer]);

  const handleToolbarFile = async (file) => {
    try {
      const info = await fileToImageInfo(file);
      const ab = projectRef.current.artboard;
      const s = Math.min((ab.width * 0.55) / info.width, (ab.height * 0.68) / info.height, 1.5);
      const w = Math.max(80, info.width * s); const h = Math.max(80, info.height * s);
      const layer = createImage(ab.width / 2, ab.height / 2, w, h, info.dataUrl, info.name, { radius: 16 });
      addLayer(layer);
      setLeftTab('hierarchy');
      notify(`Image "${info.name}" placed on artboard`);
    } catch (err) { log(err.message, 'error'); notify(err.message); }
  };

  const handleAgentFile = async (file) => {
    try {
      const info = await fileToImageInfo(file);
      setAgentImage(info); setLeftTab('agent'); setPrompt('');
      log(`Agent analyzed "${info.name}" (${info.width}×${info.height}) · ${info.palette.length} palette colors`);
    } catch (err) { log(err.message, 'error'); notify(err.message); }
  };

  const handleSample = useCallback(async (auto = false) => {
    try {
      const info = await inspectImageSource('/assets/demo-mascot.svg', 'mascot.svg');
      setAgentImage(info); setLeftTab('agent');
      log(`Agent loaded sample "mascot.svg" (${info.width}×${info.height})`);
      if (auto) setPendingAuto(true);
    } catch (err) { log(err.message, 'error'); notify('Sample image failed to load'); }
  }, [log, notify]);

  const resetAgentAnimation = useCallback((removeImage = false) => {
    const p = projectRef.current;
    const generatedIds = new Set(p.layers.filter((l) => l.meta?.agent && (removeImage || l.type !== 'image')).map((l) => l.id));
    pushHistory();
    setProject((pr) => {
      const layers = pr.layers.filter((l) => !(l.meta?.agent && (removeImage || l.type !== 'image')));
      const animations = pr.animations.map((a) => {
        const tracks = { ...a.tracks };
        generatedIds.forEach((id) => delete tracks[id]);
        if (!removeImage && agentLayerIdRef.current && !layers.some((l) => l.id === agentLayerIdRef.current && l.type !== 'image')) delete tracks[agentLayerIdRef.current];
        return { ...a, tracks };
      });
      return { ...pr, layers, animations };
    });
    setGenerated(false); setAgentResult(null); setAiTargets({}); setPlaying(false); playheadMsRef.current = 0; setPlayheadMs(0);
    if (removeImage) { agentLayerIdRef.current = null; setAgentImage(null); }
    setSelectedId((id) => (id && generatedIds.has(id) ? null : id));
    recordChange(removeImage ? 'Agent: removed generated motion rig and image' : 'Agent: cleared generated motion rig');
  }, [pushHistory, recordChange]);

  const runAgent = useCallback(async () => {
    if (!agentImage || agentBusy) return;
    const effective = pickPreset(prompt, preset);
    setPreset(effective);
    setAgentBusy(true); setGenerated(false); setAgentResult(null); setPlaying(false); setStatusPanel(null);
    setLeftTab('agent');
    const targetAnimId = animRef.current.id;
    const stepTimers = [1, 2, 3, 4].map((s) => window.setTimeout(() => setAgentStep(s), s * 340));
    await sleep(1450);
    stepTimers.forEach(clearTimeout);
    try {
      const base = projectRef.current;
      const ab = base.artboard;
      const targetAnim = getAnim(base, targetAnimId) || base.animations[0];
      let layers = [...base.layers];
      let imageLayer = agentLayerIdRef.current ? layers.find((l) => l.id === agentLayerIdRef.current && l.type === 'image') : null;
      if (imageLayer) {
        layers = layers.filter((l) => !(l.meta?.agent && l.type !== 'image'));
        if (imageLayer.imageData !== agentImage.dataUrl) {
          const s = Math.min((ab.width * 0.54) / agentImage.width, (ab.height * 0.66) / agentImage.height, 1.6);
          const w = Math.max(80, agentImage.width * s); const h = Math.max(80, agentImage.height * s);
          imageLayer = { ...imageLayer, imageData: agentImage.dataUrl, name: agentImage.name, w, h, x: ab.width / 2, y: ab.height / 2, meta: { ...(imageLayer.meta || {}), preset: effective } };
          layers = layers.map((l) => (l.id === imageLayer.id ? imageLayer : l));
        }
      } else {
        layers = layers.filter((l) => !l.meta?.agent);
        const s = Math.min((ab.width * 0.54) / agentImage.width, (ab.height * 0.66) / agentImage.height, 1.6);
        const w = Math.max(80, agentImage.width * s); const h = Math.max(80, agentImage.height * s);
        imageLayer = createImage(ab.width / 2, ab.height / 2, w, h, agentImage.dataUrl, agentImage.name, { radius: 22, meta: { agent: true, generated: true, preset: effective } });
        layers = [imageLayer, ...layers];
        agentLayerIdRef.current = imageLayer.id;
      }
      const result = generateAgentAnimation({ image: agentImage, preset: effective, intensity, duration: agentDuration, imageLayerId: imageLayer.id, targetId: imageLayer, palette: agentImage.palette });
      const topFx = []; const bottomFx = [];
      result.layers.forEach((entry) => {
        const fxLayer = { ...entry.layer, meta: { ...(entry.layer.meta || {}), agent: true, preset: effective, tracks: entry.tracks, base: { x: entry.layer.x, y: entry.layer.y, w: entry.layer.w, h: entry.layer.h, opacity: entry.layer.opacity ?? 1, fill: entry.layer.fill, name: entry.layer.name, shapeKind: entry.layer.shapeKind || 'spark' } } };
        if (entry.order === 'top') topFx.unshift(fxLayer); else bottomFx.push(fxLayer);
      });
      const imgIdx = layers.findIndex((l) => l.id === imageLayer.id);
      const nextLayers = [...layers.slice(0, imgIdx + 1), ...topFx, ...layers.slice(imgIdx + 1), ...bottomFx];
      const tracks = { [imageLayer.id]: result.imageTracks };
      bottomFx.concat(topFx).forEach((l) => { tracks[l.id] = l.meta.tracks; });
      const targets = { [imageLayer.id]: { x: imageLayer.x, y: imageLayer.y, w: imageLayer.w, h: imageLayer.h, opacity: 1, fill: imageLayer.fill, name: imageLayer.name, tracks: result.imageTracks, order: 'image' } };
      bottomFx.concat(topFx).forEach((l) => { targets[l.id] = { ...l.meta.base, tracks: l.meta.tracks, order: l.meta.fxRole || 'fx' }; });
      pushHistory();
      setAiTargets(targets);
      setProject((p) => ({ ...p, layers: nextLayers, animations: p.animations.map((a) => (a.id === targetAnim.id ? { ...a, duration: result.duration, tracks } : a)) }));
      setAgentResult(result); setGenerated(true); setAgentBusy(false);
      playheadMsRef.current = 0; setPlayheadMs(0); setPlaying(true); setSelectedId(imageLayer.id); setMode('animate');
      if (leftTab !== 'agent') setLeftTab('agent');
      recordChange(`Agent generated "${effective}" motion rig · ${result.summary.keyframes} keyframes · ${result.summary.layers} layers`);
      log(`Agent generated "${effective}" motion in "${targetAnim.name}" · ${result.summary.keyframes} keyframes · ${result.summary.layers} layers · ${(result.duration / 1000).toFixed(1)}s`);
      notify(`Animation generated: ${effective} · ${result.summary.keyframes} keyframes`);
    } catch (err) {
      setAgentBusy(false);
      log(`Agent failed: ${err.message}`, 'error'); notify('Could not generate animation');
    }
  }, [agentImage, agentBusy, prompt, preset, intensity, agentDuration, pushHistory, leftTab, log, notify, recordChange]);

  /* ---------- auto-run sample (?agent=1&demo=1) ---------- */
  useEffect(() => {
    if (!initialDemo || demoStartedRef.current) return;
    demoStartedRef.current = true;
    setLeftTab('agent'); setMode('animate');
    handleSample(true);
  }, [initialDemo, handleSample]);
  useEffect(() => {
    if (!pendingAuto || !agentImage) return undefined;
    // clear the flag inside the timer so this effect's cleanup cannot cancel the timeout before runAgent fires
    const id = window.setTimeout(() => { setPendingAuto(false); runAgent(); }, 80);
    return () => window.clearTimeout(id);
  }, [pendingAuto, agentImage, runAgent]);

  /* ---------- pen tool ---------- */
  const draftRef = useRef(draft); draftRef.current = draft;
  const finishPenRef = useRef(null);
  const finishPen = useCallback(() => {
    const d = draftRef.current;
    if (!d || d.kind !== 'pen') return;
    const pts = d.points || [];
    setDraft(null);
    if (pts.length < 2) { notify('Pen: click at least two points, then press Enter'); return; }
    const xs = pts.map((q) => q.x); const ys = pts.map((q) => q.y);
    const minX = Math.min(...xs); const maxX = Math.max(...xs); const minY = Math.min(...ys); const maxY = Math.max(...ys);
    const w = Math.max(8, maxX - minX); const h = Math.max(8, maxY - minY);
    const count = projectRef.current.layers.filter((l) => l.type === 'path').length + 1;
    const layer = {
      id: uid('path'), type: 'path', name: `Path ${count}`, x: (minX + maxX) / 2, y: (minY + maxY) / 2, w, h, rotation: 0, opacity: 1,
      fill: '#a5ff2a', stroke: '#f4f4ff', strokeWidth: 4, closed: pts.length >= 3, visible: true, locked: false,
      points: pts.map((q) => ({ x: +(q.x - minX).toFixed(1), y: +(q.y - minY).toFixed(1) })),
    };
    addLayer(layer);
    log(`Pen: created "${layer.name}" · ${pts.length} points · ${layer.closed ? 'closed' : 'open'}`);
  }, [addLayer, log, notify]);
  finishPenRef.current = finishPen;

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const onKey = (e) => {
      const el = e.target;
      const tag = el && el.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 's') { e.preventDefault(); saveDoc(); return; }
      if (typing) return;
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && k === 'y') { e.preventDefault(); redo(); return; }
      if (mod && k === 'd') { e.preventDefault(); if (selectedIdRef.current && selectedIdRef.current !== ARTBOARD_ID) duplicateLayer(selectedIdRef.current); return; }
      if (mod || e.altKey) return;
      if (e.key === ' ') { if (tag === 'BUTTON') return; e.preventDefault(); togglePlay(); return; }
      if (e.key === 'Enter') { if (draftRef.current) { e.preventDefault(); finishPenRef.current?.(); } return; }
      if (e.key === 'Escape') { setDraft(null); setModal(null); setShapeMenu(false); setTool('select'); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { if (selectedIdRef.current && selectedIdRef.current !== ARTBOARD_ID) { e.preventDefault(); deleteLayer(selectedIdRef.current); } return; }
      switch (k) {
        case 'v': setTool('select'); break;
        case 'a': setMode('animate'); break;
        case 'p': setTool('pen'); break;
        case 't': setTool('text'); break;
        case 'r': setShapeKind('rect'); setTool('shape'); break;
        case 'o': setShapeKind('ellipse'); setTool('shape'); break;
        case 's': setShapeKind('star'); setTool('star'); break;
        case 'i': toolbarInputRef.current?.click(); break;
        case 'b': addBone(); break;
        case 'g': setStatusPanel((p) => (p === 'console' ? null : 'console')); break;
        default: break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveDoc, undo, redo, duplicateLayer, deleteLayer, togglePlay, addBone]);

  /* ---------- canvas pointer interaction ---------- */
  const viewNow = () => { const ab = projectRef.current.artboard; return computeView(stageSize.w, stageSize.h, ab.width, ab.height, zoomRef.current); };

  const onCanvasPointerDown = (e) => {
    if (e.button !== 0) return;
    const canvas = canvasRef.current; if (!canvas) return;
    const p = projectRef.current; const a = animRef.current; const ab = p.artboard;
    const view = viewNow();
    const { x: ax, y: ay } = screenToArtboard(e.clientX, e.clientY, canvas, view);
    const t = clamp(playheadMsRef.current / a.duration, 0, 1);
    if (smRunRef.current.active) { smRunRef.current.pointerDown = true; return; }
    const activeTool = toolRef.current;
    if (activeTool === 'pen') {
      e.preventDefault();
      setDraft((d) => (d && d.kind === 'pen' ? { ...d, points: [...d.points, { x: +ax.toFixed(1), y: +ay.toFixed(1) }] } : { kind: 'pen', points: [{ x: +ax.toFixed(1), y: +ay.toFixed(1) }] }));
      return;
    }
    if (activeTool === 'text') { addLayer(createText(ax, ay, 'Text', { fill: '#f4f4ff' })); return; }
    if (activeTool === 'shape') { addDefaultShape(shapeKind, ax, ay, 160, 120); return; }
    if (activeTool === 'star') { addDefaultShape('star', ax, ay, 132, 132); return; }
    if (activeTool === 'image') { toolbarInputRef.current?.click(); return; }
    if (activeTool !== 'select') return;
    const { world } = computeRig(p, a, t);
    const sel = p.layers.find((l) => l.id === selectedIdRef.current);
    if (sel && sel.visible && !sel.locked) {
      const sw = world.get(sel.id);
      if (sw && !sw.hidden) {
        const h = hitHandle(sw.layer, { x: sw.x, y: sw.y, rotation: sw.rot, scaleX: sw.sx, scaleY: sw.sy }, ax, ay, 1 / view.scale);
        if (h) {
          const pw = sel.parentId ? world.get(sel.parentId) : null;
          dragRef.current = {
            mode: 'handle', handle: h, id: sel.id, startAx: ax, startAy: ay, pushed: false, animId: a.id, t,
            w0: { x: sw.x, y: sw.y, rot: sw.rot, sx: sw.sx || 1, sy: sw.sy || 1, frame: sw.frame, w: sw.layer.w, h: sw.layer.h },
            pw: pw ? { rot: pw.rot, sx: pw.sx || 1, sy: pw.sy || 1 } : null,
          };
          try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
          setHoverHandle(h);
          return;
        }
      }
    }
    const hit = hitTest(p, ax, ay, playheadMsRef.current, a.id, world);
    if (hit) {
      const layer = p.layers.find((l) => l.id === hit); const w0 = world.get(hit);
      const pw = layer.parentId ? world.get(layer.parentId) : null;
      setSelectedId(hit);
      dragRef.current = {
        mode: 'move', handle: null, id: hit, startAx: ax, startAy: ay, pushed: false, animId: a.id, t,
        w0: { fx: w0.frame.x, fy: w0.frame.y }, pw: pw ? { rot: pw.rot, sx: pw.sx || 1, sy: pw.sy || 1 } : null,
      };
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      return;
    }
    const inArt = ax >= 0 && ay >= 0 && ax <= ab.width && ay <= ab.height;
    setSelectedId(inArt ? ARTBOARD_ID : null);
  };

  const onCanvasPointerMove = (e) => {
    const canvas = canvasRef.current; if (!canvas) return;
    const p = projectRef.current; const a = animRef.current;
    const view = viewNow();
    const { x: ax, y: ay } = screenToArtboard(e.clientX, e.clientY, canvas, view);
    const d = dragRef.current;
    if (!d) {
      if (toolRef.current !== 'select' || smRunRef.current.active) { if (hoverHandle) setHoverHandle(null); return; }
      const sel = p.layers.find((l) => l.id === selectedIdRef.current);
      let h = null;
      if (sel && sel.visible && !sel.locked) {
        const t = clamp(playheadMsRef.current / a.duration, 0, 1);
        const sw = computeRig(p, a, t).world.get(sel.id);
        if (sw && !sw.hidden) h = hitHandle(sw.layer, { x: sw.x, y: sw.y, rotation: sw.rot, scaleX: sw.sx, scaleY: sw.sy }, ax, ay, 1 / view.scale);
      }
      if (h !== hoverHandle) setHoverHandle(h);
      return;
    }
    const dx = ax - d.startAx; const dy = ay - d.startAy;
    if (d.mode === 'move') {
      if (!d.pushed) { if (Math.hypot(dx, dy) * view.scale < 2) return; d.pushed = true; pushHistory(); }
      let lx = dx; let ly = dy;
      if (d.pw) { const r = -(d.pw.rot * Math.PI) / 180; lx = (dx * Math.cos(r) - dy * Math.sin(r)) / d.pw.sx; ly = (dx * Math.sin(r) + dy * Math.cos(r)) / d.pw.sy; }
      setProject((pr) => transformLayerInProject(pr, d.id, d.t, { x: +(d.w0.fx + lx).toFixed(2), y: +(d.w0.fy + ly).toFixed(2) }, d.animId));
      return;
    }
    if (d.mode === 'handle') {
      if (!d.pushed) { if (Math.hypot(dx, dy) * view.scale < 2) return; d.pushed = true; pushHistory(); }
      const w0 = d.w0;
      if (d.handle === 'rotate') {
        const a0 = Math.atan2(d.startAy - w0.y, d.startAx - w0.x); const a1 = Math.atan2(ay - w0.y, ax - w0.x);
        let dDeg = ((a1 - a0) * 180) / Math.PI;
        if (e.shiftKey) dDeg = Math.round(dDeg / 15) * 15;
        const nr = +((w0.frame.rotation || 0) + dDeg).toFixed(2);
        setProject((pr) => transformLayerInProject(pr, d.id, d.t, { rotation: nr }, d.animId));
        return;
      }
      const hx = d.handle.includes('e') ? 1 : d.handle.includes('w') ? -1 : 0;
      const hy = d.handle.includes('s') ? 1 : d.handle.includes('n') ? -1 : 0;
      const rr = (w0.rot * Math.PI) / 180; const c = Math.cos(rr); const s = Math.sin(rr);
      const sx = w0.sx; const sy = w0.sy;
      // the opposite handle stays fixed in world space; the pointer is measured along the layer's own rotated axes
      const anchorX = w0.x - c * sx * hx * w0.w / 2 + s * sy * hy * w0.h / 2;
      const anchorY = w0.y - s * sx * hx * w0.w / 2 - c * sy * hy * w0.h / 2;
      const vx = ax - anchorX; const vy = ay - anchorY;
      const alongX = vx * c + vy * s; const alongY = -vx * s + vy * c;
      let nw = hx ? Math.max(4, Math.abs(alongX) / Math.abs(sx || 1)) : w0.w;
      let nh = hy ? Math.max(4, Math.abs(alongY) / Math.abs(sy || 1)) : w0.h;
      if (e.shiftKey && hx && hy) { const k = Math.max(nw / w0.w, nh / w0.h); nw = w0.w * k; nh = w0.h * k; }
      const cxNew = anchorX + c * sx * hx * nw / 2 - s * sy * hy * nh / 2;
      const cyNew = anchorY + s * sx * hx * nw / 2 + c * sy * hy * nh / 2;
      let ddx = cxNew - w0.x; let ddy = cyNew - w0.y;
      if (d.pw) { const r = -(d.pw.rot * Math.PI) / 180; const lx2 = (ddx * Math.cos(r) - ddy * Math.sin(r)) / d.pw.sx; const ly2 = (ddx * Math.sin(r) + ddy * Math.cos(r)) / d.pw.sy; ddx = lx2; ddy = ly2; }
      const patch = { w: +nw.toFixed(1), h: +nh.toFixed(1), x: +(w0.frame.x + ddx).toFixed(2), y: +(w0.frame.y + ddy).toFixed(2) };
      setProject((pr) => transformLayerInProject(pr, d.id, d.t, patch, d.animId));
    }
  };

  const endCanvasDrag = (e) => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    try { if (e?.pointerId !== undefined && canvasRef.current?.hasPointerCapture?.(e.pointerId)) canvasRef.current.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (!d.pushed) return;
    const layer = projectRef.current.layers.find((l) => l.id === d.id);
    if (!layer) return;
    if (d.mode === 'move') recordChange(`Moved "${layer.name}" to ${Math.round(layer.x)}, ${Math.round(layer.y)}`, `${layer.id}:move`);
    else if (d.handle === 'rotate') recordChange(`Rotated "${layer.name}" to ${(layer.rotation || 0).toFixed(1)}°`, `${layer.id}:rot`);
    else recordChange(`Resized "${layer.name}" to ${Math.round(layer.w)}×${Math.round(layer.h)}`, `${layer.id}:size`);
    if (d.mode === 'handle') setHoverHandle(layer.visible ? d.handle : null);
  };

  const cursorFor = (h) => {
    if (!h || dragRef.current) return undefined;
    if (h === 'rotate') return 'grab';
    if (h === 'n' || h === 's') return 'ns-resize';
    if (h === 'e' || h === 'w') return 'ew-resize';
    if (h === 'nw' || h === 'se') return 'nwse-resize';
    return 'nesw-resize';
  };

  /* ---------- derived view data ---------- */
  const localFrame = selectedLayer ? getFrame(selectedLayer, filterTrack(anim.tracks, selectedLayer.id), tNorm) : null;
  const selWorld = selectedLayer ? computeRig(project, anim, tNorm).world.get(selectedLayer.id) : null;
  const selTracks = selectedLayer ? (anim.tracks[selectedLayer.id] || {}) : {};
  const hasKey = (prop) => (selTracks[prop] || []).some((k) => Math.abs(k.t - tNorm) < 0.012);
  const exportText = exportTab === 'rml' ? makeRml(project) : exportTab === 'player' ? buildPlayerHtml(project) : JSON.stringify(project, null, 2);
  const exportName = exportTab === 'rml' ? `${docSlug}.rml` : exportTab === 'player' ? `${docSlug}-player.html` : `${docSlug}.json`;
  const totalKeys = project.animations.reduce((n, a) => n + getTrackCount(a), 0);
  const canUndo = historyRef.current.length > 0; const canRedo = futureRef.current.length > 0;
  const childrenOf = (pid) => {
    const list = project.layers.filter((l) => (l.parentId || null) === (pid || null));
    // shared image layers are drawn as children of their asset in the Hierarchy
    return pid ? list : list.filter((l) => !(l.type === 'image' && l.imageFrom && project.assets?.[l.imageFrom]));
  };
  const bones = project.layers.filter((l) => l.type === 'bone');
  const imageAssets = Object.entries(project.assets || {});
  const imageLayers = project.layers.filter((l) => l.type === 'image' && (l.imageFrom ? project.assets?.[l.imageFrom]?.dataUrl : l.imageData));
  const sm = project.stateMachine;
  const audio = project.audio;
  const rootLayers = project.layers.filter((l) => !l.parentId || !project.layers.some((p) => p.id === l.parentId));
  const bindOptions = project.viewModels.flatMap((vm) => vm.props.map((pr) => ({ vmId: vm.id, propId: pr.id, label: `${vm.name}.${pr.name}`, type: pr.type, prop: pr })));
  const bindPropDef = BINDABLE_PROPS.find((b) => b.key === bindProp) || BINDABLE_PROPS[0];
  const compatOptions = bindOptions.filter((o) => o.prop && bindingCompatible({ prop: bindPropDef.key }, o.prop));
  const bindChoice = compatOptions.some((o) => `${o.vmId}:${o.propId}` === bindTarget) ? bindTarget : (compatOptions[0] ? `${compatOptions[0].vmId}:${compatOptions[0].propId}` : '');
  const selBindings = selectedLayer?.bindings || [];
  const boundOpacity = (() => { const b = selBindings.find((x) => x.prop === 'opacity'); return b ? findVmProp(project, b.vmId, b.propId) : null; })();
  const parentOptions = selectedLayer ? project.layers.filter((l) => l.id !== selectedLayer.id && !isAncestor(project, selectedLayer.id, l.id)) : [];
  const selParent = selectedLayer?.parentId ? project.layers.find((l) => l.id === selectedLayer.parentId) : null;
  const childBones = selectedLayer?.type === 'bone' ? project.layers.filter((l) => l.type === 'bone' && l.parentId === selectedLayer.id) : [];
  const ikActive = selectedLayer?.type === 'bone' && selParent?.type === 'bone' && selParent.ik?.lowerId === selectedLayer.id ? selParent.ik : null;
  const ikTargetOptions = selectedLayer ? project.layers.filter((l) => l.id !== selectedLayer.id && l.id !== selParent?.id) : [];
  const stageHint = draft?.kind === 'pen'
    ? <div className="stage-hint"><b>{draft.points.length} point{draft.points.length === 1 ? '' : 's'}</b> — click to add points, <b>Enter</b> finishes the path, <b>Esc</b> cancels <button onClick={finishPen}>Finish path</button></div>
    : tool === 'pen' ? <div className="stage-hint">Pen: click points on the artboard, then press <b>Enter</b> to finish the path</div>
      : tool === 'text' ? <div className="stage-hint">Click on the artboard to place a text layer</div>
        : tool === 'shape' || tool === 'star' ? <div className="stage-hint">Click on the artboard to place a {tool === 'star' ? 'star' : shapeKind}</div>
          : null;
  const selParentWorld = selParent ? computeRig(project, anim, tNorm).world.get(selParent.id) : null;
  const animLayers = project.layers.filter((l) => anim.tracks[l.id] && Object.keys(anim.tracks[l.id]).length);
  const patchArtboard = (patch, label) => {
    pushHistory();
    setProject((p) => ({ ...p, artboard: { ...p.artboard, ...patch } }));
    if (label) recordChange(label, `artboard:${Object.keys(patch).join(',')}`);
  };
  const INTERP_LABELS = { hold: 'Hold', linear: 'Linear', easeIn: 'Ease in', easeOut: 'Ease out', easeInOut: 'Ease in-out' };
  const selectAllOf = (l) => l.meta?.agent ? 'AI' : l.type;

  // shared image assets: the asset row holds the bitmap, its cropped layers are its children
  const renderAsset = (aid, depth) => {
    const a = project.assets[aid];
    const slices = project.layers.filter((l) => l.type === 'image' && l.imageFrom === aid);
    return (
      <React.Fragment key={`asset-${aid}`}>
        <div className="tree-row layer-row is-asset" style={{ paddingLeft: 10 + depth * 14 }} title={`${a.name} — shared image ${a.width}×${a.height}px, used by ${slices.length} layer${slices.length === 1 ? '' : 's'}`}>
          <span className="layer-ico"><ImageIcon size={13} /></span>
          <span className="layer-name">{a.name}</span>
          <span className="asset-count">{slices.length}</span>
        </div>
        {slices.map((l) => (
          <div key={l.id} className={`tree-row layer-row ${selectedId === l.id ? 'selected' : ''} ${l.visible === false ? 'is-hidden' : ''}`} style={{ paddingLeft: 10 + (depth + 1) * 14 }} onClick={() => selectLayer(l.id)} role="button" tabIndex={0} aria-label={`Layer ${l.name}`} onKeyDown={(e) => { if (e.key === 'Enter') selectLayer(l.id); }}>
            <span className="layer-ico">{layerIcon(l)}</span>
            <span className="layer-name" title={`${l.name} — crop of ${a.name}`}>{l.name}</span>
            {l.crop && <span className="row-tag-text">{Math.round(l.crop.w)}×{Math.round(l.crop.h)}</span>}
            <button className={`row-act ${l.visible === false ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); updateProperty(l.id, 'visible', l.visible === false, { change: false }); }} title={l.visible === false ? 'Show layer' : 'Hide layer'} aria-label={`Toggle visibility of ${l.name}`}>{l.visible === false ? <EyeOff size={12} /> : <Eye size={12} />}</button>
          </div>
        ))}
      </React.Fragment>
    );
  };

  const renderTree = (pid, depth) => childrenOf(pid).map((l) => (
    <React.Fragment key={l.id}>
      <div
        className={`tree-row layer-row ${selectedId === l.id ? 'selected' : ''} ${l.type === 'bone' ? 'is-bone' : ''} ${l.visible === false ? 'is-hidden' : ''}`}
        style={{ paddingLeft: 10 + depth * 14 }}
        onClick={() => selectLayer(l.id)}
        onDoubleClick={() => { selectLayer(l.id); setMode('animate'); }}
        role="button" tabIndex={0} aria-label={`Layer ${l.name}`}
        onKeyDown={(e) => { if (e.key === 'Enter') selectLayer(l.id); }}
      >
        <span className="layer-ico">{layerIcon(l)}</span>
        <span className="layer-name" title={l.parentId ? `${l.name} — parent: ${project.layers.find((p) => p.id === l.parentId)?.name || '?'}` : l.name}>{l.name}</span>
        {l.type === 'bone' && l.ik?.lowerId && <Link2 size={11} className="row-tag" />}
        {l.meta?.agent && <span className="ai-badge">AI</span>}
        <button className={`row-act ${l.visible === false ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); updateProperty(l.id, 'visible', l.visible === false, { change: false }); }} title={l.visible === false ? 'Show layer' : 'Hide layer'} aria-label={`Toggle visibility of ${l.name}`}>{l.visible === false ? <EyeOff size={12} /> : <Eye size={12} />}</button>
        <button className={`row-act ${l.locked ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); updateProperty(l.id, 'locked', !l.locked, { change: false }); }} title={l.locked ? 'Unlock layer' : 'Lock layer'} aria-label={`Toggle lock of ${l.name}`}>{l.locked ? <Lock size={11} /> : <Unlock size={11} />}</button>
      </div>
      {renderTree(l.id, depth + 1)}
    </React.Fragment>
  ));

  return (
    <div className="editor">
      {/* ================= title bar ================= */}
      <div className="ed-titlebar">
        <button className="tb-logo" onClick={goHome} title="Back to home" aria-label="Back to home">
          <span className="logo-r"><svg width="15" height="17" viewBox="0 0 16 18" aria-hidden="true"><path d="M3 17V1h6.4a4.7 4.7 0 0 1 0 9.4H6.2L12.6 17" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
        </button>
        <div className="doc-tabs">
          <div className="doc-tab" title={unsaved ? 'Unsaved changes — press Ctrl+S to save' : 'All changes saved in this browser'}>
            <span>{project.name}</span>
            {unsaved && <i className="dirty-dot" />}
          </div>
          <button className="doc-add" onClick={newFile} title="New blank file" aria-label="New file"><Plus size={15} /></button>
        </div>
        <div className="tb-version">{storageNote ? 'AUTOSAVE OFF' : unsaved ? 'UNSAVED' : savedAt ? `SAVED ${new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}` : 'AUTOSAVE ON'}</div>
      </div>

      {/* ================= toolbar ================= */}
      <div className="ed-toolbar">
        <div className="tb-left">
          <button className="tb-icon" onClick={goHome} title="Home" aria-label="Home"><Home size={16} /></button>
          <span className="tb-sep" />
          <div className="tool-group">
            <button className={`tb-tool ${tool === 'select' ? 'active' : ''}`} onClick={() => setTool('select')} title="Select (V)" aria-label="Select tool"><MousePointer2 size={16} /></button>
            <button className={`tb-tool ${tool === 'text' ? 'active' : ''}`} onClick={() => setTool('text')} title="Text (T)" aria-label="Text tool"><Type size={16} /></button>
            <div className="tool-split">
              <button className={`tb-tool ${tool === 'pen' ? 'active' : ''}`} onClick={() => setTool('pen')} title="Pen (P) — click points, Enter to finish, Esc to cancel" aria-label="Pen tool"><PenTool size={16} /></button>
              <button className={`tb-tool ${tool === 'shape' ? 'active' : ''}`} onClick={() => { setTool('shape'); setShapeMenu(false); }} title={`Shape (${shapeKind}) — click to place`} aria-label="Shape tool">{shapeKind === 'ellipse' ? <Circle size={16} /> : shapeKind === 'triangle' ? <CornerDownRight size={16} /> : <Square size={16} />}</button>
              <button className="tool-caret" onClick={() => setShapeMenu((m) => !m)} title="Choose shape" aria-label="Choose shape" aria-expanded={shapeMenu}><ChevronDown size={11} /></button>
              {shapeMenu && (
                <div className="shape-menu" role="menu">
                  {SHAPE_KINDS.map((k) => (
                    <button key={k.id} role="menuitemradio" aria-checked={tool === 'shape' && shapeKind === k.id} className={tool === 'shape' && shapeKind === k.id ? 'on' : ''} onClick={() => { if (k.id === 'star') { setShapeKind('star'); setTool('star'); } else { setShapeKind(k.id); setTool('shape'); } setShapeMenu(false); }}><k.icon size={14} /> {k.label}</button>
                  ))}
                </div>
              )}
            </div>
            <button className={`tb-tool ${tool === 'star' ? 'active' : ''}`} onClick={() => { setShapeKind('star'); setTool('star'); }} title="Star (S)" aria-label="Star tool"><Star size={16} /></button>
            <button className={`tb-tool ${tool === 'image' ? 'active' : ''}`} onClick={() => toolbarInputRef.current?.click()} title="Place image (I)" aria-label="Image tool"><ImagePlus size={16} /></button>
            <input ref={toolbarInputRef} className="visually-hidden" type="file" accept="image/*" aria-label="Import image file" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleToolbarFile(f); e.target.value = ''; }} />
          </div>
          <span className="tb-sep" />
          <div className="mode-toggle" role="tablist" aria-label="Editor mode">
            <button role="tab" aria-selected={mode === 'design'} className={mode === 'design' ? 'active' : ''} onClick={() => setMode('design')} title="Design — rig, state machine, data binding">Design</button>
            <button role="tab" aria-selected={mode === 'animate'} className={mode === 'animate' ? 'active' : ''} onClick={() => setMode('animate')} title="Animate — keyframes and timeline (A)">Animate</button>
          </div>
        </div>
        <div className="tb-right">
          <button className="tb-text-btn" onClick={() => { if (canUndo) undo(); }} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><Undo2 size={15} /></button>
          <button className="tb-text-btn" onClick={() => { if (canRedo) redo(); }} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Redo2 size={15} /></button>
          <button className="tb-text-btn" onClick={openFilesModal} title="Open a file saved in this browser" aria-label="Files"><FileJson size={14} /> Files</button>
          <button className="tb-text-btn" onClick={() => saveDoc()} title="Save to this browser (Ctrl+S)" aria-label="Save project"><Save size={14} /> Save</button>
          <button className="tb-text-btn" onClick={() => setModal('export')} title="Export JSON, RML or a standalone HTML player" aria-label="Export project"><Download size={14} /> Export</button>
          <button className="tb-publish" onClick={() => { setPublishedLink(''); setModal('publish'); }}>Publish</button>
        </div>
      </div>

      <div className="ed-main">
        {/* ================= left panel ================= */}
        <div className={`ed-left ${leftTab === 'agent' ? 'agent-open' : ''}`}>
          <div className="left-content">
            {leftTab === 'hierarchy' && (
              <div className="hierarchy">
                <div className="panel-heading">
                  <span>Hierarchy</span>
                  <div>
                    <button onClick={() => addBone()} title="Add bone (B)" aria-label="Add bone"><Bone size={14} /></button>
                    <button onClick={() => { const ab = project.artboard; addDefaultShape('rect', ab.width / 2, ab.height / 2, 160, 120); }} title="Add rectangle" aria-label="Add rectangle"><Square size={13} /></button>
                    <button onClick={() => { if (selectedLayer) duplicateLayer(selectedLayer.id); else notify('Select a layer to duplicate'); }} title="Duplicate selected layer (Ctrl+D)" aria-label="Duplicate layer"><Copy size={13} /></button>
                  </div>
                </div>
                <div className="tree">
                  <button className={`tree-row artboard-row ${selectedId === ARTBOARD_ID ? 'selected' : ''}`} onClick={() => setSelectedId(ARTBOARD_ID)} aria-label="Artboard">
                    <span className="layer-ico"><Frame size={13} /></span>
                    <span className="layer-name">{project.artboard.name}</span>
                    <span className="layer-type">{project.artboard.width}×{project.artboard.height}</span>
                  </button>
                  {imageAssets.map(([aid]) => renderAsset(aid, 1))}
                  {renderTree(null, 1)}
                  {project.layers.length === 0 && (
                    <div className="tree-empty"><p>No layers yet.</p>Pick a tool above and click the artboard, add a <b>bone</b> for rigging, or let the AI Agent generate motion for an image.</div>
                  )}
                </div>
              </div>
            )}

            {leftTab === 'data' && (
              <div className="side-panel">
                <div className="panel-heading">
                  <span>Data</span>
                  <div><button onClick={addVm} title="Add view model" aria-label="New view model"><Plus size={14} /></button></div>
                </div>
                <div className="side-body">
                  <p className="side-lead">View-model values drive layer properties live. Change a value below and bound layers update on the stage instantly — the exported HTML player includes the same bindings.</p>
                  {project.viewModels.length === 0 && (
                    <button className="side-btn" onClick={addVm}><Plus size={14} /> Add view model</button>
                  )}
                  {project.viewModels.map((vm) => (
                    <div className="vm-card" key={vm.id}>
                      <div className="vm-head">
                        <Database size={13} />
                        <input className="vm-name" value={vm.name} aria-label={`Name of view model ${vm.name}`} onChange={(e) => { const v = e.target.value; setProject((p) => ({ ...p, viewModels: p.viewModels.map((x) => (x.id === vm.id ? { ...x, name: v } : x)) })); }} />
                        <button className="sm-x" onClick={() => removeVm(vm.id)} title={`Remove ${vm.name}`} aria-label={`Remove view model ${vm.name}`}><Trash2 size={11} /></button>
                      </div>
                      {vm.props.map((prop) => (
                        <div className="vm-prop" key={prop.id}>
                          <input className="vm-key" value={prop.name} aria-label={`Property name ${prop.name}`} onChange={(e) => { const v = e.target.value; setProject((p) => ({ ...p, viewModels: p.viewModels.map((x) => (x.id === vm.id ? { ...x, props: x.props.map((q) => (q.id === prop.id ? { ...q, name: v } : q)) } : x)) })); }} />
                          <select className="vm-type" value={prop.type} aria-label={`Type of ${prop.name}`} onChange={(e) => setVmProp(vm.id, prop.id, { type: e.target.value, value: defaultValueForType(e.target.value) })}>
                            {VM_PROP_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                          </select>
                          {prop.type === 'boolean'
                            ? <button className={`vm-bool ${prop.value ? 'on' : ''}`} onClick={() => setVmProp(vm.id, prop.id, { value: !prop.value })} aria-label={`Toggle ${vm.name}.${prop.name}`} aria-pressed={!!prop.value}>{String(!!prop.value)}</button>
                            : <input className="vm-val" type={prop.type === 'number' ? 'number' : 'text'} value={prop.value} aria-label={`Value of ${vm.name}.${prop.name}`} onChange={(e) => setVmProp(vm.id, prop.id, { value: prop.type === 'number' ? (e.target.value === '' ? 0 : Number(e.target.value)) : e.target.value })} />}
                          <button className="sm-x" onClick={() => removeVmProp(vm.id, prop.id)} title={`Remove property ${prop.name}`} aria-label={`Remove property ${prop.name}`}><X size={11} /></button>
                        </div>
                      ))}
                      <div className="vm-foot"><button onClick={() => addVmProp(vm.id)}><Plus size={11} /> Add property</button></div>
                    </div>
                  ))}

                  <div className="side-title">Layer bindings {selectedLayer && <span>{selectedLayer.name}</span>}</div>
                  {!selectedLayer && <p className="side-hint">Select a layer on the stage or in the Hierarchy to bind its properties to a view model.</p>}
                  {selectedLayer && (
                    <>
                      {selBindings.length === 0 && <p className="side-hint">No bindings on &quot;{selectedLayer.name}&quot; yet.</p>}
                      {selBindings.map((b) => {
                        const f = findVmProp(project, b.vmId, b.propId);
                        return (
                          <div className="bind-row" key={b.prop}>
                            <span className="bind-prop">{BINDABLE_PROPS.find((x) => x.key === b.prop)?.label || b.prop}</span>
                            <span className="bind-src">← {f ? `${f.vm.name}.${f.prop.name}` : 'missing'}</span>
                            <button className="sm-x" onClick={() => removeBinding(selectedLayer.id, b.prop)} title={`Unbind ${b.prop}`} aria-label={`Unbind ${b.prop}`}><Unlink size={11} /></button>
                          </div>
                        );
                      })}
                      <div className="bind-form">
                        <select value={bindPropDef.key} onChange={(e) => { setBindProp(e.target.value); setBindTarget(''); }} aria-label="Layer property to bind">
                          {BINDABLE_PROPS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
                        </select>
                        <select value={bindChoice} onChange={(e) => setBindTarget(e.target.value)} aria-label="View model property" disabled={!compatOptions.length}>
                          {compatOptions.length === 0 && <option value="">No compatible property</option>}
                          {compatOptions.map((o) => <option key={`${o.vmId}:${o.propId}`} value={`${o.vmId}:${o.propId}`}>{o.label} ({o.type})</option>)}
                        </select>
                        <button className="side-btn" disabled={!bindChoice} onClick={() => { const [vmId, propId] = bindChoice.split(':'); if (vmId && propId) addBinding(selectedLayer.id, bindPropDef.key, vmId, propId); }}><Link2 size={12} /> Bind {bindPropDef.label}</button>
                        <p className="side-hint">{compatOptions.length ? bindPropDef.hint : `Add a ${bindPropDef.accepts.join(' or ')} property to a view model to bind ${bindPropDef.label}.`}</p>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {leftTab === 'assets' && (
              <div className="side-panel">
                <div className="panel-heading">
                  <span>Assets</span>
                  <div><button onClick={() => toolbarInputRef.current?.click()} title="Import image" aria-label="New image layer"><Plus size={14} /></button></div>
                </div>
                <div className="side-body">
                  <p className="side-lead">Images embedded in this document. Click a tile to select its layer on the artboard.</p>
                  <div className="asset-grid">
                    <button className="asset-tile add" onClick={() => toolbarInputRef.current?.click()}><ImagePlus size={18} /><span>Import image</span></button>
                    {agentImage && (
                      <button className={`asset-tile ${generated ? 'on' : ''}`} onClick={() => { setLeftTab('agent'); }} title="Agent source image"><img src={agentImage.dataUrl} alt={agentImage.name} /><span>Agent · {agentImage.name}</span></button>
                    )}
                  </div>
                  {imageLayers.length > 0 && (
                    <>
                      <div className="side-title">In this document <span>{imageLayers.length}</span></div>
                      <div className="asset-grid">
                        {imageAssets.map(([aid, a]) => {
                          const slices = imageLayers.filter((l) => l.imageFrom === aid);
                          if (slices.length) return (
                            <button key={aid} className="asset-tile" onClick={() => { selectLayer(slices[0].id); setLeftTab('hierarchy'); }} title={`${a.name} — ${a.width}×${a.height} · ${slices.length} cropped layer${slices.length === 1 ? '' : 's'}`}>
                              <img src={a.dataUrl} alt={a.name} /><span>{a.name} · {slices.length}</span>
                            </button>
                          );
                          const l = imageLayers.find((x) => x.imageData === a.dataUrl);
                          return l ? (
                            <button key={aid} className={`asset-tile ${selectedId === l.id ? 'on' : ''}`} onClick={() => { selectLayer(l.id); setLeftTab('hierarchy'); }} title={`${l.name} — ${Math.round(l.w)}×${Math.round(l.h)}`}>
                              <img src={l.imageData} alt={l.name} /><span>{l.name}</span>
                            </button>
                          ) : null;
                        })}
                      </div>
                    </>
                  )}
                  {imageLayers.length === 0 && !agentImage && <p className="side-hint" style={{ marginTop: 12 }}>No images yet. Import a PNG, JPG, SVG or WebP and it becomes an image layer on the artboard.</p>}
                </div>
              </div>
            )}

            {leftTab === 'animations' && (
              <div className="side-panel">
                <div className="panel-heading">
                  <span>Animations</span>
                  <div><button onClick={addAnimation} title="Add animation — becomes a state in the machine" aria-label="Add animation"><Plus size={14} /></button></div>
                </div>
                <div className="side-body">
                  <p className="side-lead">Every animation is a Timeline and a state in {sm.name}. Select one to edit its keyframes; the state machine switches between them at runtime.</p>
                  {project.animations.map((a) => {
                    const keys = getTrackCount(a); const animated = Object.keys(a.tracks).length;
                    const isActive = a.id === activeAnimId;
                    return (
                      <div className={`anim-card ${isActive ? 'on' : ''}`} key={a.id}>
                        <div className="anim-card-top">
                          <Film size={13} />
                          <input className="anim-name" value={a.name} aria-label={`Name of animation ${a.name}`} onChange={(e) => { const v = e.target.value; setProject((p) => ({ ...p, animations: p.animations.map((x) => (x.id === a.id ? { ...x, name: v } : x)) })); }} />
                          <span>{(a.duration / 1000).toFixed(1)}s</span>
                          {project.animations.length > 1 && <button className="sm-x" onClick={() => deleteAnimation(a.id)} title={`Delete ${a.name}`} aria-label={`Delete animation ${a.name}`}><Trash2 size={11} /></button>}
                        </div>
                        <div className="anim-card-meta"><span>{keys} keyframes</span><span>{animated} animated layer{animated === 1 ? '' : 's'}</span>{isActive && <span className="anim-current">editing</span>}</div>
                        <div className="anim-card-actions">
                          <button onClick={() => { selectAnimation(a.id); setMode('animate'); }} aria-label={`Edit ${a.name}`}><SlidersHorizontal size={12} /> Edit keyframes</button>
                          <button onClick={() => { selectAnimation(a.id); setMode('animate'); setPlaying(false); playheadMsRef.current = 0; setPlayheadMs(0); setPlaying(true); }} aria-label={`Play ${a.name}`}><Play size={12} /> Play</button>
                        </div>
                      </div>
                    );
                  })}
                  <button className="side-btn" onClick={addAnimation}><Plus size={13} /> New animation</button>
                </div>
              </div>
            )}

            {leftTab === 'agent' && (
              <AgentPanel
                image={agentImage} onFile={handleAgentFile} preset={preset} setPreset={setPreset} prompt={prompt} setPrompt={setPrompt}
                intensity={intensity} setIntensity={setIntensity} duration={agentDuration} setDuration={setAgentDuration}
                onGenerate={runAgent} onSample={() => handleSample(false)} onClear={() => { setAgentImage(null); resetAgentAnimation(true); }}
                busy={agentBusy} step={agentStep} result={agentResult} generated={generated}
                onPlay={() => { playheadMsRef.current = 0; setPlayheadMs(0); setPlaying(true); }}
                onReset={() => resetAgentAnimation(false)}
              />
            )}
          </div>

          <div className="left-tabs" role="tablist" aria-label="Left panels">
            <button role="tab" aria-label="Hierarchy panel" aria-selected={leftTab === 'hierarchy'} className={leftTab === 'hierarchy' ? 'active' : ''} onClick={() => setLeftTab('hierarchy')}><Layers size={14} /> Hierarchy <span className="tab-count">{project.layers.length}</span></button>
            <button role="tab" aria-label="Data panel" aria-selected={leftTab === 'data'} className={leftTab === 'data' ? 'active' : ''} onClick={() => setLeftTab('data')}><Database size={14} /> Data <span className="tab-count">{project.viewModels.length}</span></button>
            <button role="tab" aria-label="Assets panel" aria-selected={leftTab === 'assets'} className={leftTab === 'assets' ? 'active' : ''} onClick={() => setLeftTab('assets')}><ImageIcon size={14} /> Assets <span className="tab-count">{imageLayers.length}</span></button>
            <button role="tab" aria-label="Animations panel" aria-selected={leftTab === 'animations'} className={leftTab === 'animations' ? 'active' : ''} onClick={() => setLeftTab('animations')}><Film size={14} /> Animations <span className="tab-count">{project.animations.length}</span></button>
            <button role="tab" aria-label="AI Agent panel" aria-selected={leftTab === 'agent'} className={`agent-tab-btn ${leftTab === 'agent' ? 'active' : ''}`} onClick={() => setLeftTab('agent')}><Sparkles size={14} /> AI Agent {generated && <i className="agent-dot" />}</button>
          </div>
        </div>

        {/* ================= center: stage + lower panel ================= */}
        <div className="ed-center">
          <div className="stage-wrap">
            <div className="stage-top">
              <span className="stage-tab">{project.name} <span>{project.artboard.width} × {project.artboard.height}</span></span>
              <div className="stage-tools">
                <span className="stage-mode">{mode === 'animate' ? `Timeline · ${anim.name}` : `Design · ${sm.name}`}</span>
                <button className="stage-tool-btn" onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.1).toFixed(2)))} title="Zoom out" aria-label="Zoom out"><ZoomOut size={13} /></button>
                <div className="zoom-wrap">
                  <button className="zoom-btn" onClick={() => setZoomOpen((o) => !o)} title="Zoom level" aria-label="Zoom level">{Math.round(zoom * 100)}%</button>
                  {zoomOpen && (
                    <div className="zoom-menu">
                      {[0.5, 0.75, 1, 1.5, 2].map((u) => <button key={u} onClick={() => { setZoom(u); setZoomOpen(false); }}>{Math.round(u * 100)}%</button>)}
                      <button onClick={() => { setZoom(1); setZoomOpen(false); }}>100% (fit)</button>
                    </div>
                  )}
                </div>
                <button className="stage-tool-btn" onClick={() => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)))} title="Zoom in" aria-label="Zoom in"><ZoomIn size={13} /></button>
                <button className="stage-tool-btn" onClick={() => { setMode('animate'); if (smRunRef.current.active) stopSM(); playheadMsRef.current = 0; setPlayheadMs(0); setPlaying(true); }} title="Preview the active animation from the start" aria-label="Preview animation"><Play size={12} /> Preview</button>
              </div>
            </div>
            <div className={`stage tool-${tool}`} ref={stageRef}>
              <canvas
                ref={canvasRef} className="stage-canvas" data-testid="stage-canvas"
                style={{ cursor: cursorFor(hoverHandle) || undefined }}
                onPointerDown={onCanvasPointerDown} onPointerMove={onCanvasPointerMove} onPointerUp={endCanvasDrag} onPointerCancel={endCanvasDrag}
                onPointerLeave={() => { if (!dragRef.current) setHoverHandle(null); }}
                onDoubleClick={() => { if (draftRef.current) finishPen(); }}
                aria-label="Design stage"
              />
              {playing && <span className="stage-live"><i />{smActive ? `STATE MACHINE · ${smStateId && smStateId !== 'exit' && smStateId !== 'start' ? (project.animations.find((a) => a.id === smStateId)?.name || 'Starting') : 'STARTING'}` : 'PREVIEW'}</span>}
              {stageHint}
            </div>
          </div>
          <div className="lower-wrap">
            {statusPanel ? (
              <StatusPanel
                kind={statusPanel} logs={logs} changes={changes} issues={issues} testResults={testResults} onRunChecks={runChecks}
                audio={audio} audioEvents={project.audioEvents || []} animDuration={anim.duration}
                onImportAudio={() => audioInputRef.current?.click()} onAddAudioEvent={addAudioEvent} onRemoveAudioEvent={removeAudioEvent}
                onSeek={seek} onConsoleRun={runConsole} onConsoleClear={() => setLogs([])} onClose={() => setStatusPanel(null)} onSelectIssue={selectIssue}
                projectName={project.name} playheadMs={playheadMs}
              />
            ) : mode === 'animate' ? (
              <Timeline
                anim={anim} selectedLayer={selectedLayer} layers={project.layers} playheadMs={playheadMs} playing={playing} loop={loop}
                onTogglePlay={togglePlay} onToggleLoop={() => setLoop((l) => !l)} onSeek={seek} onToggleKey={toggleKey} onRemoveKey={removeKey}
                onMoveKey={moveKey} onSetEase={setEase} onPushHistory={pushHistory} onSelectLayer={selectLayer}
                onSetDuration={(d) => updateAnimation(anim.id, { duration: d })} onStop={stop}
              />
            ) : (
              <StateMachinePanel
                project={project} activeAnimId={activeAnimId} smActive={smActive} smStateId={smStateId} smTrace={smTrace}
                onSelectAnim={selectAnimation} onOpenAnimate={(id) => { selectAnimation(id); setMode('animate'); }} onPlaySM={startSM} onStopSM={stopSM}
                onAddTransition={addTransition} onRemoveTransition={removeTransition} onAddInput={addInput} onRemoveInput={removeInput}
                onToggleInput={toggleInput} onFireTrigger={fireTrigger}
              />
            )}
          </div>
        </div>

        {/* ================= right: inspector ================= */}
        <div className="ed-right">
          {selectedId === ARTBOARD_ID && (
            <div className="inspector artboard-inspector">
              <div className="artboard-row insp-head">
                <span className="layer-ico"><Frame size={14} /></span>
                <input className="name-input" value={project.artboard.name} aria-label="Artboard name" onChange={(e) => { const v = e.target.value; setProject((p) => ({ ...p, artboard: { ...p.artboard, name: v } })); }} />
              </div>
              <div className="insp-title">Artboard</div>
              <div className="field-grid">
                <Field label="W" value={project.artboard.width} min={64} step={10} onChange={(v) => patchArtboard({ width: clamp(Math.round(v), 64, 4000) }, `Artboard width → ${Math.round(v)}`)} />
                <Field label="H" value={project.artboard.height} min={64} step={10} onChange={(v) => patchArtboard({ height: clamp(Math.round(v), 64, 4000) }, `Artboard height → ${Math.round(v)}`)} />
              </div>
              <div className="insp-title">Default keyframe interpolation</div>
              <div className="interp-row" role="radiogroup" aria-label="Default keyframe interpolation">
                {DEFAULT_INTERP.map((id) => (
                  <button key={id} role="radio" aria-checked={project.artboard.interpolation === id} aria-label={INTERP_LABELS[id]} title={INTERP_LABELS[id]} className={project.artboard.interpolation === id ? 'on' : ''} onClick={() => patchArtboard({ interpolation: id }, `Default interpolation → ${INTERP_LABELS[id]}`)}>
                    {id === 'hold' ? <span className="ic-hold" /> : id === 'linear' ? <span className="ic-line" /> : <span className={`ic-ease ${id === 'easeIn' ? '' : id === 'easeOut' ? 'out' : 'both'}`} />}
                  </button>
                ))}
              </div>
              <p className="insp-note">New keyframes take this easing. Existing keys keep theirs — select a key on the timeline to change its easing.</p>
              <div className="insp-title">Appearance</div>
              <div className="insp-kv"><span>Fill</span><div className="color-row"><input type="color" value={/^#[0-9a-f]{6}$/i.test(project.artboard.fill) ? project.artboard.fill : '#3b3b3b'} aria-label="Artboard fill" onChange={(e) => patchArtboard({ fill: e.target.value }, `Artboard fill → ${e.target.value}`)} /><input className="hex-input" value={project.artboard.fill} aria-label="Artboard fill hex" onChange={(e) => patchArtboard({ fill: e.target.value }, `Artboard fill → ${e.target.value}`)} /></div></div>
              <p className="insp-note">Click any layer on the stage or in the Hierarchy to edit it. Press <b>B</b> to add a bone. With the Select tool, drag the square handles to resize and the round handle above the selection to rotate.</p>
              <div className="tags-row"><span>Tags</span><i>PUBLIC</i><i>{project.layers.length} LAYERS</i></div>
            </div>
          )}

          {selectedLayer && (
            <div className="inspector layer-inspector">
              <div className="insp-head">
                <span className="layer-ico">{layerIcon(selectedLayer, 14)}</span>
                <input className="name-input" value={selectedLayer.name} aria-label="Layer name" onChange={(e) => { const v = e.target.value; setProject((p) => ({ ...p, layers: p.layers.map((l) => (l.id === selectedLayer.id ? { ...l, name: v } : l)) })); }} onBlur={(e) => recordChange(`Renamed layer to "${e.target.value}"`, `${selectedLayer.id}:name`)} />
                <button className="insp-icon-btn" onClick={() => duplicateLayer(selectedLayer.id)} title="Duplicate (Ctrl+D)" aria-label="Duplicate layer"><Copy size={13} /></button>
                <button className="insp-icon-btn" onClick={() => deleteLayer(selectedLayer.id)} title="Delete (Del)" aria-label="Delete layer"><Trash2 size={13} /></button>
              </div>
              {selectedLayer.meta?.agent && <div className="agent-chip"><Sparkles size={11} /> {selectedLayer.type === 'image' ? `Generated motion · ${selectedLayer.meta.preset || 'agent'}` : `Agent FX · ${selectedLayer.meta.fxRole || 'layer'}`}</div>}
              {selectedLayer.meta?.agent && selectedLayer.meta.tracks && <p className="insp-note">This motion was generated by the local agent. Every property below is a normal, editable layer + keyframes.</p>}

              <div className="insp-section">
                <h4>Transform <small>{selParent ? 'local to parent' : 'artboard'}</small></h4>
                <div className="field-grid">
                  <Field label="X" value={+(localFrame?.x ?? 0).toFixed(1)} onChange={(v) => updateProperty(selectedLayer.id, 'x', v)} />
                  <Field label="Y" value={+(localFrame?.y ?? 0).toFixed(1)} onChange={(v) => updateProperty(selectedLayer.id, 'y', v)} />
                  <Field label={selectedLayer.type === 'bone' ? 'Length' : 'W'} value={+(selectedLayer.w ?? 0).toFixed(1)} min={4} onChange={(v) => updateProperty(selectedLayer.id, 'w', Math.max(4, v))} />
                  <Field label="H" value={+(selectedLayer.h ?? 0).toFixed(1)} min={2} onChange={(v) => updateProperty(selectedLayer.id, 'h', Math.max(2, v))} />
                  <Field label="Rotation" value={+(localFrame?.rotation ?? 0).toFixed(1)} step={1} suffix="°" onChange={(v) => updateProperty(selectedLayer.id, 'rotation', v)} />
                  <Field label="Corner" value={selectedLayer.radius || 0} min={0} disabled={selectedLayer.type !== 'shape' && selectedLayer.type !== 'image'} onChange={(v) => updateProperty(selectedLayer.id, 'radius', Math.max(0, v))} />
                </div>
                <div className="range-row" style={{ marginTop: 8 }}>
                  <span>Opacity</span>
                  <input type="range" min={0} max={1} step={0.01} value={clamp(localFrame?.opacity ?? 1, 0, 1)} aria-label="Opacity" onChange={(e) => updateProperty(selectedLayer.id, 'opacity', Number(e.target.value), { history: false })} onPointerDown={() => pushHistory()} />
                  <b>{Math.round((localFrame?.opacity ?? 1) * 100)}%</b>
                </div>
                {boundOpacity && <p className="insp-note">Opacity is driven by <b>{boundOpacity.vm.name}.{boundOpacity.prop.name}</b> (currently {String(boundOpacity.prop.value)}) — remove the binding in the Data panel to edit it here.</p>}
                {selWorld && <p className="insp-note">World: {Math.round(selWorld.x)}, {Math.round(selWorld.y)} · {selWorld.rot.toFixed(1)}°{selectedLayer.parentId ? ' — moves with its parent and IK.' : ''}</p>}
              </div>

              <div className="insp-section rig-section">
                <h4><span className="h4-ico"><Bone size={12} /> Rig</span><small>{bones.length} bone{bones.length === 1 ? '' : 's'}</small></h4>
                <label className="insp-field">
                  <span>Parent</span>
                  <select value={selectedLayer.parentId || ''} aria-label="Parent layer" onChange={(e) => setParent(selectedLayer.id, e.target.value || null)}>
                    <option value="">Artboard (no parent)</option>
                    {parentOptions.map((l) => <option key={l.id} value={l.id}>{l.type === 'bone' ? '◆ ' : ''}{l.name}{(l.parentId ? ' (child)' : '')}</option>)}
                  </select>
                </label>
                <p className="insp-note">Parented layers follow their parent&apos;s position, rotation and scale. The layer keeps its place on screen when you change the parent.</p>
                {selectedLayer.type === 'bone' && (
                  <>
                    <div className="rig-list">
                      {childBones.length === 0 && <p className="rig-empty">No child bones yet. Add one to build a chain.</p>}
                      {childBones.map((c) => (
                        <div className="rig-row" key={c.id}>
                          <button className="rig-pick" onClick={() => setSelectedId(c.id)} title={`Select ${c.name}`}><Bone size={11} /> {c.name}</button>
                          {selectedLayer.ik?.lowerId === c.id
                            ? <em className="rig-on">IK lower</em>
                            : <button className="rig-btn" onClick={() => { const tgt = ikTargetOptions.find((l) => l.type !== 'bone') || ikTargetOptions[0]; if (!tgt) { notify('Add another layer to use as the IK target'); return; } setBoneIK(selectedLayer.id, c.id, tgt.id, 1); log(`IK chain: "${selectedLayer.name}" → "${c.name}" aims at "${tgt.name}"`); }}>Use as IK</button>}
                        </div>
                      ))}
                    </div>
                    <button className="mini-ghost rig-add" onClick={() => addBone(selectedLayer.id)} aria-label="Add child bone"><Plus size={12} /> Add child bone</button>
                  </>
                )}
                {ikActive && (
                  <div className="ik-config">
                    <label className="insp-field">
                      <span>IK target</span>
                      <select value={ikActive.targetId || ''} aria-label="IK target" onChange={(e) => setBoneIK(selParent.id, selectedLayer.id, e.target.value || null, ikActive.bend ?? 1)}>
                        {ikTargetOptions.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                      </select>
                    </label>
                    <label className="insp-field">
                      <span>Bend</span>
                      <select value={ikActive.bend ?? 1} aria-label="IK bend direction" onChange={(e) => setBoneIK(selParent.id, selectedLayer.id, ikActive.targetId, Number(e.target.value))}>
                        <option value={1}>Positive</option><option value={-1}>Negative</option>
                      </select>
                    </label>
                    <p className="insp-note">Two-bone IK: &quot;{selParent.name}&quot; + &quot;{selectedLayer.name}&quot; bend so this bone&apos;s tip reaches the target. Drag the target (or animate it) and the chain follows.</p>
                    <button className="mini-ghost rig-add" onClick={() => setBoneIK(selParent.id, selectedLayer.id, null)}><Unlink size={12} /> Remove IK</button>
                  </div>
                )}
                {selectedLayer.type !== 'bone' && !selParent && <button className="mini-ghost rig-add" onClick={() => addBone()}><Bone size={12} /> Add a bone to the rig</button>}
              </div>

              {selectedLayer.type === 'text' && (
                <div className="insp-section">
                  <h4>Text</h4>
                  <textarea className="text-input" value={selectedLayer.text || ''} aria-label="Text content" onChange={(e) => updateProperty(selectedLayer.id, 'text', e.target.value)} rows={2} />
                  <div className="field-grid">
                    <Field label="Size" value={selectedLayer.fontSize || 34} min={6} onChange={(v) => updateProperty(selectedLayer.id, 'fontSize', clamp(v, 6, 400))} />
                    <Field label="Weight" value={selectedLayer.fontWeight || 700} step={100} min={100} onChange={(v) => updateProperty(selectedLayer.id, 'fontWeight', clamp(v, 100, 900))} />
                  </div>
                </div>
              )}

              {(selectedLayer.type === 'shape' || selectedLayer.type === 'particle' || selectedLayer.type === 'path') && (
                <div className="insp-section">
                  <h4>Fill</h4>
                  <div className="color-row">
                    <input type="color" value={/^#[0-9a-f]{6}$/i.test(selectedLayer.fill || '') ? selectedLayer.fill : '#ff6a1a'} aria-label="Fill color" onChange={(e) => updateProperty(selectedLayer.id, 'fill', e.target.value, { history: false })} onPointerDown={() => pushHistory()} />
                    <input className="hex-input" value={selectedLayer.fill || ''} aria-label="Fill hex" onChange={(e) => updateProperty(selectedLayer.id, 'fill', e.target.value)} />
                  </div>
                </div>
              )}
              {selectedLayer.type === 'text' && (
                <div className="insp-section">
                  <h4>Fill</h4>
                  <div className="color-row">
                    <input type="color" value={/^#[0-9a-f]{6}$/i.test(selectedLayer.fill || '') ? selectedLayer.fill : '#f4f4ff'} aria-label="Text color" onChange={(e) => updateProperty(selectedLayer.id, 'fill', e.target.value, { history: false })} onPointerDown={() => pushHistory()} />
                    <input className="hex-input" value={selectedLayer.fill || ''} aria-label="Fill hex" onChange={(e) => updateProperty(selectedLayer.id, 'fill', e.target.value)} />
                  </div>
                </div>
              )}

              {selectedLayer.type !== 'image' && selectedLayer.type !== 'bone' && (
                <div className="insp-section">
                  <h4>Stroke</h4>
                  <div className="color-row">
                    <input type="color" value={/^#[0-9a-f]{6}$/i.test(selectedLayer.stroke || '') ? selectedLayer.stroke : '#f4f4ff'} aria-label="Stroke color" onChange={(e) => updateProperty(selectedLayer.id, 'stroke', e.target.value, { history: false })} onPointerDown={() => pushHistory()} />
                    <input className="hex-input" value={selectedLayer.stroke || 'none'} aria-label="Stroke hex" onChange={(e) => updateProperty(selectedLayer.id, 'stroke', e.target.value)} />
                    <div className="insp-field" style={{ width: 66 }}><Field label="" value={selectedLayer.strokeWidth || 0} min={0} onChange={(v) => updateProperty(selectedLayer.id, 'strokeWidth', Math.max(0, v))} /></div>
                  </div>
                </div>
              )}

              {selectedLayer.type === 'image' && (
                <div className="insp-section">
                  <h4>Image <small>crop from source</small></h4>
                  <div className="field-grid">
                    <Field label="Src X" value={Math.round(selectedLayer.crop?.x ?? 0)} min={0} onChange={(v) => updateProperty(selectedLayer.id, 'crop', { ...(selectedLayer.crop || { y: 0, w: 0, h: 0 }), x: Math.max(0, v) })} />
                    <Field label="Src Y" value={Math.round(selectedLayer.crop?.y ?? 0)} min={0} onChange={(v) => updateProperty(selectedLayer.id, 'crop', { ...(selectedLayer.crop || { x: 0, w: 0, h: 0 }), y: Math.max(0, v) })} />
                    <Field label="Src W" value={Math.round(selectedLayer.crop?.w ?? 0)} min={0} onChange={(v) => updateProperty(selectedLayer.id, 'crop', { ...(selectedLayer.crop || { x: 0, y: 0, h: 0 }), w: Math.max(0, v) })} />
                    <Field label="Src H" value={Math.round(selectedLayer.crop?.h ?? 0)} min={0} onChange={(v) => updateProperty(selectedLayer.id, 'crop', { ...(selectedLayer.crop || { x: 0, y: 0, w: 0 }), h: Math.max(0, v) })} />
                  </div>
                  {selectedLayer.crop
                    ? <p className="insp-note">Drawing the {Math.round(selectedLayer.crop.w)}×{Math.round(selectedLayer.crop.h)} region at ({Math.round(selectedLayer.crop.x)}, {Math.round(selectedLayer.crop.y)}) of the source bitmap. <button className="mini-ghost" onClick={() => updateProperty(selectedLayer.id, 'crop', null)}>Use whole image</button></p>
                    : <p className="insp-note">Whole image. Set Src W/H (and X/Y) to slice one sheet image into separate layers — corner radius is editable above, and the bitmap is stored inside the project so exports stay self-contained.</p>}
                </div>
              )}

              <div className="insp-section">
                <h4>Animate <small>{anim.name}</small></h4>
                <div className="key-row">
                  {[{ key: 'x', label: 'X' }, { key: 'y', label: 'Y' }, { key: 'rotation', label: 'Rot' }, { key: 'opacity', label: 'Opac' }].map((r) => (
                    <button key={r.key} className={`key-btn ${hasKey(r.key) ? 'on' : ''}`} onClick={() => toggleKey({ key: r.key, label: r.label === 'Rot' ? 'Rotation' : r.label === 'Opac' ? 'Opacity' : r.label === 'X' ? 'X Position' : 'Y Position' })} title={`${hasKey(r.key) ? 'Remove' : 'Add'} ${r.label} keyframe at ${(playheadMs / 1000).toFixed(2)}s`} aria-label={`${hasKey(r.key) ? 'Remove' : 'Add'} ${r.label} keyframe`}><Diamond size={10} fill={hasKey(r.key) ? 'currentColor' : 'none'} /> {r.label}</button>
                  ))}
                </div>
                <p className="insp-note">Keys are written to &quot;{anim.name}&quot; at the playhead. Switch to <b>Animate</b> to scrub, retime and choose easing per key.</p>
              </div>

              <div className="insp-section" style={{ borderBottom: 0 }}>
                <h4>Arrange</h4>
                <div className="arrange-row">
                  <button onClick={() => reorderLayer(selectedLayer.id, -1)} title="Bring forward" aria-label="Bring forward"><ChevronLeft size={12} style={{ transform: 'rotate(90deg)' }} /> Forward</button>
                  <button onClick={() => reorderLayer(selectedLayer.id, 1)} title="Send backward" aria-label="Send backward"><ChevronRight size={12} style={{ transform: 'rotate(90deg)' }} /> Backward</button>
                  <button onClick={() => duplicateLayer(selectedLayer.id)} title="Duplicate" aria-label="Duplicate"><Copy size={12} /></button>
                  <button className="danger" onClick={() => deleteLayer(selectedLayer.id)} title="Delete" aria-label="Delete"><Trash2 size={12} /></button>
                </div>
              </div>
            </div>
          )}

          {!selectedLayer && selectedId !== ARTBOARD_ID && (
            <div className="inspector inspector-empty">
              <div className="insp-title">Nothing selected</div>
              <p className="insp-note">Click a layer on the stage or in the Hierarchy, or select the Artboard to edit its size and fill.</p>
              <div className="doc-summary">
                <div><b>{project.layers.length}</b><span>layers</span></div>
                <div><b>{bones.length}</b><span>bones</span></div>
                <div><b>{totalKeys}</b><span>keyframes</span></div>
                <div><b>{project.animations.length}</b><span>animations</span></div>
              </div>
              <button className="side-btn" onClick={() => setSelectedId(ARTBOARD_ID)}><Frame size={13} /> Select artboard</button>
              <p className="insp-note" style={{ marginTop: 12 }}>Shortcuts: <b>V</b> select · <b>R</b> rect · <b>T</b> text · <b>P</b> pen · <b>B</b> bone · <b>Space</b> play · <b>G</b> console · <b>Ctrl+S</b> save.</p>
            </div>
          )}
        </div>
      </div>

      {/* ================= status bar ================= */}
      <div className="statusbar">
        <button className={statusPanel === 'console' ? 'active' : ''} onClick={() => setStatusPanel((p) => (p === 'console' ? null : 'console'))} title="Console (G) — run JavaScript against the live document" aria-label="Toggle console"><Terminal size={13} /> Console</button>
        <button className={statusPanel === 'problems' ? 'active' : ''} onClick={() => setStatusPanel((p) => (p === 'problems' ? null : 'problems'))} title="Problems — live validation of artboard, layers, keys, rig, bindings and state machine" aria-label="Toggle problems"><AlertTriangle size={13} /> Problems <i className={`count ${problemCount ? 'has' : 'zero'}`}>{problemCount}</i></button>
        <button className={statusPanel === 'changes' ? 'active' : ''} onClick={() => setStatusPanel((p) => (p === 'changes' ? null : 'changes'))} title="Changes — what you edited, newest first" aria-label="Toggle changes"><GitBranch size={13} /> Changes</button>
        <button className={statusPanel === 'testing' ? 'active' : ''} onClick={() => setStatusPanel((p) => (p === 'testing' ? null : 'testing'))} title="Testing — preview checks run against this document" aria-label="Toggle testing"><FlaskConical size={13} /> Testing</button>
        <button className={statusPanel === 'audio' ? 'active' : ''} onClick={() => setStatusPanel((p) => (p === 'audio' ? null : 'audio'))} title="Audio — waveform, timeline sync and events" aria-label="Toggle audio"><Volume2 size={13} /> Audio {audio && <i className="sb-dot" />}</button>
        <span className="sb-spacer" />
        <span className="sb-info">{selectedLayer ? `${selectedLayer.name}${selParent ? ` · parent ${selParent.name}` : ''} · ${Math.round(localFrame?.x ?? 0)}, ${Math.round(localFrame?.y ?? 0)}` : selectedId === ARTBOARD_ID ? `${project.artboard.name} · ${project.artboard.width} × ${project.artboard.height}` : `${project.layers.length} layers · ${bones.length} bone${bones.length === 1 ? '' : 's'} · ${totalKeys} keyframes`}</span>
        <button onClick={() => setModal('shortcuts')} title="Keyboard shortcuts" aria-label="Keyboard shortcuts" className="sb-icon">?</button>
      </div>

      <input ref={audioInputRef} className="visually-hidden" type="file" accept="audio/*" aria-label="Import audio file" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleAudioFile(f); e.target.value = ''; }} />

      {modal && (
        <div className="modal-backdrop" role="presentation" onPointerDown={(e) => { if (e.target === e.currentTarget) setModal(null); }}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={modal === 'export' ? 'Export project' : modal === 'files' ? 'Files' : modal === 'publish' ? 'Publish' : 'Keyboard shortcuts'}>
            {modal === 'export' && (
              <>
                <div className="modal-head">
                  <div><h3>Export &quot;{project.name}&quot;</h3><p>Download the document JSON, a readable RML description, or a self-contained HTML player that runs the state machine, bindings, rig and keyframes without this editor.</p></div>
                  <button onClick={() => setModal(null)} aria-label="Close export dialog"><X size={16} /></button>
                </div>
                <div className="modal-tabs" role="tablist" aria-label="Export format">
                  <button role="tab" aria-selected={exportTab === 'json'} className={exportTab === 'json' ? 'on' : ''} onClick={() => setExportTab('json')}><FileJson size={13} /> project.json</button>
                  <button role="tab" aria-selected={exportTab === 'rml'} className={exportTab === 'rml' ? 'on' : ''} onClick={() => setExportTab('rml')}><Braces size={13} /> project.rml</button>
                  <button role="tab" aria-selected={exportTab === 'player'} className={exportTab === 'player' ? 'on' : ''} onClick={() => setExportTab('player')}><Code2 size={13} /> player.html</button>
                  <span>{exportText.length.toLocaleString()} chars</span>
                </div>
                <textarea className="export-area" readOnly value={exportText} aria-label="Export output" spellCheck={false} />
                <div className="modal-actions">
                  {exportTab === 'player' && <button className="mini-ghost" onClick={() => { const blob = new Blob([exportText], { type: 'text/html' }); const url = URL.createObjectURL(blob); window.open(url, '_blank', 'noopener'); window.setTimeout(() => URL.revokeObjectURL(url), 30000); }}><Play size={13} /> Preview in new tab</button>}
                  <button className="mini-ghost" onClick={() => copyText(exportText, `${exportName} copied to clipboard`)}><Copy size={13} /> Copy</button>
                  <button className="mini-primary" onClick={() => { download(exportName, exportText, exportTab === 'player' ? 'text/html' : exportTab === 'rml' ? 'application/xml' : 'application/json'); notify(`Downloaded ${exportName}`); }}><Download size={13} /> Download {exportName}</button>
                </div>
              </>
            )}

            {modal === 'files' && (
              <>
                <div className="modal-head">
                  <div><h3>Files in this browser</h3><p>Documents are saved to browser storage on this device — no account needed. Use Export for portable copies.</p></div>
                  <button onClick={() => setModal(null)} aria-label="Close files dialog"><X size={16} /></button>
                </div>
                <div className="file-save-row">
                  <input className="name-input" value={project.name} aria-label="Document name" onChange={(e) => { const v = e.target.value; setProject((p) => ({ ...p, name: v })); }} placeholder="Document name" />
                  <button className="mini-primary" onClick={() => { if (saveDoc()) { setFilesList(Object.values(readLS(LS_FILES, {})).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))); } }}><Save size={13} /> Save current</button>
                  <button className="mini-ghost" onClick={() => { newFile(); setModal(null); }}><Plus size={13} /> New blank</button>
                </div>
                {filesList.length === 0 ? (
                  <div className="file-empty"><FileJson size={22} /><b>No saved files yet</b><span>Press &quot;Save current&quot; (or Ctrl+S) and this document appears here.</span></div>
                ) : (
                  <div className="file-list">
                    {filesList.map((f) => (
                      <div className={`file-row ${f.slug === docSlug ? 'on' : ''}`} key={f.slug}>
                        <FileJson size={15} />
                        <div><b>{f.name}</b><small>{f.slug} · {f.project.layers?.length || 0} layers · {f.project.animations?.length || 1} animations · saved {f.updatedAt ? new Date(f.updatedAt).toLocaleString() : '—'}</small></div>
                        <button className="mini-primary" onClick={() => openFile(f.slug)}>Open</button>
                        <button className="mini-ghost" onClick={() => deleteSavedFile(f.slug)} title="Delete saved file" aria-label={`Delete saved file ${f.name}`}><Trash2 size={13} /></button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {modal === 'publish' && (
              <>
                <div className="modal-head">
                  <div><h3>Publish &quot;{project.name}&quot;</h3><p>This is a local build with no backend: publishing saves the document here and creates a self-contained link (or a local file link) anyone can open to run the player.</p></div>
                  <button onClick={() => setModal(null)} aria-label="Close publish dialog"><X size={16} /></button>
                </div>
                <div className="publish-card">
                  <div className="avatar-wrap"><span className="avatar-mini">DB</span></div>
                  <div><b>{project.name}</b><small>{project.artboard.width}×{project.artboard.height} artboard · {sm.name} · {sm.transitions.length} transition{sm.transitions.length === 1 ? '' : 's'}</small></div>
                  <span className="public-badge"><i /> Local build</span>
                </div>
                <div className="publish-stats">
                  <div><b>{project.layers.length}</b><span>Layers</span></div>
                  <div><b>{totalKeys}</b><span>Keyframes</span></div>
                  <div><b>{project.animations.length}</b><span>States</span></div>
                </div>
                <p className="insp-note" style={{ marginTop: 12 }}>The snapshot link embeds the whole document (base64 of the project JSON) when the URL stays under 7,500 characters, so it opens anywhere without a server. Larger documents — those with embedded images — publish as a link to the copy saved in this browser instead; use <b>Export → player.html</b> for a self-contained file you can share.</p>
                {publishedLink && (
                  <input className="publish-link" readOnly value={publishedLink} aria-label="Published link" onFocus={(e) => e.target.select()} />
                )}
                <div className="modal-actions">
                  {publishedLink && <button className="mini-ghost" onClick={() => copyText(publishedLink, 'Link copied')}><Copy size={13} /> Copy link</button>}
                  {publishedLink && <button className="mini-ghost" onClick={() => window.open(publishedLink, '_blank', 'noopener')}><Play size={13} /> Open player</button>}
                  <button className="mini-primary" onClick={publishDoc}><Share2 size={13} /> Publish &amp; copy link</button>
                </div>
              </>
            )}

            {modal === 'shortcuts' && (
              <>
                <div className="modal-head">
                  <div><h3>Keyboard shortcuts</h3><p>Shortcuts are ignored while you type in a field.</p></div>
                  <button onClick={() => setModal(null)} aria-label="Close shortcuts dialog"><X size={16} /></button>
                </div>
                <div className="shortcut-grid">
                  {[['V', 'Select tool'], ['R', 'Rectangle tool'], ['S', 'Star tool'], ['T', 'Text tool'], ['P', 'Pen tool'], ['I', 'Place image'], ['B', 'Add bone'], ['A', 'Animate mode'], ['Enter', 'Finish pen path'], ['Esc', 'Cancel draft / close'], ['Space', 'Play / pause'], ['Del', 'Delete selected layer'], ['G', 'Console'], ['Ctrl+Z', 'Undo'], ['Ctrl+Shift+Z', 'Redo'], ['Ctrl+D', 'Duplicate layer'], ['Ctrl+S', 'Save to browser'], ['Drag key', 'Retime keyframe'], ['Shift+drag', 'Snap rotate 15° / keep aspect']].map(([k, label]) => (
                    <div key={k}><kbd>{k}</kbd>{label}</div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {toast && <div className="toast" role="status"><Check size={14} /> {toast}</div>}
    </div>
  );
}
