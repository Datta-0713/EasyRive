# Cloning the Rive Editor - Research Paper

**Project:** `D:\Rive clone` - a deep clone of the Rive editor, validated against the real Rive desktop
app and the official Rive CLI 1.16.0.
**Instruments:** the real Rive Editor (`rive_editor.msix`, 1.9.1325), the official `rive` CLI as an
oracle, and **Ultimate REA** (`D:\REA\ultimate\cli.mjs`, wrapping `rea-agents@7.1.0`) for capture,
evidence, offline web analysis and reporting.
**Host:** Windows x64, Node v26.15.1, headless Chrome via `playwright-core`, Vite 5 + React 18.
**Dates:** 2026-12-24 (first phase: landing + legacy editor) and 2026-12-25 (milestones M0-M5).

---

## 1. Abstract

This project clones Rive's editor, not its marketing copy. The first phase rebuilt the Rive landing
page and a first functional editor (hierarchy, bones/IK, state machine, timeline, export) and
verified them with Ultimate REA captures; it is still reachable at `/editor?legacy=1`. That editor
was then judged too shallow: the owner asked for a clone that grows the tools Rive actually has and
proves itself by making a real character **through the editor's own tools**. The work was therefore
restarted as a core-first project with an oracle:

- **M0 - ground truth.** The real desktop editor and the official CLI were installed, captured and
  probed; Rive's RML project format, easing, geometry and state-machine semantics were measured
  against the CLI, not guessed.
- **M1 - vector + animation core** (`src/editor/scene/`): pure ES modules for bezier geometry,
  parametric and points shapes, gradients, feather, trim/dash, easing (cubic, cubicValue, elastic),
  a keyframe timeline and an RML exporter; every render was pixel-compared with the CLI.
- **M2 - rigging:** bones, IK (two-bone and look-at), skins/tendons/weights, auto-weight binding,
  solved at render time and exported; validated against CLI captures and a UI-built rig.
- **M2 follow-up - constraints:** the six other rigging constraints Rive has (translation, rotation,
  scale, transform, distance, follow path) and IK strength blending, pinned by a 162-case CLI probe
  (0 unexpected failures), a 29-capture pixel oracle (average mean 0.041/255), 66 unit checks and a
  116-check UI test. Constraints and the IKConstraint are animatable objects (strength, distance,
  orient, originX/Y, invertDirection keyable), authored from an Inspector Constraints section and
  exported as RML child elements.
- **M3 - state machines:** a full runtime (layers, animation / 1D blend / direct blend states,
  transitions, view models, listeners, joysticks, binds, converters, events) plus State-mode UI and
  RML export; 70 CLI oracle captures, average mean difference 0.013/255. The data converters, the
  transition-mixing / exit-time / re-entry rules and the background-fill bind were completed by probing
  the CLI directly (range-mapper flag order, ease extrapolation, all 19 math operations; held poses,
  base-aware mixing, end-of-frame exit time, restart-on-entry; a view-model colour bound to the
  artboard background overriding the authored fill, `--data` colour formats, the CLI's requirement for a
  default state machine); the 7 converter, 13 mixing, 22 animated-mix and 6 background-fill oracle
  captures are pixel-identical (mean 0.000).
- **M4 - Kiko the Fox:** a complete character (41 nodes: 29 shapes, 9 groups, 3 bones; Idle and Wave
  animations with 46 tracks / 197 keys; a state machine and view model) rebuilt from a blank
  artboard by driving the editor UI with real mouse and keyboard (`rea/v2-tests/kiko-author.mjs`,
  13 phases, 610.4 s). The exported document is validated by `kiko-validate.mjs`: **3421 checks,
  0 failed**, and the official CLI compiles the export with **0 errors, 0 warnings**. Pixel means:
  CLI(UI-authored) vs CLI(generator) 0.0003-0.0005 on Idle; clone runtime vs CLI ~0.40 on Idle and
  ~0.43 on Wave (limit 0.6).
- **M5 - usability:** an Examples popover and a **Motion Agent** drawer. The agent is deliberately
  described for what it is: a local, deterministic motion designer (keyword matching + 9 presets)
  that writes real keyframes, not an AI service. It is tested end to end (109 checks) and its output
  is compiled and rendered by the official CLI.

The paper records the method (oracle-driven cloning with a vendored CLI), the measured results,
the reusable methods handed to Ultimate REA, the gaps observed in the Ultimate REA toolchain during
the first phase, and the honest limitations of the clone.

---

## 2. What was built

| Layer | Location | Notes |
|---|---|---|
| Scene core (pure) | `src/editor/scene/*.js` | constants, easing, timeline, geometry, paint, renderer, document, rig, constraints, statemachine, rml (exporter), agent |
| Editor v2 UI | `src/editor/v2/*` | React + imperative stage controller (`stage.js`), store (`store.js`), hierarchy, inspector, timeline, State panel + inspector, Agent drawer |
| Legacy editor | `src/editor/*.js(x)` | first-phase editor, kept at `/editor?legacy=1` |
| Landing page | `src/pages/Landing.jsx`, `src/styles/landing.css` | static clone of the Rive marketing page with CTAs into the editor |
| Examples / harnesses | `public/v2-kiko-example.json`, `public/v2-kiko.json`, `public/v2-render.*`, `public/v2-machine-render.*`, `public/scene-sandbox.*` | UI-authored Kiko, generator Kiko, headless render harnesses used by tests |
| Verification | `rea/tools/*`, `rea/tests/*`, `rea/v2-tests/*`, `rea/oracle/*`, `rea/captures/*` | CLI wrapper, renderers, compare, authoring driver, validator, oracles and logs |

**Stack:** Vite 5, React 18, plain CSS, `lucide-react`. No backend. The editor document format is
JSON (v2, described in `docs/SCENE-MODEL.md`); RML is the export and oracle interface.

### 2.1 Routes

- `/` - landing page. Its CTAs open the editor; `/editor?agent=1` opens the Motion Agent drawer and
  `/editor?agent=1&demo=1` loads Kiko with a prepared `float` prompt.
- `/editor` - editor v2 (Design / Animate / State). Restores the autosaved document, else a blank
  500x500 starter. `?fresh=1` ignores autosave, `?doc=<url>` loads a v2 JSON (or legacy project),
  `?agent=1` opens the drawer, `?demo=1` loads the Kiko example, `?legacy=1` opens the old editor.

### 2.2 The editor, feature by feature

- **Tools:** select, pen (cubic handles, vertex/handle editing, corner radius), rectangle, ellipse,
  triangle, polygon, star, text, bone, hand/pan; drag move, scale/rotate handles, numeric inspector.
- **Paints:** solid, linear and radial gradients with stops, feather, trim, dash, caps/joins, fill
  rule, blend modes, clips; paints and gradient stops can be animated and bound.
- **Timeline:** tracks on any object property; hold/linear/cubic/cubicValue/elastic keys; fps,
  duration, loop; auto-key in Animate mode (a faithful copy of Rive's behaviour: layer transforms
  key at the playhead, rest values are only edited in Design mode).
- **Rigging:** bones, IK (two-bone / look-at, Invert, Strength 0..1, both keyable on the IKConstraint),
  skins (tendons/weights on points paths), auto-weight bind/unbind, skin audit.
- **Constraints (Inspector → Constraints):** Translation, Rotation, Scale, Transform, Distance
  (closer / further) and Follow Path, with target select, copy factors, does-copy flags, offset,
  min/max limits, source/destination/limit spaces and keyable Strength; placed after the parent
  transform in child order and reading the target's constrained world matrix.
- **State machines:** layers, Any/Entry/Exit, animation and blend states, transitions with
  conditions, listeners (pointer + view model), joysticks, converters, binds (including the artboard
  background fill bound to a view-model colour); live preview.
- **Motion Agent (M5):** prompt + presets + sliders -> real keyframes in a new or the current
  animation, as one undo step.
- **Files:** open/save JSON, autosave, Export RML for the official CLI, Examples popover.

---

## 3. Method - oracle-driven cloning

