# Rive Clone - editor v2

A working clone of the **Rive editor** (`D:\Rive clone`): a browser editor with its own scene core
(vector geometry, paints, timeline, rigging, state machines, view models, listeners), an RML exporter
that the **official Rive CLI 1.16.0** compiles and renders, and a character - **Kiko the Fox** - rebuilt
from scratch through the editor's own tools and validated against the real runtime.

The target is the real Rive desktop editor (`rive_editor.msix`, 1.9.1325) and the official CLI as the
oracle. Research notes, milestone logs and the reusable methods are in [docs/](#documentation).

**Compared against the real desktop app.** In the final pass the signed-in Rive desktop editor was
driven through Ultimate REA and its pixels diffed with the clone's replay (`rea/v2-tests/e2e-author.mjs`).
The clone's chrome palette now matches the measured real editor (stage `#181818`, panels `#282828`,
toolbar `#323232`, bottom bar `#1d1d1d`) and its 500x500 artboard uses the real editor's fill `#282828`.
Remaining differences are listed in [docs/ULTIMATE-REA-PLAYBOOK.md](docs/ULTIMATE-REA-PLAYBOOK.md) R2c:
the real editor starts with no artboard ("Create an artboard to get started" screen), names the file
"Untitled" and the artboard "Artboard 1", shows different panels when nothing / the artboard is
selected, opens at 100 % zoom, and has a Components tool the clone does not; the clone opens at a
162 % fit with its 500x500 starter artboard.

> Educational clone - not affiliated with Rive. Verified facts, measured numbers and known gaps are
> listed below and in [docs/RIVE-CLONE-BUILD-LOG.md](docs/RIVE-CLONE-BUILD-LOG.md); check that file
> and the per-milestone spec notes for the current status.

---

## Status at a glance

| Milestone | What it covers | State |
|---|---|---|
| M0 | Ground truth: real Rive editor + official CLI 1.16.0, reference captures, RML facts | done |
| M1 | Vector + animation core: geometry, paints, gradients, feather, trim/dash, easing, timeline, RML export, CLI oracle | done |
| M2 | Rigging: bones, two-bone/look-at IK, skins/tendons/weights, bind/unbind; validated against the CLI | done |
| M3 | State machines, 1D/direct blend states, view models, listeners, joysticks, data binding (incl. background fill); runtime + RML + State-mode UI | done (CLI oracle 70 captures, mean 0.013; converter, mix, mixanim and background-fill scenarios 48/48 at 0.000) |
| M4 | Kiko rebuilt through the editor UI (13 phases, 610.4 s), validator 3421 checks / 0 failed, interop notes | done |
| M5 | UX pass: Examples popover, Motion Agent drawer (local, deterministic), `?agent=1` / `?demo=1` | done |

