# Rive clone - build log and gap matrix

Living document. Newest entries at the top of the log. This is the hand-off file: if a session ends,
the next one reads this plus `docs\ULTIMATE-REA-PLAYBOOK.md` and continues.

## Mission (set by the owner, 2026-12-24)

Clone Rive properly, using the real application and the owner's Ultimate REA as the instruments.

- The real Rive Editor desktop app (and the official Rive CLI) is the target. The clone is not "a nice
  animation toy"; it has to grow the tools Rive actually has (vector beziers, gradients, meshes/skinning,
  blend states, listeners, data binding, events, layout, text, assets, interop) and then be validated by
  making and animating a real character **through the editor's own tools**.
- No shortcuts: no step-skipping, no script-built puppets presented as Rive work, no faked results.
- Timeline: the owner explicitly allows up to a week (and more); quality over speed.
- Every reusable method gets written down for Ultimate REA (see the playbook), because REA's Windows
  desktop-app tooling is being extended in parallel by the owner.
- Honesty rules of this repo: simulated features labelled, no secrets in chat, large writes in pieces,
  `README.md` and `RESEARCH-PAPER.md` stay accurate.

## Session log

### 2026-12-25 - End-to-end pass: the clone compared against the real Rive desktop editor (REA runs 04-12), plus converter Ease UI, constraint binds with stage marker drag, IK mirroring

Full notes: `docs\ULTIMATE-REA-PLAYBOOK.md` (R2c "End-to-end authoring comparison") and
`RESEARCH-PAPER.md` §4.8. This entry supersedes older toolbar coordinates and test counts in earlier
entries.

**What ran.** Ultimate REA's `capture-desktop-application --executable` was pointed at the real,
signed-in Rive desktop editor (BETA 0.9.1325) and driven with `rea\win-input.ps1`; the same task was
replayed in the clone with `rea\v2-tests\e2e-author.mjs` (1707x960, `/editor?fresh=1`, real
mouse/keyboard) and both sides measured with `rea\tools\e2e-sample.mjs` / `png.mjs`. Twelve runs were
needed to make the driver dependable (playbook R2c has the run-by-run table): runs 04, 06, 08, 09, 10,
11, 12 produced captures; 04, 08, 09, 11, 12 are ingested into Ultimate REA's stock
(`ev_66f615e3...`, `ev_9ee75836...`, `ev_2d802808...`, `ev_bfe5e1c9...`, `ev_1b638efb...`). Reference
PNGs: `rea\captures\desktop\rea-e2e-04-empty-editor.png`, per-run folders
`rea\captures\desktop-rea-e2e-{06,08,09,10,11,12}-shots\`, raw captures
`rea\captures\desktop-rea-e2e-NN-author\capture.json`; recipes `rea\captures\_e2e-capture-0[89].ps1`,
`-1[012].ps1`.

**What the real editor did in this pass.** Created a fresh "Untitled" file (empty editor, "Create an
artboard to get started", Create Artboard at (849,585) PNG px); created Artboard 1 (500x500, fill
`#282828`, stage `#181818`, panels `#282828`, toolbar `#323232`, bottom bar `#1d1d1d`); selected it
(Artboard Inspector: Position, Origin %, Scale %, Rotation, Opacity, Clip, Size 500x500 Px, Fixed
resizing, Ratio W/H, Layout Children); opened the Select flyout (Select V, Translate Q, Rotate W,
Scale E, Freeze Y); created a real **Component Instance** with the Components tool at (216,79) and
moved it by dragging; opened the Components flyout (Create Component, Create Stateful Component,
Create Placeholder). PNG-measured toolbar at y~79: hamburger 25..44, Select 79..94 (+chevron
112..118), Artboard 140..162 (+177..183), Components 206..226 (+242..248), Pen 272..288 (+307..313),
Text 336..354 (+378), Bone 400..422 (+437..443), Script 464..488 (+502..508), Code 530..552
(+567..573), Listener 594..617, Play 639..654 (+672..678). There is **no shape button** in this beta;
the `r` / `o` shortcuts could not be delivered (SendKeys, PostMessage to a child view and to the
top-level runner window were all ignored by Flutter - runs 06, 08, 10, 11, 12), so Rectangle/Ellipse
authoring in the real app stays unverified (documented, not a measured mismatch).

**Mismatches found and fixed in the clone.**
- Palette -> the measured real values: `src\editor\v2\v2.css` vars (`--bg #181818`, `--panel #282828`,
  `--panel-2 #2c2c2c`, `--panel-3 #343434`, `--line #3a3a3a`, `--line-soft #303030`), `.v2-top #323232`,
  `.v2-status #1d1d1d`; `STAGE_THEME.backdrop '#181818'` in `src\editor\scene-view.js`; `STARTER_FILL
  '#282828'` in `src\editor\v2\store.js`; background constants `BG = [40,40,40]` in
  `rea\v2-tests\conbinds.mjs` / `constraints.mjs`. Re-sampled clone replay: stage `#181818`, panels
  `#282828`, toolbar `#323232`, artboard `#282828`.
- Documented but deliberately not changed (see R2c): the real editor opens with no artboard and a
  "Create an artboard" screen; file name "Untitled" vs artboard name "Artboard 1" (clone keeps one
  `doc.name`, which `kiko-author`/`kiko-validate` rely on; `rml.js` already reads `ab.name || doc.name`);
  right-panel content when nothing/artboard is selected; top/bottom bar composition; Inspector density;
  zoom 100 % vs the clone's 162 % fit; no Components tool.

**Other work in the same pass.** Decided from the 162-case probe, implemented and pinned: constraint
data binds (`binds` on constraints and IK; bindable set `CONSTRAINT_BIND_PROPS` / `constraintBindProps`),
Distance mode `exact`, text-target constraint bounds, IK solved in the parent bone's space
(`ikmirror` oracle 0.041; `rig.test.mjs` mirror checks), stage constraint links with target ring /
label pill and drag-to-move (marker-drag hit fix in `stage.js`), converter Ease select (hold / linear /
cubic / cubicValue / elastic with matching inputs), `win-input.ps1` `key` now posts key messages to the
Flutter view (kept, harmless; real runner has no Flutter child window). Tests: `constraints.test.mjs`
75, `rig.test.mjs` 22, `constraints.mjs` 123, `conbinds.mjs` 86, `converters.mjs` 27; oracles 70
captures avg 0.013 (state machines) and 43 captures avg 0.041 (constraints).

**Driver lessons (fold into Ultimate REA).** `--settle` + `--hold` after `window_open` trigger
`checkpoint home` then `stop`, and steps still queued after `stop` are dropped - keep `--settle` well
beyond the last step's due time and `--grace 900000 --maxDuration 1500`; `capture.json` exists only
after the `exit` checkpoint; never read click coordinates off a chat-resized screenshot (measure the
PNG); narrow `--statePath` to the app package so the state walk stays seconds; copy the overwritten
`rea\captures\desktop\rea-e2e-0*.png` shots to a per-run folder right after the run.

**Regression.** `powershell -NoProfile -File rea\run-regression.ps1` after the final `npm run build`
(exit 0): **ALL PASS**, summary written 2026-12-25 09:58:47 to `rea\captures\_regression-summary.txt`
(log `_regression-run.log`, per-test logs `_reg-*.log`). Measured: pure `constraints` 75, `rig` 22,
`scene-core` 54, `statemachine` 35, `agent` 13, `oracle-check` 19; `sm-oracle` 70 captures avg 0.013;
`constraint-oracle` 43 captures avg 0.041; UI `ui-smoke` 23, `pen-vertex` 29, `statemachine` 64,
`converters` 27, `rig` 54, `agent` 109, `kiko` 19, `bgbind` 71, `conbinds` 86, `constraints` 123 -
every suite `failLines=0`, every UI test console/pageErrors/reqFail = 0. These match README "Tests
and their last recorded results", `docs\SCENE-MODEL.md` and `RESEARCH-PAPER.md`.

### 2026-12-25 - Constraints (translation / rotation / scale / transform / distance / follow-path) + IK strength blend: CLI-probed, runtime, RML, Inspector authoring, oracle `con-*`, UI test `constraints`

Full notes: `docs\rive-spec-notes\m2-constraints.md`. Key paths: `src\editor\scene\constraints.js`
(`CONSTRAINT_TYPES`, `decompose`, `composeComponents`, `wrapAngleDiff`, `buildPathMeasure`,
`constrainWorld`, `applyConstraints`), `src\editor\scene\document.js` (`CONSTRAINT_LABELS`,
`CONSTRAINT_DEFAULTS`, `createConstraint`, `animatableProps('constraint'|'ik')`, `objectProp`),
`src\editor\scene\renderer.js` (`worldMatrix` applies `node.constraints`, `worldStack` cycle guard),
`src\editor\scene\rig.js` (`solveIKChains(..., getIk)` strength blend), `src\editor\scene\rml.js`
(`CONSTRAINT_TAGS`, `emitConstraints`, IK `id` + bool keys), `src\editor\v2\store.js` (`setIK`,
`dropIkTracks`, `pruneRig`, `constraintTargetOk`, `sanitizeConstraint`, `addConstraint`,
`updateConstraint`, `removeConstraint`), `src\editor\v2\Inspector.jsx` (`ConstraintCard`,
`ConstraintsSection`, IK Strength + keyed Invert), `src\editor\v2\v2.css` (`.v2-con-*`),
`rea\tools\probe-constraints.mjs`, `rea\tests\constraints.test.mjs`, `rea\tools\constraint-doc.mjs`,
`rea\tools\constraint-oracle.mjs`, `rea\v2-tests\constraints.mjs`, `rea\run-regression.ps1`.

**What.** The six rigging constraints Rive has besides IK now work end to end - author them on any
non-clip layer in the Inspector, animate them, export them to RML, and the official Rive CLI 1.16.0 renders
the same pixels. IK `strength` is now applied (not just stored), and both `strength` and `invertDirection`
can be keyed on the IKConstraint.

- **Semantics pinned by a 162-case CLI probe** (`rea\tools\probe-constraints.mjs`, results
  `rea\captures\_probe-constraints\{results.json,out.log}`, 0 unexpected failures). Every case is a dot
  triple read back from the CLI screenshot as an affine frame `{x,y,rot,sx,sy}`. Sections: translation 24,
  translationSpaces 24, rotation 12, rotationSpaces 5, scale 12, transform 6, distance 13, followPath 42,
  followPathSpaces 5, ordering 14, ikStrength 5.
  - Constraints run after `parentWorld * local`, in array order; each reads the target's already-constrained
    world matrix; children follow a constrained parent; self/ancestor targets see the pre-constraint world.
  - Spaces: `sourceSpace=local` reads the target in its parent's frame, `destSpace=local` maps the result
    through the node's parent world, `minMaxSpace=local` clamps in the node's parent frame.
  - strength blends the result from the node's own world matrix (angles by shortest arc).
  - Rotation clamps use a half-turn-centred window (`center = min&&max ? (min+max)/2 : max ? max : min`,
    wrap into `(-PI, PI]` around it, clamp).
  - Transform `originX/originY` are inert for plain shapes/nodes (empty constraint bounds).
  - Follow path measures the target's paths in **world space** in CLI 1.16.0 (differs from rive-runtime
    `main`, which measures in the path's local space; the clone follows the CLI). `distance` is a percentage
    of the total, wrapped into [0,1) with non-zero integers mapping to the path end.
  - RML enum attributes accept names (`sourceSpaceValue="local"`, `minMaxSpaceValue="local"`,
    `modeValue="further"|"exact"`), rotation limits are radians, and a dangling `targetId` is a CLI build
    error (the exporter skips such constraints with a comment).
  - Hidden target = no-op. Missing target = no-op (translation still clamps its own position).
  - **IK strength** is a stateless per-bone blend from the authored/keyed FK local rotation toward the
    solved angle by shortest arc (`from + wrap(to-from)*strength`); strength 0 = pure FK. The C++
    `holdsOurSolve` creep is neutralised by the runtime rebuilding bone transforms each frame.