The central methodological choice was to never trust intuition about Rive's formats and semantics.
Every milestone followed the same loop:

1. **Probe the oracle.** Build a minimal scene, export it as RML (or write RML by hand from Rive's
   published markup), run `rive <dir> --screenshot=out.png --advance=N`, and inspect the result and
   the CLI's own diagnostics (`built (N bytes, Xms, E errors, W warnings)`).
2. **Encode the finding** in a pure module with a written spec note (`docs/rive-spec-notes/`).
3. **Export the same scene** from the clone's scene model through `rml.js`.
4. **Compare pixels** between the clone's own renderer and the official CLI's render at the same
   frames, with `rea/tools/compare-frames.mjs` (mean absolute difference over 255, percentage of
   pixels over 24, bounding box of differences).
5. **Lock it with a UI test** that performs real mouse/keyboard actions in the built editor, then
   repeats the export + CLI oracle from what the UI produced.

Facts that came out of this loop and shaped the clone include: the blend-state mixing rule (weights
are applied sequentially in animation order, `P <- P(1-w) + V*w`, giving a fixed point of
`t / (t + (1-t)^2)` rather than the naive average); the start-keyframe rule for easing; straight
vertex corner rounding via control distance; RML ids being exporter-assigned (so document checks
must match nodes by name, not id); `--advance 0` behaving as `--advance 1`; `--data=k=v` driving
view-model instances for the CLI (state-machine inputs are refused); and the transition-mixing rules:
one-sided properties follow the outgoing clip and freeze into a held pose when the mix completes, the
outgoing clip is not advanced on the completing frame, exit-time transitions fire at the end of the
frame that reaches the exit time, and a re-entered state always restarts at frame 0 (section 4.5).

The full per-milestone findings are in the spec notes; the reusable procedures for Ultimate REA are
in `docs/ULTIMATE-REA-PLAYBOOK.md`.

### 3.1 The official CLI as oracle

`rive <project-dir> --screenshot=<png> --advance=<frames>` compiles `scene.rml` and renders frame
N; `--commands` accepts a script (`advance N`, `screenshot path`, `data prop=value`, `quit`);
`--verify` compiles the runtime build without writing it. `.riv` publishing and `.rev` export
require `rive login` and were therefore out of reach here (the workspace is not signed in, and no
credentials were requested); `--verify` is the offline compile proof.

### 3.2 The authoring pipeline (M4)

`rea/v2-tests/kiko-author.mjs` drives the editor the way a person would: real pointer drags for
shapes and pen vertices, keyboard entry for names and inspector values, timeline edits at real
frames with auto-key, bone creation and skin binding, state machine and view model construction,
then Export RML and an immediate CLI compile. Helpers live in `rea/v2-tests/author-lib.mjs`; the
target character is described in `kiko-spec.mjs`; checkpoints are written to
`rea/captures/v2-kiko-author/`. Each phase can be run alone (`--only=`, `--from=`, `--to=`), which is
how the pipeline was developed, and the final proof is one uninterrupted run from a blank state.

### 3.3 The validator (M4)

