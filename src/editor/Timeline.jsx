import React, { useRef, useState } from 'react';
import { Diamond, Pause, Play, Repeat, SkipBack, SkipForward } from 'lucide-react';
import { TRACK_ROWS, EASE_MODES } from './model.js';

const fmtTime = (ms) => {
  const s = ms / 1000;
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
};

export default function Timeline({ anim, selectedLayer, layers, playheadMs, playing, loop, onTogglePlay, onToggleLoop, onSeek, onToggleKey, onRemoveKey, onMoveKey, onSetEase, onPushHistory, onSelectLayer, onSetDuration, onStop }) {
  const areaRef = useRef(null);
  const dragRef = useRef(null);
  const [selKey, setSelKey] = useState(null); // { prop, t }
  const duration = anim.duration;
  const t = Math.max(0, Math.min(1, playheadMs / duration));
  const layerTracks = selectedLayer ? (anim.tracks[selectedLayer.id] || {}) : {};
  const animatedLayers = layers.filter((l) => anim.tracks[l.id] && Object.keys(anim.tracks[l.id]).length);
  const animCount = animatedLayers.length;
  const keyCount = Object.values(anim.tracks).reduce((n, lt) => n + Object.values(lt).reduce((m, arr) => m + arr.length, 0), 0);

  const timeFromClientX = (clientX) => {
    const r = areaRef.current.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  };
  const startScrub = (e) => {
    if (e.button !== 0) return;
    dragRef.current = { mode: 'scrub' };
    e.currentTarget.setPointerCapture(e.pointerId);
    onSeek(timeFromClientX(e.clientX) * duration);
  };
  const moveScrub = (e) => {
    const d = dragRef.current;
    if (!d) return;
    if (d.mode === 'scrub') onSeek(timeFromClientX(e.clientX) * duration);
  };
  const endScrub = (e) => {
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    dragRef.current = null;
  };

  /* ---------- keyframe dragging ---------- */
  const startKeyDrag = (e, row, k) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { mode: 'key', prop: row.key, originT: k.t, startX: e.clientX, lastT: k.t, moved: false, pushed: false };
    setSelKey({ prop: row.key, t: k.t });
  };
  const moveKeyDrag = (e) => {
    const d = dragRef.current;
    if (!d || d.mode !== 'key') return;
    const dx = e.clientX - d.startX;
    if (!d.moved) {
      if (Math.abs(dx) < 3) return;
      d.moved = true;
      if (!d.pushed) { d.pushed = true; onPushHistory?.(); }
    }
    const next = +timeFromClientX(e.clientX).toFixed(4);
    if (next === d.lastT) return;
    d.lastT = next;
    onMoveKey(d.prop, d.originT, next);
    setSelKey({ prop: d.prop, t: next });
  };
  const endKeyDrag = (e) => {
    const d = dragRef.current;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    dragRef.current = null;
    if (!d || d.mode !== 'key') return;
    onSeek((d.moved ? d.lastT : d.originT) * duration);
  };

  const hasKeyAt = (row) => (layerTracks[row.key] || []).some((k) => Math.abs(k.t - t) < 0.012);
  const ticks = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
  const selTrackKey = selKey && layerTracks[selKey.prop] ? layerTracks[selKey.prop].find((k) => Math.abs(k.t - selKey.t) < 0.004) : null;
  const selRow = selKey ? TRACK_ROWS.find((r) => r.key === selKey.prop) : null;

  return (
    <div className="timeline">
      <div className="tl-toolbar">
        <div className="tl-tabs">
          <span className="tl-tab active"><Diamond size={12} /> {anim.name}</span>
          <span className="tl-meta">{keyCount} keys · {animCount} animated layer{animCount === 1 ? '' : 's'}</span>
        </div>
        <div className="tl-controls">
          {selTrackKey && (
            <span className="tl-key-edit">
              <b>{selRow?.label} @ {(selKey.t * duration / 1000).toFixed(2)}s = {typeof selTrackKey.value === 'number' ? selTrackKey.value.toFixed(1) : selTrackKey.value}</b>
              <select value={selTrackKey.ease || 'easeInOut'} onChange={(e) => onSetEase(selKey.prop, selKey.t, e.target.value)} aria-label="Keyframe easing">
                {EASE_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
              <button className="tl-key-del" onClick={() => { onRemoveKey(selKey.prop, selKey.t); setSelKey(null); }} title="Delete selected keyframe" aria-label="Delete selected keyframe">×</button>
            </span>
          )}
          <button onClick={onStop} title="Go to start" aria-label="Go to start"><SkipBack size={14} /></button>
          <button className="tl-play" onClick={onTogglePlay} title={playing ? 'Pause (Space)' : 'Play (Space)'} aria-label={playing ? 'Pause timeline' : 'Play timeline'}>{playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}</button>
          <button onClick={() => onSeek(Math.min(duration, playheadMs + 100))} title="Step forward" aria-label="Step forward"><SkipForward size={14} /></button>
          <span className="tl-time">{fmtTime(playheadMs)} <i>/ {fmtTime(duration)}</i></span>
          <button className={`tl-loop ${loop ? 'on' : ''}`} onClick={onToggleLoop} title="Loop playback" aria-label="Loop playback"><Repeat size={13} /></button>
          <label className="tl-dur">Duration
            <select value={duration} onChange={(e) => onSetDuration(Number(e.target.value))} aria-label="Animation duration">
              {[500, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 6000, 8000, 10000].map((d) => <option key={d} value={d}>{(d / 1000).toFixed(d % 1000 ? 1 : 0)}s</option>)}
            </select>
          </label>
        </div>
      </div>
      <div className="tl-body">
        <div className="tl-names">
          <div className="tl-names-head">
            {selectedLayer ? (
              <><span className={`tl-layer-dot type-${selectedLayer.type}`} /><b>{selectedLayer.name}</b></>
            ) : <span className="tl-none">Tracks</span>}
          </div>
          {selectedLayer ? TRACK_ROWS.map((row) => {
            const keys = layerTracks[row.key] || [];
            const active = hasKeyAt(row);
            return (
              <div className="tl-name-row" key={row.key}>
                <button className={`key-toggle ${active ? 'active' : ''}`} onClick={() => onToggleKey(row)} title={active ? `Remove ${row.label} key` : `Key ${row.label} at playhead`} aria-label={`${active ? 'Remove' : 'Add'} ${row.label} keyframe`}><Diamond size={11} fill={active ? 'currentColor' : 'none'} /></button>
                <span>{row.label}</span>
                <em>{keys.length || ''}</em>
              </div>
            );
          }) : (
            <div className="tl-empty-names">
              <p>Select a layer to view and key its tracks.</p>
              {animatedLayers.map((l) => <button key={l.id} onClick={() => onSelectLayer(l.id)}><span className={`tl-layer-dot type-${l.type}`} />{l.name}<em>{Object.values(anim.tracks[l.id]).reduce((n, a) => n + a.length, 0)} keys</em></button>)}
              {!animatedLayers.length && <small>No keyframes in {anim.name} yet. Select a layer, then press the diamond beside a property or run the AI Agent.</small>}
            </div>
          )}
        </div>
        <div
          className="tl-grid" ref={areaRef} onPointerDown={startScrub} onPointerMove={moveScrub} onPointerUp={endScrub} onPointerCancel={endScrub}
          role="slider" aria-label="Timeline playhead" aria-valuemin={0} aria-valuemax={duration} aria-valuenow={Math.round(playheadMs)} tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'ArrowRight') onSeek(Math.min(duration, playheadMs + 50)); if (e.key === 'ArrowLeft') onSeek(Math.max(0, playheadMs - 50)); }}
        >
          <div className="tl-ruler">
            {ticks.map((u) => <span key={u} style={{ left: `${u * 100}%` }} className={u === 0 ? 'first' : u === 1 ? 'last' : ''}>{(u * duration / 1000).toFixed(2)}s</span>)}
          </div>
          {selectedLayer && TRACK_ROWS.map((row) => {
            const keys = layerTracks[row.key] || [];
            return (
              <div className="tl-row" key={row.key}>
                {keys.map((k, i) => {
                  const selected = selKey && selKey.prop === row.key && Math.abs(k.t - selKey.t) < 0.004;
                  return (
                    <button
                      key={`${k.t}-${i}`}
                      className={`tl-key ${Math.abs(k.t - t) < 0.012 ? 'at-playhead' : ''} ${k.mode === 'linear' || k.ease === 'hold' ? 'linear' : ''} ${selected ? 'selected' : ''}`}
                      style={{ left: `${k.t * 100}%` }}
                      title={`${row.label}: ${typeof k.value === 'number' ? k.value.toFixed(1) : k.value} at ${(k.t * duration / 1000).toFixed(2)}s — drag to retime, Delete key to remove`}
                      aria-label={`${row.label} key at ${(k.t * duration / 1000).toFixed(2)} seconds`}
                      onPointerDown={(e) => startKeyDrag(e, row, k)}
                      onPointerMove={moveKeyDrag}
                      onPointerUp={endKeyDrag}
                      onPointerCancel={endKeyDrag}
                      onKeyDown={(e) => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); onRemoveKey(row.key, k.t); if (selected) setSelKey(null); } }}
                    ><i /></button>
                  );
                })}
              </div>
            );
          })}
          <div className="tl-playhead" style={{ left: `${t * 100}%` }}><i /></div>
        </div>
      </div>
      {!selectedLayer && layers.length > 0 && (
        <div className="tl-select-hint">Tip: choose a layer in the Hierarchy, then click <Diamond size={10} /> to key a property at the playhead. Drag keys on the timeline to retime them.</div>
      )}
    </div>
  );
}
