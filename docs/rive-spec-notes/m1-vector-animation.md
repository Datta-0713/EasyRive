# Rive spec notes - M1 vector + animation core

Normative extracts from the Rive CLI 1.16.0 oracle (docs + `rive schema`) used to design the clone's
scene model. Source files: `~\.rive\versions\1.16.0\docs\{drawing,transforms,easing,format}.md` and
`docs\rive-spec-notes\schema-core.md` (raw `rive schema` output saved beside this file). Line numbers
refer to the oracle docs at the time of writing (Dec 2026).

## 1. Scene tree and transforms (`transforms.md`)

- Everything visible is a `Shape`: container of **geometry** children and **paint** children. Shape
  carries position/transform; geometry children carry size; paint children carry colour. Width lives
  on the `Rectangle`, `x` on the `Shape` (L16-17).
- `Node` draws nothing - it is the group holding a transform its children inherit (L8-31).
- Shared transform props on every positioned object (L34-48): `x`, `y` (parent space), `rotation`
  **radians** (positive = clockwise on screen, y down), `scaleX`, `scaleY` (negatives mirror),
  `opacity` 0..1. Animatable + bindable. Numeric keys: x=13, y=14, rotation=15, scaleX=16, scaleY=17,
  opacity=18.
- Opacity multiplies down the tree (L53-60).
- Hidden without deleting: `hidden`, `locked`, `guide` flag bits (L62-75).
- Artboard `originX/originY` are **normalized** (0.5 = centre) and shift the artboard's own
  coordinate space (L77-99). Parametric shapes have their own normalized origin (schema: default 0.5).
- **Draw order: the first sibling declared draws on top** (L101-125). Same for Node / LayoutComponent /
  artboard children. `DrawRules` + nested `DrawTarget` (`before`|`after`) override it; `drawTargetId`
  is animatable (L127-162). Clone: DrawRules is P1 (deferred); tree order is respected.
- **Blend modes** on every drawable via `blendModeValue` (L164-187): names `srcOver` (3), `additive`
  (12, from schema), `screen` 14, `overlay` 15, `darken` 16, `lighten` 17, `colorDodge` 18,
  `colorBurn` 19, `hardLight` 20, `softLight` 21, `difference` 22, `exclusion` 23, `multiply` 24,
  `hue` 25, `saturation` 26, `color` 27, `luminosity` 28. Not animatable/bindable.
- Paint-level `blendModeValue` is numeric only, default `127` = inherit from shape (L189-209, schema).
- Clipping: `ClippingShape { sourceId, fillRule = nonZero, isVisible }` as child of a shape or node;
  clips the parent and **every drawable under it**. Source is a normal shape elsewhere in the
  artboard, usually without paints. Clipping source must stay visible (L331-359).

## 2. Geometry (`drawing.md`, schema)

- `Rectangle`: cornerRadiusTL/TR/BL/BR (31/161/162/163), `linkCornerRadius` (164, default true);
  width=20, height=21, originX=123, originY=124 (defaults 0.5).
- `Ellipse`, `Triangle`: parametric, same width/height/origin.
- `Polygon`: `points` (125, default 5), `cornerRadius` (126). `Star`: adds `innerRadius` (127, default
  0.5, fraction of width/height projected onto inner points).
- `PointsPath { isClosed (32, default false), pathFlags, isHole }` with vertex children:
  - `StraightVertex { x 24, y 25, radius 26 }`
  - `CubicMirroredVertex { x, y, rotation 82, distance 83 }` (control points opposite, equal length;
    out = +rot/distance, in = -rot/distance)
  - `CubicAsymmetricVertex { x, y, rotation 79, inDistance 80, outDistance 81 }` (opposite directions)
  - `CubicDetachedVertex { x, y, inRotation 84, inDistance 85, outRotation 86, outDistance 87 }`
  - `isClockwise` must match actual winding (default true); matters for `clockwise` fill rule.
    (Clone: fill rule `clockwise` treated as nonZero; holes via evenOdd.)
- A shape with no paints still contributes geometry (used as clip source).

## 3. Paints (`drawing.md` L173-330, schema)

