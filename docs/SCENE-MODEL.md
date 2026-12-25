# Scene model (v2) - design

Replaces the legacy layer-centric model (`src/editor/model.js`, `render.js`, `player.js`) with a Rive-shaped
scene graph. One core, three consumers: the editor canvas, the exported HTML player, and the `.riv`
comparison path through the official CLI.

Core code: `src/editor/scene/` - pure ES modules, no React, no DOM globals except passing a 2D context in.

## Why rewrite instead of extend

The legacy model was a flat list of `layers` with `{x, y, rotation(deg)}` and a `type` string; shapes were
rect/ellipse/star/triangle/straight-points with one fill colour. Rive's model is a tree of transform
components where geometry, paint, gradients, trim, dash, clip and animation targets are each addressable
objects with their own ids (see `docs/rive-spec-notes/m1-vector-animation.md`). Keyframes target any of them
(`width` on the Rectangle, `colorValue` on the gradient stop, `thickness` on the Stroke). That is not
reachable by patching the layer model, so v2 is built beside it and the editor UI is switched over slice by
slice.

## Document

```jsonc
{
  "version": 2,
  "name": "Untitled",
  "artboard": { "width": 500, "height": 500, "originX": 0, "originY": 0, "fill": "#2f2f33",
                "binds": [ { "property": "fill", "vmId": "<vmId>", "propertyId": "<propId>", "converterId"? } ],
                "children": ["n1", "n2"] },
  "nodes":  { "<id>": { ...node } },      // flat map, includes drawables, bones, clip entries, bones...
  "paths":  { "<pathId>": { ... } },      // NOT used: path lives on the shape as node.paths[0]
  "assets": { "<assetId>": { "id", "kind": "image", "name", "dataUrl", "width", "height" } },
  "animations": [ { "id", "name", "fps": 60, "duration": 120, "loop": "oneShot",
                    "tracks": [ { "objectId", "property", "keyframes": [
                      { "frame": 0, "value": 0, "interp": "cubic", "ease": { "x1": .42, "y1": 0, "x2": .58, "y2": 1 } } ] } ] } ],
  "stateMachines": [ { "id", "name", "isDefault", "inputs": [], "layers": [], "listeners": [] } ],
  "viewModels":    [ { "id", "name", "defaultInstanceId", "properties": [], "instances": [] } ],
  "converters":    [ { "id", "name", "type": "rangeMapper" | "negate" | "toNumber" | "toString" | "operationValue", ... } ],
  // rangeMapper:    { minInput: 0, maxInput: 100, minOutput: 0, maxOutput: 100, clampLower: false, clampUpper: false,
  //                   modulo: false, reverse: false, interpolationType: "linear"|"hold"|"cubic"|"elastic"|"cubicValue", ease? }
  // operationValue: { operationType: "add" (one of OPERATION_TYPES, 19), operationValue: 1 }
  "joysticks":     [ { "id", "name", "posX", "posY", "width", "height", "originX", "originY", "x", "y", "xId", "yId", "handleSourceId"?, "binds"?: [] } ],
  "events":        [ { "id", "name" } ]
}
```

M3 fields (state machines, view models, converters, joysticks, events) are specified in
`docs/rive-spec-notes/m3-statemachine.md` sections 1–2; the legacy singular `stateMachine` field may
still exist on old documents and is read only by the legacy player.

- **Children arrays are front-to-back**: index 0 paints on top (Rive rule). `artboard.children` works the same.
- Every node has `parent` (maintained by `insertNode`/`moveNode`/`removeNode`).
- An object can be animated if its id is in `nodes` (nodes, paths inside a shape via `path.id`, paints via
  `paint.id`, sub-objects like gradient stops via their ids) or `assets` ids are not animatable. Resolver
  `getObject(doc, id)` checks the node map first, then walks shapes' paths/paints to find nested ids.

### Nodes

Common: `{ id, type, name, x, y, rotation (radians), scaleX, scaleY, opacity, visible, locked, blendMode }`.

