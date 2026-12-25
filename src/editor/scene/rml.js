// RML export: turns a v2 scene document into Rive Markup Language so the official Rive CLI can
// render (and therefore validate) anything built in this editor.
// Syntax verified against the CLI 1.16.0 docs (docs/drawing.md, docs/format.md, docs/easing.md)
// and by rendering exported documents with `rive <dir> --screenshot=...` (rea/oracle/export-*).
//
// Covered: Artboard + background fill, Shape (+ Node groups), Rectangle/Ellipse/Triangle/Polygon/
// Star/PointsPath geometry, Fill/Stroke with SolidColor + LinearGradient + RadialGradient, dashed
// paths, TrimPath, Feather, keyed LinearAnimations (hold/linear/cubic/cubicValue/elastic) and a
// default StateMachine that plays the first animation.
// M2 rigging: RootBone/Bone chains, IKConstraint (two-bone + look-at) on bones, PointsPath Skin +
// Tendon bind matrices, Weight / CubicWeight packed influences, and the rigging constraints
// (Translation / Rotation / Scale / Transform / Distance / FollowPath) on Shapes, Nodes and Bones.
// M3 state machines: StateMachine (inputs, layers), Any/Entry/Exit states, AnimationState, BlendState1DInput
// / BlendState1DViewModel (BlendAnimation1D ascending by value) and BlendStateDirect (BlendAnimationDirect),
// StateTransition + input conditions and view-model conditions (BindableProperty* + DataBindContext +
// converters), StateMachineListenerSingle + Listener* actions, StateMachineFireEvent, Event inside the
// Artboard, ViewModel properties/instances, DataConverter*, Joystick and DataBindContext binds.
// Not yet exported (left out with an XML comment): Text (needs a FontAsset), Image, Clip, GroupEffect /
// TargetEffect / ClippingShape, constraints with a dangling/hidden target, global/nested view models,
// lists, enums, stateful components, multi-input listeners, gamepad/keyboard/focus/semantic listeners
// and scripts.
import * as S from './index.js';
import { RIVE_PROPERTY_KEYS, FILL_RULE_IDS, ELASTIC_IDS, TRIM_MODE_IDS } from './constants.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v, digits = 4) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  const p = 10 ** digits;
  const r = Math.round(n * p) / p;
  return String(Object.is(r, -0) ? 0 : r);
};
/** '#rrggbb[aa]' -> Rive 'AARRGGBB'. */
export function toRiveColor(hex) {
  const c = S.parseColor(hex);
  if (!c) return 'FF000000';
  const h = (v) => (Math.max(0, Math.min(255, Math.round(v))) & 255).toString(16).padStart(2, '0');
  return (h(c.a * 255) + h(c.r) + h(c.g) + h(c.b)).toUpperCase();
}

/** Property name used in RML keyframes for a working-format property. */
function rmlProperty(kind, property) {
  if (kind === 'vertex') return property === 'vx' ? 'x' : property === 'vy' ? 'y' : property;
  if (kind === 'bone' && property === 'w') return 'length';
  return property;
}

/**
 * Export the document as an RML fragment string.
 * opts.startAnimation: name or id of the animation the state machine's Entry state starts
 * (defaults to the first animation). Used to screenshot a particular animation via the CLI.
 */