- **Runtime / model.** `constrainWorld(constraint, world, local, overrides, env)` for all six types +
  `applyConstraints`; constraints are animatable objects (`forEachObject` emits kind `'constraint'`), with
  `animatableProps('constraint')`: strength everywhere, originX/Y (transform), distance (distance,
  followPath), orient (followPath). IKConstraint is an animatable object too: `bone.ik = { id, name,
  targetId, parentBoneCount, invertDirection, strength }`, `animatableProps('ik') = ['strength',
  'invertDirection']`.
- **RML.** `<TranslationConstraint>` ... `<FollowPathConstraint>` are emitted as children of the
  constrained component (and inside bones); `<IKConstraint ... id="0:N"/>` carries an id registered in
  `idMap`/`kindOf` `'ik'` so tracks keyed on it export as `<KeyedObject>` with `KeyFrameDouble` strength
  and `KeyFrameBool` invertDirection.
- **Oracle** (`node rea\tools\constraint-oracle.mjs --diff`, report `rea\oracle\con-report.json`, images
  `rea\oracle\con-{basic,follow,ik}\{cli,clone,diff}-fNNN.png`, docs `rea\oracle\con-*.json`): 29 captures,
  0 CLI errors, **average mean diff 0.041/255** - basic 9 frames 0.031-0.044, follow 11 frames 0.053-0.057,
  ik 9 frames 0.020-0.031; every capture <= 0.09% of pixels over 24/255. `con-ik` keys strength and
  invertDirection on the IKConstraint and was accepted by the CLI.
- **Editor UI.** Inspector -> Constraints section (all non-clip nodes): six add buttons
  (`[data-sm="add-constraint-<type>"]`) and a card per constraint with name, type badge, delete, Target
  select and per-type fields; refreshable keyable props carry timeline diamonds. All edits go through
  sanitising store actions; removing a constraint removes its keyed tracks. Bone "Bone & IK" gains a
  Strength field (`#ik-strength`) and a keyed Invert row.
- **UI test** `rea\v2-tests\constraints.mjs` (116 checks, real mouse/keyboard): draws ellipse + rect, adds
  and targets every constraint type, asserts world transforms via the scene module and stage pixels (with
  the selection cleared so no overlay tints pixels), keys the target X and the constraint Strength in
  Animate mode (a single strength key holds its value on every frame), checks RML, deletes cards and checks
  cleanup, compiles the editor-built snapshot with the CLI (0 errors; clone vs CLI at frame 15 mean 0.008,
  CLI capture shows the follower at the blended position). Session 2 drives IK strength 1 -> 0 -> 1 and
  keyed strength 1 -> 0.5 / invert false -> true on the rig document: skinned arm centroid moves 63 px
  between strength 1 and 0, keyed 0.5 equals an authored 0.5 solve, RML keys both props on the IKConstraint.
- **Regression** (`rea\run-regression.ps1`, new; logs `rea\captures\_reg-*.log`, summary
  `rea\captures\_regression-summary.txt`): pure constraints 66, rig 19, scene-core 54, statemachine 35,
  agent 13, oracle-check 19; oracles sm 70 captures avg 0.013, constraints 29 captures avg 0.041; UI
  ui-smoke 23, pen-vertex 29, statemachine 64, converters 22, rig 54, agent 109, kiko 19, bgbind 71,
  constraints 116 - **all pass**. `rea\static-serve.mjs` now sends `access-control-allow-origin: *` so UI
  tests can import the scene module from the app page.
- **Still open:** constraint binds (B-flagged props), `exact` distance mode in the Inspector select,
  `originX/Y` only meaningful with constraint bounds, no stage gizmo linking a constraint to its target,
  negative parent scale IK mirroring; older gaps (vertex-keyframe UI, negative vertex radius, RML importer,
  converter UI ease list for hold/cubicValue, blend-state AnimationReset, `.riv`/`.rev` need `rive login`).

### 2026-12-25 - Background-fill data binds: CLI-probed, runtime + RML + Data Binding UI + oracle `bg`, UI test `bgbind`

Full notes: `docs\rive-spec-notes\m3-statemachine.md` sections 1, 5, 8, 9, 10, 11. Key paths:
`src\editor\scene\constants.js` (`ARTBOARD_FILL_ID = '__artboardFill'`),
`src\editor\scene\document.js` (`artboard.binds`), `src\editor\scene\statemachine.js` (`bindValue`,
`bindOverrides` artboard pass), `src\editor\scene\renderer.js` (`artboardFill(doc, overrides)`),
`src\editor\scene-view.js` + `public\v2-machine-render.js` + `public\v2-render.js` (paint sites),
`src\editor\scene\rml.js` (`bindKey` 'artboardFill' + opened background `SolidColor`),
`src\editor\v2\store.js` (`forEachBind` artboard, `addArtboardBind`, `updateArtboardBind`,
`removeArtboardBind`), `src\editor\v2\SMSections.jsx` (`BindsSection` artboard + layer groups),
`rea\tools\probe-bgfill.mjs`, `rea\tools\sm-doc.mjs` (`buildBgDoc`), `rea\tools\sm-oracle.mjs`
(`SCENARIOS.bg`), `rea\tests\statemachine.test.mjs` (35th test), `rea\v2-tests\bgbind.mjs`.

**What.** A view model colour property can now drive the artboard background fill end to end: bind it in
State mode's Data Binding section, the bound colour overrides the authored `doc.artboard.fill` in the live
preview, the stage, the RML export and the official CLI, while the authored fill in the document is never
rewritten.

- **Model / runtime.** `doc.artboard.binds = [{ property: 'fill' | 'colorValue', vmId, propertyId,
  converterId? }]` (empty list from `createDocument`). The artboard is not a scene node, so the resolved
  value lands under a reserved override key `ARTBOARD_FILL_ID = '__artboardFill'` (always as
  `colorValue`), merged into `getOverrides()` like every other bind; dangling view model references are
  ignored. `artboardFill(doc, overrides)` is the single read path (bind wins, else authored fill, else
  `null`); the stage backdrop, the state harness, the plain harness and the editor's State preview all
  paint through it (the state harness now fills the background after the script runs so a bind set or
  changed mid-run is in effect). New runtime helper `bindValue(b)` shares lookup + converter with the
  object binds.
- **RML.** A bound background opens the line the CLI expects:
  `<Fill name="Background"><SolidColor colorValue="FF14161B" name="Color" id="…"><DataBindContext
  sourcePathIds="<vmId>-<propId>" propertyKey="37"/></SolidColor></Fill>`; an unbound background keeps
  the self-closing `<SolidColor … name="Color"/>` with no id. The block is also emitted when the authored
  fill is empty (colour falls back to `FF000000`).
- **CLI probe** (`rea\tools\probe-bgfill.mjs`, 8 cases, CLI-only, results
  `rea\captures\_probe-bgfill\results.json`, log `_probe-bgfill.log`): plain project → authored `14161b`;
  bound project with default instance value `#002244ff` → `002244ff` (the bind wins); `--data=bg=FF0000`
  → `ff0000ff`; `00FF00` → `00ff00ff`; `FF112233` → `112233ff` (8 hex = AARRGGBB); `--advance=2
  --data=bg=0000FF` → `0000ffff`; `--data=bg=FF0000 --advance=2 --data=bg=00FF00` → `00ff00ff`.
  Semi-transparent/transparent backgrounds are flattened over the CLI's own screenshot base
  `rgb(29,29,29)` (`80FF0000` → `8e0e0eff`, `00000000` → `1d1d1dff`), so the oracle compares opaque
  colours only. **CLI quirk found first:** a bound project *without* a default state machine compiles
  (212 bytes, 0 errors) and `--advance` still applies the default colour, but every `--data` is refused
  with `no view model is bound to this artboard` — so the probe and oracle documents carry a trivial
  Entry → Idle machine (documented in section 5 and the README/probe header).
- **Oracle.** `sm-doc.mjs` `buildBgDoc()` (200×120 `#14161b`, white 20×20 dot at (90,50), VM `Bg` colour
  `bg` default `#002244ff`, `artboard.binds`, Idle + Entry→Idle) → `rea\oracle\sm-bg.json` + `sm-bg`
  (1590 bytes). `sm-oracle.mjs` scenario `bg`: default, red, green, argb, midrun, twice (6 captures) —
  **6/6 pixel-identical, mean 0.000** (log `rea\captures\_bg-oracle.log`). Full oracle after the change:
  **70/70 captures, CLI exit 0 everywhere, 0 errors, average mean 0.013** (conv 7, mix 13, mixanim 22 and
  bg 6 all 0.000; button 0.035, blend 0.033, toggle 0.079, joy 0.033 as before), log
  `rea\captures\_sm-oracle.log`.
- **UI.** Store: `forEachBind` visits `artboard.binds` first; `addArtboardBind()` reuses a view model with
  a colour property or creates `ViewModel` + colour property `Color` (default instance value `#ffffffff`)
  and binds the artboard to it when unset, never duplicating the `fill` bind; `updateArtboardBind`,
  `removeArtboardBind`. `BindsSection` (`[data-sm="sec-binds"]`) now always renders an "Artboard
  background fill" group (`[data-sm="bg-bind-row"]`, `#bg-bind-vm`, `[data-sm="del-bg-bind"]`, add button
  `[data-sm="add-bg-bind"]` whose label switches between "+ Bind background fill" and "+ Bind background
  fill (adds a Color property)") above the "Selected layer" group; the badge counts both; the section
  opens by default when a layer is selected or a background bind exists. `Btn`/`Del` expose their id as
  `data-sm`, not `id` (selector lesson for UI tests).
