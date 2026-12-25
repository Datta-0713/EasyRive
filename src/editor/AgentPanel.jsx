import React, { useRef, useState } from 'react';
import { Activity, Check, ImagePlus, Loader2, Orbit, Play, Radio, RefreshCcw, Sparkles, Trash2, UploadCloud, Wand2, Waves, Zap } from 'lucide-react';
import { AGENT_PRESETS } from './model.js';

const PRESET_ICONS = { float: Sparkles, bounce: Activity, orbit: Orbit, pulse: Radio, wave: Waves, reveal: Zap };
const QUICK_PROMPTS = ['Float with drifting sparkles', 'Bounce with a springy landing', 'Orbit with glowing satellites'];
const STEPS = ['Reading pixels & lifting palette', 'Separating subject from background', 'Designing motion & building keyframes', 'Adding shadow, halo & FX layers'];

export default function AgentPanel({ image, onFile, preset, setPreset, prompt, setPrompt, intensity, setIntensity, duration, setDuration, onGenerate, onSample, onClear, busy, step, result, generated, onPlay, onReset }) {
  const inputRef = useRef(null);
  const [drag, setDrag] = useState(false);
  const pick = () => inputRef.current?.click();
  const dropped = (e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); };
  return (
    <div className="agent-panel">
      <div className="agent-head">
        <div className="agent-title"><span className="agent-orb"><Wand2 size={14} /></span><div><b>Image → Motion Agent</b><small>Procedural motion rig · local engine</small></div></div>
      </div>
      <input ref={inputRef} className="visually-hidden" type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} aria-label="Upload an image for the AI agent" />
      {!image ? (
        <div className={`agent-drop ${drag ? 'drag' : ''}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={dropped}>
          <span className="drop-icon"><UploadCloud size={22} /></span>
          <b>Drop an image to animate</b>
          <p>PNG, JPG, WebP, GIF or SVG. Analyzed entirely in your browser.</p>
          <div className="agent-drop-actions">
            <button className="agent-primary sm" onClick={pick}><ImagePlus size={14} /> Choose image</button>
            <button className="agent-ghost sm" onClick={onSample}>Use sample</button>
          </div>
        </div>
      ) : (
        <div className="agent-image-card">
          <div className="agent-thumb" style={{ background: `linear-gradient(135deg, ${image.palette?.[0]?.css || '#333'}, ${image.palette?.[1]?.css || '#111'})` }}><img src={image.dataUrl} alt="Uploaded source for animation" /></div>
          <div className="agent-image-info">
            <b title={image.name}>{image.name}</b>
            <small>{image.width} × {image.height} px</small>
            <div className="palette-row">{image.palette?.map((p, i) => <i key={i} style={{ background: p.hex }} title={p.hex} />)}</div>
            <div className="agent-image-actions">
              <button onClick={pick}><RefreshCcw size={11} /> Replace</button>
              <button onClick={onClear}><Trash2 size={11} /> Remove</button>
            </div>
          </div>
        </div>
      )}

      <div className="agent-section">
        <label>Motion style</label>
        <div className="preset-grid">
          {AGENT_PRESETS.map((p) => {
            const Icon = PRESET_ICONS[p.id] || Sparkles;
            return <button key={p.id} className={`preset ${preset === p.id ? 'on' : ''}`} onClick={() => setPreset(p.id)} title={p.hint}><Icon size={15} /><span>{p.label}</span>{preset === p.id && <Check size={11} className="preset-check" />}</button>;
          })}
        </div>
      </div>

      <div className="agent-section">
        <label htmlFor="agent-prompt">Describe the motion <small>(optional)</small></label>
        <textarea id="agent-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. Make it float with orbiting sparkles…" rows={2} />
        <div className="quick-prompts">{QUICK_PROMPTS.map((q) => <button key={q} onClick={() => setPrompt(q)}>{q}</button>)}</div>
      </div>

      <div className="agent-sliders">
        <div><label>Intensity <b>{intensity.toFixed(1)}×</b></label><input type="range" min="0.5" max="1.8" step="0.1" value={intensity} onChange={(e) => setIntensity(Number(e.target.value))} /></div>
        <div><label>Duration <b>{(duration / 1000).toFixed(1)}s</b></label><input type="range" min="1200" max="6000" step="200" value={duration} onChange={(e) => setDuration(Number(e.target.value))} /></div>
      </div>

      <button className="agent-primary block" onClick={onGenerate} disabled={!image || busy}>
        {busy ? <><Loader2 size={15} className="spin" /> Generating motion…</> : <><Wand2 size={15} /> {generated ? 'Regenerate animation' : 'Generate animation'}</>}
      </button>

      {busy && (
        <div className="agent-progress">
          {STEPS.map((s, i) => <div key={s} className={i < step ? 'done' : i === step ? 'current' : ''}><span>{i < step ? <Check size={10} /> : i === step ? <Loader2 size={10} className="spin" /> : i + 1}</span>{s}</div>)}
        </div>
      )}

      {generated && result && !busy && (
        <div className="agent-result">
          <div className="agent-result-head"><span><Sparkles size={13} /> Animation ready</span><small>{result.preset}</small></div>
          <div className="agent-stats"><div><b>{result.summary.keyframes}</b><small>keyframes</small></div><div><b>{result.summary.layers}</b><small>layers</small></div><div><b>{(result.duration / 1000).toFixed(1)}s</b><small>duration</small></div></div>
          <p>Procedural rig with shadow, halo and FX attached. Press play, then tweak any layer or keyframe by hand.</p>
          <div className="agent-result-actions">
            <button className="agent-primary sm" onClick={onPlay}><Play size={13} fill="currentColor" /> Play result</button>
            <button className="agent-ghost sm" onClick={onReset}><Trash2 size={12} /> Reset animation</button>
          </div>
        </div>
      )}
      {!generated && !busy && (
        <p className="agent-foot">Images never leave your device. Motion is designed by a deterministic procedural engine — no external AI service required.</p>
      )}
    </div>
  );
}
