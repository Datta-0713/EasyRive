// Timeline panel (Animate mode): animation selector + settings, transport, frame ruler, one row per
// keyed track, draggable keyframe diamonds, playhead seek. Keyframes are the scene-core's tracks
// ({ objectId, property, keyframes:[{ frame, value, interp, ease }] }).
import { useEffect, useRef, useState } from 'react';
import { Play, Pause, Plus, Trash2, Diamond, SkipBack, SkipForward, Repeat } from 'lucide-react';
import * as S from '../scene/index.js';
import { useEditor, fmt } from './ctx.js';

const LABEL_W = 216;
const ROW_H = 24;
const PAD = 9; // left inset so frame-0 keys/tick labels are not hidden under the sticky label column

function describeTrack(doc, t) {
  const found = S.findObject(doc, t.objectId);
  if (!found) return { name: t.objectId, kind: '' };
  const n = found.node;
  const base = n ? n.name : (found.obj.name || found.kind);
  let kind = '';
  if (found.kind === 'paint') kind = found.obj.kind === 'fill' ? 'Fill' : 'Stroke';
  else if (found.kind === 'source') kind = found.obj.type === 'solid' ? 'Solid' : found.obj.type === 'radial' ? 'Radial gradient' : 'Linear gradient';
  else if (found.kind === 'stop') kind = 'Stop';
  else if (found.kind === 'trim') kind = 'Trim';
  else if (found.kind === 'dash') kind = 'Dash';
  else if (found.kind === 'dashEntry') kind = 'Dash entry';
  else if (found.kind === 'feather') kind = 'Feather';
  else if (found.kind === 'path') kind = found.obj.name || found.obj.type;
  return { name: base, kind };
}

