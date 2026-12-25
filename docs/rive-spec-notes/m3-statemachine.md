# M3 spec notes - state machines, blend states, view models, listeners, joysticks

Sources: official Rive CLI 1.16.0 docs (`state-machines.md`, `easing.md`, `data.md`, `format.md` in
`~\.rive\versions\1.16.0\docs`), `rive schema <Type>` dumps (`docs/rive-spec-notes/m3-schema-raw.txt`),
`rive-runtime` C++ sources (`src/animation/state_machine_instance.cpp`, `src/shapes/path.cpp`) and oracle
tests against the Rive CLI 1.16.0 (`rea/tools/sm-oracle.mjs`, `rea/v2-tests/statemachine.mjs`). Everything
marked **CLI-verified** was compiled and rendered by the official CLI and pixel-compared with the clone.

Code: runtime `src/editor/scene/statemachine.js`; exporter `src/editor/scene/rml.js`; factories in
`src/editor/scene/document.js`; State-mode UI in `src/editor/v2/{StatePanel,SMInspector,SMStateEditors,SMSections,sm-common}.jsx`
+ store functions in `store.js`; tests `rea/tests/statemachine.test.mjs` (35), `rea/tools/sm-oracle.mjs`
(70 CLI captures across 8 scenarios; average mean 0.013), probes `rea/tools/probe-converter.mjs`,
`rea/tools/probe-mix.mjs`, `rea/tools/probe-mix-exit.mjs` (mix completion + exit-time timing),
`rea/tools/probe-reset.mjs` (exit-time timing + state re-entry) and `rea/tools/probe-bgfill.mjs`
(background-fill data bind), `rea/v2-tests/statemachine.mjs` + `rea/v2-tests/converters.mjs` +
`rea/v2-tests/bgbind.mjs` (UI end-to-end).

The headline finding first: **in modern Rive, state machines are driven with view-model data, not state
machine inputs.** The oracle docs say so directly (`state-machines.md`: "Drive it with view model data, not
state machine inputs"; `data.md`: `--data=<prop>=value` addresses properties of the artboard-bound view model
instance by name). Inputs (bool / number / trigger) still exist and work, and `ListenerNumberChange` sets
the *deprecated* state machine inputs, so the clone supports both - but transitions, blend states and UI
tests are authored against view-model properties first.

## 1. Schema facts (`rive schema`)

| Concept | Type (typeKey) | Own / notable properties |
| --- | --- | --- |
| Inputs | `StateMachineBool` (59), `StateMachineNumber` (56), `StateMachineTrigger` (58) | `name`; value on bool/number; a trigger is consumed when a transition reads it |
| States | `EntryState`, `AnyState`, `ExitState`, `AnimationState` (61) | animation states: `animationId`, `speed`, `reset`, `random`; no `name` (state names in the editor are just the animation names) |
| Blend states | `BlendState1DInput` (76), `BlendState1DViewModel` (528), `BlendStateDirect` (73) | 1D has one input or view-model source + `BlendAnimation1D` (75) entries `{ animationId, value }` |
| Direct blend entries | `BlendAnimationDirect` (77) | `inputId` (168), `mixValue` (297), `blendSource` (298): 0 = input id, 1 = mix value, 2 = data-bind id |
| Transitions | `StateTransition` (65) | `stateToId` (151), `duration` (158) + `durationIsPercentage`, `exitTime` (160) + misspelled `exitTimeIsPercetange` (sic), `interpolationType` (349), flags `disabled`, `enableExitTime`, `pauseOnExit`, `enableEarlyExit`, `randomWeight` (537) |
| Input conditions | `TransitionBoolCondition` (71), `TransitionNumberCondition` (70), `TransitionTriggerCondition` (68) | `opValue` in `equal`, `notEqual`, `lessThanOrEqual`, `greaterThanOrEqual`, `lessThan`, `greaterThan` |
| View-model conditions | `TransitionViewModelCondition` + `TransitionPropertyViewModelComparator` + `BindableProperty{Number,Boolean,String,Color,Trigger}` + `DataBindContext` (447) + optional converter | converter may sit on the left side (e.g. `DataConverterBooleanNegate`, 535) |
| Listeners | `StateMachineListenerSingle` (114) | `listenerTypeValue`, target id, `name`; actions as children |
| Listener actions | `ListenerViewModelChange` (487), `ListenerAlignTarget` (126: `targetId`, `preserveOffset`), `ListenerFireEvent` (168), `ListenerTriggerChange` (115), `ListenerBoolChange` (117), `ListenerNumberChange` (118) | VM change: `inputValue` (`pointerX`, `pointerY`, `pointerDeltaX`, `pointerDeltaY`, or `none`) or a literal value |
| Joystick | `Joystick` (148) | `x` (299), `y` (300), `xId` (301), `yId` (302), `posX` (303), `posY` (304), `width` (305), `height` (306), `originX` (307), `originY` (308), `joystickFlags` (312), `handleSourceId` (313) |
| Range mapper | `DataConverterRangeMapper` (519) | `minInput` (716), `maxInput` (717), `minOutput` (718), `maxOutput` (719), flags `clampLower`/`clampUpper`/`modulo`/`reverse`, `interpolationType` (713, default linear) |
| Events | `Event`, must be a **child of the Artboard** | a root-level `<Event>` fails with `ListenerFireEvent eventId targets a Event that is not exported` |

View models are root elements; the Artboard carries `viewModelId` / `viewModelInstanceId`. A
`<DataBindContext>` is a child of the bound element. Property keys used by data bindings: `x` 13, `y` 14,
`rotation` 15, `scaleX` 16, `scaleY` 17, `opacity` 18, `width` 20, `height` 21, `colorValue` 37, stop
`position` 39, `fillRule` 40, `thickness` 47. The artboard background is an un-IDed `<Fill name="Background">`
directly under `<Artboard>`; binding it (section 5, background-fill binds) gives its
`<SolidColor name="Color">` an `id` and a child `<DataBindContext sourcePathIds="<vmId>-<propId>"
propertyKey="37"/>` — the same colour key 37 as a bound shape fill.

CLI-verified schema traps:

- **`<Event>` inside `<Artboard>`** (not at document root).
- **A `<DataBindContext>` on a `<Joystick>` must use joystick field keys** (x 299, y 300, posX 303,
  posY 304, width 305, height 306). Using key 13 (`TransformComponent.x`) crashes the CLI with `0xC0000005`.
- `<Joystick>` goes inside the Artboard. Its `xId` / `yId` point at LinearAnimations; the runtime scrubs
  them with x/y in -1..1 to frame `((v + 1) / 2) * duration`. With `handleSourceId`, x/y are read from the
  handle position inside the `posX / originX / width / height` box instead of being set by a pointer listener.

## 2. Document model (v2 scene document)

```jsonc
{
  "stateMachines": [{
    "id", "name", "isDefault": true,
    "inputs": [ { "id", "name", "type": "bool" | "number" | "trigger", "value" } ],
    "layers": [{
      "id", "name",
      "entry": { "id", "type": "entry", "x", "y", "transitions": [transition] },
      "any":   { "id", "type": "any",   "x", "y", "transitions": [transition] },
      "exit":  { "id", "type": "exit",  "x", "y", "transitions": [transition] },
      "states": [state]
    }],
    "listeners": [ listener ]
  }],
  "viewModels": [ { "id", "name", "defaultInstanceId",
                    "properties": [ { "id", "name", "type": "number"|"boolean"|"string"|"color"|"trigger" } ],
                    "instances": [ { "id", "name", "exports": true, "values": { "<propertyId>": value } } ] } ],
  "converters": [ { "id", "name", "type": "rangeMapper" | "negate" | "toNumber" | "toString" | "operationValue", ... } ],
  "joysticks": [ { "id", "name", "posX", "posY", "width", "height", "originX", "originY", "x", "y",
                   "invertX", "invertY", "xId", "yId", "handleSourceId", "binds": [bind] } ],
  "events": [ { "id", "name" } ]
}
```