`rea/v2-tests/kiko-validate.mjs` compares `rea/oracle/kiko-ui-doc/kiko.json` with the reference
character by node name: hierarchy, artboard, rest transforms, world matrices at 23 sampled frames
(computed independently by the clone's timeline sampler and rigid-transform math), pen and
parametric geometry, paints and gradients, skin bindings and weights, every keyframe of every
track, the state machine and view model, and RML text checks. It then runs the official CLI on the
exported project, renders frames, renders the clone runtime on the same document and compares
pixels. Report: `rea/oracle/kiko-ui-doc/validate/report.json`.

### 3.4 Ultimate REA in the first phase

Ultimate REA was used for the first-phase landing page and legacy editor: doctor/catalog checks,
browser-scenario captures of the real Rive homepage and editor login shell, a static mirror, 17
clone captures (185 steps), store ingestion, offline web-intelligence modules, an investigation and
product report. Details and evidence paths are kept in the table below; the gaps found in that
phase are recorded in section 6 and were the seed for the playbook.

| Stage | Ultimate REA capability | Outcome |
|---|---|---|
| Readiness | `cli.mjs doctor`, `tools list --profile all`, `stock catalog` | Host checks pass; 17 default + 7 extended tools; 32 bridge commands |
| Reference capture | packaged stock engine (`rea-agents/scripts/rea.mjs capture-browser-scenario`) | `rea/home/capture.normalized.json` (homepage, 715 events), `rea/editor/capture.normalized.json` (editor login shell, 342 events), live authenticated screenshots in `rea/editor-live/` |
| Static mirror | `cli.mjs mirror build <capture> --out rea/mirror-home`, `mirror inspect` | `rea/mirror-home/public/index.html` (819,408 bytes); manifest verified |
| Clone capture | same stock engine, scenarios in `rea/scenarios/` | 7 first-pass captures (48 steps) + 10 legacy-editor captures (`*-v2`, 137 steps), 0 console errors, 0 page errors |
| Store ingestion | `cli.mjs stock ingest <run.json>` | 6 capture envelopes appended to the Ultimate store (14 evidence records after references and investigations) |
| Offline web intelligence | `rea/web-intel.mjs` importing `D:\REA\ultimate\site-capture.mjs`, `web-assets.mjs`, `web-animation.mjs`, `web-scene.mjs`, `web-shader.mjs`, `web-interactions.mjs` | Real homepage, real editor and clone landing analysed; summaries in `rea/ultimate-web-intel/` |
| Comparison | `stock command compare-web-captures` via `rea/compare-captures.mjs` | Blocked by gap G7 |
| Investigation | `cli.mjs investigate ... --max-steps 3` | Claim created as `unverified`; verification needs a contract run (G8) |
| Product readiness | `cli.mjs product check`, `product report` | 6/6 readiness checks pass; report in `rea/ultimate-report/` |

In M1-M5 the verification instrument is the official Rive CLI itself, driven by dedicated Node
tools (`rea/tools/rive.mjs`, `export-rml.mjs`, `render-doc.mjs`, `render-machine.mjs`,
`compare-frames.mjs`, `png.mjs`), with `rea/ensure-servers.ps1` and `rea/v2-drive.mjs` providing the
servers and the real-input browser driver for UI tests. The methods that generalize (install and
probe the vendor CLI, keep reference folders out of the app tree, drive the built app with real
input events, pixel-diff against the vendor renderer, record CLI acceptance lines as evidence) are
written up in `docs/ULTIMATE-REA-PLAYBOOK.md`.

---

## 4. Results

### 4.1 Kiko the Fox (M4)

| Check | Result |
|---|---|
| Full fresh authoring run through the editor UI | 13/13 phases, **610.4 s**, exit 0, console/page errors 0 |
| Exported document | `kiko.json` 117,119 bytes; `scene.rml` 64,600 chars |
| Official CLI compile of the export | **8586 bytes, 0 errors, 0 warnings** (same with `--data=wave=1`) |
| Validator, structure | **3376 checks, 0 failed**: hierarchy 253, artboard 5, rest transforms 280, posed transforms 623, pen geometry 349, parametric 79, paints 471, skin 81, animations 1202 (46 tracks, 197 keys), state machine 33 |
| Validator, pixels | 45 checks, 0 failed |
| CLI(UI) vs CLI(generator), Idle | mean **0.0003-0.0005**/255, 0 pixels > 24 |
| CLI(UI, wave=1) vs CLI(generator), Wave | mean **0.0694-0.0783**, 0.035-0.058 % pixels > 24 (transition blend timing) |
| CLI Idle vs CLI Wave (the view-model switch really changes the state) | mean 3.109-7.889, 3.00-7.62 % pixels > 24 |
| Clone runtime vs CLI(UI) | Idle mean **0.3914-0.4018**, Wave **0.4266-0.4365** (limit 0.6; 5.5-13.7 % of the CLI's own Idle-vs-Wave difference, limit 25 %) |
| Generator oracle refresh (12 frames) | clone vs CLI mean 0.3919-0.4025 |

Worst structural errors were on the order of 1e-5 or smaller (rest transform 3.78e-6, world matrix
9.31e-6, pen anchor 6.92e-6 px, gradient coordinate 4.44e-6, skin bind 2.00e-5, key value 8.63e-8),
each at least an order of magnitude below its threshold.

### 4.2 Earlier milestones

| Milestone | Evidence | Result |
|---|---|---|
| M1 vector/animation | `rea/oracle/{triangle,trim,export-1,primitives}`, `rea/tests/oracle-check.mjs` (19 checks) | RML export compiles with 0 errors; clone vs CLI frames within the anti-aliasing residual |
| M2 rigging | `rea/oracle/{rig-1,rig-ui}`, `rea/tests/rig.test.mjs` (19 checks) | IK, skins and weights match the CLI; a rig built through the editor UI compiles and renders identically |
| M3 state machines | `rea/oracle/sm-*`, `rea/oracle/sm-report.json`, `rea/tests/statemachine.test.mjs` (35 checks), `rea/tools/probe-{converter,mix,mix-exit,reset,bgfill}.mjs` | 70 CLI captures across button / blend / toggle / joy / conv / mix / mixanim / bg, average mean 0.013; the 7 converter, 13 mix, 22 mixanim and 6 bg captures are all 0.000; UI-authored projects compiled by the CLI with 0 errors (state machine, converters, background bind); clone vs CLI 0.397 (Idle) / 0.422 (Wave); converters UI test 27 checks, background-fill bind UI test 71 checks |
| M5 Motion Agent | `rea/tests/agent.test.mjs` (13), `rea/v2-tests/agent.mjs` (109 checks) | CLI compiles the agent-authored Bounce project (738 bytes, 0/0); clone vs CLI mean 0.015-0.016 on 6 frames; CLI f0 vs f25 mean 17.3; loop seam 0.0000; Kiko + Float passes `--verify` |
| UI regressions | `rea/v2-tests/{ui-smoke,kiko,rig,pen-vertex,statemachine,converters,bgbind,agent}.mjs` | all exit 0 with console/page/request errors 0 (23 / 19 / 54 / 29 / 64 / 22 / 71 / 109 checks) after the background-fill bind work |

### 4.3 The Motion Agent, described honestly (M5)

The agent (`src/editor/scene/agent.js`) is a deterministic programme:

- **Prompt handling:** whole-word keyword lists per preset (float, pulse, breathe, sway, spin,
  bounce, shake, fade, wave) plus pacing words (slow, fast, big, subtle, loop, once). No language
  model, no network call, no image analysis.
- **Planning:** each preset describes tracks as functions of the target's rest pose; periodic
  patterns are staggered per layer, cut at frame 0 with a sampled key and closed at the duration so
  loops are seamless; one-shot presets (`fade`) stay one-shot; intensity (0.2-2.5) and duration
  (0.25-8 s) are clamped; bones and unknown ids are skipped and empty tracks dropped.
- **Application:** `store.agentApply` writes the plan as ordinary keyframes in one undo step, into
  a new or the current animation.
- **Defaults:** the selection wins; with no selection every root layer except backdrop-sized ones
  is animated (on Kiko: 8 layers, 32 tracks, 140 keys for Float at 2.5 s).

What was verified: real typing selects presets, real slider drags and arrow keys set intensity,
the generated animation samples correctly at intermediate frames, Play runs, undo/redo work through
both the top bar and the result card, writing into the current animation replaces the layers'
tracks, the Kiko example loads, the demo URL pre-fills `float`, and the CLI renders the agent's
output with pixel agreement. What was not attempted: any claim of semantic understanding of free
text beyond keywords.

### 4.4 Data converters, measured against the CLI (M3 completion)

The converter runtime had been written from the schema names. `rea/tools/probe-converter.mjs` replaced
the guesses with measurements: each probe builds a one-dot project whose `x` is bound to a view-model
number through the converter under test, runs the official CLI 1.16.0 at a chosen value and reads back
the dot centroid (`output = cx + 0.5 px`). Results (`rea/captures/_probe-conv/results.json`):

| Question | Measured behaviour |
|---|---|
| range-mapper order | clamp lower → clamp upper (input space) → unit `u` → **modulo → reverse** → ease → output |
| clamp vs modulo | clamp wins (modulo+clampUpper: 1.25 → 1 → max; modulo+clampLower: −0.25 → 0) |
| modulo rule | only when `u < 0` or `u > 1`: `u −= floor(u)`; 2 → 0, −1 → 0, −0.25 → 0.75; exact 0 and 1 never wrap |
| modrev | v = 2, 3, −2, −3 → max; −0.5 → mid; −0.25 → 0.25 output; 0.25 → 0.75 output |
| input range 10..20 | v = 25 → 0.5 output, v = 5 → 0.5 output (modulo applies to the unit, not the raw input) |
| hold | any `u > 0` → 1 (0.001 … 0.75 all at max), 0 → 0 |
| cubic inside 0..1 | easeIn (0.42,0,1,1) at 0.5 → 0.3154; easeInOut at 0.25 → 0.13; 0.5 → 0.5 |
| cubic outside 0..1 | **identity** for easeIn, easeInOut, an asymmetric curve (0.42,0.3,0.58,0.7) and a linear curve: 1.25 → 1.25, −0.25 → −0.25, −0.5 → −0.5, 2 → 2 (off-artboard) |
| elastic (amp 1, period 0.4, easeOut) | 0.25 → 1.125, 0.5 → 1.0, 0.75 → 0.9967; identity outside 0..1 |
| cubicValue on a range mapper | linear (a nested `CubicValueInterpolator` changes nothing) |
| no nested interpolator | linear, whatever `interpolationType` says |
| operationValue, 19 ops | booleans read as 0; divide by 0 → `Infinity` passes through; floor modulo; log is natural (ln 20 = 2.996); `atangent2` = `atan2(input, value)`; round is half away from zero; domain errors → `NaN` passes through |

The exporter was adjusted to match what the CLI actually consumes: cubic and elastic converters carry a
nested `<CubicEaseInterpolator>` / `<ElasticInterpolator>` child; `cubicValue` does not (the CLI renders
it linear regardless). The end-to-end oracle scenario `conv` (10 range-mapper dots + 12 math-op dots ×
7 value cases) then agrees with the CLI at **mean 0.000 on all 7 cases**. The first oracle run caught two
remaining wrong assumptions (clamped instead of extrapolated ease: v125 0.08, vneg 0.08, v200 0.23;
modulo after instead of before reverse: v200 0.12) — both fixed and covered by unit tests. The UI test
`rea/v2-tests/converters.mjs` authors a Math converter (`atangent2`, value 2) and a range mapper
(clampLower + modulo + reverse) with real input; the exported RML compiles with the CLI (0 errors).

### 4.5 Transition mixing, exit time and re-entry, measured against the CLI (M3 completion)

Three behaviours of the state-machine runtime had been written from intuition rather than measurement:
what happens to a property that only one side of a transition animates; when an exit-time transition
fires; and what `reset` does to a re-entered animation state. The oracle scenario `mix` (one-sided
constant properties) failed on most frames, so three CLI probes were written. Each uses a 30 px white dot
on a 400×240 artboard and reads its centroid back from the CLI screenshot (0.5 px accuracy).

| Probe | Question | Measured behaviour (CLI 1.16.0) |
|---|---|---|
| `probe-mix.mjs` (77 cases) | one-sided properties in a 200 ms mix | both sides animate → lerp; outgoing-only → keeps following the outgoing clip during the mix, then freezes; incoming-only → blends from the layer's value before the transition (the held value if any), else from the document rest; neither → keeps the layer value. A 1 px/frame ramp on x is at 148, 156, 168, 180, 192 px on mix frames 1, 3, 6, 9, 12 and stays at 192 on frames 13, 18, 30, 50 |
| `probe-mix-exit.mjs` (mixes 150/180/200/240 ms, exit 0/100 ms) | when a mix completes, and what happens to the outgoing clip and to exit times on that frame | mixes complete by naive float accumulation of `1000/60` ms (150 ms on frame 9, 180 → 11, 200 → 13 because `12 × 1000/60 = 199.99999999999997`, 240 → 15). On the completing frame the outgoing clip is **not** advanced: its frame-12 pose (x = 192 for a start at frame 21) is frozen into the held pose. The incoming state's exit-time transition fires in that same frame (visible at elapsed 0), and the target mixes back from the held 192: x = 181.33, 171.33, 162, 153.33, 145.33, 138, 131.33, 125.33, 120, 115.33, 111.33, 108 on the next 12 frames (CLI centroids 181, 171, 162, 153, 145, 138, 131, 125, 120, 115, 111, 108) |
| `probe-reset.mjs` (same-step and delayed return, `reset` absent and `reset="true"`) | when an exit-time transition fires, and whether a re-entered state resumes | an exit-time transition fires on the frame during which the source clip's time **reaches** the exit time (B: 1 px/frame ramp, exit 300 ms → leaves on frame 18 with x = 118; a zero-duration bounce back into B in the same frame shows B at frame 0, x = 100, y = 30, then 101, 102 …). A re-entered animation state **always restarts at frame 0**, with `reset` absent and `reset="true"` alike, in the same frame or after a 22-frame delay (x = 100 + N for N = 1 … 12 in both modes) |

The CLI docs say `reset="true"` restarts a state's animation on entry "rather than resuming it", which
implies `reset` absent would resume; that is not observable on CLI 1.16.0. The Rive runtime source
indicates `LayerStateFlags::Reset` concerns `AnimationReset` baseline seeding for blend states, not clip
time (that blend-state case is unprobed). The clone therefore restarts on every entry, keeps `reset` in
the model and RML for round-trip, and records the discrepancy in `docs/rive-spec-notes/m3-statemachine.md`
section 3. After the runtime was changed to the measured rules (per-layer held pose, base-aware
`mixPoses(a, b, t, base, restOf)`, mix completion before the outgoing advance, end-of-frame exit-time
pass), the 35 `mix` + `mixanim` captures are pixel-identical to the CLI (mean 0.000 on every case),
and the 29 earlier captures are unchanged (button 0.035, blend 0.033, toggle 0.079, joy 0.033, conv
0.000). Runtime `events` gained a cap (`opts.maxEvents`, default 1000, 0 = uncapped) — a clone choice,
not a probed constant. Unit tests for the base-aware mix, held pose, completing-frame freeze, exit-time
timing, restart-on-entry, `subtractPose` and the event cap bring `statemachine.test.mjs` to 34 checks.

### 4.6 Background-fill data binding (M3 completion)

The artboard background is an un-IDed `<Fill name="Background">` directly under `<Artboard>`, so a bind on
it cannot hang off a scene node. The clone keeps it on the artboard (`doc.artboard.binds`, entries shaped
like every other bind) and reports the resolved colour under a reserved override key
(`ARTBOARD_FILL_ID`), read through one helper, `artboardFill(doc, overrides)`, which lets the bound colour
win over the authored `artboard.fill` without rewriting it. A CLI probe (`rea/tools/probe-bgfill.mjs`, 8
cases) and the `bg` oracle scenario measured the Rive side: the exporter opens the background
`SolidColor`, gives it an id and appends `<DataBindContext sourcePathIds="<vmId>-<propId>"
propertyKey="37"/>`; the official CLI then paints the bound colour (default instance value, `RRGGBB`,
`AARRGGBB`, mid-run `--data` changes) over the authored fill, and all 6 oracle captures are
pixel-identical (mean 0.000). Two CLI facts came out of the probe and are recorded in the spec notes:
`--data` is refused with `no view model is bound to this artboard` when the artboard has no default state
machine (even with `viewModelId`/instance id and the bind exported correctly), and semi-transparent
backgrounds are flattened over the CLI's own screenshot base `rgb(29,29,29)` (`80FF0000` → `8e0e0eff`,
`00000000` → `1d1d1dff`), so the oracle compares opaque colours only.

The UI side is the "Artboard background fill" group at the top of State mode's Data Binding section
(colour-property select, delete, and a "+ Bind background fill" button that reuses a colour property or
creates view model `ViewModel` + colour property `Color`, default `#ffffffff`). `rea/v2-tests/bgbind.mjs`
(71 checks, exit 0) drives it with real input: it checks the live override and the real stage pixels
(authored `#14161b` → white after binding → `#3366ff` when the preview colour control is typed into → back
to `#14161b` after unbinding), verifies re-binding reuses the same view model, exports RML with exactly
one `propertyKey="37"` `DataBindContext` on the opened background, and runs the official CLI on the
export to confirm the pixels without `--data` (instance default white), with `--data=Color=FF3366` and
with a mid-run `--data=Color=00FF00`. The unit test in `statemachine.test.mjs` brings that suite to 35
checks.

### 4.7 Constraints and IK strength, measured against the CLI (M2 follow-up)

M2 had modelled only the IK constraint, and even there `strength` was stored but not applied. The
follow-up added the other six constraints Rive's schema exposes - `TranslationConstraint` (87),
`RotationConstraint` (89), `ScaleConstraint` (88), `TransformConstraint` (83), `DistanceConstraint` (82)
and `FollowPathConstraint` (165), all children of `Constraint` (79) with its animatable `strength` -
plus the IK strength blend. The schema was read with `rive schema <Type>` (type keys, property keys,
`A`nimatable / `B`indable flags, defaults); the runtime behaviour came from the rive-runtime C++
reference (`src/constraints/*.cpp`, `src/math/mat2d.cpp`, `path_measure.cpp`, `contour_measure.cpp`)
and from a purpose-built CLI probe, and the clone was then pixel-compared with the CLI.

**The dot-triple probe.** `rea/tools/probe-constraints.mjs` renders 162 tiny RML projects through the
official CLI and reads an affine frame back from each screenshot. The constrained component holds
three 8x8 dots at local `(0,0)` red, `(40,0)` green and `(0,30)` blue; the centroids of those colours
give `{x, y, rot, sx, sy}` without any inspection API. The target is another dot triple, or a Shape /
PointsPath for follow-path. This made it possible to ask the CLI directly what a component's world
transform becomes under any constraint, space, limit or ordering:

| Probe section | Cases | What it pins down |
|---|---|---|
| `translation` | 24 | copy factors, does-copy flags, offset, min/max clamps, strength, target scale ignored |
| `translationSpaces` | 24 | all source / destination / limit space combinations under a plain, rotated and scaled parent |
| `rotation` | 12 | copy factor, offset, does-copy, strength, the clamp window (radians in RML) |
| `rotationSpaces`, `followPathSpaces` | 5 + 5 | local source / destination spaces for rotation and follow-path |
| `scale` | 12 | per-axis factors, flags, offset, per-axis clamps, strength |
| `transform` | 6 | full copy and 0.5 / 0.25 strength blends; `originX/Y` inert on plain shapes |
| `distance` | 13 | closer, further, exact, zero radius, strength |
| `followPath` | 42 | percentages (0, 0.25, 0.5, 0.75, 1, wrapped and negative), orient on/off, strength, offset, multi-path totals, closed paths, non-path targets, target scale and rotation |
| `ordering` | 14 | array order, chaining, constrained parent, target itself constrained, cycles |
| `ikStrength` | 5 | arm-band centroid at strength 1, 0.75, 0.5, 0.25, 0 |

All 162 cases built and rendered; the probe reported 0 unexpected failures. The numbers from the
table are now unit expectations, and the rules that were not obvious from the C++ alone are:

- **Evaluation order.** Constraints run after `world = parentWorld * local`, one after another in
  child order, and each reads its target's already-constrained world matrix. A constrained parent
  carries its children; a chain `G -> M -> T1` settles to the same point as constraining `G` to `T1`
  directly, and a target constrained later in document order still resolves.
- **Spaces.** `sourceSpaceValue="local"` reads the target in its parent's frame
  (`inv(parentWorld(T)) * world(T)`); `destSpaceValue="local"` maps the computed result through the
  constrained node's parent world; `minMaxSpaceValue="local"` applies clamps in the parent frame.
  With a rotated and scaled parent, the four combinations of the probe give distinct readings
  (`(100,70)`, `(180,70)`, `(160,60)`, `(240,120)`, `(220,110)` for none / world-world / source-local /
  dest-local / local-local).
- **Strength** blends each result from the node's own world matrix; angles use the shortest arc.
- **Rotation clamps** use a half-turn-centred window rather than a plain min/max comparison:
  `center = (min && max) ? (min+max)/2 : max ? max : min`, the candidate is wrapped into `(-PI, PI]`
  around that centre, shifted back, then clamped. A target at 0.5 rad with `min = 0.7` reads 40.1 deg,
  not 0.7 rad.
- **Distance** projects radially onto the circle of radius `distance` around the target: `closer`
  only acts when the node is outside the circle, `further` only when inside, `exact` always; a radius
  of 0 snaps the node onto the target. The distance percentage is not involved here (that is
  follow-path).
- **Follow path** measures the target's local cubic contours transformed by the target's **world**
  matrix. `distance` is a percentage of the total path length wrapped into `[0,1)`, with non-zero
  integers mapping to the path end; `orient` turns the node to the flattened tangent, blended with
  strength; `offset` adds the node's own authored local position. A closed path's end equals its start.
  A target that is a plain Node copies the target's world transform instead.
- **`originX` / `originY`** on `TransformConstraint` are exported and keyable, but are inert for plain
  shapes and nodes in the CLI too: they only shift a target that has constraint bounds.
  `constraintBoundsOf(node)` returns `null` for every node except Text, whose layout box is the bound;
  the probe's text case is a unit test only (text is not exported to RML).
- **Exact distance** (`distanceMode` 178, schema value 2) projects onto the target's own point whatever
  the current distance; the runtime early-returns when node and target coincide (`< 0.001`).
- **Parent-space IK.** The first port mixed the child bone's local rotation with the world-space elbow
  angle of the old solver. `rig.js` now ports `IKConstraint::solve1/solve2`: the chain is solved in the
  upper bone's parent space and the outputs are LOCAL rotations, so a negatively scaled parent mirrors
  the bend and the look-at (same local angles on the twin chains, world pose mirrored). The `ikmirror`
  oracle doc holds a default chain, an inverted chain and a look-at chain under a parent at scale -1.
- **Constraint data binds.** `constraint.binds = [{ property, vmId, propertyId, converterId? }]` on
  `node.constraints[i]` and on `bone.ik`, resolved each frame before the constraint runs. The bindable
  set is `constraintBindProps(type)`: strength on every type, invertDirection on IK, distance on
  distance and follow-path, orient and offset on follow-path, copyFactor on translation / rotation /
  scale, copyFactorY on scale, min/max (and Y variants) on the clamps; `targetId` and `offset` are not
  bindable (the CLI probe flags them). The Inspector lists binds under each constraint card and under
  Bone & IK; `conbinds.mjs` binds the view-model properties through those rows and checks the solved
  positions, the stage links, the covered-target click and dragging a target by its ring.
- **IK strength** is a stateless per-bone blend from the authored / keyed FK local rotation toward the
  solved local angle: `from + wrapAngleDiff(to - from) * strength`; 0 is plain FK and 1 the full solve.
  The C++ carries a `holdsOurSolve` creep term, but the runtime rebuilds bone transforms every frame
  and the probe's repeated `--advance` frames do not creep; the clone follows the observed stateless
  behaviour. Because every chain bone is blended from its own FK angle, the tip is not a linear
  interpolation of the FK and solved poses, so tests compare against the same solver at the same
  strength.
- **Follow path: CLI vs. source.** The CLI 1.16.0 measures the path in world space; rive-runtime
  `main` measures in the path's local space. Where they differ the clone follows the CLI, and the
  probe case that distinguishes them is kept so a future CLI change would show up.

**RML.** Constraints are emitted as child elements of the component they constrain (inside bones too):
`<TranslationConstraint targetId="..." copyFactor="..." strength="..." name="..." id="..."/>` and the
same for the other five types. Enum attributes accept names (`sourceSpaceValue="local"`,
`minMaxSpaceValue="local"`, `modeValue="further"|"exact"`), rotation limits are radians, and defaults
are omitted. A dangling `targetId` is a CLI build error; the exporter skips a constraint whose target
is not exported and writes a comment, listing it in `skipped`. `IKConstraint` gained an `id`: with it
the constraint is an animatable object, so tracks keyed on it are exported as `<KeyedObject>` with
`KeyFrameDouble` `strength` and `KeyFrameBool` `invertDirection`.

**Pixel oracle.** `rea/tools/constraint-oracle.mjs` renders five documents through the CLI and through
the clone's renderer and compares frames:

| Doc | Coverage | Frames | Mean diff (/255) |
|---|---|---|---|
| `basic` | Translation, Rotation, Scale, Transform and Distance on one animated target, a constrained parent, a chained constraint | 9 | 0.031 - 0.044 (avg 0.039) |
| `follow` | FollowPath on a closed ellipse under a rotating parent, an open cubic points path, orient on/off, strength < 1 | 11 | 0.053 - 0.057 (avg 0.055) |
| `ik` | Rig test arm with keyed IK strength and keyed `invertDirection`, animated look-at strength | 9 | 0.020 - 0.031 (avg 0.026) |
| `ikmirror` | Default chain, inverted chain and look-at chain under a parent bone at scale -1 (two-bone IK mirroring) | 7 | 0.038 - 0.044 (avg 0.041) |
| `binds` | View-model number/boolean binds: translation strength + copyFactor, rotation strength, distance strength + distance, follow-path distance/orient/strength, transform strength + originX/Y (inert on shapes), plus one unbound `exact`-mode distance | 7 | 0.041 - 0.043 (avg 0.042) |

Every capture compiled with 0 errors, every capture stayed below 0.13 % of pixels over 24/255, and
the average over the 43 captures is **0.041/255** (`rea/oracle/con-report.json`).

**Editor authoring and tests.** Every non-clip layer gets a Constraints section in the Inspector:
six add buttons and one card per constraint (name, type badge, target select that never offers the
node itself or its descendants, per-type fields, keyable Strength, delete). All edits pass through
sanitising store actions (`addConstraint`, `updateConstraint`, `removeConstraint`,
`constraintTargetOk`, `sanitizeConstraint`); removing a constraint removes its tracks; duplicating a
node copies its constraints with fresh ids. `constraints.test.mjs` holds 75 checks over the probed
numbers, ordering, spaces, animatable-object registry, keyed properties, exact distance, text-target
bounds, the bindable-property set and RML.
A selected layer also shows its constraint / IK links on the stage: a dashed connector and a violet
ring with a label pill (`Translation 1 → Ellipse 1`, amber for pure IK) on each target; clicking a ring
selects that target, and the same press drags it when the pointer moves (`conbinds.mjs` checks that a
ring covered by another shape still wins).
`rea/v2-tests/constraints.mjs` drives the real UI (123 checks): it draws an ellipse and a rect, adds
and targets all six constraint types, checks world transforms through the scene module and pixels on
the stage with the selection cleared, keys the target's X and the constraint's Strength in Animate
mode, verifies the exported RML and that deleting cards restores the transform and removes the
tracks, then compiles the editor-built snapshot with the CLI (0 errors, 347 bytes) and compares
frame 15 (mean 0.008). Session 2 drives IK Strength 1 -> 0 -> 1 in Design mode and keyed Strength
1 -> 0.5 / Invert false -> true on the rig document: the skinned arm centroid moves 63 px between
strength 1 and 0, the keyed 0.5 pose equals an authored 0.5 solve exactly, and the RML keys both
properties on the IKConstraint id. `rea/run-regression.ps1` now runs the pure suites, both oracles and
all ten UI tests in one command (`conbinds.mjs`, 86 checks, covers the bind editor, the stage links
and the covered-target click/drag; `converters.mjs` grew 5 checks for the converter Ease select's
five options and the inputs each one reveals).

### 4.8 End-to-end authoring comparison against the real Rive desktop editor

The last pass turned the instruments on the real, signed-in Rive desktop editor itself (BETA 0.9.1325,
`rive_editor.msix` 1.9.1325) through Ultimate REA's `capture-desktop-application --executable` and
`rea\win-input.ps1`, authored in it, replayed the same task in the clone (`rea\v2-tests\e2e-author.mjs`,
same 1707x960 viewport, `/editor?fresh=1`, real mouse/keyboard) and diffed the two by measured pixels
(`rea\tools\e2e-sample.mjs`, `rea\tools\png.mjs`). It took twelve capture runs
(`rea\captures\desktop-rea-e2e-01..12-author`, pre-patch history `desktop-rive-01..05` and
`desktop-rea-signedin-*`) to make the automation dependable; the reusable method is playbook R2c.
Captures ingested into Ultimate REA's stock: run 04 empty editor `ev_66f615e3...`,
run 08 `ev_9ee75836...`, run 09 `ev_2d802808...`, run 11 `ev_bfe5e1c9...`, run 12 `ev_1b638efb...`.
Reference PNGs: `rea\captures\desktop\rea-e2e-04-empty-editor.png` and the per-run folders
`rea\captures\desktop-rea-e2e-{06,08,09,10,11,12}-shots\`.

**What the real editor showed (measured from the 1707x960 PNGs; the desktop ran at 125 % scaling):**
- fresh file = no artboard, "Create an artboard to get started" screen (Select Preset, W 500, H 500,
  Create Artboard at x 690..1008 / y 568..602, colour `#2475b2`); right panel = document settings
  (Design / Animate background, Export, splash screen, hidden nested artboards, Text preview language
  "This device (en-US)", Scripting Optimization Full / Debug None / Runs on Luau, Shader Targets Metal
  (MSL) / GLSL ES 300 / WGSL / HLSL / SPIR-V, Tags, Default Interpolation with five curve buttons);
  dimmed toolbar; bottom bar Console / Problems 1 / Changes / Testing / Audio / "Compiled in 0.2ms";
- chrome palette: stage `#181818`, panels `#282828`, toolbar `#323232`, bottom bar `#1d1d1d`, inputs
  `#444444`;
- Create Artboard -> Hierarchy "Artboard 1" (lock / solo / eye icons), stage label
  "-> Artboard 1 [Active]" + gear, zoom 100 %, fill `#282828` (500 logical px = 622 physical px), blue
  outline; the Inspector keeps showing document settings until the artboard is selected, then the
  Artboard panel (Model ViewModel1, Instance, Position, Origin %, Scale %, Rotation, Opacity, Clip,
  Size W 500 Px / H 500 Px, Fixed resizing, Ratio W/H, Layout Children with Padding / Margin);
- toolbar, PNG x runs at y~79: hamburger 25..44, Select 79..94 + chevron 112..118, Artboard 140..162 +
  chevron 177..183, Components 206..226 + chevron 242..248, Pen 272..288 + chevron 307..313, Text
  336..354 + chevron 372..378, Bone 400..422 + chevron 437..443, Script 464..488 + chevron 502..508,
  Code 530..552 + chevron 567..573, Listener 594..617, Play 639..654 + chevron 672..678;
- Select flyout: Select V, Translate Q, Rotate W, Scale E, Freeze Y. Components flyout: Create
  Component, Create Stateful Component, Create Placeholder;
- the Components tool + drag creates a real Component Instance (Hierarchy row highlighted `#905aee`
  with lock/eye; Inspector "Component Instance": Component tab strip, Model Inherit, Position X/Y,
  Scale, Rotation, Source, Mode Node, Animations, Computed Transform, Focus, Blend Normal 100 %,
  Deform, Clip, Mask, Constraints, Draw Order, Custom Properties; a "Create Placeholder" popup with a
  search field follows the instance); a second drag moved it (290,224 -> 402,232);
- the toolbar has **no** Rectangle/Ellipse button in this beta; the R / O shortcuts could not be
  delivered by the driver (SendKeys, PostMessage to a child view and to the top-level runner window
  were all ignored by Flutter), so no shape was drawn in the real app during this pass.

**Mismatches found and fixed in the clone from this comparison:**
- palette: `v2.css` vars `--bg #131316 -> #181818`, `--panel #1e1e22 -> #282828`, `--panel-2 #232328 ->
  #2c2c2c`, `--panel-3 #2a2a30 -> #343434`, `--line #2d2d34 -> #3a3a3a`, `--line-soft #26262c ->
  #303030`, top bar `#323232`, status bar `#1d1d1d`; `STAGE_THEME.backdrop` `#141417 -> #181818`;
- starter artboard: fill `#3a3a40 -> #282828` (`STARTER_FILL` in `src/editor/v2/store.js`), size stays
  500x500; the `BG` pixel constants in `constraints.mjs` / `conbinds.mjs` follow.
- Verified by re-sampling the clone's replay shots (`rea/captures/v2-e2e/*.png`): stage `#181818`,
  panels `#282828`, toolbar `#323232`, artboard `#282828`.

**Differences documented, not changed:** the clone opens a fresh document with the 500x500 artboard
already in place (no empty-file / Create Artboard screen or preset picker); the clone keeps one name
(`doc.name`) where the real editor has file tab "Untitled" and artboard "Artboard 1" (the Inspector's
Artboard Name edits the artboard; `rml.js` already reads `ab.name || doc.name`, and the Kiko author /
validator rely on the single field); the right panel for "nothing" / "artboard" selected, the top and
bottom bar composition and the Inspector density differ; zoom is a 162 % fit instead of 100 %; the
clone has no Components (component instances). Rectangle/Ellipse authoring parity stays unverified
end-to-end because the tool delivery failed, not because of a measured mismatch.

---

## 5. Observed behaviour and lessons

- **Semantics must be measured.** Several plausible assumptions were wrong until checked against
  the CLI: the blend weight rule, the start-key easing rule, `--advance 0` (equals 1), and three
  converter rules (modulo before reverse, clamp before modulo, cubic/elastic identity extrapolation).
  The "oracle first" rule saved more time than it cost. A one-dot probe project read back by centroid
  is a cheap way to measure a scalar behaviour precisely (0.5 px accuracy at artboard scale).
- **Frame timing is part of the semantics.** Transition mixing looked like a single interpolation, but
  the probes showed that the frozen outgoing pose, the completing frame of a mix, the frame on which an
  exit time fires and the target's start time on that frame all have to match to the frame; a 200 ms mix
  completing on frame 13 rather than 12 is decided by floating-point accumulation (`12 × 1000/60` is
  just below 200). The oracle compares single frames, so these rules surfaced as whole-frame differences
  rather than as small numeric errors. Probe with several durations (150/180/200/240 ms), not one.
- **Documentation can disagree with the binary.** `rive docs state-machines` describes `reset="true"` as
  the exception that restarts a state "rather than resuming"; the CLI restarts either way. The clone
  follows the measured binary and records the discrepancy next to the rule instead of silently picking
  one. Where the CLI refuses a convenient input (`--data` with a state-machine input), the probe was
  rewritten to use the supported route (a view-model property).
- **Exported markup only counts if the CLI consumes it.** `interpolationType="cubic"` alone rendered
  linear on a range mapper until a nested interpolator child was added, and a nested
  `CubicValueInterpolator` turned out to make no difference at all. The oracle scenario, not the
  exporter's own reading of the schema, settled both.
- **Auto-key is a behaviour, not an implementation detail.** Rive keys layer transforms at the
  playhead in Animate mode without touching rest values; copying that exactly made the authoring
  pipeline both closer to the real editor and easier to validate (rest transforms stay clean).
- **Key order.** The timeline sampler was made order-independent after key lists were found
  unsorted in an intermediate document, so sampling is robust even though writers sort.
- **Ids differ, names survive.** RML ids are exporter-assigned, so cross-document checks match by
  name through the markup.
- **Pixels are the final judge.** Structure checks can all pass while a frame is wrong; the
  validator therefore always finishes with CLI and clone frames of the same document.
- **Long real-input runs are flaky unless checkpointed.** The authoring driver writes a checkpoint
  after every phase and can resume, which made a 10-minute run practical to develop.
- **Dev servers die between commands on this host**, so every UI/oracle command starts by ensuring
  the static servers; the state-machine test failed once mid-run for exactly this reason and passed
  on re-run with the servers up.
- **Headless Chrome reports a 404 for the missing favicon in the render harness**; it does not
  affect frames (the clone-vs-CLI means are measured on rendered artboard pixels).

---

## 6. Ultimate REA gap analysis (first phase)

Each gap was observed directly while capturing and analysing the real Rive site and the legacy
editor clone. "Evidence" points at where it is recorded.

| ID | Gap | Observed behaviour | Impact | Suggested improvement | Evidence |
|---|---|---|---|---|---|
| G1 | **`capture-browser-scenario` missing from the `stock` bridge allowlist** | `stock command capture-browser-scenario --args ...` -> `unknown_stock_command`; `stock catalog` lists 32 commands, none for browser capture | Browser scenarios cannot go through the Ultimate bridge | Add the command (and mirror/compare peers) to the allowlist with a documented `--args` schema | `rea/capture.mjs` header; session log |
| G1b | **Checkout CLI unusable; packaged CLI breaks on junctioned TEMP** | `D:\REA\scripts\rea.mjs` -> missing `native/windows/build/manifest.json`; packaged CLI -> `Reparse path component is unsupported` under `AppCloner` | Stock engine fails until TEMP/TMP point to a plain NTFS folder | Resolve the real path of TEMP before the self-test; clearer remediation | `rea/capture.mjs` env override |
| G2 | **Opaque option contracts** | `--detail full` fails with a valid-enum message only after the call; no `--help` through the bridge | Trial-and-error authoring | Include argument schemas in `stock catalog`; state enums in the error | session log |
| G3 | **`console` is an event family, not a snapshot kind** | `capture.at_end: [..., "console"]` rejected | Confusing first failure; console data silently absent if not in `capture.events` | Validate and hint where `console` belongs | session log |
| G4 | **Default per-body network budget silently drops app bundles** | JS (293 KB) and CSS (84 KB) returned `body_state: "unavailable"`, `reason: "body-size-limit"`; completeness `incomplete` without naming the URLs | Analyzers saw only HTML/SVG; 0 animations until limits were raised | Raise the default for scripts/styles or annotate dropped bodies | `rea/scenarios/landing-network.json`; `rea/ultimate-web-intel/clone-landing.summary.json` |
| G5 | **Cross-origin assets excluded from mirrors and analyzers** | Real homepage: 1 same-origin / 140 third-party -> mirror holds only `index.html`; analyzers report 0 assets/animations | Mirrors of CDN-hosted sites are shells | Optional "include third-party" mode with caps, or explicit third-party analysis | `rea/mirror-home`; `rive-home.summary.json` |
| G6 | **`stock ingest` truncates documents** | `document_truncated: true` for 5 of 6 capture envelopes (embedded base64 screenshots); `evidence_id` null | Store keeps a truncated record of large captures | Strip/externalise artifacts on ingest, or accept an evidence pointer | ingest outputs in session log |
| G7 | **`compare-web-captures` incompatible with stock capture evidence** | Bridge wants `--args` as JSON-serialised evidence-file references; plain evidence rejected; with references it fails on missing `inspection` objects | Comparison unusable on captures from the stock capture CLI | Accept evidence envelopes directly; make `inspection` optional; document the wrapper | `rea/compare-captures.mjs`; `rea/ultimate-web-intel/compare-clone-landing.json` |
| G8 | **`investigate` claims cannot be verified from web evidence** | Claim stays `unverified`; asks for a `contract_run` evidence digest the web workflow never produces | Browser evidence cannot reach `verified` inside the workflow | Provide a contract-run wrapper for browser scenarios | `claims list`; session log |
| G9 | **`replayInteractions` cannot handle script-heavy pages** | Real homepage: `window is not defined`; real editor: same on `gtag.js`; script-free fixtures pass | Works only for static fixtures | Minimal DOM globals or a browser-backed replay mode | `rive-home.summary.json`, `rive-editor.summary.json` |
| G10 | **Analyzers are benchmark-shaped, not capture-shaped** | Analyzers expect `{id, tier, files}` + ground truth; `extractSiteFromCapture` returns `{resources, third_party, dom}`; binary assets skipped; path quirk `assets/assets/web/gtag.js` | Glue code for every user; meaningless scores without ground truth | First-class `siteFromCapture` adapter; normalise absolute asset paths | `rea/web-intel.mjs` |
| G11 | **Heavy captures vs. the 30 s provider timeout** | Full Flutter editor captures aborted at the provider deadline | Authenticated editor capture needs chunking or longer budgets | Streaming or resumable scenarios | `rea/editor-live/wait.log` |
| G12 | **Scenario harness lacks pointer-drag and file-upload actions** | Actions are click / fill / press / select_option / check / request / wait | Canvas drag move/resize/rotate, IK drag, keyframe drag-retime, uploads and audio cannot be verified by the stock harness | Add `drag` (path of points), `upload_file`, `hover` | `rea/scenarios/editor-tools.json` |
| G13 | **Missing `capture` block yields a "successful" capture with no artifacts** | All steps completed, exit 0, nothing written | Silent loss of evidence | Require the block or default to screenshot-per-step | session log |
| G14 | **Role locators are exact-name strict-mode; a missing element waits instead of failing** | Duplicate names fail instantly; a non-existent name waits to the 20 s deadline | Slow authoring; stalls read as hangs | Report the locator in timeout diagnostics; optional fail-fast mode | `sm-v2` authoring notes |
| G15 | **Embedded share URL unusable once the scenario navigates to it** | Real 29 KB publish URL failed as an unclassified `execution_failure`; 2 KB URL passes | Cause only found by reasoning about URL length | Classify navigation errors (status / `net::ERR_*`) and echo URL length | `rea/captures/share-v2.run.json` |
| G16 | **Windows desktop capture: state-dir prediction, flag shape, Flutter screenshots (new provider in the local `D:\REA` tree)** | The predicted MSIX state dir under the cloned host profile was never created; the real prefs live in the host user's `AppData\Local\Packages\com.flutter.riveeditor_*`; a clean-profile launch failed with the editor's own `PathNotFoundException` until `Home\AppData\Roaming\Rive Inc\Rive` was pre-created; `--state-path`/`--exclude` take one value per flag; `PrintWindow` is blank for Flutter and the blank detector false-alarms on a flat dark loading screen; no package-identity (`--aumid`) launch | The editor can be launched and captured, but reaches only the login wall without an account | Accept lists for `--state-path`/`--exclude`, create missing state dirs, add `--aumid` launch, report window-owner attribution | `rea/captures/desktop-rive-01..05*`; playbook R2b |

The Windows desktop capture through Ultimate REA (`capture-desktop-application --executable <exe>`) did
work end to end — launcher ownership, window detection, MSIX detection and cleanup (`verified:true`) —
and the five captures were ingested with `stock ingest`. The recipe, the stdin checkpoint protocol
(`checkpoint <name>` / empty line / `stop`) and the lessons are in `docs/ULTIMATE-REA-PLAYBOOK.md` R2b.

---

## 7. Limitations and honest disclosures

- **The clone is not Rive.** It is an educational clone that reproduces the editor's working model
  and a large part of its feature set; it is not affiliated with Rive.
- **Not implemented:** scripting, GPU/shader effects, layout/focus/semantics/data-list nodes, image
  mesh deformation, manual weight painting, RML import, `.riv` / `.rev` writing (these need
  `rive login`; the clone never asks for or stores Rive credentials). No `.riv` or `.rev` files were
  produced in this workspace.
- **Partial areas:** state machine view models (no global/nested view models, lists, enums, stateful
  components; no multi-input, gamepad/keyboard/focus listeners; `alignTarget` limitations; the
  background-fill bind has no converter select and semi-transparent bound background colours are
  unverified against the CLI; runtime events capped at a clone-chosen 1000 by default; blend-state `AnimationReset`
  seeding for `reset="true"` not modelled; held poses live only in the runtime); converters (all five
  types are implemented, exported and in the
  UI, and the semantics are CLI-probed — but the ease dropdown offers linear/cubic/elastic only, so
  `hold`/`cubicValue` cannot be picked; `toNumber`/`toString` have no property editor; elastic was
  verified only at amplitude 1, period 0.4, ease-out; the CLI renders `cubicValue` linear on a range
  mapper and the clone matches that); geometry (negative vertex radius not rendered; polygon/star
  corner radius uses a simple KAPPA approximation); timeline (no vertex-keyframe UI; key dragging
  mutates key selection state; the legacy 3-argument `mixPoses` still snaps one-sided properties at
  t = 0.5 and is kept only for old callers — the runtime uses the base-aware 4-argument form); the
  legacy singular
  `stateMachine` field is read only by the legacy player and generator oracles, while the editor
  loads the UI-authored `public/v2-kiko-example.json`.
- **Constraint gaps:** the six constraint types and IK strength are implemented, exported and
  oracle-checked, with these boundaries. Properties Rive marks bindable on constraints (copy factors,
  min/max values, follow-path offset) cannot be data-bound. `DistanceConstraint` mode `exact` works
  in the runtime and exporter but the Inspector's Mode select only offers Closer and Further.
  `TransformConstraint.originX/originY` have no effect on plain shapes or nodes (the CLI renders them
  inert too; they need constraint bounds, which are not modelled). No stage gizmo draws a link between
  a constraint and its target. IK bend mirroring under a negatively scaled parent bone is not
  modelled. Follow-path is measured in world space to match CLI 1.16.0; rive-runtime `main` measures
  in path-local space. The IK strength blend is stateless as observed on the CLI; the rive-runtime C++
  `holdsOurSolve` creep term is not reproduced.
- **Motion Agent** is keyword matching and hand-designed presets, not AI; `?demo=1` pre-fills the
  prompt rather than auto-generating. The older image-to-motion panel exists only in the legacy
  editor (`/editor?legacy=1`).
- **Rasteriser differences:** the clone draws with Canvas 2D, so anti-aliasing differs from Rive's
  renderer; the measured residual on Kiko is ~0.4/255 mean.
- **Landing page** is a static visual clone with the original media; no real signup, pricing or
  downloads are wired.
- **Ultimate REA** was the instrument of the first phase; the milestone work (M0-M5) uses the
  official Rive CLI and dedicated Node tools instead, with the reusable methods recorded in the
  playbook rather than re-run through the Ultimate bridge.
- **Verification is reproducible, not absolute:** thresholds live in the validator and tests, and
  all recorded results can be re-run with the commands in section 8 on this host (they need the
  installed Rive CLI and, for the clone renders, local servers on ports 4182/4183).

---

## 8. Reproduction

```powershell
cd "D:\Rive clone"
npm install
npm run build                                             # builds dist/ for the UI tests

# pure Node tests (no server, no browser)
node rea/tests/scene-core.test.mjs                        # 54 passed
node rea/tests/rig.test.mjs                               # 22 passed (incl. IK parent-space mirroring)
node rea/tests/constraints.test.mjs                       # 75 passed
node rea/tests/statemachine.test.mjs                      # 35 passed
node rea/tests/agent.test.mjs                             # 13 passed
node rea/tests/oracle-check.mjs                           # 19 passed

# UI end-to-end tests with real mouse/keyboard (built app + servers)
powershell -NoProfile -File rea/ensure-servers.ps1        # :4182 serves dist/, :4183 serves the project root
node rea/v2-tests/ui-smoke.mjs
node rea/v2-tests/kiko.mjs
node rea/v2-tests/rig.mjs
node rea/v2-tests/pen-vertex.mjs
node rea/v2-tests/statemachine.mjs
node rea/v2-tests/converters.mjs                          # 27 checks; authors + exports converters, Ease select options + inputs, CLI build
node rea/v2-tests/bgbind.mjs                              # 71 checks; background-fill bind, stage pixels, CLI pixels
node rea/v2-tests/agent.mjs                               # 109 checks; includes CLI oracle on agent docs
node rea/v2-tests/constraints.mjs                         # 123 checks; six constraint types + keyed IK in the Inspector, CLI build
node rea/v2-tests/conbinds.mjs                            # 86 checks; constraint binds, stage links, covered-target click, marker drag

# state-machine oracle and probes (oracle and probe-converter clone side need :4183; ensure-servers.ps1 first)
node rea/tools/sm-oracle.mjs                              # 70 captures; average mean 0.013; conv 7/7, mix 13/13, mixanim 22/22, bg 6/6 at 0.000
node rea/tools/probe-converter.mjs --only=interp          # converter easing/extrapolation probe
node rea/tools/probe-mix.mjs                              # CLI-only: one-sided transition mixing (77 cases, ~2 min)
node rea/tools/probe-mix-exit.mjs                         # CLI-only: mix completion + exit-time timing, 150/180/200/240 ms (~2 min)
node rea/tools/probe-reset.mjs                            # CLI-only: exit-time timing + state re-entry, reset absent/true (~1.5 min)
node rea/tools/probe-bgfill.mjs                           # CLI-only: background-fill bind, colour formats, no-machine quirk (~20 s)

# constraint oracle and probe (the oracle's clone side needs :4183)
node rea/tools/constraint-oracle.mjs --diff               # 43 captures (basic 9, follow 11, ik 9, ikmirror 7, binds 7), average mean 0.041
node rea/tools/probe-constraints.mjs                      # CLI-only: 162 cases, ~80 s, writes rea/captures/_probe-constraints/

# everything at once (pure suites, both oracles, all ten UI tests; restarts the servers before each run)
powershell -NoProfile -File rea/run-regression.ps1        # or -Only pure | oracle | ui; summary in rea/captures/_regression-summary.txt

# Kiko: author through the editor UI (about 10 minutes), validate, refresh the generator oracle
powershell -NoProfile -File rea/ensure-servers.ps1
node rea/v2-tests/kiko-author.mjs                         # 13 phases, writes rea/oracle/kiko-ui-doc/
node rea/v2-tests/kiko-validate.mjs                       # 3421 checks (add --no-pixels / --no-clone to shorten)
node rea/tools/refresh-kiko-oracle.mjs                    # 12 frames, clone vs CLI means

# official Rive CLI directly (installed at %USERPROFILE%\.rive\bin\rive.exe)
& "$env:USERPROFILE\.rive\bin\rive.exe" rea\oracle\kiko-ui-doc --screenshot=out.png --advance=30
& "$env:USERPROFILE\.rive\bin\rive.exe" rea\oracle\kiko-ui-doc --verify
```

Run `ensure-servers.ps1` before each command that renders clone frames: the static servers can die
between commands on this host. Long runs should redirect output to a log and check `$LASTEXITCODE`.

---

## 9. Next steps

1. **Interop closure:** `rive login` would enable `.riv` publish / `.rev` export checks; an RML
   importer would close the round trip.
2. **Constraint and rigging closure:** wire the `B`-flagged constraint properties into data binding,
   offer `exact` in the Distance constraint's Mode select, model constraint bounds so
   `TransformConstraint.originX/Y` become live, draw a stage gizmo between a constraint and its
   target, mirror the IK bend under a negatively scaled parent (and cross-check the IK strength blend
   against a newer CLI if the C++ creep term ever becomes observable).
3. **Remaining editor features:** scripting, mesh deformation, layout/focus/semantics, data lists,
   the remaining view-model and listener variants listed in section 7.
4. **Authoring and validation breadth:** more characters and scenes through the UI pipeline
   (different rigs, blend states under pointer control) to guard the validator against overfitting
   to Kiko.
5. **Orthogonal tooling:** run the same "vendor CLI as oracle + real-input driver" method through
   Ultimate REA once the gaps in section 6 (drag actions, evidence envelopes) are addressed, so the
   method is available to other Windows desktop-app clones.
