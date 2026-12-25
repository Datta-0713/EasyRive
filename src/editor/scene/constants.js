// Rive constants mirrored from the official CLI 1.16.0 oracle (schema + docs).
// See docs/rive-spec-notes/m1-vector-animation.md for the source lines.

/** Drawable / paint blend modes: Rive name -> { rive id, canvas globalCompositeOperation }. */
export const BLEND_MODES = {
  srcOver: { id: 3, canvas: 'source-over' },
  additive: { id: 12, canvas: 'lighter' },
  screen: { id: 14, canvas: 'screen' },
  overlay: { id: 15, canvas: 'overlay' },
  darken: { id: 16, canvas: 'darken' },
  lighten: { id: 17, canvas: 'lighten' },
  colorDodge: { id: 18, canvas: 'color-dodge' },
  colorBurn: { id: 19, canvas: 'color-burn' },
  hardLight: { id: 20, canvas: 'hard-light' },
  softLight: { id: 21, canvas: 'soft-light' },
  difference: { id: 22, canvas: 'difference' },
  exclusion: { id: 23, canvas: 'exclusion' },
  multiply: { id: 24, canvas: 'multiply' },
  hue: { id: 25, canvas: 'hue' },
  saturation: { id: 26, canvas: 'saturation' },
  color: { id: 27, canvas: 'color' },
  luminosity: { id: 28, canvas: 'luminosity' },
};
export const BLEND_NAMES = Object.keys(BLEND_MODES);
export const BLEND_INHERIT = 127;
const BLEND_BY_ID = Object.fromEntries(Object.entries(BLEND_MODES).map(([name, v]) => [v.id, name]));

/** Resolve a blend mode given as name, Rive id, or the inherit sentinel. Returns null for inherit. */
export function blendName(value) {
  if (value == null || value === '' || value === 'inherit' || value === BLEND_INHERIT) return null;
  if (typeof value === 'number') return BLEND_BY_ID[value] || null;
  if (BLEND_MODES[value]) return value;
  const n = Number(value);
  return Number.isFinite(n) ? (BLEND_BY_ID[n] || null) : null;
}
export function blendCanvas(value, fallback = 'source-over') {
  const name = blendName(value);
  return name ? BLEND_MODES[name].canvas : fallback;
}
export function blendId(name) {
  const n = blendName(name);
  return n ? BLEND_MODES[n].id : BLEND_INHERIT;
}

/** Fill rules. `clockwise` is a signed-winding rule; M1 maps it to canvas nonZero (holes via evenOdd). */
export const FILL_RULE_NAMES = ['nonZero', 'evenOdd', 'clockwise'];
export const FILL_RULE_IDS = { nonZero: 0, evenOdd: 1, clockwise: 2 };
export function fillRuleCanvas(rule) {
  return rule === 'evenOdd' ? 'evenodd' : 'nonzero';
}

export const STROKE_CAPS = ['butt', 'round', 'square'];
export const STROKE_JOINS = ['miter', 'round', 'bevel'];
export const STROKE_POSITIONS = ['center', 'inside', 'outside'];

export const TRIM_MODES = ['sequential', 'synchronized'];
export const TRIM_MODE_IDS = { sequential: 1, synchronized: 2 };

export const LOOP_MODES = ['oneShot', 'loop', 'pingPong'];
export const INTERPOLATIONS = ['hold', 'linear', 'cubic', 'cubicValue', 'elastic'];
export const ELASTIC_EASINGS = ['easeIn', 'easeOut', 'easeInOut'];
export const ELASTIC_IDS = { easeIn: 0, easeOut: 1, easeInOut: 2 };

/** Object property name -> Rive numeric property key (used for RML export and .riv alignment). */
export const RIVE_PROPERTY_KEYS = {
  // TransformComponent / WorldTransformComponent
  x: 13, y: 14, rotation: 15, scaleX: 16, scaleY: 17, opacity: 18,
  // ParametricPath / Path
  width: 20, height: 21, originX: 123, originY: 124,
  isHole: 770, isClosed: 32,
  // Rectangle
  cornerRadiusTL: 31, cornerRadiusTR: 161, cornerRadiusBL: 162, cornerRadiusBR: 163,
  linkCornerRadius: 164,
  // Polygon / Star
  points: 125, cornerRadius: 126, innerRadius: 127,
  // PointsCommonPath
  // Vertex
  vx: 24, vy: 25, radius: 26,
  // Cubic vertices
  rotationV: 79, inDistance: 80, outDistance: 81,
  rotationM: 82, distance: 83,
  inRotation: 84, inDistanceD: 85, outRotation: 86, outDistanceD: 87,
  // Shape paint
  isVisible: 41, blendModeValue: 747, additiveAmount: 452, inkbleed: 1152,
  // Fill / Stroke
  fillRule: 40, thickness: 47, cap: 48, join: 49, transformAffectsStroke: 50, strokePosition: 470,
  // SolidColor / GradientStop
  colorValue: 37,
  // LinearGradient / RadialGradient
  startX: 42, startY: 33, endX: 34, endY: 35, gradientOpacity: 46,
  stopPosition: 39,
  // DashPath / Dash / TrimPath
  dashOffset: 690, offsetIsPercentage: 691, dashLength: 692, lengthIsPercentage: 693,
  trimStart: 114, trimEnd: 115, trimOffset: 116, trimMode: 117,
  // Feather
  featherSpace: 748, strength: 749, featherOffsetX: 750, featherOffsetY: 751, featherInner: 752,
};

/** Working-format property name -> Rive property name, where they differ. */
export const RIVE_PROPERTY_NAMES = {
  rotationV: 'rotation', rotationM: 'rotation',
  inDistanceD: 'inDistance', outDistanceD: 'outDistance',
  strokePosition: 'position', blendModeValue: 'blendModeValue',
};

/**
 * Synthetic override id for the artboard background fill. The artboard is not a scene node (it has no
 * entry in doc.nodes), so bind results for its background SolidColor are stored under this reserved key
 * in the runtime override pose: { [ARTBOARD_FILL_ID]: { colorValue: '#rrggbbaa' } }.
 * Use `artboardFill(doc, overrides)` (renderer.js) instead of reading doc.artboard.fill directly.
 */
export const ARTBOARD_FILL_ID = '__artboardFill';

export const DEG = 180 / Math.PI;
export const RAD = Math.PI / 180;
export const KAPPA = 0.5522847498307936; // cubic circle approximation constant