export default function Timeline() {
  const store = useEditor();
  const s = store.state;
  const a = store.anim();
  const doc = s.doc;
  const scrollRef = useRef(null);
  const gridRef = useRef(null);
  const [availW, setAvailW] = useState(900);

  useEffect(() => {
    const el = scrollRef.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => setAvailW(el.clientWidth || 900));
    ro.observe(el); setAvailW(el.clientWidth || 900);
    return () => ro.disconnect();
  }, []);

  if (!a) {
    return (
      <div className="v2-tl">
        <div className="v2-tl-head"><span className="v2-tl-empty-head">No animation selected</span><div className="v2-spacer" /><button className="v2-btn" onClick={() => store.addAnimation()}><Plus size={12} /> New animation</button></div>
      </div>
    );
  }

  const dur = Math.max(1, a.duration || 1);
  const ppf = Math.max(2, Math.min(18, (availW - LABEL_W - 28 - PAD * 2) / dur));
  const innerW = Math.ceil(dur * ppf) + PAD * 2 + 8;
  const xOf = (frame) => PAD + frame * ppf;
  const tracks = a.tracks || [];
  const trackKey = (t) => `${t.objectId}|${t.property}`;
  const isSelKey = (t, k) => s.keySel && s.keySel.objectId === t.objectId && s.keySel.property === t.property && s.keySel.frame === k.frame;

  function frameFromClientX(clientX) {
    const el = gridRef.current; if (!el) return 0;
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(dur, Math.round((clientX - r.left - PAD) / ppf)));
  }

  function startSeek(ev) {
    if (ev.button !== 0) return;
    ev.preventDefault();
    const el = ev.currentTarget;
    const r = el.getBoundingClientRect();
    const at = (clientX) => Math.max(0, Math.min(dur, Math.round((clientX - r.left - PAD) / ppf)));
    store.seek(at(ev.clientX));
    const move = (e) => store.seek(at(e.clientX));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }

  function startKeyDrag(ev, t, k) {
    ev.stopPropagation(); ev.preventDefault();
    if (ev.button !== 0) return;
    const g = gridRef.current; if (!g) return;
    const gr = g.getBoundingClientRect();
    const at = (clientX) => Math.max(0, Math.min(dur, Math.round((clientX - gr.left - PAD) / ppf)));
    store.selectKey({ objectId: t.objectId, property: t.property, frame: k.frame });
    let cur = k.frame; let moved = false;
    const move = (e) => {
      const f = at(e.clientX);
      if (f === cur) return;
      if (!moved) { store.begin(); moved = true; }
      store.mutate((d) => {
        const an = d.animations.find((x) => x.id === a.id); if (!an) return;
        S.moveKeyframe(an, t.objectId, t.property, cur, f);
      });
      cur = f; store.state.keySel = { objectId: t.objectId, property: t.property, frame: cur }; store.set({});
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }

  function addKeyAt(t, frame) {
    store.begin();
    store.mutate((d) => {
      const an = d.animations.find((x) => x.id === a.id); if (!an) return;
      const tr = S.findTrack(an, t.objectId, t.property);
      const cur = tr ? S.sampleTrack(tr, frame) : 0;
      S.upsertKeyframe(an, t.objectId, t.property, frame, cur ?? 0);
    });
    store.selectKey({ objectId: t.objectId, property: t.property, frame });
  }

  // ruler ticks
  const tickSteps = [1, 2, 5, 10, 15, 20, 30, 60, 120, 300];
  const tickStep = tickSteps.find((st) => st * ppf >= 44) || 300;
  const ticks = [];
  for (let f = 0; f <= dur; f += tickStep) ticks.push(f);
  if (ticks[ticks.length - 1] !== dur) ticks.push(dur);

  const playheadX = LABEL_W + xOf(Math.max(0, Math.min(dur, s.frame)));
  const contentH = 24 + Math.max(1, tracks.length) * ROW_H + 8;

  const keyTransform = () => {
    store.keyTransformSelected();
  };

  return (
    <div className="v2-tl">
      <div className="v2-tl-head">
        <div className="v2-tl-group">
          <select className="v2-select v2-anim-select" value={a.id} onChange={(e) => store.selectAnimation(e.target.value)} title="Animation">
            {doc.animations.map((an) => <option key={an.id} value={an.id}>{an.name}</option>)}
          </select>
          <button className="v2-icon-btn" title="New animation" onClick={() => store.addAnimation()}><Plus size={13} /></button>
          <button className="v2-icon-btn" title="Delete animation" disabled={doc.animations.length <= 1} onClick={() => store.removeAnimation(a.id)}><Trash2 size={12} /></button>
        </div>
        <div className="v2-tl-group">
          <input className="v2-input v2-anim-name" value={a.name} spellCheck={false} onChange={(e) => store.setAnimField({ name: e.target.value })} title="Animation name" />
          <label className="v2-tl-lbl" title="Duration in frames">Frames
            <input className="v2-input v2-tiny-num" type="number" min={1} max={3600} value={a.duration} onChange={(e) => { const v = Math.max(1, Math.min(3600, Math.round(Number(e.target.value) || 1))); store.setAnimField({ duration: v }); }} />
          </label>
          <label className="v2-tl-lbl" title="Frames per second">FPS
            <input className="v2-input v2-tiny-num" type="number" min={1} max={240} value={a.fps || 60} onChange={(e) => { const v = Math.max(1, Math.min(240, Math.round(Number(e.target.value) || 60))); store.setAnimField({ fps: v }); }} />
          </label>
          <label className="v2-tl-lbl" title="Loop mode"><Repeat size={11} />
            <select className="v2-select v2-loop-select" value={a.loop || 'oneShot'} onChange={(e) => store.setAnimField({ loop: e.target.value })}>
              <option value="oneShot">One shot</option>
              <option value="loop">Loop</option>
              <option value="pingPong">Ping-pong</option>
            </select>
          </label>
        </div>
        <div className="v2-spacer" />
        <div className="v2-tl-group">
          <button className="v2-btn" title="Key x, y, rotation, scale and opacity of the selected layers at the playhead (K)" disabled={!s.sel.length} onClick={keyTransform}><Diamond size={11} /> Key transform</button>
        </div>
        <div className="v2-tl-group v2-transport">
          <button className="v2-icon-btn" title="Go to start" onClick={() => store.seek(0)}><SkipBack size={14} /></button>
          <button className="v2-play-btn" title={s.playing ? 'Pause (Space)' : 'Play (Space)'} onClick={() => store.togglePlay()}>
            {s.playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
          </button>
          <button className="v2-icon-btn" title="Go to end" onClick={() => store.seek(dur)}><SkipForward size={14} /></button>
          <input
            className="v2-input v2-frame-input"
            type="number"
            min={0}
            max={dur}
            value={Math.round(s.frame)}
            title="Current frame"
            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) store.seek(v); }}
          />
          <span className="v2-tl-readout">/ {dur} · {(s.frame / (a.fps || 60)).toFixed(2)}s</span>
        </div>
      </div>

      <div className="v2-tl-scroll" ref={scrollRef}>
        <div className="v2-tl-content" style={{ width: LABEL_W + innerW, height: contentH }}>
          {/* ruler */}
          <div className="v2-tl-ruler-row" style={{ height: 24 }}>
            <div className="v2-tl-label v2-tl-corner" style={{ width: LABEL_W }}><span>Tracks</span><span className="v2-count">{tracks.length}</span></div>
            <div className="v2-tl-ruler" ref={gridRef} style={{ width: innerW }} onPointerDown={startSeek}>
              {ticks.map((f) => (
                <div key={f} className="v2-tl-tick" style={{ left: xOf(f) }}>
                  <span>{f}</span>
                </div>
              ))}
            </div>
          </div>

          {/* rows */}
          {tracks.map((t) => {
            const info = describeTrack(doc, t);
            return (
              <div key={trackKey(t)} className="v2-tl-row" style={{ height: ROW_H }} data-track={`${info.name}.${t.property}`}>
                <div className="v2-tl-label" style={{ width: LABEL_W }} title={`${info.name}${info.kind ? ' · ' + info.kind : ''} · ${t.property}`}>
                  <span className="v2-tl-label-name">{info.name}</span>
                  {info.kind && <span className="v2-tl-label-kind">{info.kind}</span>}
                  <span className="v2-tl-label-prop">{t.property}</span>
                  <button className="v2-tl-rm" title="Remove track" onClick={() => store.removeTrack(t.objectId, t.property)}><Trash2 size={11} /></button>
                </div>
                <div className="v2-tl-grid" style={{ width: innerW }} onPointerDown={startSeek} onDoubleClick={(e) => { addKeyAt(t, frameFromClientX(e.clientX)); }}>
                  {t.keyframes.map((k) => (
                    <div
                      key={k.frame}
                      className={`v2-tl-key ${isSelKey(t, k) ? 'sel' : ''} ${k.interp || 'linear'}`}
                      style={{ left: xOf(k.frame) }}
                      title={`${t.property} = ${fmt(Number(k.value), 3) || k.value} @ frame ${k.frame} (${k.interp || 'linear'})`}
                      onPointerDown={(e) => startKeyDrag(e, t, k)}
                      onDoubleClick={(e) => e.stopPropagation()}
                    />
                  ))}
                </div>
              </div>
            );
          })}
          {!tracks.length && (
            <div className="v2-tl-empty" style={{ left: LABEL_W + 16 }}>
              No keyframes yet. Select a layer, move the playhead, then change a value in the Inspector or click a ◆ diamond next to a property (or press K to key the transform).
            </div>
          )}

          {/* playhead */}
          <div className="v2-tl-playhead" style={{ left: playheadX, height: contentH }}>
            <div className="v2-tl-playhead-cap" />
          </div>
        </div>
      </div>
    </div>
  );
}