- **Transition** (`createMachineTransition(to, props)`): `{ id, to, duration: 0, durationIsPercentage: false,
  enableExitTime: false, exitTime: 0, exitTimeIsPercentage: false, interpolationType: 'linear', ease?,
  disabled: false, pauseOnExit: false, enableEarlyExit: false, randomWeight: 1, conditions: [] }`.
  Conditions are `{ kind: 'input', inputId, op, value? }` or
  `{ kind: 'vm', vmId, propertyId, op, value, converterId? }`; ops are `MACHINE_OPS` via `opName(op)`.
  (Legacy single-field transitions `{ inputId: '…' }` from early test docs are normalised to a condition.)
- **State** (`createMachineState(type, props)`): `{ id, type: 'animation'|'blend1d'|'blendDirect', x, y,
  transitions }`. Animation: `{ animationId, speed: 1, reset: false, random: false }`. Blend 1D:
  `{ source: { kind: 'vm'|'input', vmId, propertyId, converterId?, inputId? }, animations: [{ id, animationId, value }] }`.
  Blend direct: `{ animations: [{ id, animationId, source: 'mixValue'|'input'|'vm', mixValue, inputId, vmId,
  propertyId, converterId? }] }`.
- **Layer** (`createMachineLayer`), **machine** (`createStateMachine`), **listener**
  (`createMachineListener(targetId, type, props)`; `targetId` null or `'artboard'` = artboard-level):
  `{ id, name, targetId, type, enabled, actions, eventId?, vmId?, propertyId? }`. Actions:
  `{ type: 'vmSet', vmId, propertyId, value, inputValue? }`, `{ type: 'vmToggle', … }`,
  `{ type: 'vmFire', … }`, `{ type: 'inputSet', inputId, value }`, `{ type: 'inputNumber', inputId, value }`,
  `{ type: 'inputFire', inputId }`, `{ type: 'alignTarget', targetId, preserveOffset }`,
  `{ type: 'fireEvent', eventId }`. Listener types (`LISTENER_TYPES`): enter, exit, down, up, move, click,
  dragStart, drag, dragEnd, event, viewModel.
- **View model** (`createViewModel`, always creates a `Default` instance), property (`createVmProperty`),
  converter (`createConverter`), joystick (`createJoystick`), bind (`createBind(property, vmId, propertyId, converterId?)`).
  Binds live on nodes (`n.binds = [bind]`), paints/sources/geometry sub-objects via their own `binds`.
- **Owner actions**: any state or transition may carry `actions: [{ type: 'fireEvent', eventId,
  occurs: 'atStart' | 'atEnd' }]` (RML `StateMachineFireEvent`).
- One `stateMachine` (legacy, singular) field may still exist on old docs; the v2 model is
  `stateMachines` and the legacy player keeps reading the old field. New code never writes it.

## 3. Runtime semantics (`createMachineRuntime`)

`createMachineRuntime(doc, opts)` -> `{ doc, machine, events, running, start, reset, step, getOverrides,
getState, setInput, fireInput, inputValue, inputFired, vmGet, vmSet, vmFire, vmFired, vmSetInstance,
dispatch, pointer, fireListeners, joystickOverrides, bindOverrides, align, dispose }`.

- `opts`: `{ machineId?, viewModelId?, viewModelInstanceId?, vmValues?: { vmId: { propertyId: value } },
  inputs?: { name|id: value }, seed?, start?, maxEvents? }`. The default machine is the one flagged `isDefault`
  (or the first); `seed` makes `randomWeight` / `random` choices deterministic (the editor passes a fixed
  seed). `maxEvents` caps the runtime `events` list: default `DEFAULT_MAX_EVENTS` (1000, exported), `0` =
  uncapped, a custom cap drops the **oldest** entries first.
- `getState()` returns `{ machineId, machineName, maxEvents, layers: [{ layerId, name, stateId, time, mixing,
  held }], inputs, viewModels, joysticks }`, where `mixing` is `null` or `{ transitionId, elapsed, duration,
  base }` and `held` is the layer's held pose (`{ [objectId]: { [property]: value } }`). `events` is a
  separate list on the runtime object `{ type: 'event', eventId, name }` (capped as above; `reset()` clears
  it and re-entering the entry state fires its `atStart` actions again). `getOverrides()` is the merged pose
  `{ [objectId]: { [property]: value } }` consumed by the renderer.
- **Frame order** (`step(dtMs)`), three phases per layer, all measured against the official CLI 1.16.0:
  1. **Start-of-frame condition transitions**: every eligible transition (conditions, Any, entry chains)
     fires; a zero-duration transition chains up to 8 hops. The new state and the mix then receive this
     frame's `dt` (a toggle clicked before `--advance=4` is 4/9 through a 150 ms mix).
  2. **Advance**: the active state, then the mix elapsed (`elapsed += dt`; naive float accumulation —
     `12 * 1000/60 = 199.99999999999997 < 200`, so a 200 ms mix completes on its 13th frame). While the mix
     has not completed the outgoing clip advances too (not when `pauseOnExit`). **On the frame the mix
     completes the outgoing clip is NOT advanced**: its pose on the last mixing frame is frozen into the
     held pose (`finishMix`).
  3. **End-of-frame exit-time pass**: a transition with `enableExitTime` fires on the frame during which the
     source clip's time **reaches** `exitTime` (after that frame's advance), not at the start of the next
     frame. The target state is entered at time 0 in that same frame, receives no `dt` until the next frame,
     and zero-duration transitions chained from it resolve in the same frame (a same-frame bounce B -> C -> B
     leaves B at frame 0). The exit-time transition of the incoming state of a mix fires on the mix's
     completing frame (visible at elapsed 0 / f = 0).
  Entry transitions fire without conditions; Any transitions are evaluated from any state; a Trigger input
  is consumed the first time a condition reads it (`inputFired`).
- **Mixing (one-sided properties, held pose, base-aware `mixPoses`)** — measured with `rea/tools/probe-mix.mjs`
  (77 cases) and `rea/tools/probe-mix-exit.mjs` (mixes of 150/180/200/240 ms, exit 0/100 ms):
  - a property animated by **both** sides lerps between the advancing outgoing pose and the incoming pose;
  - a property only the **outgoing** state animates keeps following the outgoing clip during the mix, then
    freezes into a persistent per-layer `held` pose when the mix completes (or immediately on a zero-duration
    transition); the held value survives later states (the dot keeps x = 300 while B plays, and its y = 60
    while back in A);
  - a property only the **incoming** state animates blends from the layer's value before the transition
    (`base` = effective pose at transition time: the held value if any, else the document rest via
    `findObject` + `objectProp`) to the incoming value;
  - a property in neither pose keeps its `base` value (else nothing is emitted);
  - `mixPoses(a, b, t, base, restOf)` is the base-aware form used by the runtime (`t` is the eased progress;
    `base` may be `{}`; `restOf(id, property)` supplies the rest value for incoming-only properties without a
    base entry). Calling `mixPoses(a, b, t)` with three arguments keeps the legacy two-pose behaviour:
    one-sided properties snap at `t >= 0.5` (only used by old callers/tests; the runtime never uses it).
  - `held` is stored as `mergeOverrides(base, oldFinal)` minus the properties the incoming state animates
    (`finishMix`, `commitHeld`, `subtractPose`); `layerPose` overlays `held` *under* the current state pose.
    `reset()` clears `held`, `mixing`, the active runtime and the events.
