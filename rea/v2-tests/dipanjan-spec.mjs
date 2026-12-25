// "Dipanjan" - character spec for the v2 editor UI authoring run (dipanjan-author.mjs).
//
// Numbers only: the authoring script types these into the editor's own tools (pen drags/clicks on
// the stage, Inspector fields, Hierarchy rows, Timeline keys, State mode). Nothing here builds a
// document. The artwork is a hand-designed stylised vector bust of the reference sheet's hero
// portrait on a 600 x 600 artboard, cut into rig-ready parts:
//
//   RIG (bones, drawn with the Bone tool + "Child bone"):
//     Body  ->  Neck  ->  Head  ->  Hair L, Hair R
//               |
//               +--> Cup L, Cup R        (Body > Cup L / Cup R; children of Body, listed here flat)
//
//   Every pen shape is skinned (Rig > Bind skin) to exactly ONE bone; bone hierarchy carries the rest.
//
// Shape entry:
//   { name, bone, closed, verts: [{x,y,r,l}], fill, strokes: [{color,thickness}] }
//     r/l present -> bezier vertex (mirrored handle: angle r rad, length l); absent -> corner.
//   `bone: null` = static art (never skinned).
//   `group` = Hierarchy group the shape ends up in (groups are created after binding, see author).
//   shapes are listed in DRAW ORDER (first drawn = furthest back).

export const ARTBOARD = { name: 'Dipanjan', width: 600, height: 600, fill: '#FDF9F0' };

// ---------------------------------------------------------------------------------------- palette
export const C = {
  ink: '#1D1218',
  purple: '#7B76FA',
  purpleDk: '#635DE0',
  hair: '#2A1A25',
  hairDk: '#1F1420',
  warm: '#8E4A46',
  warm2: '#C2624F',
  skin: '#F0A665',
  skinSh: '#D08048',
  skinDk: '#A85A30',
  ear: '#E08E55',
  orange: '#F26B2A',
  orangeLt: '#FF8A45',
  orangeSh: '#C94A1F',
  coral: '#F2576B',
  coralSh: '#C93A5A',
  coralLt: '#FF8088',
  tee: '#2B2029',
  strap: '#4A3A5C',
  strapLt: '#6C5A84',
  buckle: '#BBB6CC',
  buckleSh: '#8E88A8',
  white: '#F5F1F8',
  cupSh: '#BDB4D8',
  cushion: '#6E6694',
  roundel: '#F26B2A',
};

// ---------------------------------------------------------------------------------------- helpers
/** Circle as 4 mirrored bezier vertices, clockwise from the east point. */
export function circle(cx, cy, r) {
  const k = 0.5523 * r;
  return [
    { x: cx + r, y: cy, r: Math.PI / 2, l: k },
    { x: cx, y: cy + r, r: Math.PI, l: k },
    { x: cx - r, y: cy, r: -Math.PI / 2, l: k },
    { x: cx, y: cy - r, r: 0, l: k },
  ];
}
/** Ellipse (rx, ry) rotated by `rot` radians. */
export function ellipse(cx, cy, rx, ry, rot = 0) {
  const c = Math.cos(rot); const s = Math.sin(rot);
  const P = (x, y) => ({ x: cx + x * c - y * s, y: cy + x * s + y * c });
  const kx = 0.5523 * rx; const ky = 0.5523 * ry;
  return [
    { ...P(rx, 0), r: rot + Math.PI / 2, l: kx },
    { ...P(0, ry), r: rot + Math.PI, l: ky },
    { ...P(-rx, 0), r: rot - Math.PI / 2, l: kx },
    { ...P(0, -ry), r: rot, l: ky },
  ];
}

const ink = (t = 5) => ({ color: C.ink, thickness: t });

