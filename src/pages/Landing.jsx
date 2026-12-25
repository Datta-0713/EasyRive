import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight,
  Copy, Play, Sparkles, Menu, X, Terminal, Upload, Image as ImageIcon, Wand2,
  Layers, Workflow, Database, SlidersHorizontal, Type, Gamepad2, Accessibility,
  List, Boxes, Languages, Code2, Brush, AudioLines, Component, Joystick,
  Scissors, Library, Box, Cpu, Globe, Smartphone, Monitor, Car, Tv, CircleDot,
} from 'lucide-react';
import '../styles/landing.css';

const goEditor = (query = '') => {
  window.history.pushState({}, '', `/editor${query}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
};

export function RiveMark({ size = 30, color = 'currentColor', strokeWidth = 3.4 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <path d="M8 9h15.5c5.2 0 9 3.4 9 8.4s-3.8 8.6-9 8.6H15" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M19 26l12.5 9.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </svg>
  );
}

const NAV = [
  {
    label: 'Products',
    links: [
      ['Rive Editor', 'Draw, rig, animate and ship in one professional tool.', 'editor'],
      ['AI Image Agent', 'Turn a single image into a layered, keyframed animation.', 'agent'],
      ['Rive CLI', 'Plain-text RML that coding agents can read and write.', 'cli'],
      ['Rive Renderer', 'Real-time vector and raster rendering on every GPU.', 'renderer'],
      ['Runtimes', 'Native players for web, mobile, desktop and consoles.', 'runtimes'],
    ],
  },
  {
    label: 'Use Cases',
    links: [
      ['Games', 'Character animation, menus and live ops screens.', 'games'],
      ['Apps & UI', 'Interactive onboarding, empty states and micro-interactions.', 'apps'],
      ['Automotive', 'HMI clusters, dashboards and in-car experiences.', 'auto'],
      ['Marketing', 'Scroll-stopping hero moments that stay lightweight.', 'marketing'],
    ],
  },
  {
    label: 'Resources',
    links: [
      ['Documentation', 'Guides for the editor, runtimes and state machines.', 'docs'],
      ['Learn Rive', 'Quickstart tutorial, scripting and layout courses.', 'learn'],
      ['Community', 'Share files, ask questions and show your work.', 'community'],
      ['Marketplace', 'Ready-made templates and interactive assets.', 'market'],
    ],
  },
];

const SHOWCASES = [
  { title: 'Dashboard', tag: 'Vehicles', desc: 'An unofficial concept made for BMW, an investor in Rive: an in-car experience with a map and media player, built in 24 hours.', runs: 'Car GPU, phone, kiosk, console, web', accent: '#ff7a1a' },
  { title: 'RiveBox', tag: 'Play', desc: 'A tiny arcade console that boots straight into a Rive-powered platformer. Every sprite, sound trigger and score tick is a state machine.', runs: 'Web, desktop, console', accent: '#9cff1c' },
  { title: 'Spotify Wrapped', tag: 'Data Binding', desc: 'A data-driven recap that turns a year of listening into springy charts, animated cards and shareable moments.', runs: 'iOS, Android, web', accent: '#1ed760' },
  { title: 'Rive City', tag: 'Games', desc: 'A drivable hovercar city with live HUD screens, animated billboards and a runtime-building title sequence.', runs: 'WebGPU, desktop, web', accent: '#42c8ff' },
  { title: 'Dead End Drive', tag: 'Interactive story', desc: 'A branching narrative where every choice swaps state machine layers without ever leaving the artboard.', runs: 'Web, mobile, tablet', accent: '#ff4d6d' },
  { title: 'Rocket Squadron', tag: 'Arcade', desc: 'A couch co-op shooter built entirely around Rive inputs, data binding and pooled particle artboards.', runs: 'Console, web, desktop', accent: '#ffb020' },
  { title: 'Duolingo', tag: 'Character', desc: 'Expressive character rigs with blend states that react to every tap, streak and mistake in real time.', runs: 'iOS, Android, web', accent: '#58cc02' },
  { title: 'Shoe configurator', tag: 'Commerce', desc: 'Swap materials, colors and silhouettes on a 3D-aware product stage with zero page reloads.', runs: 'Web, kiosk, tablet', accent: '#b388ff' },
  { title: 'Sentinel', tag: 'HMI', desc: 'A security operations wall with live gauges, alert timelines and state-driven map overlays.', runs: 'Desktop, wall displays, web', accent: '#ff5c35' },
];

const REALM_GAMES = [
  { title: 'Hot Keys', author: 'Guido Rosso', tone: 'keys', plays: '248K plays' },
  { title: 'GUMMY DROPS', author: 'Ross Plaskow', tone: 'gummy', plays: '191K plays' },
  { title: 'Bicycle Kicks', author: 'Guido Rosso', tone: 'bike', plays: '132K plays' },
];

const STEPS = [
  {
    n: '01', title: 'Start with a prompt',
    body: 'A first prompt like this gets you an early version: a city, a drivable car, working cockpit screens, and billboards. Your agent reads the CLI’s built-in docs as it works. Naming the Rive features you want helps it aim.',
    prompt: "Install the Rive CLI from rive.app/cli and use it to build a drivable night city. Put me in the driver’s seat of a hovercar whose dashboard screens and windshield HUD are live Rive artboards with state machines, animations and data binding. Fill the skyline with animated, clickable billboards that are also Rive artboards.",
    preview: 'prompt',
  },
  {
    n: '02', title: 'Watch it build',
    body: 'The preview window rebuilds every time your agent saves, and your agent checks its own work in it too.',
    preview: 'build',
  },
  {
    n: '03', title: 'Give notes',
    body: 'Rive City took many rounds like this one: lighting, the title sequence, performance, and polish. It is the same creative process you used before AI. Now you direct each round instead of doing every step by hand.',
    prompt: "Looks great, now let’s make it cinematic. Add a title screen where the city builds itself before the Rive logo appears, with lighting closer to golden hour. Make the HUD smaller and glassier and let me stop in front of a billboard and play with it.",
    preview: 'notes',
  },
  {
    n: '04', title: 'Shape it by hand',
    body: 'Draw, rig, and animate in the Rive Editor. Your agent pulls your changes and keeps going. Needs a free Rive account.',
    prompt: 'Push this to my Rive account so I can open it in the Editor.',
    preview: 'editor',
  },
  {
    n: '05', title: 'Ship it anywhere',
    body: 'Your agent builds a .riv and adds it to your app, site, or game with the Rive runtime for that platform, or makes the whole game in Rive. It runs on every platform below.',
    prompt: 'Build a .riv and add it to my iOS app.',
    preview: 'ship',
  },
];

const FEATURES = [
  { title: 'Rigging', tag: 'Bones & meshes', desc: 'Bones and meshes for vector and raster art, with Auto Trace and Auto Weights.', icon: Scissors, fx: 'rig', color: '#ff7a1a' },
  { title: 'State Machine', tag: 'Interactivity', desc: 'Interactivity without code. Logic and animation live together.', icon: Workflow, fx: 'state', color: '#4cc9ff' },
  { title: 'Data Binding', tag: 'Live data', desc: 'Drive any property from live data in your app or game.', icon: Database, fx: 'data', color: '#ff3d8b' },
  { title: 'Graph Editor', tag: 'Easing', desc: 'Shape every ease by hand across all keyed properties. Switch between Value Graph and Speed Graph.', icon: SlidersHorizontal, fx: 'graph', color: '#9cff1c' },
  { title: 'Timeline', tag: 'Animation', desc: 'Professional timeline tools. Animation plays live and blends at runtime.', icon: Layers, fx: 'timeline', color: '#ffb020' },
  { title: 'Layouts', tag: 'Responsive', desc: 'Responsive UI that reflows to fit any screen.', icon: Boxes, fx: 'layout', color: '#b388ff' },
  { title: 'Text', tag: 'Typography', desc: 'Crisp at any size and animated letter by letter.', icon: Type, fx: 'text', color: '#ff5c35' },
  { title: 'Scripting', tag: 'AnimaScript', desc: 'Write AnimaScript for logic, procedural motion, and custom drawing, right inside Rive.', icon: Code2, fx: 'code', color: '#5be37d' },
  { title: 'GPU Canvas', tag: '3D & shaders', desc: '3D models, cameras, lights, and shaders in the same scene as your vectors.', icon: Box, fx: 'gpu', color: '#5b8cff' },
  { title: 'Vector Feathering', tag: 'Rive invention', desc: 'Soft edges and glows on vector fills and strokes without the cost of a blur.', icon: Sparkles, fx: 'feather', color: '#ff67e3' },
  { title: 'Audio Events', tag: 'Sound', desc: 'Trigger sound effects from a keyframe, a state transition, or a listener.', icon: AudioLines, fx: 'audio', color: '#ffb020' },
  { title: 'Components', tag: 'Reusable', desc: 'Build a part once and reuse it everywhere. Change the original and every copy updates.', icon: Component, fx: 'component', color: '#4cc9ff' },
];

function useCopy() {
  const [copied, setCopied] = useState('');
  const copy = async (text, id) => {
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    setCopied(id);
    window.setTimeout(() => setCopied(''), 1600);
  };
  return [copied, copy];
}

function PromptButton({ text, id, copied, copy, dark = false, label = 'Copy' }) {
  return (
    <button className={`prompt-copy ${dark ? 'dark' : ''}`} onClick={() => copy(text, id)}>
      <span>{text}</span>
      <b>{copied === id ? <><Check size={13} /> Copied</> : <><Copy size={13} /> {label}</>}</b>
    </button>
  );
}

function Nav() {
  const [open, setOpen] = useState(null);
  const [mobile, setMobile] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <header className={`nav-wrap${scrolled ? ' scrolled' : ''}`}>
      <a className="brand" href="/" onClick={(e) => { e.preventDefault(); window.history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); }} aria-label="Rive home">
        <RiveMark size={34} color="#fff" strokeWidth={3.8} />
      </a>
      <nav className="main-nav" aria-label="Main">
        {NAV.map((group) => (
          <div className="nav-item" key={group.label} onMouseEnter={() => setOpen(group.label)} onMouseLeave={() => setOpen(null)}>
            <button className={open === group.label ? 'open' : ''} onClick={() => setOpen(open === group.label ? null : group.label)}>
              {group.label} <ChevronDown size={13} />
            </button>
            {open === group.label && (
              <div className="mega">
                <div className="mega-kicker">{group.label}</div>
                {group.links.map(([title, desc, key]) => (
                  <button key={title} className="mega-link" onClick={() => { setOpen(null); if (key === 'editor') goEditor('?agent=1'); else goEditor(); }}>
                    <span><strong>{title}</strong><small>{desc}</small></span>
                    <ArrowUpRight size={16} />
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        <a href="#pricing">Pricing</a>
        <a href="#downloads">Downloads</a>
        <a href="#realm" className="realm-link">Rive Realm <i>NEW</i></a>
      </nav>
      <div className="nav-right">
        <a href="#docs" className="docs-link">Docs</a>
        <button className="nav-cta" onClick={() => goEditor()}>Get Started</button>
        <button className="mobile-toggle" onClick={() => setMobile(!mobile)} aria-label="Toggle menu">{mobile ? <X size={20} /> : <Menu size={20} />}</button>
      </div>
      {mobile && (
        <div className="mobile-panel">
          {['Products', 'Use Cases', 'Resources', 'Pricing', 'Downloads', 'Docs'].map((l) => <a key={l} href={`#${l.toLowerCase()}`} onClick={() => setMobile(false)}>{l}</a>)}
          <button onClick={() => goEditor()}>Get Started</button>
        </div>
      )}
    </header>
  );
}

