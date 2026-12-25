// Export a v2 scene document to RML and (optionally) render it with the official Rive CLI.
//   node rea/tools/export-rml.mjs test <projectDir>       build the built-in feature-coverage doc
//   node rea/tools/export-rml.mjs <doc.json> <projectDir>  export a saved editor document
// Writes <projectDir>/scene.rml + rive.yaml. Rendering is done separately with rea/tools/rive.mjs.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../../src/editor/scene/index.js';
import { exportRML } from '../../src/editor/scene/rml.js';

export function writeProject(projectDir, doc, name, opts = {}) {
  const dir = resolve(projectDir);
  mkdirSync(join(dir, 'build'), { recursive: true });
  const xml = exportRML(doc, opts);
  writeFileSync(join(dir, 'scene.rml'), xml, 'utf8');
  writeFileSync(join(dir, 'rive.yaml'), `name: ${name}\nlogs:\n  file: build/rive.log\n  problems: build/problems.log\n`, 'utf8');
  return xml;
}

/** Built-in document that exercises every RML feature the exporter covers. */
export function buildExportTestDoc() {
  const doc = S.createDocument({ name: 'Export Test', width: 500, height: 500, fill: '#1d1d1d' });
  const anim = doc.animations[0];
  anim.name = 'Main'; anim.loop = 'loop'; anim.duration = 60; anim.fps = 60;

  // 1. rounded rect with rotation + opacity attrs and a solid fill
  const rect = S.createShape('rect', 110, 95, 140, 100, { name: 'Rect', color: '#57a5e0', geometry: { cornerRadius: 24 } });
  rect.rotation = 0.2; rect.opacity = 0.9;
  S.addNode(doc, rect, null, 0);

  // 2. group with two children: gradient ellipse + trimmed, dashed ring stroke
  const group = S.createGroup('Orbit', { x: 0, y: 0 });
  S.addNode(doc, group, null, 1);
  const ball = S.createShape('ellipse', 330, 110, 120, 120, {
    name: 'Ball',
    gradient: { type: 'linear', startX: -60, startY: -30, endX: 60, endY: 30, opacity: 0.85, stops: [{ position: 0, color: '#f25f5c' }, { position: 0.5, color: '#a78bfa' }, { position: 1, color: '#ffd166' }] },
  });
  S.addNode(doc, ball, group.id, 0);
  const ring = S.createShape('ellipse', 330, 110, 160, 160, {
    name: 'Ring', noFill: true, stroke: '#ffffff', strokeWidth: 6, cap: 'round', join: 'round',
    trim: { start: 0.05, end: 0.6, offset: 0, mode: 'sequential' },
    dash: { offset: 0, dashes: [{ length: 14 }, { length: 8 }] },
  });
  S.addNode(doc, ring, group.id, 1);

  // 3. star with a radial gradient fill + fillRule
  const star = S.createShape('star', 110, 290, 140, 140, {
    name: 'Star', geometry: { points: 5, innerRadius: 0.45, cornerRadius: 6 },
    gradient: { type: 'radial', startX: -20, startY: -20, endX: 70, endY: 70, stops: [{ position: 0, color: '#ffffff' }, { position: 0.4, color: '#ffd166' }, { position: 1, color: '#f78c6b' }] },
    fillRule: 'evenOdd',
  });
  S.addNode(doc, star, null, 2);

  // 4. custom points path with all four vertex kinds
  const blob = S.createShape('points', 330, 320, 0, 0, {
    name: 'Blob', color: '#06d6a0', closed: true,
    vertices: [
      { type: 'straight', x: -60, y: -30, radius: 8 },
      { type: 'mirrored', x: 10, y: -60, rotation: 0.4, distance: 30 },
      { type: 'asymmetric', x: 65, y: 10, rotation: 1.9, inDistance: 26, outDistance: 40 },
      { type: 'detached', x: -20, y: 60, inRotation: -0.4, inDistance: 28, outRotation: 2.2, outDistance: 22 },
    ],
  });
  S.addNode(doc, blob, null, 3);

  // 5. feathered rounded rect
  const glow = S.createShape('rect', 250, 445, 180, 44, { name: 'FeatherRect', color: '#ffffff', geometry: { cornerRadius: 16 }, fillFeather: { strength: 10, offsetX: 2, offsetY: 4, inner: false } });
  S.addNode(doc, glow, null, 4);

  // --- animation: exercises double / colour / uint keyframes and cubic / cubicValue / elastic interpolators
  const addTrack = (objectId, property, keys) => {
    anim.tracks.push({ objectId, property, keyframes: keys.map(([frame, value, interp, ease]) => ({ frame, value, interp: interp || 'linear', ...(ease ? { ease } : {}) })) });
  };
  addTrack(rect.id, 'rotation', [[0, 0.2, 'cubic', S.EASE_PRESETS.easeInOut], [60, 0.9, 'cubic', S.EASE_PRESETS.easeInOut]]);
  addTrack(rect.id, 'x', [[0, 110, 'linear'], [60, 140, 'linear']]);
  addTrack(ball.id, 'y', [[0, 110, 'cubicValue', S.EASE_PRESETS.easeOut], [60, 190, 'cubicValue', S.EASE_PRESETS.easeOut]]);
  addTrack(ball.paints[0].source.stops[1].id, 'colorValue', [[0, '#a78bfa', 'cubic', S.EASE_PRESETS.easeInOut], [30, '#06d6a0', 'linear'], [60, '#a78bfa', 'linear']]);
  addTrack(star.id, 'rotation', [[0, 0, 'elastic', { easingValue: 'easeOut', amplitude: 0.6, period: 0.5 }], [60, 1.2, 'linear']]);
  addTrack(star.paths[0].id, 'innerRadius', [[0, 0.45, 'linear'], [60, 0.75, 'linear']]);
  addTrack(star.paths[0].id, 'points', [[0, 5, 'hold'], [30, 7, 'hold']]);
  addTrack(blob.paints[0].source.id, 'colorValue', [[0, '#06d6a0', 'linear'], [60, '#f78c6b', 'linear']]);
  addTrack(ring.paints[0].trim.id, 'end', [[0, 0.2, 'linear'], [60, 1.0, 'linear']]);
  addTrack(group.id, 'opacity', [[0, 1, 'linear'], [30, 0.4, 'linear'], [60, 1, 'linear']]);
  return doc;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  // node rea/tools/export-rml.mjs <test|doc.json> <projectDir> [--start=<AnimationName>]
  const [, , src, dirArg, ...rest] = process.argv;
  if (!src || !dirArg) { console.error('usage: node rea/tools/export-rml.mjs <test|doc.json> <projectDir> [--start=AnimationName]'); process.exit(2); }
  const startArg = rest.find((r) => r.startsWith('--start='));
  const opts = startArg ? { startAnimation: startArg.slice('--start='.length) } : {};
  const doc = src === 'test' ? buildExportTestDoc() : JSON.parse(readFileSync(src, 'utf8'));
  const name = (dirArg.split(/[\\/]/).filter(Boolean).pop() || 'export').replace(/[^\w-]/g, '_');
  const xml = writeProject(dirArg, doc, name, opts);
  const ids = Object.keys(doc.nodes).length;
  const start = opts.startAnimation ? `, entry -> ${opts.startAnimation}` : '';
  console.log(`exported ${ids} nodes -> ${join(resolve(dirArg), 'scene.rml')} (${xml.length} bytes${start})`);
}