Not started (P2-P3): scripting, GPU/shaders, layout/focus/semantics nodes, `.riv` / `.rev` writing
(needs `rive login`, which this workspace does not have - see [Interop](#interop)).

---

## Quick start

```powershell
cd "D:\Rive clone"
npm install
npm run dev            # http://127.0.0.1:5173
# production build:
npm run build
npm run preview        # http://127.0.0.1:4173
```

The editor is pure client-side (Vite + React 18 + plain CSS + `lucide-react`); no backend, no
credentials, nothing is uploaded.

| Route | What you get |
|---|---|
| `/` | Landing page clone (hero video, showcase carousel, feature sections, CTAs into the editor) |
| `/editor` | **Editor v2** (default). Restores the autosaved document, else a blank 500x500 starter |
| `/editor?fresh=1` | Blank starter, ignoring autosave (deterministic start for tests) |
| `/editor?agent=1` | Editor with the **Motion Agent** drawer open |
| `/editor?agent=1&demo=1` | Loads the Kiko the Fox example, opens the drawer with the prompt `float` prefilled (nothing is generated until you press *Generate motion*) |
| `/editor?doc=<url>` | Loads a v2 JSON document (or a legacy project, converted) from a URL |
| `/editor?legacy=1` | The earlier editor (`src/editor/Editor.jsx`), kept for reference |

---

## What the editor does

### Modes and tools
- **Design** (rest pose), **Animate** (timeline + auto-key), **State** (state machine graph and live
  preview with listener input).
- Tools: Select (`V`), Pen (`P`), Rectangle (`R`), Ellipse (`O`), Triangle (`L`), Polygon (`G`), Star
  (`S`), Text (`T`), Bone (`B`), Pan/Hand (`H`).
- **Stage** (`src/editor/v2/stage.js`): click / Shift-click selection, drag to move, scale/rotate
  handles, pen with cubic handles (click = corner, drag = bezier), double-click a points path to edit
  vertices and handles (add/delete, corner radius, bezier mirroring), Space+drag pan, zoom controls.

### Hierarchy and inspector
- Layer tree with drag reorder, visibility, lock, rename, grouping (`Ctrl+G` / `Ctrl+Shift+G`), bone
  glyphs and skin rows.
- Inspector for transforms, appearance (opacity, blend mode), fills and strokes (solid, linear and
  radial gradients with stops, feather, trim, dash, caps/joins, fill rule), parametric shape
  parameters, vertex values, clipping sources, text properties, bones/IK, skins and weights,
  view-model binds.

### Timeline and animation
- Tracks for layer transforms and for geometry / paint / gradient-stop values; keys can be
  selected, moved, deleted, re-keyed and given hold / linear / cubic / cubicValue / elastic
  interpolation with editable parameters.
- FPS, duration and loop mode (`oneShot`, `loop`, `pingPong`) per animation; Space plays/pauses.
- **Auto-key (faithful to Rive):** in Animate mode, editing a layer's `x, y, rotation, scaleX,
  scaleY, opacity` (inspector, stage drag, arrow-key nudge) writes a keyframe at the playhead and
  leaves the rest value alone. Design mode edits the rest value. Paint / stop / vertex edits write the
  authored value and only key if a track already exists.

### Rigging
- Bones with hierarchy, IK constraints (two-bone and look-at, bend direction, **strength 0..1** blending
  every chain bone from its FK pose toward the solved pose), skins on points paths (tendons + weights,
  auto-weight binding with at most 2 influences by default, bind/unbind, skin audit). IK is solved at
  render time; stored rotations are never overwritten.
- **Constraints** on any non-clip layer (Inspector → Constraints): Translation, Rotation, Scale, Transform,
  Distance (closer / further) and Follow Path (distance %, orient, own offset), with copy factors,
  does-copy flags, offset, min/max limits, source/destination/limit spaces and strength. Constraints run
  after the parent transform in child order and read their target's constrained world transform. The
  constraint and the IKConstraint are animatable objects: strength, distance, orient, originX/Y and
  `invertDirection` can be keyed on the timeline. Semantics were pinned by a 162-case official CLI probe
  and a 29-capture pixel oracle (average diff 0.041/255) - see
  [docs/rive-spec-notes/m2-constraints.md](docs/rive-spec-notes/m2-constraints.md).

### State machines (State mode)
- Layers with Any / Entry / Exit, animation states, 1D blend states (view-model or input source) and
  direct blend states (assigned weights), transitions with conditions on view-model properties or
  legacy inputs, transition durations, exit times, blend easing, `fireEvent` actions, pointer and
  view-model listeners (`alignTarget`, etc.), joysticks, converters and data binds — including binding
  the artboard background fill to a view-model colour property (Data Binding → Artboard background fill),
  which overrides the authored fill in the live preview, the exported RML (`DataBindContext` key 37 on
  the background `SolidColor`) and the official CLI.
- Transition mixing matches the official CLI frame for frame (probes `probe-mix.mjs`,
  `probe-mix-exit.mjs`, `probe-reset.mjs`): properties only the outgoing state animates keep following the
  outgoing clip and freeze into a held pose when the mix completes (the outgoing clip is not advanced on
  the completing frame); properties only the incoming state animates blend from the layer pose or the
  document rest; exit-time transitions fire at the end of the frame in which the source clip's time
  reaches the exit time; re-entering a state always restarts its clip at frame 0.
- Converters (State inspector → Converters): range mapper (min/max in and out, clamp low/high, modulo,
  reverse, ease linear/cubic/elastic), Boolean NOT, To number, To string and Math (19 operations:
  add, subtract, multiply, divide, modulo, square root, power, exp, natural log, trig, atan2, round,
  floor, ceil). Behaviour was probed against the official CLI (see `docs/rive-spec-notes/m3-statemachine.md`
  section 5) and the exported RML is pixel-compared with it.
- Live preview: click, drag and hover layers on the stage to drive listeners; the runtime is the
  same `src/editor/scene/statemachine.js` used for export validation.

### Motion Agent (M5) - local and deterministic
- Top-bar **Agent** opens a drawer: type a prompt or pick a quick chip, choose one of 9 presets
  (`Float, Pulse, Breathe, Sway, Spin, Bounce, Shake, Fade in, Wave`), set intensity and duration,
  pick which layers to animate (the selection, or every non-backdrop root layer) and whether to
  write into a **new** animation or the **current** one.
- **Generate motion** writes real keyframes (relative to each layer's rest pose, with cubic eases;
  looping presets are staggered per layer and close seamlessly) as one undo step. The result is an
  ordinary animation you keep editing in the Timeline.
- Prompt handling is keyword matching with a few pacing words (slow / fast / big / subtle / loop /
  once). **It is not a neural network and calls no external AI service**; the drawer footer says so.
  An unmatched prompt falls back to the selected preset and the notes say that no keyword matched.
- Presets animate layer transforms only (not path vertices or bones).

### Examples, files, export
- **Examples** popover: *Kiko the Fox* (`public/v2-kiko-example.json`, the document authored through
  the editor UI in M4: 41 nodes, Idle + Wave, the "Kiko" state machine, the "Kiko VM" view model) or
  a blank starter.
- Open / Save v2 JSON; autosave to `localStorage`; **Export RML** downloads `scene.rml` for the
  official Rive CLI.

### Keyboard shortcuts
`Ctrl+Z` undo, `Ctrl+Shift+Z` / `Ctrl+Y` redo, `Ctrl+D` duplicate, `Ctrl+G` group,
`Ctrl+Shift+G` ungroup, `Ctrl+A` select all, `Delete`/`Backspace` delete (or delete the selected key),
`Enter` finish a pen path / toggle point editing on a selected points shape, `Esc` cancel / deselect,
`[` / `]` send backward / forward, arrow keys nudge by 1 px (`Shift` = 10 px), `Space` play/pause
(or hold + drag to pan).

---

## Architecture

```
src/editor/scene/    pure ES-module scene core - shared by the canvas editor, runtime and RML export
src/editor/v2/       editor v2: React UI + imperative stage controller + store
src/editor/          legacy editor (only via /editor?legacy=1)
src/pages/Landing.jsx  landing page clone
public/              static assets, v2-kiko-example.json, render harnesses (dev/test only)
rea/                 tools, tests, oracles, captures, spec evidence (see rea/README-free layout below)
docs/                build log, scene model, per-milestone spec notes, Ultimate REA playbook
```

Scene core (`src/editor/scene/`, documented in [docs/SCENE-MODEL.md](docs/SCENE-MODEL.md)):

| File | Responsibility |
|---|---|
| `constants.js` | blend modes, fill rules, caps/joins, Rive property keys |
| `easing.js` | cubic bezier (time and value variants), elastic, per-segment interpolation |
| `timeline.js` | colours, key sampling (order-independent), loop wrapping, key helpers |
| `geometry.js` | matrices, contours for parametric + points paths, corner radius, flatten, bounds, hit test, trim, dash |
| `paint.js` | solid / linear / radial paint to canvas style, stroke setup |
| `renderer.js` | scene draw (tree, opacity, blend, clips, fills/strokes, feather, text, images, skins, IK poses), hit test, overlays |
| `document.js` | document model (v2 JSON), factories, tree edits, object lookup, legacy import |
| `rig.js` | bones, IK, skinning, auto weights, bind/unbind/audit |
| `statemachine.js` | state-machine runtime: mix, sequential blending, transitions, view models, listeners, joysticks, binds |
| `rml.js` | RML exporter for the whole feature set above |
| `agent.js` | Motion Agent engine (presets, keyword matching, deterministic plan of keyframes) |

Editor v2 (`src/editor/v2/`): `EditorV2.jsx` (top bar, modes, layout, examples, drawer), `store.js`
(document state, undo/redo, autosave, every mutation, `agentApply`), `stage.js` (pointer/keyboard,
tools, overlays), `Hierarchy.jsx`, `Inspector.jsx`, `Timeline.jsx`, `StatePanel.jsx`,
`SMInspector.jsx`, `SMStateEditors.jsx`, `SMSections.jsx`, `sm-common.jsx`, `AgentPanel.jsx`,
`ctx.js`, `v2.css`.

The working document format is JSON (v2): see [docs/SCENE-MODEL.md](docs/SCENE-MODEL.md). RML is the
export / oracle interface.

---

## Verification

Everything is checked against the official Rive CLI 1.16.0 (`%USERPROFILE%\.rive\bin\rive.exe`):
`rive <project-dir> --screenshot=out.png --advance=N [--data=k=v]` compiles a project and renders
it; the clone's renderer is pixel-compared with those frames.

### Tests and their last recorded results

| Command | Result |
|---|---|
| `node rea/tests/scene-core.test.mjs` | 54 passed |
| `node rea/tests/rig.test.mjs` | 22 passed (incl. IK parent-space mirroring under a negatively scaled parent bone) |
| `node rea/tests/constraints.test.mjs` | 75 passed (constraint formulas from the CLI probe, IK strength blend, exact distance, text-target bounds, constraint binds, keyed constraint/IK objects, RML) |
| `node rea/tests/statemachine.test.mjs` | 35 passed |
| `node rea/tests/agent.test.mjs` | 13 passed |
| `node rea/tests/oracle-check.mjs` | 19 passed |
| `node rea/v2-tests/ui-smoke.mjs` | exit 0, 23 checks, console clean |
| `node rea/v2-tests/kiko.mjs` | exit 0, 19 checks, console clean |
| `node rea/v2-tests/rig.mjs` | exit 0, 54 checks, console clean |
| `node rea/v2-tests/pen-vertex.mjs` | exit 0, 29 checks, console clean |
| `node rea/v2-tests/statemachine.mjs` | exit 0, 64 checks, console clean (CLI build 0 errors; clone vs CLI 0.397 / 0.422) |
| `node rea/v2-tests/converters.mjs` | exit 0, **27 checks, 0 failed**; authors a Math + a range-mapper converter through the UI, checks the Ease select offers hold/linear/cubic/cubicValue/elastic and reveals the matching inputs (cubicValue shows the renders-linear hint); CLI build 0 errors (8173 bytes) |
| `node rea/v2-tests/bgbind.mjs` | exit 0, **71 checks, 0 failed**; binds the artboard background fill through the Data Binding section, drives it from the preview colour control (stage pixels checked), unbinds/rebinds, CLI build 0 errors (257 bytes) and CLI pixels match the bound colour with/without `--data` |
| `node rea/v2-tests/agent.mjs` | exit 0, **109 checks, 0 failed**; CLI build 0 errors; clone vs CLI mean 0.015-0.016; loop seam 0; Kiko+Float `--verify` clean |
| `node rea/v2-tests/constraints.mjs` | exit 0, **123 checks, 0 failed**; adds and edits all six constraint types + keyed target/strength through the Inspector (Distance Mode select incl. `exact`), checks stage pixels and exported RML, CLI build 0 errors, clone vs CLI mean 0.008; IK strength + keyed invertDirection on the rig doc |
| `node rea/v2-tests/conbinds.mjs` | exit 0, **86 checks, 0 failed**; binds a Translation constraint's Strength (172) and Copy factor X (182) to view-model number properties in State mode, drives the preview control, checks transforms, stage pixels and the exported `DataBindContext` keys, deletes a binding and re-points one through the row select; stage links (dashed connector, ring/crosshair + label on the target, hidden target draws nothing), clicking a ring covered by another shape, dragging a target by its ring |
| `node rea/tools/constraint-oracle.mjs --diff` | 43 captures (basic 9, follow 11, ik 9, ikmirror 7, binds 7), all CLI builds 0 errors, **average mean diff 0.041** (report `rea/oracle/con-report.json`) |
| `node rea/tools/sm-oracle.mjs --diff` | 70 captures (state machines, converters, mixing, background bind), **average mean diff 0.013** |
| `powershell -NoProfile -File rea/run-regression.ps1` | full regression (pure suites + both oracles + every UI test); last run: **all pass** (`rea/captures/_regression-summary.txt`) |
| `node rea/v2-tests/kiko-author.mjs` | exit 0, 13 phases, **610.4 s**, console clean (long: ~10 min) |
| `node rea/v2-tests/kiko-validate.mjs` | **3421 checks, 0 failed** (3376 structure + 45 pixels) |

UI tests (`rea/v2-tests/*.mjs`) use real mouse/keyboard events through `rea/v2-drive.mjs`
(playwright-core + headless Chrome) against the **built** app. They need:

```powershell
npm run build
powershell -NoProfile -File rea/ensure-servers.ps1   # serves dist on :4182 and the project root on :4183
node rea/v2-tests/ui-smoke.mjs
```

The two dev servers can die between commands: run `ensure-servers.ps1` first (also needed before
any clone-render or oracle command that uses `/public/...`).

### Kiko the Fox (M4)
- Authored from a blank artboard with real UI actions: `rea/v2-tests/kiko-author.mjs` (13 phases:
  artboard, backdrop, pen body, pen head, face, groups, rest-pose fixes, rig, reorder, Idle, Wave,
  state machine, export). Export: `rea/oracle/kiko-ui-doc/kiko.json` + `scene.rml` (64600 chars).
- Official CLI compiles the exporter's RML: **8586 bytes, 0 errors, 0 warnings**.
- Validator (`rea/v2-tests/kiko-validate.mjs`, report `rea/oracle/kiko-ui-doc/validate/report.json`)
  compares the UI-authored doc with the reference Kiko by node name: hierarchy 253, artboard 5, rest
  transforms 280, posed transforms 623, pen geometry 349, parametric geometry 79, paints 471, skin
  81, animations 1202 (46 tracks / 197 keys), state machine 33 - **0 failed**; worst errors are
  ~1e-5 or smaller against thresholds of 1e-4..5e-4.
- Pixels: CLI(UI) vs CLI(generator) Idle mean 0.0003-0.0005 (0 pixels > 24); Wave switch mean
  0.07-0.08; clone runtime vs CLI Idle mean 0.3914-0.4018, Wave 0.4266-0.4365 (limits 0.6; 5.5-13.7 %
  of the CLI's own Idle-vs-Wave difference, limit 25 %).
- Generator oracle refreshed (`rea/tools/refresh-kiko-oracle.mjs`): 12 frames, clone vs CLI mean
  0.3919-0.4025.

### M1-M3 oracle captures
`rea/oracle/` holds the reference projects, CLI screenshots, clone frames and diff images for the
primitives (`triangle`, `trim`, `export-1`, `primitives`), rigging (`rig-1`, `rig-ui`), and state
machines (`sm-button`, `sm-toggle`, `sm-blend`, `sm-input`, `sm-joy`, `sm-conv`, `sm-mix`, `sm-mixanim`,
`sm-bg`, `sm-ui-doc`, `conv-ui-doc`, `bg-ui-doc`; summary in `rea/oracle/sm-report.json`, 70 captures across
button/blend/toggle/joy/conv/mix/mixanim/bg, average mean 0.013; the 7 `conv`, 13 `mix`, 22 `mixanim` and
6 `bg` captures are 0.000; log `rea/captures/_sm-oracle.log`). `node rea/tools/probe-converter.mjs` is the
converter probe (writes `rea/captures/_probe-conv/results.json`; rerun with `--only=range|range2|op|prec|interp`).
`rea/tools/probe-mix.mjs` (77 cases), `probe-mix-exit.mjs` (mix durations 150/180/200/240 ms),
`probe-reset.mjs` (exit-time timing, state re-entry) and `probe-bgfill.mjs` (8 cases, background-fill
data bind + its CLI quirk) are CLI-only probes for transition mixing, timing and background binds (results
in `rea/captures/_probe-mix`, `_probe-mix-exit`, `_probe-reset`, `_probe-bgfill`).

Constraints: `rea/oracle/con-report.json` with `rea/oracle/con-{basic,follow,ik}/` (CLI, clone and diff
frames) and `rea/oracle/con-*.json` + project folders - 43 captures (basic 9, follow 11, ik 9, ikmirror 7, binds 7), average mean 0.041
(basic 0.031-0.044, follow 0.053-0.057, ik 0.020-0.031). `rea/tools/probe-constraints.mjs` is the CLI-only
probe that pinned the formulas (162 cases, 0 unexpected failures, results
`rea/captures/_probe-constraints/results.json`). `rea/oracle/con-ui-doc*` is the editor-UI-built
constraint document compiled by the CLI (mean 0.008 at frame 15).

---

## Interop

- **Clone -> RML -> official CLI (offline, works).** `Export RML` (or `exportRML(doc)` /
  `rea/tools/export-rml.mjs` `writeProject`) writes `scene.rml` + `rive.yaml`; the CLI compiles and
  renders it. `rive <dir> --verify` compiles the runtime build without writing output.
- **`.riv` runtime file** (`rive <dir> --publish`) and **`.rev` editor file** (`--rev=<path>`) are
  produced only by the CLI and require `rive login`. This workspace is not signed in, so no `.riv`
  or `.rev` files exist here and the clone never asks for or stores Rive credentials, and never
  writes those binary formats itself.
- **RML is not imported back** into the editor (no RML importer); the clone's own format is v2 JSON
  (open/save in the browser, autosave in `localStorage`).

---

## Documentation

| File | Content |
|---|---|
| [docs/RIVE-CLONE-BUILD-LOG.md](docs/RIVE-CLONE-BUILD-LOG.md) | Living build log and gap matrix, newest first (M5, M4, M3, ...) |
| [docs/SCENE-MODEL.md](docs/SCENE-MODEL.md) | v2 document model, sampling and auto-key rules, core modules, M2-M5 notes, verification |
| [docs/rive-spec-notes/m1-vector-animation.md](docs/rive-spec-notes/m1-vector-animation.md) | Vector/animation core vs Rive facts and CLI validation (M1) |
| [docs/rive-spec-notes/m2-rigging.md](docs/rive-spec-notes/m2-rigging.md) | Bones, IK, skins, weights; CLI oracle and gaps (M2) |
| [docs/rive-spec-notes/m2-constraints.md](docs/rive-spec-notes/m2-constraints.md) | Rigging constraints (translation, rotation, scale, transform, distance, follow path), IK strength blend, 162-case CLI probe, oracle, UI authoring, gaps (M2 follow-up) |
| [docs/rive-spec-notes/m3-statemachine.md](docs/rive-spec-notes/m3-statemachine.md) | State machine runtime semantics, blending rule, exporter, validation (M3) |
| [docs/rive-spec-notes/m4-authoring-interop.md](docs/rive-spec-notes/m4-authoring-interop.md) | Authoring pipeline, CLI facts, validator, results, timings, interop (M4) |
| [docs/ULTIMATE-REA-PLAYBOOK.md](docs/ULTIMATE-REA-PLAYBOOK.md) | Reusable methods for Ultimate REA (captures, drive, compare, validate) |
| [RESEARCH-PAPER.md](RESEARCH-PAPER.md) | Research write-up: how the clone was built and verified |

`rea/` layout: `tools/` (rive wrapper, export, render harnesses, compare, png, refresh oracle),
`tests/` (pure Node tests), `v2-tests/` (UI end-to-end tests, Kiko authoring + validator, specs),
`oracle/` (reference projects, captures, reports), `captures/` (test logs and screenshots),
`v2-drive.mjs` (UI driver), `ensure-servers.ps1`, `run-regression.ps1` (runs pure suites, both oracles and
all UI tests, writing `rea/captures/_reg-*.log` and `_regression-summary.txt`).

---

## Disclosures and limitations

Honest list of what is **not** done or differs from Rive (details in the spec notes and build log):

- **Motion Agent** is keyword matching + hand-designed presets in `src/editor/scene/agent.js` - no
  model, no network call, no image analysis. The legacy editor's image-to-motion panel
  (`/editor?legacy=1`) is a separate, older path.
- **`.riv` / `.rev`** are not written (need `rive login`); RML import is not implemented; the
  exporter covers the modelled subset, not every Rive feature.
- **No scripting, GPU/shader effects, layout/focus/semantics/data-list nodes, mesh (!) image
  deformation, or manual weight painting.**
- Constraint limits (closed in the 2026-12-25 pass: data binds on the bindable constraint properties -
  strength everywhere, invertDirection on IK, distance, follow-path distance/orient/offset, transform
  originX/Y, copy factors and min/max values; Distance mode `exact` in the Inspector; text-target
  constraint bounds for `originX/Y` - inert on plain shapes/nodes like the CLI; stage links from a selected
  layer's constraints/IK to their target ring, click a ring to select the target, drag the ring to move the
  target; IK solved in the upper bone's parent space so a negatively scaled parent mirrors the bend and the
  look-at, oracle `ikmirror` mean 0.041). Remaining: bounds exist only for Text targets (`constraintBoundsOf`),
  the stage links are a clone design (the real editor draws its own IK target link - not yet compared
  side by side), a constraint bind row picks among view-model properties of the matching type only, and
  Follow-path is measured in world space to match CLI 1.16.0 (rive-runtime `main` measures in path-local
  space).
- State machine gaps: global/nested view models, lists, enums, stateful components, multi-input,
  gamepad/keyboard/focus listeners; `alignTarget` has limitations. Background-fill binds exist (runtime,
  RML, UI) but their editor row has no converter select, and semi-transparent bound background colours are
  not compared with the CLI (the CLI flattens them over its own screenshot base). Runtime `events` are
  capped at 1000 by default (`opts.maxEvents`, 0 = uncapped); the cap value is a clone choice, not a
  CLI-probed Rive constant.
- State re-entry always restarts a clip at frame 0 and `reset` is exported only for round-trip: the CLI
  1.16.0 restarts both with `reset` absent and `reset="true"` (`probe-reset.mjs`), which contradicts the
  CLI docs' wording that `reset="true"` restarts "rather than resuming". Whether `reset` changes
  blend-state output (`AnimationReset` seeding) is not modelled.
- Converter limits: the converter ease dropdown offers all five runtime types (hold, linear, cubic, cubic
  value, elastic) with cubic x1/y1/x2/y2 and elastic easing/amplitude/period inputs; `toNumber` / `toString`
  have no property editor; elastic easing was verified against the CLI only at amplitude 1, period 0.4,
  ease-out; on a range mapper the CLI renders `cubicValue` as linear, and the clone matches that (the UI
  says so under the select).
- Timeline/model gaps: negative vertex radius is not rendered; polygon/star corner radius uses a simple
  KAPPA approximation; no vertex-keyframe UI (keys can be written in the document, not edited on stage);
  key dragging mutates `store.state.keySel`. Held poses live only in the runtime (never written back to
  the document), and the legacy 3-argument `mixPoses(a, b, t)` still snaps one-sided properties at
  t = 0.5 (only old callers/tests use it; the runtime uses the base-aware 4-argument form).
- The generator-built `public/v2-kiko.json` uses the legacy singular `stateMachine` field (read by
  the legacy player and oracle tools); the editor's Examples menu and `?demo=1` load the UI-authored
  `public/v2-kiko-example.json` instead.
- `?agent=1&demo=1` pre-fills the prompt; it does not auto-generate.
- Scenes are rasterised with the browser Canvas 2D API, so anti-aliasing differs slightly from
  Rive's renderer (mean ~0.4/255 on Kiko).
- The landing page is a static visual clone of the Rive marketing site with its original media; it
  is not wired to real signup, pricing or downloads.
