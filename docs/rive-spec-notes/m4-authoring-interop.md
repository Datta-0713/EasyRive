# M4 spec notes - Kiko rebuilt through the editor's own tools, validation, interop

Sources: the v2 editor (`src/editor/v2/*`), the scene core (`src/editor/scene/*`), the official Rive CLI
1.16.0 (`~\.rive\bin\rive.exe`, `docs\workflow.md`), the authoring script `rea\v2-tests\kiko-author.mjs`
with its spec `rea\v2-tests\kiko-spec.mjs` and helpers `rea\v2-tests\author-lib.mjs`, the validator
`rea\v2-tests\kiko-validate.mjs`, and the oracle refresh `rea\tools\refresh-kiko-oracle.mjs`.
Everything marked **CLI-verified** was compiled/rendered by the official CLI.

## 1. What M4 proves

Kiko the Fox - the same character the generator `rea\character-v2.mjs` (`buildKiko()`) produced in M1/M2 -
is rebuilt **from an empty document through the v2 editor's own interface only**: real mouse clicks, drags,
keyboard typing, Hierarchy clicks and Shift-clicks, toolbar tools, Inspector fields, Timeline key diamonds,
the Keyframe editor, and the State mode. No document injection, no store calls, no generator helpers.

| | reference (`buildKiko()`) | UI-authored (`rea\oracle\kiko-ui-doc\kiko.json`) |
| --- | --- | --- |
| nodes | 41 (29 shapes, 9 groups, 3 bones) | identical names, types, parents, child order |
| geometry | 14 pen shapes (81 vertices, 8 mirrored / 6 ... per shape) + 14 ellipses + 1 rect | identical anchors, handles, vertex types, sizes |
| paints | 29 painted shapes: 8 solid, 14 linear, 7 radial, 2 feathered (stops checked sorted) | identical kinds, stop colours/positions, gradient coordinates |
| rig | Tail shape skinned to Tail 1 -> Tail 2 -> Tail 3, max 2 influences | identical tendons, bind matrices, weights |
| animations | Idle 28 tracks / 114 keys, Wave 18 tracks / 83 keys | identical tracks, key frames, values, interpolation, ease parameters |
| state machine | none (generator projects use Entry -> Idle or Entry -> Wave) | "Kiko": Entry -> Idle, Idle -> Wave when Kiko VM.wave > 0.5 (150 ms), Wave -> Idle when wave < 0.5, default instance wave = 0 |
| rest pose | designed pose of every node | identical (Animate-mode edits auto-key and never touch the rest pose) |

The exported project (`kiko.json`, `scene.rml`, `rive.yaml`) compiles in the official CLI with
`built (8601 bytes, 0 errors, 0 warnings)` and the CLI frames of the UI-authored project are compared
with fresh CLI frames of the generator's own projects and with the clone runtime (section 6).

## 2. The authoring pipeline (`rea\v2-tests\kiko-author.mjs`)