- `Fill` (typeKey 20): `fillRule` nonZero|evenOdd|clockwise (key 40), `isVisible` (41),
  `blendModeValue` (747, default 127 inherit). Needs a colour child.
- `Stroke` (24): `thickness` (47, default 1), `cap` butt|round|square (48), `join`
  miter|round|bevel (49), `transformAffectsStroke` (50, default true), `position`
  inside|center|outside (470, default center).
- Paint order **within** a shape: last-declared on top (opposite of sibling shapes). A shape with
  both paints paints the fill first (L190-196).
- Colour children: `SolidColor { colorValue 37, opacity 46? }`; `LinearGradient { startX 42, startY 33,
  endX 34, endY 35, opacity 46, transformX/Y/Rotation/ScaleX/ScaleY 1103-1107 }` with `GradientStop
  { colorValue 38, position 39 }` children; `RadialGradient` same, start = centre, end sets radius.
  Gradient coordinates are in the **shape's local space** (L256-277). Stops without position sit at 0.
- `DashPath { offset 690, offsetIsPercentage 691 }` with `Dash { length 692, lengthIsPercentage 693 }`
  children alternating drawn/gap starting with drawn (L198-215).
- `TrimPath { start 114, end 115, offset 116, modeValue 117 }` fractions of length, `sequential` (1)
  default, `synchronized` (2); no 0 (L217-224).
- `Feather { spaceValue world|local(748), strength 749=12, offsetX 750, offsetY 751, inner 752 }` nested in
  a paint; **replaces** the crisp paint; feathered Fill requires `fillRule="clockwise"` (L279-330).
- `GroupEffect` holds effects, `TargetEffect { targetId }` inside a paint references it (L226-254).
  Clone: deferred to P1.
- `NSlicer` with `AxisX/AxisY { offset, normalized }` (9-slice) - P2.

## 4. Animation (`easing.md`, `format.md` L496-622)

- `LinearAnimation { fps = 60, duration in frames, loopValue = oneShot|loop|pingPong (default oneShot),
  quantize }`. Two seconds at 60 fps = duration 120. Transition durations are ms.
- Keyed by property **name** on the object typed by `KeyedObject.objectId`; numeric `propertyKey`
  accepted too. Keyframe element must match property type: Double, Color, Bool, Uint, String, Id,
  Callback. Color interpolates channel by channel; bool/id only hold.
