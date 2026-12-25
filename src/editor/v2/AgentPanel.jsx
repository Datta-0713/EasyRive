// Motion Agent drawer (M5). A local motion designer: the prompt is matched against preset keywords
// and the chosen preset writes real keyframes (see scene/agent.js). No external AI service is called.
import { useMemo, useState } from 'react';
import {
  Activity, ArrowUp, Check, ChevronDown, HeartPulse, Play, RotateCw, Shuffle, Sparkles, Undo2, Wand2, Waves, Wind, X, Zap,
} from 'lucide-react';
import * as S from '../scene/index.js';
import { AGENT_PRESETS, planAgentMotion, pickAgentPreset, agentDefaultTargets, normPrompt } from '../scene/agent.js';
import { useEditor } from './ctx.js';

const PRESET_ICONS = { float: Sparkles, pulse: HeartPulse, breathe: Wind, sway: Shuffle, spin: RotateCw, bounce: Activity, shake: Zap, fade: ArrowUp, wave: Waves };
const QUICK_PROMPTS = ['Bounce with a springy landing', 'Slow gentle float', 'Nervous shake', 'Fade in once', 'Flag-like wave'];

/** Layers the plan will animate: the selection (minus layers whose ancestor is also selected), else
 *  every root layer that is not a backdrop (see agentDefaultTargets). */
export function agentTargetIds(store) {
  const doc = store.state.doc;
  const picked = store.state.sel.map((id) => doc.nodes[id]).filter((n) => n && n.type !== 'bone' && !n.locked);
  if (picked.length) {
    const ids = picked.map((n) => n.id);
    return ids.filter((id) => {
      let p = doc.nodes[id] && doc.nodes[id].parent;
      while (p) { if (ids.includes(p)) return false; p = doc.nodes[p] && doc.nodes[p].parent; }
      return true;
    });
  }
  const rc = S.buildRenderContext(doc, {});
  return agentDefaultTargets(doc, (id) => { try { return S.worldBounds(doc, id, rc); } catch (e) { return null; } });
}

