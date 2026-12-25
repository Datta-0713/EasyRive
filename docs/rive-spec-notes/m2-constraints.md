# M2 follow-up spec notes - rigging constraints

Sources, in order of authority for this repo:

1. the official Rive CLI 1.16.0, probed directly with `rive schema <Type>` and 162 rendered probe cases
   (`rea/tools/probe-constraints.mjs` -> `rea/captures/_probe-constraints/{results.json,out.log,p-*}`);
2. the rive-runtime C++ reference saved in `rea/captures/_ref/rive-runtime/` (`src__constraints__*.cpp`,
   `src__math__mat2d.cpp`, `src__math__path_measure.cpp`, `src__math__contour_measure.cpp`,
   `src__transform_component.cpp`, `include__rive__...`). It is reference text only, not a checkout;
   `transform_space_constraint.cpp` is header-only (404 on GitHub) and was reconstructed from the header;
3. the official CLI docs `rigging.md` (constraint overview, "DistanceConstraint modes").

Everything marked **CLI-verified** was read back from CLI screenshots of probe projects or matched by the
constraint oracle (`rea/tools/constraint-oracle.mjs`, 43 captures, average pixel diff 0.041/255).

Runtime: `src/editor/scene/constraints.js` (`CONSTRAINT_TYPES`, `decompose`, `composeComponents`,
`wrapAngleDiff`, `buildPathMeasure`, `constrainWorld`, `applyConstraints`).
Model: `src/editor/scene/document.js` (`CONSTRAINT_LABELS`, `CONSTRAINT_DEFAULTS`, `createConstraint`).
Exporter: `src/editor/scene/rml.js` (`CONSTRAINT_TAGS`, `emitConstraints`). Unit tests:
`rea/tests/constraints.test.mjs` (75). UI tests: `rea/v2-tests/constraints.mjs` (123 checks), `conbinds.mjs` (86 checks).

## 1. Schema facts (`rive schema`, CLI 1.16.0)

| Type | typeKey | Extends | Own / inherited properties (key, default) |
| --- | --- | --- | --- |
| `Constraint` (abstract) | 79 | `Component` | `strength` (**A**B, 172, 1.0) - "0 means off. 1 means fully constraining." |
| `TargetedConstraint` (abstract) | 80 | `Constraint` | `targetId` (173) |
| `TransformSpaceConstraint` (abstract) | - | `TargetedConstraint` | `sourceSpaceValue` (179, `world`: 0 / `local`: 1), `destSpaceValue` (180, `world` / `local`) |
| `TransformComponentConstraint` (abstract) | - | `TransformSpaceConstraint` | `minMaxSpaceValue` (195, `world`/`local`), `copyFactor` (**B**, 182, 1), `minValue` (**B**, 183, 0), `maxValue` (**B**, 184, 0), `offset` (188, false), `doesCopy` (189, true), `min` (190, false), `max` (191, false) |
| `TransformComponentConstraintY` (abstract) | - | `TransformComponentConstraint` | `copyFactorY` (**B**, 185, 1), `minValueY` (**B**, 186, 0), `maxValueY` (**B**, 187, 0), `doesCopyY` (192, true), `minY` (193, false), `maxY` (194, false) |
| `TranslationConstraint` | 87 | `TransformComponentConstraintY` | (inherits everything above) |
| `RotationConstraint` | 89 | `TransformComponentConstraint` | (inherits; no Y properties) |
| `ScaleConstraint` | 88 | `TransformComponentConstraintY` | (inherits everything above) |
| `TransformConstraint` | 83 | `TransformSpaceConstraint` | `originX` (**AB**, 372, 0), `originY` (**AB**, 373, 0) |
| `DistanceConstraint` | 82 | `TargetedConstraint` | `distance` (**AB**, 177, 100), `modeValue` (178, `closer`: 0 / `further`: 1 / `exact`: 2) |
| `FollowPathConstraint` | 165 | `TransformSpaceConstraint` | `distance` (**AB**, 363, 0), `orient` (**AB**, 364, true), `offset` (**B**, 365, false) |
| `IKConstraint` | 81 | `TargetedConstraint` | `invertDirection` (**AB**, 174, false), `parentBoneCount` (175, 0) |

`A` = animatable, `B` = bindable (see `docs/rive-spec-notes/m3-schema-raw.txt` for the flag dump). Animatable
constraint properties modelled by the clone (`animatableProps('constraint', con)`):