- **Interpolation is decided by the START keyframe of each segment**; the last keyframe's type is
  never read. `hold` is the default in RML (snaps); `linear`; `cubic` + `CubicEaseInterpolator
  {x1=.42,y1=0,x2=.58,y2=1}` (time shaped, normalized 0..1, y may overshoot); `cubicValue` +
  `CubicValueInterpolator {x1,y1,x2,y2}` (P0=(0,from), P1=(x1,y1), P2=(x2,y2), P3=(1,to); y1/y2 in
  the property's own units - graph-editor free handles); `elastic` + `ElasticInterpolator
  {easingValue easeIn(0)|easeOut(1)|easeInOut(2), amplitude=1, period=1}` (period is the oscillation
  length as a fraction of segment duration; docs example period 0.4).
- Frame numbers are whole frames on the fps grid; keys are absolute values.
- Blend states / joysticks (easing.md L327+): `BlendState1DViewModel` with `BlendAnimation1D
  animationId, value` children ascending by value, weights 0-100 (`BlendState1DInput` older spelling);
  `BlendStateDirect` + `BlendAnimationDirect { blendSource 0|1|2, inputId, mixValue, bindable }`;
  `Joystick { posX, posY, width, height, xId, yId, handleSourceId, name, id }` - x/y in -1..1 scrub
  two timelines, -1 = first frame / left/top edge. Clone: M3.
- State machine layers: every `StateMachineLayer` needs an `EntryState`; `AnyState`/`ExitState` are
  implicit (format.md L624-647).

## 5. Values (`format.md` L496-538)

- Colors in RML are bare 8-digit hex ARGB (`FFFF5A3C`) or 6-digit RGB.
- Rotation is radians. Enums accept symbolic names or integers.
- RML is editable text with stable ids; the CLI insists `.rml` is edited directly, never generated by
  a script (regenerating drops ids and Editor edits).

## 6. Deliberate clone simplifications for M1 (tracked, not hidden)

| Area | M1 behaviour | Real Rive | Planned |
| --- | --- | --- | --- |
| Shapes per path | one shape = one path (parametric or points) | Shape can hold several geometry children | multi-path in M1.x |
| `clockwise` fill rule / holes | mapped to canvas nonZero; holes via evenOdd | signed winding + `isHole` | with boolean ops |
| DrawRules / DrawTarget | ignored (tree order) | overrides draw order | P1 |
| GroupEffect / TargetEffect | not modelled | shared effect stack | P1 |
| Feather | canvas `filter: blur()` approximation, outer only | GPU feather, inner + offset | refine M2 |
| Stroke `position` | inside/outside emulated by clip + doubled thickness | true offset stroke | refine M2 |
| Elastic interpolator | Penner-style formula with amplitude/period | rive-cpp ElasticInterpolator | verify against CLI screenshots |
| Blend on groups | composite applied per descendant paint | offscreen layer blend | M3 |
| Gradient units | shape-local coordinates (as docs) | shape local (+ transforms) | keep |
| Vertex `radius` on StraightVertex | ignored | rounded corners | P1 |

## 7. Oracle pixel checks (Dec 24, CLI 1.16.0 headless screenshots)

Tooling: `rea/tools/rive.mjs` (spawn the CLI with pipes: `node rea/tools/rive.mjs <dir> --screenshot=<path>`;
`--commands` reads verbs on stdin, screenshots are written relative to the shell cwd, not the project dir, and
need an existing folder), `rea/tools/png.mjs` (PNG decode/encode/bbox), `rea/tools/oracle-primitives.mjs`
(measure), `rea/tests/oracle-check.mjs` (19 regression checks). Projects: `rea/oracle/primitives`,
`rea/oracle/trim` (+ `cmds/dNN.png` animation frames).

Confirmed against the clone (`src/editor/scene/`):

- **Star / Polygon**: outer points start at the top (-90 deg) with `n` outer points; star inner points sit at
  `innerRadius * half-size` midway between outer points (6-pt star 120px inner .5: bbox x 28..132, y 20..140,
  mid row fill 50..110 - measured 29..130 / 22..137 / 50..109). Rounded corners (cornerRadius 10) shrink the
  bbox exactly as our KAPPA fillet predicts. Hexagon 100px: x 36.7..123.3, y 150..250 (measured 37..122, 151..248).
- **Rectangle per-corner radii**: `cornerRadiusTL=30, linkCornerRadius=false` rounds only TL; at 5px below the top
  the fill starts at x=168.4 (measured 169).
- **Dash**: children alternate drawn/gap from the start of the path's first contour; a 120x80 rect (perimeter 400)
  with dashes 20/10 gives top-edge runs 290-310, 320-340, 350-370, 380-400 and the left edge (traversed bottom to
  top) shows drawn 160-170, 180-200, 210-230 - exactly the clone's `dashPolylines`.
- **TrimPath parameterisation** (ellipse contours start at the TOP, clockwise): t=0 at the top; `offset` shifts
  start and end together (offset 1.1 → +1.1 mod 1, negative works); `start > end` does NOT wrap the long way:
  start .875 end .125 draws .125...875 (measured 75% arc missing the top); zero span draws nothing; span 1 is full
  even with offset. When `offset` pushes the window past 1 it wraps (start .9 end .95 offset .07 → .97..1 + 0...02,
  measured top arc). `trimIntervals` was rewritten to `lo = min(start+offset, end+offset); span = |end-start|` and
  the 11 oracle cases are locked in `rea/tests/oracle-check.mjs`.
- **Gradients**: linear gradient coords are shape-local; sRGB interpolation (probe at midpoint #7f0081 between
  #ff0000 and #0000ff).
- **Elastic interpolator** (easeOut, amplitude 1, period 0.4, 120 frames, 60→440): the clone's Penner-style
  `elasticEase` matches Rive within 0.8 px at every unclipped frame 0..48 (e.g. f5 214.1 vs 214.0, f10 384.8 vs
  385.0, f14 483.8 vs 484.0, f31 478.6 vs 478.5, f36 440.0 vs 440.0, f48 416.3 vs 416.0). Peak overshoot 544.4 at
  f21 for both.
- **CubicValueInterpolator** (x1 .3 y1 480 x2 .7 y2 280; 470→300): matches within 0.6 px on all 42 frames.
- CLI `--commands` quirks: the first `advance N` after a leading `screenshot` only moved 1 frame in one run;
  start command streams with `advance` when the frame number matters. `screenshot` before any `advance` reads frame 0.
  `--probe=x,y` works only with `--screenshot` (not as a `--commands` verb).

Still unverified in the oracle: elastic easeIn/easeInOut and amplitude > 1, large cornerRadius clamping, radial
gradient radius + stop positions, multi-contour trim sequential vs synchronized, feather inner/offset, stroke
inside/outside.

## M1 export + character validation (RML round-trip, Kiko the Fox)

- **Feathered fills need `fillRule="clockwise"`.** `rive\versions\1.16.0\docs\drawing.md` ("A feathered fill needs
  `clockwise`") and `gotchas.md`; confirmed in `rea\oracle\export-1`: a `<Fill>` with `<Feather>` and the default
  `nonZero` rule rendered *nothing*, adding `fillRule="clockwise"` made it render (soft edge, offset x/y honoured).
  `rml.js` now forces `clockwise` on any feathered fill; the Inspector Feather button sets it too.
- **RML export accepted by CLI 1.16.0** (`rea\tools\export-rml.mjs test rea\oracle\export-1`): built 1260 bytes,
  0 errors / 0 warnings. Confirmed by frames f00/f12/f24/f36/f48/f60:
  - `<Rectangle>`, `<Ellipse>`, `<Star points innerRadius cornerRadius>`, `<PointsPath>` with
    `Straight`/`CubicMirrored`/`CubicAsymmetric`/`CubicDetached` vertices, `<Node>` groups, sibling/group opacity,
    rotation (`rotation` attribute in radians) — all placed and animated as in the clone.
  - `<LinearGradient>`/`<RadialGradient>` + `<GradientStop>` with `opacity`; gradient coordinates are in shape-local
    space (same as the clone model).
  - `<TrimPath>` + `<DashPath>` inside `<Stroke thickness cap join>`.
  - Keyed objects: `KeyFrameDouble` (x, y, rotation, scaleX/Y, innerRadius, trim `start`/`end`), `KeyFrameColor`
    (`colorValue` on solid sources and gradient stops), `KeyFrameUint` (`points` on a star) with
    `CubicEaseInterpolator`, `CubicValueInterpolator`, `ElasticInterpolator`, `HoldInterpolator`.
  - `LinearAnimation` with `fps`, `duration` (in frames), `loopValue`; the Entry state of the default state machine
    plays the animation chosen by `exportRML(doc, { startAnimation })`.
- **Kiko the Fox character oracle** (`rea\oracle\kiko-idle`, `rea\oracle\kiko-wave`): exported from the editor's own
  document format; CLI built 7393 bytes, 0 errors, 0 warnings. Clone renderer (`public\v2-render.html` + `render-doc.mjs`)
  vs official CLI frames via `rea\tools\compare-frames.mjs`:
  - Idle frames 0,12,30,60,72,90: mean abs diff 0.41/255, 0.14-0.16 % pixels > 24.
  - Wave frames 0,20,30,40,64,82: mean abs diff 0.41/255, 0.16-0.17 % pixels > 24.
  - Diff maps show only hairline edge antialiasing; elastic arm raise/wave, cubic body breathing, radial-gradient
    bubbles, feathered shadow + floor glow, group opacity and the nested Head/Ears/Eyes/Arm groups all agree.
- **CLI notes:** stderr line `built (N bytes, Xms, E errors, W warnings)` is the compile verdict (exit code stays 0);
  `--advance=N` advances N frames of the default state machine's current animation before the screenshot; `rive.yaml`
  `logs` paths are not written for inline builds, only the stderr stream carries the verdict.
