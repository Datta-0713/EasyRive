import React, { useRef, useState } from 'react';
import {
  AlertTriangle, ArrowLeftRight, Check, Circle, Diamond, FlaskConical, GitBranch, Play, Plus, Square, Terminal, Trash2, Volume2, Workflow, X,
} from 'lucide-react';
import { SM_CONDITIONS, conditionLabel } from './model.js';

/* ============================= small UI ============================= */
export function CheckRow({ label, checked, onChange, children }) {
  return (
    <div className="insp-check-row">
      <button className={`insp-check ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)} aria-pressed={checked} aria-label={label}><span>{checked && <Check size={11} strokeWidth={3} />}</span></button>
      <label onClick={() => onChange(!checked)}>{label}</label>
      {children}
    </div>
  );
}

export function Field({ label, value, onChange, type = 'number', step = 1, min, max, suffix, disabled }) {
  return (
    <label className="insp-field">
      <span>{label}</span>
      <div className="insp-input-wrap">
        <input type={type} value={Number.isFinite(value) || type !== 'number' ? value : 0} step={step} min={min} max={max} disabled={disabled}
          onChange={(e) => onChange(type === 'number' ? (e.target.value === '' ? 0 : Number(e.target.value)) : e.target.value)} />
        {suffix && <em>{suffix}</em>}
      </div>
    </label>
  );
}

const stateName = (project, id) => {
  if (id === 'entry') return 'Entry';
  if (id === 'any') return 'Any State';
  if (id === 'exit') return 'Exit';
  return project.animations.find((a) => a.id === id)?.name || 'missing state';
};

/* ============================= state machine graph ============================= */
function TransitionForm({ sm, animations, onAdd }) {
  const [from, setFrom] = useState('entry');
  const [to, setTo] = useState('');
  const [cond, setCond] = useState('onComplete');
  const [inputId, setInputId] = useState('');
  const fromId = from === 'entry' || from === 'any' || animations.some((a) => a.id === from) ? from : 'entry';
  const toId = to === 'exit' || animations.some((a) => a.id === to) ? to : (animations[0]?.id || 'exit');
  const conds = fromId === 'entry' ? ['always', 'pointerDown', 'bool', 'trigger'] : ['onComplete', 'pointerDown', 'bool', 'trigger'];
  const condId = conds.includes(cond) ? cond : conds[0];
  const needsInput = condId === 'bool' || condId === 'trigger';
  const inputs = (sm.inputs || []).filter((i) => i.type === (condId === 'bool' ? 'boolean' : 'trigger'));
  const inputVal = inputs.some((i) => i.id === inputId) ? inputId : (inputs[0]?.id || '');
  return (
    <div className="sm-form">
      <div className="sm-form-row">
        <label>From<select value={fromId} onChange={(e) => setFrom(e.target.value)} aria-label="Transition from"><option value="entry">Entry</option><option value="any">Any State</option>{animations.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>To<select value={toId} onChange={(e) => setTo(e.target.value)} aria-label="Transition to">{animations.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}<option value="exit">Exit</option></select></label>
      </div>
      <div className="sm-form-row">
        <label>Condition<select value={condId} onChange={(e) => { setCond(e.target.value); }} aria-label="Transition condition">{conds.map((c) => <option key={c} value={c}>{SM_CONDITIONS.find((x) => x.id === c)?.label || c}</option>)}</select></label>
        {needsInput && <label>Input<select value={inputVal} onChange={(e) => setInputId(e.target.value)} aria-label="Transition input">{inputs.length ? inputs.map((i) => <option key={i.id} value={i.id}>{i.name}</option>) : <option value="">no {condId === 'bool' ? 'boolean' : 'trigger'} input</option>}</select></label>}
      </div>
      <button className="mini-primary sm-add-tr" disabled={needsInput && !inputVal} onClick={() => onAdd({ from: fromId, to: toId, condition: condId, inputId: needsInput ? inputVal : null })}><Plus size={13} /> Add transition</button>
    </div>
  );
}

export function StateMachinePanel({ project, activeAnimId, smActive, smStateId, smTrace, onSelectAnim, onOpenAnimate, onPlaySM, onStopSM, onAddTransition, onRemoveTransition, onAddInput, onRemoveInput, onToggleInput, onFireTrigger }) {
  const sm = project.stateMachine || { name: 'State Machine 1', inputs: [], transitions: [] };
  const anims = project.animations || [];
  const NODE_W = 132; const NODE_H = 32; const COL_X = 212; const EXIT_X = 500;
  const pos = { entry: { x: 18, y: 96 }, any: { x: 18, y: 186 }, exit: { x: EXIT_X, y: 96 } };
  anims.forEach((a, i) => { pos[a.id] = { x: COL_X, y: 26 + i * 58 }; });
  const canvasH = Math.max(276, 40 + anims.length * 58 + 28);
  const trs = sm.transitions || [];
  const groups = {};
  trs.forEach((t) => { const k = `${t.from}>${t.to}`; (groups[k] = groups[k] || []).push(t); });
  const lastTr = smTrace?.[0]?.trId || null;
  const runningAnim = smStateId && smStateId !== 'exit' ? anims.find((a) => a.id === smStateId) : null;

  return (
    <div className="sm-panel">
      <div className="sm-toolbar">
        <div className="sm-tabs">
          <button className={`sm-play ${smActive ? 'on' : ''}`} onClick={smActive ? onStopSM : onPlaySM} aria-label={smActive ? 'Stop state machine' : 'Play state machine'} title={smActive ? 'Stop state machine' : 'Play state machine'}>{smActive ? <Square size={12} fill="currentColor" /> : <Play size={13} fill="currentColor" />}</button>
          <span className="sm-tab active"><Workflow size={13} /> {sm.name}</span>
          <span className="sm-run-state">{smActive ? (runningAnim ? `Running · ${runningAnim.name}` : 'Running') : 'Stopped'}</span>
        </div>
        <div className="sm-tools"><span>Entry → {stateName(project, trs.find((t) => t.from === 'entry')?.to || '∅')}</span></div>
      </div>
      <div className="sm-body">
        <div className="sm-graph">
          <div className="sm-canvas" style={{ width: EXIT_X + NODE_W + 28, height: canvasH }}>
            <svg className="sm-edges" width={EXIT_X + NODE_W + 28} height={canvasH} aria-hidden="true">
              <defs>
                <marker id="sm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#6c6c78" /></marker>
                <marker id="sm-arrow-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#4cc9ff" /></marker>
              </defs>
              {trs.map((t) => {
                const a = pos[t.from]; const b = pos[t.to]; if (!a || !b) return null;
                const g = groups[`${t.from}>${t.to}`]; const idx = g.indexOf(t); const off = (idx - (g.length - 1) / 2) * 15;
                const same = t.from === t.to;
                const x1 = a.x + NODE_W; const y1 = a.y + NODE_H / 2 + off;
                const x2 = b.x; const y2 = b.y + NODE_H / 2 + off;
                const d = same
                  ? `M ${x1} ${y1} C ${x1 + 54} ${y1 - 34}, ${x2 + 54} ${y2 + 34}, ${x2} ${y2 + 8}`
                  : `M ${x1} ${y1} C ${x1 + 64} ${y1}, ${x2 - 64} ${y2}, ${x2} ${y2}`;
                const on = smActive && lastTr === t.id;
                const mx = same ? x1 + 44 : (x1 + x2) / 2; const my = same ? (y1 + y2) / 2 - 20 : (y1 + y2) / 2 - 3;
                return (
                  <g key={t.id} className={on ? 'on' : ''}>
                    <path d={d} fill="none" stroke={on ? '#4cc9ff' : '#62626e'} strokeWidth={on ? 2 : 1.4} markerEnd={`url(#${on ? 'sm-arrow-on' : 'sm-arrow'})`} />
                    <text x={mx} y={my} textAnchor="middle" className="sm-edge-label">{conditionLabel(sm, t)}</text>
                  </g>
                );
              })}
            </svg>
            <div className="sm-node entry" style={{ left: pos.entry.x, top: pos.entry.y }}>Entry</div>
            <div className="sm-node any" style={{ left: pos.any.x, top: pos.any.y }}>Any State</div>
            <div className="sm-node exit" style={{ left: pos.exit.x, top: pos.exit.y }}>Exit</div>
            {anims.map((a) => (
              <button key={a.id} className={`sm-node anim ${activeAnimId === a.id ? 'selected' : ''} ${smActive && smStateId === a.id ? 'running' : ''}`} style={{ left: pos[a.id].x, top: pos[a.id].y }} onClick={() => onSelectAnim(a.id)} onDoubleClick={() => onOpenAnimate(a.id)} title="Click to select · double-click to edit keyframes in the Timeline">
                <ArrowLeftRight size={13} /> {a.name}{smActive && smStateId === a.id && <i className="sm-live-dot" />}
              </button>
            ))}
          </div>
          <div className="sm-hint">Double-click a state to open it in the Timeline. Press <b>Play</b> to run Entry → states → Exit with the inputs on the right.</div>
        </div>
        <div className="sm-config">
          <div className="sm-config-scroll">
            <div className="sm-sec-title">Inputs <span>{sm.inputs.length}</span></div>
            {sm.inputs.length === 0 && <div className="sm-none">No inputs. Add a boolean or trigger to gate transitions.</div>}
            {sm.inputs.map((inp) => (
              <div className="sm-input-row" key={inp.id}>
                <span className="sm-input-name">{inp.name}<em>{inp.type}</em></span>
                {inp.type === 'boolean'
                  ? <button className={`sm-toggle ${inp.value ? 'on' : ''}`} onClick={() => onToggleInput(inp.id)} aria-label={`Toggle ${inp.name}`} aria-pressed={!!inp.value}>{inp.value ? 'true' : 'false'}</button>
                  : <button className="sm-fire" onClick={() => onFireTrigger(inp.id)} aria-label={`Fire ${inp.name}`}>Fire</button>}
                <button className="sm-x" onClick={() => onRemoveInput(inp.id)} title={`Remove ${inp.name}`} aria-label={`Remove ${inp.name}`}><X size={11} /></button>
              </div>
            ))}
            <div className="sm-add-row"><button onClick={() => onAddInput('boolean')}><Plus size={11} /> Boolean</button><button onClick={() => onAddInput('trigger')}><Plus size={11} /> Trigger</button></div>

            <div className="sm-sec-title">Transitions <span>{trs.length}</span></div>
            {trs.length === 0 && <div className="sm-none">No transitions yet. Add one below or the machine cannot start.</div>}
            {trs.map((t) => (
              <div className={`sm-tr-row ${smActive && lastTr === t.id ? 'on' : ''}`} key={t.id}>
                <span><b>{stateName(project, t.from)}</b> → <b>{stateName(project, t.to)}</b><em>{conditionLabel(sm, t)}</em></span>
                <button className="sm-x" onClick={() => onRemoveTransition(t.id)} title="Remove transition" aria-label={`Remove transition ${stateName(project, t.from)} to ${stateName(project, t.to)}`}><Trash2 size={11} /></button>
              </div>
            ))}
            <TransitionForm sm={sm} animations={anims} onAdd={onAddTransition} />
            {smTrace?.length > 0 && (
              <>
                <div className="sm-sec-title">Run log <span>{smTrace.length}</span></div>
                <div className="sm-trace">{smTrace.slice(0, 6).map((e, i) => <p key={`${e.at}-${i}`}><span>{e.at}</span>{e.text}</p>)}</div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================= status panels ============================= */
const LOG_TAG = { info: 'LOG', warn: 'WARN', error: 'ERR', input: '›', result: '←' };

const fmtClock = (t) => `${(t / 1000).toFixed(2)}s`;

export function StatusPanel({ kind, logs, changes, issues, testResults, onRunChecks, audio, audioEvents, animDuration, onImportAudio, onAddAudioEvent, onRemoveAudioEvent, onSeek, onConsoleRun, onConsoleClear, onClose, onSelectIssue, projectName, playheadMs }) {
  const titles = { console: ['Console', Terminal], problems: ['Problems', AlertTriangle], changes: ['Changes', GitBranch], testing: ['Testing', FlaskConical], audio: ['Audio', Volume2] };
  const [title, Icon] = titles[kind] || titles.console;
  const [cmd, setCmd] = useState('');
  const [history, setHistory] = useState([]);
  const [histIdx, setHistIdx] = useState(-1);
  const logRef = useRef(null);
  const inputRef = useRef(null);
  const submit = (e) => {
    e.preventDefault();
    const src = cmd.trim(); if (!src) return;
    setHistory((h) => [src, ...h].slice(0, 40)); setHistIdx(-1); setCmd('');
    onConsoleRun(src);
    window.setTimeout(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, 30);
  };
  const onCmdKey = (e) => {
    if (e.key === 'ArrowUp' && history.length) { e.preventDefault(); const i = Math.min(history.length - 1, histIdx + 1); setHistIdx(i); setCmd(history[i]); }
    if (e.key === 'ArrowDown') { e.preventDefault(); const i = histIdx - 1; setHistIdx(i); setCmd(i >= 0 ? history[i] : ''); }
  };
  const passed = testResults ? testResults.filter((t) => t.ok).length : 0;

  return (
    <div className="status-panel">
      <div className="sm-toolbar">
        <div className="sm-tabs"><span className="sm-tab active"><Icon size={13} /> {title} <X size={12} onClick={onClose} /></span></div>
        <div className="sm-tools"><span className="status-sub">{projectName} · {kind === 'console' ? 'JavaScript console with live `api`' : 'live document'}</span></div>
      </div>
      <div className="status-content">
        {kind === 'console' && (
          <div className="console-wrap">
            <div className="console-log" ref={logRef}>
              {logs.map((l, i) => <p key={i} className={l.type}><span>{l.time}</span><b>{LOG_TAG[l.type] || 'LOG'}</b><code>{l.msg}</code></p>)}
            </div>
            <form className="console-form" onSubmit={submit}>
              <span className="console-caret">›</span>
              <input ref={inputRef} value={cmd} onChange={(e) => setCmd(e.target.value)} onKeyDown={onCmdKey} placeholder='Run JavaScript against the live document — try api.help()' aria-label="Console command" spellCheck={false} autoComplete="off" />
              <button type="submit">Run</button>
              <button type="button" className="ghost" onClick={() => { onConsoleClear(); if (inputRef.current) inputRef.current.focus(); }}>Clear</button>
            </form>
          </div>
        )}
        {kind === 'problems' && (
          issues.length === 0
            ? <div className="status-empty"><Check size={22} /><b>No problems in {projectName}</b><span>Artboard, layers, keyframes, rig, bindings and state machine all validate cleanly.</span></div>
            : <div className="issue-list">{issues.map((it) => <button key={it.id} className={`issue ${it.level}`} onClick={() => onSelectIssue(it)}><span className="issue-ico">{it.level === 'info' ? <Circle size={11} /> : <AlertTriangle size={13} />}</span><code>{it.code}</code><span>{it.msg}</span></button>)}</div>
        )}
        {kind === 'changes' && (
          changes.length === 0
            ? <div className="status-empty"><GitBranch size={20} /><b>No changes yet</b><span>Edits you make — layers, keyframes, rig, bindings, state machine — appear here in order.</span></div>
            : <div className="changes-list">{changes.map((c) => <p key={c.id}><i className="avatar-dot">DB</i><span><b>You</b> {c.text}{c.count > 1 ? ` ×${c.count}` : ''}</span><em>{new Date(c.at).toLocaleTimeString([], { hour12: false })}</em></p>)}</div>
        )}
        {kind === 'testing' && (
          <div className="testing-wrap">
            <div className="testing-head">
              <div><b>Preview checks</b><p>Runs real checks against the current document: geometry, keyframe sampling at 60 fps, state machine entry and data bindings.</p></div>
              <button className="mini-primary" onClick={onRunChecks}>{testResults ? 'Run again' : 'Run checks'}</button>
            </div>
            {testResults && (
              <ul className="test-list">
                {testResults.map((t) => <li key={t.label} className={t.ok ? 'ok' : 'fail'}><span className="test-mark">{t.ok ? <Check size={12} /> : <X size={12} />}</span><div><b>{t.label}</b><em>{t.detail}</em></div></li>)}
                <li className="test-sum"><b>{passed}/{testResults.length} checks passed</b></li>
              </ul>
            )}
          </div>
        )}
        {kind === 'audio' && (
          <div className="audio-wrap">
            {audio ? (
              <>
                <div className="audio-meta"><Volume2 size={13} /><b>{audio.name}</b><span>{(audio.duration / 1000).toFixed(2)}s</span><span>{audioEvents.length} event{audioEvents.length === 1 ? '' : 's'}</span></div>
                <div className="waveform live" aria-label={`Waveform of ${audio.name}`}>{(audio.peaks || []).map((p, i) => <i key={i} style={{ height: `${Math.round(8 + Math.min(1, p) * 88)}%` }} />)}</div>
                <div className="audio-actions">
                  <button className="mini-ghost" onClick={onImportAudio}>Replace audio</button>
                  <button className="mini-primary" onClick={() => { onAddAudioEvent(); }}><Plus size={13} /> Add event at {fmtClock(playheadMs)}</button>
                  <span className="status-sub">Playback is synced to the timeline; events log to Console and fire on the frame they are crossed.</span>
                </div>
                {audioEvents.length > 0 && (
                  <div className="audio-events">{audioEvents.map((ev) => (
                    <div className={`audio-ev ${Math.abs(ev.t * animDuration - playheadMs) < 60 ? 'near' : ''}`} key={ev.id}>
                      <button className="audio-ev-go" onClick={() => onSeek(ev.t * animDuration)} title="Jump to event"><Diamond size={11} /> {ev.name}</button>
                      <em>{fmtClock(ev.t * animDuration)}</em>
                      <button className="sm-x" onClick={() => onRemoveAudioEvent(ev.id)} title={`Remove ${ev.name}`} aria-label={`Remove ${ev.name}`}><X size={11} /></button>
                    </div>
                  ))}</div>
                )}
              </>
            ) : (
              <div className="audio-empty">
                <div className="waveform"><i style={{ height: '10%' }} /><i style={{ height: '18%' }} /><i style={{ height: '12%' }} /><i style={{ height: '22%' }} /><i style={{ height: '9%' }} /></div>
                <div><b>No audio attached</b><p>Import an MP3, WAV or OGG file to decode its real waveform. Playback then stays in sync with the timeline and audio events fire as the playhead crosses them.</p></div>
                <button className="mini-primary" onClick={onImportAudio}><Volume2 size={13} /> Import audio</button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