- **UI test** `rea\v2-tests\bgbind.mjs` (needs build + `ensure-servers.ps1`; **71 checks, exit 0**, log
  `rea\captures\_ui-bgbind.log`, screenshots `rea\captures\v2-bgbind\01-unbound` … `06-exported`). Starts
  from `BUILDERS.bg()` with the bind and VM stripped; real clicks/typing through the section and the
  preview colour control; checks document state, `__v2.overrides()['__artboardFill']` and **real stage
  pixels** (viewport screenshot decoded and sampled at artboard points mapped with `artToPage` and the
  live view transform): authored rgb(20,22,27) → white after binding → rgb(51,102,255) after typing
  `#3366ffff` → authored again after `[data-sm="del-bg-bind"]` → white after re-binding (same VM/prop
  reused) → blue again. Layer group renders alongside when the dot is selected. Export written to
  `rea\oracle\bg-ui-doc.json` + `rea\oracle\bg-ui-doc\` (matches `__v2.exportRML()`, exactly one
  `DataBindContext`, `propertyKey="37"` on the opened `FF14161B` background, instance default
  `FFFFFFFF`); official CLI: 257 bytes 0 errors, background white without `--data`, rgb(255,51,102) with
  `--data=Color=FF3366` (dot stays white), rgb(0,255,0) after `--advance=2 --data=Color=00FF00
  --advance=2`; `v2-bgbind: console=0 pageErrors=0 reqFail=0`.
- **Tests after the change.** `statemachine.test.mjs` **35 passed** (new background-bind test: empty
  `binds` on `createDocument`, `artboardFill` fallbacks, bind wins under `ARTBOARD_FILL_ID`, `fill` and
  `colorValue` spellings, instance switch, dangling ref ignored, authored fill never rewritten, bound RML
  block, unchanged unbound line, empty authored fill + bind still exports). Build exit 0
  (`rea\captures\_build.log`). Pure suites: scene-core 54, rig 19, statemachine 35, agent 13,
  oracle-check 19 — all exit 0. UI regression (servers re-ensured, logs `rea\captures\_ui-<name>.log`,
  all exit 0, console/page/request errors 0 everywhere): ui-smoke 23 ok, pen-vertex 29 ok, statemachine
  64 ok, converters 22 ok, rig 54 ok, agent 109 ok, kiko 19 ok, bgbind 71 ok.
- **Docs.** `m3-statemachine.md` (sections 1, 5, 8 table, 9 oracle table + `bg` row + bgbind UI-test
  paragraph, 10 DOM hooks, 11 gaps), `SCENE-MODEL.md` (artboard `binds`, M3 paragraph, module table, test
  and oracle bullets, bgbind bullet), `README.md` (M3 row, State-machines bullets, tests table, oracle
  captures paragraph, disclosures), `RESEARCH-PAPER.md` (abstract/M3, feature list, 4.2 table, new 4.6,
  section 7 partial areas, section 8 commands).

**Honest gaps left in this area**

- The background-bind editor row has no converter select (runtime and exporter accept `converterId` on
  `artboard.binds`; CLI behaviour of a converter on the background was not probed).
- Semi-transparent / transparent bound background colours are not compared with the CLI (CLI flattens
  over its own screenshot base); only opaque colours are oracle-verified.
- Remaining gaps after this work: rigging constraints (Translation / Rotation / Scale / Transform /
  Distance / FollowPath) with CLI probing; vertex-keyframe UI; negative vertex radius; RML importer; the
  converter UI ease list could also offer hold / cubicValue; blend-state `AnimationReset` semantics for
  `reset="true"` (unprobed).

### 2026-12-25 - Transition mixing, exit time and re-entry measured against the CLI (held pose, base-aware mix, restart-on-entry, event cap)

Full notes: `docs\rive-spec-notes\m3-statemachine.md` sections 3, 6, 9, 11 (rewritten parts). Code:
`src\editor\scene\statemachine.js` (`mixPoses` base-aware 4-arg mode, `subtractPose`,
`DEFAULT_MAX_EVENTS`, `pushEvent`, per-layer `held` / `restProp` / `commitHeld` / `finishMix`,
`runTransitions(layerRt, exitPass)`, `step`, `createRt`, `getState`). Probes:
`rea\tools\probe-mix.mjs` (kept), `rea\tools\probe-mix-exit.mjs` and `rea\tools\probe-reset.mjs` (new,
CLI-only). Oracle: `rea\tools\sm-doc.mjs` (`mixDotDoc`, `buildMixDoc`, `buildMixAnimDoc`) and
`rea\tools\sm-oracle.mjs` (`mix` 13 cases, `mixanim` 22 cases).

**Why:** the `mix` and `mixanim` oracle scenarios (added in the previous session) differed from the CLI on
most frames. The old runtime invented three rules: one-sided transition properties snapped at t = 0.5,
exit times were examined at the start of the next frame, and `reset=false` resumed a state's old time.
All three were wrong.

**Probe first** (one-dot project, centroid read-back, the official CLI 1.16.0):

- `probe-mix.mjs` - 77 cases, scenes `hold` (A animates only x = 300, B only y = 60, 200 ms linear both
  ways) and `anim` (A ramps x 60 -> 300 over 60 frames, B holds y = 60). Rules: both sides -> lerp;
  outgoing-only -> keeps following the outgoing clip during the mix, then freezes; incoming-only ->
  blends from the layer's value before the transition (held value if any) else the document rest;
  neither -> keeps the layer value. A20 -> B: x = 148, 156, 168, 180, 192 on frames 1, 3, 6, 9, 12 and
  192 on frames 13, 18, 30, 50. Reverse from the held state: x stays 300, y stays 60.
- `probe-mix-exit.mjs` - mixes 150/180/200/240 ms with exit 0/100 ms, `--advance=20 --data=go=1
  --advance=m`. Mixes complete by naive float accumulation (`elapsed += 1000/60`): 150 ms on frame 9,
  180 on 11, 200 on 13 (`12 x 1000/60 = 199.99999999999997`), 240 on 15. On the completing frame the
  outgoing clip is **not** advanced (200 ms / start frame 21 -> held x = 192 = frame 33; 150 -> frame 29;
  180 -> frame 31; 240 -> frame 35). The incoming state's exit-time transition fires in that same frame
  (visible at elapsed 0) and the target runs from the next frame (200 ms: frame 13 x = 192 / 60,
  frame 14 x = 181.33 / 60 ... frame 25 x = 108 / 60, frame 26 x = 112 / 60, frame 27 x = 116 / 60).
  `held` = `mergeOverrides(base, oldPoseFinal)` minus the incoming state's animated props.
- `probe-reset.mjs` - A holds y = 10, B ramps x 100 -> 220 (1 px/frame), C holds y = 30; Entry -> A,
  A -> B (0 ms), B -> C on exit time 300 ms (0 ms), C -> B when a **view-model** bool `back` is true (the
  CLI refuses `--data` on state-machine inputs). Same-step (`--data=back=1 --advance=N`) and delayed
  (`--advance=40 --data=back=1 --advance=N`) sequences with `reset` absent and `reset="true"`:
  - an exit-time transition fires on the frame the source clip's time **reaches** the exit time
    (N = 18 already in C: y = 30 with B's last x = 118); the target starts at time 0 that frame, gets no
    `dt` until the next frame, and zero-duration chains from it resolve in the same frame (same-frame
    bounce B -> C -> B leaves B at frame 0: x = 100, y = 30, then 101, 102 ...);
  - a re-entered animation state always restarts at frame 0: delayed x = 100 + N for both `reset` absent
    and `reset="true"`. `rive docs state-machines` says `reset="true"` restarts "rather than resuming" -
    not observable on CLI 1.16.0 -> recorded as a documented discrepancy; `reset` is kept in the model and
    RML for round-trip only. The Rive runtime source (`blend_state_1d_instance.cpp`) indicates
    `LayerStateFlags::Reset` is `AnimationReset` seeding for blend states, not clip time.

**Runtime changes** (`statemachine.js`):

- `mixPoses(a, b, t, base, restOf)` base-aware mode (outgoing-only keeps the outgoing pose, incoming-only
  blends from `base` or `restOf`, neither keeps `base`, both lerp); the 3-arg form keeps the legacy snap
  for old callers/tests. `subtractPose(pose, animated)`; `DEFAULT_MAX_EVENTS = 1000`; `opts.maxEvents`
  (0 = uncapped) with `pushEvent` dropping the oldest entries; `getState()` returns `maxEvents` and per
  layer `{ ..., mixing: { transitionId, elapsed, duration, base } | null, held }`.
- Per-layer `held` pose (cleared by `reset()`), `restProp(id, prop)` (document rest value), `commitHeld`,
  `finishMix`; `fireTransition` captures `prePose = layerPose(layerRt)` before switching and stores
  `base: clonePose(prePose)` on the mix, commits held for exit / zero-duration targets; `layerPose`
  overlays `held` under the active state pose and mixes base-aware.
- `createRt` always starts clips at time 0 (the `saved` map and `saveRt` are gone).
- `step` reordered into three phases: (1) `runTransitions(layerRt, false)` start-of-frame condition
  transitions (8-hop chain guard); (2) advance the active state, the mix elapsed and - only while
  `elapsed < duration` - the outgoing clip, with `finishMix` called first on the completing frame; (3)
  `runTransitions(layerRt, true)` end-of-frame exit-time pass (first hop must have `enableExitTime`;
  chained zero-duration hops then resolve). No epsilon is needed: float accumulation decides.

**Tests**

- `rea\tests\statemachine.test.mjs`: 28 -> **34 passed, 0 failed**. Rewritten: exit-time test (fires at
  the end of the frame that reaches the exit time; target at time 0; ms and %), re-entry test
  (`reset` false/true both restart; same-frame bounce B -> C -> B), `fireEvent` test. Added: base-aware
  `mixPoses` + legacy 3-arg, `subtractPose`, CLI-probed hold-scene mixing (one-sided rules, held pose,
  reverse, `reset()`), CLI-probed anim-scene mixing frame by frame (12 mixing frames, completing-frame
  freeze at 192 with the exit-time transition firing in that frame, B -> A blend from the held 192,
  frame 25 x = 108, frame 26 x = 112 in A, frame 27 x = 116 in B at frame 1), zero-duration exit-time
  commits held, event cap (default 1000, custom 3 keeps the newest 3, 0 uncapped, `reset()` clears then
  re-fires the entry state's `atStart`, 1500 events trimmed to 1000). `oracle-check`: 19 passed.
- Pure suites after the changes: scene-core 54, rig 19, statemachine 34, agent 13, oracle-check 19.
- `npm run build` (log `rea\captures\_build.log`, exit 0) then the full oracle
  (`node rea\tools\sm-oracle.mjs`, log `rea\captures\_sm-oracle.log`, exit 0): **64/64 captures, CLI exit
  0 on every case, average mean 0.015** - button 0.021-0.045 (avg 0.035), blend 0.014-0.067 (avg 0.033),
  toggle 0.079-0.080 (avg 0.079), joy 0.028-0.042 (avg 0.033), conv 0.000 x 7, mix 0.000 x 13, mixanim
  0.000 x 22. The 29 earlier captures are unchanged. (`sm-report.json` only holds the scenarios of the
  last invocation; the full run restores all seven keys.)
- UI regression after the build (servers re-ensured before each, every log `rea\captures\_ui-<name>.log`,
  all exit 0): ui-smoke 23 ok, pen-vertex 29 ok, statemachine 64 ok, converters 22 ok, rig 54 ok (RML
  checks all true, ids resolve), agent 109 ok, kiko 19 ok (editor RML 62249 bytes, 29 shapes,
  2 animations); console/page/request errors 0 everywhere.
- Housekeeping: scratch scripts `_mix-debug.mjs` and `_mix-centroids.mjs` deleted; `_reset-probe.mjs`
  and `_mix-probe2.mjs` renamed to `probe-reset.mjs` and `probe-mix-exit.mjs` with documented headers;
  log `rea\captures\_probe-reset.log`; results in `rea\captures\_probe-{mix,mix-exit,reset}\results.json`.

**Honest gaps left in this area**

- Blend-state `AnimationReset` seeding (`reset="true"` on blend states) is unprobed and not modelled.
- `held` values live only in the runtime; they are never written back to the document or exported.
- `maxEvents` default (1000) is a clone choice, not a CLI-probed Rive constant.
- Remaining gaps after this work: rigging constraints (Translation / Rotation / Scale / Transform /
  Distance / FollowPath); vertex-keyframe UI; negative vertex radius; RML importer; the converter UI
  ease list could also offer hold / cubicValue. (Background-fill binds, listed here at the time, were
  done later the same day - see the entry above.)

### 2026-12-25 - Converters completed: CLI-probed semantics, Math converter, oracle `conv`, UI test

Full notes: `docs\rive-spec-notes\m3-statemachine.md` sections 5, 8, 9, 10, 11. Code:
`src\editor\scene\statemachine.js` (`applyConverter`, `RANGE_FLAGS`, `OPERATION_TYPES`),
`src\editor\scene\document.js` (`createConverter` defaults), `src\editor\scene\rml.js` (`emitConverter`),
`src\editor\v2\SMSections.jsx` (ConvertersSection), `sm-common.jsx` (`OPERATION_OPTIONS`), `store.js`.

**Why:** the converter runtime was the last place in M3 where behaviour was guessed instead of measured.
`operationValue` was unit-tested but neither exported nor offered in the UI; `modulo`/`reverse` were just
accepted in the schema; `cubicValue`/`hold` were not handled.

**Probe first** - `rea\tools\probe-converter.mjs [--only=range|range2|op|prec|interp]` builds a one-dot
project per converter, runs the official CLI 1.16.0 with `--data=mix=<v> --screenshot`, and computes the
dot centroid (output = cx + 0.5 px). Raw rows: `rea\captures\_probe-conv\results.json`. Findings (all now
implemented):

- **rangeMapper order:** clampLower -> clampUpper (input space) -> unit `u = (v - minIn) / span` ->
  `modulo` (only when `u < 0 || u > 1`: `u -= floor(u)`; 2 -> 0, -1 -> 0, -0.25 -> 0.75; exact 0 and 1 are
  never wrapped) -> `reverse` (`1 - u`) -> easing -> output. Modulo runs **before** reverse (modrev:
  2/3/-2/-3 -> 400, -0.5 -> 200, -0.25 -> 100, 0.25 -> 300). Clamp beats modulo. In 10..20: 25 and 5 -> 200.
- **hold:** any `u > 0` -> 1 (0.001..0.75 all land at max), 0 -> 0.
- **cubic:** eases inside 0..1 and is the **identity outside** (out 600..200 at v=1.25 -> y=1.25 for easeIn,
  easeInOut, asym (0.42,0.3,0.58,0.7) and a linear curve; -0.25 -> -0.25, -0.5 -> -0.5; 2 -> 2, off-artboard).
  easeIn (0.42,0,1,1) at 0.5 -> 0.3154; easeInOut at 0.25 -> 0.13.
- **elastic** (amplitude 1, period 0.4, easeOut only probed): 0.25 -> 1.125, 0.5 -> 1.0, 0.75 -> ~0.9967;
  identity outside 0..1 (1.25 -> 1.25, -0.25 -> -0.25, off-artboard).
- **cubicValue / scripted:** stay **linear** on a range mapper (a nested CubicValueInterpolator still
  renders linear). `interpolationType` alone with no nested interpolator child renders linear -> the
  exporter nests `<CubicEaseInterpolator>` / `<ElasticInterpolator>` only for cubic / elastic and emits no
  child for cubicValue / hold / linear.
- **operationValue, all 19 ops** (`a` = input, `b` = operationValue): booleans read as 0; divide by zero
  gives Infinity, which passes through (not 0); modulo is floor mod ((-0.6) mod 2 = 1.4); squareRoot;
  power; exp; log is **natural** (ln 20 = 2.996); cos/sin/tan radians; acos/asin/atan; **atangent2 =
  atan2(a, b)**; round is half away from zero (2.5 -> 3, -2.5 -> -3); floor; ceil; out-of-domain -> NaN
  passes through (not drawn).

**Done**
1. `applyConverter` rewritten per the probe; `negate`, `toNumber`, `toString` unchanged. New exports
   `RANGE_FLAGS = ['clampLower','clampUpper','modulo','reverse']` and `OPERATION_TYPES` (19).
2. `createConverter`: rangeMapper defaults `modulo: false, reverse: false`; new `operationValue` default
   `{ operationType: 'add', operationValue: 1 }`.
3. `rml.js` `emitConverter`: emits `modulo`/`reverse`, nested interpolator children for cubic/elastic,
   `<DataConverterOperationValue operationType operationValue>`; header comment updated.
4. Converters UI: type select gains "Math (value)"; range mapper gets Modulo + Reverse checkboxes and a
   separate Ease row; Math row has `#conv-op-type` (19 ops) + value field; new creator buttons
   `add-conv-math`, `add-conv-to-number`, `add-conv-to-string`; `addConverter` names per type.