export default function AgentPanel({ onClose, prompt: promptProp, onPrompt }) {
  const store = useEditor();
  const s = store.state;
  const doc = s.doc;
  const [presetId, setPresetId] = useState('float');
  const [localPrompt, setLocalPrompt] = useState('');
  const prompt = promptProp != null ? promptProp : localPrompt;
  const setPrompt = onPrompt || setLocalPrompt;
  const [seconds, setSeconds] = useState(AGENT_PRESETS[0].seconds);
  const [intensity, setIntensity] = useState(1);
  const [dest, setDest] = useState('new');
  const [result, setResult] = useState(null);

  const preset = AGENT_PRESETS.find((p) => p.id === presetId) || AGENT_PRESETS[0];
  const targets = useMemo(() => agentTargetIds(store), [doc, s.sel, s.v]); // eslint-disable-line react-hooks/exhaustive-deps
  const anim = s.animId ? doc.animations.find((a) => a.id === s.animId) : doc.animations[0];
  const plan = useMemo(() => planAgentMotion({
    doc, targets, preset: presetId, prompt, intensity, duration: seconds,
    animationName: dest === 'current' && anim ? anim.name : undefined,
  }), [doc, targets, presetId, prompt, intensity, seconds, dest, anim]);

  const pickPreset = (p) => { setPresetId(p.id); setSeconds(p.seconds); };
  const applyPrompt = (text) => {
    setPrompt(text);
    const text2 = normPrompt(text);
    if (text2) { const pick = pickAgentPreset(text, presetId); if (pick.matched) { setPresetId(pick.preset.id); setSeconds(pick.preset.seconds); } }
  };
  const generate = () => {
    const res = store.agentApply(plan, { mode: dest });
    if (!res) return;
    const a = store.state.doc.animations.find((x) => x.id === res.animId);
    setResult({ animId: res.animId, summary: plan.summary, name: a ? a.name : plan.animationName, created: res.created, frames: plan.duration, loop: plan.loop });
  };
  // A result card is only meaningful while its animation exists: after an undo/redo elsewhere it hides.
  const resultLive = result && doc.animations.some((x) => x.id === result.animId);
  const names = targets.map((id) => doc.nodes[id] && doc.nodes[id].name).filter(Boolean);
  const shownNames = names.slice(0, 6);

  return (
    <aside className="v2-agent" data-agent="panel" aria-label="Motion Agent">
      <header className="v2-agent-head">
        <span className="v2-agent-title"><Wand2 size={14} /> Motion Agent</span>
        <span className="v2-agent-tag">local</span>
        <span className="v2-spacer" />
        <button className="v2-icon-btn" data-agent="close" title="Close Motion Agent" onClick={onClose}><X size={14} /></button>
      </header>

      <div className="v2-agent-body">
        <p className="v2-agent-lead">Describe a motion or pick a preset. The agent writes real keyframes into the animation &mdash; you can keep editing them in the Timeline.</p>

        <label className="v2-agent-label" htmlFor="v2-agent-prompt">Prompt</label>
        <textarea
          id="v2-agent-prompt" data-agent="prompt" className="v2-agent-prompt" rows={2} spellCheck={false}
          placeholder='e.g. "bounce with a springy landing", "slow gentle float"'
          value={prompt} onChange={(e) => applyPrompt(e.target.value)}
        />
        <div className="v2-agent-chips">
          {QUICK_PROMPTS.map((q) => (
            <button key={q} className="v2-agent-chip" data-agent="chip" title={q} onClick={() => applyPrompt(q)}>{q}</button>
          ))}
        </div>

        <div className="v2-agent-label">Preset</div>
        <div className="v2-agent-presets" role="listbox" aria-label="Motion presets">
          {AGENT_PRESETS.map((p) => {
            const Icon = PRESET_ICONS[p.id] || Sparkles;
            const on = p.id === presetId;
            return (
              <button
                key={p.id} role="option" aria-selected={on} title={p.hint}
                data-preset={p.id} className={`v2-agent-preset ${on ? 'on' : ''}`}
                onClick={() => pickPreset(p)}
              >
                <Icon size={14} /><span>{p.label}</span>
              </button>
            );
          })}
        </div>
        <div className="v2-agent-hint">{preset.hint} &middot; {preset.loop === 'loop' ? 'loops' : 'one-shot'}</div>

        <div className="v2-agent-row">
          <label className="v2-agent-label" htmlFor="v2-agent-intensity">Intensity <b data-agent="intensity-val">{intensity.toFixed(2)}&times;</b></label>
          <input id="v2-agent-intensity" data-agent="intensity" className="v2-agent-range" type="range" min="0.3" max="2" step="0.05" value={intensity} onChange={(e) => setIntensity(Number(e.target.value))} />
        </div>
        <div className="v2-agent-row">
          <label className="v2-agent-label" htmlFor="v2-agent-seconds">Duration <b data-agent="seconds-val">{seconds.toFixed(2)} s</b><span className="v2-agent-note"> at 60 fps &rarr; {plan.duration} frames</span></label>
          <input id="v2-agent-seconds" data-agent="seconds" className="v2-agent-range" type="range" min="0.5" max="6" step="0.1" value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} />
        </div>

        <div className="v2-agent-label">Animate</div>
        <div className="v2-agent-targets" data-agent="targets">
          {names.length ? (
            <>
              <b>{names.length} layer{names.length === 1 ? '' : 's'}</b>
              <span>{shownNames.join(', ')}{names.length > shownNames.length ? ` +${names.length - shownNames.length} more` : ''}</span>
              <span className="v2-agent-note">{s.sel.length ? 'from the current selection' : 'no selection: every non-backdrop root layer'}</span>
            </>
          ) : <span>No layers to animate yet &mdash; draw a shape or pick a layer.</span>}
        </div>

        <div className="v2-agent-label">Write into</div>
        <div className="v2-agent-dest">
          <button data-agent="dest-new" className={`v2-agent-destbtn ${dest === 'new' ? 'on' : ''}`} onClick={() => setDest('new')}>New animation <span>{plan.animationName}</span></button>
          <button data-agent="dest-current" className={`v2-agent-destbtn ${dest === 'current' ? 'on' : ''}`} disabled={!anim} title={anim ? 'Replace the tracks of these layers in the active animation' : 'No animation yet'} onClick={() => setDest('current')}>Current <span>{anim ? anim.name : 'none'}</span></button>
        </div>
        {dest === 'current' && anim
          ? <div className="v2-agent-hint">Replaces this animation&rsquo;s tracks for the layers above and sets its duration, fps and loop to the plan.</div>
          : <div className="v2-agent-hint">Adds an animation to the document; existing animations are untouched.</div>}

        <div className="v2-agent-summary" data-agent="summary">
          <ChevronDown size={12} className="v2-agent-summary-ico" />
          <span>{plan.summary}</span>
        </div>
        {plan.notes.length > 0 && <div className="v2-agent-notes" data-agent="notes">{plan.notes.join(' · ')}</div>}

        <button className="v2-btn accent v2-agent-go" data-agent="generate" disabled={!plan.tracks.length} onClick={generate}>
          <Wand2 size={14} /> Generate motion
        </button>

        {resultLive && (
          <div className="v2-agent-result" data-agent="result">
            <div className="v2-agent-result-head"><Check size={13} /> <b>{result.name}</b> {result.created ? 'created' : 'updated'} &middot; {result.frames} frames &middot; {result.loop}</div>
            <div className="v2-agent-result-line">{result.summary}</div>
            <div className="v2-agent-result-actions">
              <button className="v2-btn" data-agent="play" title="Play the animation from frame 0" onClick={() => { store.seek(0); store.play(); }}><Play size={12} fill="currentColor" /> Play</button>
              <button className="v2-btn" data-agent="undo" title="Undo the generated motion (one undo step)" onClick={() => { store.undo(); setResult(null); }}><Undo2 size={12} /> Undo</button>
            </div>
          </div>
        )}
      </div>

      <footer className="v2-agent-foot">
        Runs locally in your browser: deterministic motion presets and keyword matching &mdash; no neural network and no external AI service. Nothing leaves your machine.
      </footer>
    </aside>
  );
}