`node rea\v2-tests\kiko-author.mjs` opens `/editor?fresh=1` (empty starter document, localStorage
cleared), runs 13 phases in order and writes `rea\captures\v2-kiko-author\checkpoint-<phase>.json` after
each. `--only=<phase>` loads the previous phase's checkpoint (fresh starter for `artboard`) and runs one
phase; `--from=<phase> [--to=<phase>]` continues from a checkpoint. The export phase writes
`rea\oracle\kiko-ui-doc\{kiko.json, scene.rml, rive.yaml, build\}` plus a copy at
`rea\oracle\kiko-ui-doc.json` (the URL the clone's render harness loads).

| phase | what the UI does | notes |
| --- | --- | --- |
| artboard | type the document name, artboard width/height/fill in the Inspector | 800x800, `#0b1020` |
| backdrop | draw the Sky rectangle, type its size/position/gradient, draw Floor glow and Shadow ellipses, draw Bubble 1..5 and type their gradients | all at artboard root |
| pen-back | Pen tool: click anchors, drag Bezier handles, close the path, type gradient paint fields, in world coordinates | Tail shape, Body shape, Belly, ArmL shape, ArmR shape, EarL/EarR (see `PEN_BACK` / `PEN_HEAD`) |
| pen-head | the same for the head cluster | 5 more pen shapes |
| face | Ellipse tool: drag 14 ellipses (eyes, glints, nose, ears inner, bubbles paint...), type size/position/rotation and paints | 7 added nodes |
| groups | Hierarchy clicks + Shift-clicks, `Ctrl+G`, rename; one group is made by grouping a helper shape with the real child and deleting the helper | Eyes, Head, EarL, EarR, ArmL, ArmR, Body, Tail, Bubbles; root order temporary |
| fix | select every node and type its exact X / Y / Rotation / scale in the Inspector so floating-point drift from dragging is removed | worst local error vs the reference targets: see `checkpoint-fix.json` / validator |
| rig | Bone tool: three 76 px tail bones (Tail 1 -> Tail 2 -> Tail 3); Rig section: bind Tail shape to the three bones (max 2 influences), auto weights | 1.8 s |
| reorder | "Bring forward"/"Send backward" until the root layers are in final front-to-back order | Head, ArmR, ArmL, Body, Tail, Shadow, Floor glow, Bubbles, Sky |
| anim-idle | Animate mode: new animation "Idle" (duration 150 first, trimmed to 120 afterwards, 60 fps, loop); 28 tracks: select the layer, seek the frame, type the value into the Inspector field, choose the key's interpolation/ease in the Keyframe editor | 114 keys, 2 beyond the loop point |
| anim-wave | new animation "Wave" (90 frames, 60 fps, oneShot); 18 tracks / 83 keys, elastic ease on ArmR.rotation @20, ... | |
| statemachine | State mode: new state machine "Kiko", new view model "Kiko VM" with number property `wave` (default 0), bind the artboard, add Idle and Wave animation states, Entry -> Idle, Idle -> Wave (vm condition wave > 0.5, 150 ms), Wave -> Idle (wave < 0.5), verify the live preview switches | 8.6 s |
| export | read the editor's exported RML (same string the Export RML button downloads), write the project, run the CLI for Idle and for `--data=wave=1` | CLI build log |

Full fresh run (log `rea\captures\_kiko-author-full.log`): see section 8 for timings.

Helper rules that made real-input authoring reliable (`author-lib.mjs`):

- Inspector fields are located by visible label inside a section (`{ section: 'Transform', label: 'X' }`)
  or a scope (`.v2-keyframe-editor`, `.v2-vertex`). The click point is the field's own `<input>`; before
  typing, the driver checks that the click really focused an input. Numeric fields commit on Enter, text
  fields on blur.
- `typeNth(selector, n, text)` targets the n-th `.v2-tiny-num` (duration, fps); `selectOptionQ` sets
  native `<select>` values (interpolation, elastic mode, loop).
- Timeline keys are clicked in the real Timeline row (`row.dataset.track === "<node>.<prop>"`, key title
  contains `@ frame N`), which selects them in the Keyframe editor; the editor then sets interpolation
  and ease through the same controls a user would.
- Waits are explicit (`sleep(45..160)` plus DOM checks), never "wait for network idle".

## 3. Editor conventions the authoring path needed

- **Pen shapes live in world space.** The Pen tool writes absolute artboard points into the path, so a
  pen-drawn shape keeps a world matrix of identity: its local transform is `inverse(parent world)`
  (`spec.localTarget(name, { pen: true })`), its vertices are world coordinates, and its gradient
  start/end are typed in world coordinates too. Ellipses and other parametric shapes keep the reference
  local transform and reference-local gradient coordinates. Both render identically because the skin /
  tendon bind matrices and world matrices agree (validator: skin.bind ≈ identity, world matrices of the
  27 non-pen nodes match reference within 5e-4 at every sampled frame).
- **Animate mode auto-keys layer transforms.** `store.setProp` (Inspector) and the stage's `liveSet` /
  arrow-key nudge: when the active mode is Animate and the target is a layer (`x`, `y`, `rotation`,
  `scaleX`, `scaleY`, `opacity`), the edit writes a key at the playhead (`upsertKeyframe`) and leaves the
  rest pose untouched. In Design mode the same edit changes the rest pose. Non-layer properties (paint
  colours, stops, vertex values) still write the authored value and upsert a key only when the property
  is already animated. `kiko-author.mjs` types the first value, then presses the Inspector's keyframe
  diamond only when no track appeared (auto-key already wrote the key).
  - Before this change, typing values in Animate mode polluted the rest pose: 6 nodes ended with rotated
    or shifted rest transforms (Head.rotation -0.035, Tail.rotation 0.06, Tail 2 0.04, Tail 3 -0.05,
    Bubble 4.y 505.6 instead of 498, Bubble 5.y 104.8 instead of 96) and 31 animated properties stored
    their last typed key as rest. Because the bubbles are keyed only in Idle, the clone then showed them
    ~8 px low in Wave. With auto-key the rest pose equals the reference pose and the exported RML carries
    the designed values (`<Shape x="92" y="498" name="Bubble 4">`).
- **Key sampling must be order-independent.** Timelines built by scripts may hold keys in any array
  order: the reference Kiko Idle track "Bubble 4.y" stores frames `[0, 91, 133, 120]` (Bubble 5.y:
  `[0, 108, 150, 120]`), the UI writes keys sorted. `sampleKeyframes` now brackets by frame number
  (min/max frame, predecessor/successor) instead of walking the array, so both give one curve
  (Idle f105 Bubble 4.y: 485.165 before and after; the UI doc used to sample 487.94 because its keys were
  sorted while the reference's were not). Unit test: `rea\tests\scene-core.test.mjs`.

## 4. CLI facts verified while validating (official CLI 1.16.0)

- `rive <project-dir> --commands`: one build + load, then one command per stdin line. Verified commands:
  `advance <N>` (N frames at 60 fps), `screenshot <path>` (relative to the **process cwd**, not the
  project dir), `data <prop>=<value>` (view model property by name), `quit`. Answers are `ok <verb>` /
  `err <verb>: <why>` lines on stdout. `--advance` is a one-shot equivalent: `advance 12` as 12 x 1 and
  as one step, and `--advance=12`, agree with single-shot `--advance=12` renders within mean 0.0003
  (same frame, 0 pixels over 24). `advance 0` is not the same as "no advance": it equals `advance 1`
  (mean 0.008), so frame 0 can only be captured before any advance.
- `--advance=<N>s` and `--advance=<N>ms` exist (workflow.md); the clone's oracle scripts use frames.
- `--publish` (local, default) writes a **signed** `.riv` and needs `rive login`; `--rev=<path>` and
  `--from-rev=` need `rive login` too. `rive whoami` in this workspace answers `Not logged in` (exit 3).
  Offline, `--verify` runs the same compile as the publish without writing the file. See section 7.
- Files in the project folder that the markup does not reference (e.g. the `cli-idle.png` written next
  to `scene.rml` by an earlier screenshot run) produce one informational stderr line ("found
  cli-idle.png but no markup references it ..."); the build still reports 0 warnings. All validation
  screenshots are therefore written to `validate\` and the PNGs are not kept inside the project folder.
- **Entry -> Wave vs a data-driven transition.** The generator projects start directly in the animated
  state (Entry -> Idle or Entry -> Wave), so their CLI frame N equals state time N frames. The UI project
  reaches Wave through `data wave=1` and the 150 ms Idle -> Wave blend: the state time of Wave in the
  clone runtime starts when the transition starts, so at frame N both projects are at Wave time N - the
  CLI frames agree to mean 0.07-0.08 (see section 6), and the residual is confined to the waving arm
  (bbox [286,453,512,638]), while Idle vs Wave at the same frame differs by mean 3.1-7.9. The generator
  oracle frames are regenerated fresh for every validation run (`rea\tools\refresh-kiko-oracle.mjs` keeps
  `rea\oracle\kiko-idle` and `rea\oracle\kiko-wave` in sync with their own scene.rml as well).
- Stored generator oracle frames `kiko-idle\cli-f012.png`, `cli-f072.png` and `kiko-wave\cli-f030.png`,
  `cli-f064.png`, `cli-f082.png` had been rendered before their `scene.rml` was last regenerated (they
  differed from a fresh CLI render of the same project by mean 0.20-0.49 in the tail). Refreshed by
  `rea\tools\refresh-kiko-oracle.mjs`.
- RML ids (`0:23`) are assigned by the exporter and differ from JSON ids (`a1md6`, `stbeub`); text checks
  on `scene.rml` must resolve ids through the markup itself (`<LinearAnimation name="Wave" id=...>` ->
  `<AnimationState animationId=... id=...>`).

## 5. Validator (`rea\v2-tests\kiko-validate.mjs`)

`node rea\v2-tests\kiko-validate.mjs [--no-pixels] [--no-clone]` compares
`rea\oracle\kiko-ui-doc\kiko.json` with the reference character by node **name** (ids differ) and writes
`rea\oracle\kiko-ui-doc\validate\report.json`, frames and diff images. Exit code 1 on any failed check.

Structure (pure, 3376 checks): hierarchy (253), artboard (5), rest transforms (280: 41 nodes x 6
properties, 31 of them animated),
posed transforms (23 sampled frames x 27 non-pen nodes = 623: world matrices from the clone's own
timeline sampler `sampleTimeline` + `wrapTime` on the UI doc vs the reference doc; Idle frames
0,6,12,30,45,60,72,90,105,120,133,150 and Wave 0,10,20,30,40,50,60,64,70,82,90), pen geometry (349),
parametric geometry (79), paints (471), skin (81), animations (1202: every track, key frame, value,
interpolation, cubic/elastic parameters; no extra tracks), state machine + view model (33, plus RML text
checks). Thresholds live in `T` at the top of the file (rest 2e-4, posed world 5e-4, anchor 1e-4 px,
handle angle 1e-6 rad, gradient coordinate 1e-5, key values 2e-5 rad / 1e-5, ease 1e-9, ...).

Pixels (official CLI + clone runtime, needs the `:4183` server for the clone part):

- CLI(UI project) vs CLI(generator project), same frame: Idle frames 0,12,30,40,60,64,72,82,90
  (mean 0.0004-0.0005, 0 pixels over 24) and Wave frames 20,30,40,64,82 (blend timing, mean 0.07-0.08,
  <= 0.06 % pixels over 24).
- CLI Idle vs CLI Wave at the same frame (the view model switch): mean 3.1-7.9, 3.0-7.6 % pixels over 24.
- clone runtime (`renderMachineFrames` on `/rea/oracle/kiko-ui-doc.json`, the same document the CLI
  compiles) vs CLI(UI project): Idle mean ~0.39, Wave mean ~0.46, each below 25 % (actually < 15 %) of
  the CLI's own Idle-vs-Wave difference at that frame.

## 6. Validation results

Final run (log `rea\captures\_validate.log`, report `rea\oracle\kiko-ui-doc\validate\report.json`):
**`totalChecks` 3421, ok true, 0 failed** (3376 structure + 45 pixel checks). Document: 117119 bytes,
41 nodes, 2 animations (Idle 28 tracks / 114 keys, Wave 18 tracks / 83 keys), 1 state machine.

| group | checks | worst value |
|---|---|---|
| hierarchy | 253 | 41 nodes (29 shapes, 9 groups, 3 bones), 9 roots |
| artboard | 5 | 800x800, fill #0b1020 |
| rest transforms | 280 (41 x 6, 31 animated) | 3.78e-6 at ArmR shape.y |
| posed transforms | 623 (23 frames x 27 nodes) | world matrix 9.31e-6 at Idle f45 EarR |
| pen geometry | 349 (14 shapes, 81 vertices) | anchor 6.92e-6 px, handle angle 7.82e-8 rad, handle distance 0, corner radius 0 |
| parametric geometry | 79 (14 ellipses + Sky rect) | 0 |
| paints | 471 (8 solid, 14 linear, 7 radial, 2 feathered) | gradient coord 4.44e-6, stop position 0 |
| skin | 81 (Tail shape, 3 tendons, 8 vertices, max 2 influences) | bind 2.00e-5, tendon bind 5.20e-6, weight 0 |
| animations | 1202 (46 tracks, 197 keys) | value 8.63e-8 (rotation) |
| state machine | 33 | transitions, blend, listener and view-model checks pass |

Pixel phase (official CLI builds the UI-authored project: **8586 bytes, 39 ms, 0 errors, 0 warnings**;
same with the view model driven by `--commands "data wave=1"`):

- CLI(UI) vs CLI(generator), Idle frames 0,12,30,40,60,64,72,82,90: mean **0.0003-0.0005**, 0 pixels > 24.
- CLI(UI, data wave=1) vs CLI(generator, Entry->Wave) frames 20,30,40,64,82: mean **0.0694-0.0783**,
  0.0347-0.0583 % pixels > 24 (blend timing; limits 0.15 / 0.1 %).
- CLI Idle vs CLI Wave at the same frame: mean 3.109-7.889, 3.00-7.62 % pixels > 24.
- Clone runtime vs CLI(UI): Idle mean **0.3914-0.4018**/255 (limit 0.6), Wave mean **0.4266-0.4365**,
  0.16-0.19 % pixels > 24, 5.5-13.7 % of the CLI's own Idle-vs-Wave difference (limits 0.6 / 0.25).

Generator oracle refresh (`rea\tools\refresh-kiko-oracle.mjs`, CLI build 8101 bytes, 0 errors,
0 warnings, clone `/public/v2-kiko.json` vs CLI on 12 frames): kiko-idle mean **0.3919-0.4017**,
kiko-wave mean **0.3985-0.4025** (pixels > 24: 0.122-0.156 %). Same ballpark as the UI-authored doc,
so the editor-authored Kiko renders as close to the official runtime as the generator-built one.

## 7. Interop: RML, `.riv`, `.rev`

- **Clone -> RML -> official CLI (works offline).** The v2 editor's Export RML button (and
  `S.exportRML(doc)`) writes `scene.rml` + `rive.yaml`; `writeProject` in `rea\tools\export-rml.mjs`
  does the same from Node; the CLI compiles the project (`built (N bytes, E errors, W warnings)`) and
  renders it (`--screenshot`, `--commands`). This is the validation path of M1-M4.
- **`.riv` (runtime file).** Written by `rive <project-dir> --publish` (default `=local`) to
  `build\<name>.riv` (`--output-dir=<dir>` overrides the output folder). The CLI signs the file through
  the Rive API, so it requires `rive login`; this workspace is not signed in (`rive whoami`: "Not logged
  in", exit 3) and the clone never asks for or stores Rive credentials. The clone does not write the
  binary `.riv` format itself. Offline, `rive <project-dir> --verify` compiles the very same runtime
  build without writing it.
- **`.rev` (editor file).** `rive <project-dir> --rev=<path>` writes the editor document; it needs
  `rive login` as well. `rive create <dir> --from-rev=<file.rev>` imports one; no `.rev` file exists in
  this workspace and none can be produced offline.
- The clone's own document format stays JSON (v2, `docs\SCENE-MODEL.md`); the editor opens/saves it in
  the browser (download / file picker / localStorage autosave). RML is an export/oracle interface: the
  clone does not import RML back into the editor.

## 8. Timings of the full fresh run

`node rea/v2-tests/kiko-author.mjs` from a clean editor state, real mouse/keyboard through
`rea\v2-driver.mjs`, log `rea\captures\_kiko-author-full.log`:

| phase | time | result |
|---|---|---|
| artboard | 1.7 s | 800x800, fill #0b1020 |
| backdrop | 31.6 s | Sky, Floor glow, Shadow, bubbles |
| pen-back | 78.8 s | 13 nodes |
| pen-head | 76.4 s | 22 nodes |
| face | 22.3 s | 29 nodes |
| groups | 21.6 s | 41 nodes (Head, Body, Tail, arms, ears, bubbles, ...) |
| fix | 41.6 s | rest pose, gradient stops, names, reorder |
| rig | 1.8 s | 3 bones, Tail skin (tendons + weights) |
| reorder | 3.4 s | hierarchy order |
| anim-idle | 184.6 s | Idle: 28 tracks / 114 keys, 120 frames, loop |
| anim-wave | 133.5 s | Wave: 18 tracks / 83 keys, 90 frames, oneShot |
| statemachine | 9.1 s | "Kiko" state machine (Entry -> Idle / Wave, blend, listener, view model) |
| export | 4.1 s | kiko.json + scene.rml (64600 chars), CLI build 8586 bytes / 0 errors / 0 warnings |
| **total** | **610.4 s** | `FULL-RUN-EXIT=0`, console=0, pageErrors=0, reqFail=0 |

Phase boundaries are wall-clock marks in the log (`== phase <name> ok (Xs)`); phases after `anim-idle`
include the auto-key cost of writing keys through the Inspector/Timeline at real frame positions.

## 9. Filled numbers

- Fresh authoring run: **610.4 s**, exit 0, 13/13 phases, browser console clean.
- Exported doc: `rea\oracle\kiko-ui-doc\kiko.json` (117119 bytes) + `scene.rml` (64600 chars);
  rest pose verified: Head 400/318 rot 0, Tail 480/648 rot -0.08, Tail 2/3 76/0 rot 0,
  Bubble 4 92/498, Bubble 5 232/96, ArmR 496/486 rot -0.3.
- CLI compile of the exported RML: **8586 bytes, 39-170 ms, 0 errors, 0 warnings** (also with
  `--data=wave=1`: 8586 bytes, 68 ms, 0/0).
- Validator: **3421 checks, 0 failed** (3376 structure + 45 pixels); worst structure errors are
  listed in section 6 (all at least an order of magnitude below their thresholds).
- Pixel means: CLI(UI) vs CLI(generator) Idle 0.0003-0.0005; Wave switch 0.0694-0.0783;
  clone vs CLI Idle 0.3914-0.4018, Wave 0.4266-0.4365.
- Generator oracle refresh: 12 frames, clone vs CLI mean 0.3919-0.4025.
- Reproduce: `powershell -NoProfile -File rea\ensure-servers.ps1` then
  `node rea\v2-tests\kiko-validate.mjs` (needs 4182/4183 up for the clone part; `--no-clone` runs
  the CLI-only checks).