// ---------------------------------------------------------------------------------------- shapes
// Draw order = back -> front. `bone` = bone this shape is skinned to (null = static).
export const SHAPES = [
  // ============================================================== static backdrop
  {
    name: 'Panel', bone: null, closed: true, group: 'Backdrop',
    verts: [
      { x: 336, y: 58, r: -1.25, l: 46 }, { x: 420, y: 26, r: -0.5, l: 44 }, { x: 528, y: 44, r: 0.35, l: 46 },
      { x: 598, y: 128, r: 1.2, l: 52 }, { x: 606, y: 300, r: 1.57, l: 74 }, { x: 596, y: 470, r: 2.05, l: 60 },
      { x: 548, y: 596, r: 2.62, l: 44 }, { x: 430, y: 616, r: 3.14, l: 70 }, { x: 262, y: 604, r: 3.72, l: 54 },
      { x: 190, y: 520, r: 4.25, l: 50 }, { x: 180, y: 388, r: 4.71, l: 56 }, { x: 214, y: 252, r: 5.1, l: 46 },
      { x: 268, y: 126, r: 5.55, l: 40 },
    ],
    fill: C.purple, strokes: [],
  },
  {
    name: 'Panel shade', bone: null, closed: true, group: 'Backdrop',
    verts: [
      { x: 520, y: 330, r: 0.9, l: 44 }, { x: 596, y: 420, r: 1.45, l: 40 }, { x: 590, y: 566, r: 2.1, l: 36 },
      { x: 500, y: 606, r: 2.8, l: 34 }, { x: 470, y: 520, r: 3.6, l: 40 }, { x: 468, y: 420, r: 4.3, l: 32 },
    ],
    fill: C.purpleDk, strokes: [],
  },

  // ============================================================== headphone band (Body)
  {
    name: 'Band', bone: 'Body', closed: false, group: 'Headphones',
    verts: [
      { x: 300, y: 306, r: 1.05, l: 14 }, { x: 316, y: 278, r: 0.35, l: 22 }, { x: 352, y: 262, r: -0.15, l: 24 },
      { x: 398, y: 272, r: 0.35, l: 22 }, { x: 430, y: 306, r: 0.9, l: 18 },
    ],
    fill: null, strokes: [{ color: C.white, thickness: 11 }, ink(4)],
  },

  // ============================================================== torso (Body)
  {
    name: 'Hoodie back', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 14, y: 608, r: -1.57, l: 30 }, { x: 18, y: 470, r: -1.9, l: 46 }, { x: 58, y: 344, r: -2.35, l: 40 },
      { x: 132, y: 268, r: -2.75, l: 30 }, { x: 190, y: 236, r: -3.4, l: 22 }, { x: 236, y: 246, r: 3.35, l: 24 },
      { x: 268, y: 294, r: 2.9, l: 26 }, { x: 330, y: 322, r: 3.6, l: 40 }, { x: 466, y: 330, r: 0.25, l: 36 },
      { x: 548, y: 356, r: 0.72, l: 34 }, { x: 590, y: 440, r: 1.2, l: 40 }, { x: 598, y: 608, r: 1.57, l: 30 },
    ],
    fill: C.orange, strokes: [ink(5)],
  },
  // sleeve shadow: a soft crescent tucked under the left lining
  {
    name: 'Fold L', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 146, y: 352, r: -0.5, l: 16 }, { x: 210, y: 360, r: 0.75, l: 20 }, { x: 236, y: 404, r: 1.3, l: 16 },
      { x: 196, y: 452, r: 1.6, l: 22 }, { x: 166, y: 532, r: 1.5, l: 26 }, { x: 150, y: 610, r: 1.57, l: 16 },
      { x: 112, y: 610, r: 1.57, l: 16 }, { x: 124, y: 524, r: 1.45, l: 26 }, { x: 142, y: 440, r: 1.9, l: 20 },
      { x: 132, y: 384, r: 2.7, l: 14 },
    ],
    fill: C.orangeSh, strokes: [],
  },
  // sleeve highlight along the top of the left shoulder
  {
    name: 'Sleeve light', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 32, y: 452, r: -1.95, l: 22 }, { x: 54, y: 368, r: -2.35, l: 26 }, { x: 114, y: 290, r: -2.7, l: 22 },
      { x: 176, y: 246, r: -3.1, l: 16 }, { x: 214, y: 244, r: 3.25, l: 12 }, { x: 206, y: 262, r: 3.4, l: 12 },
      { x: 150, y: 290, r: 2.7, l: 22 }, { x: 96, y: 356, r: 2.25, l: 24 }, { x: 62, y: 436, r: 1.9, l: 18 },
    ],
    fill: C.orangeLt, strokes: [],
  },
  // hood lining: coral swath from the hood opening down across the chest to the right
  {
    name: 'Lining L', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 150, y: 304, r: -2.65, l: 16 }, { x: 190, y: 262, r: -2.95, l: 18 }, { x: 236, y: 258, r: -3.5, l: 16 },
      { x: 270, y: 290, r: 3.3, l: 18 }, { x: 320, y: 344, r: 0.5, l: 28 }, { x: 380, y: 404, r: 0.72, l: 28 },
      { x: 432, y: 470, r: 1.0, l: 24 }, { x: 452, y: 540, r: 1.35, l: 22 }, { x: 440, y: 572, r: 1.85, l: 16 },
      { x: 400, y: 548, r: 2.35, l: 22 }, { x: 344, y: 492, r: 2.05, l: 26 }, { x: 284, y: 432, r: 1.9, l: 26 },
      { x: 228, y: 382, r: 2.2, l: 24 }, { x: 174, y: 344, r: 2.6, l: 20 },
    ],
    fill: C.coral, strokes: [ink(4.5)],
  },
  // lining highlight along the top edge of the left swath
  {
    name: 'Lining L light', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 204, y: 276, r: -2.95, l: 12 }, { x: 240, y: 268, r: -3.45, l: 10 }, { x: 270, y: 292, r: 0.6, l: 12 },
      { x: 322, y: 344, r: 0.78, l: 14 }, { x: 372, y: 402, r: 0.95, l: 12 }, { x: 358, y: 412, r: 2.6, l: 14 },
      { x: 306, y: 360, r: 2.0, l: 14 }, { x: 252, y: 314, r: 2.3, l: 12 }, { x: 212, y: 292, r: 2.7, l: 8 },
    ],
    fill: C.coralLt, strokes: [],
  },
  // right side of the hood lining, behind the right cup
  {
    name: 'Lining R', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 486, y: 344, r: -0.5, l: 16 }, { x: 536, y: 350, r: -0.1, l: 18 }, { x: 582, y: 398, r: 0.6, l: 22 },
      { x: 598, y: 474, r: 1.15, l: 26 }, { x: 560, y: 560, r: 1.85, l: 22 }, { x: 500, y: 566, r: 2.75, l: 18 },
      { x: 468, y: 500, r: 3.7, l: 20 }, { x: 456, y: 420, r: 4.25, l: 16 },
    ],
    fill: C.coralSh, strokes: [ink(4.5)],
  },
  // tee inside the collar
  {
    name: 'Tee', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 372, y: 382, r: 0.45, l: 18 }, { x: 436, y: 380, r: 0.2, l: 20 }, { x: 478, y: 424, r: 0.85, l: 22 },
      { x: 504, y: 500, r: 1.3, l: 26 }, { x: 502, y: 610, r: 1.57, l: 20 }, { x: 356, y: 610, r: 1.57, l: 24 },
      { x: 342, y: 500, r: 1.95, l: 26 }, { x: 350, y: 420, r: 2.3, l: 18 },
    ],
    fill: C.tee, strokes: [ink(4.5)],
  },
  // chest orange in front of the tee (right of the lining swath)
  {
    name: 'Chest R', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 430, y: 566, r: 0.4, l: 18 }, { x: 492, y: 556, r: 0.15, l: 16 }, { x: 530, y: 600, r: 0.8, l: 14 },
      { x: 524, y: 616, r: 1.57, l: 10 }, { x: 420, y: 616, r: 1.57, l: 24 }, { x: 408, y: 584, r: 1.9, l: 14 },
    ],
    fill: C.orange, strokes: [ink(4.5)],
  },
  // pink zip accent on the chest
  {
    name: 'Zip', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 330, y: 470, r: 0.33, l: 12 }, { x: 386, y: 488, r: 0.28, l: 12 }, { x: 386, y: 500, r: 0.3, l: 12 },
      { x: 328, y: 482, r: 0.33, l: 12 },
    ],
    fill: C.coral, strokes: [ink(4)],
  },

  // ============================================================== neck (Neck)
  {
    name: 'Neck', bone: 'Neck', closed: true, group: 'Neck',
    verts: [
      { x: 372, y: 270, r: 0.25, l: 22 }, { x: 442, y: 272, r: 0.1, l: 22 }, { x: 470, y: 316, r: 0.7, l: 20 },
      { x: 478, y: 372, r: 1.3, l: 22 }, { x: 440, y: 398, r: 1.95, l: 20 }, { x: 386, y: 392, r: 2.6, l: 22 },
      { x: 366, y: 344, r: 3.5, l: 20 },
    ],
    fill: C.skinSh, strokes: [ink(4.5)],
  },

  // ============================================================== straps (Body)
  {
    name: 'Strap L', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 246, y: 334, r: 1.2, l: 12 }, { x: 274, y: 324, r: 1.2, l: 12 }, { x: 318, y: 470, r: 1.32, l: 26 },
      { x: 342, y: 612, r: 1.57, l: 18 }, { x: 298, y: 612, r: 1.57, l: 18 }, { x: 278, y: 480, r: 1.35, l: 26 },
    ],
    fill: C.strap, strokes: [ink(4.5)],
  },
  {
    name: 'Buckle L', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 256, y: 434, r: 0.3, l: 8 }, { x: 294, y: 424, r: 0.33, l: 8 }, { x: 308, y: 452, r: 0.38, l: 8 },
      { x: 270, y: 464, r: 0.35, l: 8 },
    ],
    fill: C.buckle, strokes: [ink(4.5)],
  },
  {
    name: 'Buckle L slot', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 270, y: 443, r: 0.33, l: 6 }, { x: 290, y: 438, r: 0.33, l: 6 }, { x: 295, y: 449, r: 0.36, l: 6 },
      { x: 275, y: 454, r: 0.36, l: 6 },
    ],
    fill: C.buckleSh, strokes: [],
  },
  {
    name: 'Strap R', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 476, y: 420, r: 1.3, l: 12 }, { x: 504, y: 428, r: 1.3, l: 12 }, { x: 520, y: 612, r: 1.55, l: 22 },
      { x: 478, y: 612, r: 1.55, l: 22 },
    ],
    fill: C.strap, strokes: [ink(4.5)],
  },
  {
    name: 'Buckle R', bone: 'Body', closed: true, group: 'Hoodie',
    verts: [
      { x: 480, y: 448, r: 0.32, l: 8 }, { x: 518, y: 454, r: 0.34, l: 8 }, { x: 514, y: 476, r: 0.36, l: 8 },
      { x: 476, y: 470, r: 0.34, l: 8 },
    ],
    fill: C.buckle, strokes: [ink(4.5)],
  },

  // ============================================================== headphones (Cup L / Cup R)
  {
    name: 'Cup L cushion', bone: 'Cup L', closed: true, group: 'Headphones',
    verts: ellipse(326, 345, 48, 47, -0.12),
    fill: C.cushion, strokes: [ink(4.5)],
  },
  {
    name: 'Cup L body', bone: 'Cup L', closed: true, group: 'Headphones',
    verts: ellipse(346, 354, 39, 38, -0.12),
    fill: C.white, strokes: [ink(4.5)],
  },
  {
    name: 'Cup L shade', bone: 'Cup L', closed: true, group: 'Headphones',
    verts: [
      { x: 384, y: 352, r: 1.5, l: 10 }, { x: 378, y: 378, r: 2.3, l: 12 }, { x: 352, y: 388, r: 3.0, l: 12 },
      { x: 360, y: 366, r: 0.3, l: 10 },
    ],
    fill: C.cupSh, strokes: [],
  },
  {
    name: 'Cup L roundel', bone: 'Cup L', closed: true, group: 'Headphones',
    verts: circle(342, 350, 16.5),
    fill: C.roundel, strokes: [ink(4)],
  },
  {
    name: 'Cup R cushion', bone: 'Cup R', closed: true, group: 'Headphones',
    verts: ellipse(458, 395, 41, 45, 0.2),
    fill: C.cushion, strokes: [ink(4.5)],
  },
  {
    name: 'Cup R body', bone: 'Cup R', closed: true, group: 'Headphones',
    verts: ellipse(476, 402, 32, 36, 0.2),
    fill: C.white, strokes: [ink(4.5)],
  },
  {
    name: 'Cup R shade', bone: 'Cup R', closed: true, group: 'Headphones',
    verts: [
      { x: 468, y: 422, r: 1.9, l: 10 }, { x: 490, y: 430, r: 1.2, l: 10 }, { x: 504, y: 414, r: 0.5, l: 10 },
      { x: 492, y: 404, r: 3.2, l: 10 },
    ],
    fill: C.cupSh, strokes: [],
  },

  // ============================================================== hair behind the head (Head)
  {
    name: 'Hair back', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 296, y: 316, r: 2.2, l: 20 }, { x: 244, y: 292, r: 2.75, l: 26 }, { x: 226, y: 228, r: 3.35, l: 30 },
      { x: 244, y: 150, r: 3.85, l: 30 }, { x: 300, y: 82, r: 4.35, l: 36 }, { x: 384, y: 34, r: 4.86, l: 40 },
      { x: 474, y: 26, r: 5.5, l: 42 }, { x: 552, y: 66, r: 0.05, l: 40 }, { x: 586, y: 146, r: 0.6, l: 36 },
      { x: 580, y: 232, r: 1.2, l: 32 }, { x: 548, y: 304, r: 1.85, l: 28 }, { x: 494, y: 336, r: 2.55, l: 24 },
      { x: 420, y: 320, r: 3.1, l: 30 }, { x: 350, y: 330, r: 3.4, l: 24 },
    ],
    fill: C.hair, strokes: [ink(5)],
  },
  // hair sheen strands (warm highlights) on the back mass
  {
    name: 'Sheen top', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 330, y: 92, r: 4.25, l: 12 }, { x: 372, y: 52, r: 4.75, l: 16 }, { x: 426, y: 34, r: 5.35, l: 14 },
      { x: 414, y: 54, r: 3.9, l: 12 }, { x: 368, y: 74, r: 4.3, l: 12 }, { x: 338, y: 108, r: 4.2, l: 8 },
    ],
    fill: C.warm, strokes: [],
  },
  {
    name: 'Sheen right', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 520, y: 88, r: 0.75, l: 12 }, { x: 552, y: 132, r: 1.05, l: 16 }, { x: 558, y: 188, r: 1.42, l: 14 },
      { x: 546, y: 164, r: 0.9, l: 10 }, { x: 528, y: 116, r: 0.7, l: 10 },
    ],
    fill: C.warm, strokes: [],
  },
  {
    name: 'Sheen left', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 262, y: 190, r: 3.55, l: 10 }, { x: 272, y: 150, r: 3.9, l: 12 }, { x: 300, y: 118, r: 4.25, l: 12 },
      { x: 286, y: 150, r: 3.65, l: 10 }, { x: 272, y: 194, r: 3.5, l: 8 },
    ],
    fill: C.warm, strokes: [],
  },

  // ============================================================== head (Head)
  {
    name: 'Ear', bone: 'Head', closed: true, group: 'Head art',
    verts: ellipse(348, 202, 17, 23, 0.12),
    fill: C.ear, strokes: [ink(4.5)],
  },
  {
    name: 'Ear inner', bone: 'Head', closed: true, group: 'Head art',
    verts: ellipse(350, 204, 8, 12, 0.15),
    fill: C.skinDk, strokes: [],
  },
  {
    name: 'Head', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 432, y: 100, r: 3.3, l: 26 }, { x: 372, y: 126, r: 3.55, l: 22 }, { x: 348, y: 178, r: 3.45, l: 20 },
      { x: 348, y: 236, r: 2.6, l: 20 }, { x: 384, y: 290, r: 2.15, l: 22 }, { x: 442, y: 316, r: 1.35, l: 24 },
      { x: 494, y: 286, r: 0.62, l: 24 }, { x: 522, y: 224, r: 0.08, l: 24 }, { x: 524, y: 160, r: 5.45, l: 24 },
      { x: 490, y: 110, r: 4.8, l: 26 },
    ],
    fill: C.skin, strokes: [ink(4.5)],
  },
  // warm shade on the left cheek
  {
    name: 'Cheek shade', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 356, y: 200, r: 2.85, l: 12 }, { x: 352, y: 238, r: 2.5, l: 14 }, { x: 380, y: 268, r: 2.1, l: 12 },
      { x: 386, y: 240, r: 2.9, l: 10 }, { x: 368, y: 210, r: 3.1, l: 10 },
    ],
    fill: C.skinSh, strokes: [],
  },

  // ---- eyes
  {
    name: 'Eye L white', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 398, y: 180, r: -0.12, l: 7 }, { x: 418, y: 168, r: -0.5, l: 8 }, { x: 440, y: 174, r: 0.35, l: 7 },
      { x: 418, y: 184, r: 2.95, l: 7 },
    ],
    fill: '#FFF8F0', strokes: [],
  },
  {
    name: 'Eye R white', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 466, y: 180, r: -0.2, l: 7 }, { x: 486, y: 170, r: -0.5, l: 8 }, { x: 508, y: 178, r: 0.35, l: 7 },
      { x: 486, y: 187, r: 2.95, l: 7 },
    ],
    fill: '#FFF8F0', strokes: [],
  },
  { name: 'Iris L', bone: 'Head', closed: true, group: 'Head art', verts: circle(420, 176, 7), fill: '#4A2A1C', strokes: [] },
  { name: 'Pupil L', bone: 'Head', closed: true, group: 'Head art', verts: circle(421, 176, 3.8), fill: '#170E0C', strokes: [] },
  { name: 'Glint L', bone: 'Head', closed: true, group: 'Head art', verts: circle(423, 173, 2), fill: '#FFFFFF', strokes: [] },
  { name: 'Iris R', bone: 'Head', closed: true, group: 'Head art', verts: circle(488, 179, 7.4), fill: '#4A2A1C', strokes: [] },
  { name: 'Pupil R', bone: 'Head', closed: true, group: 'Head art', verts: circle(489, 179, 4), fill: '#170E0C', strokes: [] },
  { name: 'Glint R', bone: 'Head', closed: true, group: 'Head art', verts: circle(491, 176, 2.1), fill: '#FFFFFF', strokes: [] },
  // heavy upper lids
  {
    name: 'Lid L', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 392, y: 178, r: -0.25, l: 9 }, { x: 414, y: 162, r: -0.5, l: 10 }, { x: 444, y: 170, r: 0.3, l: 9 },
      { x: 426, y: 164, r: 3.3, l: 8 }, { x: 406, y: 170, r: 3.3, l: 8 },
    ],
    fill: C.hair, strokes: [],
  },
  {
    name: 'Lid R', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 462, y: 178, r: -0.25, l: 9 }, { x: 484, y: 164, r: -0.5, l: 10 }, { x: 514, y: 174, r: 0.3, l: 9 },
      { x: 494, y: 166, r: 3.3, l: 8 }, { x: 474, y: 172, r: 3.3, l: 8 },
    ],
    fill: C.hair, strokes: [],
  },
  // ---- brows
  {
    name: 'Brow L', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 386, y: 162, r: -0.35, l: 9 }, { x: 410, y: 146, r: -0.45, l: 10 }, { x: 446, y: 150, r: 0.2, l: 9 },
      { x: 448, y: 160, r: 2.95, l: 8 }, { x: 412, y: 156, r: 3.3, l: 8 }, { x: 390, y: 168, r: 3.4, l: 5 },
    ],
    fill: C.hairDk, strokes: [],
  },
  {
    name: 'Brow R', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 460, y: 154, r: -0.3, l: 9 }, { x: 486, y: 144, r: -0.35, l: 10 }, { x: 518, y: 158, r: 0.25, l: 9 },
      { x: 514, y: 166, r: 2.95, l: 8 }, { x: 488, y: 152, r: 3.3, l: 8 }, { x: 462, y: 162, r: 3.4, l: 5 },
    ],
    fill: C.hairDk, strokes: [],
  },
  // ---- nose
  {
    name: 'Nose', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 446, y: 176, r: 0.25, l: 8 }, { x: 454, y: 194, r: 0.85, l: 8 }, { x: 452, y: 206, r: 0.15, l: 8 },
      { x: 474, y: 208, r: -0.1, l: 8 }, { x: 470, y: 196, r: 2.5, l: 8 }, { x: 460, y: 178, r: 2.9, l: 8 },
    ],
    fill: C.skinSh, strokes: [],
  },
  { name: 'Nostril L', bone: 'Head', closed: true, group: 'Head art', verts: ellipse(447, 208, 5, 3, -0.25), fill: '#8A4428', strokes: [] },
  { name: 'Nostril R', bone: 'Head', closed: true, group: 'Head art', verts: ellipse(463, 210, 5, 3, 0.15), fill: '#8A4428', strokes: [] },

  // ---- beard + moustache + mouth
  {
    name: 'Beard', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 364, y: 212, r: 1.7, l: 14 }, { x: 354, y: 252, r: 2.3, l: 18 }, { x: 372, y: 290, r: 1.15, l: 18 },
      { x: 420, y: 322, r: 1.62, l: 24 }, { x: 468, y: 316, r: 0.82, l: 24 }, { x: 506, y: 278, r: 0.42, l: 22 },
      { x: 524, y: 232, r: 5.15, l: 16 }, { x: 522, y: 208, r: 4.82, l: 12 }, { x: 502, y: 236, r: 3.95, l: 16 },
      { x: 480, y: 252, r: 2.75, l: 14 }, { x: 452, y: 250, r: 4.71, l: 12 }, { x: 420, y: 256, r: 3.95, l: 14 },
      { x: 386, y: 240, r: 2.75, l: 16 },
    ],
    fill: C.hair, strokes: [ink(4.5)],
  },
  {
    name: 'Moustache', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 414, y: 232, r: 0.25, l: 10 }, { x: 436, y: 222, r: 5.72, l: 9 }, { x: 456, y: 226, r: 0.05, l: 8 },
      { x: 478, y: 224, r: 0.15, l: 9 }, { x: 500, y: 236, r: 0.42, l: 9 }, { x: 482, y: 238, r: 3.25, l: 8 },
      { x: 456, y: 234, r: 3.14, l: 8 }, { x: 432, y: 238, r: 3.2, l: 8 },
    ],
    fill: C.hairDk, strokes: [],
  },
  {
    name: 'Lip', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 438, y: 244, r: 0.2, l: 6 }, { x: 458, y: 240, r: 5.7, l: 6 }, { x: 478, y: 244, r: -0.15, l: 6 },
      { x: 458, y: 256, r: 1.65, l: 8 },
    ],
    fill: '#C8605A', strokes: [ink(3.5)],
  },

  // ============================================================== hair front (Head)
  {
    name: 'Fringe', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 330, y: 150, r: 3.3, l: 24 }, { x: 362, y: 96, r: 3.7, l: 24 }, { x: 430, y: 62, r: 3.95, l: 24 },
      { x: 496, y: 76, r: 0.45, l: 24 }, { x: 534, y: 122, r: 0.85, l: 22 }, { x: 532, y: 162, r: 1.3, l: 14 },
      { x: 516, y: 136, r: 4.35, l: 14 }, { x: 488, y: 112, r: 4.1, l: 14 }, { x: 444, y: 100, r: 4.0, l: 16 },
      { x: 400, y: 108, r: 3.6, l: 16 }, { x: 372, y: 138, r: 3.05, l: 14 }, { x: 352, y: 180, r: 3.1, l: 12 },
    ],
    fill: C.hair, strokes: [ink(5)],
  },
  // top curl / quiff flick
  {
    name: 'Quiff', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 392, y: 42, r: 4.6, l: 12 }, { x: 428, y: 8, r: 4.95, l: 14 }, { x: 476, y: 2, r: 5.65, l: 14 },
      { x: 502, y: 28, r: 0.35, l: 14 }, { x: 478, y: 44, r: 3.42, l: 14 }, { x: 428, y: 46, r: 3.4, l: 12 },
    ],
    fill: C.hair, strokes: [ink(5)],
  },
  // front curl falling over the forehead
  {
    name: 'Curl', bone: 'Head', closed: true, group: 'Head art',
    verts: [
      { x: 398, y: 102, r: 0.47, l: 14 }, { x: 436, y: 96, r: 0.2, l: 16 }, { x: 472, y: 112, r: 0.82, l: 14 },
      { x: 484, y: 142, r: 1.65, l: 10 }, { x: 462, y: 124, r: 3.55, l: 10 }, { x: 432, y: 112, r: 3.6, l: 10 },
      { x: 404, y: 118, r: 2.95, l: 8 },
    ],
    fill: C.hairDk, strokes: [ink(4)],
  },

  // ============================================================== side locks (Hair L / Hair R)
  {
    name: 'Lock L', bone: 'Hair L', closed: true, group: 'Head art',
    verts: [
      { x: 286, y: 150, r: 3.6, l: 16 }, { x: 262, y: 208, r: 3.0, l: 18 }, { x: 264, y: 268, r: 2.3, l: 18 },
      { x: 286, y: 318, r: 1.75, l: 14 }, { x: 308, y: 334, r: 1.35, l: 8 }, { x: 302, y: 296, r: 4.5, l: 12 },
      { x: 300, y: 248, r: 4.6, l: 14 }, { x: 316, y: 196, r: 4.55, l: 14 }, { x: 312, y: 140, r: 4.5, l: 10 },
    ],
    fill: C.hair, strokes: [ink(5)],
  },
  {
    name: 'Lock R', bone: 'Hair R', closed: true, group: 'Head art',
    verts: [
      { x: 524, y: 96, r: 0.82, l: 16 }, { x: 566, y: 150, r: 1.1, l: 20 }, { x: 576, y: 216, r: 1.62, l: 20 },
      { x: 556, y: 276, r: 2.1, l: 18 }, { x: 522, y: 318, r: 2.5, l: 14 }, { x: 512, y: 280, r: 4.45, l: 12 },
      { x: 528, y: 232, r: 4.5, l: 14 }, { x: 534, y: 186, r: 4.62, l: 14 }, { x: 530, y: 138, r: 4.7, l: 10 },
    ],
    fill: C.hair, strokes: [ink(5)],
  },
];