| Constraint | Keyable properties |
| --- | --- |
| translation / rotation / scale, IK | `strength` |
| transform | `strength`, `originX`, `originY` |
| distance | `strength`, `distance` |
| followPath | `strength`, `distance`, `orient` |
| IKConstraint (kind `'ik'`) | `strength`, `invertDirection` |

All of them are bindable in Rive (`B`); constraint data binds are implemented - see section 12.

## 2. RML shapes the exporter emits

Constraints are **child elements of the component they constrain**, like RML components in general:

```xml
<Shape x="110" y="350" name="Rect" id="0:6">
  <TranslationConstraint targetId="0:2" copyFactor="0.5" strength="0.2" name="Translation" id="0:8"/>
  <DistanceConstraint targetId="0:2" distance="180" modeValue="further" name="Distance" id="0:9"/>
  <FollowPathConstraint targetId="0:4" distance="0.5" orient="false" offset="true" name="Follow Path" id="0:10"/>
  <Rectangle width="60" height="40" name="Path" id="0:7"/>
  ...
</Shape>
```

Rules pinned by the CLI probes:

- `targetId` is the RML element id of the target component (`@@REF:<docId>@@` in the exporter until ids are
  known; a target declared after the constrained element is fine). A **dangling `targetId` is a CLI build
  error** (`[rml] targetId=...`, "rive build failed ... 1 errors"); the clone's exporter skips a constraint
  whose target is not exported (hidden/unexported) and writes an HTML comment instead.
- Enum attributes accept names: `sourceSpaceValue="local"`, `destSpaceValue="local"`, `minMaxSpaceValue="local"`,
  `modeValue="further"` (`closer` is the default and is omitted).
- `rotation`, `minValue`, `maxValue` on a RotationConstraint are **radians**. Translation min/max are in the
  minMaxSpace frame (artboard pixels by default).
- `copyFactorY` / `doesCopyY` / `minY` / `maxY` / `minValueY` / `maxValueY` exist on translation and scale
  only. Defaults are omitted (`copyFactor` 1, `doesCopy` true, `offset` false, `orient` true, `strength` 1,
  `distance` 100 for DistanceConstraint / 0 for FollowPathConstraint).
- `FollowPathConstraint` may target a `Path` element directly (a single path) or a `Shape` (all its paths).
- `IKConstraint` stays inside the bone it belongs to; with an `id` it is an animatable object (section 7).
- A constraint can sit on bones too (the exporter calls `emitConstraints` inside `emitBone`).

## 3. Evaluation model

- Constraints run **after** `world = parentWorld * local`, at render time, one after another in child
  (array) order. Each one receives the node's current world matrix and returns a new one
  (`applyConstraints`, `renderer.js` `worldMatrix`).
- A constraint reads its target's **already-constrained** world matrix (the renderer resolves targets
  lazily while walking the tree). A target constrained later in document order still resolves through the
  lazy walk, so chains `G -> M -> T1` settle (probe `ordering`).
- Reading a target that is an ancestor of the constrained node, or the node itself, sees that node's
  **pre-constraint** world matrix (recursion guard `worldStack`), so a self-target behaves like "before my
  own constraints ran".
- Children see their parent's **constrained** world (`parent constrained: P->T1, child G local (100,80)`
  lands at the parent's constrained position plus the local offset: probe `ordering`).
- A `visible === false` (collapsed) target makes the constraint a **no-op** (probe: hidden target).
  A missing target: transform / distance / followPath do nothing; translation, rotation and scale also do
  nothing (translation with no target still applies its clamps to its own position).
- `decompose` / `composeComponents` are `Mat2D::decompose` / `Mat2D::compose`:
  `rotation = atan2(xy, xx)`, `scaleX = hypot(xx, xy)`, `scaleY = det / scaleX`,
  `skew = atan2(xx*yx + xy*yy, xx^2 + xy^2)`. `compose` adds skew linearly (`yx += xx*skew`,
  `yy += xy*skew`), so sheared matrices do not round-trip - they do not in Rive either.
- Angles use `wrapAngleDiff` (shortest arc, `(-PI, PI]`).

### 3.1 Spaces

- `sourceSpaceValue = local`: the target is read in its **parent's frame**: `inv(parentWorld(T)) * world(T)`.
- `destSpaceValue = local`: the computed result is expressed relative to the constrained node's parent and
  then mapped through `parentWorld(G)` (`world = parentWorld(G) * result`).