export function exportRML(doc, opts = {}) {
  let seq = 20;
  const nid = () => `0:${seq++}`;
  const out = [];
  const w = (depth, s) => out.push('    '.repeat(depth) + s);
  // doc id -> RML id, for KeyedObject references
  const idMap = new Map();
  const kindOf = new Map();
  const skipped = [];
  const autoConverters = [];   // converters synthesised for toggle listeners (DataConverterBooleanNegate)

  const ab = doc.artboard;
  const artId = nid();
  idMap.set('__artboard', artId);
  const smId = nid();
  const layerId = nid();
  const anims = doc.animations || [];
  const animIds = anims.map(() => nid());
  const stateIds = anims.map(() => nid());
  // Forward references: some ids (IK target, Tendon bone, state targets, VM ids, converters) are written
  // before the referenced element's RML id is known; resolve every placeholder once the file is complete.
  const ref = (domId) => `@@REF:${domId}@@`;

  // --- M3 helpers: bindable properties, data binds, conditions, listeners ------------------------
  const vmTypeOf = (vmId, propId) => {
    const vm = (doc.viewModels || []).find((v) => v.id === vmId);
    return vm?.properties?.find((p) => p.id === propId)?.type || 'number';
  };
  const BINDABLE = {
    number: { tag: 'BindablePropertyNumber', key: 636, literal: 'TransitionValueNumberComparator' },
    boolean: { tag: 'BindablePropertyBoolean', key: 634, literal: 'TransitionValueBooleanComparator' },
    string: { tag: 'BindablePropertyString', key: 635, literal: 'TransitionValueStringComparator' },
    color: { tag: 'BindablePropertyColor', key: 638, literal: 'TransitionValueColorComparator' },
    trigger: { tag: 'BindablePropertyTrigger', key: 686, literal: 'TransitionValueTriggerComparator' },
  };
  const bindableOf = (type) => BINDABLE[type] || BINDABLE.number;
  const vmSource = (vmId, propId) => `${ref(vmId)}-${ref(propId)}`;

  /** propertyKey for a working-format bind target (docs/data.md, constants.RIVE_PROPERTY_KEYS). */
  function bindKey(kind, prop) {
    // Joystick fields use their own property keys (schema: x 299, y 300, posX 303, posY 304, width 305, height 306).
    // Binding key 13 (TransformComponent.x) on a Joystick makes the CLI crash at runtime.
    if (kind === 'joystick') return ({ x: 299, y: 300, posX: 303, posY: 304, width: 305, height: 306 })[prop] ?? null;
    if (prop === 'stopPosition' || (kind === 'stop' && prop === 'position')) return RIVE_PROPERTY_KEYS.stopPosition;
    // 'fill' is the artboard background bind name (doc.artboard.binds); on the RML side it is the background
    // SolidColor's colorValue (key 37), exactly like a bound shape fill colour.
    if (prop === 'colorValue' || prop === 'color' || (kind === 'artboardFill' && prop === 'fill')) return RIVE_PROPERTY_KEYS.colorValue;
    if (prop === 'vx' || prop === 'vy') return RIVE_PROPERTY_KEYS[prop];
    if (prop === 'fillRule' || prop === 'thickness' || prop === 'position' && kind === 'paint') return RIVE_PROPERTY_KEYS[prop === 'position' ? 'strokePosition' : prop];
    const k = RIVE_PROPERTY_KEYS[prop];
    return k == null ? null : k;
  }

  /** propertyKey of a constraint / IK bind. `distance` and `offset` map to different keys per constraint type. */
  function constraintBindKey(c, kind, prop) {
    const isIk = kind === 'ik';
    const type = isIk ? 'ik' : c.type;
    if (prop === 'strength') return 172;
    if (isIk) return prop === 'invertDirection' ? 174 : null;
    if (type === 'transform') return prop === 'originX' ? 372 : prop === 'originY' ? 373 : null;
    if (type === 'distance') return prop === 'distance' ? 177 : null;
    if (type === 'followPath') return prop === 'distance' ? 363 : prop === 'orient' ? 364 : prop === 'offset' ? 365 : null;
    if (type === 'rotation' && (prop === 'copyFactorY' || prop === 'minValueY' || prop === 'maxValueY')) return null;
    return ({ copyFactor: 182, minValue: 183, maxValue: 184, copyFactorY: 185, minValueY: 186, maxValueY: 187 })[prop] ?? null;
  }

  /** Lines of <DataBindContext> children for an object's `binds`. */
  function bindLines(obj, kind) {
    const lines = [];
    for (const b of obj.binds || []) {
      const key = kind === 'constraint' || kind === 'ik' ? constraintBindKey(obj, kind, b.property) : bindKey(kind, b.property);
      if (key == null || !b.vmId || !b.propertyId) continue;
      const a = [`sourcePathIds="${vmSource(b.vmId, b.propertyId)}"`, `propertyKey="${key}"`];
      if (b.converterId) a.push(`converterId="${ref(b.converterId)}"`);
      lines.push(`<DataBindContext ${a.join(' ')}/>`);
    }
    return lines;
  }
  function emitBinds(obj, kind, depth) {
    for (const line of bindLines(obj, kind)) w(depth, line);
  }
  /** Emit a normally self-closing element, opening it when it carries data binds. */
  function emitLeaf(tag, attrs, depth, obj, kind) {
    const binds = obj ? bindLines(obj, kind) : [];
    if (!binds.length) { w(depth, `<${tag} ${attrs}/>`); return; }
    w(depth, `<${tag} ${attrs}>`);
    for (const b of binds) w(depth + 1, b);
    w(depth, `</${tag}>`);
  }
  /** Emit a BindableProperty* wrapping one or more DataBindContext lines (or a literal). */
  function emitBindable(type, depth, innerLines, propValue) {
    const meta = bindableOf(type);
    const va = propValue === undefined ? '' : ` propertyValue="${propValue}"`;
    w(depth, `<${meta.tag}${va}>`);
    for (const line of innerLines) w(depth + 1, line);
    w(depth, `</${meta.tag}>`);
  }

  // ---------------------------------------------------------------------------------------------
  // Geometry
  // ---------------------------------------------------------------------------------------------
  function emitGeometry(p, depth) {
    const pid = nid(); idMap.set(p.id, pid); kindOf.set(p.id, 'path');
    const a = [`name="${esc(p.name || 'Path')}"`, `id="${pid}"`];
    if (p.type === 'rect') {
      a.push(`width="${num(p.width)}"`, `height="${num(p.height)}"`);
      const linked = p.linkCornerRadius !== false;
      if (linked) {
        const r = Number(p.cornerRadiusTL) || 0;
        if (r) a.push(`cornerRadiusTL="${num(r)}"`, `cornerRadiusTR="${num(r)}"`, `cornerRadiusBL="${num(r)}"`, `cornerRadiusBR="${num(r)}"`);
      } else {
        for (const [k, attr] of [['cornerRadiusTL', 'cornerRadiusTL'], ['cornerRadiusTR', 'cornerRadiusTR'], ['cornerRadiusBL', 'cornerRadiusBL'], ['cornerRadiusBR', 'cornerRadiusBR']]) {
          if (Number(p[k])) a.push(`${attr}="${num(p[k])}"`);
        }
        a.push('linkCornerRadius="false"');
      }
      if (Number(p.originX ?? 0.5) !== 0.5) a.push(`originX="${num(p.originX)}"`);
      if (Number(p.originY ?? 0.5) !== 0.5) a.push(`originY="${num(p.originY)}"`);
      emitLeaf('Rectangle', a.join(' '), depth, p, 'path');
    } else if (p.type === 'ellipse') {
      a.push(`width="${num(p.width)}"`, `height="${num(p.height)}"`);
      if (Number(p.originX ?? 0.5) !== 0.5) a.push(`originX="${num(p.originX)}"`);
      if (Number(p.originY ?? 0.5) !== 0.5) a.push(`originY="${num(p.originY)}"`);
      emitLeaf('Ellipse', a.join(' '), depth, p, 'path');
    } else if (p.type === 'triangle') {
      a.push(`width="${num(p.width)}"`, `height="${num(p.height)}"`);
      if (Number(p.originX ?? 0.5) !== 0.5) a.push(`originX="${num(p.originX)}"`);
      if (Number(p.originY ?? 0.5) !== 0.5) a.push(`originY="${num(p.originY)}"`);
      emitLeaf('Triangle', a.join(' '), depth, p, 'path');
    } else if (p.type === 'polygon' || p.type === 'star') {
      if (Number(p.points ?? 5) !== 5) a.unshift(`points="${Math.round(p.points ?? 5)}"`);
      if (p.type === 'star') a.unshift(`innerRadius="${num(p.innerRadius ?? 0.5)}"`);
      if (Number(p.cornerRadius) > 0) a.unshift(`cornerRadius="${num(p.cornerRadius)}"`);
      a.push(`width="${num(p.width)}"`, `height="${num(p.height)}"`);
      if (Number(p.originX ?? 0.5) !== 0.5) a.push(`originX="${num(p.originX)}"`);
      if (Number(p.originY ?? 0.5) !== 0.5) a.push(`originY="${num(p.originY)}"`);
      emitLeaf(p.type === 'star' ? 'Star' : 'Polygon', a.join(' '), depth, p, 'path');
    } else if (p.type === 'points') {
      if (p.closed !== false) a.unshift('isClosed="true"');
      const skin = p.skin && (p.skin.tendons || []).length ? p.skin : null;
      w(depth, `<PointsPath ${a.join(' ')}>`);
      emitBinds(p, 'path', depth + 1);
      for (const v of p.vertices || []) {
        const vid = nid(); idMap.set(v.id, vid); kindOf.set(v.id, 'vertex');
        const base = `x="${num(v.x)}" y="${num(v.y)}" id="${vid}"`;
        const t = v.type || 'straight';
        const isCubic = t === 'mirrored' || t === 'asymmetric' || t === 'detached';
        const tag = t === 'mirrored' ? 'CubicMirroredVertex' : t === 'asymmetric' ? 'CubicAsymmetricVertex' : t === 'detached' ? 'CubicDetachedVertex' : 'StraightVertex';
        const extra = t === 'mirrored' ? ` rotation="${num(v.rotation)}" distance="${num(v.distance ?? 24)}"`
          : t === 'asymmetric' ? ` rotation="${num(v.rotation)}" inDistance="${num(v.inDistance ?? 24)}" outDistance="${num(v.outDistance ?? 24)}"`
            : t === 'detached' ? ` inRotation="${num(v.inRotation ?? Math.PI)}" inDistance="${num(v.inDistance ?? 24)}" outRotation="${num(v.outRotation ?? 0)}" outDistance="${num(v.outDistance ?? 24)}"`
              : (Number(v.radius) ? ` radius="${num(v.radius)}"` : '');
        // Skin weights only exist relative to a Skin's tendon list (docs/rigging.md).
        const pw = skin ? S.packWeights(v.weights) : null;
        if (!pw) { emitLeaf(tag, `${base}${extra}`, depth + 1, v, 'vertex'); continue; }
        w(depth + 1, `<${tag} ${base}${extra}>`);
        emitBinds(v, 'vertex', depth + 2);
        if (isCubic) {
          const pi = S.packWeights(v.inWeights || v.weights) || pw;
          const po = S.packWeights(v.outWeights || v.weights) || pw;
          w(depth + 2, `<CubicWeight values="${pw.values}" indices="${pw.indices}" inIndices="${pi.indices}" inValues="${pi.values}" outIndices="${po.indices}" outValues="${po.values}"/>`);
        } else {
          w(depth + 2, `<Weight values="${pw.values}" indices="${pw.indices}"/>`);
        }
        w(depth + 1, `</${tag}>`);
      }
      if (skin) {
        // Skin + Tendons live in artboard space at bind time (RML ids resolved after the whole tree is emitted).
        w(depth + 1, `<Skin ${bindAttrs(skin.bind)} name="${esc(skin.name || 'Skin')}">`);
        for (const t of skin.tendons) {
          w(depth + 2, `<Tendon boneId="${ref(t.boneId)}" ${bindAttrs(t.bind)} name="${esc(t.name || 'Tendon')}"/>`);
        }
        w(depth + 1, '</Skin>');
      }
      w(depth, '</PointsPath>');
    } else {
      emitLeaf('Rectangle', `width="${num(p.width ?? 100)}" height="${num(p.height ?? 80)}" ${a.join(' ')}`, depth, p, 'path');
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Paints
  // ---------------------------------------------------------------------------------------------
  function emitSource(src, depth, ownerId) {
    if (!src) return;
    const sid = nid(); idMap.set(src.id, sid); kindOf.set(src.id, 'source');
    if (src.type === 'solid') {
      emitLeaf('SolidColor', `colorValue="${toRiveColor(src.color)}" name="Color" id="${sid}"`, depth, src, 'source');
      return;
    }
    const tag = src.type === 'radial' ? 'RadialGradient' : 'LinearGradient';
    const a = [`startX="${num(src.startX)}"`, `startY="${num(src.startY)}"`, `endX="${num(src.endX)}"`, `endY="${num(src.endY)}"`];
    if (Number(src.opacity ?? 1) !== 1) a.push(`opacity="${num(src.opacity)}"`);
    a.push('name="Gradient"', `id="${sid}"`);
    w(depth, `<${tag} ${a.join(' ')}>`);
    emitBinds(src, 'source', depth + 1);
    const stops = [...(src.stops || [])].sort((x, y) => (x.position || 0) - (y.position || 0));
    for (const st of stops) {
      const gid = nid(); idMap.set(st.id, gid); kindOf.set(st.id, 'stop');
      emitLeaf('GradientStop', `colorValue="${toRiveColor(st.color)}" position="${num(st.position, 4)}" id="${gid}"`, depth + 1, st, 'stop');
    }
    w(depth, `</${tag}>`);
    void ownerId;
  }

  function emitPaint(p, depth) {
    if (p.visible === false) { w(depth, `<!-- paint "${esc(p.name || p.kind)}" hidden in editor; not exported -->`); return; }
    const pid = nid(); idMap.set(p.id, pid); kindOf.set(p.id, 'paint');
    const isStroke = p.kind === 'stroke';
    const a = [`name="${esc(p.name || (isStroke ? 'Stroke' : 'Fill'))}"`, `id="${pid}"`];
    if (isStroke) {
      a.unshift(`thickness="${num(p.thickness ?? 2)}"`);
      if (p.cap && p.cap !== 'butt') a.push(`cap="${esc(p.cap)}"`);
      if (p.join && p.join !== 'miter') a.push(`join="${esc(p.join)}"`);
      if (p.position && p.position !== 'center') a.push(`position="${esc(p.position)}"`);
    } else {
      // Oracle fact (rive docs/gotchas.md): a feathered Fill renders NOTHING unless fillRule="clockwise".
      // The editor switches the rule for you when you feather a fill, so the exporter does the same.
      const rule = p.feather ? 'clockwise' : (p.fillRule || 'nonZero');
      if (rule !== 'nonZero') a.push(`fillRule="${esc(rule)}"`);
    }
    w(depth, `<${isStroke ? 'Stroke' : 'Fill'} ${a.join(' ')}>`);
    emitBinds(p, 'paint', depth + 1);
    if (isStroke && p.trim) {
      const tid = nid(); idMap.set(p.trim.id, tid); kindOf.set(p.trim.id, 'trim');
      const ta = [`start="${num(p.trim.start ?? 0)}"`, `end="${num(p.trim.end ?? 1)}"`, `offset="${num(p.trim.offset ?? 0)}"`];
      if (p.trim.mode === 'synchronized') ta.push('modeValue="synchronized"');
      ta.push('name="Trim"', `id="${tid}"`);
      w(depth + 1, `<TrimPath ${ta.join(' ')}/>`);
    }
    if (isStroke && p.dash && (p.dash.dashes || []).length) {
      const did = nid(); idMap.set(p.dash.id, did); kindOf.set(p.dash.id, 'dash');
      const da = [`offset="${num(p.dash.offset ?? 0)}"`];
      if (p.dash.offsetIsPercentage) da.push('offsetIsPercentage="true"');
      da.push('name="Dash"', `id="${did}"`);
      w(depth + 1, `<DashPath ${da.join(' ')}>`);
      for (const d of p.dash.dashes) {
        const eid = nid(); idMap.set(d.id, eid); kindOf.set(d.id, 'dashEntry');
        w(depth + 2, `<Dash length="${num(d.length ?? 0)}"${d.lengthIsPercentage ? ' lengthIsPercentage="true"' : ''} id="${eid}"/>`);
      }
      w(depth + 1, '</DashPath>');
    }
    emitSource(p.source, depth + 1, pid);
    if (p.feather) {
      const fid = nid(); idMap.set(p.feather.id, fid); kindOf.set(p.feather.id, 'feather');
      const fa = [`strength="${num(p.feather.strength ?? 0)}"`];
      if (Number(p.feather.offsetX)) fa.push(`offsetX="${num(p.feather.offsetX)}"`);
      if (Number(p.feather.offsetY)) fa.push(`offsetY="${num(p.feather.offsetY)}"`);
      if (p.feather.inner) fa.push('inner="true"');
      fa.push('name="Feather"', `id="${fid}"`);
      w(depth + 1, `<Feather ${fa.join(' ')}/>`);
    }
    w(depth, `</${isStroke ? 'Stroke' : 'Fill'}>`);
  }

  // ---------------------------------------------------------------------------------------------
  // Nodes
  // ---------------------------------------------------------------------------------------------
  /** Skin / Tendon bind transform: Mat2D(xx, xy, yx, yy, tx, ty); identity components omitted. */
  function bindAttrs(bind) {
    const a = S.matToAttrs(S.matFromAttrs(bind || {}));
    const out = [];
    if (a.xx !== 1) out.push(`xx="${num(a.xx, 5)}"`);
    if (a.xy !== 0) out.push(`xy="${num(a.xy, 5)}"`);
    if (a.yx !== 0) out.push(`yx="${num(a.yx, 5)}"`);
    if (a.yy !== 1) out.push(`yy="${num(a.yy, 5)}"`);
    if (a.tx !== 0) out.push(`tx="${num(a.tx, 5)}"`);
    if (a.ty !== 0) out.push(`ty="${num(a.ty, 5)}"`);
    return out.join(' ');
  }

  function transformAttrs(n) {
    const a = [];
    if (Number(n.x)) a.push(`x="${num(n.x)}"`);
    if (Number(n.y)) a.push(`y="${num(n.y)}"`);
    if (Number(n.rotation)) a.push(`rotation="${num(n.rotation, 5)}"`);
    if (n.scaleX != null && Number(n.scaleX) !== 1) a.push(`scaleX="${num(n.scaleX)}"`);
    if (n.scaleY != null && Number(n.scaleY) !== 1) a.push(`scaleY="${num(n.scaleY)}"`);
    if (n.opacity != null && Number(n.opacity) !== 1) a.push(`opacity="${num(n.opacity)}"`);
    return a;
  }

  // --- M2 constraints (docs/rive-spec-notes/m2-constraints.md) -----------------------------------
  // Constraint elements are children of the constrained component; `rotation`/`minValue`/`maxValue` of
  // RotationConstraint are radians. A targetId that matches no emitted element is a CLI build error, so
  // constraints with a dangling / hidden target are left out with a comment.
  const CONSTRAINT_TAGS = {
    translation: 'TranslationConstraint', rotation: 'RotationConstraint', scale: 'ScaleConstraint',
    transform: 'TransformConstraint', distance: 'DistanceConstraint', followPath: 'FollowPathConstraint',
  };
  const isEmittedNode = (id) => {
    let n = doc.nodes[id];
    while (n) {
      if (n.visible === false || n.type === 'clip' || n.type === 'text' || n.type === 'image') return false;
      n = n.parent ? doc.nodes[n.parent] : null;
    }
    return true;
  };
  /** Resolve a constraint target to something that will exist in the RML, or null. */
  function constraintTarget(c) {
    const id = c.targetId;
    if (!id) return null;
    const tn = doc.nodes[id];
    if (tn) return isEmittedNode(id) && tn.type !== 'clip' ? { domId: id } : null;
    if (c.type !== 'followPath') return null; // only follow-path may ride a single Path
    const o = S.findObject(doc, id);
    if (o && o.kind === 'path' && o.node && o.node.type === 'shape' && isEmittedNode(o.node.id)) return { domId: id };
    return null;
  }
  function emitConstraints(n, depth) {
    for (const c of n.constraints || []) {
      const tag = CONSTRAINT_TAGS[c.type];
      if (!tag) continue;
      const tgt = constraintTarget(c);
      if (!tgt) {
        skipped.push(`constraint "${c.name || c.type}" (target not exported)`);
        w(depth, `<!-- constraint "${esc(c.name || c.type)}" skipped: target not exported -->`);
        continue;
      }
      const cid = nid(); idMap.set(c.id, cid); kindOf.set(c.id, 'constraint');
      const a = [`targetId="${ref(tgt.domId)}"`];
      const loc = (v) => v === 'local' || v === 1 || v === '1';
      if (Number(c.strength ?? 1) !== 1) a.push(`strength="${num(c.strength, 5)}"`);
      if (c.type === 'distance') {
        if (Number(c.distance ?? 100) !== 100) a.push(`distance="${num(c.distance, 5)}"`);
        if (c.mode && c.mode !== 'closer') a.push(`modeValue="${esc(c.mode)}"`);
      } else if (c.type === 'followPath') {
        if (Number(c.distance ?? 0) !== 0) a.push(`distance="${num(c.distance, 5)}"`);
        if (c.orient === false) a.push('orient="false"');
        if (c.offset) a.push('offset="true"');
        if (loc(c.sourceSpace)) a.push('sourceSpaceValue="local"');
        if (loc(c.destSpace)) a.push('destSpaceValue="local"');
      } else if (c.type === 'transform') {
        if (Number(c.originX ?? 0) !== 0) a.push(`originX="${num(c.originX, 5)}"`);
        if (Number(c.originY ?? 0) !== 0) a.push(`originY="${num(c.originY, 5)}"`);
        if (loc(c.sourceSpace)) a.push('sourceSpaceValue="local"');
        if (loc(c.destSpace)) a.push('destSpaceValue="local"');
      } else {
        // translation / rotation / scale
        if (loc(c.sourceSpace)) a.push('sourceSpaceValue="local"');
        if (loc(c.destSpace)) a.push('destSpaceValue="local"');
        if (loc(c.minMaxSpace)) a.push('minMaxSpaceValue="local"');
        if (Number(c.copyFactor ?? 1) !== 1) a.push(`copyFactor="${num(c.copyFactor, 5)}"`);
        if (c.type !== 'rotation' && Number(c.copyFactorY ?? 1) !== 1) a.push(`copyFactorY="${num(c.copyFactorY, 5)}"`);
        if (c.doesCopy === false) a.push('doesCopy="false"');
        if (c.type !== 'rotation' && c.doesCopyY === false) a.push('doesCopyY="false"');
        if (c.offset) a.push('offset="true"');
        if (c.min) a.push(`min="true" minValue="${num(c.minValue ?? 0, 5)}"`);
        if (c.max) a.push(`max="true" maxValue="${num(c.maxValue ?? 0, 5)}"`);
        if (c.type !== 'rotation') {
          if (c.minY) a.push(`minY="true" minValueY="${num(c.minValueY ?? 0, 5)}"`);
          if (c.maxY) a.push(`maxY="true" maxValueY="${num(c.maxValueY ?? 0, 5)}"`);
        }
      }
      a.push(`name="${esc(c.name || S.CONSTRAINT_LABELS[c.type] || c.type)}"`, `id="${cid}"`);
      // Constraint binds are <DataBindContext> children of the constraint element (property keys 172/182/...).
      const cb = bindLines(c, 'constraint');
      if (!cb.length) { w(depth, `<${tag} ${a.join(' ')}/>`); continue; }
      w(depth, `<${tag} ${a.join(' ')}>`);
      for (const line of cb) w(depth + 1, line);
      w(depth, `</${tag}>`);
    }
  }

  function emitNode(id, depth) {
    const n = doc.nodes[id];
    if (!n) return;
    if (n.visible === false) { w(depth, `<!-- "${esc(n.name)}" hidden; not exported -->`); return; }
    if (n.type === 'shape') {
      const rid = nid(); idMap.set(n.id, rid); kindOf.set(n.id, 'node');
      const a = [...transformAttrs(n), `name="${esc(n.name)}"`, `id="${rid}"`];
      w(depth, `<Shape ${a.join(' ')}>`);
      emitBinds(n, 'node', depth + 1);
      emitConstraints(n, depth + 1);
      for (const p of n.paths || []) emitGeometry(p, depth + 1);
      for (const p of n.paints || []) emitPaint(p, depth + 1);
      w(depth, '</Shape>');
    } else if (n.type === 'node') {
      const rid = nid(); idMap.set(n.id, rid); kindOf.set(n.id, 'node');
      const a = [...transformAttrs(n), `name="${esc(n.name)}"`, `id="${rid}"`];
      w(depth, `<Node ${a.join(' ')}>`);
      emitBinds(n, 'node', depth + 1);
      emitConstraints(n, depth + 1);
      for (const c of n.children || []) emitNode(c, depth + 1);
      w(depth, '</Node>');
    } else if (n.type === 'bone') {
      // A bone whose parent is another bone is emitted nested inside it by emitBone.
      const par = n.parent ? doc.nodes[n.parent] : null;
      if (par && par.type === 'bone') return;
      emitBone(n, depth, false);
    } else {
      skipped.push(`${n.type} "${n.name}"`);
      w(depth, `<!-- ${n.type} "${esc(n.name)}" is not exported to RML yet -->`);
    }
  }

  /**
   * Bones (docs/rigging.md): a chain root is <RootBone x y length rotation>, its children are nested
   * <Bone length rotation> elements that inherit the parent's tip. An IKConstraint must sit on a Bone.
   */
  function emitBone(n, depth, isChild) {
    const rid = nid(); idMap.set(n.id, rid); kindOf.set(n.id, 'bone');
    const tag = isChild ? 'Bone' : 'RootBone';
    const a = [];
    if (!isChild) { if (Number(n.x)) a.push(`x="${num(n.x)}"`); if (Number(n.y)) a.push(`y="${num(n.y)}"`); }
    a.push(`length="${num(n.w ?? 80)}"`, `rotation="${num(n.rotation || 0, 5)}"`);
    if (n.scaleX != null && Number(n.scaleX) !== 1) a.push(`scaleX="${num(n.scaleX)}"`);
    if (n.scaleY != null && Number(n.scaleY) !== 1) a.push(`scaleY="${num(n.scaleY)}"`);
    if (n.opacity != null && Number(n.opacity) !== 1) a.push(`opacity="${num(n.opacity)}"`);
    a.push(`name="${esc(n.name)}"`, `id="${rid}"`);
    w(depth, `<${tag} ${a.join(' ')}>`);
    const ik = n.ik && n.ik.targetId && doc.nodes[n.ik.targetId];
    if (ik) {
      const ia = [`targetId="${ref(n.ik.targetId)}"`];
      if (Number(n.ik.parentBoneCount)) ia.push(`parentBoneCount="${Math.max(0, Math.round(Number(n.ik.parentBoneCount)))}"`);
      if (n.ik.invertDirection) ia.push('invertDirection="true"');
      if (n.ik.strength != null && Number(n.ik.strength) !== 1) ia.push(`strength="${num(n.ik.strength)}"`);
      ia.push(`name="${esc(n.ik.name || 'IK')}"`);
      // the IKConstraint carries an id so timeline tracks can key it (strength / invertDirection, KeyedObject)
      if (n.ik.id) { const ikid = nid(); idMap.set(n.ik.id, ikid); kindOf.set(n.ik.id, 'ik'); ia.push(`id="${ikid}"`); }
      // IK binds (strength 172 number / invertDirection 174 boolean) are children of IKConstraint.
      const ikBinds = bindLines(n.ik, 'ik');
      if (!ikBinds.length) w(depth + 1, `<IKConstraint ${ia.join(' ')}/>`);
      else {
        w(depth + 1, `<IKConstraint ${ia.join(' ')}>`);
        for (const line of ikBinds) w(depth + 2, line);
        w(depth + 1, '</IKConstraint>');
      }
    }
    emitConstraints(n, depth + 1);
    for (const cid of n.children || []) {
      const c = doc.nodes[cid]; if (!c) continue;
      if (c.visible === false) { w(depth + 1, `<!-- "${esc(c.name)}" hidden; not exported -->`); continue; }
      if (c.type === 'bone') emitBone(c, depth + 1, true);
      else emitNode(cid, depth + 1);
    }
    w(depth, `</${tag}>`);
  }

  // ---------------------------------------------------------------------------------------------
  // Animations
  // ---------------------------------------------------------------------------------------------
  function keyType(kind, prop, value, isColor) {
    if (isColor) return 'color';
    if (kind === 'path' && prop === 'points') return 'uint';
    if (kind === 'paint' && prop === 'fillRule') return 'uint';
    if (kind === 'paint' && prop === 'isVisible') return 'bool';
    if (typeof value === 'boolean') return 'bool'; // constraint `orient` (FollowPathConstraint)
    return typeof value === 'number' ? 'double' : 'skip';
  }

  function emitAnimation(anim, depth, aid) {
    idMap.set(anim.id, aid);
    const a = [`loopValue="${esc(anim.loop || 'oneShot')}"`, `duration="${Math.max(1, Math.round(anim.duration || 1))}"`, `fps="${Math.round(anim.fps || 60)}"`, `name="${esc(anim.name || 'Timeline')}"`, `id="${aid}"`];
    w(depth, `<LinearAnimation ${a.join(' ')}>`);
    let skippedTracks = 0;
    for (const tr of anim.tracks || []) {
      const oid = idMap.get(tr.objectId);
      const kind = kindOf.get(tr.objectId);
      if (!oid || !kind) { skippedTracks += 1; continue; }
      const prop = rmlProperty(kind, tr.property);
      let wroteObj = false;
      for (const k of [...(tr.keyframes || [])].sort((x, y) => x.frame - y.frame)) {
        const kt = keyType(kind, prop, k.value, prop === 'colorValue');
        if (kt === 'skip') { skippedTracks += 1; continue; }
        if (!wroteObj) { w(depth + 1, `<KeyedObject objectId="${oid}">`); w(depth + 2, `<KeyedProperty property="${esc(prop)}">`); wroteObj = true; }
        const interp = k.interp || (k === tr.keyframes[tr.keyframes.length - 1] ? 'hold' : 'linear');
        let tag; let value;
        if (kt === 'color') { tag = 'KeyFrameColor'; value = toRiveColor(k.value); }
        else if (kt === 'uint') { tag = 'KeyFrameUint'; value = kind === 'paint' && prop === 'fillRule' ? String(FILL_RULE_IDS[k.value] ?? 0) : String(Math.round(Number(k.value) || 0)); }
        else if (kt === 'bool') { tag = 'KeyFrameBool'; value = k.value ? 'true' : 'false'; }
        else { tag = 'KeyFrameDouble'; value = num(k.value, 5); }
        const fa = [`value="${value}"`, `interpolationType="${esc(interp)}"`];
        if (Math.round(k.frame) !== 0) fa.push(`frame="${Math.round(k.frame)}"`);
        let interpEl = '';
        if (interp === 'cubic') { const e = k.ease && k.ease.x1 != null ? k.ease : S.EASE_PRESETS.easeInOut; interpEl = `<CubicEaseInterpolator x1="${num(e.x1)}" y1="${num(e.y1)}" x2="${num(e.x2)}" y2="${num(e.y2)}"/>`; }
        else if (interp === 'cubicValue') { const e = k.ease || {}; interpEl = `<CubicValueInterpolator x1="${num(e.x1 ?? 0.42)}" y1="${num(e.y1 ?? 0)}" x2="${num(e.x2 ?? 0.58)}" y2="${num(e.y2 ?? 1)}"/>`; }
        else if (interp === 'elastic') { const e = k.ease || {}; interpEl = `<ElasticInterpolator easingValue="${ELASTIC_IDS[e.easingValue] ?? 1}" amplitude="${num(e.amplitude ?? 1)}" period="${num(e.period ?? 0.4)}"/>`; }
        w(depth + 3, interpEl ? `<${tag} ${fa.join(' ')}>${interpEl}</${tag}>` : `<${tag} ${fa.join(' ')}/>`);
      }
      if (wroteObj) { w(depth + 2, '</KeyedProperty>'); w(depth + 1, '</KeyedObject>'); }
    }
    if (skippedTracks) w(depth + 1, `<!-- ${skippedTracks} track(s) skipped (target not exported or unsupported property) -->`);
    w(depth, '</LinearAnimation>');
  }

  // ---------------------------------------------------------------------------------------------
  // State machines (M3): layers, Animation/Blend states, transitions, conditions, listeners
  // ---------------------------------------------------------------------------------------------
  function emitInputCond(c, depth) {
    const inp = (machineInputs || []).find((x) => x.id === c.inputId);
    const type = inp ? inp.type : 'bool';
    const op = S.opName ? S.opName(c.op) : (c.op || 'equal');
    if (type === 'trigger') { w(depth, `<TransitionTriggerCondition inputId="${ref(c.inputId)}"/>`); return; }
    if (type === 'number') {
      w(depth, `<TransitionNumberCondition inputId="${ref(c.inputId)}"${op !== 'equal' ? ` opValue="${op}"` : ''} value="${num(c.value, 5)}"/>`);
      return;
    }
    w(depth, `<TransitionBoolCondition inputId="${ref(c.inputId)}"${op !== 'equal' ? ` opValue="${op}"` : ''}/>`);
  }

  function emitVmCond(c, depth, vmId) {
    const vid = c.vmId || vmId;
    const type = vmTypeOf(vid, c.propertyId);
    const meta = bindableOf(type);
    const op = S.opName ? S.opName(c.op) : (c.op || 'equal');
    const ctx = [`sourcePathIds="${vmSource(vid, c.propertyId)}"`, `propertyKey="${meta.key}"`];
    if (c.converterId) ctx.push(`converterId="${ref(c.converterId)}"`);
    let value = c.value;
    if (value === undefined) value = type === 'trigger' ? true : type === 'boolean' ? true : type === 'number' ? 0 : '';
    const la = type === 'boolean' || type === 'trigger' ? `value="${value ? 'true' : 'false'}"`
      : type === 'number' ? `value="${num(value, 5)}"`
        : type === 'color' ? `value="${toRiveColor(value)}"` : `value="${esc(value)}"`;
    w(depth, `<TransitionViewModelCondition${op !== 'equal' ? ` opValue="${op}"` : ''}>`);
    w(depth + 1, '<TransitionPropertyViewModelComparator>');
    emitBindable(type, depth + 2, [`<DataBindContext ${ctx.join(' ')}/>`]);
    w(depth + 1, '</TransitionPropertyViewModelComparator>');
    w(depth + 1, `<${meta.literal} ${la}/>`);
    w(depth, '</TransitionViewModelCondition>');
  }

  function emitTransition(tr, depth, vmId) {
    const a = [`stateToId="${ref(tr.to)}"`];
    if (tr.disabled) a.push('disabled="true"');
    if (tr.enableExitTime) a.push('enableExitTime="true"');
    if (tr.exitTimeIsPercentage) a.push('exitTimeIsPercetange="true"'); // sic - the format's own typo
    if (tr.durationIsPercentage) a.push('durationIsPercentage="true"');
    if (tr.pauseOnExit) a.push('pauseOnExit="true"');
    if (tr.enableEarlyExit) a.push('enableEarlyExit="true"');
    const dur = Math.max(0, Math.round(Number(tr.duration) || 0));
    if (dur > 0) a.push(`duration="${dur}"`);
    const exit = Math.max(0, Math.round(Number(tr.exitTime) || 0));
    if (exit > 0) a.push(`exitTime="${exit}"`);
    if (tr.interpolationType && tr.interpolationType !== 'linear') a.push(`interpolationType="${esc(tr.interpolationType)}"`);
    if (tr.randomWeight != null && Number(tr.randomWeight) !== 1) a.push(`randomWeight="${Math.round(Number(tr.randomWeight))}"`);
    const conds = tr.conditions || [];
    if (!conds.length) { w(depth, `<StateTransition ${a.join(' ')}/>`); return; }
    w(depth, `<StateTransition ${a.join(' ')}>`);
    for (const c of conds) {
      if (c.kind === 'input') emitInputCond(c, depth + 1);
      else emitVmCond(c, depth + 1, vmId);
    }
    w(depth, '</StateTransition>');
  }

  function emitState(state, depth, vmId) {
    const sid = nid(); idMap.set(state.id, sid);
    const a = [`x="${num(state.x, 0)}"`, `y="${num(state.y, 0)}"`, `id="${sid}"`];
    const trs = state.transitions || [];
    const emitTransitions = (d) => { for (const tr of trs) emitTransition(tr, d, vmId); };
    if (state.type === 'blend1d') {
      const src = state.source || {};
      const byInput = src.kind === 'input';
      const tag = byInput ? 'BlendState1DInput' : 'BlendState1DViewModel';
      if (byInput) a.unshift(`inputId="${ref(src.inputId)}"`);
      if (state.reset) a.push('reset="true"');
      w(depth, `<${tag} ${a.join(' ')}>`);
      if (!byInput) {
        const type = vmTypeOf(src.vmId, src.propertyId);
        const meta = bindableOf(type);
        const ctx = [`sourcePathIds="${vmSource(src.vmId, src.propertyId)}"`, `propertyKey="${meta.key}"`];
        if (src.converterId) ctx.push(`converterId="${ref(src.converterId)}"`);
        emitBindable(type, depth + 1, [`<DataBindContext ${ctx.join(' ')}/>`]);
      }
      // BlendAnimation1D children MUST be ascending by value (runtime binary searches, does not check).
      const list = [...(state.animations || [])].sort((p, q) => Number(p.value || 0) - Number(q.value || 0));
      for (const ba of list) {
        if (!ba.animationId) continue;
        w(depth + 1, `<BlendAnimation1D animationId="${ref(ba.animationId)}" value="${num(ba.value, 4)}"/>`);
      }
      emitTransitions(depth + 1);
      w(depth, `</${tag}>`);
      return;
    }
    if (state.type === 'blendDirect') {
      if (state.reset) a.push('reset="true"');
      w(depth, `<BlendStateDirect ${a.join(' ')}>`);
      for (const ba of state.animations || []) {
        if (!ba.animationId) continue;
        const src = ba.source || 'mixValue';
        const da = [`animationId="${ref(ba.animationId)}"`];
        let bindLine = null;
        if (src === 'input') { da.push(`inputId="${ref(ba.inputId)}"`, 'blendSource="0"'); }
        else if (src === 'vm') {
          da.push('blendSource="2"');
          const type = vmTypeOf(ba.vmId, ba.propertyId);
          const meta = bindableOf(type);
          const ctx = [`sourcePathIds="${vmSource(ba.vmId, ba.propertyId)}"`, `propertyKey="${meta.key}"`];
          if (ba.converterId) ctx.push(`converterId="${ref(ba.converterId)}"`);
          bindLine = { type, line: `<DataBindContext ${ctx.join(' ')}/>` };
        } else { da.push(`mixValue="${num(ba.mixValue ?? 100, 4)}"`, 'blendSource="1"'); }
        if (bindLine) {
          w(depth + 1, `<BlendAnimationDirect ${da.join(' ')}>`);
          emitBindable(bindLine.type, depth + 2, [bindLine.line]);
          w(depth + 1, '</BlendAnimationDirect>');
        } else w(depth + 1, `<BlendAnimationDirect ${da.join(' ')}/>`);
      }
      emitTransitions(depth + 1);
      w(depth, '</BlendStateDirect>');
      return;
    }
    // AnimationState
    if (!state.animationId) { w(depth, `<!-- state without animation skipped -->`); return; }
    a.unshift(`animationId="${ref(state.animationId)}"`);
    if (state.speed != null && Number(state.speed) !== 1) a.push(`speed="${num(state.speed, 4)}"`);
    if (state.reset) a.push('reset="true"');
    if (state.random) a.push('random="true"');
    if (!trs.length) { w(depth, `<AnimationState ${a.join(' ')}/>`); return; }
    w(depth, `<AnimationState ${a.join(' ')}>`);
    emitTransitions(depth + 1);
    w(depth, '</AnimationState>');
  }

  function emitFireActions(owner, depth) {
    for (const a of owner?.actions || []) {
      if (a.type === 'fireEvent') {
        const occurs = a.occurs === 'atEnd' ? '1' : '0';
        w(depth, `<StateMachineFireEvent eventId="${ref(a.eventId)}" occursValue="${occurs}"/>`);
      }
    }
  }

  function vmValueAttr(type, value) {
    if (type === 'boolean') return value ? 'true' : 'false';
    if (type === 'number') return num(value, 5);
    if (type === 'color') return toRiveColor(value);
    if (type === 'trigger') return '1';
    return esc(value == null ? '' : value);
  }

  function emitListener(l, depth) {
    const lid = nid(); idMap.set(l.id, lid);
    const type = l.type || l.listenerType || 'click';
    const a = [`targetId="${l.targetId ? ref(l.targetId) : ref('__artboard')}"`, `listenerTypeValue="${esc(type)}"`, `name="${esc(l.name || 'Listener')}"`, `id="${lid}"`];
    if (l.enabled === false) a.push('disabled="true"');
    const actions = l.actions || [];
    if (!actions.length) { w(depth, `<StateMachineListenerSingle ${a.join(' ')}/>`); return; }
    w(depth, `<StateMachineListenerSingle ${a.join(' ')}>`);
    actions.forEach((act, idx) => {
      const d = depth + 1;
      const v = act.value;
      switch (act.type) {
        case 'vmSet':
        case 'vmToggle': {
          const vmId = act.vmId; const propId = act.propertyId;
          const type = vmTypeOf(vmId, propId);
          const meta = bindableOf(type);
          if (act.type === 'vmToggle') {
            let conv = act.converterId ? ref(act.converterId) : null;
            if (!conv) {
              const key = `__neg_${l.id}_${idx}`; const rid = nid(); idMap.set(key, rid);
              autoConverters.push({ key, rmlId: rid });
              conv = ref(key);
            }
            const readId = nid();
            const ctx = (extra) => `<DataBindContext sourcePathIds="${vmSource(vmId, propId)}" propertyKey="${meta.key}" ${extra}/>`;
            w(d, `<ListenerViewModelChange fromViewModelProperty="true" fromDataBindId="${readId}">`);
            w(d + 1, `<${meta.tag}>`);
            w(d + 2, ctx(`id="${readId}" converterId="${conv}"`));
            w(d + 2, ctx('direction="true"'));
            w(d + 1, `</${meta.tag}>`);
            w(d, '</ListenerViewModelChange>');
          } else {
            const hasInputVal = act.inputValue && act.inputValue !== 'none';
            w(d, `<ListenerViewModelChange${hasInputVal ? ` inputValue="${esc(act.inputValue)}"` : ''}>`);
            const val = hasInputVal ? undefined : vmValueAttr(type, v === undefined ? (type === 'boolean' ? true : 0) : v);
            emitBindable(type, d + 1, [`<DataBindContext sourcePathIds="${vmSource(vmId, propId)}" propertyKey="${meta.key}" direction="true"/>`], val);
            w(d, '</ListenerViewModelChange>');
          }
          break;
        }
        case 'vmFire': {
          const meta = bindableOf('trigger');
          w(d, '<ListenerViewModelChange>');
          emitBindable('trigger', d + 1, [`<DataBindContext sourcePathIds="${vmSource(act.vmId, act.propertyId)}" propertyKey="${meta.key}" direction="true"/>`], '1');
          w(d, '</ListenerViewModelChange>');
          break;
        }
        case 'inputSet': {
          const inp = (machineInputs || []).find((x) => x.id === act.inputId);
          const typ = inp ? inp.type : 'bool';
          if (typ === 'number') w(d, `<ListenerNumberChange inputId="${ref(act.inputId)}" value="${num(act.value, 5)}"/>`);
          else if (typ === 'trigger') w(d, `<ListenerTriggerChange inputId="${ref(act.inputId)}"/>`);
          else w(d, `<ListenerBoolChange inputId="${ref(act.inputId)}" value="${v === 'toggle' ? 'toggle' : v ? 'true' : 'false'}"/>`);
          break;
        }
        case 'inputFire': w(d, `<ListenerTriggerChange inputId="${ref(act.inputId)}"/>`); break;
        case 'inputNumber': w(d, `<ListenerNumberChange inputId="${ref(act.inputId)}" value="${num(act.value, 5)}"/>`); break;
        case 'alignTarget':
          w(d, `<ListenerAlignTarget targetId="${ref(act.targetId || l.targetId)}"${act.preserveOffset !== false ? ' preserveOffset="true"' : ''}/>`);
          break;
        case 'fireEvent': w(d, `<ListenerFireEvent eventId="${ref(act.eventId)}"/>`); break;
        default: break;
      }
    });
    w(depth, '</StateMachineListenerSingle>');
  }

  let machineInputs = null;
  function emitStateMachine(sm, depth) {
    const sid = nid(); idMap.set(sm.id, sid);
    machineInputs = sm.inputs || [];
    w(depth, `<StateMachine name="${esc(sm.name || 'State Machine 1')}" id="${sid}">`);
    for (const inp of machineInputs) {
      const iid = nid(); idMap.set(inp.id, iid);
      const typ = inp.type || 'bool';
      if (typ === 'number') w(depth + 1, `<StateMachineNumber value="${num(inp.value, 5)}" name="${esc(inp.name)}" id="${iid}"/>`);
      else if (typ === 'trigger') w(depth + 1, `<StateMachineTrigger name="${esc(inp.name)}" id="${iid}"/>`);
      else w(depth + 1, `<StateMachineBool${inp.value ? ' value="true"' : ''} name="${esc(inp.name)}" id="${iid}"/>`);
    }
    for (const layer of sm.layers || []) {
      const lid = nid(); idMap.set(layer.id, lid);
      w(depth + 1, `<StateMachineLayer name="${esc(layer.name || 'Layer 1')}" id="${lid}">`);
      // AnyState (transitions that can fire from any state)
      const any = layer.any || { x: 200, y: -60, transitions: [] };
      const anyA = [`x="${num(any.x, 0)}"`, `y="${num(any.y, 0)}"`];
      if ((any.transitions || []).length) {
        w(depth + 2, `<AnyState ${anyA.join(' ')}>`);
        for (const tr of any.transitions) emitTransition(tr, depth + 3, ab.viewModelId);
        w(depth + 2, '</AnyState>');
      } else w(depth + 2, `<AnyState ${anyA.join(' ')}/>`);
      // ExitState
      const exit = layer.exit || { x: 600, y: -60 };
      const exitId = nid(); idMap.set(exit.id || '__exit', exitId);
      w(depth + 2, `<ExitState x="${num(exit.x, 0)}" y="${num(exit.y, 0)}" id="${exitId}"/>`);
      // EntryState
      const entry = layer.entry || { x: 40, y: 100, transitions: [] };
      w(depth + 2, `<EntryState x="${num(entry.x, 0)}" y="${num(entry.y, 0)}">`);
      for (const tr of entry.transitions || []) emitTransition(tr, depth + 3, ab.viewModelId);
      w(depth + 2, '</EntryState>');
      for (const st of layer.states || []) {
        if (st.type === 'exit') { const eid = nid(); idMap.set(st.id, eid); w(depth + 2, `<ExitState x="${num(st.x)}" y="${num(st.y)}" id="${eid}"/>`); continue; }
        if (st.type === 'entry' || st.type === 'any') continue;
        emitState(st, depth + 2, ab.viewModelId);
      }
      w(depth + 1, '</StateMachineLayer>');
    }
    for (const l of sm.listeners || []) emitListener(l, depth + 1);
    w(depth, '</StateMachine>');
  }

  function emitJoystick(j, depth) {
    const jid = nid(); idMap.set(j.id, jid);
    const a = [`posX="${num(j.posX, 4)}"`, `posY="${num(j.posY, 4)}"`, `width="${num(j.width ?? 100, 4)}"`, `height="${num(j.height ?? 100, 4)}"`];
    if (Number(j.originX ?? 0.5) !== 0.5) a.push(`originX="${num(j.originX, 4)}"`);
    if (Number(j.originY ?? 0.5) !== 0.5) a.push(`originY="${num(j.originY, 4)}"`);
    if (Number(j.x)) a.push(`x="${num(j.x, 4)}"`);
    if (Number(j.y)) a.push(`y="${num(j.y, 4)}"`);
    if (j.invertX) a.push('invertX="true"');
    if (j.invertY) a.push('invertY="true"');
    if (j.xId) a.push(`xId="${ref(j.xId)}"`);
    if (j.yId) a.push(`yId="${ref(j.yId)}"`);
    if (j.handleSourceId) a.push(`handleSourceId="${ref(j.handleSourceId)}"`);
    a.push(`name="${esc(j.name || 'Joystick')}"`, `id="${jid}"`);
    const binds = bindLines(j, 'joystick');
    if (!binds.length) { w(depth, `<Joystick ${a.join(' ')}/>`); return; }
    w(depth, `<Joystick ${a.join(' ')}>`);
    for (const b of binds) w(depth + 1, b);
    w(depth, '</Joystick>');
  }

  // ---------------------------------------------------------------------------------------------
  // Root elements: converters, view models, events
  // ---------------------------------------------------------------------------------------------
  function emitConverter(c, rmlId, key) {
    const cid = rmlId || nid(); idMap.set(key || c.id, cid);
    const tag = { rangeMapper: 'DataConverterRangeMapper', negate: 'DataConverterBooleanNegate', toNumber: 'DataConverterToNumber', toString: 'DataConverterToString', operationValue: 'DataConverterOperationValue' }[c.type];
    if (!tag) return;
    const a = [];
    let interpEl = '';
    if (c.type === 'rangeMapper') {
      a.push(`minInput="${num(c.minInput, 5)}"`, `maxInput="${num(c.maxInput, 5)}"`, `minOutput="${num(c.minOutput, 5)}"`, `maxOutput="${num(c.maxOutput, 5)}"`);
      if (c.clampLower) a.push('clampLower="true"');
      if (c.clampUpper) a.push('clampUpper="true"');
      if (c.modulo) a.push('modulo="true"');
      if (c.reverse) a.push('reverse="true"');
      const interp = c.interpolationType || 'linear';
      if (interp !== 'linear') a.push(`interpolationType="${esc(interp)}"`);
      // The CLI only eases when the curve is a nested KeyFrameInterpolator child (probed via
      // rea/tools/probe-converter.mjs: interpolationType alone renders linear); mirror keyframes.
      // cubicValue is NOT eased by the CLI on a converter (a nested CubicValueInterpolator renders
      // linear), so only cubic and elastic carry a child.
      if (interp === 'cubic') { const e = c.ease && c.ease.x1 != null ? c.ease : S.EASE_PRESETS.easeInOut; interpEl = `<CubicEaseInterpolator x1="${num(e.x1)}" y1="${num(e.y1)}" x2="${num(e.x2)}" y2="${num(e.y2)}"/>`; }
      else if (interp === 'elastic') { const e = c.ease || {}; interpEl = `<ElasticInterpolator easingValue="${ELASTIC_IDS[e.easingValue] ?? 1}" amplitude="${num(e.amplitude ?? 1)}" period="${num(e.period ?? 0.4)}"/>`; }
    } else if (c.type === 'toString') {
      if (c.decimals != null) a.push(`decimals="${Math.round(Number(c.decimals) || 0)}"`);
      if (c.round) a.push('round="true"');
      if (c.trailingZeros) a.push('trailingZeros="true"');
    } else if (c.type === 'operationValue') {
      const op = S.OPERATION_TYPES.includes(c.operationType) ? c.operationType : 'add';
      a.push(`operationType="${esc(op)}"`, `operationValue="${num(c.operationValue, 1)}"`);
    }
    a.push(`name="${esc(c.name || tag.replace('DataConverter', ''))}"`, `id="${cid}"`);
    if (interpEl) { w(2, `<${tag} ${a.join(' ')}>`); w(3, interpEl); w(2, `</${tag}>`); }
    else w(2, `<${tag} ${a.join(' ')}/>`);
  }

  function emitViewModel(vm, depth) {
    const vid = nid(); idMap.set(vm.id, vid);
    w(depth, `<ViewModel defaultInstanceId="${ref(vm.defaultInstanceId || vm.instances?.[0]?.id || '')}" name="${esc(vm.name || 'ViewModel')}" id="${vid}">`);
    for (const p of vm.properties || []) {
      const pid = nid(); idMap.set(p.id, pid);
      const tag = { number: 'ViewModelPropertyNumber', boolean: 'ViewModelPropertyBoolean', string: 'ViewModelPropertyString', color: 'ViewModelPropertyColor', trigger: 'ViewModelPropertyTrigger' }[p.type] || 'ViewModelPropertyNumber';
      w(depth + 1, `<${tag} name="${esc(p.name || 'Property')}" id="${pid}"/>`);
    }
    for (const inst of vm.instances || []) {
      const iid = nid(); idMap.set(inst.id, iid);
      w(depth + 1, `<ViewModelInstance${inst.exports !== false ? ' exports="true"' : ''} name="${esc(inst.name || 'Default')}" id="${iid}">`);
      for (const p of vm.properties || []) {
        const pid = idMap.get(p.id);
        let val = inst.values && Object.prototype.hasOwnProperty.call(inst.values, p.id) ? inst.values[p.id] : p.default;
        if (val === undefined) val = p.type === 'number' ? 0 : p.type === 'boolean' ? false : p.type === 'string' ? '' : p.type === 'color' ? '#ffffffff' : 0;
        const itag = { number: 'ViewModelInstanceNumber', boolean: 'ViewModelInstanceBoolean', string: 'ViewModelInstanceString', color: 'ViewModelInstanceColor', trigger: 'ViewModelInstanceTrigger' }[p.type] || 'ViewModelInstanceNumber';
        const va = [`viewModelPropertyId="${pid}"`];
        if (p.type === 'trigger') { if (Number(val)) va.unshift('propertyValue="1"'); }
        else va.unshift(`propertyValue="${p.type === 'string' ? esc(val) : vmValueAttr(p.type, val)}"`);
        w(depth + 2, `<${itag} ${va.join(' ')}/>`);
      }
      w(depth + 1, '</ViewModelInstance>');
    }
    w(depth, '</ViewModel>');
  }

  // ---------------------------------------------------------------------------------------------
  // Assemble
  // ---------------------------------------------------------------------------------------------
  w(0, '<Rive version="1" kind="fragment">');
  const machines = doc.stateMachines || [];
  const defaultMachine = (opts.machineId && machines.find((m) => m.id === opts.machineId))
    || machines.find((m) => m.isDefault) || machines[0] || null;
  const artA = [`width="${num(ab.width)}"`, `height="${num(ab.height)}"`, `name="${esc(ab.name || doc.name || 'Artboard')}"`, `id="${artId}"`];
  if (defaultMachine) artA.unshift(`defaultStateMachineId="${ref(defaultMachine.id)}"`);
  else if (anims.length) artA.unshift(`defaultStateMachineId="${smId}"`);
  if (ab.viewModelId) artA.push(`viewModelId="${ref(ab.viewModelId)}"`);
  if (ab.viewModelInstanceId) artA.push(`viewModelInstanceId="${ref(ab.viewModelInstanceId)}"`);
  w(1, `<Artboard ${artA.join(' ')}>`);
  if (ab.fill || (ab.binds && ab.binds.length)) {
    w(2, '<Fill name="Background">');
    if (bindLines(ab, 'artboardFill').length) {
      // Bound background: the SolidColor opens up to carry its <DataBindContext> child (propertyKey 37 =
      // colorValue, converterId optional) and gets an id, like every bound shape source in this exporter.
      emitLeaf('SolidColor', `colorValue="${toRiveColor(ab.fill || '#000000')}" name="Color" id="${nid()}"`, 3, ab, 'artboardFill');
    } else {
      w(3, `<SolidColor colorValue="${toRiveColor(ab.fill)}" name="Color"/>`);
    }
    w(2, '</Fill>');
  }
  for (const id of ab.children || []) emitNode(id, 2);
  for (const j of doc.joysticks || []) emitJoystick(j, 2);

  if (machines.length) {
    for (const sm of machines) emitStateMachine(sm, 2);
  } else if (anims.length) {
    // legacy implicit state machine: Entry goes to the requested start animation (default: the first one)
    const wanted = opts.startAnimation;
    const entryIdx = wanted == null ? 0 : Math.max(0, anims.findIndex((an) => an.name === wanted || an.id === wanted));
    w(2, `<StateMachine name="State Machine 1" id="${smId}">`);
    w(3, `<StateMachineLayer name="Layer 1" id="${layerId}">`);
    w(4, '<AnyState x="200" y="-120"/>');
    w(4, '<ExitState x="400" y="-120"/>');
    w(4, '<EntryState>');
    w(5, `<StateTransition stateToId="${stateIds[entryIdx]}"/>`);
    w(4, '</EntryState>');
    anims.forEach((an, i) => {
      w(4, `<AnimationState x="${200 + i * 180}" y="0" animationId="${animIds[i]}" id="${stateIds[i]}"/>`);
    });
    w(3, '</StateMachineLayer>');
    w(2, '</StateMachine>');
  }
  anims.forEach((an, i) => emitAnimation(an, 2, animIds[i]));

  // Events live INSIDE the Artboard (a root-level <Event> fails the build: "targets a Event that is not exported")
  for (const ev of doc.events || []) {
    const eid = nid(); idMap.set(ev.id, eid);
    w(2, `<Event name="${esc(ev.name || 'Event')}" id="${eid}"/>`);
  }

  w(1, '</Artboard>');

  // root elements (outside the Artboard): converters, view models
  for (const c of doc.converters || []) emitConverter(c);
  for (const a of autoConverters) emitConverter({ type: 'negate', name: 'Not' }, a.rmlId, a.key);
  for (const vm of doc.viewModels || []) emitViewModel(vm, 1);
  w(0, '</Rive>');
  // resolve forward references (IK targets, tendon bones, states, VM ids, converters) now that every element has an RML id
  return out.join('\n').replace(/@@REF:([^@]+)@@/g, (m, domId) => idMap.get(domId) || '0:0') + '\n';
}

/** Convenience: export + human-readable report of what was left out. */
export function exportRMLReport(doc) {
  const xml = exportRML(doc);
  return { xml, bytes: xml.length };
}
