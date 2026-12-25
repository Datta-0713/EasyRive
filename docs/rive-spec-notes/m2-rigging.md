# M2 spec notes - bones, IK constraints, skins

Sources: official CLI docs `rigging.md`, `skeleton.md` (in `~\.rive\versions\1.16.0\docs`), `rive schema <Type>`
output, and oracle tests run against the Rive CLI 1.16.0 (`rea/oracle/rig-1`, `rea/oracle/rig-ui`,
`rea/oracle/kiko-idle`, `rea/oracle/kiko-wave`). Everything marked **CLI-verified** was checked by compiling an
RML project with the official CLI and pixel-diffing its screenshot against the clone's renderer.

## 1. Schema facts (`rive schema`)

| Type | typeKey | Own properties | Inherited |
| --- | --- | --- | --- |
| `RootBone` | 41 | `x` (90, default 0), `y` (91, default 0) | from `Bone`: `length` (89, default 0); `TransformComponent`: `rotation` (15), `scaleX` (16), `scaleY` (17); `opacity` (18) |
| `Bone` | 40 | `length` (89) | `rotation` (15), `scaleX` (16), `scaleY` (17), `opacity` (18) |
| `IKConstraint` | 81 | `invertDirection` (174, bool, default false), `parentBoneCount` (175, uint, default 0) | from `TargetedConstraint`: `targetId` (173); from `Constraint`: `strength` (172, default 1.0) |
| `Skin` | 43 | `xx` (104, 1), `yx` (105, 0), `xy` (106, 0), `yy` (107, 1), `tx` (108, 0), `ty` (109, 0) | - |
| `Tendon` | 44 | `boneId` (95), `xx` (96, 1), `yx` (97, 0), `xy` (98, 0), `yy` (99, 1), `tx` (100, 0), `ty` (101, 0) | - |
| `Weight` | 45 | `values` (102, uint, default 255), `indices` (103, uint, default 1) | - |
| `CubicWeight` | 46 | `inValues` (110, 255), `inIndices` (111, 1), `outValues` (112, 255), `outIndices` (113, 1) | `values`, `indices` from `Weight` |

All bone/constraint/skin properties are animatable and bindable. `IKConstraint` extends
`TargetedConstraint > Constraint > Component`.

Hard rules from `rigging.md`:

- An `IKConstraint` **must** be a child of a `Bone`. On any other target the whole file fails to import, and
  the error names no object ("the built riv could not be re-imported").
- A `RootBone` **may be nested inside another `Bone`** (legal and used to anchor an aim constraint to a moving
  boom). This is how the exporter emits a bone that has a non-bone parent (e.g. Kiko's `Tail 1` inside the
  `Tail` group): every bone branch that is not under a bone becomes a `<RootBone>` with `x`/`y`.
- A `Skin` is only valid inside the thing it deforms: a `PointsPath` (or a `Mesh` inside an `Image`). Shapes
  with parametric paths (rect / ellipse / ...) cannot be skinned.
- `strength` is 0..1; 0 = off, 1 = fully constraining. The clone blends each chain bone from its FK angle
  toward the solved angle by `strength` (stateless, shortest arc); see
  `docs/rive-spec-notes/m2-constraints.md` section 6. `strength` and `invertDirection` can be keyed on the
  IKConstraint's own id.

## 2. RML shapes the exporter emits

```xml
<RootBone x="120" y="200" length="140" rotation="0" name="Bone" id="0:40">
  <Bone length="98" rotation="0" name="Bone 2" id="0:41">
    <IKConstraint targetId="0:43" parentBoneCount="1" invertDirection="true" name="IK" id="0:42"/>
  </Bone>
</RootBone>
```

- Nested `<Bone>` has **no x/y**: it always hangs from the parent's tip, i.e. local position `(parent.length, 0)`.
- `<IKConstraint targetId="..." [parentBoneCount="..."] [invertDirection="true"] [strength="..."] name="IK" id="..."/>`
  is emitted only when `bone.ik.targetId` names an existing node (zero/false/default values are omitted).
  `targetId` goes through the exporter's forward-reference placeholder (`@@REF:<id>@@`) and is resolved to
  the real RML element id after the whole tree is emitted (the target can be declared before or after the
  bone). The `id` (from `ik.id`, added in the constraints follow-up) makes the IKConstraint an animatable
  object: timeline tracks keyed on it are exported as `<KeyedObject objectId="...">` with
  `strength` (KeyFrameDouble) and `invertDirection` (KeyFrameBool) - accepted by CLI 1.16.0 (oracle
  `con-ik`). The trailing `/>` is a placeholder for other constraint children (`emitConstraints`).
