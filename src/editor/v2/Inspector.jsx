// Inspector: artboard properties when nothing is selected; otherwise node transform, geometry,
// paints (solid / linear / radial gradients, dash, trim, feather) and the keyframe ease editor.
// Animatable fields carry a keyframe diamond (add/remove a key at the playhead in Animate mode).
import { useState, useEffect } from 'react';
import { Diamond, Plus, Trash2, Eye, EyeOff, Link2, Unlink, PenTool, Copy, ArrowUp, ArrowDown, ArrowUpToLine, ArrowDownToLine } from 'lucide-react';
import * as S from '../scene/index.js';
import { useEditor, fmt, deg, rad, nodeTypeLabel } from './ctx.js';

// ---------------------------------------------------------------------------------------------
// Primitive inputs
// ---------------------------------------------------------------------------------------------
export function TextInput({ value, onCommit, className = '', placeholder, mono, id, title }) {
  const [txt, setTxt] = useState(() => (value == null ? '' : String(value)));
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setTxt(value == null ? '' : String(value)); }, [value, focus]);
  return (
    <input
      className={`v2-input ${mono ? 'mono' : ''} ${className}`}
      value={txt}
      id={id}
      title={title}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(e) => setTxt(e.target.value)}
      onFocus={() => setFocus(true)}
      onBlur={() => { setFocus(false); if (txt !== String(value ?? '')) onCommit(txt); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') { setTxt(value == null ? '' : String(value)); setFocus(false); e.currentTarget.blur(); }
      }}
    />
  );
}

export function NumInput({ value, onCommit, digits = 2, min, max, step, className = '', disabled, id, title, onLive }) {
  const show = (v) => (typeof v === 'number' && Number.isFinite(v) ? fmt(v, digits) : '');
  const [txt, setTxt] = useState(() => show(value));
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setTxt(show(value)); }, [value, focus, digits]);
  const clamp = (n) => {
    let r = n;
    if (min != null) r = Math.max(min, r);
    if (max != null) r = Math.min(max, r);
    return r;
  };
  const commit = () => {
    const n = parseFloat(txt.replace(',', '.'));
    if (Number.isFinite(n)) { const c = clamp(n); onCommit(c); setTxt(show(c)); }
    else setTxt(show(value));
  };
  const nudge = (dir) => {
    const s = (step ?? 1) * (dir > 0 ? 1 : -1);
    const base = typeof value === 'number' ? value : 0;
    const c = clamp(Math.round((base + s) * 1e6) / 1e6);
    onCommit(c); setTxt(show(c));
  };
  return (
    <span className={`v2-numwrap ${disabled ? 'disabled' : ''}`}>
      <input
        className={`v2-input v2-num ${className}`}
        value={txt}
        disabled={disabled}
        id={id}
        title={title}
        inputMode="decimal"
        spellCheck={false}
        onChange={(e) => { setTxt(e.target.value); if (onLive) { const n = parseFloat(e.target.value.replace(',', '.')); if (Number.isFinite(n)) onLive(clamp(n)); } }}
        onFocus={() => setFocus(true)}
        onBlur={() => { setFocus(false); commit(); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape') { setTxt(show(value)); setFocus(false); e.currentTarget.blur(); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); nudge(e.shiftKey ? 10 : 1); }
          else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(e.shiftKey ? -10 : -1); }
        }}
      />
    </span>
  );
}

export function Select({ value, options, onChange, className = '', id, title, dataSm }) {
  return (
    <select className={`v2-select ${className}`} value={value ?? ''} id={id} title={title} data-sm={dataSm} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
    </select>
  );
}

function KeyDiamond({ objId, prop }) {
  const store = useEditor();
  const s = store.state;
  if (!objId || !prop || !s.animId) return <span className="v2-keyd-spacer" />;
  const animated = store.isAnimated(objId, prop);
  const at = store.isKeyAt(objId, prop, s.frame);
  if (s.mode !== 'animate' && !animated) return <span className="v2-keyd-spacer" />;
  return (
    <button
      className={`v2-keyd ${animated ? 'anim' : ''} ${at ? 'on' : ''}`}
      title={at ? `Remove ${prop} key at frame ${Math.round(s.frame)}` : `Key ${prop} at frame ${Math.round(s.frame)}`}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); store.toggleKey(objId, prop); }}
      tabIndex={-1}
    >
      <Diamond size={9} strokeWidth={2.2} fill={at ? 'currentColor' : 'none'} />
    </button>
  );
}

function Row({ label, objId, prop, children, title, wide }) {
  return (
    <div className={`v2-field ${wide ? 'wide' : ''}`} title={title}>
      <span className="v2-field-label">
        <KeyDiamond objId={objId} prop={prop} />
        <span className="v2-field-text">{label}</span>
      </span>
      <span className="v2-field-ctl">{children}</span>
    </div>
  );
}

/** Numeric field bound to an animatable (objId, prop) or a custom commit. */
function Num({ label, objId, prop, value, onCommit, digits = 2, min, max, step, suffix, title, disabled }) {
  const store = useEditor();
  const commit = onCommit || ((v) => store.setProp(objId, prop, v));
  return (
    <Row label={label} objId={objId} prop={prop} title={title}>
      <NumInput value={value} onCommit={commit} digits={digits} min={min} max={max} step={step} disabled={disabled} />
      {suffix && <span className="v2-suffix">{suffix}</span>}
    </Row>
  );
}

export function ColorInput({ value, onCommit }) {
  const c = S.parseColor(value);
  const hex = c ? S.formatColor({ r: c.r, g: c.g, b: c.b, a: 1 }).slice(0, 7) : '#000000';
  return (
    <span className="v2-colorfield">
      <input type="color" value={hex} onChange={(e) => onCommit(e.target.value)} />
      <TextInput value={value || ''} mono onCommit={(v) => { const t = v.trim(); if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(t)) onCommit(t); }} />
    </span>
  );
}

function ColorRow({ label, objId, prop, value }) {
  const store = useEditor();
  return (
    <Row label={label} objId={objId} prop={prop}>
      <ColorInput value={value} onCommit={(v) => store.setProp(objId, prop, v)} />
    </Row>
  );
}