- **Mixing lock**: while a layer is in a transition mix its conditions are not evaluated, unless the
  active transition or the mixing transition has `enableEarlyExit` (then a new transition may interrupt).
  The end-of-frame exit-time pass only fires exit-time transitions as its first hop; a condition transition
  that became eligible during the frame fires at the start of the next frame.
- **Duration** is milliseconds, or a percentage of the *destination* clip when `durationIsPercentage`.
  **Exit time** is only checked when `enableExitTime`; `exitTime` is ms or a percentage of the source clip
  (`exitTimeIsPercetange` in the format, sic). `pauseOnExit` freezes the outgoing clip during the mix.
- **Re-entry always restarts a clip at frame 0** (`rea/tools/probe-reset.mjs`): the official CLI 1.16.0
  restarts a re-entered animation state from frame 0 both with `reset` absent and with `reset="true"`, in a
  same-frame bounce and after a 22-frame delay. `reset` is kept in the model and RML for round-trip only and
  does not change clip timing. **Documented discrepancy**: `rive docs state-machines` says `reset="true"`
  restarts the animation on entry "rather than resuming it", which implies `reset` absent would resume — not
  observable on CLI 1.16.0. The Rive runtime source indicates `LayerStateFlags::Reset` is about
  `AnimationReset` baseline seeding for blend states, not clip time (this blend-state case is unprobed here).
- `interpolationType` may be `linear` (default) or any easing from `easing.js` with `ease` parameters.
- **Layers** play simultaneously; `getOverrides()` merges layer poses in order, so later layers win per
  property. Animations hold their last frame when `oneShot` reaches the end.
- **Transitions without conditions**: Entry transitions fire unconditionally; a state transition with no
  conditions fires as soon as it is eligible (exit time if enabled).
- **Actions**: state `atStart` / `atEnd` fireEvent actions and transition actions run on entry into the
  state / on reaching the end / when the transition fires.

## 4. Blend states and sequential mixing (SOLVED)

Rive does **not** normalise or interpolate blend weights pairwise. Each `BlendAnimation` mix weight applies
directly to the running value in animation order:

```
P <- P * (1 - w) + V * w        (w raw 0..1)
```

Consequences (all CLI-verified through the `blend` oracle scenario and unit tests):

- Weights are raw 0..1 (1D view-model/input values are clamped 0..1; `BlendAnimationDirect` uses
  `mixValue / 100`, clamped 0..1). For blend direct the entries apply in animation order, so a later entry
  with weight 100 wipes out everything before it.
- For a 1D pair blended "from weight 1-t, to weight t" the fixed point is **`t / (t + (1 - t)^2)`**: 0.667 at
  t = 0.5, not 0.5. This was measured against the CLI (oracle `blend/a050`).
- The runtime implements the closed form `sequentialPose(entries)` with effective weight
  `c_i = w_i * PROD_{j>i}(1 - w_j) / (1 - PROD_i(1 - w_i))`, used by both `blend1d` and `blendDirect`.
- `BlendState1DInstance::animationIndex` picks `m_To = animations[idx]`, `m_From = animations[idx - 1]` on an
  exact value match; below the first value only the first animation plays; above the last only the last.
  Entries are sorted ascending by value before blending. A range-mapper converter on the source runs first.
- `mixPoses` (transitions) is linear per property; colours interpolate premultiplied so transparent ends do
  not darken. The base-aware form `mixPoses(a, b, t, base, restOf)` used by the runtime is described in §3
  (one-sided properties, held pose); the legacy 3-argument form snaps one-sided properties at `t >= 0.5`.

## 5. View models, converters, binds

- **Values.** At runtime each view model starts from its property defaults (`number` 0, `boolean` false,
  `string` `''`, `color` `#ffffffff`, `trigger` 0) with instance values (`instance.values[propertyId]`)
  overlaid (`vmInitialValues`). Only the artboard-bound VM (`artboard.viewModelId`) and its instance
  (`viewModelInstanceId`, default `defaultInstanceId` / first instance) are live; `opts.viewModelId` /
  `opts.viewModelInstanceId` / `opts.vmValues` override that for tests and the CLI-mirroring harness.
- **API.** `vmGet(vmId, propertyId)`, `vmSet(vmId, propertyId, value, { propagate? })` (coerces by type;
  setting a trigger also records it in `fired` and dispatches `viewModel` listeners unless
  `propagate: false`), `vmFire`, `vmFired(vmId, propertyId)`, `vmSetInstance(vmId, instanceId)` (accepts id
  or name; unknown returns `false`; re-initialises the values from that instance and clears fired state).