- Skinned points path:

```xml
<PointsPath isClosed="true" name="Path" id="0:44">
  <CubicMirroredVertex x="90" y="150" rotation="..." distance="..." id="0:45">
    <CubicWeight values="255" indices="1" inIndices="1" inValues="255" outIndices="1" outValues="255"/>
  </CubicMirroredVertex>
  <StraightVertex x="..." y="..." id="0:47">
    <Weight values="32640" indices="513"/>
  </StraightVertex>
  <Skin xx="1" xy="0" yx="0" yy="1" tx="0" ty="0" name="Skin">
    <Tendon boneId="@@REF:b1@@" xx="..." xy="..." yx="..." yy="..." tx="140" ty="200" name="Bone 2"/>
  </Skin>
</PointsPath>
```

- `<Skin>` and its `<Tendon>` children come **after** the vertex elements, inside `<PointsPath>`.
- Vertices without weights in a skinned path are emitted with no `<Weight>` element.
- A shape with no skin emits plain vertices exactly as before.

## 3. Bones

- A bone's base is its world origin; its tip is local `(w, 0)`.
- `RootBone`: `x`, `y` are in the parent's space (artboard space when at artboard level, group space when under
  a group). `Bone`: local `x = parent.w, y = 0`.
- `rotation` is radians, relative to the parent bone's world rotation (or to the parent container).
- Anything that can be parented (shapes, nested bones) follows the bone transform. Shapes parented to a bone
  are exported inside the bone element.

## 4. IK (`src/editor/scene/rig.js` -> `solveIKChains`)

Constraint stored on the constrained bone: `bone.ik = { id, name, targetId, parentBoneCount, invertDirection, strength }`
(`id` = `'ik'` id used for timeline tracks, `name` default `'IK'`).

- **`strength`** (0..1, default 1): stateless blend of every bone in the solved chain from its authored /
  keyed FK local rotation toward the solved local angle, shortest arc:
  `from + wrapAngleDiff(to - from) * strength`. 0 = plain FK, 1 = full solve, anything between bends part
  of the way (`ikStrength` probe: arm centroid moves monotonically from `(173,224)` at 1 to `(230,194)` at
  0). Keying `strength` / `invertDirection` on the IKConstraint id is honoured identically by the CLI
  (`rea/oracle/con-ik`, 9 frames mean 0.020-0.031). Details: `docs/rive-spec-notes/m2-constraints.md` §6.

- **`parentBoneCount >= 1` - two-bone solve** on the constrained bone + its parent bone:
  - `S` = upper bone's base in world space, `T` = target's world origin, `L1`/`L2` = bone lengths x inherited
    scale. `dist = clamp(|T - S|, |L1 - L2| + 1e-3, L1 + L2 - 1e-3)` (unreachable targets clamp to full
    extension / full fold).
  - Law of cosines: `cos(A) = (L1^2 + dist^2 - L2^2) / (2 L1 dist)`.
  - Upper bone world angle = `atan2(T - S) + bend * acos(cos A)`, `bend = -1` when `invertDirection` else `+1`.
    The default (+1) puts the middle joint on the **clockwise side** of the base->target line in screen space
    (y down), matching `rigging.md`: "a leg hanging down bends its knee toward screen left, so a character
    facing right needs invertDirection".
  - Lower bone world angle = direction from the solved elbow to `T`. The tip therefore lands exactly on the
    target whenever the target is reachable.
  - Requires the constrained bone to have a bone parent; otherwise the constraint is skipped.
  - `invertDirection` flips which side the elbow bends to. **CLI-verified** (`rig-1` frames 0/15/30/45/60: mean
    0.02-0.03/255; `rig-ui`: mean 0.04, 0.11% >24).
  - **The solve happens in the upper bone's PARENT space** (port of `IKConstraint::solve1/solve2`,
    `src/constraints/ik_constraint.cpp`), and the outputs are the bones' LOCAL rotations:
    `pA/pC/pB/pBT` (upper base, child joint, constrained bone tip, target) are mapped through
    `inverse(parentWorld(upper))`, `A = acos((-a²+b²+c²)/(2bc))`, `C = acos((a²+b²-c²)/(2ab))`,
    `r1 = atan2(cv) ± A`, `r2 = ±C ∓ PI` (invertDirection swaps the signs). The world-angle formulas above are
    the unmirrored special case of the same result.
    **Consequence - a parent with a negative scaleX/scaleY mirrors the bend and the look-at together with the
    parent**: the mirrored twin takes the *same local angles* and its world pose is the mirror image.
    **CLI-verified 2026-12-25** by the oracle doc `ikmirror` (normal + `scaleX=-1` root bone pairs for a
    two-bone arm default, a two-bone arm with invertDirection and a one-bone look-at; targets repeat the local
    coordinates, `Tb.x = 630 - Ta.x`; 7 frames, mean 0.041/255, max >24 diff 0.12%). Unit tests in
    `rea/tests/rig.test.mjs` (mirror-twin relations + tips on target + elbow side flip). Before the port the
    clone solved in world space and bent the mirrored arm the wrong way.