function Section({ title, children, right, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`v2-section ${open ? '' : 'closed'}`}>
      <div className="v2-section-head" onClick={() => setOpen(!open)}>
        <span className="v2-section-caret">{open ? '▾' : '▸'}</span>
        <span className="v2-section-title">{title}</span>
        <span className="v2-section-right" onClick={(e) => e.stopPropagation()}>{right}</span>
      </div>
      {open && <div className="v2-section-body">{children}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Artboard panel (no selection)
// ---------------------------------------------------------------------------------------------
function ArtboardPanel() {
  const store = useEditor();
  const doc = store.state.doc;
  const ab = doc.artboard;
  const count = Object.keys(doc.nodes).length;
  return (
    <div className="v2-insp-body">
      <Section title="Artboard">
        <Row label="Name">
          <TextInput value={doc.name || ''} onCommit={(v) => { const n = v.trim() || 'Artboard'; store.update((d) => { d.name = n; }); }} />
        </Row>
        <Row label="Size">
          <NumInput value={ab.width} digits={0} min={16} max={8192} step={1} onCommit={(v) => store.setArtboard({ width: Math.round(v) })} />
          <span className="v2-x">×</span>
          <NumInput value={ab.height} digits={0} min={16} max={8192} step={1} onCommit={(v) => store.setArtboard({ height: Math.round(v) })} />
        </Row>
        <Row label="Origin">
          <NumInput value={ab.originX || 0} digits={0} step={1} onCommit={(v) => store.setArtboard({ originX: v })} />
          <span className="v2-x">,</span>
          <NumInput value={ab.originY || 0} digits={0} step={1} onCommit={(v) => store.setArtboard({ originY: v })} />
        </Row>
      </Section>
      <Section title="Background">
        <Row label="Fill">
          <ColorInput value={ab.fill || '#000000'} onCommit={(v) => store.setArtboard({ fill: v })} />
        </Row>
        <div className="v2-btn-row">
          <button className="v2-btn" onClick={() => store.setArtboard({ fill: '#2b2b2e' })}><span className="v2-swatch" style={{ background: '#2b2b2e' }} />Dark</button>
          <button className="v2-btn" onClick={() => store.setArtboard({ fill: '#ffffff' })}><span className="v2-swatch" style={{ background: '#ffffff' }} />Light</button>
          <button className="v2-btn" onClick={() => store.setArtboard({ fill: '#57a5e0' })}><span className="v2-swatch" style={{ background: '#57a5e0' }} />Blue</button>
        </div>
      </Section>
      <Section title="Document">
        <div className="v2-kv"><span>Scene objects</span><b>{count}</b></div>
        <div className="v2-kv"><span>Animations</span><b>{doc.animations.length}</b></div>
        <div className="v2-kv"><span>Format</span><b>v{doc.version}</b></div>
        <div className="v2-hint">Nothing is selected. Pick a layer in the Hierarchy or on the stage to edit its properties, or draw a new shape with the tools.</div>
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------
// Vertex properties for the point picked in node-edit mode (stage.js sets state.vertSel).
const VERTEX_TYPES = [
  { value: 'straight', label: 'Straight (rounded corner)' },
  { value: 'mirrored', label: 'Mirrored bezier' },
  { value: 'asymmetric', label: 'Asymmetric bezier' },
  { value: 'detached', label: 'Detached handles' },
];
const VERTEX_KEYS = ['rotation', 'distance', 'inRotation', 'inDistance', 'outRotation', 'outDistance', 'radius'];

function VertexEditor({ shape, path, vi }) {
  const store = useEditor();
  const v = path.vertices?.[vi];
  if (!v) return null;
  const type = v.type || 'straight';
  const patch = (fn) => store.update((d) => {
    const np = d.nodes[shape.id]?.paths.find((x) => x.id === path.id);
    const nv = np?.vertices?.[vi]; if (nv) fn(nv);
  });
  const setV = (prop, value) => patch((nv) => { nv[prop] = value; });
  const setType = (t) => patch((nv) => {
    const cur = nv.type || 'straight';
    if (cur === t) return;
    const rot = cur === 'straight' ? 0 : cur === 'detached' ? (nv.outRotation ?? 0) : (nv.rotation ?? 0);
    const outD = cur === 'straight' ? 24 : cur === 'detached' ? (nv.outDistance ?? 24) : cur === 'asymmetric' ? (nv.outDistance ?? 24) : (nv.distance ?? 24);
    const inD = cur === 'straight' ? 24 : cur === 'detached' ? (nv.inDistance ?? 24) : cur === 'asymmetric' ? (nv.inDistance ?? 24) : (nv.distance ?? 24);
    const inRot = cur === 'detached' ? (nv.inRotation ?? rot + Math.PI) : rot + Math.PI;
    for (const k of VERTEX_KEYS) delete nv[k];
    nv.type = t;
    if (t === 'straight') nv.radius = 0;
    else if (t === 'mirrored') { nv.rotation = rot; nv.distance = outD; }
    else if (t === 'asymmetric') { nv.rotation = rot; nv.inDistance = inD; nv.outDistance = outD; }
    else if (t === 'detached') { nv.inRotation = inRot; nv.inDistance = inD; nv.outRotation = rot; nv.outDistance = outD; }
  });
  const f = (label, prop, o = {}) => (
    <Num key={prop} label={label} value={v[prop] ?? 0} onCommit={(val) => setV(prop, val)} {...o} />
  );
  return (
    <div className="v2-vertex" data-vertex={vi} data-vertex-type={type}>
      <div className="v2-kv"><span>Vertex {vi + 1} of {path.vertices.length}</span><b>{type}</b></div>
      <Row label="Type"><Select value={type} options={VERTEX_TYPES} onChange={setType} /></Row>
      <div className="v2-grid2">
        {f('X', 'x', { step: 1, digits: 2 })}
        {f('Y', 'y', { step: 1, digits: 2 })}
      </div>
      {type === 'straight' && f('Radius', 'radius', { min: 0, step: 1, digits: 2, title: 'Corner rounding radius' })}
      {type === 'mirrored' && (
        <div className="v2-grid2">
          <Num label="Angle" value={deg(v.rotation ?? 0)} step={5} digits={1} suffix="°" onCommit={(val) => setV('rotation', rad(val))} />
          {f('Length', 'distance', { min: 0, step: 1, digits: 1 })}
        </div>
      )}
      {type === 'asymmetric' && (
        <>
          <Num label="Angle" value={deg(v.rotation ?? 0)} step={5} digits={1} suffix="°" onCommit={(val) => setV('rotation', rad(val))} />
          <div className="v2-grid2">
            {f('In length', 'inDistance', { min: 0, step: 1, digits: 1 })}
            {f('Out length', 'outDistance', { min: 0, step: 1, digits: 1 })}
          </div>
        </>
      )}
      {type === 'detached' && (
        <>
          <div className="v2-grid2">
            <Num label="In angle" value={deg(v.inRotation ?? 0)} step={5} digits={1} suffix="°" onCommit={(val) => setV('inRotation', rad(val))} />
            {f('In length', 'inDistance', { min: 0, step: 1, digits: 1 })}
          </div>
          <div className="v2-grid2">
            <Num label="Out angle" value={deg(v.outRotation ?? 0)} step={5} digits={1} suffix="°" onCommit={(val) => setV('outRotation', rad(val))} />
            {f('Out length', 'outDistance', { min: 0, step: 1, digits: 1 })}
          </div>
        </>
      )}
    </div>
  );
}

function GeometrySection({ shape }) {
  const store = useEditor();
  const s = store.state;
  const p = shape.paths?.[0];
  if (!p) return null;
  const g = (label, prop, o = {}) => (
    <Num key={prop} label={label} objId={p.id} prop={prop} value={store.getProp(p.id, prop)} {...o} />
  );
  const patchPath = (patch) => store.update((d) => { const np = d.nodes[shape.id]?.paths.find((x) => x.id === p.id); if (np) Object.assign(np, patch); });
  const type = p.type;
  let body = null;
  if (type === 'rect') {
    const linked = p.linkCornerRadius !== false;
    const setAll = (v) => { for (const k of ['cornerRadiusTL', 'cornerRadiusTR', 'cornerRadiusBL', 'cornerRadiusBR']) store.setProp(p.id, k, v); };
    body = (
      <>
        {g('Width', 'width', { min: 0.01, step: 1 })}
        {g('Height', 'height', { min: 0.01, step: 1 })}
        {linked
          ? <Num label="Corner radius" objId={p.id} prop="cornerRadiusTL" value={store.getProp(p.id, 'cornerRadiusTL')} min={0} step={1} onCommit={(v) => { store.begin(); setAll(v); }} />
          : g('Corner TL', 'cornerRadiusTL', { min: 0, step: 1 })}
        {!linked && g('Corner TR', 'cornerRadiusTR', { min: 0, step: 1 })}
        {!linked && g('Corner BL', 'cornerRadiusBL', { min: 0, step: 1 })}
        {!linked && g('Corner BR', 'cornerRadiusBR', { min: 0, step: 1 })}
        <button
          className="v2-link-btn"
          title={linked ? 'Unlink corner radii' : 'Link corner radii'}
          onClick={() => {
            if (linked) { patchPath({ linkCornerRadius: false }); return; }
            store.begin();
            store.update((d) => {
              const np = d.nodes[shape.id]?.paths.find((x) => x.id === p.id); if (!np) return;
              np.linkCornerRadius = true;
              np.cornerRadiusTR = np.cornerRadiusTL; np.cornerRadiusBL = np.cornerRadiusTL; np.cornerRadiusBR = np.cornerRadiusTL;
            }, { history: false });
          }}
        >
          {linked ? <Link2 size={11} /> : <Unlink size={11} />} {linked ? 'Radii linked' : 'Radii independent'}
        </button>
      </>
    );
  } else if (type === 'ellipse' || type === 'triangle') {
    body = (<>{g('Width', 'width', { min: 0.01, step: 1 })}{g('Height', 'height', { min: 0.01, step: 1 })}</>);
  } else if (type === 'polygon' || type === 'star') {
    body = (
      <>
        {g('Width', 'width', { min: 0.01, step: 1 })}
        {g('Height', 'height', { min: 0.01, step: 1 })}
        {g('Points', 'points', { min: 3, max: 64, step: 1, digits: 0 })}
        {type === 'star' && g('Inner radius', 'innerRadius', { min: 0.01, max: 1, step: 0.01, digits: 3 })}
        {g('Corner radius', 'cornerRadius', { min: 0, step: 1 })}
      </>
    );
  } else if (type === 'points') {
    const nv = (p.vertices || []).length;
    const vs = s.nodeEdit && s.editShapeId === shape.id && s.vertSel && s.vertSel.shapeId === shape.id && s.vertSel.pathId === p.id ? s.vertSel : null;
    body = (
      <>
        <div className="v2-kv"><span>Vertices</span><b>{nv}</b></div>
        {nv >= 3 && (
          <Row label="Closed">
            <input type="checkbox" checked={p.closed !== false} onChange={(e) => patchPath({ closed: e.target.checked })} />
          </Row>
        )}
        <div className="v2-hint">Double-click the shape (or press Enter) to edit vertices and bezier handles on the stage. Pick the pen tool (P) and drag to draw curves.</div>
        {vs ? <VertexEditor shape={shape} path={p} vi={vs.vi} /> : (
          s.nodeEdit && s.editShapeId === shape.id
            ? <div className="v2-hint">Click a vertex or handle on the stage to edit its numeric properties here.</div>
            : null
        )}
      </>
    );
  }
  return (
    <Section
      title={`${nodeTypeLabel(shape)} · Geometry (${type})`}
      right={type === 'points' ? (
        <button
          className={`v2-mini-btn ${s.nodeEdit && s.editShapeId === shape.id ? 'on' : ''}`}
          title="Edit points (Enter)"
          onClick={() => store.set({ nodeEdit: !(s.nodeEdit && s.editShapeId === shape.id), editShapeId: shape.id, sel: [shape.id] })}
        ><PenTool size={11} /> Points</button>
      ) : null}
    >
      {body}
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Paints
// ---------------------------------------------------------------------------------------------
const SOURCE_LABEL = { solid: 'Solid', linear: 'Linear', radial: 'Radial' };

function PaintCard({ shapeId, paint }) {
  const store = useEditor();
  const s = store.state;
  const src = paint.source;
  const isStroke = paint.kind === 'stroke';
  const get = (id, prop) => store.getProp(id, prop);
  const patchPaint = (patch, fn) => store.update((d) => {
    const n = d.nodes[shapeId]; const p = n?.paints.find((x) => x.id === paint.id); if (!p) return;
    if (fn) fn(p); else Object.assign(p, patch);
  });
  const setSourceType = (t) => patchPaint(null, (p) => {
    const cur = p.source; if (cur.type === t) return;
    const c0 = cur.type === 'solid' ? cur.color : (cur.stops?.[0]?.color || '#57a5e0');
    const c1 = cur.type === 'solid' ? '#ffffff' : (cur.stops?.[cur.stops.length - 1]?.color || '#ffffff');
    if (t === 'solid') p.source = S.createSource('solid', { color: c0 });
    else p.source = S.createSource(t, { from: c0, to: c1, startX: t === 'radial' ? -40 : -60, startY: 0, endX: t === 'radial' ? 40 : 60, endY: 0 });
  });
  const addStop = () => patchPaint(null, (p) => {
    const stops = p.source.stops || (p.source.stops = []);
    const sorted = [...stops].sort((a, b) => (a.position || 0) - (b.position || 0));
    const last = sorted[sorted.length - 1];
    const prev = sorted[sorted.length - 2];
    const pos = last ? Math.min(1, prev ? ((prev.position || 0) + (last.position ?? 1)) / 2 : 0.5) : 0.5;
    stops.push({ id: S.newId('gs'), position: pos, color: last ? last.color : '#ffffff' });
  });
  const removeStop = (stopId) => patchPaint(null, (p) => { if ((p.source.stops || []).length > 2) p.source.stops = p.source.stops.filter((x) => x.id !== stopId); });
  const stops = src && src.type !== 'solid' ? [...(src.stops || [])].sort((a, b) => (get(a.id, 'stopPosition') ?? a.position ?? 0) - (get(b.id, 'stopPosition') ?? b.position ?? 0)) : [];

  return (
    <div className={`v2-paint ${isStroke ? 'stroke' : 'fill'}`} data-paint={paint.id} data-paint-kind={paint.kind}>
      <div className="v2-paint-head">
        <span className="v2-paint-dot" />
        <span className="v2-paint-title">{isStroke ? 'Stroke' : 'Fill'}</span>
        <span className="v2-paint-actions">
          <button className={`v2-icon-btn ${paint.visible === false ? 'off' : ''}`} title={paint.visible === false ? 'Show paint' : 'Hide paint'} onClick={() => patchPaint({ visible: paint.visible === false })}>
            {paint.visible === false ? <EyeOff size={12} /> : <Eye size={12} />}
          </button>
          <button className="v2-icon-btn" title="Remove paint" onClick={() => store.update((d) => { const n = d.nodes[shapeId]; if (n) n.paints = n.paints.filter((x) => x.id !== paint.id); })}>
            <Trash2 size={12} />
          </button>
        </span>
      </div>

      <div className="v2-seg v2-source-seg">
        {['solid', 'linear', 'radial'].map((t) => (
          <button key={t} className={src && src.type === t ? 'on' : ''} onClick={() => setSourceType(t)}>{SOURCE_LABEL[t]}</button>
        ))}
      </div>

      {src && src.type === 'solid' && (
        <ColorRow label="Color" objId={src.id} prop="colorValue" value={get(src.id, 'colorValue')} />
      )}
      {src && src.type !== 'solid' && (
        <>
          <Num label={src.type === 'radial' ? 'Center X' : 'Start X'} objId={src.id} prop="startX" value={get(src.id, 'startX')} step={1} />
          <Num label={src.type === 'radial' ? 'Center Y' : 'Start Y'} objId={src.id} prop="startY" value={get(src.id, 'startY')} step={1} />
          <Num label={src.type === 'radial' ? 'Radius X' : 'End X'} objId={src.id} prop="endX" value={get(src.id, 'endX')} step={1} />
          <Num label={src.type === 'radial' ? 'Radius Y' : 'End Y'} objId={src.id} prop="endY" value={get(src.id, 'endY')} step={1} />
          <Num label="Opacity" objId={src.id} prop="opacity" value={get(src.id, 'opacity')} min={0} max={1} step={0.05} digits={2} />
          <div className="v2-stops">
            <div className="v2-stops-head"><span>Stops</span><button className="v2-mini-btn" onClick={addStop}><Plus size={11} /> Add</button></div>
            {stops.map((st) => (
              <div key={st.id} className="v2-stop" data-stop={st.id}>
                <ColorInput value={get(st.id, 'colorValue') ?? st.color} onCommit={(v) => store.setProp(st.id, 'colorValue', v)} />
                <NumInput value={get(st.id, 'stopPosition') ?? st.position} min={0} max={1} step={0.05} digits={3} onCommit={(v) => store.setProp(st.id, 'stopPosition', v)} />
                <button className="v2-icon-btn" title="Remove stop" disabled={(src.stops || []).length <= 2} onClick={() => removeStop(st.id)}><Trash2 size={11} /></button>
              </div>
            ))}
          </div>
        </>
      )}

      {!isStroke && (
        <Row label="Fill rule">
          <Select
            value={get(paint.id, 'fillRule') ?? paint.fillRule ?? 'nonZero'}
            options={[{ value: 'nonZero', label: 'Non-zero' }, { value: 'evenOdd', label: 'Even-odd' }, { value: 'clockwise', label: 'Clockwise' }]}
            onChange={(v) => patchPaint({ fillRule: v })}
          />
        </Row>
      )}

      {isStroke && (
        <>
          <Num label="Thickness" objId={paint.id} prop="thickness" value={get(paint.id, 'thickness')} min={0} step={0.5} />
          <Row label="Cap">
            <Select value={paint.cap || 'butt'} options={['butt', 'round', 'square']} onChange={(v) => patchPaint({ cap: v })} />
          </Row>
          <Row label="Join">
            <Select value={paint.join || 'miter'} options={['miter', 'round', 'bevel']} onChange={(v) => patchPaint({ join: v })} />
          </Row>
          <Row label="Position">
            <Select value={paint.position || 'center'} options={[{ value: 'center', label: 'Center' }, { value: 'inside', label: 'Inside' }, { value: 'outside', label: 'Outside' }]} onChange={(v) => patchPaint({ position: v })} />
          </Row>
        </>
      )}

      {/* --- effects --- */}
      <div className="v2-effects">
        {/* Dash */}
        {!paint.dash && (
          <button className="v2-add-effect" onClick={() => patchPaint(null, (p) => { p.dash = S.createDash({ dashes: [{ length: 12 }, { length: 8 }] }); })}><Plus size={11} /> Dash</button>
        )}
        {paint.dash && (
          <div className="v2-effect">
            <div className="v2-effect-head">
              <span>Dash</span>
              <button className="v2-icon-btn" title="Remove dash" onClick={() => patchPaint({ dash: null })}><Trash2 size={11} /></button>
            </div>
            <Num label="Offset" objId={paint.dash.id} prop="offset" value={get(paint.dash.id, 'offset')} step={1} />
            <div className="v2-dash-list">
              {paint.dash.dashes.map((d, i) => (
                <div className="v2-dash-row" key={d.id}>
                  <span className="v2-dash-tag">{i % 2 === 0 ? 'Dash' : 'Gap'}</span>
                  <NumInput value={get(d.id, 'length') ?? d.length} min={0} step={1} onCommit={(v) => store.setProp(d.id, 'length', v)} />
                  <KeyDiamond objId={d.id} prop="length" />
                  <button className="v2-icon-btn" title="Remove entry" disabled={paint.dash.dashes.length <= 2} onClick={() => patchPaint(null, (p) => { if (p.dash.dashes.length > 2) p.dash.dashes = p.dash.dashes.filter((x) => x.id !== d.id); })}><Trash2 size={11} /></button>
                </div>
              ))}
              <button className="v2-mini-btn" onClick={() => patchPaint(null, (p) => { p.dash.dashes.push({ id: S.newId('dl'), length: 10, lengthIsPercentage: false }); })}><Plus size={11} /> Entry</button>
            </div>
          </div>
        )}

        {/* Trim */}
        {!paint.trim && (
          <button className="v2-add-effect" onClick={() => patchPaint(null, (p) => { p.trim = S.createTrim({ start: 0, end: 1, offset: 0 }); })}><Plus size={11} /> Trim path</button>
        )}
        {paint.trim && (
          <div className="v2-effect">
            <div className="v2-effect-head">
              <span>Trim path</span>
              <button className="v2-icon-btn" title="Remove trim" onClick={() => patchPaint({ trim: null })}><Trash2 size={11} /></button>
            </div>
            <Num label="Start" objId={paint.trim.id} prop="start" value={get(paint.trim.id, 'start')} min={0} max={1} step={0.05} digits={3} />
            <Num label="End" objId={paint.trim.id} prop="end" value={get(paint.trim.id, 'end')} min={0} max={1} step={0.05} digits={3} />
            <Num label="Offset" objId={paint.trim.id} prop="offset" value={get(paint.trim.id, 'offset')} step={0.05} digits={3} />
            <Row label="Mode">
              <Select value={paint.trim.mode || 'sequential'} options={[{ value: 'sequential', label: 'Sequential' }, { value: 'synchronized', label: 'Synchronized' }]} onChange={(v) => patchPaint(null, (p) => { p.trim.mode = v; })} />
            </Row>
          </div>
        )}

        {/* Feather */}
        {!paint.feather && (
          <button className="v2-add-effect" title={isStroke ? 'Soften the stroke' : 'Soften the fill (switches the fill rule to Clockwise, as Rive does)'} onClick={() => patchPaint(null, (p) => { p.feather = S.createFeather({ strength: 10 }); if (p.kind === 'fill') p.fillRule = 'clockwise'; })}><Plus size={11} /> Feather</button>
        )}
        {paint.feather && (
          <div className="v2-effect">
            <div className="v2-effect-head">
              <span>Feather</span>
              <button className="v2-icon-btn" title="Remove feather" onClick={() => patchPaint({ feather: null })}><Trash2 size={11} /></button>
            </div>
            <Num label="Strength" objId={paint.feather.id} prop="strength" value={get(paint.feather.id, 'strength')} min={0} step={1} />
            <Num label="Offset X" objId={paint.feather.id} prop="offsetX" value={get(paint.feather.id, 'offsetX')} step={1} />
            <Num label="Offset Y" objId={paint.feather.id} prop="offsetY" value={get(paint.feather.id, 'offsetY')} step={1} />
            <Row label="Inner">
              <input type="checkbox" checked={!!paint.feather.inner} onChange={(e) => patchPaint(null, (p) => { p.feather.inner = e.target.checked; })} />
            </Row>
          </div>
        )}
      </div>
    </div>
  );
}

function PaintsSection({ shape }) {
  const store = useEditor();
  const paints = shape.paints || [];
  const addPaint = (kind) => store.update((d) => {
    const n = d.nodes[shape.id]; if (!n) return;
    n.paints.push(S.createPaint(kind, kind === 'stroke' ? { color: '#ffffff', thickness: 4 } : { color: '#57a5e0' }));
  });
  return (
    <Section
      title="Paints"
      right={(
        <>
          <button className="v2-mini-btn" title="Add fill" onClick={() => addPaint('fill')}><Plus size={11} /> Fill</button>
          <button className="v2-mini-btn" title="Add stroke" onClick={() => addPaint('stroke')}><Plus size={11} /> Stroke</button>
        </>
      )}
    >
      {!paints.length && <div className="v2-hint">This shape has no paints. Add a fill or a stroke.</div>}
      {paints.map((p) => <PaintCard key={p.id} shapeId={shape.id} paint={p} />)}
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Transform + node panels
// ---------------------------------------------------------------------------------------------
function TransformSection({ node }) {
  const store = useEditor();
  const id = node.id;
  const get = (prop) => store.getProp(id, prop);
  const isBone = node.type === 'bone';
  const isText = node.type === 'text';
  return (
    <Section title="Transform">
      <div className="v2-grid2">
        <Num label="X" objId={id} prop="x" value={get('x')} step={1} />
        <Num label="Y" objId={id} prop="y" value={get('y')} step={1} />
      </div>
      <div className="v2-grid2">
        <Num label="Rotate" objId={id} prop="rotation" value={deg(get('rotation'))} step={1} suffix="°" onCommit={(v) => store.setProp(id, 'rotation', rad(v))} />
        {!isBone && !isText && <Num label="Opacity" objId={id} prop="opacity" value={(get('opacity') ?? 1) * 100} min={0} max={100} step={1} suffix="%" onCommit={(v) => store.setProp(id, 'opacity', v / 100)} />}
      </div>
      <div className="v2-grid2">
        <Num label="Scale X" objId={id} prop="scaleX" value={get('scaleX') ?? 1} step={0.05} digits={3} onCommit={(v) => store.setProp(id, 'scaleX', v === 0 ? 0.001 : v)} />
        <Num label="Scale Y" objId={id} prop="scaleY" value={get('scaleY') ?? 1} step={0.05} digits={3} onCommit={(v) => store.setProp(id, 'scaleY', v === 0 ? 0.001 : v)} />
      </div>
      {isBone && <Num label="Length" objId={id} prop="w" value={get('w')} min={1} step={1} onCommit={(v) => store.setProp(id, 'w', Math.max(1, v))} />}
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Rig: bone hierarchy + IK constraint (docs/rigging.md: IKConstraint lives on the bone)
// ---------------------------------------------------------------------------------------------
function RigSection({ node }) {
  const store = useEditor();
  const doc = store.state.doc;
  const id = node.id;
  const parent = node.parent ? doc.nodes[node.parent] : null;
  const childOfBone = !!(parent && parent.type === 'bone');
  const ik = node.ik && node.ik.targetId ? node.ik : null;
  // Targets: any visible transform component that is not this bone, its descendants or another IK-driven bone.
  const banned = new Set(S.subtreeIds(doc, id));
  const targets = Object.values(doc.nodes).filter((n) => !banned.has(n.id) && !n.locked && !(n.type === 'bone' && n.ik && n.ik.targetId));
  targets.sort((a, b) => a.name.localeCompare(b.name));
  const targetOpts = [{ value: '', label: 'None' }, ...targets.map((n) => ({ value: n.id, label: `${n.name} · ${nodeTypeLabel(n)}` }))];
  const pbc = ik ? Math.max(0, Number(ik.parentBoneCount) || 0) : 1;
  // The IK constraint is an animatable object (ik.id): strength + invertDirection can be keyed on the timeline.
  const ikId = ik && ik.id ? ik.id : null;
  const ikGet = (prop, fallback) => { const v = ikId ? store.getProp(ikId, prop) : undefined; return v === undefined || v === null ? fallback : v; };
  const strength = Number(ikGet('strength', 1));
  const invert = !!ikGet('invertDirection', false);
  const setInvert = (v) => { if (ikId && store.isAnimated(ikId, 'invertDirection')) store.setProp(ikId, 'invertDirection', v); else store.setIK(id, { invertDirection: v }); };
  return (
    <Section title="Bone & IK">
      {childOfBone && <div className="v2-kv"><span>Attached to</span><b>{parent.name} tip</b></div>}
      <div className="v2-btn-row">
        <button className="v2-btn" data-rig="add-child-bone" title="Add a bone hanging from this bone's tip" onClick={() => store.addChildBone(id)}><Plus size={12} /> Child bone</button>
      </div>
      <Row label="IK target" title="The bone bends so its tip reaches this node">
        <Select value={ik ? ik.targetId : ''} options={targetOpts} dataSm="ik-target" onChange={(v) => store.setIK(id, v ? { targetId: v, parentBoneCount: ik ? ik.parentBoneCount : 1, invertDirection: ik ? !!ik.invertDirection : false } : null)} />
      </Row>
      {ik && (
        <>
          <div className="v2-grid2">
            <Row label="Bones up" title="0 = look-at (aim the bone at the target) · 1 = two-bone solve with the parent bone">
              <NumInput value={pbc} digits={0} min={0} max={8} step={1} onCommit={(v) => store.setIK(id, { parentBoneCount: v })} />
            </Row>
            <Row label="Invert" objId={ikId} prop="invertDirection" title="Bend the middle joint the other way">
              <input type="checkbox" data-rig="invert" checked={invert} onChange={(e) => setInvert(e.target.checked)} />
            </Row>
          </div>
          <Row label="Strength" objId={ikId} prop="strength" title="How far the chain moves from its FK pose toward the solved pose: 1 = full IK, 0 = plain FK">
            <NumInput value={Number.isFinite(strength) ? strength : 1} min={0} max={1} step={0.05} digits={2} id="ik-strength" onCommit={(v) => ikId && store.setProp(ikId, 'strength', v)} />
          </Row>
          <div className="v2-hint">
            {pbc === 0 ? 'Look-at: the bone aims at the target.'
              : childOfBone ? `Two-bone solve: ${parent.name} and ${node.name} bend so this bone's tip reaches the target.`
                : 'This is a root bone, so there is no parent joint to bend — add a child bone to this bone and put the IK on the child instead.'}
          </div>
        </>
      )}
      {!ik && <div className="v2-hint">An IK constraint bends a bone chain toward a target node. Pick the target above; animation of the target then drives the rig.</div>}
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Skin: a points path deformed by bones (auto weights at the current pose)
// ---------------------------------------------------------------------------------------------
function SkinSection({ shape }) {
  const store = useEditor();
  const s = store.state;
  const doc = s.doc;
  const paths = (shape.paths || []).filter((p) => p.type === 'points' && (p.vertices || []).length);
  if (!paths.length) return null;
  const skinned = paths.filter((p) => p.skin && (p.skin.tendons || []).length);
  const bones = store.selectedBones();
  const shapesSel = s.sel.filter((id) => doc.nodes[id] && doc.nodes[id].type === 'shape').length;
  const canBind = bones.length > 0 && shapesSel > 0;
  const p0 = skinned[0] || null;
  const effInfluences = s.skinMaxInfluences || Math.min(4, Math.max(1, bones.length || 1));
  const totalV = paths.reduce((n, p) => n + (p.vertices || []).length, 0);
  const weightedV = paths.reduce((n, p) => n + (p.vertices || []).filter((v) => (v.weights || []).some((w) => Number(w.weight) > 0)).length, 0);
  return (
    <Section title="Skin">
      {p0 ? (
        <>
          <div className="v2-kv"><span>Tendons</span><b title={p0.skin.tendons.map((t) => t.name).join(', ')}>{p0.skin.tendons.length} {p0.skin.tendons.length === 1 ? 'bone' : 'bones'}</b></div>
          <div className="v2-kv"><span>Weighted vertices</span><b>{weightedV} / {totalV}</b></div>
          {paths.map((p) => { const probs = S.auditSkin(doc, p); return probs.length ? <div key={p.id} className="v2-hint">⚠ {probs.slice(0, 2).join('; ')}</div> : null; })}
        </>
      ) : (
        <div className="v2-hint">Skinning binds this path's vertices to bones so the art deforms when they move. Shift-click the bone(s) in the Hierarchy, then bind.</div>
      )}
      <Row label="Max influences" title="Weights kept per vertex when binding (auto = number of selected bones, up to 4)">
        <NumInput value={effInfluences} min={1} max={4} step={1} digits={0} onCommit={(v) => store.set({ skinMaxInfluences: Math.max(1, Math.min(4, Math.round(v))) })} />
      </Row>
      <div className="v2-btn-row">
        <button className="v2-btn" data-rig="bind" disabled={!canBind} title={canBind ? 'Auto-weight this shape to the selected bones' : 'Select this shape and one or more bones (Shift-click) first'} onClick={() => store.bindSkinSelected()}>Bind to {bones.length || '…'} selected {bones.length === 1 ? 'bone' : 'bones'}</button>
        {skinned.length > 0 && <button className="v2-btn" data-rig="unbind" onClick={() => store.unbindSkinSelected()}>Unbind</button>}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Constraints (M2 follow-up): Translation / Rotation / Scale / Transform / Distance / Follow Path.
// A constraint is a child element of the layer it moves and reads another layer's transform
// (docs/rive-spec-notes/m2-constraints.md). Strength, distance, orient and originX/Y can be keyed.
// ---------------------------------------------------------------------------------------------
const CON_SPACES = [{ value: 'world', label: 'World' }, { value: 'local', label: 'Local' }];
const CON_ADD_BTNS = [['translation', 'Translation'], ['rotation', 'Rotation'], ['scale', 'Scale'], ['transform', 'Transform'], ['distance', 'Distance'], ['followPath', 'Follow Path']];

function ConstraintCard({ node, con }) {
  const store = useEditor();
  const doc = store.state.doc;
  const animatable = new Set(S.animatableProps('constraint', con));
  // Animatable props go through setProp (a key is upserted when the prop is already animated); every other
  // edit goes through the store's sanitising updateConstraint.
  const setv = (prop, v) => (animatable.has(prop) ? store.setProp(con.id, prop, v) : store.updateConstraint(node.id, con.id, { [prop]: v }));
  const up = (patch) => store.updateConstraint(node.id, con.id, patch);
  const is = (t) => con.type === t;

  const targetOpts = (() => {
    const banned = new Set(S.subtreeIds(doc, node.id));
    const opts = [{ value: '', label: 'None' }];
    if (con.type === 'followPath') {
      const shapes = Object.values(doc.nodes).filter((n) => n.type === 'shape' && !banned.has(n.id)).sort((a, b) => a.name.localeCompare(b.name));
      for (const n of shapes) {
        opts.push({ value: n.id, label: `${n.name} · Shape` });
        for (const p of n.paths || []) opts.push({ value: p.id, label: `   ↳ ${p.name || 'Path'}` });
      }
    } else {
      const list = Object.values(doc.nodes).filter((n) => n.type !== 'clip' && !banned.has(n.id)).sort((a, b) => a.name.localeCompare(b.name));
      for (const n of list) opts.push({ value: n.id, label: `${n.name} · ${nodeTypeLabel(n)}` });
    }
    return opts;
  })();

  const diamond = (prop) => (animatable.has(prop) ? con.id : undefined);
  const num = (label, prop, o = {}) => (
    <Row label={label} objId={diamond(prop)} prop={animatable.has(prop) ? prop : undefined} title={o.title}>
      <NumInput value={Number.isFinite(Number(con[prop])) ? Number(con[prop]) : (o.fallback ?? 0)} digits={o.digits ?? 3} min={o.min} max={o.max} step={o.step ?? 0.05} onCommit={(v) => setv(prop, v)} />
      {o.suffix && <span className="v2-suffix">{o.suffix}</span>}
    </Row>
  );
  const chk = (label, prop, title) => (
    <label className="v2-con-chk" title={title}>
      <input type="checkbox" data-con-prop={prop} checked={!!con[prop]} onChange={(e) => setv(prop, e.target.checked)} />
      <span>{label}</span>
    </label>
  );
  const limit = (label, onProp, valProp, title) => (
    <Row label={label} title={title}>
      <input type="checkbox" data-con-prop={onProp} checked={!!con[onProp]} onChange={(e) => up({ [onProp]: e.target.checked })} />
      <NumInput value={Number.isFinite(Number(con[valProp])) ? Number(con[valProp]) : 0} digits={2} step={1} disabled={!con[onProp]} onCommit={(v) => up({ [valProp]: v })} />
    </Row>
  );
  const space = (label, prop, title) => (
    <Row label={label} title={title}><Select value={con[prop] || 'world'} options={CON_SPACES} dataSm={`con-${prop}`} onChange={(v) => up({ [prop]: v })} /></Row>
  );

  return (
    <div className="v2-con-card" data-sm="constraint-card" data-con-type={con.type} data-con-id={con.id} data-con-name={con.name || ''}>
      <div className="v2-con-head">
        <TextInput className="v2-con-name" value={con.name || ''} onCommit={(v) => up({ name: v })} title="Constraint name" />
        <span className="v2-con-type">{S.CONSTRAINT_LABELS[con.type]}</span>
        <button className="v2-foot-btn danger" data-sm="del-constraint" title="Remove this constraint" onClick={() => store.removeConstraint(node.id, con.id)}><Trash2 size={12} /></button>
      </div>
      <Row label="Target" title="The layer this constraint reads its transform from">
        <Select value={con.targetId || ''} options={targetOpts} dataSm="constraint-target" onChange={(v) => up({ targetId: v || null })} />
      </Row>
      {is('translation') && (
        <>
          <div className="v2-con-chks">
            {chk('Copy X', 'doesCopy', 'Copy the target X')}
            {chk('Copy Y', 'doesCopyY', 'Copy the target Y')}
            {chk('Offset', 'offset', 'Add this layer’s own position to the copied position')}
          </div>
          {num('Copy factor X', 'copyFactor', { title: 'How much of the target X is copied (copyFactor)' })}
          {num('Copy factor Y', 'copyFactorY', { title: 'How much of the target Y is copied (copyFactorY)' })}
          <details className="v2-con-more">
            <summary>Spaces &amp; limits</summary>
            {space('Source space', 'sourceSpace', 'World: the target’s world transform · Local: relative to the target’s parent')}
            {space('Dest space', 'destSpace', 'World: the result is in world space · Local: relative to this layer’s parent')}
            {limit('Min X', 'min', 'minValue', 'Clamp the copied X to a minimum')}
            {limit('Max X', 'max', 'maxValue', 'Clamp the copied X to a maximum')}
            {limit('Min Y', 'minY', 'minValueY', 'Clamp the copied Y to a minimum')}
            {limit('Max Y', 'maxY', 'maxValueY', 'Clamp the copied Y to a maximum')}
            {space('Limits space', 'minMaxSpace', 'Frame the min/max limits are applied in')}
          </details>
        </>
      )}
      {is('rotation') && (
        <>
          <div className="v2-con-chks">
            {chk('Copy rotation', 'doesCopy', 'Copy the target rotation')}
            {chk('Offset', 'offset', 'Add this layer’s own rotation to the copied rotation')}
          </div>
          {num('Copy factor', 'copyFactor', { title: 'How much of the target rotation is copied (copyFactor)' })}
          <details className="v2-con-more">
            <summary>Spaces &amp; limits</summary>
            {space('Source space', 'sourceSpace', 'World: the target’s world transform · Local: relative to the target’s parent')}
            {space('Dest space', 'destSpace', 'World: the result is in world space · Local: relative to this layer’s parent')}
            {limit('Min angle', 'min', 'minValue', 'Clamp the rotation to a minimum (rad)')}
            {limit('Max angle', 'max', 'maxValue', 'Clamp the rotation to a maximum (rad)')}
            {space('Limits space', 'minMaxSpace', 'Frame the min/max limits are applied in')}
          </details>
        </>
      )}
      {is('scale') && (
        <>
          <div className="v2-con-chks">
            {chk('Copy X', 'doesCopy', 'Copy the target X scale')}
            {chk('Copy Y', 'doesCopyY', 'Copy the target Y scale')}
            {chk('Offset', 'offset', 'Multiply by this layer’s own scale')}
          </div>
          {num('Copy factor X', 'copyFactor', { title: 'How much of the target X scale is copied (copyFactor)' })}
          {num('Copy factor Y', 'copyFactorY', { title: 'How much of the target Y scale is copied (copyFactorY)' })}
          <details className="v2-con-more">
            <summary>Spaces &amp; limits</summary>
            {space('Source space', 'sourceSpace', 'World: the target’s world transform · Local: relative to the target’s parent')}
            {space('Dest space', 'destSpace', 'World: the result is in world space · Local: relative to this layer’s parent')}
            {limit('Min X', 'min', 'minValue', 'Clamp the copied X scale to a minimum')}
            {limit('Max X', 'max', 'maxValue', 'Clamp the copied X scale to a maximum')}
            {limit('Min Y', 'minY', 'minValueY', 'Clamp the copied Y scale to a minimum')}
            {limit('Max Y', 'maxY', 'maxValueY', 'Clamp the copied Y scale to a maximum')}
            {space('Limits space', 'minMaxSpace', 'Frame the min/max limits are applied in')}
          </details>
        </>
      )}
      {is('transform') && (
        <>
          <div className="v2-grid2">
            {num('Origin X', 'originX', { digits: 3 })}
            {num('Origin Y', 'originY', { digits: 3 })}
          </div>
          {space('Source space', 'sourceSpace', 'World: the target’s world transform · Local: relative to the target’s parent')}
          {space('Dest space', 'destSpace', 'World: the result is in world space · Local: relative to this layer’s parent')}
        </>
      )}
      {is('distance') && (
        <>
          <Row label="Mode" title="Closer: pull in when farther than the distance · Further: push out when nearer · Exact: always project onto the distance circle">
            <Select value={con.mode || 'closer'} options={[{ value: 'closer', label: 'Closer' }, { value: 'further', label: 'Further' }, { value: 'exact', label: 'Exact' }]} dataSm="con-mode" onChange={(v) => up({ mode: v })} />
          </Row>
          {num('Distance', 'distance', { digits: 2, step: 1, min: 0, title: 'Keep the layer at this distance from the target' })}
        </>
      )}
      {is('followPath') && (
        <>
          {num('Distance', 'distance', { digits: 3, step: 0.01, min: 0, max: 1, title: 'Position along the path, 0 = start · 1 = end' })}
          <Row label="Orient" objId={diamond('orient')} prop={animatable.has('orient') ? 'orient' : undefined} title="Rotate to follow the path tangent">
            <input type="checkbox" data-con-prop="orient" checked={con.orient !== false} onChange={(e) => setv('orient', e.target.checked)} />
          </Row>
          {chk('Add own offset', 'offset', 'Shift from the point on the path by this layer’s own position')}
          {space('Source space', 'sourceSpace', 'World: the path in world space (the CLI measures paths in world space)')}
          {space('Dest space', 'destSpace', 'World: the result is in world space · Local: relative to this layer’s parent')}
        </>
      )}
      {num('Strength', 'strength', { digits: 2, min: 0, max: 1, step: 0.05, fallback: 1, title: '0 = no effect · 1 = fully constrained' })}
      {con.targetId && !store.constraintTargetOk(doc, node, con.type, con.targetId) && (
        <div className="v2-hint">⚠ The target is no longer valid for this constraint, so it has no effect.</div>
      )}
    </div>
  );
}

function ConstraintsSection({ node }) {
  const store = useEditor();
  const list = node.constraints || [];
  return (
    <Section title="Constraints">
      {list.length === 0 && <div className="v2-hint">Constraints make this layer follow another layer’s position, rotation, scale or a path. Add one, then pick its Target. Select two layers (this one and the target) before adding to set the target automatically.</div>}
      {list.map((c) => <ConstraintCard key={c.id} node={node} con={c} />)}
      <div className="v2-btn-row v2-con-add">
        {CON_ADD_BTNS.map(([type, label]) => (
          <button key={type} className="v2-mini-btn" data-sm={`add-constraint-${type}`} title={`Add a ${label} constraint to this layer`} onClick={() => store.addConstraint(node.id, type)}><Plus size={10} /> {label}</button>
        ))}
      </div>
    </Section>
  );
}

function TextSection({ node }) {
  const store = useEditor();
  const patch = (p) => store.update((d) => { const n = d.nodes[node.id]; if (n) Object.assign(n, p); });
  return (
    <Section title="Text">
      <Row label="Content">
        <TextInput value={node.text || ''} onCommit={(v) => patch({ text: v || ' ' })} />
      </Row>
      <div className="v2-grid2">
        <Row label="Size">
          <NumInput value={node.fontSize ?? 34} min={4} max={400} step={1} onCommit={(v) => patch({ fontSize: v })} />
        </Row>
        <Row label="Weight">
          <Select value={String(node.fontWeight ?? 700)} options={['400', '500', '600', '700', '800', '900']} onChange={(v) => patch({ fontWeight: Number(v) })} />
        </Row>
      </div>
      <Row label="Align">
        <Select value={node.align || 'center'} options={['left', 'center', 'right']} onChange={(v) => patch({ align: v })} />
      </Row>
      <Row label="Color">
        <ColorInput value={node.color || '#ffffff'} onCommit={(v) => patch({ color: v })} />
      </Row>
    </Section>
  );
}

function ImageSection({ node }) {
  const store = useEditor();
  const patch = (p) => store.update((d) => { const n = d.nodes[node.id]; if (n) Object.assign(n, p); });
  return (
    <Section title="Image">
      <div className="v2-grid2">
        <Row label="Width"><NumInput value={node.w} min={1} step={1} onCommit={(v) => patch({ w: v })} /></Row>
        <Row label="Height"><NumInput value={node.h} min={1} step={1} onCommit={(v) => patch({ h: v })} /></Row>
      </div>
      <Row label="Corner radius"><NumInput value={node.cornerRadius || 0} min={0} step={1} onCommit={(v) => patch({ cornerRadius: v })} /></Row>
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Keyframe ease editor (shown when a key is selected in the Timeline)
// ---------------------------------------------------------------------------------------------
function KeyframeEditor() {
  const store = useEditor();
  const s = store.state;
  const k = s.keySel;
  if (!k) return null;
  const a = store.anim();
  const track = a && S.findTrack(a, k.objectId, k.property);
  const key = track?.keyframes.find((x) => x.frame === k.frame);
  if (!key) return null;
  const found = S.findObject(s.doc, k.objectId);
  const name = found ? (found.obj.name || found.kind) : k.objectId;
  const interp = key.interp || 'hold';
  const setInterp = (v) => store.setKeyInterp(v);
  const setEase = (patch) => store.update((d) => {
    const an = d.animations.find((x) => x.id === s.animId); if (!an) return;
    const kk = S.findTrack(an, k.objectId, k.property)?.keyframes.find((x) => x.frame === k.frame); if (!kk) return;
    kk.ease = { ...(kk.ease || {}), ...patch };
  });
  const ease = key.ease || {};
  const isCubic = interp === 'cubic' || interp === 'cubicValue';
  return (
    <div className="v2-keyframe-editor">
      <div className="v2-kf-head">
        <Diamond size={10} fill="currentColor" />
        <span className="v2-kf-title">{name} · {k.property}</span>
        <span className="v2-kf-frame">f {k.frame}</span>
        <button className="v2-icon-btn" title="Delete key (Del)" onClick={() => store.deleteSelectedKey()}><Trash2 size={12} /></button>
      </div>
      <Row label="Interpolation">
        <Select
          value={interp}
          options={[
            { value: 'hold', label: 'Hold' }, { value: 'linear', label: 'Linear' }, { value: 'cubic', label: 'Cubic ease' },
            { value: 'cubicValue', label: 'Cubic value' }, { value: 'elastic', label: 'Elastic' },
          ]}
          onChange={setInterp}
        />
      </Row>
      {isCubic && (
        <>
          <div className="v2-kv"><span>{interp === 'cubic' ? 'Time curve (x1, y1, x2, y2)' : 'Value curve (x1, y1, x2, y2)'}</span></div>
          <div className="v2-grid2">
            <Num label="x1" value={ease.x1 ?? 0.42} step={0.05} digits={3} onCommit={(v) => setEase({ x1: v })} />
            <Num label="y1" value={ease.y1 ?? 0} step={0.05} digits={3} onCommit={(v) => setEase({ y1: v })} />
            <Num label="x2" value={ease.x2 ?? 0.58} step={0.05} digits={3} onCommit={(v) => setEase({ x2: v })} />
            <Num label="y2" value={ease.y2 ?? 1} step={0.05} digits={3} onCommit={(v) => setEase({ y2: v })} />
          </div>
          {interp === 'cubic' && (
            <div className="v2-btn-row">
              {[['Ease', 'ease'], ['In', 'easeIn'], ['Out', 'easeOut'], ['InOut', 'easeInOut']].map(([label, key2]) => (
                <button key={key2} className="v2-btn" onClick={() => setEase(S.EASE_PRESETS[key2])}>{label}</button>
              ))}
            </div>
          )}
        </>
      )}
      {interp === 'elastic' && (
        <>
          <Row label="Easing">
            <Select value={ease.easingValue || 'easeOut'} options={['easeIn', 'easeOut', 'easeInOut']} onChange={(v) => setEase({ easingValue: v })} />
          </Row>
          <div className="v2-grid2">
            <Num label="Amplitude" value={ease.amplitude ?? 1} step={0.1} digits={3} onCommit={(v) => setEase({ amplitude: v })} />
            <Num label="Period" value={ease.period ?? 0.4} step={0.05} digits={3} onCommit={(v) => setEase({ period: v })} />
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Panel root
// ---------------------------------------------------------------------------------------------
export default function Inspector() {
  const store = useEditor();
  const s = store.state;
  const doc = s.doc;
  const sel = s.sel.map((id) => doc.nodes[id]).filter(Boolean);
  const n = sel.length === 1 ? sel[0] : null;

  if (!sel.length) {
    return (
      <div className="v2-insp">
        <div className="v2-panel-head"><span>Inspector</span><span className="v2-count">Artboard</span></div>
        <ArtboardPanel />
      </div>
    );
  }

  if (!n) {
    return (
      <div className="v2-insp">
        <div className="v2-panel-head"><span>Inspector</span><span className="v2-count">{sel.length} selected</span></div>
        <div className="v2-insp-body">
          <div className="v2-multi">
            <div className="v2-multi-count">{sel.length} layers selected</div>
            <div className="v2-multi-list">{sel.slice(0, 8).map((x) => <div key={x.id} className="v2-multi-item">{nodeTypeLabel(x)} · {x.name}</div>)}{sel.length > 8 && <div className="v2-multi-item">…</div>}</div>
            <div className="v2-btn-row">
              <button className="v2-btn" onClick={() => store.addGroup()}><Copy size={12} /> Group</button>
              <button className="v2-btn" onClick={() => store.duplicateSelected()}>Duplicate</button>
              <button className="v2-btn danger" onClick={() => store.deleteSelected()}><Trash2 size={12} /> Delete</button>
            </div>
          </div>
          {(sel.some((x) => x.type === 'bone') || sel.some((x) => x.type === 'shape' && (x.paths || []).some((p) => p.skin))) && (
            <Section title="Rig">
              {(() => {
                const bones = sel.filter((x) => x.type === 'bone');
                const shapes = sel.filter((x) => x.type === 'shape');
                return (
                  <>
                    <div className="v2-kv"><span>Shapes → bones</span><b>{shapes.length} → {bones.length}</b></div>
                    {bones.length > 0 && shapes.length > 0
                      ? <div className="v2-hint">Bind skin weights every vertex of the selected shape(s) to the nearest selected bone(s), in the pose you see now.</div>
                      : <div className="v2-hint">Shift-click a shape and one or more bones together to bind a skin.</div>}
                    <Row label="Max influences" title="Weights kept per vertex when binding (auto = number of selected bones, up to 4)">
                      <NumInput value={s.skinMaxInfluences || Math.min(4, Math.max(1, bones.length || 1))} min={1} max={4} step={1} digits={0} onCommit={(v) => store.set({ skinMaxInfluences: Math.max(1, Math.min(4, Math.round(v))) })} />
                    </Row>
                    <div className="v2-btn-row">
                      <button className="v2-btn" data-rig="bind-multi" disabled={!(bones.length && shapes.length)} onClick={() => store.bindSkinSelected()}>Bind skin</button>
                      {shapes.length > 0 && <button className="v2-btn" data-rig="unbind-multi" onClick={() => store.unbindSkinSelected()}>Unbind skin</button>}
                    </div>
                  </>
                );
              })()}
            </Section>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="v2-insp">
      <div className="v2-panel-head">
        <span>Inspector</span>
        <span className="v2-count">{nodeTypeLabel(n)}</span>
      </div>
      <div className="v2-insp-body">
        <div className="v2-sel-head">
          <input
            className="v2-sel-name"
            value={n.name || ''}
            spellCheck={false}
            onChange={(e) => { const v = e.target.value; store.mutate((d) => { if (d.nodes[n.id]) d.nodes[n.id].name = v; }); }}
          />
          <span className="v2-sel-type">{nodeTypeLabel(n)}</span>
        </div>
        <KeyframeEditor />
        {n.type !== 'clip' && <TransformSection node={n} />}
        {n.type !== 'clip' && <ConstraintsSection node={n} />}
        {n.type === 'bone' && <RigSection node={n} />}
        {n.type === 'shape' && <SkinSection shape={n} />}
        {n.type === 'shape' && <GeometrySection shape={n} />}
        {n.type === 'shape' && <PaintsSection shape={n} />}
        {n.type === 'text' && <TextSection node={n} />}
        {n.type === 'image' && <ImageSection node={n} />}
        {n.type === 'node' && (
          <Section title="Group">
            <div className="v2-hint">Children move, rotate and fade with the group. Drag layers onto this group in the Hierarchy while holding Alt, or use Ctrl+G to group the selection.</div>
          </Section>
        )}
        <div className="v2-insp-foot">
          <button className="v2-foot-btn" title="Bring to front" onClick={() => store.reorderSelected('front')}><ArrowUpToLine size={13} /></button>
          <button className="v2-foot-btn" title="Bring forward (])" onClick={() => store.reorderSelected('forward')}><ArrowUp size={13} /></button>
          <button className="v2-foot-btn" title="Send backward ([)" onClick={() => store.reorderSelected('backward')}><ArrowDown size={13} /></button>
          <button className="v2-foot-btn" title="Send to back" onClick={() => store.reorderSelected('back')}><ArrowDownToLine size={13} /></button>
          <div className="v2-spacer" />
          <button className="v2-foot-btn" title="Duplicate (Ctrl+D)" onClick={() => store.duplicateSelected()}><Copy size={13} /></button>
          <button className="v2-foot-btn danger" title="Delete (Del)" onClick={() => store.deleteSelected()}><Trash2 size={13} /></button>
        </div>
      </div>
    </div>
  );
}