// ---------------------------------------------------------------------------------------- bones
// Drawn in this order. Root with the Bone tool (drag from base along the direction), each child
// with the Hierarchy "+" (Child bone: hangs from the parent tip) and then typed into Transform.
// Values are the FINAL locals:  x, y (local offset), rotDeg (local rotation), length (w).
export const BONES = [
  { name: 'Body', parent: null, x: 330, y: 622, rotDeg: -90, length: 252 },   // tip (330, 370)
  { name: 'Neck', parent: 'Body', x: 252, y: 0, rotDeg: 0, length: 50 },        // tip (330, 320)
  { name: 'Head', parent: 'Neck', x: 50, y: 0, rotDeg: 0, length: 200 },        // tip (330, 120)
  { name: 'Hair L', parent: 'Head', x: 172, y: -58, rotDeg: -177, length: 130 },
  { name: 'Hair R', parent: 'Head', x: 224, y: 194, rotDeg: 168, length: 160 },
  { name: 'Cup L', parent: 'Body', x: 320, y: -24, rotDeg: 157, length: 50 },
  { name: 'Cup R', parent: 'Body', x: 268, y: 140, rotDeg: 173, length: 50 },
];

// Bones that are hung off a parent's tip unchanged (just "+ Child bone" + rename + length).
// (Body, Neck, Head are simply the default continuation: x = parent length, y = 0, rot = 0.)