- **`parentBoneCount == 0` - one-bone look-at**: the constrained bone's local rotation = `atan2` of the
  direction to the target in the bone's PARENT space (`solve1`: `transformDir(toTarget, inverse(parentWorld))`),
  so it mirrors with a mirrored parent too. **CLI-verified** in `rig-1` and `ikmirror`.
- The solver is a **render-time pose**: it writes world-rotation overrides into `rc.ikRot` (Map boneId ->
  local rotation) and never touches the stored `bone.rotation`. The stored rotation is what shows in the
  Inspector and what the document is saved with.
- IK overrides keyed rotation tracks (a keyed rotation on an IK-driven bone is replaced by the solved pose).
- Up to 3 refinement rounds per constrained bone so a target that is parented to the chain itself settles.
- Editor glyph: IK-driven bones get a marker (`drawBoneGlyph(..., ikSolved)`); dragging an IK-driven child
  bone in the editor is still allowed (keyed rotations on the chain do not act while IK drives it).

## 5. Skinning

Data (all inside `doc.nodes[shapeId].paths[]`, path type `points`):

```jsonc
"skin": {
  "name": "Skin",
  "bind": { "xx": 1, "xy": 0, "yx": 0, "yy": 1, "tx": 0, "ty": 0 },   // shape world matrix at bind time
  "tendons": [ { "id": "t_...", "boneId": "b1", "name": "Bone", "bind": { ... } } ]  // bone world matrix at bind time
},
"vertices": [ { "x": ..., "y": ..., "weights": [ { "tendon": 0, "weight": 0.75 }, { "tendon": 1, "weight": 0.25 } ] } ]
```

- Mat2D layout `[xx, xy, yx, yy, tx, ty]`: the **x unit vector is `(xx, xy)`**, the y unit vector is
  `(yx, yy)`. `matToAttrs` / `matFromAttrs` convert to/from the RML attribute names. A bind at +90 deg is
  `xx=0, xy=1, yx=-1, yy=0`. Getting xy/yx the wrong way round renders mirrored or collapsed **with no error
  and an empty `problems` list** (docs).
- **Both `skin.bind` and every `tendon.bind` are in artboard space** at the authored rest pose (the editor
  writes them that way; mixing spaces shifts the rest pose silently).
- Deformed vertex (artboard space):

  `world = sum_j w_j * (BoneWorld_j * inv(Tendon_j.bind)) * Skin.bind * vertexLocal`

  A vertex with no weights (or no valid tendon) holds `Skin.bind * vertexLocal` - the RML "index 0 =
  identity slot". Handle points use `v.inWeights` / `v.outWeights` when present, else `v.weights` (RML
  `CubicWeight` in/out pairs).
- **`Weight` packing** (`packWeights` / `unpackWeights`, 19 unit tests in `rea/tests/rig.test.mjs`):
  - 4 slots max; slot i byte of `indices` = `tendonIndex + 1` (0 = identity slot); byte of `values` = weight out
    of 255.
  - values sum to **exactly 255** (the runtime divides by 255 and does not renormalise). `packWeights` floors
    each share and gives the rounding remainder to the largest influence. Example: tendons 0 and 1 at half
    each -> `indices = 1 | (2 << 8) = 513`, `values = 128 | (127 << 8) = 32640`.
  - 0-based tendon index in the JSON model, 1-based in RML.
  - `unpackWeights(indices, values)` returns `[{ tendon, weight }]` (tendon -1 = identity slot), matching
    what `rive inspect --json` prints under `rig.influences`.