5. Tests: `rea\tests\statemachine.test.mjs` expanded to **28 passed** (all converters, extrapolation, all
   19 ops, NaN/Infinity, RML export of flags/interpolators/operationValue). Oracle scenario `conv`
   (`rea\tools\sm-doc.mjs` `buildConvDoc`, `sm-oracle.mjs`): 10 range-mapper dots + 12 math-op dots, 7
   value cases; first run differed only on cubic extrapolation and modrev at v=2 (mean up to 0.23), both
   fixed -> **7/7 cases mean 0.000, average 0.000**.
6. Full regression after the change: pure tests scene-core 54, rig 19, statemachine 28, agent 13,
   oracle-check 19; `sm-oracle` all scenarios **29 captures, average 0.032** (button 0.021-0.045, blend
   0.014-0.067, toggle 0.079-0.080, joy 0.028-0.042, conv 0.000); UI tests ui-smoke 23, pen-vertex 29,
   statemachine 64, converters 22, rig 54, agent 109, kiko 19, `kiko-validate` 3421 checks all passed.
7. New UI test `rea\v2-tests\converters.mjs` (**22 checks, exit 0**): adds a state machine (the State
   inspector mounts View models/Converters only once a machine exists), creates Math (`atangent2`, 2,
   renamed "Angle"), switches type away and back, creates a range mapper and toggles clampLower / modulo /
   reverse, exports, asserts the RML against `window.__v2.exportRML()` and compiles it with the CLI
   (`8173 bytes, 0 errors, 0 warnings`). Artifacts: `rea\oracle\conv-ui-doc\`.

**Known limits (now listed in the m3 notes):** the ease select offers linear / cubic / elastic only (hold
and cubicValue are runtime/export-supported but not selectable); no decimals/round/trailingZeros fields
for toString in the UI; elastic verified only at amplitude 1, period 0.4, easeOut.

### 2026-12-25 - Windows desktop capture through Ultimate REA's `capture-desktop-application`

Driver: `rea\tools\rea-desktop-capture.mjs` (options `--exe --out --settle --hold --grace --maxDuration
--statePath --exclude --shot --shotMode --shots "delayMs:path:mode|..." --arg --rea`). It spawns
`node D:\REA\scripts\rea.mjs capture-desktop-application --executable <exe> --output <dir> ...`, reads the
progress JSON on stderr, sends `checkpoint <name>` on stdin when a window first opens, takes PNGs through
`rea\win-shot.ps1` (default mode `screen`, or `print`), then sends `stop`; writes `<out>.log` and
`<out>.summary.txt`. Five captures: `rea\captures\desktop-rive-01..05.*`.

**What the capture reported.** Host win32/x64. Executable
`C:\Program Files\WindowsApps\com.flutter.riveeditor_1.9.1325.7314_x64__g2vzrvmhnrrvc\Rive.exe`, detected
as MSIX `{kind:"msix", name:"com.flutter.riveeditor", version:"1.9.1325.7314", architecture:"x64"}`.
Window `{class:"FLUTTER_RUNNER_WIN32_WINDOW", titles:["Rive"], pid, first_seen_ms ≈ 940-1240}`. Each
session ends with `stop_requested`, `exit {code:1}`, `cleanup {verified:true}`, ~20-25 s.

**Lessons (now in the playbook R2b):**
- Capture 02's six "changes" were noise (`StartupProfileData-NonInteractive`, `freecode-desktop` GPU caches)
  -> exclude them with `--exclude`; compare only paths that matter.
- The capture predicts the MSIX state dir under the *cloned* host profile
  (`Home\AppData\Local\Packages\com.flutter.riveeditor_g2vzrvmhnrrvc`), which was never created. The real
  editor data lives in `C:\Users\DELL\AppData\Local\Packages\com.flutter.riveeditor_g2vzrvmhnrrvc\LocalCache\
  {Roaming\Rive Inc\Rive\shared_preferences.json, Local\Rive\sentry-native}`.
- Capture 03 (clean host profile) showed the editor's own error screen: "The Rive editor couldn't start.
  PathNotFoundException: Creation failed, path = '...\Home\AppData\Roaming\Rive Inc\Rive'". Pre-creating
  `Home\AppData\Roaming\Rive Inc\Rive` + `Home\AppData\Local\Rive\sentry-native` (`--statePath` etc.) got
  captures 04/05 to the dark "LOADING RIVE" screen (version string `0.9.1325`); still loading at 68 s
  (screenshots `05.t+20s.png`, `05.t+45s.png`, `05.t+68s.png`). The next screen per R1 is the login wall.
- `win-shot.ps1 -Mode print` is blank for Flutter; `-Mode screen` works. Its blank detector false-alarms
  on a flat dark UI (few distinct colours) -> treat exit code 4 as a warning when capturing dark screens.
- Package-identity launch is not available through Ultimate REA (`--executable` only; launching by AUMID
  via `explorer shell:AppsFolder\...` escapes process ownership) -> not pursued.
- All five captures were ingested into Ultimate REA with `node D:\REA\ultimate\cli.mjs stock ingest
  <capture.json>` (exit 0; evidence ids ev_57710a23..., ev_96b04a1b..., ev_05c5abec..., ev_5a328514...,
  ev_5bf9a715...; `document_truncated: true` on ingest).

**Status:** the editor is reachable and capturable on Windows through Ultimate REA, but the real prefs in
the host profile bring it to the login wall, and no account is available -> signed-in desktop UI capture
stays out of scope; the CLI 1.16.0 remains the oracle for rendering and the signed-out screenshot as
evidence of the loading screen.

### 2026-12-25 - M5: Motion Agent (local, deterministic), Examples popover, landing demo URLs

Full notes: `docs\SCENE-MODEL.md` (M5 section). Code: `src\editor\scene\agent.js` (pure engine),
`store.agentApply`, `src\editor\v2\AgentPanel.jsx`, `EditorV2.jsx` (Agent toggle, Examples popover,
`?agent=1`, `?demo=1`), `public\v2-kiko-example.json`.

**What it is (honest):** a local motion designer. The prompt is matched against keyword lists with
whole-word matching; the chosen preset (float, pulse, breathe, sway, spin, bounce, shake, fade, wave)
writes **real keyframes** (x / y / rotation / scaleX / scaleY / opacity) relative to each target's rest
pose, in the same track/key format the Timeline, runtime and RML exporter use. No neural network, no
external AI service, nothing leaves the browser; the drawer footer says so. Pacing words adjust the
result deterministically (slow x1.6 s / x0.8 intensity, fast x0.6 s, big x1.3, subtle x0.7, loop/once).

**Done**
1. `agent.js`: `pickAgentPreset`, `planAgentMotion` (duration clamped 0.25-8 s, intensity 0.2-2.5,
   fps 60, targets = nodes, bones/unknown ids skipped, zero-motion tracks dropped), `agentDefaultTargets`
   (roots minus backdrop-sized layers: w and h >= 85 % of the artboard, or either >= 92 %; falls back to
   all roots), `restOf`. Cyclic patterns are shifted per target (stagger), cut at frame 0 with a sampled
   key and closed at the duration so every loop is seamless; one-shot presets (`fade`) stay oneShot.
2. `store.agentApply(plan, { mode })`: `new` creates a uniquely named animation, `current` overwrites
   the active animation's tracks for the plan's layers and sets duration/fps/loop; one undo step.
3. `AgentPanel.jsx`: prompt + quick chips, preset grid, intensity and duration sliders, target list,
   new/current destination, live plan summary + notes, Generate, result card (Play, Undo; hides when
   its animation is undone elsewhere).
4. Examples popover in the top bar (Kiko the Fox = the M4 UI-authored doc, Blank starter). `?agent=1`
   opens the drawer, `?demo=1` loads Kiko into Animate mode on Idle and pre-fills the prompt `float`;
   the landing page CTAs are honoured again.
5. Tests: `rea\tests\agent.test.mjs` 13/13; `rea\v2-tests\agent.mjs` **109 checks, 0 failed**, exit 0
   (`rea\captures\_t-agent-ui.log`): real typing/drag/slider keys, Bounce (84 frames, 6 tracks) and
   Fade-into-current (8 tracks, 72 frames), undo/redo through the top bar and the result card, Kiko
   example, demo URL, Float on Kiko (8 layers, 32 tracks, 140 keys), Head lifts at frame 75.
   CLI oracle: agent-authored Bounce exported to RML, CLI build **738 bytes, 0 errors, 0 warnings**,
   clone vs CLI mean **0.015-0.016/255** on 6 frames, CLI f0 vs f25 mean 17.3 (bbox 280 px wide),
   loop seam 0.0000; Kiko + Float passes `rive --verify` (0 errors, 0 warnings).

**Known limits:** prompt understanding is keyword matching only (an unmatched prompt falls back to the
selected preset and the notes say so); presets animate layer transforms, not path vertices or bones;
`?demo=1` pre-fills the prompt rather than auto-generating.

### 2026-12-25 - M4: Kiko rebuilt through the editor's own tools, validated, interop

Full notes: `docs\rive-spec-notes\m4-authoring-interop.md` (process, CLI facts, results, timings).

**Done**
1. **Fresh full authoring run** (`node rea\v2-tests\kiko-author.mjs`, real mouse/keyboard, auto-key):
   13/13 phases in **610.4 s**, `FULL-RUN-EXIT=0`, console=0 / pageErrors=0 / reqFail=0
   (`rea\captures\_kiko-author-full.log`). Export: `rea\oracle\kiko-ui-doc\kiko.json` (117119 bytes) +
   `scene.rml` (64600 chars); official CLI build **8586 bytes, 0 errors, 0 warnings** (also with
   `--data=wave=1`). Rest pose in the doc verified (Head 400/318 rot 0, Tail 480/648 rot -0.08,
   Bubble 4 92/498, Bubble 5 232/96, ArmR 496/486 rot -0.3).
2. **Validator** (`rea\v2-tests\kiko-validate.mjs`): **3421 checks, 0 failed** (`totalChecks` 3421, ok
   true; `rea\oracle\kiko-ui-doc\validate\report.json`): structure 3376 (hierarchy 253, artboard 5,
   rest transforms 280, posed transforms 623, pen geometry 349, parametric 79, paints 471, skin 81,
   animations 1202 over 46 tracks / 197 keys, state machine 33) + 45 pixel checks. Fixed a stale
   `restFromKeys` reference in the report line (`animatedRest`).
3. **Pixels**: CLI(UI) vs CLI(generator) Idle mean 0.0003-0.0005, 0 pixels > 24; Wave switch mean
   0.0694-0.0783, <= 0.0583 % pixels > 24; clone vs CLI Idle mean 0.3914-0.4018, Wave 0.4266-0.4365,
   5.5-13.7 % of the CLI's Idle-vs-Wave difference (limits 0.6 / 0.25).
4. **Generator oracle refreshed** (`rea\tools\refresh-kiko-oracle.mjs`; clone URL fixed to
   `/public/v2-kiko.json`): 12 frames, clone vs CLI mean 0.3919-0.4025.
5. **Examples / demo**: `public\v2-kiko-example.json` = the UI-authored doc (with `stateMachines` and
   the `Kiko VM` view model) is what the editor's Examples menu and `?demo=1` load; `public\v2-kiko.json`
   stays the generator doc used by the oracle tools.

**Not done (blocked / by design):** `.riv` publish and `.rev` export need `rive login` (not logged in;
never ask for credentials); `--verify` is the offline compile proof. RML is export-only (no importer).

### 2026-12-25 - M3: state machines, blend states, view models, listeners, joysticks, data binding (runtime + RML + State-mode UI, CLI-validated)

Full spec notes: `docs\rive-spec-notes\m3-statemachine.md`. Build log for the reusable method:
`docs\ULTIMATE-REA-PLAYBOOK.md`.

**Done**
1. **Runtime** (`src\editor\scene\statemachine.js`, new module): `createMachineRuntime(doc, opts)` with
   `start/reset/step/getOverrides/getState/setInput/fireInput/vmGet/vmSet/vmFire/vmSetInstance/dispatch/
   pointer/fireListeners/joystickOverrides/bindOverrides`. Transitions are evaluated at the **start** of a
   frame (new state + mix get that frame's dt; zero-duration chains resolve up to 8 hops); mixing lock with
   `enableEarlyExit`; duration/exit-time ms or percentage; `pauseOnExit`; `reset`; easings via `easing.js`;
   `randomWeight`/`random` with a seeded RNG. States: `animation`, `blend1d`, `blendDirect`. Conditions on
   bool/number/trigger inputs and view-model properties (all six ops, converters). Layers merge poses in
   order. Listener actions: `vmSet` (`inputValue` pointerX/Y/DeltaX/DeltaY), `vmToggle`, `vmFire`,
   `inputSet`, `inputNumber`, `inputFire`, `alignTarget`, `fireEvent`. State/transition
   `fireEvent` actions with `occurs: atStart|atEnd`. Joysticks, binds, converters (`negate`,
   `rangeMapper`, `toNumber`, `toString`, `operationValue`).
2. **Blend states - SOLVED against the CLI.** Rive does not normalise or pairwise-interpolate blend
   weights: each mix applies directly in animation order, `P <- P(1-w) + V*w`, raw 0..1 weights. For a 1D
   pair from `1-t` to `t` the fixed point is `t / (t + (1-t)^2)` (0.667 at t=0.5), not 0.5. Runtime uses
   the closed-form `sequentialPose(entries)` for `blend1d` and `blendDirect` (`mixValue/100`, clamped);
   `BlendAnimation1D` entries export sorted ascending by value; exact match takes `from = idx-1, to = idx`.
3. **Exporter** (`src\editor\scene\rml.js`): all M3 shapes listed in the m3 notes section 8 - inputs,
   layers, states, blend states, transitions + conditions, view-model conditions, listeners + actions,
   `StateMachineFireEvent`, `Event` **inside `<Artboard>`**, ViewModels/properties/instances, converters,
   Joysticks, `DataBindContext` binds. CLI-traps found: a root-level `<Event>` fails to compile
   ("targets a Event that is not exported"); a `DataBindContext` on a `<Joystick>` must use joystick keys
   (x 299, y 300, posX 303, posY 304, width 305, height 306) - key 13 crashes the CLI with `0xC0000005`.
4. **State-mode UI** (`src\editor\v2\{StatePanel,SMInspector,SMStateEditors,SMSections,sm-common}.jsx`,
   store, stage, `v2.css`): empty-state "Add state machine"; machine bar with machine select / layers;
   SVG state graph (drag nodes, pan/zoom, connect mode via button + target click, transition edges);
   Preview column (Play/Pause, Reset, clock, live state, inputs, view-model controls, events log); inspector
   for machine header, inputs, events, view models (+ properties, instances), converters (range mapper,
   negate), listeners (+ actions, target picker incl. "Artboard"), joysticks, data binds; state and
   transition editors (animation picker, durations, conditions). Stage pointer events drive the live
   runtime in State mode.
5. **Tests**: `rea\tests\statemachine.test.mjs` **27 passed, 0 failed** (also scene-core 53, rig 19).
   `rea\tools\sm-oracle.mjs`: 22 CLI captures over `button` (6), `blend` (7), `toggle` (4), `joy` (5) -
   all CLI exit 0 (`built (756-922 bytes, 0 errors, 0 warnings)`), clone-vs-CLI mean per case 0.01-0.08,
   **average 0.042**. `rea\v2-tests\statemachine.mjs` (real mouse/keyboard): builds a machine + VM +
   three inputs + two animation states + 3 transitions + Artboard click listener + "Clap" event through
   the UI, plays the preview, exports RML, runs the CLI on the UI-authored file:
   `built (8319 bytes, ~50-100 ms, 0 errors, 0 warnings)` for Idle and with `--data=wave=1` (CLI prints
   `data: wave = 1`); CLI Idle vs Wave mean 2.994; clone vs CLI mean **0.397 (Idle)** / **0.422 (Wave)**
   = 13% / 14% of the CLI's own Idle-vs-Wave difference; `console=0 pageErrors=0 reqFail=0`; exit 0
   (log + 11 screenshots in `rea\captures\v2-statemachine\`).

**Findings / fixes this session**
- **View-model data, not inputs.** Official docs: "Drive it with view model data, not state machine
  inputs"; `--data=<prop>=value` addresses the artboard-bound view model instance by name.
  `ListenerNumberChange` writes the *deprecated* inputs. The clone supports inputs for compatibility but
  the UI, tests and oracle lead with view models.
- **Point-path straight-vertex rounding (CLI-verified).** The last residual in clone-vs-CLI Kiko frames
  was the ear tips (7-8 px taller in the clone): Rive rounds `StraightVertex` with `radius > 0` via
  `Path::computeIdealControlPointDistance` / `Path::buildPath` (`rive-runtime` `src/shapes/path.cpp`):
  enter at `pos + toPrev*rr`, exit at `pos + toNext*rr`, handles `rr - ideal`,
  `rr = min(|toPrev|/2, |toNext|/2, radius)`, `ideal = min(rr, (4/3)*tan(pi/(2*(2*pi/angle)))*rr*
  (angle < pi/2 ? 1 + cos(angle) : 2 - sin(angle)))`; closed paths round every vertex, open paths only
  interior ones. Implemented in `geometry.js` (`cornerControlDistance` + `pointsContours`); ear tips now
  align exactly. Negative radius (inward rounding) not implemented.
- **Artboard-level listener semantics (clone extension, documented).** A listener with no target or
  `"artboard"` fires anywhere on the artboard, including empty space (`nodeId: null`), with click = press
  and release on the same target and `leave` cancelling a pending press. rive-runtime main only attaches
  untargeted pointer listeners to text style runs (no hit area otherwise), so this wildcard is deliberate
  clone behaviour backing the UI's "Artboard" target - labelled as such in the spec notes.
- **UI layout bug (root cause of "Clap count 0 -> 0").** The State inspector outgrew `.v2-right`;
  Playwright's scroll-into-view scrolled the fixed `.v2-app` (hidden overflow is still programmatically
  scrollable), shifting the whole app ~320 px so the stage click missed. Fixed: `.sm-insp` is its own
  scroll area (`overflow-y: auto; flex: 1 1 auto; min-height: 0`) with sticky `.sm-insp-head`;
  `.v2-app { overflow: hidden; overflow: clip; }`. Lesson: tall panels scroll inside themselves.
- Test thresholds: the v2 statemachine test asserts clone-vs-CLI `mean < 0.6` AND `< 25%` of the CLI's
  Idle-vs-Wave mean, because the remaining difference is Canvas2D vs Rive rasterisation along edges.
- `public\v2-machine-render.html` got `<link rel="icon" href="data:,">` to stop the favicon 404 noise
  that made PowerShell report the passing UI test as "Exit code: 1" (node stderr).
- Regression after the geometry/pointer/CSS changes: `rea\v2-tests\{ui-smoke,kiko,rig}.mjs` all exit 0
  with `console=0 pageErrors=0 reqFail=0`.

**Honest gaps (M3)**
- Not modelled: global/nested view models, lists, enums, stateful components, multi-input
  `StateMachineListener`, gamepad/keyboard/focus/semantic listeners, `TransitionPropertyArtboardComparator`,
  scripted conditions/converters, `operationValue` export/UI (since done), alignTarget parent
  scale, CLI explicit `down@/move@/up@` alignTarget gestures, negative vertex radius, polygon/star
  `cornerRadius` via simple KAPPA rather than `computeIdealControlPointDistance`. (Background-fill binds
  were listed here at the time and are done since - see the top of the log.)
- `events` array uncapped (plan: ~240); RML export still writes a default StateMachine when
  `stateMachines` is empty; `mixPoses` at t=0.5 keeps one-sided properties; legacy singular
  `stateMachine` still read by the legacy player; `README.md` + `RESEARCH-PAPER.md` still describe the
  old clone (update at M5); blend-entry / joystick-flag editing UI is minimal.

**Reproduce**
- `npm run build`; `powershell -NoProfile -File rea\ensure-servers.ps1`;
  `node rea\tests\statemachine.test.mjs`; `node rea\tools\sm-oracle.mjs`;
  `node rea\v2-tests\statemachine.mjs` (log: `rea\captures\v2-statemachine\run.log`).

**Next: M4** - rebuild Kiko through the editor's own tools (Hierarchy / Inspector / bone tool / bind skin /
Animate / Timeline / State mode), export, validate with the official CLI, and add `.riv` / `.rev` interop
via `~\.rive\bin\rive.exe`; then M5 UX simplification + AI layer + README / RESEARCH-PAPER refresh.

### 2026-12-24 - M2: rigging (bones, IK, skins) in core + RML + v2 editor UI; Kiko the Fox rigged and CLI-validated

**Done**
1. **Rig core** (`src\editor\scene\rig.js`, new module): `packWeights`/`unpackWeights` (4 slots, `tendonIndex+1`,
   values sum to exactly 255, 513/32640 for a half/half split), `matToAttrs`/`matFromAttrs` (Mat2D: x unit
   vector = `(xx, xy)`), `solveIKChains` (two-bone solve with `parentBoneCount>=1`: law of cosines, reach
   clamp, middle joint clockwise side unless `invertDirection`, 3 refinement rounds for parented targets,
   constraint on the child bone; `parentBoneCount==0` = one-bone look-at), `weightMatrix`,
   `skinnedPathWorldContours` (world = sum w * BoneWorld * inv(Tendon.bind) * Skin.bind * v; unweighted vertex
   holds Skin.bind*v; handle points use inWeights/outWeights), `autoWeightsForPath`
   (score = 1/(d+1)^2 to the bone segment, top `maxInfluences` default 2, drop < 2% of strongest, normalise),
   `bindSkin`/`unbindSkin`/`auditSkin`. IK is a render-time pose (`rc.ikRot`), never overwrites stored rotations.
   Tests: `node rea\tests\rig.test.mjs` -> **19 passed, 0 failed**.
2. **RML exporter extended** (`src\editor\scene\rml.js`): bones as `<RootBone x y length rotation>` /
   nested `<Bone length rotation>` (no x/y; bones under a non-bone parent become `<RootBone>` inside it),
   `<IKConstraint targetId parentBoneCount invertDirection [strength] name>` (targetId via forward-reference
   placeholder, resolved after the whole tree is emitted), `<Skin xx..ty name>` + `<Tendon boneId xx..ty name>`
   inside `<PointsPath>` (after the vertices), `<Weight values indices>` for straight vertices and
   `<CubicWeight values indices inIndices inValues outIndices outValues>` for cubic vertices.
3. **Renderer** (`src\editor\scene\renderer.js`): IK-aware render context (`rc.ikRot`), two-pass `drawShape`
   (normal contours + skinned contours), `shapeWorldContours` includes skinned contours, bone glyphs draw an
   IK marker when the bone is IK-driven, bone children are drawn, bone glyph hit-testing (base->tip segment,
   only while bones are shown), `hitTestAll` descends into bones. `timeline.js`: loop boundary at frame ==
   duration returns `d` (CLI-verified).
4. **Rig UI in the v2 editor** (`src\editor\v2\*`): bone tool, Hierarchy footer `add-child-bone`, Inspector
   "Bone & IK" (add child bone, IK target select over non-bone drawables, two-bone/look-at hint, Invert
   checkbox) and "Skin" (tendon / weighted-vertex counts, audit warnings, Unbind), multi-selection "Rig"
   section (`Shapes -> bones N -> M`, Bind skin, unbind), store actions `selectedBones`, `addChildBone`,
   `poseContext` (animate mode = current frame, else authored rest pose), `bindSkinSelected`,
   `unbindSkinSelected`, `setIK`, `pruneRig` (deleting a bone drops its tendons), child-bone aim drag on the
   stage.
5. **Real-input UI test** (`rea\v2-tests\rig.mjs`, 1700x1000, `/editor?fresh=1`, exit 0, console=0,
   pageErrors=0): bone tool drag -> root w=140; `add-child-bone` -> `Bone 2` parent=root, local x=parent.w,
   w=98; pen closed 6-vertex path; Shift-click rows -> multi "Bind skin" -> 2 tendons (`Bone` bound at
   tx 120 ty 200, `Bone 2` at tx 260 ty 200), all vertices weighted summing to 1, rest pose error 0; click
   child glyph on stage selects it; drag child glyph (310,200)->(260,262) -> rotation +90 deg, x pinned, root
   unchanged, root-weighted end stays put, far end swings 3x+ further; undo restores rotation 0 and artwork;
   ellipse target at (300,300); IK target select -> `ik {targetId, parentBoneCount: 1, invertDirection:
   false}`, stored rest rotation stays 0, solved root rotation 53.72 deg, tip reaches (300,300) exactly;
   `[data-rig="invert"]` -> elbow flips side; drag target to (225,335) -> tip follows exactly, solved root
   rotation 4.39 -> 17.16 deg, artwork follows; `exportRML()` (2808 bytes) has RootBone length 140, Bone
   length 98, `<IKConstraint targetId parentBoneCount="1" invertDirection="true">`, Skin, 2 Tendons, 6
   `<Weight>`, all refs resolve. Doc saved to `rea\oracle\rig-ui-doc.json`.
6. **Oracle validations against the official Rive CLI 1.16.0**:
   - `rea\oracle\rig-1` (`rea\tools\rig-doc.mjs`: IK arm with two-bone solve + skinned 16-vertex band + look-at
     `Aim` bone + skinned pointer): **1383 bytes, 0 errors, 0 warnings**; diff frames 0/15/30/45/60
     **mean 0.02-0.03/255, 0.03-0.05% >24**; `rive inspect --json` decodes bones, IK, skin, tendons, influences.
   - Editor-built rig (`rig-ui-doc.json` -> `rea\oracle\rig-ui`): **505 bytes, 0 errors, 0 warnings**; clone vs
     CLI **mean 0.04/255, 0.11% >24**.
   - **Rigged Kiko** (`rea\character-v2.mjs`): 3-bone tail chain `Tail 1` -> `Tail 2` -> `Tail 3` under the
     `Tail` group, skinned to the cubic `Tail shape` with auto weights; Idle now 28 tracks, Wave 18 tracks
     (bone-driven tail follow-through replaces the skinned shape's own rotation track). Exported with
     `--start=Idle` / `--start=Wave`: CLI **8101 bytes, 0 errors, 0 warnings**; `rive inspect --json` shows
     RootBone `Tail 1` (x 0, y 0, len 76, rot -0.56), Bones `Tail 2`/`Tail 3`, Skin tendons Tail 1/2/3 ->
     0:225/226/227, `CubicWeight` nodes with rig influences. Clone vs CLI: **Idle f0/30/60/90 mean 0.41,
     0.15% >24; Wave f0/40 mean 0.41, 0.16-0.17%**.
7. **Bugs fixed while testing**: (a) `finishPen(true)` popped the last drafted vertex on a closing click
   (the closing click adds no vertex) -> removed; (b) clicking one layer of a multi-selection without dragging
   now collapses the selection to it on release (`startMoveDrag(a0, additive, collapseId)`); (c) renderer
   drew no bone children and had no bone glyph hit-test -> added; (d) skinned pass was painted in artboard
   space, sliding the tail gradient (~16k px off) -> paint skinned contours back in the shape's local space
   (mean 1.21 -> 0.41). Also fixed earlier rig-test geometry that sat outside the chain's reach.
8. After all edits: `npm run build` OK; `scene-core` 53, `oracle-check` 19, `rig.test` 19 pass; UI tests
   `ui-smoke`, `kiko`, `rig` all exit 0 (console=0, pageErrors=0, reqFail=0). Spec note:
   `docs\rive-spec-notes\m2-rigging.md`.

**Reusable method (for Ultimate REA)** - "validate rigging against the Rive CLI oracle":
   `rive inspect <dir> --json` decodes exactly what the compiler understood: `RootBone`/`Bone` (x, y, length,
   rotation), `IKConstraint`, `Skin` + `Tendon boneId`, and `Weight`/`CubicWeight` as `rig.influences` (tendon
   1-based, weight = value/255) - compare those against what your editor meant before comparing pixels.
   The CLI preview plays the artboard's default state machine, so export with an explicit `--start=<anim>`
   (the Entry state's transition target) to pick the animation. IK facts: constraint must sit on a `Bone`
   (otherwise the whole file fails to import with an unnamed error); `parentBoneCount="1"` = two-bone solve
   with the elbow on the clockwise side unless `invertDirection="true"`; `"0"` = look-at; nested `Bone` has no
   x/y (it inherits the parent's tip). Skin facts: `indices` bytes are 1-based tendon indices (0 = identity
   slot), `values` bytes must sum to exactly 255; `Skin` and `Tendon` matrices are both in artboard space at
   bind time; Mat2D x unit vector is `(xx, xy)`. Skinned-path tricks confirmed only by pixel diff: a skinned
   path is painted with the shape's **current** world transform (shape-local coordinates), and a skinned
   shape ignores its own node transform for geometry (animate bones, not the skinned shape). Make oracle IK
   targets reachable (inside `L1 + L2` from the chain base) so the solve really bends; keep targets on an
   animated node to test look-at; diff several frames across the motion.

### 2026-12-24 - M1: v2 vector + animation core, v2 editor verified with real input, Kiko the Fox validated against the official CLI

**Done**
1. **v2 scene core** (`src\editor\scene\*.js`, 8 modules, pure ES modules usable from Node):
   geometry (rect/ellipse/triangle/polygon/star/points with 4 vertex kinds, trim, dash, trim+dash),
   paint (solid / linear / radial gradients, opacity, feather, fill rules, blend modes),
   renderer (`drawArtboard`, `buildRenderContext`, `nodeVal`, `shapeWorldContours`, `worldBounds`, `hitTest(All)`),
   timeline (keyframe sampling, cubic / cubicValue / elastic / hold, loop / pingPong / oneShot via `wrapTime`), document factories.
   Tests: `node rea\tests\scene-core.test.mjs` (53 checks), `node rea\tests\oracle-check.mjs` (19 checks vs real CLI screenshots).
2. **RML exporter** (`src\editor\scene\rml.js`): Artboard+Fill, shapes, Node groups, all geometry kinds, Fill/Stroke +
   Solid/Linear/Radial + stops, TrimPath, DashPath, Feather, keyed LinearAnimation (double/color/uint/bool keys with
   cubic/cubicValue/elastic/hold interpolators), StateMachine (Any/Exit/Entry -> first AnimationState + one per animation),
   `exportRML(doc, { startAnimation })` to pick which animation the Entry state plays.
   Oracle-verified with `rea\tools\export-rml.mjs test rea\oracle\export-1` + `rea\tools\rive.mjs` -> **0 errors, 0 warnings**,
   frames f00..f60 all animate correctly. New oracle facts: feathered Fill silently renders nothing without
   `fillRule="clockwise"` (exporter + Inspector now force it); paint order inside a shape is last-declared-on-top,
   sibling shapes first-declared-on-top; `<GroupEffect>`/`<TargetEffect>`/`<ClippingShape>` exist (not yet exported).
3. **v2 editor UI** (`src\editor\v2\*`, React + imperative stage controller): verified in headless Chrome with real
   mouse/keyboard via `rea\v2-drive.mjs` (playwright-core from the packaged rea-agents install).
   - `node rea\v2-tests\ui-smoke.mjs`: draw rect/ellipse/star/pen/text/bone by drag/click, stage select + drag-move,
     Inspector rotate/opacity/fill->linear gradient, Animate mode, Key transform (6 tracks), frame input seek, drag at
     frame 30 auto-keys x (`[[0,380],[30,300]]`), loop playback advances ~19 frames/300ms, pause, one-shot stops at 60,
     undo/redo round-trip. Exit 0, 0 console errors.
   - Bugs fixed: stage rAF loop returned after `advance()` and playback stalled; `advance()` now wraps with `S.wrapTime`;
     generic `.v2-input/.v2-select { width:100% }` overrode timeline header widths (scoped to `.v2-tl-head`);
     timeline frame-0 keys hidden under the label column (added 9px PAD); stage now re-fits when a different document
     loads (`store.docVersion` bumped only in `replaceDoc`, not on undo/redo).
4. **Real character — Kiko the Fox** (`rea\character-v2.mjs` -> `public\v2-kiko.json` + `dist\v2-kiko.json`):
   800x800 artboard, 29 shapes / 9 groups, two animations: `Idle` (120f loop, 27 tracks: breathing body, head sway,
   tail swing, elastic ear twitches, blink with scaleY squash, arm sway, feathered shadow, floating gradient bubbles)
   and `Wave` (90f oneShot, 16 tracks: arm pivots at the shoulder so it swings a real arc - elastic raise, 3 waves,
   happy eye squint, head tilt, body lean, tail wag, ear perk). Built with the scene-core factories; the same document
   opens in the editor.
5. **Editor + character UI test** (`rea\v2-tests\kiko.mjs`, exit 0): loads `?doc=/v2-kiko.json&fresh=1`, 38 layers listed,
   click-select Head in Hierarchy, Animate -> Wave, scrubs 20/40/64, plays 70->90 and stops, click-select Nose,
   `Key transform` adds 6 tracks with a key at frame 40, Inspector X edit updates the key in place (value 34, y stays 25),
   undo removes the tracks, `window.__v2.exportRML()` emits 29 shapes + Wave. Screenshots `rea\captures\v2-kiko\*.png`.
6. **Oracle validation of the character** (`rea\tools\compare-frames.mjs`, `rea\tools\render-doc.mjs` + `public\v2-render.html`):
   exported Kiko to `rea\oracle\kiko-idle` (Entry->Idle) and `rea\oracle\kiko-wave` (`--start=Wave`); official CLI built
   **7393 bytes, 0 errors, 0 warnings**; rendered frames Idle 0/12/30/60/72/90 and Wave 0/20/30/40/64/82 with both the CLI
   and the clone's own renderer; pixel diff: **mean 0.41/255, 0.15-0.16% of pixels differ by >24**, only hairline edge
   antialiasing in the diff maps. Gradients, feather, group opacity, elastic/cubic easing and nested transforms all agree.

**Reusable method (for Ultimate REA)** — "validate an animation editor against a vendor CLI oracle":
   build the same scene in your own format -> export the vendor's text format -> compile with the vendor CLI
   (check stderr for `built (... errors, warnings)`; exit code is 0 even on errors) -> screenshot at `--advance=N` frames ->
   render your own frames at the same frame numbers -> pixel-diff (mean abs + % pixels over threshold + bbox) -> inspect
   the diff image to tell systematic differences from antialiasing. Fresh oracle fact -> fix exporter + editor UI, re-run.

### 2026-12-24 - M0: target acquired, oracle on disk

**Done**
1. Downloaded + installed the real Rive Editor desktop app (production MSIX, 87.5 MB):
   `com.flutter.riveeditor 1.9.1325.7314` in `C:\Program Files\WindowsApps\com.flutter.riveeditor_1.9.1325.7314_x64__g2vzrvmhnrrvc`.
   - Bundle: 338 files / 202 MB. Notable: `rive_native.dll` (real runtime), `data\app.so` (editor UI, Dart
     AOT), `data\flutter_assets\assets\{trays\core.riv, animations\dragon_v2.riv}` (the editor's own
     example/tray files), `wamrc.exe`, `WinSparkle.dll`.
2. Launched it via its AUMID (`shell:AppsFolder\com.flutter.riveeditor_g2vzrvmhnrrvc!riveeditor`).
   Captured the window with the new `rea\win-shot.ps1` (PrintWindow + blank detector) to
   `rea\captures\desktop\rive-launch.png`: the real login screen (Google SSO / user / password).
   - **Blocker for deeper UI capture:** the editor requires a Rive account login. Not asked for in
     chat; the owner signs in on the visible window when logged-in UI driving is wanted.
3. Installed the official Rive CLI (`rive 1.16.0`, `~\.rive\bin\rive.exe`, 56 MB) from
   `https://releases.rive.app/cli/install.ps1` (script read first; SHA-256-verified tarball install).
   Offline knowledge it leaves: `~\.rive\versions\1.16.0\docs` (30 markdown docs), `...\samples`
   (29 runnable RML projects), plus `rive schema`, `rive create|inspect|--verify|--screenshot`.