// ---------------------------------------------------------------------------------------- animations
// Tracks target nodes by NAME. Angle values are degrees (typed into Transform > Rotate, which the
// editor stores/keys in radians); x/y are artboard units.
const H = (f, v) => ({ frame: f, value: v, interp: 'cubic', ease: { x1: 0.42, y1: 0, x2: 0.58, y2: 1 } });

export const ANIMS = [
  {
    name: 'Idle', duration: 120, fps: 60, loop: 'loop',
    tracks: [
      // breathing: torso rises / settles, head sways the other way, hair and cups follow through
      { node: 'Body', property: 'y', keys: [H(0, 622), H(60, 614), H(120, 622)] },
      { node: 'Body', property: 'rotation', keys: [H(0, -90), H(30, -88.6), H(60, -90), H(90, -91.4), H(120, -90)] },
      { node: 'Head', property: 'rotation', keys: [H(0, 0), H(30, 2.2), H(60, 0), H(90, -2.2), H(120, 0)] },
      { node: 'Hair L', property: 'rotation', keys: [H(0, -177), H(34, -172.5), H(64, -178.5), H(96, -174.5), H(120, -177)] },
      { node: 'Hair R', property: 'rotation', keys: [H(0, 168), H(30, 163.5), H(62, 169.5), H(94, 165), H(120, 168)] },
      { node: 'Cup L', property: 'rotation', keys: [H(0, 157), H(36, 153.5), H(70, 158.5), H(100, 155.5), H(120, 157)] },
      { node: 'Cup R', property: 'rotation', keys: [H(0, 173), H(32, 176.5), H(66, 171.5), H(98, 175), H(120, 173)] },
    ],
  },
  {
    name: 'Hey', duration: 90, fps: 60, loop: 'oneShot',
    tracks: [
      // a jaunty nod + tilt to the right, hair whips and settles, cups swing
      { node: 'Head', property: 'rotation', keys: [H(0, 0), H(16, -7), H(36, 9), H(56, 4), H(74, -1.5), H(90, 0)] },
      { node: 'Neck', property: 'rotation', keys: [H(0, 0), H(18, -3.5), H(40, 4), H(90, 0)] },
      { node: 'Body', property: 'rotation', keys: [H(0, -90), H(20, -91.8), H(44, -88.2), H(70, -90.6), H(90, -90)] },
      { node: 'Body', property: 'y', keys: [H(0, 622), H(20, 627), H(44, 618), H(90, 622)] },
      { node: 'Hair L', property: 'rotation', keys: [H(0, -177), H(22, -169), H(44, -181), H(64, -173), H(80, -178.5), H(90, -177)] },
      { node: 'Hair R', property: 'rotation', keys: [H(0, 168), H(24, 160), H(48, 172.5), H(68, 164.5), H(90, 168)] },
      { node: 'Cup L', property: 'rotation', keys: [H(0, 157), H(24, 148), H(48, 161), H(70, 153.5), H(90, 157)] },
      { node: 'Cup R', property: 'rotation', keys: [H(0, 173), H(26, 182), H(50, 169), H(72, 176.5), H(90, 173)] },
    ],
  },
];

export const STATE_MACHINE = {
  name: 'Dipanjan', vmName: 'Dipanjan VM', prop: 'hey',
  idle: 'Idle', hey: 'Hey', blend: 150, threshold: 0.5,
};