- **Paint space of skinned paths (CLI-verified on Kiko's tail):** the runtime paints a skinned path's
  fill/gradient in the shape's **current local space** (with the shape's current world transform applied), not
  in artboard/bind space. Renderer: `shapeSkinnedWorldContours` produces artboard-space contours ->
  `transformContours(skinned, matInvert(rc.worldMatrix(n.id)))` brings them back to shape-local -> paint with
  the normal local transform. Painting the skinned pass in artboard space slid the tail gradient and
  mismatched ~16k pixels on Kiko (mean 1.21 -> 0.41 after the fix).
- **Skinned shapes ignore their own node transform for geometry**: world geometry comes only from the
  tendons. Rotation/x/y tracks on a skinned shape's node do nothing; animate bones instead. The shape's node
  transform still matters for paints (see above).
- `rc.worldMatrix` for skinned shapes is otherwise unchanged (the shape's own world matrix), used for paint
  space, bounds (`shapeWorldContours` = local contours + skinned contours in artboard space) and hit testing.

### Auto weights (`autoWeightsForPath`, `bindSkin`)

- `score_i = 1 / (d_i + 1)^power`, `power = 2` default, where `d_i` = distance in artboard space from the
  vertex (at rest, via `skin.bind`) to the bone i **segment** (base -> tip).
- Keep the top `maxInfluences` (default 2, max 4), drop scores below `minRatio` (default 0.02) of the
  strongest, normalise to 1 (rounded to 4 decimals).
- `bindSkin(doc, shapeIds, boneIds, rc, opts)`: for each shape, every `points` path gets `skin.bind =
  rc.worldMatrix(shapeId)` and one tendon per bone with `tendon.bind = rc.worldMatrix(boneId)`; weights are
  computed at the authored rest pose. Parametric shapes are skipped and reported in `result.skipped`.
- `unbindSkin(doc, shapeIds)` removes skin + weights. `auditSkin(doc, path)` returns human-readable problems:
  no tendons, tendon -> missing bone, vertex with no influence, > 4 influences, bad tendon index, weights not
  summing to 1.
- Unit tests (`rea/tests/rig.test.mjs`, 19 pass): weight packing (513/32640, 255 sum, truncation, unpack),
  `matToAttrs` +90 deg, two-bone reach / clockwise elbow / invert / rotated root / unreachable clamp /
  parented-target offset, look-at + animated target, IK overriding keyed rotation, skinning rest pose,
  rotated child bone B 90 deg vertex positions, blended weight, unweighted hold, rotated shape+bone binds,
  auto-weight dominance and 50/50 split, `bindSkin` rest-pose-equal + audit + unbind, `bindSkin` skipping
  rects, `auditSkin` sum / missing tendon.

## 6. Editor UI workflow (v2, verified with real mouse/keyboard input in `rea/v2-tests/rig.mjs`)

1. **Bone tool**: drag from base to tip creates a `RootBone` (length = drag length, rotation = drag angle,
   tool returns to select). A plain click creates a 90 px bone pointing +x.
2. **Add child bone**: Hierarchy footer button (`[data-hier="add-child-bone"]`) or Inspector "Bone & IK" ->
   `[data-rig="add-child-bone"]`: creates `Bone` at local `(parent.w, 0)` with length `max(24, round(0.7 *
   parent.w))`, named `Bone`, `Bone 2`, ...; it is selected.
3. **Bones on the stage**: bone glyphs (base circle, tapered body, tip, IK target marker) are hit-tested
   (thickness `max(4, min(8, len*0.14)) + 2` artboard px) only while "show bones" is on. Clicking a bone
   glyph selects it; dragging near the tip aims the child bone at the pointer (rotation changes, `x` stays
   pinned to the parent length, root untouched). Dragging a root bone moves it (`x`, `y`).
4. **Selecting for binding**: Shift-click Hierarchy rows (or stage) to multi-select a shape + bones, or select
   a skinned shape to see its skin. Clicking one layer of a multi-selection without dragging collapses the
   selection to it.
5. **Bind**: multi-selection Inspector "Rig" section shows "Shapes -> bones N -> M" and
   `[data-rig="bind-multi"]`; one undo step records `skin.bind`, tendons and all vertex weights. Shape
   Inspector "Skin" section shows tendon count / weighted vertices, a warning list from `auditSkin`, and
   "Unbind". Deleting a bone prunes its tendons (`pruneRig`).
6. **IK**: with a child bone selected, Inspector "Bone & IK" -> IK target `<select>` lists None + every
   non-bone drawable node. Choosing one sets `ik = { id, name: 'IK', targetId, parentBoneCount: 1,
   invertDirection: false, strength: 1 }` (two-bone solve when the bone has a bone parent; look-at hint when
   not). The hint reads "Two-bone solve: <parent> and <bone>. ...". `[data-rig="invert"]` toggles
   `invertDirection`; both Invert and **Strength** (`#ik-strength`, 0..1 step 0.05) carry a timeline diamond
   and are keyed on `ik.id` in Animate mode (a keyed `invertDirection` is written through `setProp`).
   Moving the target on the stage re-solves live. `rea/v2-tests/constraints.mjs` session 2 drives all of
   this with real input (strength 1 -> 0 -> 1 in Design mode, keyed 1 -> 0.5 and invert false -> true in
   Animate mode, skinned arm centroid moves 63 px between strength 1 and 0).
7. Exported RML of the editor-built rig compiles with the official CLI: **505 bytes, 0 errors, 0 warnings**;
   pixel diff clone vs CLI mean 0.04/255, 0.11% >24 (`rea/oracle/rig-ui/diff`).

## 7. Kiko the Fox rig (real character)

- 3-bone tail chain under the `Tail` group: `Tail 1` (RootBone, x=0, y=0, len 76, rot -0.56) -> `Tail 2`
  (len 76) -> `Tail 3` (len 76); skinned to `Tail shape` (cubic blob, 8 vertices, maxInfluences 2).
- The group's existing swing carries the whole chain; `Tail 2` / `Tail 3` rotation tracks add follow-through
  in `Idle` (28 tracks) and `Wave` (18 tracks). The old `tailShape.rotation` track was removed (it did
  nothing once skinned).
- Exported with `--start=Idle` / `--start=Wave`: CLI **8101 bytes, 0 errors, 0 warnings** (only the
  pre-existing `artboard-without-style` warning in `rive inspect`).
- `rive inspect --json` decodes: RootBone `Tail 1` (x 0, y 0, length 76, rot -0.56), Bones `Tail 2`/`Tail 3`
  (length 76), Skin with tendons `Tail 1 -> 0:225`, `Tail 2 -> 0:226`, `Tail 3 -> 0:227`, `CubicWeight` nodes
  with `rig.influences / inInfluences / outInfluences`.
- Clone vs CLI: Idle frames 0/30/60/90 **mean 0.41, 0.15% >24**; Wave frames 0/40 **mean 0.41, 0.16-0.17%**.

## 8. Open gaps (M2)

- `TranslationConstraint`, `RotationConstraint`, `ScaleConstraint`, `TransformConstraint`,
  `DistanceConstraint` and `FollowPathConstraint` are implemented, exported, probed and pixel-oracled in
  the follow-up: see `docs/rive-spec-notes/m2-constraints.md` (CLI probe 162 cases, oracle 43 captures
  avg 0.041, UI tests 123 + 86 checks). Closed since: constraint data binds (`m2-constraints.md` §12), distance
  mode `exact`, text-target constraint bounds (`originX/Y`), the stage constraint links (§13); remaining gaps
  are in §14.
- `strength` is applied for IK (and for every constraint); negative parent scale mirroring of the IK bend is
  modelled (parent-space solver, `ikmirror` oracle mean 0.041; `rig.test.mjs` mirror tests).
- Image skinning needs a `Mesh` (`ContourMeshVertex` + `Skin` + `Weight` inside `<Mesh>`); images still
  render as unskinned quads, no mesh editing tool.
- No weight painting / per-vertex weight editing UI (auto weights only; weights are data and could be edited
  by hand). No mesh craft tools (the docs' mesh-craft guidelines are in `rigging.md` for when meshes land).
- `CubicWeight` in/out handles default to the point's own weights; no UI to weight handles separately.
- Bone `scaleX`/`scaleY`/`opacity` are not exposed in the Inspector; bone color is editor-only.
- `Skin`/`Tendon` bind matrices are rounded to 5 decimals in RML (matches all oracle tests so far).