- `minMaxSpaceValue = local`: the min/max clamps are applied in the node's parent frame (translate the
  candidate into the parent frame, clamp, map back).
- World/world is the default and the only combination the Inspector exposes outside the "Spaces & limits"
  fold-out.
- Probe section `translationSpaces` (24 cases) pins all four combinations with a rotated / scaled parent and
  target (`PG(60,50) PT(20,10)`: none `(100,70)`, world/world `(180,70)`, source-local `(160,60)`,
  dest-local `(240,120)`, local/local `(220,110)`; rotated parent: dest-local results are mapped through the
  parent's rotation). `followPathSpaces` (5 cases) shows the same for path targets.

## 4. Per-type semantics (formulas as implemented and CLI-probed)

Notation: `A` = the node's current world matrix (`decompose(A)` = `A.x, A.y, A.rot, A.sx, A.sy`),
`T` = target world matrix (after sourceSpace), `local` = the node's authored local transform
(`x, y, rotation, scaleX, scaleY`), `s = strength` (propReader: timeline override first, then authored).

### Translation (`TranslationConstraint`)

- `B.x = doesCopy ? T.x * copyFactor + (offset ? local.x : 0) : (destLocal ? 0 : A.x)`
  `B.y = doesCopyY ? T.y * copyFactorY + (offset ? local.y : 0) : (destLocal ? 0 : A.y)`
- `destLocal` maps `B` through the node's parent world. `offset` adds the node's **own authored local
  position** in the destination frame (not its constrained world position).
- Clamp: `max` first (`B.x > maxValue -> maxValue`), then `min` (`B.x < minValue -> minValue`); same for Y.
- Result: world position `lerp(A.pos, B, s)`, rotation / scale untouched.
- Probe `translation` (24): default `(300,220)`; copyFactor 0.5 -> `(150,220)`; doesCopy false ->
  `(100,220)`; offset -> `(400,300)` (own local 100,80 added); copyFactor 2 + offset -> `(700,300)`;
  strength 0.25 -> `(150,115)`; min 400 -> `(400,220)`, max 250 -> `(250,220)`; target scale irrelevant;
  scaled node keeps its own scale.

### Rotation (`RotationConstraint`)

- `B.rot = doesCopy ? T.rot * copyFactor + (offset ? local.rotation : 0) : (destLocal ? 0 : A.rot)`.
- `destLocal` / `minMaxSpace=local`: compose `B`, multiply by the parent world (or its inverse), decompose.
- Clamp (half-turn-centred window, CLI-probed):
  `center = (min && max) ? (min+max)/2 : max ? max : min`; `r = B.rot - center` wrapped into `(-PI, PI]`;
  `r += center`; then `r = min(r, max)` if max enabled and `r = max(r, min)` if min enabled.
- Result: `rot = A.rot + wrapAngleDiff(B.rot - A.rot) * s`; position, scale and skew untouched.
- Probe `rotation` (12): target rot 30 deg -> 30.01; copyFactor 0.5 -> 15; copyFactor 2 -> 60; offset ->
  50.03 (own local 20 deg); doesCopy false -> 20.04 (unchanged); strength 0.5 -> 24.98; min 0.7 rad with
  target 0.5 rad -> 40.1 deg; max 0.4 -> 22.99 deg; copyFactor 0.5 + offset -> 34.95 deg.

### Scale (`ScaleConstraint`)

- `B.sx = doesCopy ? T.sx * copyFactor * (offset ? local.scaleX : 1) : (destLocal ? 1 : A.sx)`;
  `B.sy` likewise with `copyFactorY` / `doesCopyY` / `local.scaleY`.
- Clamps: X against `minValue`/`maxValue` with `min`/`max`; Y against `minValueY`/`maxValueY` with
  `minY`/`maxY`.
- Result: `sx = lerp(A.sx, B.sx, s)`, `sy = lerp(A.sy, B.sy, s)`; rotation, position, skew untouched.
- Probe `scale` (12): target scale (2, 0.5) -> (2.001, 0.5); copyFactor 0.5 -> (1, 0.5); copyFactorY 2 ->
  (2, 1); offset -> (3, 0.376) = (2*1.5, 0.5*0.75); doesCopy false -> (1.5, 0.5); doesCopyY false ->
  (2, 0.75); strength 0.5 -> (1.753, 0.625); min 1.5 -> (2, 0.5); max 0.75 -> (0.754, 0.5).

### Transform (`TransformConstraint`)

- Target required. `B = world(T)` (source local / dest local remap as in 3.1).
- Decompose both and blend: `x`, `y`, `sx`, `sy`, `skew` linearly, rotation by shortest arc:
  `rot = A.rot + wrapAngleDiff(B.rot - A.rot) * s`; compose.
- `originX` / `originY` are meant to shift the copy anchor by the target's constraint bounds; plain shapes
  and nodes have an empty constraint-bounds box, so the attributes are **inert** in CLI probes
  (`origin-0.5` identical to default; target Shape with origin 0.5 identical). They are exported and
  keyable.
- Probe `transform` (6): default lands exactly on the target `(300,220, rot 30, scale 2 x 0.5)`;
  strength 0.5 -> `(210,160, rot 25.01, 1.747 x 0.625)`; strength 0.25 -> `(165,130, 22.51, 1.623 x 0.686)`.

### Distance (`DistanceConstraint`)

- Target required. `d = |A.pos - T.pos|`. Mode `closer` (0): no-op when `d < distance`; `further` (1):
  no-op when `d > distance`; `exact` (2): always applies. `d < 0.001` -> no-op.
- New position `T.pos + (A.pos - T.pos) * (distance / d)` (radial projection onto the circle of radius
  `distance` around the target), blended with strength: `lerp(A.pos, projected, s)`.
- Rotation / scale untouched.
- Probe `distance` (13), target `(300,220)`, node `(120,100)`, `d = 216.33`: closer 100 -> `(216.71,164.47)`;
  closer 300 -> unchanged; closer 216.33 -> unchanged; further 300 -> `(50.25,53.57)`; further 100 ->
  unchanged; exact 100 -> projected; exact 300 -> projected; exact 0 -> snaps onto the target `(300,220)`;
  closer 100 at strength 0.5 -> `(168.39,132.29)`; further 300 at strength 0.25 -> `(102.75,88.43)`.

### Follow path (`FollowPathConstraint`)

- Target required; a **Shape** (all its paths, in order) or a single **Path** element.
- The target's local cubic contours are transformed by the target's **world** matrix and then measured -
  the CLI measures the path in **world space** (probe: target scaled (2, 0.5) at (300,250): d 0.5 lands at
  `(425, 90)`; a parented, rotated target keeps its parent's rotation in the orient angle). This differs
  from the rive-runtime `main` C++ (`FollowPathConstraint::constrain` measures in the path's local space);
  the clone follows the CLI.
- Measure: flatten cubic contours (tolerance 0.25), concatenate the parts in order, `total` = sum of
  lengths. `distance` is a **percentage** of the total: `p = distance mod 1` (negative wrapped up); an
  integer non-zero multiple of 1 maps to `p = 1` (end of the last part). `distance = 0` -> start of the
  first part; `1.25` = `0.25`; `-0.25` = `0.75`; `2` = end. A closed path's end equals its start
  (`closed d1` lands on `(140,150)`).
- `orient` (default true): `rotation = targetWorldRot + wrapAngleDiff(tangentAngle - targetWorldRot) * s`
  where the tangent is the direction of the flattened segment at that point. `orient = false`: the node
  keeps its own world rotation.
- Position: the world point on the path at `p`; `offset` adds the node's own authored local `(x, y)`
  (`offset d0.5 -> (370,230)` for own local `(100,80)` on the `(270,150)` path point). Blended with
  strength from the node's own world position (`d0.75 strength 0.5 -> (200,132.5)`).
- Scale and skew of the node are kept (the target's scale only shapes the path geometry).
- `sourceSpaceValue = local`: the whole computed path frame is mapped by the target's parent inverse;
  `destSpaceValue = local`: the result is mapped through the node's parent world.
- A target that is a plain Node / Group (not a path target) copies the target's world transform instead:
  position and (when `orient` is on) rotation = target world rotation regardless of strength, scale stays
  the node's own; `orient=false` keeps the own rotation (`target = Node` probes).
- Probe `followPath` (42): open rect-like polyline `(140,150)->(300,150)->(300,250)` with start
  `(100,80) rot 20`: d 0 -> `(140,150)`, 0.25 -> `(205,150)`, 0.5 -> `(270,150)`, 0.75 -> `(300,185)`,
  1 -> `(300,250)`; orient on d 0.75 rot 90 (tangent down); d 0.75 strength 0.5 -> `(200,132.5) rot 45.05`;
  target rot -45: `(547.44,172.05) rot -44.99`. Two paths: percentages run across both (rect 160 + polyline
  260). `isClosed` omitted on a PointsPath means open (CLI default).

## 5. Ordering, chaining, cycles (probe `ordering`, 14 cases)

- `[T1, T2 strength 0.5]` -> the second constraint blends from the **first one's result**:
  `(200,160)` = lerp((300,220), (100,80), 0.5)... i.e. result of T1 is `(300,220)`, T2 then blends toward
  target 2 `(100,80)`.
- `[T2 strength 0.5, T1]` -> `(300,220)`: T1 runs last and overwrites the position.
- A constrained parent carries its children; a child with `destSpace=local` constraints is mapped through
  the constrained parent.
- Chain `G -> M -> T1` and `G -> T1` with T1 itself constrained both resolve to the same final point.

## 6. IK strength blend + keyed IK properties (`IKConstraint`)

- `strength` (0..1) blends **each bone of the chain** from its authored / keyed FK local rotation toward
  the solved local angle by the shortest arc: `from + wrapAngleDiff(to - from) * strength`. Strength 0 is
  plain FK; 1 is the full solve. **CLI-observed**: the blend is stateless - repeating `--advance` frames
  does not make the arm creep toward the solve; the rive-runtime C++ has a `holdsOurSolve` creep term, but
  the runtime rebuilds bone transforms from the authored values every frame, which neutralises it.
- Probe `ikStrength` (arm band centroid): strength 1 `(173.38, 224.40)`, 0.75 `(191.43, 223.14)`,
  0.5 `(207.89, 217.82)`, 0.25 `(220.65, 207.33)`, 0 `(230.37, 193.89)`.
- Because each bone is blended from its own FK angle, the chain's final tip is **not** a linear
  interpolation of the FK and full-solve world positions - test authors should compare against the same
  solver at the same strength, not against a closed-form midpoint.
- `IKConstraint` is an animatable object in the clone: `bone.ik = { id, name, targetId, parentBoneCount,
  invertDirection, strength }`; `id` (`'ik'` prefix) keys `strength` (KeyFrameDouble) and `invertDirection`
  (KeyFrameBool). RML: `<IKConstraint targetId="..." parentBoneCount="1" [strength="..."] name="IK"
  id="0:N"/>`; the id is registered in `idMap` / `kindOf` `'ik'` so timeline tracks emit `<KeyedObject
  objectId="0:N"><KeyedProperty property="strength">...` and `property="invertDirection"` with
  `KeyFrameBool`.
- Oracle `con-ik` keys both `strength` and `invertDirection` on the IKConstraint and an animated look-at
  strength; 9 frames, mean 0.020-0.031. The UI-built keyed rig (strength 1 -> 0.5, invert false -> true)
  compiles in the CLI with 0 errors.

## 7. Constraint oracle (official CLI 1.16.0 vs clone renderer)

`node rea/tools/constraint-oracle.mjs --diff` (needs 4183) -> `rea/oracle/con-report.json`,
`rea/oracle/con-{basic,follow,ik}/{cli,clone,diff}-fNNN.png`, docs `rea/oracle/con-{basic,follow,ik}.json` +
project folders; log `rea/captures/_con-oracle.log`.

| Doc | What it covers | Frames | Mean diff (/255) | >24 |
| --- | --- | --- | --- | --- |
| `basic` | Translation / Rotation / Scale / Transform / Distance constraints, a constrained parent, a chained constraint, one animated target (position, rotation, scale keyed) | 9 | 0.031 - 0.044 (avg 0.039) | <= 0.09% |
| `follow` | FollowPath on a closed ellipse under a rotating parent (world-space measuring), on an open cubic points path, orient on/off, strength < 1 | 11 | 0.053 - 0.057 (avg 0.055) | <= 0.07% |
| `ik` | Rig test arm with keyed IK strength + keyed invertDirection, animated look-at strength | 9 | 0.020 - 0.031 (avg 0.026) | <= 0.07% |
| `ikmirror` | Default chain, inverted chain and look-at chain under a parent bone at scale -1 (two-bone IK mirroring) | 7 | 0.038 - 0.044 (avg 0.041) | <= 0.12% |
| `binds` | View-model number/boolean binds on strength, copyFactor, distance, orient, invertDirection, follow-path distance, transform originX/Y (inert on shapes) + one unbound `exact`-mode distance | 7 | 0.041 - 0.043 (avg 0.042) | <= 0.07% |

**Average over 43 captures: 0.041/255.** Every capture compiled with `0 errors`. The `con-ik` diff image at
frame 30 shows only edge anti-aliasing. The editor-built snapshot in `rea/v2-tests/constraints.mjs`
(`rea/oracle/con-ui-doc.json`, translation 0.2 + keyed target X + keyed strength) compiles in the CLI with
0 errors and matches at frame 15 with mean 0.008.

The render harness logs a harmless `Failed to load resource ... 404` per document (the dev harness's
missing favicon); it does not affect the captures.

## 8. Clone document model

```jsonc
// node.constraints = [...] in child order (any non-clip node, incl. bones)
{ "id": "con...", "type": "translation",        // translation | rotation | scale | transform | distance | followPath
  "name": "Translation", "targetId": "n..." | null,
  "strength": 1, "sourceSpace": "world" | "local", "destSpace": "world" | "local",
  // translation / rotation / scale:
  "copyFactor": 1, "copyFactorY": 1, "doesCopy": true, "doesCopyY": true, "offset": false,
  "min": false, "max": false, "minValue": 0, "maxValue": 0,
  "minY": false, "maxY": false, "minValueY": 0, "maxValueY": 0, "minMaxSpace": "world" | "local",
  // transform: "originX": 0, "originY": 0
  // distance: "mode": "closer" | "further", "distance": 100
  // followPath: "distance": 0, "orient": true, "offset": false
}
```

- `CONSTRAINT_DEFAULTS` in `document.js` holds exactly these defaults; `createConstraint(type, props)`
  assigns `id = newId('con')` and the label name.
- Every constraint is an **animatable object**: `forEachObject` emits `{ id: con.id, kind: 'constraint',
  obj: con, node, owner }`, so `findObject(doc, conId)` / `findTrack(anim, conId, 'strength')` work;
  `animatableProps('constraint', con)` = section 1 table. `ensureIds` gives legacy constraints ids.
- `duplicateNode` copies constraints with fresh ids; `removeNode` drops them together with the node;
  removing a constraint (UI) also removes tracks keyed on its id.
- RML export: `emitConstraints` skips constraints without a valid exported target (comment) and records
  `skipped` entries; `targetId` is resolved through `ref()`; enum values are emitted as names.

## 9. Editor authoring surface (v2 UI)

Inspector -> **Constraints** section (every selected non-clip node): one card per constraint
(`[data-sm="constraint-card"][data-con-type="<type>"]`, `data-con-id`, `data-con-name`) with the name field,
a type badge, a delete button (`[data-sm="del-constraint"]`), a **Target** select
(`[data-sm="constraint-target"]`; None + valid targets, never self or descendants) and per-type fields:

| Type | Fields in the card |
| --- | --- |
| translation | Copy X / Copy Y / Offset checkboxes, Copy factor X, Copy factor Y; fold-out: source/dest space, Min X, Max X, Min Y, Max Y, limits space |
| rotation | Copy rotation, Offset, Copy factor (0.5 = half the target rotation); fold-out: spaces, Min angle, Max angle (radians) |
| scale | Copy X / Copy Y / Offset, Copy factor X, Copy factor Y; fold-out: spaces, Min/Max X/Y |
| transform | Origin X / Origin Y, source/dest space |
| distance | Mode (Closer / Further), Distance |
| followPath | Distance (0..1), Orient (with diamond), Add own offset, source/dest space |
| all | Strength (0..1, keyable) |

- Add buttons `[data-sm="add-constraint-<type>"]` (six) append a constraint with Rive defaults and a unique
  name ("Translation", "Translation 2", ...). If another layer is selected, it becomes the default target
  when it is valid (`constraintTargetOk`).
- Animatable props go through `store.setProp(con.id, prop, v)`: in Animate mode a new key is upserted when
  the track already exists (or with `forceKey`), authored value also updated; the Inspector diamond
  (`Row objId prop`) calls `store.toggleKey(con.id, prop)` at the playhead. Everything else goes through
  `store.updateConstraint(nodeId, conId, patch)` which sanitises (`sanitizeConstraint`: known keys only,
  bools coerced, spaces `'world'|'local'`, `mode` `'closer'|'further'`, strength clamped 0..1, target
  re-validated).
- `store.removeConstraint(nodeId, conId)` removes the constraint, its tracks and clears the keyframe
  selection.
- IK (bone Inspector "Bone & IK"): target select `[data-sm="ik-target"]`, Bones up, **Invert** (checkbox
  with a diamond; keyed `invertDirection`), **Strength** (`#ik-strength`, 0..1 step 0.05, diamond keyed on
  `ik.id`). `store.setIK` validates the target, clamps strength, assigns `id`/`name`; removing an IK
  constraint drops its tracks.
- `rea/v2-tests/constraints.mjs` (123 checks, real mouse/keyboard): draws an ellipse + rect, adds and
  targets every constraint type, checks world transforms with the scene module and stage pixels, keys the
  target X and the constraint's Strength through the Inspector, exports RML (one element per type, keyed
  strength on the constraint id), deletes cards and checks tracks + transforms are cleaned up, compiles the
  snapshot with the CLI and compares frames (mean 0.008); session 2 drives IK strength/invert on the rig
  document, checks the skinned arm moves 63 px between strength 1 and 0, the keyed 0.5 pose equals the
  authored 0.5 pose (fraction 0.5 of the full solve), and RML keys both properties on the IKConstraint id.

## 10. Reusable probe method (`rea/tools/probe-constraints.mjs`)

- Every case is a small RML project with a **dot triple**: the constrained component `G` is a `<Node>`
  holding three 8x8 coloured dots at local `(0,0)` red, `(40,0)` green, `(0,30)` blue; the screenshot's
  colour centroids give the affine frame `{ x, y, rot, sx, sy }` (`rot` from the red->green axis). The
  target is another triple (different colours) or a Shape / PointsPath.
- This reads back an affine transform from pixels without needing any inspection API, so it works for any
  "what does this component's world transform become" question (constraints, bones, spaces, limits).
- Section `results.json` = `{ cli, generated, sections: { <name>: [{ tag, status, frame }] } }`;
  `out.log` has the readable rows. 162 cases, **0 unexpected failures**.
- Limits of the method: the 3-dot frame only reads rotation in (-180, 180] and cannot see skew; `no frame`
  rows mean the three colour dots could not all be measured (clipped at the 760x600 artboard edge - e.g.
  translation `copyFactor 0` / `-0.25` puts the triple at x = 0 - or overlapping in dest-local cases).

## 11. What rive-runtime reference files were used

Saved as `src__<dir>__<file>` / `include__rive__<dir>__<file>` text files. Actually used:

- `src__constraints__translation_constraint.cpp`, `src__constraints__rotation_constraint.cpp`,
  `src__constraints__scale_constraint.cpp`, `src__constraints__transform_constraint.cpp`,
  `src__constraints__distance_constraint.cpp`, `src__constraints__follow_path_constraint.cpp`,
  `src__constraints__ik_constraint.cpp`, `src__constraints__constraint.cpp`,
  `src__constraints__targeted_constraint.cpp` - formulas and clamp order (headers
  `include__rive__constraints__{follow_path,ik,transform}_constraint.hpp`);
- `src__math__mat2d.cpp`, `include__rive__math__transform_components.hpp` - decompose / compose / invert;
- `src__math__path_measure.cpp`, `src__math__contour_measure.cpp` (+ headers) - percentage lookup and
  tangent;
- `src__transform_component.cpp`, `include__rive__transform_component.hpp` - constraint-bounds use for
  `originX/Y`. (`transform_space_constraint.hpp/.cpp` was not saved: the .cpp is 404 on GitHub, the space
  logic was reconstructed from the other constraints and pinned by the probes.)

## 12. Data binds on constraints (CLOSED 2026-12-25)

`rive docs data-binding` marks constraint properties with a `B` flag; the schema keys were read back from the
official CLI (`probe-constraints.mjs` bind cases) and the probe oracle `binds` renders them through
the state machine (`con-binds`, 7 frames, mean 0.042):

| constraint | bindable properties (schema key) | NOT bindable |
| --- | --- | --- |
| every constraint + IK | `strength` (172) | `targetId` (173) |
| IK | `invertDirection` (174, bool) | |
| Transform | `originX` (372), `originY` (373) | space switches, doesCopy flags, min/max toggles |
| Distance | `distance` (177) | mode |
| FollowPath | `distance` (363), `orient` (364, bool), `offset` (365, bool) | |
| Translation / Rotation / Scale | `copyFactor` (182), `copyFactorY` (185, not Rotation), `minValue` (183), `maxValue` (184), `minValueY` (186), `maxValueY` (187) | `offset` (188) |

- Model: `constraint.binds = [{ property, vmId, propertyId, converterId? }]` (also `bone.ik.binds`), fresh array
  per constraint; `CONSTRAINT_BIND_PROPS` / `constraintBindProps(type)` in `document.js`.
- RML: the constraint element opens and carries `<DataBindContext sourcePathIds="<vmId>-<propId>" propertyKey="172"/>`
  children (`constraintBindKey` in `rml.js`); a shared view-model property is one `sourcePathIds` pair.
- Runtime needs no special code: binds become `overrides[constraint.id][prop]` (same channel as keyed tracks).
- UI: State mode -> select the layer -> **Data Binding** section lists one group per constraint (and one for a
  bone's IK), each with the bindable property select, `+ Bind` (creates a view model + Number/Boolean property on
  first use), the row property rewrite select and a delete button (`SMSections.jsx` `ConstraintBinds`).

## 13. Distance mode `exact`, text-target bounds, stage links (CLOSED 2026-12-25)

- **`exact`** (schema `modeValue` 178: 0 closer / 1 further / 2 exact): `DistanceConstraint::constrain`
  (`src/constraints/distance_constraint.cpp`) always projects onto the circle, regardless of the current
  distance; it still returns early when node and target coincide (`currentDistance < 0.001f`). Runtime + RML +
  store sanitize + Inspector Mode select (Closer / Further / Exact) all carry it; oracle `binds` shape
  `F Exact Distance` (distance 140) and the UI test `constraints.mjs` pin it.
- **Constraint bounds / `TransformConstraint.originX|originY`**: `TransformConstraint::targetTransform()` is
  `tgt->worldTransform() * fromTranslate(bounds.left + bounds.width*originX, bounds.top + bounds.height*originY)`
  with the CONSTRAINT's own originX/originY (default 0). `TransformComponent::constraintBounds()` is an empty
  AABB for shapes/nodes/bones/images (so originX/Y are inert there — CLI-probed); the only override is
  `Text::constraintBounds() { return localBounds(); }` (`include/rive/text/text.hpp`), where
  `Text::localBounds()` = `AABB::fromLTWH(m_bounds.minX - w*originX, m_bounds.minY - h*originY, w, h)` — the
  layout box placed around the text's own origin. Clone: `constraintBoundsOf(node)` in `constraints.js`
  (text layout box `{x: -(originX ?? 0.5)*w, y: -(originY ?? 0.5)*h, w, h}`, same as `renderer.js localBoxOf`;
  `null` for everything else), applied in the transform branch before the sourceSpace handling. Unit-tested
  (`constraints.test.mjs`: origin sweep, rotation/scale, strength blend, sourceSpace local, inert on shapes);
  the clone does not export Text to RML, so there is no CLI oracle for this case.
- **Stage gizmo**: with the Select tool and a layer selected, each constraint (and IK) with a live target draws
  a dashed connector from the constrained node's world origin to the target's world origin, a ring + crosshair
  on the target and a label pill `"<Constraint(s)> → <target name>"`; violet `#b18cff`, amber `#ffb648` for a
  pure IK link. Clicking a target ring selects that target (takes priority over whatever covers it). Hidden
  targets draw nothing. `stage.js`: `constraintLinks` / `linkMarkers` / `linkMarkerAt`, exposed as
  `window.__stage.links`; UI test `rea/v2-tests/conbinds.mjs` step 1b.

## 14. Open gaps

- Constraint targets that are hidden (`visible === false`) are a no-op at runtime (CLI-verified) and are
  not exported by RML; the card shows the "target is no longer valid" hint only when `constraintTargetOk`
  fails.
- Constraints ignore `clip` nodes (not authorable in the UI; RML skips them as targets).
- A bind row's property select lists view model properties of a matching type only (Number for numeric
  props, Boolean for `invertDirection`/`orient`); picking an existing property of the same type rewires the bind.
- FollowPath is measured in world space to match CLI 1.16.0; rive-runtime `main` measures in the path's
  local space. If a newer CLI changes this, the probe `T scale (2,0.5) ... (path measured in world space)`
  will show it.
- Negative parent scale mirroring of the IK bend is modelled since 2026-12-25 (see `m2-rigging.md` §IK).