- **Converters** (`applyConverter(doc, converterId, value)`; unit-tested and probed against the official
  CLI 1.16.0 with `rea/tools/probe-converter.mjs`, which outputs the raw `results.json` rows):
  - `negate`: `!value` (`DataConverterBooleanNegate`; also synthesised automatically for a `vmToggle`
    listener's read-back).
  - `rangeMapper`: flags in `RANGE_FLAGS` bit order `clampLower`, `clampUpper`, `modulo`, `reverse`; fields
    `minInput`, `maxInput`, `minOutput`, `maxOutput` (defaults 0/1 for range, CLI default 1 when omitted),
    `interpolationType`, `ease`. **Probed order:** clamp lower → clamp upper (input space) → unit
    `u = (v − minInput) / (maxInput − minInput)` → `modulo` (only when `u < 0 || u > 1`:
    `u -= Math.floor(u)`, so `u=2 → 0`, `u=−1 → 0`, `u=−0.25 → 0.75`; exact 0 and 1 are never wrapped) →
    `reverse` (`u = 1 − u`) → easing → `minOutput + u * (maxOutput − minOutput)`.
    - `modulo` runs **before** `reverse` (modrev: v=2/3/−2/−3 → 400, v=−0.5 → 200, v=−0.25 → 100).
      Clamp beats modulo (modulo+clampUpper: 1.25 → 400; modulo+clampLower: −0.25 → 0).
    - `hold`: any `u > 0` → 1 (0 stays 0; 0.001…0.75 → 1). `hold` + `modulo` wraps first (1.25 → 1 → 400).
    - `cubic`: eases inside 0..1 and is the **identity outside** (out 600..200 at v=1.25 lands on y=1.25
      for easeIn / easeInOut / asym (0.42,0.3,0.58,0.7) / linear curve; v=−0.25 → −0.25, v=−0.5 → −0.5;
      v=2 → y=2, off-artboard). easeIn (0.42,0,1,1) at 0.5 → 0.3154; easeInOut at 0.25 → 0.13.
    - `elastic`: same identity extrapolation (v=1.25 → 1.25). Only amplitude 1, period 0.4, easeOut
      (easingValue=1) was probed: 0.25 → 1.125, 0.5 → 1.0, 0.75 → ~0.997. Other elastic values are
      unverified.
    - `cubicValue` and `scripted` stay **linear** on a range mapper (probed: a nested
      `CubicValueInterpolator` still renders linear). `interpolationType` alone without a nested
      interpolator child renders linear on the CLI — see section 8 for what the exporter writes.
      The Inspector's converter **Ease** select (`id="conv-interp"`, `CONVERTER_INTERP_OPTIONS`) therefore
      offers all five runtime types (Hold, Linear, Cubic, Cubic value, Elastic); cubic / cubicValue show the
      x1,y1,x2,y2 inputs, elastic shows easing value / amplitude / period, and cubicValue carries a hint that
      the runtime renders it linear. State transitions keep the three-value `INTERP_OPTIONS`.
    - Non-finite input → `minOutput`.
  - `toNumber`: boolean → 0/1, numeric strings parsed, otherwise 0.
  - `toString`: optional `round` + `decimals` and `trailingZeros` trimming.
  - `operationValue` (Math; `OPERATION_TYPES`, 19 ops, field `operationValue` default 1, op default `add`;
    `a` = input, `b` = `operationValue`): add `a+b`, subtract `a−b`, multiply `a*b`, divide `a/b`,
    modulo floor-mod `((a%b)+b)%b`, squareRoot `√a`, power `a^b`, exp `e^a`, log **natural** `ln a`,
    cosine/sine/tangent of `a` in radians, acosine/asine/atangent, **atangent2 = atan2(a, b)**,
    round = half away from zero (2.5 → 3, −2.5 → −3), floor, ceil. Booleans read as 0. Results are not
    clamped: divide by 0 → `Infinity`, domain errors (`acos 2`, `log ≤ 0`, `√−1`) → `NaN`; both pass
    through (a NaN position simply is not drawn).
- **Data binds** live as `binds: [{ property, vmId, propertyId, converterId? }]` on nodes and their nested
  objects (paint, gradient stops, geometry, …). `bindOverrides()` walks every object's binds and produces
  the same override map the renderer already understands; the converter output replaces the property
  value. **Binds win over state poses**: `getOverrides()` merges `statePoseNow()`, joysticks, align drags
  and binds in that order. List/nested view models are not modelled.
- **Background-fill binds** (CLI-probed with `rea/tools/probe-bgfill.mjs`, 8 cases,
  `rea/captures/_probe-bgfill/results.json`, log `_probe-bgfill.log`; locked by the `bg` oracle scenario and
  the `bgbind` UI test). The artboard is not a scene node, so its bind lives on the artboard:
  `doc.artboard.binds = [{ property: 'fill' | 'colorValue', vmId, propertyId, converterId? }]` (created empty
  by `createDocument`). `bindOverrides()` resolves each entry like any other bind (view model value through
  the optional converter; dangling references are ignored) and reports the colour under the reserved
  override key `ARTBOARD_FILL_ID = '__artboardFill'` in `constants.js`, always as `colorValue`:
  `{ __artboardFill: { colorValue: '#rrggbbaa' } }`. `artboardFill(doc, overrides)` (`renderer.js`) is the
  single read path: the bound value wins over the authored `doc.artboard.fill`, which is never rewritten by
  the runtime. The stage backdrop (`scene-view.js`), the state preview (`v2-machine-render.js`), the plain
  renderer (`v2-render.js`) and the editor's State-mode preview all paint through it.
  - RML: `<Fill name="Background"><SolidColor colorValue="FF14161B" name="Color" id="…"><DataBindContext
    sourcePathIds="<vmId>-<propId>" propertyKey="37"/></SolidColor></Fill>` — the background line is only
    opened (and given an id) when a bind keyed `fill`/`colorValue` exists; an unbound background keeps the
    self-closing `<SolidColor … name="Color"/>` form. `converterId` is supported by runtime and exporter but
    the bind editor offers no converter select for the background.
  - CLI results (`bg` project: authored `#14161B`, VM colour `bg` default `#002244ff`): no bind → `14161b`;
    bound → `002244` (the default instance value overrides the authored fill); `--data=bg=FF0000` →
    `ff0000ff`; `--data=bg=00FF00` → `00ff00ff`; `--data=bg=FF112233` → `112233ff` (8 hex are **AARRGGBB**);
    `--advance=2 --data=bg=0000FF` → `0000ffff`; `--data=bg=FF0000 --advance=2 --data=bg=00FF00` →
    `00ff00ff`. Semi-transparent and transparent backgrounds are flattened over the CLI's own screenshot base
    `rgb(29,29,29)` (`80FF0000` → `8e0e0eff`, `00000000` → `1d1d1dff`), so the oracle compares opaque colours
    only.
  - **CLI quirk:** `--data` needs a default state machine. Without one the CLI refuses every `--data` with
    `no view model is bound to this artboard` even though `viewModelId` / `viewModelInstanceId` and the bind
    are exported correctly (the plain `--advance` render still compiles and applies the bind's default
    value). Every probe and oracle document that uses `--data` therefore carries a trivial Entry → animation
    state machine.
  - UI: the State inspector's Data Binding section (`[data-sm="sec-binds"]`) always starts with an
    "Artboard background fill" group (`[data-sm="bg-bind-row"]`, colour-property select `#bg-bind-vm`,
    `[data-sm="del-bg-bind"]`, add button `[data-sm="add-bg-bind"]`) followed by the "Selected layer" group.
    Adding a background bind reuses an existing view model colour property or creates view model
    `ViewModel` with colour property `Color` (default instance value `#ffffffff`) and binds the artboard to
    it when the artboard had no view model; re-binding never duplicates the view model or the `fill` bind.
    The preview side panel (`[data-sm="vm-ctl"]`) drives the colour live (`store.smVmSet`); preview edits are
    runtime-only and the document's instance default is unchanged.
- Property keys for binds follow the target kind: transform keys `x` 13, `y` 14, `rotation` 15, `scaleX`
  16, `scaleY` 17, `opacity` 18, `width` 20, `height` 21, `colorValue` 37, stop `position` 39, `fillRule`
  40, `thickness` 47; joysticks use their own keys (see section 1).
- **Preview column**: in State mode the right side of the state dock lists inputs and view-model
  properties; flipping/toggling a property or firing a trigger calls the same runtime methods the player
  uses, and the stage is repainted from `getOverrides()`.

## 6. Listeners, pointer gestures and events

- **Dispatch.** `fireListeners(type, ev)` runs every enabled listener of that type whose target matches.
  Shape targets match their own node id and descendants (`isDescendantOrSelf`); `viewModel` listeners
  match `vmId` + `propertyId`; `event` listeners match `eventId`; disabled listeners are skipped.
- **Pointer derivation** (`pointer(kind, ev)`, `ev = { nodeId, x, y }`; `dx`/`dy` are deltas from the
  previous pointer position):
  - `move`: leaving the previous hovered node fires `exit` for it, entering a node fires `enter`; then
    `move` always fires (also with `nodeId: null`). While a press is active, `dragStart` fires on the
    first move and `drag` on every move, both delivered to the **pressed** node (pointer capture).
  - `down`: hover/enter bookkeeping as for `move`, stores `ptr.down = { nodeId, x, y }`, then fires
    `down`.
  - `up`: if dragging, `dragEnd` fires for the pressed node; then `up`; then `click` only when the
    press and the release share the same `nodeId` (including both `null`). `ptr.down` is cleared.
  - `leave`: ends a drag with `dragEnd`, fires `exit` for the hovered node, cancels the pending press, so
    a following `up` cannot produce a click.
  - `enter` / `exit` can be dispatched directly; any other `kind` is treated as a raw listener type.
- **Actions** (`runAction`): `vmSet` (with optional `inputValue: 'pointerX' | 'pointerY' |
  'pointerDeltaX' | 'pointerDeltaY'` taken from the event; `'none'` or absent uses the literal `value`),
  `vmToggle`, `vmFire`, `inputSet` (bool; `'toggle'` inverts), `inputNumber`, `inputFire`,
  `alignTarget` and `fireEvent`.
  - `alignTarget`: with `preserveOffset !== false` (RML `preserveOffset="true"`, the default) the target
    moves by the pointer delta; with `preserveOffset: false` its origin snaps to the pointer. Coordinates
    are converted into the target's parent space by undoing parent translation and rotation — **parent
    scale is ignored** (documented gap). The runtime keeps the align offset as an override; authored
    `x`/`y` are not mutated. The CLI's explicit `down@` / `move@` / `up@` steps do not move an alignTarget
    handle; its `drag@x1,y1>x2,y2:N` gesture does, and the harness mirrors that gesture (`N-1` moves ending
    at `(N-1)/N` of the delta, then `up` at the last move point).
  - `fireEvent` appends `{ type: 'event', eventId, name }` to `rt.events` through `pushEvent`. The list is
    capped at `opts.maxEvents` (default `DEFAULT_MAX_EVENTS = 1000`; `0` = uncapped); when the cap is
    exceeded the oldest entries are dropped, newest kept. `reset()` clears the list, then re-entering the
    entry state fires its `atStart` actions again.
- **Artboard-level listeners.** A listener with no `targetId` or `'artboard'` is an **artboard wildcard**
  in the clone: it receives pointer events anywhere on the artboard, including empty space
  (`nodeId: null`), and `enter`/`exit` as the pointer enters/leaves shapes. Shape listeners only match
  their node/descendants. This backs the State inspector's "Artboard" target option.
  - Honest note: `rive-runtime` main (`state_machine_instance.cpp`, `serveTextStyle` around lines
    5079–5100 and listener setup ~6063–6119) attaches untargeted pointer listeners only to text style runs
    (their groups exist inert otherwise). Wildcard-on-empty-space is therefore a **clone extension**, not
    verified against the CLI.
- **State / transition actions.** Any state or transition may carry
  `actions: [{ type: 'fireEvent', eventId, occurs: 'atStart' | 'atEnd' }]`; `atStart` fires when the
  state is entered (including the Entry state's target), `atEnd` when the state's clip completes, and a
  transition's actions fire when the transition fires (RML `StateMachineFireEvent`).
- **Events** must be declared in `doc.events` and are exported as `<Event>` **inside `<Artboard>`** (a
  root-level `<Event>` fails the CLI with "ListenerFireEvent eventId targets a Event that is not
  exported").

## 7. Joysticks

- `doc.joysticks[]`: `{ id, name, posX, posY, width, height, originX, originY, x, y, invertX, invertY,
  xId, yId, handleSourceId?, binds? }`. `x`/`y` are in −1..1.
- Each axis is clamped to −1..1 (after `invertX`/`invertY`) and scrubs the referenced animation to frame
  `((v + 1) / 2) * duration` (`wrapTime` applies; the animation's own tracks then shape whatever the
  joystick controls).
- **`handleSourceId`**: instead of `x`/`y` values, the axis is read from the named handle node's current
  position (align override if any, else authored) inside the box
  `left = posX - originX * width`, `top = posY - originY * height`, mapped to −1..1 both axes. In the
  editor this is combined with an `alignTarget` drag listener on the handle.
- **Output binds**: binds on the joystick with property `x` or `y` read a view-model number (through its
  converter) into that axis; `joystickOverrides()` writes `{ x, y }` per joystick into
  `getState().joysticks` and merges the scrubbed animation poses into `getOverrides()` (joysticks sit
  after state poses and before align/binds).
- RML: `<Joystick>` inside `<Artboard>`; data binds on a joystick must use joystick field keys (section 1).

## 8. RML exporter shapes (`src/editor/scene/rml.js`)

All of the following are emitted in the forms accepted by the Rive CLI 1.16.0 (verified by compiling
every oracle scenario and the UI-authored project with 0 errors / 0 warnings):

| Document | RML |
| --- | --- |
| `stateMachines[]` | `<StateMachine name id>` with inputs, layers, listeners. A default StateMachine is still written when the document has no `stateMachines` |
| inputs | `<StateMachineBool value name id>`, `<StateMachineNumber value name id>`, `<StateMachineTrigger name id>` |
| layer | `<StateMachineLayer name id>` containing `<AnyState>`, `<ExitState>`, `<EntryState>` and its states |
| animation state | `<AnimationState animationId speed reset random>` with `<StateMachineFireEvent>` children and `<StateTransition>` children |
| blend 1D | `<BlendState1DInput>` (input source) or `<BlendState1DViewModel>` (view-model source) with a bindable source context and `<BlendAnimation1D animationId value>` children **sorted ascending by value** (the runtime binary-searches and does not check) |
| blend direct | `<BlendStateDirect>` with `<BlendAnimationDirect inputId mixValue blendSource>` children (`blendSource` 0 = input id, 1 = mix value, 2 = data-bind id; data-bind sources carry a `<DataBindContext>` child) |
| transition | `<StateTransition stateToId duration durationIsPercentage exitTime exitTimeIsPercetange enableExitTime interpolationType disabled pauseOnExit enableEarlyExit randomWeight>` with conditions and `<StateMachineFireEvent>` children |
| input conditions | `<TransitionBoolCondition inputId opValue>`, `<TransitionNumberCondition inputId opValue value>`, `<TransitionTriggerCondition inputId>` |
| view-model condition | `<TransitionViewModelCondition opValue>` → `<TransitionPropertyViewModelComparator>` → `<BindableProperty{Number,Boolean,String,Color,Trigger}>` with an optional converter and a `<DataBindContext sourcePathIds="<vmId>-<propId>" propertyKey=… direction>`; → `<TransitionValue{Number,Boolean,String,Color,Trigger}Comparator value>` |
| listeners | `<StateMachineListenerSingle targetId listenerTypeValue name id>` (no `targetId` → the artboard ref); actions as children |
| listener actions | `<ListenerViewModelChange fromViewModelProperty="true" fromDataBindId>` (negate read-back), `<ListenerViewModelChange inputValue>` with `<BindableProperty… direction="true">`, `<ListenerTriggerChange inputId>`, `<ListenerBoolChange inputId value|toggle>`, `<ListenerNumberChange inputId value>`, `<ListenerAlignTarget targetId preserveOffset>`, `<ListenerFireEvent eventId>` |
| events | `<Event name id>` as children of `<Artboard>` |
| view models | `<ViewModel defaultInstanceId name id>` with `<ViewModelProperty{Number,Boolean,String,Color,Trigger} name id>` and `<ViewModelInstance exports name id>` values; Artboard carries `viewModelId` / `viewModelInstanceId` |
| converters | `<DataConverterRangeMapper minInput maxInput minOutput maxOutput [clampLower] [clampUpper] [modulo] [reverse] [interpolationType]>`, `<DataConverterBooleanNegate>`, `<DataConverterToNumber>`, `<DataConverterToString decimals round trailingZeros>`, `<DataConverterOperationValue operationType operationValue>` (all five types; defaults add, 1). Range-mapper easing nests `<CubicEaseInterpolator>` or `<ElasticInterpolator easingValue amplitude period>` as a child **only** for `cubic` / `elastic`; `cubicValue` keeps the type attribute and emits no child (the CLI renders linear for it); `hold`/`linear` have no child |
| joysticks | `<Joystick …>` inside `<Artboard>` with `x y xId yId posX posY width height originX originY joystickFlags handleSourceId` and optional `<DataBindContext>` binds |
| data binds | `<DataBindContext sourcePathIds="<vmId>-<propId>" propertyKey converterId direction>` as a child of the bound element (and its nested objects); a bound artboard background is `<Fill name="Background"><SolidColor colorValue name="Color" id><DataBindContext … propertyKey="37"/></SolidColor></Fill>` while an unbound one keeps the self-closing `<SolidColor … name="Color"/>` (no id) |

Still **not exported** (left out, usually with an XML comment): Text / Image / Clip / GroupEffect /
TargetEffect / ClippingShape, global or nested view models, lists, enums,
stateful components, multi-input listeners, gamepad/keyboard/focus/semantic listeners and scripts.
(Rigging constraints *are* exported since the M2 constraint follow-up: translation / rotation / scale /
transform / distance / follow-path on any node, IK on bones, each with its `<DataBindContext>` binds —
schema keys `strength` 172, `invertDirection` 174, `distance` 177/363, `orient` 364, `offset` 365,
`originX/Y` 372/373, `copyFactor(Y)` 182/185, `min/maxValue(Y)` 183/184/186/187; see
`m2-constraints.md` §12 and the `binds` oracle, 7 frames mean 0.042.)

## 9. CLI oracle and harness

**Harness** - `public/v2-machine-render.html` + `public/v2-machine-render.js` run `createMachineRuntime`
in a headless page and draw the final frame at artboard pixels. Script ops: `frames`, `ms`, `vm`, `fire`,
`vmInstance`, `input`, `pointer` (`move|down|up|click|leave|drag`; `drag` is the CLI's N-1-move gesture,
default 8 steps) and `listenersOff`. `rea/tools/render-machine.mjs` (`renderMachineFrames`) drives it in one
browser session, returning per-job `{ out, stateId, layers, joysticks, events }` data.

**Oracle** - `node rea/tools/sm-oracle.mjs [name ...] [--diff] [--no-clone]` (needs the 4183 static server)
runs each scenario through the official CLI (`--data`, `--pointer`, `--advance`, `--screenshot`) and the
clone harness, then pixel-compares. Scenarios (`rea/tools/sm-doc.mjs` builds the documents):

| Scenario | Cases | What it pins down |
| --- | --- | --- |
| `button` | rest, hover, press, release, mix, leave (6) | view-model booleans, four pointer listeners, hold-key clips, 120/80 ms mixes, hover enter/exit |
| `blend` | a000, a025, a050, a075, a100, clamp, midrun (7) | 1D blend state weights 0..1 + clamping, sequential mixing fixed point, mid-run data change |
| `toggle` | off, on, off-again, mid (4) | click → VM toggle through the negate converter, two-way 150 ms transitions, mid-mix frame |
| `joy` | base, drag-ne, drag-sw, tilt-mid, tilt-high (5) | joystick drag via `alignTarget` + `handleSourceId`, second joystick with a range-mapper output bind |
| `conv` | v0, v025, v075, v100, v125, vneg, v200 (7) | data converters end to end: 10 range mappers (linear, clamp, modulo, reverse, mod+rev, clamp+rev, hold, cubic, cubicValue, elastic) and 12 math ops (add, subtract, multiply, divide, modulo, squareRoot, power, exp, atan2, round, floor, ceil), each dot bound `x` to its own VM number through its own converter |
| `mix` | fwd01, fwd03, fwd06, fwd09, fwd12, fwd13, fwd30, back01, back03, back06, back09, back12, back20 (13) | one-sided transition mixing (`hold` scene): A animates only x (300), B only y (60), 200 ms linear both ways; forward frames 1-12 + 13/30, reverse after settling in B (held x, released y), computed against the CLI-probed held-pose/base rules in section 3 |
| `mixanim` | a20b+m01…m37 (15), a40b+m01…m37 (7) (22) | `anim` scene: A ramps x 60→300 over 60 frames, B holds y = 60; A→B on `go > 0.5` (200 ms), B→A on B exit time 200 ms (200 ms). Pins the outgoing clip advancing during the mix (frames 1-12), the freeze on the completing frame (13: x = 192), the exit-time transition firing in that same frame, the blend from held x in the B→A mix (frame 14: 181.33, frame 25: 108), and the re-entry into B (frame 26: 112, frame 27: 116) |
| `bg` | default, red, green, argb, midrun, twice (6) | background-fill data bind (`buildBgDoc`): authored fill #14161b overridden by a view model colour (default #002244), `--data=bg=FF0000` / `00FF00` / `FF112233` (AARRGGBB) and mid-run changes; opaque colours only |

Latest result: **70/70 captures, CLI exit 0 on every case, built 247–3005 bytes with 0 errors / 0 warnings**.
Per-scenario clone-vs-CLI mean diff: button 0.021–0.045 (avg 0.035), blend 0.014–0.067 (avg 0.033), toggle
0.079–0.080 (avg 0.079), joy 0.028–0.042 (avg 0.033), conv **0.000 on all 7 cases**, mix **0.000 on all 13
cases**, mixanim **0.000 on all 22 cases**, bg **0.000 on all 6 cases**; **average 0.013** (residual is
anti-aliasing along edges; pixels >24 diff are well under 0.26%). `rea/oracle/sm-report.json` holds the rows; the log is
`rea/captures/_sm-oracle.log`. The `mix` and `mixanim` runs against the previous runtime (before the held
pose / base-aware mix / end-of-frame exit-time fixes) differed on most frames; the probe data below is what
fixed them.

**Mix / exit-time / re-entry probes** (all CLI-only; `node rea/tools/<name>.mjs`, roughly 1–2 minutes each):

- `probe-mix.mjs` (77 cases, `rea/captures/_probe-mix/results.json`, log `_probe-mix.log`): scenes `hold`
  (forward + reverse mixes of one-sided constant properties) and `anim` (outgoing clip ramping x). Gave
  the four mixing rules in section 3: both → lerp; outgoing-only → follows the outgoing clip then freezes;
  incoming-only → blends from the layer pose (held) or the document rest; neither → layer pose. Also showed
  the outgoing clip keeps advancing during the mix (A20 → B +1f x = 148 … +12f x = 192) and then stays
  frozen (A20 → B +13f/+18f/+30f/+50f all x = 192).
- `probe-mix-exit.mjs` (mixes 150/180/200/240 ms × exit 0/100 ms, `rea/captures/_probe-mix-exit/results.json`,
  log `_probe-mix-exit.log`): mixes complete by naive `elapsed += 1000/60` float accumulation (150 ms on
  frame 9, 180 on 11, 200 on 13 — `12 × 1000/60 = 199.99999999999997` — 240 on 15). On the completing frame
  the outgoing clip is **not** advanced (200 ms/start frame 21 → held x = 192 = frame 33; 150 → frame 29;
  180 → frame 31; 240 → frame 35). The incoming state's exit-time transition fires in that same frame
  (visible at elapsed 0 / f = 0) and the target runs from the next frame (200 ms: frame 13 x = 192/60,
  frame 14 x = 181/60, frame 18 x = 145/60, frame 24 x = 111/60, frame 25 x = 108/60, frame 26 x = 112/60,
  frame 27 x = 116/60 … frame 37 x = 156/60). `held` = `mergeOverrides(base, oldPoseFinal)` minus the incoming
  state's animated props (`finishMix`).
- `probe-reset.mjs` (`rea/captures/_probe-reset/results.json`, log `_probe-reset.log`):
  A holds y = 10, B ramps x 100 → 220 over 120 frames (1 px/frame), C holds y = 30; Entry → A, A → B (0 ms),
  B → C on B exit time 300 ms (0 ms), C → B when VM bool `back` is true (0 ms; `--data` needs a view-model
  property, state-machine inputs are rejected by the CLI). Two sequences with `reset` absent and
  `reset="true"`: `same-step` (`--data=back=1 --advance=N`, N = 17..40) and `delayed`
  (`--advance=40 --data=back=1 --advance=N`). Results: an exit-time transition fires on the frame the source
  clip's time **reaches** the exit time (N = 18 already shows C: y = 30 with B's last x = 118; the zero-
  duration bounce back into B in the same frame shows B at frame 0: x = 100, y = 30, then x = 101, 102 … on
  the following frames). A re-entered animation state always restarts at frame 0: `delayed` gives x = 100 + N
  for both `reset` absent and `reset="true"`. `exitTime="300"` without the percentage flag means 300 ms.
  The CLI docs' claim that `reset="true"` restarts "rather than resuming" is therefore not observable on
  CLI 1.16.0 (documented discrepancy in section 3); the Rive runtime's `LayerStateFlags::Reset` concerns
  `AnimationReset` seeding for blend states (`blend_state_1d_instance.cpp`), not clip time.

The `conv` scenario is what pinned the converter semantics in section 5: the first run differed at the
cubic row for out-of-range inputs (v125 mean 0.08, vneg 0.08, v200 0.23) because the clone clamped the unit
into 0..1 before easing; probing extrapolation showed cubic/elastic are the identity outside 0..1
(`probe-converter.mjs --only=interp`, rows `ext-hi` / `ext-lo`), and a second diff at `v200` showed modulo
must wrap *before* reverse. After both fixes every case is pixel-identical to the CLI. Note that
`probe-converter.mjs` needs the 4183 static server for its clone-side comparisons
(`powershell -NoProfile -File rea/ensure-servers.ps1` first).

CLI behaviours measured while building the oracle (all mirrored in the harness / tests):

- Command-line order matters: `--data=<prop>=value` before any interaction is the starting value; after a
  pointer event or `--advance` it is a mid-run step advancing one frame.
- `--data-dump=-` prints runtime data as JSON; a resolved `--data` path prints `data: <path> = <value>`.
- Pointer `down` landing while a layer is still mid-mix is charged one extra frame by the CLI session
  (the `button/mix` case therefore advances 3 CLI frames and 4 clone frames); a down on a settled layer
  costs nothing. The clone runtime has no such artifact.
- `--pointer=drag@x1,y1>x2,y2:N` delivers N−1 moves ending at `(N−1)/N` of the delta, then `up` at the
  last move point.

**UI end-to-end test** - `rea/v2-tests/statemachine.mjs` (after `npm run build` + `ensure-servers.ps1`)
drives the real editor page with mouse/keyboard: creates a machine from the empty State panel, adds a VM
property, a number input, a bool input, a trigger input, two animation states (Idle from the Kiko
artboard, Wave), connects Entry → Idle, Idle → Wave (view-model condition `wave > 0.5`) and Wave → Idle
(`wave < 0.5`), adds a click listener targeting the Artboard with a fireEvent action, renames the event to
"Clap", then exercises the live preview (Play, view-model control, bool/number/trigger inputs, clicking the
stage to fire the listener, pause/resume), exports the RML both from the store and from the download
button, writes it to `rea/oracle/sm-ui-doc/scene.rml`, and runs the official CLI on it:

- `built (8319 bytes, ~100ms, 0 errors, 0 warnings)` for Idle and again with `--data=wave=1`.
- CLI resolves `data: wave = 1` against the bound view model instance and renders a different frame
  (CLI Idle vs Wave mean 2.994, 2.921% of pixels >24).
- Clone runtime reaches Idle and Wave from the exported document; clone vs CLI mean **0.397 (Idle)** and
  **0.422 (Wave)** — 13% and 14% of the CLI's own Idle-vs-Wave difference. The test asserts
  `mean < 0.6 && mean / idleWave < 0.25`; the residual is Canvas2D vs Rive rasterisation along strokes
  (the ear tips, which used to differ by 7–8 px, now align exactly after straight-vertex radius rounding).
- `v2-statemachine: console=0 pageErrors=0 reqFail=0`, exit 0; screenshots `01-empty-state` … `11-final`
  and `run.log` in `rea/captures/v2-statemachine/`.

**Converters UI test** - `rea/v2-tests/converters.mjs` (same setup as above; 27 checks, exit 0; the last five check that the range mapper's Ease select lists hold / linear / cubic / cubicValue / elastic and reveals the matching inputs) opens
`/editor?doc=/v2-kiko.json`, switches to State mode, adds a state machine through the inspector
(`[data-sm="add-machine-insp"]` — required, because the State inspector only mounts its document-level
sections once a machine exists), opens `[data-sm="sec-converters"]`, clicks `[data-sm="add-conv-math"]`
(+ Math), picks `atangent2` in `#conv-op-type`, types `2` into the operation-value field, renames the
converter to "Angle" via `#conv-name`, switches its type to range mapper and back (settings survive),
clicks `[data-sm="add-conv-range"]`, checks `#conv-modulo`, `#conv-reverse`, `#conv-clamp-low`, unchecks
modulo, re-checks it, exports the document and writes `rea/oracle/conv-ui-doc/`. Asserted: the RML matches
`window.__v2.exportRML()`, contains
`<DataConverterOperationValue operationType="atangent2" operationValue="2" name="Angle" …/>` and a
`<DataConverterRangeMapper … clampLower="true" … modulo="true" reverse="true" …>`; the official CLI
compiles it (`8173 bytes, ~60 ms, 0 errors, 0 warnings`) and renders `cli.png`. Log:
`rea/captures/_conv-ui.log`.

**Background-fill bind UI test** - `rea/v2-tests/bgbind.mjs` (same setup; **71 checks**, exit 0, log
`rea/captures/_ui-bgbind.log`; screenshots `rea/captures/v2-bgbind/01-unbound` … `06-exported`) starts from
`BUILDERS.bg()` (`rea/tools/sm-doc.mjs`) with the pre-made bind and view model stripped, opens the editor
in State mode, opens `[data-sm="sec-binds"]` (collapsed while nothing is selected and the background is
unbound), checks the "Artboard background fill" group and the "+ Bind background fill (adds a Color
property)" button, and reads real stage pixels through the live view transform (`artToPage` + a viewport
screenshot): artboard (10,10) shows the authored `#14161b` and the dot at (90,50) is white while unbound.
Clicking `[data-sm="add-bg-bind"]` creates `{ property: 'fill', vmId, propertyId }`, view model `ViewModel`
with colour property `Color` (instance value `#ffffffff`), binds the artboard to it, leaves
`doc.artboard.fill` untouched, reports `overrides().__artboardFill.colorValue === '#ffffffff'`, and the
stage background repaints white. Typing `#3366ffff` into the preview colour control (`[data-sm="vm-ctl"]
.v2-colorfield input.v2-input`) updates the override and the stage pixel to rgb(51,102,255) while the dot
stays white and the document default stays `#ffffffff`. Selecting the dot shows the layer group
(`#bind-prop`, `[data-sm="add-bind"]` disabled for a number property because only a colour property exists)
next to the background row. `[data-sm="del-bg-bind"]` drops the bind and the stage returns to `#14161b`;
re-binding reuses the same view model and property; the preview control drives the background again.
The exported project (`rea/oracle/bg-ui-doc.json`, `rea/oracle/bg-ui-doc/`) matches
`window.__v2.exportRML()`, has exactly one `<DataBindContext … propertyKey="37"/>` on the opened background
`SolidColor` (value FF14161B) and an instance default `FFFFFFFF`; the official CLI compiles it (257 bytes,
0 errors), paints the background white without `--data`, rgb(255,51,102) with `--data=Color=FF3366` (dot
white) and rgb(0,255,0) after a mid-run `--data=Color=00FF00`. Log ends `v2-bgbind: console=0 pageErrors=0
reqFail=0`.

## 10. State-mode UI workflow and DOM hooks

Enter State mode with the mode switch (`[data-mode="state"]`). The dock replaces the timeline; the canvas
shows the artboard with the live runtime overrides and pointer listeners active; the right panel becomes
the State inspector.

1. **Empty machine**: `[data-sm="add-machine"]` creates "State Machine" (selected, `isDefault`), with
   Layer 1 and its Entry / Any / Exit pseudo states.
2. **Machine bar**: `machine-select`, `layer-chip` (switch layer), `layer[data-layer-id]`, `add-layer`,
   `del-layer`.
3. **Graph**: add states with `add-state-animation` (picks the first unused animation), `add-state-blend1d`,
   `add-state-blendDirect`; `graphwrap` / `graph` is the pan/zoom surface; nodes are
   `[data-sm="node"][data-state-id][data-state-type]`; edges are `[data-sm="edge"][data-id]`; transitions are
   created by selecting a source node (or Entry/Any), clicking `[data-sm="connect"]`, then clicking the
   target node (the `connect-chip` hint shows the pending source; Esc cancels); `del-sel` deletes the
   selected state/transition.
4. **Preview column** (`sm-side`): `play` (Play/Pause), `reset`, `restart`, `clock`, `live` and
   `live-state[data-state-id]` (active state per layer). Inputs: `input-ctl/input-toggle/input-fire` with
   `#ctl-input-<id>`. View models: `vm-ctl-group`, `vm-instance` (switch instance), `vm-toggle`,
   `vm-fire` with `#ctl-vm-<id>`. Events: `event-count`, `event-item`.
5. **Inspector sections**: machine header (`#machine-name`, `#machine-default`, `#del-machine`); `#add-vm`,
   `#add-vm-head`, `#vm-name`, `#vm-prop-name`, `#vm-inst-name`, `#add-vm-prop-{number,boolean,string,color,trigger}`;
   `#add-input-{bool,number,trigger}`, `#input-name`; `#add-event`, `#add-event-head`, `#event-name`;
   `#add-listener`, `#listener-name|type|target|event|vmprop|enabled`, `#add-laction`, `#laction-row`;
   converter rows `[data-sm="conv-row"][data-id]` with the type `<select>` (Range mapper / Boolean NOT /
   To number / To string / Math (value)) and `#conv-name`; range mapper: `#conv-clamp-low`,
   `#conv-clamp-high`, `#conv-modulo`, `#conv-reverse`, ease `<select>`; Math row: `#conv-op-type` (19
   ops) and an operation-value `input.v2-num`; creators `#add-conv-range|negate`, `[data-sm="add-conv-math"]`,
   `[data-sm="add-conv-to-number"]`, `[data-sm="add-conv-to-string"]`; `#add-joystick`, `#add-joystick-head`;
   data binding section `[data-sm="sec-binds"]`: background group `[data-sm="bg-bind-row"]` with `#bg-bind-vm`
   and `[data-sm="del-bg-bind"]`, add button `[data-sm="add-bg-bind"]`; layer group `[data-sm="bind-row"]`
   with `[data-sm="del-bind"]`, `#bind-prop` and `[data-sm="add-bind"]` (note: `Btn`/`Del` expose their id
   as `data-sm`, not `id`); state
   editor `#state-anim`; transition editor `#tr-duration`, `[data-sm="tr-title"]`, `[data-sm="cond-row"]`,
   `[data-sm="add-cond-vm"]`, `[data-sm="input-row"]`. Sections
   `[data-sm="sec-vms"|"sec-events"|"sec-joysticks"|"sec-binds"]` carry `data-open`.
6. **Pointer on the stage** (State mode): `pointerdown` records `stateHover = stateHit(point)`,
   `stateDown = true` and calls `store.smPointer('down', { nodeId, x, y })`; `pointermove` (while hovered)
   sends `move` with the hit node; `pointerup` sends `up`; `pointerleave` sends `leave` unless a press is
   active. `stateHit` uses the shared `hitTest` over the current overrides, so groups are transparent and
   the runtime sees the shape id (or `null` over empty artboard space, which is how the "Artboard" click
   listener fires).

**Layout lesson (cost a debugging session).** The State inspector's sections can be taller than the
viewport. Without an inner scroll container, Playwright's scroll-into-view scrolled `.v2-app` itself
(`overflow: hidden` is still programmatically scrollable), shifting the entire fixed app up by ~320 px so
the later canvas click landed off-target and the "Clap" listener never fired. Fix: `.sm-insp` is its own
scroll area (`overflow-y: auto; flex: 1 1 auto; min-height: 0; padding: 0 0 28px`) with a sticky
`.sm-insp-head` (`position: sticky; top: 0; background: var(--panel)`), and `.v2-app` uses
`overflow: hidden; overflow: clip;`. Any tall panel in the editor must scroll inside itself, never by
growing the app shell.

## 11. Open gaps (M3)

- Deprecated inputs are supported and exported, but the UI, tests and docs lead with view-model data (the
  modern Rive route); `ListenerNumberChange` writes only the deprecated inputs, as in Rive.
- Converters: all five types are runtime-supported, exported and offered in the Converters section. The
  range-mapper ease `<select>` offers linear / cubic / elastic only — `hold` and `cubicValue` are accepted
  by the runtime and exporter (`cubicValue` exports as linear on the CLI, see section 5) but cannot be
  picked in the UI; `toNumber` / `toString` rows have no property editor beyond their type (no `decimals`
  / `round` / `trailingZeros` controls). The Math row's operation-value field shows the number only.
  Elastic easing is verified for amplitude 1 / period 0.4 / easeOut only; other parameter combinations
  follow `easing.js` and are unverified against the CLI.
- `alignTarget`: parent scale is ignored; it cannot follow the CLI's explicit `down@`/`move@`/`up@`
  gesture (the drag gesture works).
- Artboard-level pointer listeners as wildcards over empty space are a clone extension (see section 6).
- The background-fill bind editor has no converter select (the runtime and exporter accept `converterId`
  on `doc.artboard.binds` entries); semi-transparent bound background colours are compared against the CLI
  for opaque values only (the CLI flattens over its own screenshot base, section 5).
- Not modelled: Events/Audio/OpenUrl actions beyond `fireEvent`; global/nested view models, lists, enums,
  stateful components; multi-input `StateMachineListener`; gamepad, keyboard, focus/blur and semantic
  listeners; `TransitionPropertyArtboardComparator`; scripted conditions/converters; RML export still
  writes a default StateMachine when `stateMachines` is empty; the legacy singular `stateMachine` field is
  still read by the legacy player.
- Blend-state `AnimationReset` seeding (`reset="true"` on blend states) is not modelled: the runtime treats
  every state entry as a restart, which is what the CLI shows for animation states; whether `reset` changes
  blend-state output has not been probed.
- `held` values live only in the runtime: they are never written back to the document, so the RML exporter
  always writes the authored poses and node `x`/`y` in the document do not change during playback.
- The State inspector covers inputs, events, view models (+ properties, instances, converters), listeners
  (+ actions), joysticks and binds, but blend-state entries / joystick flags have minimal editing UI:
  documents can express more than the panel currently edits.