function Hero({ copied, copy }) {
  const [idx, setIdx] = useState(0);
  const [auto, setAuto] = useState(true);
  const showcase = SHOWCASES[idx];
  useEffect(() => {
    if (!auto) return undefined;
    const t = window.setInterval(() => setIdx((i) => (i + 1) % SHOWCASES.length), 6500);
    return () => window.clearInterval(t);
  }, [auto]);
  const move = (d) => { setAuto(false); setIdx((i) => (i + d + SHOWCASES.length) % SHOWCASES.length); };
  return (
    <section className="hero" style={{ '--accent': showcase.accent }}>
      <video className="hero-video" src="/assets/hero-car.mp4" autoPlay muted loop playsInline />
      <div className="hero-tint" />
      <div className="hero-grid">
        <div className="hero-main">
          <div className="hero-rule"><span /><span style={{ width: `${((idx + 1) / SHOWCASES.length) * 100}%` }} /></div>
          <p className="eyebrow">Agent speed. Artist control.</p>
          <h1><span className="h1-line">Build games, apps,</span><span className="h1-line">and interactive UI</span></h1>
          <p className="hero-lede">Make the whole thing in Rive, or add Rive to the products you already have. Build with your coding agent, by hand in the Rive Editor, or both.</p>
          <button className="btn primary big" onClick={() => goEditor()}>Start building free</button>
          <p className="agent-line">Have a coding agent? <button onClick={() => copy('Use the Rive CLI from rive.app/cli to build an interactive hero animation, then open it in the Rive Editor.', 'starter')}><span>{copied === 'starter' ? 'Prompt copied!' : 'Copy a starter prompt'}</span><Copy size={13} /></button></p>
        </div>
        <aside className="hero-showcase" onMouseEnter={() => setAuto(false)} onMouseLeave={() => setAuto(true)}>
          <div className="showcase-head"><span>{String(idx + 1).padStart(2, '0')} / 09</span><span>NOW PLAYING</span></div>
          <h2>{showcase.title}</h2>
          <p>{showcase.desc}</p>
          <dl>
            <div><dt>RUNS ON</dt><dd>{showcase.runs}</dd></div>
            <div><dt>USE CASE</dt><dd><a href="#use-cases">{showcase.tag}</a></dd></div>
          </dl>
          <div className="showcase-actions">
            <button onClick={() => goEditor('?agent=1')}><Play size={12} fill="currentColor" /> TRY IT LIVE</button>
            <button onClick={() => copy(`Build a ${showcase.title}-style interactive experience with the Rive CLI.`, 'source')}><Copy size={12} /> {copied === 'source' ? 'COPIED' : 'GET SOURCE'}</button>
          </div>
          <div className="showcase-controls">
            <button onClick={() => move(-1)} aria-label="Previous showcase"><ChevronLeft size={15} /></button>
            <div className="showcase-dots">
              {SHOWCASES.map((s, i) => <button key={s.title} className={i === idx ? 'on' : ''} style={{ '--dot': s.accent }} onClick={() => { setAuto(false); setIdx(i); }} aria-label={`Show ${s.title}`} />)}
            </div>
            <button onClick={() => move(1)} aria-label="Next showcase"><ChevronRight size={15} /></button>
          </div>
        </aside>
      </div>
      <div className="platforms" aria-label="Runs natively on all major platforms">
        <span>RUNS NATIVELY ON ALL MAJOR PLATFORMS</span>
        <div>
          <i><Globe size={15} /> Web</i><i><Smartphone size={15} /> Mobile</i><i><Monitor size={15} /> Desktop</i><i><Gamepad2 size={15} /> PS5</i><i><span className="txtmark">XBOX</span></i><i><span className="txtmark">SWITCH</span></i><i><Cpu size={15} /> Unity</i><i><Box size={15} /> Unreal</i><i><Car size={15} /> Cars</i><i><Tv size={15} /> Smart TV</i>
        </div>
      </div>
    </section>
  );
}