4. Extracted the real capability map from the docs headings (see below) and compared it with the
   current clone (`src\editor`: Editor.jsx 1984 lines, model.js 744, player.js 342, render.js 259,
   Timeline.jsx 166, panels.jsx 256, editor.css 524 - about 4.3k lines total, canvas-2D renderer).
5. Wrote `docs\ULTIMATE-REA-PLAYBOOK.md` (recipes: acquire MSIX + CLI, capture Windows windows,
   oracle extraction, what to add to Ultimate REA).
6. Helper scripts added: `rea\win-shot.ps1` (window capture), reference kept in `reference\`.

**What the real Rive is (from its own docs, Dec 2026 CLI 1.16.0)**

| Area | Real Rive capabilities (doc heading sources) |
| --- | --- |
| Document | artboards, nested artboards, nodes/groups, ids and references, single file or split fragments; RML is editable text with stable ids |
| Transforms | shared transform props, origin, opacity multiply, draw order override, blend modes, clipping, hiding |
| Drawing | polygons, stars, **custom paths**, fills + strokes, dashes + trims, gradients, effects, 9-slice images, images, SVG import, models |
| Text | text, fonts, text styles, runs, layout, editable text fields, shaped text |
| Easing | interpolation, custom cubic ease curves, `cubicValue`, elastic, hold keys, 120 fps timelines, looping |
| Animation | timelines, keyed objects/properties (type-checked), loops, ping-pong, one-shot |
| State machines | layers, states, transitions, exit time, conditions, **view-model conditions**, inputs (deprecated), pointer / gamepad reactivity, drag, events, triggers, listeners |
| Blend states | per-animation blending, additive/other blend modes, **joysticks** |
| Data | view models, property types, bindings, nested + global VMs, per-instance data, componentProps, enums, custom properties, lists/repeat, `listIndex`, converters, easing a bound value |
| Rigging | constraints (IK, distance modes, follow path), **bones**, **skinning**, **image mesh generation**, weights, mesh craft rules, 3D (rigid object, head turn) |
| Assets | images, fonts, audio, shaders, blobs, PSD layers, hosted assets, library assets |
| GPU / scripting | GPU canvas, shaders, pipelines, stencil tests; **Luau** and **AnimaScript** runtimes, threads, AOT |
| Layout | flex/grid/stack, layout participants, scrolling, screens/panels/HUDs, focus, keyboard, semantics, cursor |
| Publishing | `.riv` local/web publish, push/pull to Editor, `.rev` export, libraries, Realm games, mobile builds |

**Gap matrix: clone today vs real Rive (verified by grep of `src\editor`)**

| Capability | Clone today | Priority |
| --- | --- | --- |
| Geometry | rect, ellipse, star, triangle; `path` = straight segments only | P0: cubic beziers, node editing, boolean ops |
| Paint | solid fill + stroke only | P0: gradients (linear/radial), dashes, trims, blend modes, clipping |
| Gradients / blendMode / dash | absent (0 hits) | P0 |
| Meshes / skinning / weights | absent (0 hits) | P0 (the "alive" rig look) |
| Constraints | IK only | P1: distance modes, follow path, targets |
| Blend states / joysticks | absent (0 hits) | P1 |
| State machine | states, transitions, pointerDown, trigger/onComplete/always, inputs as triggers/booleans | P1: layers, exit time, boolean/number conditions, listeners, events, view-model conditions |
| View models / data binding | props + direct bindings (e.g. fill) | P1: nested instances, lists, converters, enums, per-instance data |
| Timeline | keyframes x/y/rotation/scale/opacity, bezier presets, linear, hold | P1: per-property tracks, custom cubic ease editor, elastic, fps, ping-pong |
| Text | single style, basic font weight/size | P2: runs, styles, layout, wrapping |
| Assets | image upload, shared assets, crop, `imageFrom` | P2: fonts, audio, SVG import, 9-slice, `.riv` interop |
| Layout / focus / semantics / cursor | absent | P2 |
| Scripting (Luau / AnimaScript) / GPU / shaders | absent | P3 / out of first-week scope |
| File format | own JSON project + small RML subset import/export; player HTML export | P0/P1: keep JSON as working format; grow RML mapping; real `.riv` via official CLI as the ultimate interop check |

**Next (M1: vector + animation core)**

1. Read the oracle docs that specify the P0 pieces first: `drawing.md`, `transforms.md`, `format.md`,
   `easing.md`, then `rigging.md`, `state-machines.md`, `data.md` (pull specific sections with
   `rive docs <topic>` or direct file reads; copy the normative parts into `docs\rive-spec-notes\`).
2. Design the new scene model on paper before touching `src\editor\`: path nodes with in/out handles,
   paints as objects (fill/stroke/gradient/dash/trim/blend), drawable + node tree, keyframe/curve types,
   state machine layers. One renderer (render.js), player.js and export must share it - no drift.
3. Implement P0 in slices, each proven by a capture through the real harness + player and checked
   against the same scene compiled by the official CLI where the two formats overlap.
4. Then M2 rigging (bones UI, weights, mesh generation + deformation), M3 state machine/blend/data,
   M4 the character rebuilt with the editor's own tools, M5 UX simplification + AI agent on top.

## Session log - M1 slices 1-4 (vector + animation core, stage view)

### Slice 1: oracle spec + design

- Read the CLI 1.16.0 docs `drawing.md`, `transforms.md`, `easing.md`, `format.md` in full and ran
  `rive schema` over the 25 core types. Raw schema is in `docs\rive-spec-notes\schema-core.md`.
- Wrote `docs\rive-spec-notes\m1-vector-animation.md`: normative extracts with source line refs
  (scene tree, radians, first-sibling-on-top draw order, blend ids, ClippingShape; parametric geometry
  incl. `originX/Y` default 0.5 and the four corner radii 31/161/162/163 + link 164; points-path vertex
  types; fill/stroke/dash/trim/feather/gradient keys; interpolation types; M1 simplifications).
- Wrote `docs\SCENE-MODEL.md`: document v2 schema (flat `nodes` map, front-to-back `children`,
  paths/paints per shape, animations with `{objectId, property, keyframes}`), module table, render
  pipeline, verification steps and the 9-step UI migration plan for `Editor.jsx`.

### Slice 2: real editor ground truth while signed in

- `rea\win-shot.ps1` now restores a minimized editor window (`IsIconic` -> `ShowWindow(9)`) before
  PrintWindow; a minimized window otherwise returns a 199x34 stub at (-32000,-32000).
- New `rea\win-input.ps1`: Windows desktop input driver (click / dblclick / rclick / move / drag /
  key / type / scroll) taking WINDOW-RELATIVE pixels identical to `win-shot.ps1` captures, so a
  screenshot coordinate maps 1:1 to a click. This is the Windows counterpart of Ultimate REA's
  X11-only desktop interaction (recipe R4 in `docs\ULTIMATE-REA-PLAYBOOK.md`).
- Captures in `rea\captures\desktop\`: `rive-editor-01.png` logged-in Home (user, left nav, New File),
  `02.png` "Describe what you want to make" modal with "Create blank", `03.png` blank editor workspace
  (toolbar, Hierarchy, Stage empty state with preset + W/H, Design/Animate toggle, inspector, console
  bar), `04.png` after "Create Artboard": 500x500 artboard with inspector fields (Position, Origin %,
  Scale %, Rotation deg, Opacity %, Clip, Size px, Fixed, Ratio, Layout, Padding/Margin tabs).
- Window rect is (106,30) 1707x960; preview images are downscaled, multiply by 1707/previewWidth to
  get click coordinates.
- Lesson: clicks via `win-input.ps1` take over the user's real mouse - keep them deliberate and few.

### Slice 3: scene core (`src\editor\scene\`)

Pure ES modules, no React/DOM globals except a passed 2D context:

| Module | Responsibility |
| --- | --- |
| `constants.js` | blend modes (name <-> Rive id <-> canvas op), fill rules, caps/joins, loop modes, Rive property keys |
| `easing.js` | `hold`/`linear`/`cubic` (time-shaped bezier via Newton+bisection)/`cubicValue` (Hermite with value-space controls)/`elastic` (Penner-style, flagged for CLI verification) |
| `timeline.js` | colour parse/format (hex/rgb/number, RML AARRGGBB), keyframe sampling (START key owns the segment), loop wrapping, key edit helpers |
| `geometry.js` | 2D affine matrices, rect/ellipse/triangle/polygon/star/points contours, cubic flattening, trim (sequential + synchronized, wrap), dash (offset, %, odd repeat, zero-safe), bounds, point sampling (inside/winding/distance) |
| `paint.js` | resolves animated paint fields from timeline overrides; canvas styles for solid/linear/radial (stops sorted, gradient opacity applied) |
| `renderer.js` | `buildRenderContext` (overrides, parents, world matrices), `drawArtboard` (back-to-front siblings, group opacity, clip children via source world matrix, feather via `filter: blur(strength*0.5)`, inside/outside strokes via clip + doubled width), image/text/bone drawing, `worldBounds`, `hitTest`, `hitTestAll` |
| `document.js` | factories (document/animation/group/vertex/geometry/source/paint/trim/dash/feather/shape/image/text/bone/clip), tree edits (`addNode` index 0 = front, `removeNode` cascades clips + tracks, `moveNode` cycle-safe, `duplicateNode` with fresh ids), `forEachObject`/`findObject`, `objectProp`/`setObjectProp`, `ensureIds`, `fromLegacyProject` |

- `rea\tests\scene-core.test.mjs`: 53 Node checks (easing math, timeline semantics, colour
  conversions, geometry shapes/trim/dash/bounds, document tree ops, paint resolution, renderer
  ordering/opacity/blend/clip/stroke positions with a mock 2D context, hit testing, bounds, legacy
  import). Run: `node rea\tests\scene-core.test.mjs` -> `scene-core: 53 tests passed`.
- Real bugs the tests caught: `createPaint` stored trim/dash/feather as bare objects without ids (so
  they could never be keyframed/found); `fromRiveColor` kept an `ff` alpha suffix; `canvasStyle` did
  not sort gradient stops; `addNode` did not detach artboard-level nodes (parent === null) when
  re-parenting; `-0` coordinates from `originX: 0`.
- Test-authoring gotchas to remember: `addNode(..., index)` treats index 0 as the FRONT slot (insert
  at 0), so adding A then B at 0 leaves B in front; clip paths are computed in the parent's local
  space (clip region lands on the source shape's world position either way).

### Slice 4: stage view + sandbox proof (`src\editor\scene-view.js`)

- `createStageView(canvas, { doc })`: view `{zoom, x, y}` (artboard top-left -> screen CSS px),
  `fit()`, `zoomAt(sx,sy,factor)`, `panBy`, `toArtboard`/`toScreen`/`eventToArtboard`, `render(opts)`
  (backdrop, shadowed artboard body, artboard-clipped content, 1px outline, artboard title label),
  overlays: selection box with corner handles, node-edit outline with vertices + cubic handle arms,
  gradient handles (linear end points / radial circle + colour stop dots from live values), bone
  glyphs; `hit`/`hitAll` reuse the last render context (`view.rc`).
- `public\scene-sandbox.html` + `scene-sandbox.js`: kitchen-sink doc built only through the v2
  factories (gradient backdrop, radial sun with fading stop, rounded star with trim draw-on, dashed
  rounded hexagon, bezier wave with mirrored/asymmetric vertices, clipped rotating card, gradient
  rounded rect with animated x/y/rotation/stop colour, elastic "Pop" animation, text, bone).
  Interactions: click select, shift-click cycle stack, wheel zoom, space/middle pan, double-click/fit,
  keys: `n` node mode, `b` bones, `o` overlays, `p` play/pause, `1-9` select shapes, `f` fit.
  Debug handle: `window.__sandbox`.
- Verified through the existing scenario pipeline: `rea\scenarios\scene-sandbox.json` (one shot) and
  `scene-sandbox-states.json` (9 step screenshots: node edit on rounded rect, star vertices, wave
  handles + bone glyph, playback at f76 with rotation/trim/colour/transform all moving). Captures in
  `rea\captures\scene-sandbox\` and `rea\captures\scene-sandbox-states\`; 0 console errors.
- How to reproduce: serve the workspace root (`node rea\static-serve.mjs . 4182`), then
  `node rea\capture.mjs rea\scenarios\scene-sandbox-states.json rea\captures\scene-sandbox-states`.
  (The in-app browser and the user's Chrome were not connected this session; the scenario pipeline
  launches its own headless Chrome and needs no desktop browser.)

### Next (updated 2026-12-25: M0-M5, the M2 constraint follow-up and the M3 completions are done - see the top of the Session log)

1. **Close the constraint gaps** (`docs\rive-spec-notes\m2-constraints.md` section 12): data-bind the
   `B`-flagged constraint properties (copy factors, min/max values, follow-path offset); offer `exact`
   in the Distance Mode select; model constraint bounds so `TransformConstraint.originX/Y` do
   something; draw a stage gizmo linking a constraint to its target; mirror the IK bend under a
   negatively scaled parent. Keep `rea\tools\probe-constraints.mjs` as the regression probe if a newer
   CLI changes follow-path measurement (world-space in 1.16.0, path-local in rive-runtime `main`).
2. **Interop closure:** `.riv` publish / `.rev` export checks once `rive login` is available (the
   clone never asks for credentials), and an RML importer to close the round trip.
3. **Remaining editor / state-machine gaps** (README "Disclosures", paper section 7): scripting,
   mesh/image deformation, layout/focus/semantics/data lists, the remaining view-model and listener
   variants, vertex-keyframe UI, negative vertex radius, converter UI ease list for `hold` /
   `cubicValue`, blend-state `AnimationReset` seeding.
4. **Authoring and validation breadth:** more characters and scenes built through the UI pipeline
   (different rigs, constraints under pointer control, blend states) to guard the validator against
   overfitting to Kiko; rerun `rea\v2-tests\kiko-validate.mjs` after any core change.
5. **Real-editor capture sessions:** a signed-in Rive desktop UI capture (tool popovers, inspector,
   Animate mode, State mode, constraint panels) is still blocked by the login wall; when an account is
   available rerun Ultimate REA `capture-desktop-application --executable ...` from
   `docs\ULTIMATE-REA-PLAYBOOK.md` and log new reusable methods there.
6. **Keep the regression green:** `powershell -NoProfile -File rea\run-regression.ps1` runs the pure
   suites, both pixel oracles and all nine UI tests and writes
   `rea\captures\_regression-summary.txt`; rebuild (`npm run build`) before UI runs after any `src\` or
   `public\` change.

## Key paths

- `reference\rive-desktop\rive_editor.msix`, `reference\rive-cli-install.ps1` - installers (reference only)
- `rea\win-shot.ps1` - Windows window capture helper (restores minimized windows)
- `rea\win-input.ps1` - Windows desktop input driver (window-relative coords, same space as captures)
- `rea\captures\desktop\rive-editor-01..04.png` - real logged-in editor captures (Home, modal, blank editor, artboard)
- `src\editor\scene\` - v2 scene core (`constants`, `easing`, `timeline`, `geometry`, `paint`, `renderer`, `document`, `rig`, `constraints`, `statemachine`, `rml`, `index`)
- `src\editor\v2\` - current editor UI (canvas stage, Hierarchy, Inspector, Animate/Timeline, State mode, store, `v2.css`); `src\editor\Editor.jsx` at `/editor?legacy=1` is the old editor
- `public\scene-sandbox.html` + `scene-sandbox.js` - v2 renderer sandbox (`rea\scenarios\scene-sandbox*.json`); `public\v2-machine-render.html|js` - state-machine render harness
- `rea\tests\{scene-core,rig,constraints,statemachine,agent}.test.mjs` + `oracle-check.mjs` - Node tests for the scene core (54 + 19 + 66 + 35 + 13 + 19 checks)
- `rea\tools\probe-constraints.mjs` (162 CLI cases), `rea\tools\constraint-doc.mjs` + `constraint-oracle.mjs` + `rea\oracle\con-*` + `con-report.json` - constraint probe + oracle (29 captures, average 0.041)
- `rea\run-regression.ps1` - full regression runner (pure suites, both oracles, all UI tests); summary in `rea\captures\_regression-summary.txt`
- `rea\tools\sm-oracle.mjs` + `rea\tools\sm-doc.mjs` + `rea\oracle\sm-*` - M3 CLI oracle (70 captures across button/blend/toggle/joy/conv/mix/mixanim/bg, average 0.013; report `rea\oracle\sm-report.json`, log `rea\captures\_sm-oracle.log`)
- `rea\tools\probe-converter.mjs` - converter semantics probe against the CLI (writes `rea\captures\_probe-conv\results.json`)
- `rea\tools\probe-mix.mjs`, `probe-mix-exit.mjs`, `probe-reset.mjs`, `probe-bgfill.mjs` - CLI-only probes for transition mixing, mix completion / exit-time timing, state re-entry and the background-fill data bind (results `rea\captures\_probe-{mix,mix-exit,reset,bgfill}\results.json`)
- `rea\tools\rea-desktop-capture.mjs` + `rea\captures\desktop-rive-01..05*` - Windows desktop capture through Ultimate REA (`capture-desktop-application`) with stdin checkpoints and screenshots
- `rea\v2-tests\{ui-smoke,kiko,rig,pen-vertex,statemachine,converters,bgbind,agent,constraints}.mjs` - real mouse/keyboard UI tests (screenshots in `rea\captures\v2-*`; logs in `rea\captures\_ui-*.log` / `_reg-*.log`)
- `rea\v2-drive.mjs`, `rea\ensure-servers.ps1` - UI test driver and server starter (4182 SPA, 4183 project root)
- `docs\SCENE-MODEL.md`, `docs\rive-spec-notes\{m1-vector-animation, schema-core, m2-rigging, m2-constraints, m3-statemachine, m3-schema-raw.txt}` - v2 design + oracle extracts
- `~\.rive\versions\1.16.0\{docs,samples}` - Rive CLI 1.16.0 oracle material (outside the workspace)
- `docs\ULTIMATE-REA-PLAYBOOK.md` - reusable methods for Ultimate REA
- Existing clone: `src\editor\{model.js, render.js, player.js, Editor.jsx, Timeline.jsx, panels.jsx, AgentPanel.jsx, editor.css}`
- Previous demo builders (`rea\build-character.mjs` reel, `rea\build-puppet.mjs` puppet) - legacy; they
  are generator shortcuts, not the method going forward. Do not extend them.