| `type` | Extra fields |
| --- | --- |
| `node` | `children: [ids]` - group with transform (Rive `Node`) |
| `shape` | `paths: [geometry]`, `paints: [paint]` |
| `image` | `assetId`, `w`, `h`, `crop?: {x,y,w,h}`, `cornerRadius`, `originX/originY` (0.5 default) |
| `text` | `text`, `fontSize`, `fontWeight`, `fontFamily`, `w`, `h`, `align`, `color` (legacy text kept simple) |
| `bone` | `w` (length; RML `length`), `color` (editor overlay only), `ik?: { id, name, targetId, parentBoneCount, invertDirection, strength }` - an IK constraint on this bone. `parentBoneCount >= 1`: two-bone solve on this bone + its parent bone (tip reaches target, middle joint clockwise side unless `invertDirection`); `0`: one-bone look-at. `strength` (0..1) blends every chain bone from its FK angle toward the solved angle. `id` (`'ik'` prefix) is an animatable object id: timeline tracks on it key `strength` (double) and `invertDirection` (bool). A child bone stores its local position as `x = parent.w, y = 0` (the parent's tip); a `RootBone` is a bone whose parent is not a bone |
| `clip` | `sourceId`, `fillRule` - not drawable; clips its parent's drawables |

**Constraints** (any non-clip node, inner nodes and bones included): `node.constraints = [...]` in child
order. Each is `{ id ('con' prefix), type, name, targetId, strength, sourceSpace, destSpace, ...type
fields }`; see `docs/rive-spec-notes/m2-constraints.md` section 8 for the exact keys and
`CONSTRAINT_DEFAULTS` in `document.js` (translation / rotation / scale: `copyFactor(Y)`, `doesCopy(Y)`,
`offset`, `min(Y)`, `max(Y)`, `minValue(Y)`, `maxValue(Y)`, `minMaxSpace`; transform: `originX/originY`;
distance: `mode: 'closer'|'further'`, `distance`; followPath: `distance`, `orient`, `offset`). Each
constraint is an animatable object (`findObject(doc, conId)`, kind `'constraint'`); `animatableProps`:
strength everywhere, `originX/Y` (transform), `distance` (distance, followPath), `orient` (followPath).
Runtime: `constraints.js` (`applyConstraints` after `parentWorld * local`, in array order). RML:
`<TranslationConstraint>` … `<FollowPathConstraint>` child elements of the constrained component.

Geometry (`paths[]`): each has `id`, `type` and per-type fields:

| `type` | fields (Rive key) |
| --- | --- |
| `rect` | `width` (20), `height` (21), `originX/originY` (0.5), `cornerRadiusTL/TR/BL/BR` (31/161/162/163), `linkCornerRadius` |
| `ellipse` | `width`, `height`, `originX/originY` |
| `triangle` | `width`, `height`, `originX/originY` |
| `polygon` | `width`, `height`, `points` (125), `cornerRadius` (126), `originX/originY` |
| `star` | polygon + `innerRadius` (127, fraction of half-size) |
| `points` | `closed`, `vertices: [{ id, type: 'straight'\|'mirrored'\|'asymmetric'\|'detached', x, y, radius?, rotation?, distance?, inRotation?, inDistance?, outRotation?, outDistance?, weights?, inWeights?, outWeights? }]`, optional `skin` (below) |

Skin on a `points` path (see `docs/rive-spec-notes/m2-rigging.md` for the full rules and formulas):

```jsonc
"skin": { "name": "Skin", "bind": { "xx": 1, "xy": 0, "yx": 0, "yy": 1, "tx": 0, "ty": 0 },   // shape world matrix at bind
          "tendons": [ { "id", "boneId", "name", "bind": { "xx", "xy", "yx", "yy", "tx", "ty" } } ] },  // bone world matrix at bind
"vertices": [ { "x", "y", "weights": [ { "tendon": 0, "weight": 0.75 }, { "tendon": 1, "weight": 0.25 } ] } ]
```

- `tendon` is a 0-based index into `skin.tendons` (RML `Weight` bytes are `tendonIndex + 1`; 0 = identity
  slot). At most 4 influences per vertex, weights normalised to 1; RML values sum to exactly 255.
  `inWeights`/`outWeights` (cubic handle weights) default to `weights`.
- Both `skin.bind` and `tendon.bind` are in **artboard space at the authored rest pose**; Mat2D's x unit
  vector is `(xx, xy)`.
- Deformed vertex (artboard space) = `sum_j w_j * (BoneWorld_j * inv(Tendon_j.bind)) * Skin.bind * v`; a
  vertex with no weights holds `Skin.bind * v`.

Paints: `{ id, kind: 'fill'|'stroke', visible, blendMode: 'inherit'|name, source, ... }` where `source` is
`{ id?, type: 'solid', color }`, `{ id?, type: 'linear'|'radial', startX, startY, endX, endY, opacity, stops: [{ id?, position, color }] }`.

- fill extras: `fillRule: 'nonZero'|'evenOdd'|'clockwise'`
- stroke extras: `thickness` (47), `cap` (48), `join` (49), `position` ('center'|'inside'|'outside'), `dash:
  { id, offset, offsetIsPercentage, dashes: [{ id, length, lengthIsPercentage }] } | null`, `trim: { id, start,
  end, offset, mode: 'sequential'|'synchronized' } | null`, `feather: { id, strength, offsetX, offsetY, inner } | null`

Colours are CSS strings (`#rgb`, `#rrggbb`, `#rrggbbaa`) in the working JSON; RML export converts to
`AARRGGBB`.

### Animation

- `animation = { id, name, fps, duration (frames), loop: 'oneShot'|'loop'|'pingPong', tracks: [{ objectId,
  property, keyframes }] }`.
- Keyframe: `{ frame, value, interp: 'hold'|'linear'|'cubic'|'cubicValue'|'elastic', ease }`.
  `ease` for cubic/cubicValue: `{ x1, y1, x2, y2 }`; for elastic: `{ easingValue: 'easeIn'|'easeOut'|'easeInOut',
  amplitude, period }`.
- **The START keyframe's `interp` shapes the segment to the next key** (Rive rule). Default when omitted:
  `hold` in RML semantics; in the clone's factories new keys default to `linear` for convenience, but imported
  RML keeps whatever it says.
- Sampling: `wrapTime(anim, frame)` applies loop mode; `sampleTimeline(anim, frame)` returns
  `{ [objectId]: { [property]: value } }`; the renderer overlays that map on authored values.
  `sampleKeyframes` is **order-independent** (it finds the min/max keys and the predecessor/successor by
  frame), so a track whose keys were inserted out of order still samples correctly; writers still store
  keys sorted by frame. Covered by a unit test in `rea\tests\scene-core.test.mjs`.
- Colour values interpolate channel by channel (hex strings parsed to RGBA); non-numeric, non-colour values hold.
- **Auto-key (editor, faithful to Rive).** In Animate mode, editing a layer transform property
  (`x, y, rotation, scaleX, scaleY, opacity`; not a pinned child-bone x) through `store.setProp`, the
  stage drag or arrow-key nudge calls `upsertKeyframe` at the playhead and focuses that track; it does
  **not** write the rest value. In Design mode the same edit writes the rest value. Non-layer properties
  (paints, gradient stops, vertex values) keep the older rule: write the authored value, and upsert a key
  only if the track already exists (or `forceKey` is passed).

### State machine / rigging

**M2 (done) - rigging.** Bones (`bone` nodes), IK constraints (`bone.ik`), skins on `points` paths
(`path.skin` + vertex `weights`) live in the same document; `rig.js` solves IK at render time
(`rc.ikRot`, the stored rotation is never overwritten) and deforms skinned vertices; `rml.js` exports
`<RootBone>`/`<Bone>`/`<IKConstraint>`/`<Skin>`/`<Tendon>`/`<Weight>`/`<CubicWeight>`. The v2 editor has the
bone tool, add-child-bone (Inspector + Hierarchy footer), IK target select + Invert + Strength (both
keyable on the IKConstraint id), multi-select "Bind skin" (auto weights, max 2 influences by default), skin
audit + Unbind. Validated against the official CLI: `rea/oracle/rig-1`, `rea/oracle/rig-ui` (editor-UI-built
rig) and rigged Kiko (`rea/oracle/kiko-idle|wave`).

**M2 follow-up (done) - constraints.** Translation, Rotation, Scale, Transform, Distance and Follow Path
constraints (`node.constraints`, runtime `constraints.js`) are applied to the world matrix after
`parentWorld * local`, in array order, reading the target's already-constrained world matrix; spaces,
limits, strength blending and chaining follow Rive's C++ / the CLI (162-case probe). With them the IK
strength is applied, IK strength + invertDirection are keyable, and every constraint is an animatable
object (its own id keys strength / distance / orient / originX/Y). The Inspector shows a Constraints
section with six add buttons and a card per constraint (target select, per-type fields, strength, delete);
the store exposes `addConstraint`, `updateConstraint`, `removeConstraint`, `constraintTargetOk`,
`sanitizeConstraint`. Notes: `docs/rive-spec-notes/m2-constraints.md`; oracle `rea/oracle/con-report.json`
(43 captures, avg 0.041); UI tests `rea/v2-tests/constraints.mjs` (123 checks), `conbinds.mjs` (86 checks).
Follow-ups closed since: **constraint data binds** - `constraint.binds = [{ property, vmId, propertyId,
converterId? }]` on `node.constraints[i]` and on `bone.ik`, bindable set `CONSTRAINT_BIND_PROPS` /
`constraintBindProps(type)` (strength 172 everywhere, invertDirection 174 for IK, distance 177,
follow-path distance/orient/offset 363/364/365, transform originX/Y 372/373, copyFactor 182,
copyFactorY 185, min/max 183/184/186/187; never targetId 173); **distance mode `'exact'`**;
**text-target constraint bounds** `constraintBoundsOf(node)`; **parent-space IK** (port of
`IKConstraint::solve1/solve2`, mirrors under negative parent scale; oracle doc `ikmirror`, mean 0.041);
**stage constraint links** (`window.__stage.links`: dashed connector + ring/crosshair + label pill on each
target of the selection, hidden targets draw nothing, clicking a ring selects that target). Not modelled:
image meshes, manual weight painting - see `m2-constraints.md` §14 and `m2-rigging.md` §8.

**M3 (done) - state machines, view models, listeners, joysticks and data binding.** `stateMachines[]`
replaces the legacy field: layers with Any/Entry/Exit, animation states (play a timeline, mix on
transition), 1D blend states (view-model/input source) and direct blend states (assigned weights, in
animation order, not normalised - the runtime implements Rive's sequential mixing), transitions with
conditions on deprecated inputs (`bool`/`number`/`trigger`) or view-model properties, per-state/per-transition
`fireEvent` actions, `StateMachineListenerSingle` listeners with pointer gestures (enter/exit/down/up/move/
click/dragStart/drag/dragEnd, pointer capture, `alignTarget`, `fireEvent`) and view-model changes, and
joystick controllers. `viewModels[]` + `defaultInstanceId` + instances feed conditions, blend sources,
binds (`binds` on any node or nested object advances type-agnostic overrides with an optional converter;
`artboard.binds` binds the background fill, reported under the reserved override key `ARTBOARD_FILL_ID`
and read through `artboardFill(doc, overrides)`, which lets the bound colour win over the authored
`artboard.fill`) and listener actions; the artboard carries `viewModelId` / `viewModelInstanceId`. **Drive
machines with view-model data** (Rive's modern route); inputs are supported for compatibility.
Data converters are complete on the runtime, exporter and UI (Converters section): `rangeMapper`
(clampLower/clampUpper, modulo, reverse, ease hold/linear/cubic/cubicValue/elastic — semantics probed
against CLI 1.16.0, cubicValue renders linear on a range mapper; the Ease select offers all five), `negate`,
`toNumber`, `toString` and `operationValue` (19 math ops). Transition mixing follows the
CLI-probed rules (probes `probe-mix.mjs`, `probe-mix-exit.mjs`, `probe-reset.mjs`): outgoing-only properties
keep following the outgoing clip and freeze into a per-layer held pose when the mix completes (the outgoing
clip is not advanced on the completing frame), incoming-only properties blend from the layer pose or the
document rest, both blend; exit-time transitions fire at the end of the frame in which the source clip's
time reaches the exit time (target entered at time 0 that frame, zero-duration chains resolve in the same
frame); state re-entry always restarts the clip at frame 0 (`reset` is exported for round-trip but does not
change clip time on CLI 1.16.0); runtime events are capped (default 1000, `opts.maxEvents`). Exported to RML
and validated against the official CLI: 70 pixel-diff captures across `button`, `blend`, `toggle`, `joy`,
`conv`, `mix`, `mixanim` and `bg` (average mean 0.013; the 26 converter/mix/mixanim/background-bind
captures are 0.000), plus three UI-authored projects compiled by the CLI with 0 errors (state machine,
converters, background-fill bind). Details, runtime semantics and gaps:
`docs/rive-spec-notes/m3-statemachine.md`.
Not modelled: global/nested view models, lists, enums, stateful components, multi-input or
gamepad/keyboard/focus listeners, converter selects on background-fill binds.

**M4 (done) - Kiko rebuilt through the editor's own tools, validated, interop.**
`rea\v2-tests\kiko-author.mjs` drives the built editor with real mouse/keyboard (13 phases: artboard,
backdrop, pen body, pen head, face, groups, fix rest pose, rig with 3 bones + Tail skin, reorder, Idle,
Wave, state machine + view model, export). A fresh full run takes **610.4 s** and exits 0 with a clean
console (`rea\captures\_kiko-author-full.log`). Export = `rea\oracle\kiko-ui-doc\kiko.json` (117119
bytes) + `scene.rml` (64600 chars); the official CLI compiles it to **8586 bytes, 0 errors, 0 warnings**.
`rea\v2-tests\kiko-validate.mjs` compares that doc against the reference Kiko by node name:
**3421 checks, 0 failed** (3376 structure + 45 pixels; `rea\oracle\kiko-ui-doc\validate\report.json`):
CLI(UI) vs CLI(generator) Idle mean 0.0003-0.0005, Wave switch mean 0.07-0.08; clone runtime vs CLI
Idle mean 0.39-0.40, Wave 0.43-0.44 (limits 0.6). Generator oracle refresh: 12 frames, mean
0.39-0.40. Interop stays as in M1-M3: RML export -> official CLI (offline, `--verify` for a runtime
build without output); `.riv` publish and `.rev` export need `rive login`, which this workspace does
not have (never asked for), so the clone never writes those formats and there is no RML importer.
Details and timings: `docs\rive-spec-notes\m4-authoring-interop.md`.

**M5 (done) - UX simplification + Motion Agent + Examples (local, deterministic).**
`src\editor\scene\agent.js` is a pure motion designer: `pickAgentPreset(prompt, fallback)` matches
whole words against 9 presets (`float, pulse, breathe, sway, spin, bounce, shake, fade, wave`) and
applies deterministic pacing words (slow x1.6 s / x0.8 intensity, fast x0.6 s, big x1.3, subtle x0.7,
loop/once); `planAgentMotion({ doc, targets, preset, prompt, intensity, duration, fps, loop,
animationName })` returns a plan `{ preset, matched, keyword, intensity, duration (frames), fps,
seconds, loop, animationName, targets, tracks, trackCount, keyCount, notes, summary }` whose tracks are
ordinary keyframes (x/y/rotation/scaleX/scaleY/opacity, cubic eases on start keys) **relative to each
target's rest pose**. Cyclic presets stagger layers, cut the pattern at frame 0 with a sampled key and
close it at the duration (first value, or the pattern's phase-1 value for `spin`), so every loop is
seamless; `fade` stays oneShot. `agentDefaultTargets(doc, bounds)` picks root layers, leaving out
backdrop-sized ones (w and h >= 85 % of the artboard, or either >= 92 %; falls back to all roots) and
bones. **It is not a neural network and calls no AI service.**
`store.agentApply(plan, { mode: 'new'|'current' })` writes the plan as one undo step: `new` adds a
uniquely named animation, `current` replaces the active animation's tracks for the plan's layers and
sets its duration/fps/loop. UI: top-bar **Agent** toggle opens the `AgentPanel` drawer (prompt + chips,
presets, intensity/duration sliders, target list, new/current destination, live summary + notes,
Generate, result card with Play/Undo that hides when its animation disappears); the **Examples**
popover loads `public\v2-kiko-example.json` (the UI-authored Kiko: 41 nodes, Idle 28 tracks / Wave 18,
state machine "Kiko", view model "Kiko VM") or a blank starter. `?agent=1` opens the drawer; `?demo=1`
loads Kiko into Animate mode on Idle and pre-fills the prompt `float` (it does not auto-generate);
`?doc=<url>` still loads any v2 JSON. Tests: `rea\tests\agent.test.mjs` (13) and
`rea\v2-tests\agent.mjs` (109 checks, exit 0; CLI oracle on the agent-authored Bounce doc: build 738
bytes 0/0, clone vs CLI mean 0.015-0.016, loop seam 0; Kiko + Float passes `--verify`).
Limits: keyword matching only (unmatched prompts fall back to the selected preset and say so in the
notes); presets animate layer transforms, not path vertices or bones.

## Core modules

| File | Responsibility |
| --- | --- |
| `constants.js` | blend mode table (name → canvas op → Rive id), fill rules, caps/joins, Rive property keys for RML |
| `easing.js` | cubic bezier solver (time and value variants), elastic, per-segment interpolation |
| `timeline.js` | colour parse/format, track sampling, loop wrapping, timeline helpers (upsert/remove/move key) |
| `geometry.js` | matrices, parametric shape + points path → cubic contours (incl. straight-vertex radius rounding per Rive `Path::buildPath` / `cornerControlDistance`), flattening, bounds, hit test, trim, dash |
| `paint.js` | paint source → canvas style (solid / linear / radial), stroke setup |
| `renderer.js` | scene draw (tree, draw order, opacity, blend, clips, fills, strokes with trim/dash/position, feather, image, text, two-pass skinned shapes, IK-driven bone poses), `artboardFill(doc, overrides)` (bound background fill wins over `artboard.fill`), bone glyphs, overlays settings, hit test (incl. bone glyphs) |
| `rig.js` | bones: weight packing/unpacking, Mat2D <-> RML attrs, IK solve (two-bone + look-at, per-bone strength blend, keyed invertDirection via `getIk`), skin deformation, auto weights, bind/unbind/audit |
| `constraints.js` | rigging constraints: `decompose`/`composeComponents` (Mat2D), `buildPathMeasure` (world-space follow-path measure), `constrainWorld` for translation / rotation / scale / transform / distance / followPath, `applyConstraints` |
| `statemachine.js` | state-machine runtime: pose mix + sequential blending, transitions/conditions, view models + converters + binds, listeners/pointer gestures/align, joysticks, events; `createMachineRuntime(doc, opts)`; `opts.startAnimation` selects a timeline when no machine exists |
| `rml.js` | RML exporter: tree, geometry, paints, bones/IK/skins/weights, animations, and M3 state machines (inputs, layers, animation + blend states, transitions + conditions, view-model conditions, listeners + actions, Events inside Artboard, ViewModels/instances/converters, Joysticks, DataBindContext/binds); `opts.startAnimation` picks the Entry state's animation |
| `agent.js` | M5 Motion Agent engine (pure): presets + keywords, deterministic plan of real keyframes relative to rest poses, default target selection. Not exported from `index.js`; import it directly (`../scene/agent.js`) |
| `document.js` | factories (document/node/geometry/paint/animation/keyframe/bone/constraint + M3 machine/state/transition/layer/listener/VM property/VM/converter/joystick/bind), `CONSTRAINT_LABELS`/`CONSTRAINT_DEFAULTS`, object lookup (`kind`: node/path/vertex/paint/source/text/ik/constraint), tree edits, legacy import |
| `index.js` | public surface |

## Rendering pipeline (one frame)

1. `overrides = sampleTimeline(anim, wrapTime(anim, frame))` (or `{}` for the static pose).
2. Build parent map + world matrices lazily (`worldMatrix(doc, id, overrides)`). Before the walk,
   `solveIKChains` computes a rotation override (`rc.ikRot`: boneId -> local rotation) for every bone with a
   valid `ik` constraint (blended from the FK rotation by `strength`, `invertDirection` from the overrides
   or authored value); `worldMatrix` uses it for bones and their descendants (the stored rotation is left
   untouched). A node's world matrix is then `parentWorld * local`, followed by its `constraints` in array
   order (`applyConstraints`; reads the target's world matrix, cycle-guarded by `worldStack`). A skinned
   shape's world matrix is its own node transform (used for paint space, bounds, hits); its geometry comes
   from the tendons.
3. Walk `artboard.children` **in reverse** (last = painted first); for each node:
   - opacity = parentOpacity × resolve(node, 'opacity'); skip when hidden or opacity ≤ 0.
   - group (`node`): save, apply local matrix, collect `clip` children → clip paths from source shapes' world
     matrices, recurse, restore.
   - `shape`: save, local matrix; contours from each geometry (cached per shape + property version);
     bbox from flattened contours; for each paint **in declaration order** (last = on top):
     fill or stroke with trim → dash → position → feather pipeline.
     **Skinned pass:** skinned `points` paths are deformed to artboard space by `skinnedPathWorldContours`,
     mapped back into the shape's local space (`* inv(shapeWorld)` - the runtime paints a skinned path with
     the shape's *current* world transform, CLI-verified), and painted with the same paints in local space.
   - `bone`: editor overlay only (glyph, IK marker, children). Bone children (nested bones, shapes) are drawn
     after the glyph.
4. Editor chrome (view transform, artboard background, selection, handles, pen draft) stays outside the core:
   `renderer.js` exports `drawArtboard(ctx, doc, opts)` in artboard space; the editor wraps it with view
   transform and overlays.

## Verification

- `node rea/tests/scene-core.test.mjs` - pure-math checks (54): bezier solver, interpolation direction,
  cubicValue units, loop wrapping, order-independent key sampling, colour interpolation, parametric contour
  geometry (bounds + point tests), trim/dash arc lengths, draw order, opacity multiply, object lookup.
- `node rea/tests/agent.test.mjs` - 13 checks for the M5 Motion Agent engine: preset shape, keyword
  matching + pacing modifiers, every preset's tracks (sorted, closed, moving, finite), stagger/cut keys,
  intensity/duration clamping, bone/unknown targets skipped, default backdrop exclusion, `restOf`.
- `node rea/tests/rig.test.mjs` - 22 checks: weight packing, Mat2D attrs, IK solve, skinning, auto weights,
  bind/unbind/audit, IK parent-space mirroring under a negatively scaled parent bone.
- `node rea/tests/constraints.test.mjs` - 75 checks: `decompose`/`composeComponents` vs `Mat2D`, every
  constraint type against the CLI-probed numbers (translation factors/offset/clamps/spaces, rotation factor
  and the half-turn-centred clamp window, scale factors and per-axis clamps, transform blend, distance
  closer/further/exact/strength, follow-path percentages / orient / offset / strength / world-space measure
  / closed paths / multi paths / path-id targets / non-path targets / spaces), constraint ordering and
  chaining, hidden target no-op, constraint animatable-object registry, keyed strength/distance/orient,
  IK strength blend + keyed `invertDirection` on `ik.id`, RML emission + keyed objects, id assignment,
  exact-mode distance, text-target constraint bounds, the bindable-property set (`constraintBindProps`).
- `node rea/tools/constraint-oracle.mjs --diff` - constraint oracle: 43 CLI captures over `basic` (9),
  `follow` (11), `ik` (9), `ikmirror` (7) and `binds` (7) (average mean diff 0.041 vs the clone's renderer,
  every capture <= 0.13% pixels over 24/255); writes `rea/oracle/con-report.json` and
  `rea/oracle/con-{basic,follow,ik,ikmirror,binds}/`; needs 4183.
  `rea/tools/probe-constraints.mjs` is the CLI-only probe (162 cases, 0 unexpected failures,
  `rea/captures/_probe-constraints/results.json`) that pinned the constraint formulas.
- `node rea/tests/statemachine.test.mjs` - 35 checks: pose mixing (legacy 3-arg + base-aware 4-arg
  `mixPoses`, `subtractPose`), sequential blend weights and the 1D fixed point, converters (range-mapper flag
  order, modulo/reverse/hold/cubic/elastic, cubicValue linear, all 19 math ops, NaN/Infinity pass-through),
  RML export of converter flags + nested interpolators + operationValue, transition timing (mix duration,
  zero-duration chains, early exit, pauseOnExit, exit time in ms/% firing at the end of the frame that
  reaches it, restart-on-entry for `reset` false/true and same-frame bounces), CLI-probed held-pose mixing
  (hold scene, anim scene frame-by-frame incl. the completing-frame freeze and re-entry), `fireEvent`
  actions, runtime event cap (`maxEvents`, default 1000, 0 uncapped, reset), deprecated inputs, listeners +
  pointer gestures (incl. artboard-level wildcards and drag/alignTarget), joysticks (`handleSourceId`,
  scrubbing), view-model instances and data binds, data-bind-over-state-pose precedence, background-fill
  binds (`artboard.binds` → `ARTBOARD_FILL_ID`, `artboardFill` fallbacks, instance switches, dangling
  refs, the opened-background RML form with `DataBindContext` key 37 and the unchanged unbound line).
- `node rea/tests/oracle-check.mjs` - 19 checks: RML exports and oracle captures for the M1/M2 sample scenes.
- `node rea/tools/sm-oracle.mjs` - M3 oracle: 70 CLI captures across `button`, `blend`, `toggle`, `joy`,
  `conv`, `mix` (13), `mixanim` (22) and `bg` (6) (average mean diff 0.013 vs the clone's renderer; `conv`,
  `mix`, `mixanim` and `bg` 0.000 on every case); needs the 4183 static server. `node rea/tools/probe-converter.mjs
  [--only=range|range2|op|prec|interp]` is the converter probe that pinned the semantics (writes
  `rea/captures/_probe-conv/results.json`); `probe-mix.mjs` (77 cases), `probe-mix-exit.mjs` (mix durations
  150/180/200/240 ms), `probe-reset.mjs` (exit-time timing, re-entry) and `probe-bgfill.mjs` (8 cases,
  background-fill bind + the CLI's "no default state machine → --data refused" quirk) are CLI-only probes
  that pinned transition mixing, timing and background binds.
- `node rea/v2-tests/statemachine.mjs` - State-mode UI end-to-end with real mouse/keyboard, exports RML from
  the editor, runs the official CLI on it (0 errors) and pixel-compares the clone and CLI frames.
- `node rea/v2-tests/converters.mjs` - 27 checks: authors a Math converter (`atangent2`, value 2) and a
  range mapper with clamp/modulo/reverse through the Converters section, exports RML (asserted against the
  download string) and compiles it with the official CLI (0 errors); checks the Ease select lists
  hold/linear/cubic/cubicValue/elastic and reveals the matching inputs (cubicValue shows the renders-linear
  hint); writes `rea/oracle/conv-ui-doc/`.
- `node rea/v2-tests/constraints.mjs` - 123 checks: draws an ellipse (target) and a rect (follower), adds
  all six constraint types from the Inspector, targets them, checks world transforms through the scene
  module and stage pixels, keys the target X and the constraint's Strength in Animate mode, checks the
  exported RML (one element per type, keyed strength on the constraint id), deletes cards (tracks cleaned
  up, transforms restored) and compiles the editor-built snapshot with the official CLI (0 errors; clone vs
  CLI at frame 15 mean 0.008); session 2 drives IK Strength and keyed Invert / Strength on the rig
  document and checks the keyed strength 0.5 pose equals an authored 0.5 solve.
- `powershell -NoProfile -File rea/run-regression.ps1 [-Only pure|oracle|ui]` - runs the whole regression
  (pure suites, both pixel oracles, all UI tests, restarting the 4182/4183 servers before each UI/oracle
  run) and writes `rea/captures/_reg-<name>.log` + `rea/captures/_regression-summary.txt`. Last full run:
  pure 75/22/54/35/13/19, oracles 70 captures avg 0.013 and 43 captures avg 0.041, UI 23/29/64/27/54/109/
  19/71/86/123 (ten UI tests incl. `conbinds.mjs`) - all pass.
- `node rea/v2-tests/bgbind.mjs` - 71 checks: binds the artboard background fill to a view model colour
  property through the Data Binding section, drives it from the preview colour control and checks the live
  override + real stage pixels, unbinds/rebinds (view model reused), exports RML (one `DataBindContext`
  key 37 on the opened background) and compares official CLI pixels without `--data` and with
  `--data=Color=FF3366` / mid-run `--data=Color=00FF00`; writes `rea/oracle/bg-ui-doc{,.json}`.
- `node rea/v2-tests/agent.mjs` - M5 UI end-to-end (109 checks): draw, prompt -> preset, sliders by real
  drag/keys, generate Bounce (new animation) and Fade (into current), play, undo/redo, Examples -> Kiko,
  `/editor?agent=1&demo=1` (Kiko + Float), then CLI oracle on the agent-authored docs.
- `node rea/v2-tests/kiko-author.mjs` + `node rea/v2-tests/kiko-validate.mjs` - M4: author Kiko through
  the editor UI (13 phases, ~10 min) and validate the exported doc against the reference (3421 checks:
  3376 structure + 45 pixels; needs `:4182`/`:4183` for the clone part). `--no-pixels` / `--no-clone`
  shorten the run. Report: `rea/oracle/kiko-ui-doc/validate/report.json`.
- Visual: each slice gets a capture through the harness (`rea/v2-tests/{ui-smoke,kiko,rig}.mjs`) and, where
  the formats overlap, the same scene is authored as `.rml` and rendered with `rive <dir> --screenshot` as
  the oracle.

## Migration plan (editor UI)

1. [core] land `src/editor/scene/*` + tests (this step).
2. [viewer] `src/editor/scene-view.js` - canvas wrapper used by Editor.jsx and the player: view transform,
   `drawArtboard`, overlays; verify with a capture of a scene built in code from the RML triangle sample.
3. [tree] layer list → scene tree: groups, shapes, clip entries; selection by node id; drag reorder
   front/back; visibility/lock.
4. [tools] rect/ellipse/polygon/star/triangle, **pen with cubic handles** (drag to pull handles, click for
   straight, alt to break, close on first point), direct-select node/handle editing, add/delete vertex.
5. [paint] fill/stroke panels: colour, gradient stops editor, thickness/cap/join, dash, trim, blend mode,
   fill rule; clipping (pick source as mask).
6. [timeline] per-property tracks on any object (x/y/rotation/scale/opacity + geometry + paint + gradient
   stop colour...), custom cubic ease editor, hold/linear/cubic/cubicValue/elastic, fps and loop mode.
7. [rig] bones UI over the new tree, IK constraints, weights and mesh deformation (M2).
8. [state] layers, conditions, listeners, blend states, data binding (M3 - **done**: State mode with graph
   editor, preview column, inputs/events/view models/converters/listeners/joysticks/binds; see
   `docs/rive-spec-notes/m3-statemachine.md`).
9. [interop] RML import/export for the subset above; compare against `rive --screenshot`; `.riv` via CLI.
10. [character] rebuild Kiko through the editor's own tools (M4) and validate with the official CLI; then
    UX simplification + AI layer (M5) - **done**: `kiko-author.mjs` + `kiko-validate.mjs` (M4, 3421
    checks), `agent.js` + `AgentPanel.jsx` + Examples + `?agent=1` / `?demo=1` (M5).