function Realm() {
  return (
    <section className="realm section-pad" id="realm">
      <div className="section-head split">
        <div>
          <p className="kicker">Rive Realm</p>
          <h2>Play. Make.<br /><em>Earn royalties.</em></h2>
        </div>
        <div className="realm-copy">
          <p>The Rive Realm completes the loop for Rive creators. Build with the Rive CLI and Rive Editor, then publish to the Rive Realm, where your work is free to play and you earn royalties by how much it’s played — the way artists do on music streaming platforms.</p>
          <div className="realm-ctas">
            <button className="btn primary" onClick={() => goEditor('?agent=1')}>Play now <ArrowUpRight size={16} /></button>
            <button className="btn ghost" onClick={() => goEditor()}>Publish yours <ArrowUpRight size={16} /></button>
          </div>
        </div>
      </div>
      <div className="realm-grid">
        {REALM_GAMES.map((g, i) => (
          <article className={`realm-card tone-${g.tone}`} key={g.title} onClick={() => goEditor('?agent=1')} role="button" tabIndex={0}>
            <div className="realm-art">
              {g.tone === 'keys' && <div className="keyboard"><span>Q</span><span>W</span><span>E</span><span className="hot">R</span><span>A</span><span>S</span><span>D</span><span>F</span><span>SPACE</span></div>}
              {g.tone === 'gummy' && <div className="gummies"><span /><span /><span /><span /><span /></div>}
              {g.tone === 'bike' && <div className="bike"><span className="wheel w1" /><span className="wheel w2" /><span className="frame" /><span className="rider" /></div>}
              <div className="play-badge"><Play size={22} fill="currentColor" /></div>
              <span className="card-no">0{i + 1}</span>
            </div>
            <div className="realm-meta">
              <div><h3>{g.title}</h3><p>by {g.author}</p></div>
              <span>{g.plays}</span>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function StepPreview({ type }) {
  if (type === 'prompt') {
    return (
      <div className="pv pv-terminal">
        <div className="pv-bar"><i /><i /><i /><span>agent — ~/city</span></div>
        <div className="pv-body mono">
          <p><b className="gr">➜</b> rive create city</p>
          <p className="dim">Installing the Rive CLI and setting up a project…</p>
          <p><b className="yl">●</b> Ran <span>curl -fsSL releases.rive.app/cli/install.sh | bash</span></p>
          <p><b className="yl">●</b> Ran <span>rive create city</span></p>
          <p><b className="yl">●</b> Ran <span>rive city</span> — preview window opened</p>
          <p><b className="gr">●</b> Edited <span>scene.rml</span> <em>+214</em> <em className="red">−3</em></p>
          <p className="typed">A first version is in the preview window: city, car, cockpit screens and billboards. Tell me what to change.<span className="caret" /></p>
        </div>
      </div>
    );
  }
  if (type === 'build' || type === 'notes') {
    return (
      <div className="pv pv-city">
        <div className={`city-sky ${type === 'notes' ? 'gold' : 'night'}`}><span className="sun" /><div className="city-skyline"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div></div>
        <div className="city-hud"><span className="hud-l">RIVE CITY</span><span className="speed">042 <small>KM/H</small></span><span className="hud-r">PREVIEW · {type === 'notes' ? 'GOLDEN HOUR' : 'LIVE'}</span></div>
        <div className="city-sign">RIVE</div>
        <div className="pv-caption"><span className="dot live" /> Watching for changes · scene.rml</div>
      </div>
    );
  }
  if (type === 'editor') {
    return (
      <div className="pv pv-editor">
        <img src="/assets/editor-ui.png" alt="The Rive Editor with artboards, state machine graph and timeline" />
        <div className="editor-float"><span><Workflow size={14} /> State Machine</span><span><Layers size={14} /> Timeline</span></div>
        <div className="pv-caption"><span className="dot" /> editing in Rive Editor · synced with your agent</div>
      </div>
    );
  }
  return (
    <div className="pv pv-ship">
      <div className="ship-ring"><RiveMark size={44} color="#fff" /></div>
      <div className="ship-chips">{['Web · JavaScript', 'iOS · Swift', 'Android · Kotlin', 'Flutter', 'Unity', 'Unreal', 'PS5', 'Smart TV'].map((x) => <span key={x}>{x}</span>)}</div>
      <div className="pv-caption"><span className="dot live" /> city.riv · 184 KB · verified</div>
    </div>
  );
}

function Steps({ copied, copy }) {
  const [active, setActive] = useState(0);
  const step = STEPS[active];
  return (
    <section className="steps section-pad" id="use-cases">
      <div className="steps-left">
        <p className="kicker">How to get started</p>
        <h2>Direct your agent.<br /><em>Then shape it by hand.</em></h2>
        <p className="lead">Start with one prompt in your coding agent. It installs the Rive CLI, builds a first version, and opens the CLI preview window on your screen — no account needed. Keep directing it, or open it in the Rive Editor for professional design and animation tools: rigging, timelines, state machines, and data binding.</p>
        <p className="fine">Works with Claude Code, Codex, Cursor, and any agent that runs commands on your computer. macOS (Apple Silicon), Windows, and Linux.</p>
        <div className="steps-actions">
          <button className="btn primary" onClick={() => copy(STEPS[0].prompt, 'step-start')}><Copy size={15} /> {copied === 'step-start' ? 'Starter prompt copied' : 'Copy starter prompt'}</button>
          <button className="text-link" onClick={() => goEditor()}>Open the Editor <ArrowRight size={15} /></button>
        </div>
      </div>
      <div className="steps-right">
        <div className="step-tabs" role="tablist">
          {STEPS.map((s, i) => <button key={s.n} role="tab" aria-selected={i === active} className={i === active ? 'on' : ''} onClick={() => setActive(i)}><b>{s.n}</b><span>{s.title}</span></button>)}
        </div>
        <div className="step-card">
          <div className="step-copy">
            <p className="step-n">{step.n}</p>
            <h3>{step.title}</h3>
            <p>{step.body}</p>
            {step.prompt && <PromptButton text={step.prompt} id={`step-${step.n}`} copied={copied} copy={copy} />}
          </div>
          <StepPreview type={step.preview} />
        </div>
      </div>
    </section>
  );
}

function FeatureVisual({ fx }) {
  return (
    <div className={`fx fx-${fx}`} aria-hidden="true">
      {fx === 'rig' && <><span className="bone b1" /><span className="bone b2" /><span className="bone b3" /><span className="joint j1" /><span className="joint j2" /><span className="joint j3" /><span className="joint j4" /><span className="mesh" /></>}
      {fx === 'state' && <><span className="node n1">Idle</span><span className="node n2">Hover</span><span className="node n3">Press</span><span className="wire w1" /><span className="wire w2" /></>}
      {fx === 'data' && <><span className="dash"><i /><i /><i /><i /><i /><i /><i /></span><span className="gauge">80<small>%</small></span></>}
      {fx === 'graph' && <><span className="curve c1" /><span className="curve c2" /><span className="k k1" /><span className="k k2" /><span className="k k3" /><span className="axis" /></>}
      {fx === 'timeline' && <><span className="tl-row r1"><i /><i /><i /></span><span className="tl-row r2"><i /><i /><i /><i /></span><span className="tl-row r3"><i /><i /></span><span className="head" /></>}
      {fx === 'layout' && <><span className="lay l1" /><span className="lay l2" /><span className="lay l3" /><span className="lay l4" /><span className="lay l5" /></>}
      {fx === 'text' && <div className="word"><span>M</span><span>O</span><span>T</span><span>I</span><span>O</span><span>N</span></div>}
      {fx === 'code' && <pre>{`function orbit(t) {\n  const a = t * 2.4;\n  return { x: cos(a)*80,\n           y: sin(a)*48 };\n}`}</pre>}
      {fx === 'gpu' && <><span className="cube"><i /><i /><i /></span><span className="orbit-dot" /></>}
      {fx === 'feather' && <><span className="feather f1" /><span className="feather f2" /><span className="feather f3" /><span className="gem" /></>}
      {fx === 'audio' && <><span className="bars"><i /><i /><i /><i /><i /><i /><i /><i /><i /></span><span className="trig" /></>}
      {fx === 'component' && <><span className="inst i1" /><span className="inst i2" /><span className="inst i3" /><span className="inst main" /></>}
    </div>
  );
}

function Features() {
  return (
    <section className="features section-pad" id="docs">
      <div className="features-head">
        <div>
          <p className="kicker">Rive Editor</p>
          <h2>Pro tools to draw, rig,<br /><em>and animate.</em></h2>
        </div>
        <div>
          <p className="lead">Draw with the Brush and Pen, rig with bones and meshes, animate on the Timeline and Graph Editor, and add interactivity with the State Machine and Data Binding. It opens what your agent builds, and its built-in AI Agent can write scripts, build layouts, and animate.</p>
          <div className="feature-ctas"><button className="btn primary" onClick={() => goEditor()}>Open the Editor <ArrowRight size={16} /></button><button className="btn ghost" onClick={() => goEditor('?agent=1')}>Image-to-motion agent</button></div>
        </div>
      </div>
      <div className="feature-grid">
        {FEATURES.map((f) => {
          const Icon = f.icon;
          return (
            <article className="feature-card" key={f.title} style={{ '--fc': f.color }}>
              <div className="feature-visual"><FeatureVisual fx={f.fx} /></div>
              <div className="feature-info">
                <span className="feature-tag"><Icon size={13} /> {f.tag}</span>
                <h3>{f.title}</h3>
                <p>{f.desc}</p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function AgentSection() {
  return (
    <section className="agent-promo section-pad" id="downloads">
      <div className="agent-promo-glow" />
      <div className="agent-promo-copy">
        <p className="kicker"><Sparkles size={14} /> New in this clone</p>
        <h2>From one image<br /><em>to living motion.</em></h2>
        <p className="lead">Drop any product shot, illustration, or character into the AI Agent panel. It reads the image, lifts a palette, builds a procedural motion rig with keyframed tracks and adds depth layers — then hands the whole thing to the editor so you can shape every key by hand.</p>
        <div className="agent-steps">
          <div><span>1</span><div><b>Upload an image</b><p>PNG, JPG, WebP or SVG. Everything stays local in your browser.</p></div></div>
          <div><span>2</span><div><b>Pick a motion or describe it</b><p>Float, bounce, orbit, pulse, wave or a cinematic reveal.</p></div></div>
          <div><span>3</span><div><b>Generate & refine</b><p>Keyframes, FX layers and a preview appear on the stage. Tweak anything in the inspector.</p></div></div>
        </div>
        <div className="agent-promo-actions">
          <button className="btn primary big" onClick={() => goEditor('?agent=1')}><Wand2 size={17} /> Try the Image Agent</button>
          <button className="btn ghost" onClick={() => goEditor('?agent=1&demo=1')}><Play size={15} /> Open with a sample</button>
        </div>
      </div>
      <div className="agent-promo-demo">
        <div className="demo-window">
          <div className="demo-top"><span className="dot red" /><span className="dot yel" /><span className="dot grn" /><b>Agent — image to motion</b><span className="demo-pill"><Sparkles size={11} /> Local engine</span></div>
          <div className="demo-stage">
            <div className="demo-upload"><ImageIcon size={17} /><span>mascot.svg</span><small>1024 × 1024</small></div>
            <div className="demo-mascot"><img src="/assets/demo-mascot.svg" alt="Sample floating mascot" /><i className="sp s1">✦</i><i className="sp s2">✦</i><i className="sp s3">●</i><i className="sp s4">✦</i></div>
            <div className="demo-tracks">
              <p><span>Y position</span><i><b style={{ left: '0%' }} /><b style={{ left: '50%' }} /><b style={{ left: '100%' }} /></i></p>
              <p><span>Rotation</span><i><b style={{ left: '0%' }} /><b style={{ left: '25%' }} /><b style={{ left: '75%' }} /><b style={{ left: '100%' }} /></i></p>
              <p><span>Glow scale</span><i><b style={{ left: '0%' }} /><b style={{ left: '50%' }} /><b style={{ left: '100%' }} /></i></p>
            </div>
          </div>
          <div className="demo-prompt"><Wand2 size={14} /><span>“Make it float with orbiting sparkles”</span><button>Generate</button></div>
        </div>
      </div>
    </section>
  );
}

function CliSection() {
  return (
    <section className="cli section-pad" id="pricing">
      <div className="cli-copy">
        <p className="kicker"><Terminal size={14} /> Rive CLI</p>
        <h2>Rive, written<br /><em>in plain text.</em></h2>
        <p className="lead">The CLI builds Rive files from Rive Markup Language (RML), plain-text <code>.rml</code> files that agents can read and write. No sign-in and no account needed to get started.</p>
        <div className="cli-points">
          <div><b>Check what you built</b><p>Confirm a scene compiles, inspect what it contains, render frames and drive it with real input.</p></div>
          <div><b>Text you can diff</b><p>A project is a folder of plain text and assets, so every change reviews like code.</p></div>
          <div><b>Work offline</b><p>Write, preview, verify and test without a connection. Sign in only to publish or sync.</p></div>
        </div>
      </div>
      <div className="cli-code">
        <div className="code-bar"><span>scene.rml</span><span>~/city</span></div>
        <pre>{`<Artboard width="1280" height="720" name="City">
  <Shape x="640" y="360" name="Hovercar">
    <Fill color="#FF7A1A" />
    <LinearAnimation duration="60" name="Hover" />
  </Shape>
  <StateMachine name="City">
    <Transition from="Entry" to="Hover" />
  </StateMachine>
</Artboard>`}</pre>
        <div className="code-terminal">
          <p><b>$</b> rive city --verify</p>
          <p className="ok">✓ verified (0 errors, 0 warnings)</p>
          <p><b>$</b> rive city --preview</p>
          <p className="ok2">▸ preview window open · watching scene.rml</p>
        </div>
      </div>
    </section>
  );
}

function Footer({ copied, copy }) {
  return (
    <footer className="footer">
      <div className="footer-cta">
        <div><p className="kicker">Start building</p><h2>Your next interaction<br /><em>should move.</em></h2></div>
        <div className="footer-cta-actions"><button className="btn primary big" onClick={() => goEditor()}>Open the Editor <ArrowRight size={17} /></button><button className="btn ghost big" onClick={() => goEditor('?agent=1&demo=1')}><Wand2 size={16} /> Try Image Agent</button></div>
      </div>
      <div className="footer-grid">
        <div className="footer-brand"><RiveMark size={36} color="#fff" /><p>Build games, apps, and interactive UI that run everywhere.</p><PromptButton text="Install the Rive CLI from rive.app/cli and build something that moves." id="footer-cli" copied={copied} copy={copy} dark /></div>
        <div><h4>Product</h4><a onClick={() => goEditor()}>Rive Editor</a><a onClick={() => goEditor('?agent=1')}>AI Image Agent</a><a>Rive CLI</a><a>Runtimes</a><a>Rive Renderer</a></div>
        <div><h4>Resources</h4><a>Documentation</a><a>Learn Rive</a><a>Community</a><a>Marketplace</a><a>Blog</a></div>
        <div><h4>Company</h4><a>About</a><a>Careers</a><a>Customers</a><a>Press kit</a><a>Contact</a></div>
      </div>
      <div className="footer-bottom"><span>© 2026 Rive Clone — an educational reconstruction.</span><div><a>Terms</a><a>Privacy</a><a>Cookies</a><span>BETA 0.9.1325</span></div></div>
    </footer>
  );
}

export default function Landing() {
  const [copied, copy] = useCopy();
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const onScroll = () => {
      const h = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(h > 0 ? window.scrollY / h : 0);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <div className="landing">
      <div className="scroll-progress" style={{ transform: `scaleX(${progress})` }} />
      <Nav />
      <Hero copied={copied} copy={copy} />
      <Realm />
      <Steps copied={copied} copy={copy} />
      <AgentSection />
      <Features />
      <CliSection />
      <Footer copied={copied} copy={copy} />
    </div>
  );
}
