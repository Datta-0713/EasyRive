// Rig oracle document: a two-bone IK arm (with a skinned PointsPath deformed by its bones) and a
// look-at bone, both driven by animated targets. Built with the scene-core factories + rig helpers so
// the same document renders in the clone (public/v2-render.html) and via RML export in the official CLI.
//   node rea/tools/rig-doc.mjs [outJson=rea/oracle/rig-doc.json] [projectDir=rea/oracle/rig-1]
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../../src/editor/scene/index.js';
import { writeProject } from './export-rml.mjs';

const clamp01 = (v) => Math.max(0, Math.min(1, v));

export function buildRigTestDoc() {
  const doc = S.createDocument({ name: 'Rig Test', width: 600, height: 600, fill: '#1d1d1d' });
  const anim = doc.animations[0];
  anim.name = 'Main'; anim.loop = 'loop'; anim.duration = 60; anim.fps = 60;

  // --- 1. IK arm: RootBone Upper -> Bone Fore (two-bone IK constrained) -> Bone Hand (rides the tip)
  const upper = S.createBone(150, 150, 120, 0.5, { name: 'Upper' });
  S.addNode(doc, upper, null, 0);
  const fore = S.createBone(upper.w, 0, 100, 0, { name: 'Fore' });
  S.addNode(doc, fore, upper.id, 0);
  const hand = S.createBone(fore.w, 0, 40, 0.3, { name: 'Hand' });
  S.addNode(doc, hand, fore.id, 0);
  // IK target stays inside the chain's reach (220 from the shoulder at 150,150) so the elbow really bends.
  const ikTarget = S.createShape('ellipse', 262, 302, 22, 22, { name: 'IK Target', color: '#ffd166' });
  S.addNode(doc, ikTarget, null, 1);

  // skinned arm artwork, authored along the straight rest pose of the chain (shape rotated like Upper)
  const band = [
    [-16, -16], [0, -18], [60, -18], [118, -17], [123, -13], [170, -12], [222, -11], [228, 0], [222, 11], [170, 12],
    [123, 13], [118, 17], [60, 18], [0, 18], [-16, 16], [-20, 0],
  ];
  const arm = S.createShape('points', 150, 150, 0, 0, {
    name: 'Arm', rotation: 0.5, color: '#ff9848', closed: true, pathName: 'Arm Path',
    vertices: band.map(([x, y]) => ({ type: 'straight', x, y })),
  });
  S.addNode(doc, arm, null, 2);

  // --- 2. look-at: RootBone Aim (one-bone IK, parentBoneCount 0) with a skinned pointer
  const aim = S.createBone(470, 120, 90, 0.4, { name: 'Aim' });
  S.addNode(doc, aim, null, 3);
  const aimTarget = S.createShape('ellipse', 380, 440, 22, 22, { name: 'Aim Target', color: '#57a5e0' });
  S.addNode(doc, aimTarget, null, 4);
  const pointerBand = [[-10, -7], [50, -6], [92, -3], [98, 0], [92, 3], [50, 6], [-10, 7], [-14, 0]];
  const pointer = S.createShape('points', 470, 120, 0, 0, {
    name: 'Pointer', rotation: 0.4, color: '#57a5e0', closed: true, pathName: 'Pointer Path',
    vertices: pointerBand.map(([x, y]) => ({ type: 'straight', x, y })),
  });
  S.addNode(doc, pointer, null, 5);

  // --- bind at the authored rest pose (IK not yet enabled, so matrices are the rest transforms)
  const rc = S.buildRenderContext(doc, {});
  const armBind = S.matToAttrs(rc.worldMatrix(arm.id));
  arm.paths[0].skin = {
    name: 'Skin', bind: armBind,
    tendons: [
      { id: S.newId('tnd'), boneId: upper.id, name: 'Upper', bind: S.matToAttrs(rc.worldMatrix(upper.id)) },
      { id: S.newId('tnd'), boneId: fore.id, name: 'Fore', bind: S.matToAttrs(rc.worldMatrix(fore.id)) },
    ],
  };
  arm.paths[0].vertices.forEach((v, i) => {
    const x = band[i][0];
    const wf = Math.round(clamp01((x - 90) / 60) * 1000) / 1000; // 0 = Upper, 1 = Fore, blend across the elbow
    v.weights = wf <= 0 ? [{ tendon: 0, weight: 1 }] : wf >= 1 ? [{ tendon: 1, weight: 1 }] : [{ tendon: 0, weight: 1 - wf }, { tendon: 1, weight: wf }];
  });
  pointer.paths[0].skin = {
    name: 'Skin', bind: S.matToAttrs(rc.worldMatrix(pointer.id)),
    tendons: [{ id: S.newId('tnd'), boneId: aim.id, name: 'Aim', bind: S.matToAttrs(rc.worldMatrix(aim.id)) }],
  };
  pointer.paths[0].vertices.forEach((v) => { v.weights = [{ tendon: 0, weight: 1 }]; });

  // --- IK constraints (after binding) and target animation
  fore.ik = { targetId: ikTarget.id, parentBoneCount: 1, invertDirection: false };
  aim.ik = { targetId: aimTarget.id, parentBoneCount: 0, invertDirection: false };
  const addTrack = (objectId, property, keys) => anim.tracks.push({ objectId, property, keyframes: keys.map(([frame, value, interp, ease]) => ({ frame, value, interp: interp || 'linear', ...(ease ? { ease } : {}) })) });
  addTrack(ikTarget.id, 'x', [[0, 262, 'cubic', S.EASE_PRESETS.easeInOut], [30, 305, 'cubic', S.EASE_PRESETS.easeInOut], [60, 262, 'cubic', S.EASE_PRESETS.easeInOut]]);
  addTrack(ikTarget.id, 'y', [[0, 302, 'cubic', S.EASE_PRESETS.easeInOut], [30, 232, 'cubic', S.EASE_PRESETS.easeInOut], [60, 302, 'cubic', S.EASE_PRESETS.easeInOut]]);
  addTrack(aimTarget.id, 'x', [[0, 380, 'linear'], [30, 300, 'cubic', S.EASE_PRESETS.easeInOut], [60, 460, 'linear']]);
  addTrack(aimTarget.id, 'y', [[0, 440, 'linear'], [30, 330, 'cubic', S.EASE_PRESETS.easeInOut], [60, 420, 'linear']]);
  addTrack(hand.id, 'rotation', [[0, 0.3, 'cubic', S.EASE_PRESETS.easeInOut], [30, 1.2, 'cubic', S.EASE_PRESETS.easeInOut], [60, 0.3, 'cubic', S.EASE_PRESETS.easeInOut]]);
  return doc;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const outJson = resolve(process.argv[2] || 'rea/oracle/rig-doc.json');
  const projDir = resolve(process.argv[3] || 'rea/oracle/rig-1');
  const doc = buildRigTestDoc();
  mkdirSync(dirname(outJson), { recursive: true });
  writeFileSync(outJson, JSON.stringify(doc, null, 1), 'utf8');
  const xml = writeProject(projDir, doc, 'rig_1');
  console.log(`rig doc -> ${outJson} (${Object.keys(doc.nodes).length} nodes), RML -> ${projDir}/scene.rml (${xml.length} bytes)`);
}
