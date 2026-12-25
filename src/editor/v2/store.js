// Editor store for the v2 editor: owns the scene document plus UI state (selection, tool, mode,
// playhead, keyframe selection), undo/redo, autosave and every document mutation the UI performs.
// React reads it through useSyncExternalStore; the stage controller reads it imperatively.
import * as S from '../scene/index.js';

const LS_KEY = 'riveclone:v2:document';
export const PALETTE = ['#57a5e0', '#f25f5c', '#ffd166', '#06d6a0', '#a78bfa', '#f78c6b', '#4ecdc4', '#ffffff'];
// Layer transforms that auto-key in Animate mode (see setProp).
const AUTO_KEY_PROPS = new Set(['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity']);

// Fresh document: 500x500 artboard. The fill #282828 and size match the artboard the real Rive desktop editor
// creates through its "Create Artboard" button (measured from rea/captures/desktop/rea-e2e-02-artboard.png,
// desktop-rea-e2e-06-author capture). The real editor starts with NO artboard and shows a "Create an artboard to
// get started" screen (Select Preset / W 500 / H 500 / Create Artboard); the clone opens with the artboard in
// place - a known difference, see docs/ULTIMATE-REA-PLAYBOOK.md R2c.
export const STARTER_FILL = '#282828';
export function starterDoc() {
  const doc = S.createDocument({ name: 'Untitled', width: 500, height: 500, fill: STARTER_FILL });
  return doc;
}

export function loadSavedDoc() {
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const doc = JSON.parse(raw);
    if (doc && doc.version === 2 && doc.nodes && doc.artboard) { S.ensureIds(doc); return doc; }
  } catch (e) { console.warn('autosave load failed', e); }
  return null;
}

export function createEditorStore(opts = {}) {
  let doc = opts.doc || starterDoc();
  const st = {
    doc, v: 0,
    sel: [], nodeEdit: false, editShapeId: null, vertSel: null,   // vertSel: { shapeId, pathId, vi } picked in node-edit
    skinMaxInfluences: 0,   // 0 = auto (number of selected bones, max 4); otherwise 1..4 weights kept per vertex
    mode: 'design', tool: 'select',
    animId: doc.animations[0]?.id || null, frame: 0, playing: false,
    showBones: true, showGrid: false,
    keySel: null,           // { objectId, property, frame }
    draft: null,            // pen draft { vertices: [...], cursor:{x,y}|null }
    focusTrack: null,       // { objectId, property } last touched animated property
    status: '',
    // --- M3: state machine mode ---------------------------------------------------------------
    smMachineId: null,      // active state machine id (null -> first / default)
    smLayerId: null,        // active layer id (null -> first layer of the active machine)
    smSel: null,            // selected state-machine item: { kind:'machine'|'layer'|'state'|'transition'|'listener'|'input'|'vm'|'converter'|'joystick', id }
    smConnect: null,        // pending "add transition": { fromId, layerId } while choosing the target
    smPlaying: false,
    smRuntime: null,        // live createMachineRuntime() while in State mode (not serialized)
    smRuntimeStale: false,  // doc changed since the runtime was created -> recreate on next use
    smVmInstance: {},       // vmId -> active instance id chosen in the preview panel
  };
  const listeners = new Set();
  const past = [];
  const future = [];
  let saveTimer = null;
  let colorIndex = 0;

  const emit = (kind = 'doc') => { st.v += 1; for (const l of listeners) l(kind); };
  const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
  const getSnapshot = () => st.v;

  function autosave() {
    if (typeof window === 'undefined') return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { window.localStorage.setItem(LS_KEY, JSON.stringify(st.doc)); } catch (e) { /* quota: ignore */ }
    }, 350);
  }
  function snapshot() { return JSON.stringify(st.doc); }

  // --- history + mutation -------------------------------------------------------------------
  function begin() { past.push(snapshot()); if (past.length > 80) past.shift(); future.length = 0; }
  function mutate(fn) {
    const r = fn(st.doc);
    if (st.smRuntime) st.smRuntimeStale = true; // editing the doc recompiles the preview (recreated on next use)
    autosave(); emit('doc'); return r;
  }
  function update(fn, o = {}) { if (o.history !== false) begin(); return mutate(fn); }
  function undo() {
    if (!past.length) return;
    future.push(snapshot());
    st.doc = JSON.parse(past.pop());
    afterHistory();
  }
  function redo() {
    if (!future.length) return;
    past.push(snapshot());
    st.doc = JSON.parse(future.pop());
    afterHistory();
  }
  function afterHistory() {
    const alive = new Set(Object.keys(st.doc.nodes));
    st.sel = st.sel.filter((id) => alive.has(id));
    if (st.editShapeId && !alive.has(st.editShapeId)) { st.editShapeId = null; st.nodeEdit = false; }
    if (!st.doc.animations.some((a) => a.id === st.animId)) st.animId = st.doc.animations[0]?.id || null;
    st.keySel = null;
    st.smRuntimeStale = true;
    if (st.smSel && ['state', 'transition', 'listener'].includes(st.smSel.kind)) {
      const alive = st.smSel.kind === 'state' ? !!findStateIn(st.doc, st.smSel.id) : st.smSel.kind === 'transition' ? !!findTransitionIn(st.doc, st.smSel.id) : !!findListenerIn(st.doc, st.smSel.id);
      if (!alive) { st.smSel = null; st.smConnect = null; }
    }
    autosave(); emit('doc');
  }
  function set(patch) { Object.assign(st, patch); emit('ui'); }

  // --- lookups ------------------------------------------------------------------------------
  const anim = () => st.doc.animations.find((a) => a.id === st.animId) || null;
  const selNodes = () => st.sel.map((id) => st.doc.nodes[id]).filter(Boolean);
  const primary = () => st.doc.nodes[st.sel[0]] || null;

  function select(ids, additive = false) {
    const list = (Array.isArray(ids) ? ids : [ids]).filter((id) => id && st.doc.nodes[id]);
    let sel;
    if (additive) {
      sel = [...st.sel];
      for (const id of list) { const i = sel.indexOf(id); if (i >= 0) sel.splice(i, 1); else sel.push(id); }
    } else sel = list;
    const patch = { sel };
    if (st.nodeEdit && st.editShapeId && !sel.includes(st.editShapeId)) { patch.nodeEdit = false; patch.editShapeId = null; patch.vertSel = null; }
    if (st.vertSel && (patch.editShapeId === null || (sel.length === 1 && st.editShapeId !== sel[0]))) patch.vertSel = null;
    set(patch);
  }
  function selectAll() {
    const shapeIds = [];
    S.forEachObject(st.doc, (o) => { if (o.node && o.node.type !== 'clip') shapeIds.push(o.id); });
    set({ sel: shapeIds });
  }

  // --- creation -----------------------------------------------------------------------------
  function uniqueName(base) {
    const names = new Set(Object.values(st.doc.nodes).map((n) => n.name));
    if (!names.has(base)) return base;
    let i = 2;
    while (names.has(`${base} ${i}`)) i += 1;
    return `${base} ${i}`;
  }
  function attach(d, node, parentId = null, index = 0) { S.addNode(d, node, parentId, index); return node; }

  /** Create a parametric shape filling box {x0,y0,x1,y1} in artboard coordinates. */
  function addShape(kind, box, o = {}) {
    const w = Math.max(1, Math.abs(box.x1 - box.x0));
    const h = Math.max(1, Math.abs(box.y1 - box.y0));
    const cx = (box.x0 + box.x1) / 2;
    const cy = (box.y0 + box.y1) / 2;
    const color = o.color || PALETTE[colorIndex++ % (PALETTE.length - 1)];
    const props = { name: uniqueName(o.name || undefined || defaultName(kind)) , color };
    if (kind === 'star') props.geometry = { points: 5, innerRadius: 0.45 };
    else if (kind === 'polygon') props.geometry = { points: 6 };
    const node = S.createShape(kind, cx, cy, w, h, props);
    if (o.stroke) { node.paints.push(S.createPaint('stroke', { color: o.stroke, thickness: o.strokeWidth || 2 })); }
    return update((d) => { attach(d, node, o.parentId ?? null, 0); return node; });
  }
  function addShapeSelected(kind, box, o) {
    const node = addShape(kind, box, o);
    select([node.id]);
    return node;
  }
  function addText(x, y, text = 'Text') {
    const node = S.createText(x, y, text, { name: uniqueName('Text'), fontSize: 36, color: '#ffffff' });
    update((d) => attach(d, node, null, 0));
    select([node.id]); set({ tool: 'select' });
    return node;
  }
  function addGroup() {
    const g = update((d) => {
      const sel = st.sel.map((id) => d.nodes[id]).filter(Boolean);
      if (sel.length > 1) {
        // wrap the selected nodes in a group placed where the frontmost selected node was
        const first = d.nodes[sel[0].id];
        const anchor = first.parent;
        const idx = S.childIds(d, anchor).indexOf(first.id);
        const g = S.createGroup(uniqueName('Group'));
        attach(d, g, anchor, idx >= 0 ? idx : 0);
        for (const n of sel) { S.moveNode(d, n.id, g.id, d.nodes[g.id].children.length); }
        return g;
      }
      const g = S.createGroup(uniqueName('Group'), { x: d.artboard.width / 2, y: d.artboard.height / 2 });
      return attach(d, g, anchorFor(d), 0);
    });
    if (g) select([g.id]);
    return g;
  }
  function anchorFor(d) {
    const p = st.sel[0] && d.nodes[st.sel[0]];
    return p ? p.parent : null;
  }
  function addBone(x, y, x2, y2) {
    const dx = x2 - x; const dy = y2 - y;
    const node = S.createBone(x, y, Math.max(8, Math.hypot(dx, dy)), Math.atan2(dy, dx), { name: uniqueName('Bone') });
    update((d) => attach(d, node, null, 0));
    select([node.id]); return node;
  }
  function addImage(asset, x, y) {
    const s = Math.min(1, 480 / Math.max(asset.width || 1, asset.height || 1));
    const w = (asset.width || 200) * s; const h = (asset.height || 200) * s;
    update((d) => {
      d.assets[asset.id] = asset;
      const node = S.createImage(x, y, w, h, asset.id, { name: uniqueName(asset.name || 'Image') });
      attach(d, node, null, 0);
      st._newImage = node.id;
    });
    select([st._newImage]); delete st._newImage;
    return st.sel[0];
  }

  // --- tree / node ops ----------------------------------------------------------------------
  function deleteSelected() {
    if (!st.sel.length) return;
    update((d) => { for (const id of [...st.sel]) S.removeNode(d, id); pruneRig(d); });
    set({ sel: [], nodeEdit: false, editShapeId: null, vertSel: null, keySel: null });
  }
  function duplicateSelected() {
    const ids = [];
    update((d) => { for (const id of st.sel) { const nid = S.duplicateNode(d, id, undefined, undefined); if (nid) ids.push(nid); } });
    if (ids.length) select(ids);
  }
  function reorderSelected(dir) {
    update((d) => {
      for (const id of st.sel) {
        const n = d.nodes[id]; if (!n) continue;
        const list = S.childIds(d, n.parent);
        const i = list.indexOf(id); if (i < 0) continue;
        let to = i;
        if (dir === 'front') to = 0;
        else if (dir === 'back') to = list.length - 1;
        else if (dir === 'forward') to = Math.max(0, i - 1);
        else if (dir === 'backward') to = Math.min(list.length - 1, i + 1);
        if (to !== i) { list.splice(i, 1); list.splice(to, 0, id); }
      }
    });
  }
  function reparent(id, parentId, index = 0) {
    return update((d) => S.moveNode(d, id, parentId, index));
  }
  function ungroupSelected() {
    update((d) => {
      for (const id of st.sel) {
        const g = d.nodes[id];
        if (!g || g.type !== 'node') continue;
        const list = S.childIds(d, g.parent);
        let at = list.indexOf(id);
        for (const cid of [...(g.children || [])]) {
          const c = d.nodes[cid];
          if (!c) continue;
          S.moveNode(d, cid, g.parent, at + 1);
          // keep world position roughly: children were relative to group origin
          c.x = (c.x || 0) + (g.x || 0); c.y = (c.y || 0) + (g.y || 0);
          at += 1;
        }
        S.removeNode(d, id);
      }
    });
    set({ sel: [] });
  }
  function rename(id, name) { update((d) => { if (d.nodes[id]) d.nodes[id].name = name; }); }
  function toggleFlag(id, flag) { update((d) => { const n = d.nodes[id]; if (n) n[flag] = !n[flag]; }); }

  // --- artboard -------------------------------------------------------------------------------
  function setArtboard(patch) { update((d) => { Object.assign(d.artboard, patch); }); }

  // --- animatable properties --------------------------------------------------------------
  function isAnimated(objectId, property) { const a = anim(); return !!(a && S.findTrack(a, objectId, property)); }
  function animatedValue(objectId, property) {
    const a = anim(); if (!a) return undefined;
    const rc = { overrides: S.sampleTimeline(a, S.wrapTime(a, st.frame)) };
    const o = rc.overrides[objectId]; return o ? o[property] : undefined;
  }
  /** Current effective value: sampled timeline value in animate mode, else the authored value. */
  function getProp(objectId, property) {
    const found = S.findObject(st.doc, objectId);
    if (!found) return undefined;
    if (st.mode === 'animate') { const v = animatedValue(objectId, property); if (v !== undefined) return v; }
    return S.objectProp(found.obj, found.kind, property);
  }
  function isKeyAt(objectId, property, frame) {
    const a = anim(); if (!a) return false;
    const tr = S.findTrack(a, objectId, property);
    return !!(tr && tr.keyframes.some((k) => k.frame === Math.round(frame)));
  }
  /**
   * Set an animatable property.
   * Animate mode auto-keys layer transforms the way Rive does: editing x / y / rotation / scale / opacity
   * of a layer writes (or updates) a key at the playhead and leaves the rest pose untouched, so the
   * document keeps the pose it was designed in. Design mode edits the rest pose.
   * Other properties (paint colours, stops, vertex values, ...) keep the older rule: the authored value
   * is written and a key is upserted when the property is already animated or `forceKey` is set.
   */
  function setProp(objectId, property, value, o = {}) {
    const found = S.findObject(st.doc, objectId);
    if (!found) return;
    return update((d) => {
      const f2 = S.findObject(d, objectId);
      // Child bones hang from the parent bone's tip (RML <Bone> has no x/y): keep x pinned to the parent's length.
      let pinned = false;
      if (f2.node && f2.node.type === 'bone' && property === 'x') {
        const par = f2.node.parent ? d.nodes[f2.node.parent] : null;
        if (par && par.type === 'bone') { value = par.w || 0; pinned = true; }
      }
      const a = anim();
      const layerTransform = f2.obj === f2.node && AUTO_KEY_PROPS.has(property) && !pinned;
      if (a && st.mode === 'animate' && o.key !== false && layerTransform) {
        S.upsertKeyframe(a, objectId, property, st.frame, value);
        st.focusTrack = { objectId, property };
        return;
      }
      S.setObjectProp(f2.obj, f2.kind, property, value);
      if (a && st.mode === 'animate' && o.key !== false) {
        const tr = S.findTrack(a, objectId, property);
        if (tr || o.forceKey) S.upsertKeyframe(a, objectId, property, st.frame, value);
        if (tr || o.forceKey) st.focusTrack = { objectId, property };
      }
    });
  }
  /** Toggle a keyframe for (object, property) at the playhead. Returns true when a key now exists. */
  function toggleKey(objectId, property) {
    const a = anim(); if (!a) return false;
    begin();
    return mutate((d) => {
      const tr = S.findTrack(a, objectId, property);
      const f = Math.round(st.frame);
      if (tr && tr.keyframes.some((k) => k.frame === f)) { S.removeKeyframeAt(a, objectId, property, f); return false; }
      const cur = getProp(objectId, property);
      S.upsertKeyframe(a, objectId, property, f, cur);
      st.focusTrack = { objectId, property };
      return true;
    });
  }
  /** Key the full transform (x, y, rotation, scaleX, scaleY, opacity) of every selected node at the playhead. */
  function keyTransformSelected() {
    const a = anim(); if (!a || !st.sel.length) return;
    const f = Math.round(st.frame);
    begin();
    mutate((d) => {
      const an = d.animations.find((x) => x.id === st.animId); if (!an) return;
      for (const id of st.sel) {
        const n = d.nodes[id]; if (!n || n.type === 'clip') continue;
        for (const prop of ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity']) {
          const cur = getProp(id, prop);
          const fallback = prop === 'scaleX' || prop === 'scaleY' || prop === 'opacity' ? 1 : 0;
          S.upsertKeyframe(an, id, prop, f, typeof cur === 'number' ? cur : (typeof n[prop] === 'number' ? n[prop] : fallback));
        }
      }
    });
    st.focusTrack = st.sel[0] ? { objectId: st.sel[0], property: 'x' } : st.focusTrack;
  }
  function selectKey(key) { set({ keySel: key, mode: key ? 'animate' : st.mode }); }
  function setKeyInterp(interp, ease) {
    const k = st.keySel; if (!k) return;
    update((d) => {
      const a = d.animations.find((x) => x.id === st.animId); if (!a) return;
      const cur = S.findTrack(a, k.objectId, k.property)?.keyframes.find((x) => x.frame === k.frame);
      // Switching interpolation type never carries the other type's parameters over: elastic gets its
      // own (easingValue, amplitude, period) and cubic/cubicValue its time/value curve.
      if (interp === 'elastic') {
        const base = cur && cur.ease && cur.ease.easingValue ? cur.ease : { easingValue: 'easeOut', amplitude: 1, period: 0.4 };
        S.setKeyframeInterp(a, k.objectId, k.property, k.frame, interp, ease || base);
      } else if (interp === 'cubic') S.setKeyframeInterp(a, k.objectId, k.property, k.frame, interp, ease || (cur && cur.ease && cur.ease.x1 != null ? cur.ease : { ...S.EASE_PRESETS.easeInOut }));
      else if (interp === 'cubicValue') {
        const next = S.findTrack(a, k.objectId, k.property)?.keyframes.find((x) => x.frame > k.frame);
        const from = cur?.value ?? 0; const to = typeof next?.value === 'number' ? next.value : from;
        S.setKeyframeInterp(a, k.objectId, k.property, k.frame, interp, ease || (cur && cur.ease && cur.ease.x1 != null && cur.ease.y1 !== undefined ? cur.ease : { x1: 0.3, y1: from, x2: 0.7, y2: to }));
      } else S.setKeyframeInterp(a, k.objectId, k.property, k.frame, interp);
    });
  }
  function moveSelectedKey(toFrame) {
    const k = st.keySel; if (!k) return;
    const f = Math.max(0, Math.round(toFrame)); if (f === k.frame) return;
    update((d) => {
      const a = d.animations.find((x) => x.id === st.animId); if (!a) return;
      S.moveKeyframe(a, k.objectId, k.property, k.frame, f);
      st.keySel = { ...k, frame: f };
    });
  }
  function deleteSelectedKey() {
    const k = st.keySel; if (!k) return;
    update((d) => {
      const a = d.animations.find((x) => x.id === st.animId); if (!a) return;
      S.removeKeyframeAt(a, k.objectId, k.property, k.frame);
    });
    set({ keySel: null });
  }
  function removeTrack(objectId, property) {
    update((d) => { const a = d.animations.find((x) => x.id === st.animId); if (a) a.tracks = a.tracks.filter((t) => !(t.objectId === objectId && t.property === property)); });
    if (st.keySel && st.keySel.objectId === objectId && st.keySel.property === property) set({ keySel: null });
  }

  // --- rigging (M2: bones, IK constraints, skinning) -----------------------------------------
  function selectedBones() { return st.sel.filter((id) => st.doc.nodes[id] && st.doc.nodes[id].type === 'bone'); }
  /** Add a bone hanging from the tip of the given (or first selected) bone. */
  function addChildBone(parentId) {
    const pid = parentId || selectedBones()[0];
    const parent = st.doc.nodes[pid];
    if (!parent || parent.type !== 'bone') return null;
    // Rive convention (docs/rigging.md): a nested Bone inherits its parent's tip, i.e. local position (parent length, 0).
    const node = S.createBone(parent.w || 80, 0, Math.max(24, Math.round((parent.w || 80) * 0.7)), 0, { name: uniqueName('Bone') });
    update((d) => attach(d, node, parent.id, (d.nodes[parent.id].children || []).length));
    select([node.id]);
    return node;
  }
  /** Render context of the pose the user is looking at (animate mode: current frame; else authored rest pose). */
  function poseContext(d) {
    if (st.mode === 'animate') {
      const a = d.animations.find((x) => x.id === st.animId);
      if (a) return S.buildRenderContext(d, { overrides: S.sampleTimeline(a, S.wrapTime(a, st.frame)) });
    }
    return S.buildRenderContext(d, {});
  }
  /** Bind the selected shape(s) to the selected bone(s) with automatic distance weights (rest pose = what you see). */
  function bindSkinSelected() {
    const bones = selectedBones();
    const shapes = st.sel.filter((id) => st.doc.nodes[id] && st.doc.nodes[id].type === 'shape');
    if (!bones.length || !shapes.length) { set({ status: 'Skin: select the shape and the bone(s) it should follow (Shift-click in the Hierarchy)' }); return { bound: [], skipped: [] }; }
    let res = { bound: [], skipped: [] };
    update((d) => { res = S.bindSkin(d, shapes, bones, poseContext(d), { maxInfluences: Math.min(4, bones.length, st.skinMaxInfluences || 4) }); });
    set({ status: `Skin: bound ${res.bound.length} path(s) to ${bones.length} bone(s)${res.skipped.length ? `, skipped ${res.skipped.length} (only points paths can be skinned)` : ''}` });
    return res;
  }
  function unbindSkinSelected() {
    const shapes = st.sel.filter((id) => st.doc.nodes[id] && st.doc.nodes[id].type === 'shape');
    let n = 0;
    update((d) => { n = S.unbindSkin(d, shapes); });
    set({ status: n ? `Skin: unbound ${n} path(s)` : 'Skin: nothing to unbind' });
    return n;
  }
  /** Remove the timeline tracks that keyed an IK constraint (its id is no longer an animatable object). */
  function dropIkTracks(d, ikId) {
    if (!ikId) return;
    for (const a of d.animations || []) a.tracks = (a.tracks || []).filter((t) => t.objectId !== ikId);
  }
  /** Create / update / remove the IK constraint on a bone. `null` removes it; an empty targetId too. */
  function setIK(boneId, patch) {
    update((d) => {
      const b = d.nodes[boneId]; if (!b || b.type !== 'bone') return;
      if (patch === null) { if (b.ik) dropIkTracks(d, b.ik.id); b.ik = null; return; }
      const cur = b.ik || { targetId: null, parentBoneCount: 1, invertDirection: false, strength: 1 };
      const next = { ...cur, ...patch };
      if (!next.targetId || next.targetId === boneId || !d.nodes[next.targetId]) { if (b.ik) dropIkTracks(d, b.ik.id); b.ik = null; return; }
      next.parentBoneCount = Math.max(0, Math.min(8, Math.round(Number(next.parentBoneCount) || 0)));
      next.invertDirection = !!next.invertDirection;
      const s0 = Number(next.strength);
      next.strength = Number.isFinite(s0) ? Math.max(0, Math.min(1, s0)) : 1;
      // The IK constraint is an animatable object (kind 'ik'): strength / invertDirection tracks key its own id.
      if (!next.id) next.id = S.newId('ik');
      if (!next.name) next.name = 'IK';
      b.ik = next;
    });
  }
  /** Drop IK constraints whose target vanished and skins whose tendons lost their bone (after deletes). */
  function pruneRig(d) {
    for (const id of Object.keys(d.nodes)) {
      const n = d.nodes[id];
      if (n.type === 'bone' && n.ik && (!n.ik.targetId || n.ik.targetId === n.id || !d.nodes[n.ik.targetId])) { dropIkTracks(d, n.ik.id); n.ik = null; }
      if (n.type === 'shape') {
        for (const p of n.paths || []) {
          if (!p.skin) continue;
          if ((p.skin.tendons || []).some((t) => !d.nodes[t.boneId] || d.nodes[t.boneId].type !== 'bone')) {
            delete p.skin;
            for (const v of p.vertices || []) { delete v.weights; delete v.inWeights; delete v.outWeights; }
          }
        }
      }
    }
  }

  // --- constraints (M2 follow-up): Translation / Rotation / Scale / Transform / Distance / Follow Path ---
  // node.constraints = [...] in child order; schema = S.CONSTRAINT_DEFAULTS (docs/rive-spec-notes/m2-constraints.md).
  // Every constraint is an animatable object too (its own id keys `strength` … in the timeline).
  const CON_NUM = new Set(['strength', 'copyFactor', 'copyFactorY', 'minValue', 'maxValue', 'minValueY', 'maxValueY', 'distance', 'originX', 'originY']);
  const CON_BOOL = new Set(['doesCopy', 'doesCopyY', 'offset', 'min', 'max', 'minY', 'maxY', 'orient']);
  const CON_SPACE = new Set(['sourceSpace', 'destSpace', 'minMaxSpace']);
  /** Can `targetId` act as the target of constraint `type` on `node`? (paths only for Follow Path; never self/descendants) */
  function constraintTargetOk(d, node, type, targetId) {
    if (!targetId || targetId === node.id) return false;
    if (S.subtreeIds(d, node.id).includes(targetId)) return false;
    const f = S.findObject(d, targetId);
    if (!f) return false;
    if (type === 'followPath') return (f.kind === 'node' && f.node.type === 'shape') || f.kind === 'path';
    return f.kind === 'node' && f.node.type !== 'clip';
  }
  function sanitizeConstraint(d, node, c, patch) {
    const keys = S.CONSTRAINT_DEFAULTS[c.type] || {};
    for (const [k, raw] of Object.entries(patch || {})) {
      if (k === 'id' || k === 'type') continue;
      if (k === 'name') { c.name = String(raw ?? '').slice(0, 80); continue; }
      if (!(k in keys)) continue;
      if (k === 'targetId') { if (!raw) c.targetId = null; else if (constraintTargetOk(d, node, c.type, raw)) c.targetId = raw; }
      else if (CON_BOOL.has(k)) c[k] = !!raw;
      else if (CON_SPACE.has(k)) c[k] = raw === 'local' ? 'local' : 'world';
      // DistanceConstraint modes (CLI schema 178): closer 0 / further 1 / exact 2. `exact` always projects the
      // layer onto the circle of radius `distance` (probe rea/captures/_probe-constraints: exact 100 -> projected,
      // exact 0 -> snaps onto the target).
      else if (k === 'mode') c[k] = raw === 'further' ? 'further' : raw === 'exact' ? 'exact' : 'closer';
      else if (CON_NUM.has(k)) { const v = Number(raw); if (Number.isFinite(v)) c[k] = k === 'strength' ? Math.max(0, Math.min(1, v)) : v; }
    }
  }
  /** Add a constraint to a node. Target defaults to the other selected layer when there is one (multi-select). */
  function addConstraint(nodeId, type = 'translation') {
    if (!S.CONSTRAINT_DEFAULTS[type]) return null;
    let con = null;
    update((d) => {
      const n = d.nodes[nodeId]; if (!n || n.type === 'clip') return;
      const base = S.CONSTRAINT_LABELS[type] || type;
      const used = new Set((n.constraints || []).map((c) => c.name));
      let name = base; let i = 2;
      while (used.has(name)) { name = `${base} ${i}`; i += 1; }
      con = S.createConstraint(type, { name });
      const other = st.sel.find((id) => id !== nodeId && constraintTargetOk(d, n, type, id));
      if (other) con.targetId = other;
      n.constraints = [...(n.constraints || []), con];
    });
    return con;
  }
  function updateConstraint(nodeId, conId, patch) {
    update((d) => {
      const n = d.nodes[nodeId]; const c = ((n && n.constraints) || []).find((x) => x.id === conId);
      if (c) sanitizeConstraint(d, n, c, patch);
    });
  }
  function removeConstraint(nodeId, conId) {
    update((d) => {
      const n = d.nodes[nodeId]; if (!n || !n.constraints) return;
      n.constraints = n.constraints.filter((c) => c.id !== conId);
      if (!n.constraints.length) delete n.constraints;
      for (const a of d.animations || []) a.tracks = (a.tracks || []).filter((t) => t.objectId !== conId);
    });
    if (st.keySel && st.keySel.objectId === conId) set({ keySel: null });
  }

  // --- animations ---------------------------------------------------------------------------
  function addAnimation(name) {
    const a = S.createAnimation(name || uniqueName('Timeline'), 60, { loop: 'oneShot' });
    a.name = name || uniqueName('Timeline');
    update((d) => { d.animations.push(a); });
    set({ animId: a.id, frame: 0, mode: 'animate' });
    return a;
  }
  function removeAnimation(id) {
    if (st.doc.animations.length <= 1) return;
    update((d) => { d.animations = d.animations.filter((a) => a.id !== id); });
    if (st.animId === id) set({ animId: st.doc.animations[0]?.id || null, frame: 0 });
  }
  function setAnimField(patch) { update((d) => { const a = d.animations.find((x) => x.id === st.animId); if (a) Object.assign(a, patch); }); }
  function selectAnimation(id) { set({ animId: id, frame: 0, playing: false }); }

  // --- playback -----------------------------------------------------------------------------
  function seek(frame) {
    const a = anim();
    const max = a ? a.duration : 0;
    set({ frame: Math.max(0, Math.min(max, Math.round(frame))) });
  }
  function play() { const a = anim(); if (!a) return; if (st.mode !== 'animate') set({ mode: 'animate' }); if (st.frame >= a.duration) st.frame = 0; set({ playing: true }); }
  function pause() { set({ playing: false }); }
  function togglePlay() { if (st.playing) pause(); else play(); }
  /** Advance the playhead by dt seconds (called by the stage's rAF loop). */
  function advance(dt) {
    const a = anim(); if (!a || !st.playing) return;
    const dur = Math.max(1, a.duration);
    const raw = st.frame + dt * (a.fps || 60);
    if ((a.loop || 'oneShot') === 'oneShot' && raw >= dur) {
      st.frame = dur; st.playing = false; emit('frame'); return;
    }
    st.frame = S.wrapTime(a, raw); emit('frame');
  }

  // --- state machines (M3): mode, preview runtime, editing actions ----------------------------
  const SM_SEED = 20240601;
  function smMachine() {
    const list = st.doc.stateMachines || [];
    return list.find((m) => m.id === st.smMachineId) || list.find((m) => m.isDefault) || list[0] || null;
  }
  function smLayer() {
    const m = smMachine(); if (!m) return null;
    return (m.layers || []).find((l) => l.id === st.smLayerId) || m.layers[0] || null;
  }
  function uniq(list, base) {
    const names = new Set(list);
    if (!names.has(base)) return base;
    let i = 2; while (names.has(`${base} ${i}`)) i += 1;
    return `${base} ${i}`;
  }
  /** Find a transition anywhere in the document by id: { machine, layer, owner, index, tr } or null. */
  function findTransitionIn(doc, trId) {
    for (const m of doc.stateMachines || []) for (const layer of m.layers || []) {
      for (const o of [layer.entry, layer.any, layer.exit, ...(layer.states || [])]) {
        if (!o) continue;
        const i = (o.transitions || []).findIndex((t) => t.id === trId);
        if (i >= 0) return { machine: m, layer, owner: o, index: i, tr: o.transitions[i] };
      }
    }
    return null;
  }
  /** Find a state (animation / blend / entry / any / exit) anywhere: { machine, layer, state, owner } or null. */
  function findStateIn(doc, stateId) {
    for (const m of doc.stateMachines || []) for (const layer of m.layers || []) {
      for (const k of ['entry', 'any', 'exit']) if (layer[k] && layer[k].id === stateId) return { machine: m, layer, state: layer[k], owner: layer[k] };
      const s = (layer.states || []).find((x) => x.id === stateId);
      if (s) return { machine: m, layer, state: s, owner: s };
    }
    return null;
  }
  function findListenerIn(doc, id) { for (const m of doc.stateMachines || []) { const l = (m.listeners || []).find((x) => x.id === id); if (l) return { machine: m, listener: l }; } return null; }

  // --- preview runtime -------------------------------------------------------------------------
  function makeRuntime() {
    const m = smMachine();
    st.smRuntime = S.createMachineRuntime(st.doc, { machineId: m ? m.id : undefined, seed: SM_SEED });
    st.smRuntimeStale = false;
    return st.smRuntime;
  }
  function ensureRuntime(force = false) {
    if (force || !st.smRuntime || st.smRuntimeStale) return makeRuntime();
    return st.smRuntime;
  }
  function setMode(mode) {
    if (mode === st.mode) return;
    st.mode = mode;
    st.smConnect = null;
    if (mode === 'state') { st.smPlaying = true; st.smSel = null; st.smRuntime = null; ensureRuntime(true); }
    else st.smPlaying = false;
    emit('ui');
  }
  function smPlay() { ensureRuntime(); st.smPlaying = true; emit('ui'); }
  function smPause() { st.smPlaying = false; emit('ui'); }
  function smTogglePlay() { if (st.smPlaying) smPause(); else smPlay(); }
  /** Restart the preview from the Entry state and stop at the first frame (Reset). */
  function smReset() { ensureRuntime(true); st.smPlaying = false; emit('sm'); }
  /** Restart from Entry and keep playing. */
  function smRestart() { ensureRuntime(true); st.smPlaying = true; emit('sm'); }
  /** Advance the preview by dt seconds (called by the stage's rAF loop while playing). */
  function smAdvance(dt) {
    if (st.mode !== 'state') return;
    const rt = ensureRuntime();
    rt.step(Math.max(0, dt) * 1000);
    emit('sm');
  }
  /** Overrides for the stage while in State mode (null outside it). */
  function smOverrides() { if (st.mode !== 'state') return null; return ensureRuntime().getOverrides(); }
  function smPointer(kind, ev) { const rt = ensureRuntime(); rt.pointer(kind, ev || {}); emit('sm'); }
  function smLiveState() { return st.smRuntime ? st.smRuntime.getState() : null; }
  function smVmSet(vmId, propId, value) { ensureRuntime().vmSet(vmId, propId, value); emit('sm'); }
  function smVmFire(vmId, propId) { ensureRuntime().vmFire(vmId, propId); emit('sm'); }
  function smSetVmInstance(vmId, instanceId, manual = true) {
    const rt = ensureRuntime();
    const ok = rt.vmSetInstance(vmId, instanceId);
    if (ok) { st.smVmInstance = { ...st.smVmInstance, [vmId]: instanceId }; if (!manual && st.smPlaying) { st.smPlaying = false; emit('ui'); } }
    emit('sm');
    return ok;
  }
  function smInput(nameOrId, value) { ensureRuntime().setInput(nameOrId, value); emit('sm'); }
  function smFireInput(nameOrId) { ensureRuntime().fireInput(nameOrId); emit('sm'); }

  // --- state machine editing -------------------------------------------------------------------
  function addStateMachine(name) {
    const m = S.createStateMachine(uniq((st.doc.stateMachines || []).map((x) => x.name), name || 'State Machine'));
    update((d) => {
      d.stateMachines = d.stateMachines || [];
      if (!d.stateMachines.length) m.isDefault = true; else if (m.isDefault) m.isDefault = false;
      d.stateMachines.push(m);
    });
    st.smMachineId = m.id; st.smLayerId = m.layers[0].id; st.smSel = { kind: 'machine', id: m.id };
    emit('ui');
    return m;
  }
  function removeStateMachine(id) {
    if (!(st.doc.stateMachines || []).some((m) => m.id === id)) return;
    update((d) => {
      d.stateMachines = d.stateMachines.filter((m) => m.id !== id);
      if (d.stateMachines.length && !d.stateMachines.some((m) => m.isDefault)) d.stateMachines[0].isDefault = true;
    });
    if (st.smMachineId === id) { st.smMachineId = null; st.smLayerId = null; }
    if (st.smSel && (st.smSel.id === id || !st.doc.stateMachines.some((m) => m.id === st.smSel.id))) st.smSel = null;
    emit('ui');
  }
  function setDefaultMachine(id) {
    update((d) => { for (const m of d.stateMachines || []) m.isDefault = m.id === id; });
  }
  function updateMachine(id, patch) {
    update((d) => { const m = (d.stateMachines || []).find((x) => x.id === id); if (m) Object.assign(m, patch); });
  }
  function selectMachine(id) {
    const m = (st.doc.stateMachines || []).find((x) => x.id === id); if (!m) return;
    st.smMachineId = id; st.smLayerId = m.layers[0]?.id || null; st.smSel = { kind: 'machine', id }; st.smRuntime = null; st.smRuntimeStale = true;
    emit('ui');
  }
  function addLayer(machineId) {
    const m = (st.doc.stateMachines || []).find((x) => x.id === (machineId || smMachine()?.id)); if (!m) return null;
    const layer = S.createMachineLayer(uniq(m.layers.map((l) => l.name), 'Layer'));
    update((d) => { d.stateMachines.find((x) => x.id === m.id).layers.push(layer); });
    st.smLayerId = layer.id; st.smSel = { kind: 'layer', id: layer.id }; emit('ui');
    return layer;
  }
  function removeLayer(machineId, layerId) {
    const m = (st.doc.stateMachines || []).find((x) => x.id === machineId); if (!m || m.layers.length <= 1) return;
    update((d) => { const mm = d.stateMachines.find((x) => x.id === machineId); mm.layers = mm.layers.filter((l) => l.id !== layerId); });
    if (st.smLayerId === layerId) st.smLayerId = null;
    st.smSel = null; emit('ui');
  }
  function updateLayer(machineId, layerId, patch) {
    update((d) => { const l = d.stateMachines.find((x) => x.id === machineId)?.layers.find((x) => x.id === layerId); if (l) Object.assign(l, patch); });
  }
  function selectLayer(layerId) {
    const m = smMachine(); if (!m || !m.layers.some((l) => l.id === layerId)) return;
    st.smLayerId = layerId; st.smSel = { kind: 'layer', id: layerId }; emit('ui');
  }
  function setSmSel(sel) { st.smSel = sel || null; if (!sel || sel.kind !== 'connect') st.smConnect = null; emit('ui'); }
  function layerIds(layerId) {
    const m = smMachine(); const l = (m?.layers || []).find((x) => x.id === (layerId || st.smLayerId)) || m?.layers?.[0] || null;
    return { machine: m, layer: l };
  }
  /** Add a state (animation | blend1d | blendDirect) to a layer, pre-filled so it renders immediately. */
  function addState(layerId, type = 'animation') {
    const { machine, layer } = layerIds(layerId); if (!layer || !machine) return null;
    const anims = st.doc.animations || [];
    const n = layer.states.length;
    const x = 190 + (n % 3) * 190; const y = 96 + Math.floor(n / 3) * 104;
    let state;
    if (type === 'animation') {
      const used = new Set(layer.states.filter((s) => s.type === 'animation').map((s) => s.animationId));
      const anim = anims.find((a) => !used.has(a.id)) || anims[0] || null;
      state = S.createMachineState('animation', { x, y, animationId: anim ? anim.id : null });
    } else if (type === 'blend1d') {
      const unused = anims.filter((a) => !layer.states.some((s) => (s.animations || []).some((b) => b.animationId === a.id)));
      const picks = unused.length >= 2 ? unused.slice(0, 2) : anims.slice(0, 2);
      const vm = (st.doc.viewModels || []).find((v) => (v.properties || []).some((p) => p.type === 'number'));
      const vprop = vm ? vm.properties.find((p) => p.type === 'number') : null;
      const numIn = (machine.inputs || []).find((i) => i.type === 'number');
      const source = vprop ? { kind: 'vm', vmId: vm.id, propertyId: vprop.id } : { kind: 'input', inputId: numIn ? numIn.id : null };
      state = S.createMachineState('blend1d', {
        x, y, source,
        animations: picks.map((a, i) => ({ id: S.newId('ba'), animationId: a.id, value: picks.length > 1 ? i * 100 : 0 })),
      });
    } else {
      const unused = anims.filter((a) => !layer.states.some((s) => (s.animations || []).some((b) => b.animationId === a.id)));
      const anim = unused[0] || anims[0] || null;
      state = S.createMachineState('blendDirect', { x, y, animations: anim ? [{ id: S.newId('ba'), animationId: anim.id, source: 'mixValue', mixValue: 100 }] : [] });
    }
    update((d) => { const l = d.stateMachines.find((m) => m.id === machine.id)?.layers.find((x2) => x2.id === layer.id); if (l) l.states.push(state); });
    st.smSel = { kind: 'state', id: state.id }; st.smConnect = null; emit('ui');
    return state;
  }
  function updateState(stateId, patch) {
    update((d) => { const f = findStateIn(d, stateId); if (f && ['animation', 'blend1d', 'blendDirect'].includes(f.state.type)) Object.assign(f.state, patch); });
  }
  function removeState(stateId) {
    update((d) => {
      const f = findStateIn(d, stateId); if (!f || !['animation', 'blend1d', 'blendDirect'].includes(f.state.type)) return;
      f.layer.states = f.layer.states.filter((s) => s.id !== stateId);
      for (const o of [f.layer.entry, f.layer.any, ...f.layer.states]) {
        if (o && o.transitions) o.transitions = o.transitions.filter((t) => t.to !== stateId);
      }
      for (const s of f.layer.states) if (s.id === stateId) continue;
    });
    if (st.smSel && (st.smSel.id === stateId || st.smSel.fromId === stateId)) st.smSel = null;
    if (st.smConnect && (st.smConnect.fromId === stateId)) st.smConnect = null;
    emit('ui');
  }
  /** Live move while dragging a state node in the graph (call begin() once at drag start). */
  function smMoveState(stateId, x, y, live = false) {
    const apply = (d) => { const f = findStateIn(d, stateId); if (f) { f.state.x = Math.round(x); f.state.y = Math.round(y); } };
    if (live) mutate(apply); else update(apply);
  }
  function addTransition(layerId, fromId, toId) {
    const { layer } = layerIds(layerId); if (!layer || !fromId || !toId || fromId === toId) return null;
    const owner = [layer.entry, layer.any, ...layer.states, layer.exit].find((o) => o && o.id === fromId);
    const target = [layer.exit, ...layer.states, layer.any, layer.entry].find((o) => o && o.id === toId);
    if (!owner || !target) return null;
    if (['exit', 'entry', 'any'].includes(owner.type) && ['entry', 'any'].includes(target.type)) return null;
    if ((owner.transitions || []).some((t) => t.to === toId)) { st.smSel = { kind: 'transition', id: owner.transitions.find((t) => t.to === toId).id }; st.smConnect = null; emit('ui'); return null; }
    const tr = S.createMachineTransition(toId);
    update((d) => {
      const ml = d.stateMachines.find((m) => (m.layers || []).some((x) => x.id === layer.id)).layers.find((x) => x.id === layer.id);
      const o = [ml.entry, ml.any, ...ml.states, ml.exit].find((x) => x && x.id === fromId);
      o.transitions = o.transitions || []; o.transitions.push(tr);
    });
    st.smSel = { kind: 'transition', id: tr.id }; st.smConnect = null; emit('ui');
    return tr;
  }
  /** Start "add transition": the next state/exit/any node clicked in the graph becomes the target. */
  function smStartConnect(fromId) {
    const { layer } = layerIds(); if (!layer || !fromId) return;
    const owner = [layer.entry, layer.any, ...layer.states, layer.exit].find((o) => o && o.id === fromId);
    if (!owner || owner.type === 'exit') return;
    st.smConnect = { fromId, layerId: layer.id }; st.smSel = { kind: 'connect', id: fromId }; emit('ui');
  }
  function smCancelConnect() { if (!st.smConnect) return; st.smConnect = null; st.smSel = null; emit('ui'); }
  function updateTransition(trId, patch) {
    update((d) => { const f = findTransitionIn(d, trId); if (f) Object.assign(f.tr, patch); });
  }
  function removeTransition(trId) {
    update((d) => { const f = findTransitionIn(d, trId); if (f) { f.owner.transitions = f.owner.transitions.filter((t) => t.id !== trId); } });
    if (st.smSel && st.smSel.id === trId) st.smSel = null;
    emit('ui');
  }
  function addCondition(trId, kind = 'input') {
    let cond = null;
    update((d) => {
      const f = findTransitionIn(d, trId); if (!f) return;
      if (kind === 'vm') {
        const vm = (d.viewModels || []).find((v) => (v.properties || []).some((p) => p.type === 'boolean')) || (d.viewModels || [])[0] || null;
        const p = vm ? (vm.properties.find((x) => x.type === 'boolean') || vm.properties[0]) : null;
        cond = { kind: 'vm', vmId: vm ? vm.id : null, propertyId: p ? p.id : null, op: 'equal', value: p ? defaultForType(p.type) : true };
      } else {
        const m = f.machine; const ins = m.inputs || [];
        const inp = ins.find((i) => i.type === 'trigger') || ins.find((i) => i.type === 'bool') || ins[0] || null;
        cond = { kind: 'input', inputId: inp ? inp.id : null, op: 'equal', value: inp ? (inp.type === 'number' ? 0 : true) : true };
      }
      f.tr.conditions = f.tr.conditions || []; f.tr.conditions.push(cond);
    });
    return cond;
  }
  function updateCondition(trId, index, patch) {
    update((d) => { const f = findTransitionIn(d, trId); const c = f && f.tr.conditions && f.tr.conditions[index]; if (c) Object.assign(c, patch); });
  }
  function removeCondition(trId, index) {
    update((d) => { const f = findTransitionIn(d, trId); if (f && f.tr.conditions) f.tr.conditions.splice(index, 1); });
  }
  /** Add / edit / remove actions on a state, entry, any or transition (currently: fireEvent). */
  function addOwnerAction(ownerId, type = 'fireEvent') {
    update((d) => {
      const stt = findStateIn(d, ownerId); const trf = findTransitionIn(d, ownerId);
      const owner = stt ? stt.state : trf ? trf.tr : null; if (!owner) return;
      owner.actions = owner.actions || [];
      if (type === 'fireEvent') {
        if (!(d.events || []).length) { d.events = d.events || []; d.events.push({ id: S.newId('ev'), name: 'Event' }); }
        owner.actions.push({ type: 'fireEvent', eventId: d.events[0].id, occurs: 'atStart' });
      }
    });
  }
  function updateOwnerAction(ownerId, index, patch) {
    update((d) => {
      const stt = findStateIn(d, ownerId); const trf = findTransitionIn(d, ownerId);
      const owner = stt ? stt.state : trf ? trf.tr : null; const a = owner && owner.actions && owner.actions[index];
      if (a) Object.assign(a, patch);
    });
  }
  function removeOwnerAction(ownerId, index) {
    update((d) => {
      const stt = findStateIn(d, ownerId); const trf = findTransitionIn(d, ownerId);
      const owner = stt ? stt.state : trf ? trf.tr : null; if (owner && owner.actions) owner.actions.splice(index, 1);
    });
  }

  // --- inputs / events / view models / converters ----------------------------------------------
  function addInput(type = 'bool') {
    const m = smMachine(); if (!m) return null;
    const label = { bool: 'Bool', number: 'Number', trigger: 'Trigger' }[type] || 'Input';
    const inp = { id: S.newId('in'), name: uniq((m.inputs || []).map((i) => i.name), label), type };
    if (type === 'bool') inp.value = false; else if (type === 'number') inp.value = 0;
    update((d) => { const mm = d.stateMachines.find((x) => x.id === m.id); mm.inputs = mm.inputs || []; mm.inputs.push(inp); });
    return inp;
  }
  function updateInput(inputId, patch) {
    update((d) => { for (const m of d.stateMachines || []) { const i = (m.inputs || []).find((x) => x.id === inputId); if (i) Object.assign(i, patch); } });
  }
  function removeInput(inputId) {
    update((d) => {
      for (const m of d.stateMachines || []) {
        m.inputs = (m.inputs || []).filter((i) => i.id !== inputId);
        for (const layer of m.layers || []) for (const o of [layer.entry, layer.any, layer.exit, ...(layer.states || [])]) {
          if (o && o.transitions) for (const t of o.transitions) t.conditions = (t.conditions || []).filter((c) => !(c.kind === 'input' && c.inputId === inputId));
        }
        for (const l of m.listeners || []) l.actions = (l.actions || []).filter((a) => !((a.type === 'inputSet' || a.type === 'inputFire' || a.type === 'inputNumber') && a.inputId === inputId));
      }
    });
  }
  function addEvent(name = 'Event') {
    const ev = { id: S.newId('ev'), name: uniq((st.doc.events || []).map((e) => e.name), name) };
    update((d) => { d.events = d.events || []; d.events.push(ev); });
    return ev;
  }
  function updateEvent(id, patch) { update((d) => { const e = (d.events || []).find((x) => x.id === id); if (e) Object.assign(e, patch); }); }
  function removeEvent(id) {
    update((d) => {
      d.events = (d.events || []).filter((e) => e.id !== id);
      for (const m of d.stateMachines || []) {
        for (const layer of m.layers || []) for (const o of [layer.entry, layer.any, ...(layer.states || [])]) {
          if (o && o.transitions) for (const t of o.transitions) t.actions = (t.actions || []).filter((a) => !(a.type === 'fireEvent' && a.eventId === id));
          if (o && o.type !== 'exit' && o.actions) o.actions = o.actions.filter((a) => !(a.type === 'fireEvent' && a.eventId === id));
        }
        for (const l of m.listeners || []) l.actions = (l.actions || []).filter((a) => !(a.type === 'fireEvent' && a.eventId === id));
      }
    });
  }
  function addViewModel(name) {
    const vm = S.createViewModel(uniq((st.doc.viewModels || []).map((v) => v.name), name || 'ViewModel'));
    update((d) => {
      d.viewModels = d.viewModels || []; d.viewModels.push(vm);
      if (!d.artboard.viewModelId) { d.artboard.viewModelId = vm.id; d.artboard.viewModelInstanceId = vm.instances[0].id; }
    });
    st.smSel = { kind: 'vm', id: vm.id }; emit('ui');
    return vm;
  }
  function updateViewModel(vmId, patch) {
    update((d) => { const v = (d.viewModels || []).find((x) => x.id === vmId); if (v) Object.assign(v, patch); });
  }
  /** Bind the artboard to a view model (and one of its instances); pass null to unbind. */
  function setArtboardVm(vmId, instanceId) {
    update((d) => {
      const v = (d.viewModels || []).find((x) => x.id === vmId) || null;
      d.artboard.viewModelId = v ? v.id : null;
      d.artboard.viewModelInstanceId = v ? (instanceId || v.defaultInstanceId || v.instances[0]?.id || null) : null;
    });
  }
  function removeViewModel(vmId) {
    update((d) => {
      d.viewModels = (d.viewModels || []).filter((v) => v.id !== vmId);
      if (d.artboard.viewModelId === vmId) { const nx = d.viewModels[0] || null; d.artboard.viewModelId = nx ? nx.id : null; d.artboard.viewModelInstanceId = nx ? nx.instances[0].id : null; }
      const isRef = (b) => b && (b.vmId === vmId);
      for (const m of d.stateMachines || []) {
        for (const layer of m.layers || []) for (const o of [layer.entry, layer.any, layer.exit, ...(layer.states || [])]) {
          if (!o) continue;
          if (o.source && o.source.vmId === vmId) o.source = { kind: 'vm', vmId: null, propertyId: null };
          for (const t of o.transitions || []) t.conditions = (t.conditions || []).filter((c) => !(c.kind === 'vm' && c.vmId === vmId));
          for (const a of o.actions || []) { if (isRef(a)) { a.vmId = null; a.propertyId = null; } }
        }
        for (const l of m.listeners || []) l.actions = (l.actions || []).filter((a) => !isRef(a) || ['alignTarget', 'fireEvent'].includes(a.type));
      }
      for (const j of d.joysticks || []) j.binds = (j.binds || []).filter((b) => !isRef(b));
      forEachBind(d, (holder, b, i) => { if (isRef(b)) holder.binds[i] = null; });
      forEachBind(d, (holder) => { if (Array.isArray(holder.binds)) holder.binds = holder.binds.filter(Boolean); });
    });
  }
  /** Visit every object that can carry `binds` (artboard background, nodes, path paints' sources, stops, joysticks). */
  function forEachBind(doc, fn) {
    if (doc.artboard && Array.isArray(doc.artboard.binds)) fn(doc.artboard, doc.artboard.binds);
    const keys = new Set(doc.artboard.children || []);
    for (const id of Object.keys(doc.nodes || {})) if (doc.nodes[id] && doc.nodes[id].type === 'node') keys.add(id);
    for (const id of keys) {
      const n = doc.nodes[id]; if (!n) continue;
      walk(n);
    }
    for (const j of doc.joysticks || []) if (Array.isArray(j.binds)) fn(j, j.binds);
    function walk(n) {
      if (Array.isArray(n.binds)) fn(n, n.binds);
      // Constraints and a bone's IKConstraint can carry binds too (property keys 172/182/... in RML).
      for (const c of n.constraints || []) if (Array.isArray(c.binds)) fn(c, c.binds);
      if (n.ik && Array.isArray(n.ik.binds)) fn(n.ik, n.ik.binds);
      for (const paint of n.paints || []) {
        if (paint.source) { if (Array.isArray(paint.source.binds)) fn(paint.source, paint.source.binds); for (const stp of paint.source.stops || []) if (Array.isArray(stp.binds)) fn(stp, stp.binds); }
        if (Array.isArray(paint.binds)) fn(paint, paint.binds);
      }
      for (const c of n.children || []) { const ch = doc.nodes[c]; if (ch) walk(ch); }
    }
  }
  function defaultForType(type) {
    return { number: 0, boolean: false, string: '', color: '#ffffffff', trigger: undefined }[type];
  }
  function addVmProperty(vmId, type = 'number') {
    const vm = (st.doc.viewModels || []).find((v) => v.id === vmId); if (!vm) return null;
    const label = { number: 'Number', boolean: 'Boolean', string: 'String', color: 'Color', trigger: 'Trigger' }[type] || 'Property';
    const prop = S.createVmProperty(type, uniq((vm.properties || []).map((p) => p.name), label));
    const dflt = defaultForType(type);
    update((d) => {
      const v = d.viewModels.find((x) => x.id === vmId); v.properties.push(prop);
      for (const inst of v.instances || []) if (inst.values[prop.id] === undefined) inst.values[prop.id] = dflt;
    });
    return prop;
  }
  function updateVmProperty(vmId, propId, patch) { update((d) => { const p = d.viewModels.find((v) => v.id === vmId)?.properties.find((x) => x.id === propId); if (p) Object.assign(p, patch); }); }
  function setVmDefault(vmId, propId, value) { update((d) => { const v = d.viewModels.find((x) => x.id === vmId); const inst = v && v.instances.find((i) => i.id === v.defaultInstanceId); if (inst) inst.values[propId] = value; }); }
  function removeVmProperty(vmId, propId) {
    update((d) => {
      const v = (d.viewModels || []).find((x) => x.id === vmId); if (!v) return;
      v.properties = v.properties.filter((p) => p.id !== propId);
      for (const inst of v.instances || []) delete inst.values[propId];
      for (const m of d.stateMachines || []) {
        for (const layer of m.layers || []) for (const o of [layer.entry, layer.any, layer.exit, ...(layer.states || [])]) {
          if (!o) continue;
          if (o.source && o.source.vmId === vmId && o.source.propertyId === propId) o.source = { kind: 'vm', vmId: null, propertyId: null };
          for (const ba of o.animations || []) if (ba.vmId === vmId && ba.propertyId === propId) { ba.vmId = null; ba.propertyId = null; ba.source = 'mixValue'; }
          for (const t of o.transitions || []) t.conditions = (t.conditions || []).filter((c) => !(c.kind === 'vm' && c.vmId === vmId && c.propertyId === propId));
          for (const a of (o.actions || []).concat(...(o.transitions || []).map((t) => t.actions || []))) if (a.vmId === vmId && a.propertyId === propId) { a.vmId = null; a.propertyId = null; }
        }
        for (const l of m.listeners || []) { if (l.vmId === vmId && l.propertyId === propId) { l.vmId = null; l.propertyId = null; } for (const a of l.actions || []) if (a.vmId === vmId && a.propertyId === propId) { a.vmId = null; a.propertyId = null; } }
      }
      for (const j of d.joysticks || []) j.binds = (j.binds || []).filter((b) => !(b.vmId === vmId && b.propertyId === propId));
      forEachBind(d, (holder, b, i) => { if (b.vmId === vmId && b.propertyId === propId) holder.binds[i] = null; });
      forEachBind(d, (holder) => { if (Array.isArray(holder.binds)) holder.binds = holder.binds.filter(Boolean); });
    });
  }
  function addVmInstance(vmId) {
    const vm = (st.doc.viewModels || []).find((v) => v.id === vmId); if (!vm) return null;
    const inst = { id: S.newId('vi'), name: uniq((vm.instances || []).map((i) => i.name), 'Instance'), exports: true, values: {} };
    for (const p of vm.properties || []) inst.values[p.id] = defaultForType(p.type);
    update((d) => { d.viewModels.find((v) => v.id === vmId).instances.push(inst); });
    return inst;
  }
  function updateVmInstance(vmId, instId, patch) { update((d) => { const i = d.viewModels.find((v) => v.id === vmId)?.instances.find((x) => x.id === instId); if (i) Object.assign(i, patch); }); }
  function removeVmInstance(vmId, instId) {
    const vm = (st.doc.viewModels || []).find((v) => v.id === vmId); if (!vm || vm.instances.length <= 1) return;
    update((d) => { const v = d.viewModels.find((x) => x.id === vmId); v.instances = v.instances.filter((i) => i.id !== instId); if (v.defaultInstanceId === instId) v.defaultInstanceId = v.instances[0].id; });
  }
  function addConverter(type = 'rangeMapper') {
    const names = (st.doc.converters || []).map((c) => c.name);
    const base = { rangeMapper: 'Range Mapper', negate: 'Not', toNumber: 'To Number', toString: 'To String', operationValue: 'Math' }[type] || 'Converter';
    const c = S.createConverter(type, { name: uniq(names, base) });
    update((d) => { d.converters = d.converters || []; d.converters.push(c); });
    st.smSel = { kind: 'converter', id: c.id }; emit('ui');
    return c;
  }
  function updateConverter(id, patch) { update((d) => { const c = (d.converters || []).find((x) => x.id === id); if (c) Object.assign(c, patch); }); }
  function removeConverter(id) {
    update((d) => {
      d.converters = (d.converters || []).filter((c) => c.id !== id);
      const strip = (o) => { if (o && o.converterId === id) delete o.converterId; };
      for (const m of d.stateMachines || []) {
        for (const layer of m.layers || []) for (const o of [layer.entry, layer.any, layer.exit, ...(layer.states || [])]) {
          if (!o) continue;
          strip(o.source); for (const ba of o.animations || []) strip(ba);
          for (const t of o.transitions || []) for (const c of t.conditions || []) strip(c);
        }
        for (const l of m.listeners || []) for (const a of l.actions || []) strip(a);
      }
      for (const j of d.joysticks || []) { strip(j); for (const b of j.binds || []) strip(b); }
      forEachBind(d, (holder) => { for (const b of holder.binds || []) strip(b); });
    });
  }
  function addJoystick() {
    const used = new Set((st.doc.joysticks || []).flatMap((j) => [j.xId, j.yId]));
    const anims = (st.doc.animations || []).filter((a) => !used.has(a.id));
    const j = S.createJoystick({ name: uniq((st.doc.joysticks || []).map((x) => x.name), 'Joystick'), posX: Math.round(st.doc.artboard.width / 2), posY: Math.round(st.doc.artboard.height / 2), width: 200, height: 200, xId: anims[0] ? anims[0].id : null, yId: anims[1] ? anims[1].id : (anims[0] ? anims[0].id : null) });
    update((d) => { d.joysticks = d.joysticks || []; d.joysticks.push(j); });
    st.smSel = { kind: 'joystick', id: j.id }; emit('ui');
    return j;
  }
  function updateJoystick(id, patch) { update((d) => { const j = (d.joysticks || []).find((x) => x.id === id); if (j) Object.assign(j, patch); }); }
  function removeJoystick(id) { update((d) => { d.joysticks = (d.joysticks || []).filter((j) => j.id !== id); }); if (st.smSel && st.smSel.id === id) st.smSel = null; emit('ui'); }
  function addJoystickBind(joystickId, property = 'x') {
    update((d) => {
      const j = (d.joysticks || []).find((x) => x.id === joystickId); if (!j) return;
      const vm = (d.viewModels || []).find((v) => (v.properties || []).some((p) => p.type === 'number')); const p = vm ? vm.properties.find((x) => x.type === 'number') : null;
      j.binds = j.binds || [];
      if (j.binds.some((b) => b.property === property)) return;
      j.binds.push(S.createBind(property, vm ? vm.id : null, p ? p.id : null));
    });
  }
  function updateJoystickBind(joystickId, index, patch) { update((d) => { const b = (d.joysticks || []).find((x) => x.id === joystickId)?.binds?.[index]; if (b) Object.assign(b, patch); }); }
  function removeJoystickBind(joystickId, index) { update((d) => { const j = (d.joysticks || []).find((x) => x.id === joystickId); if (j && j.binds) j.binds.splice(index, 1); }); }

  // --- listeners -------------------------------------------------------------------------------
  function addListener(targetId, type = 'click') {
    const m = smMachine(); if (!m) return null;
    const l = S.createMachineListener(targetId || null, type, { name: uniq((m.listeners || []).map((x) => x.name), type) });
    update((d) => { const mm = d.stateMachines.find((x) => x.id === m.id); mm.listeners = mm.listeners || []; mm.listeners.push(l); });
    st.smSel = { kind: 'listener', id: l.id }; emit('ui');
    return l;
  }
  function updateListener(id, patch) { update((d) => { const f = findListenerIn(d, id); if (f) Object.assign(f.listener, patch); }); }
  function removeListener(id) {
    update((d) => { for (const m of d.stateMachines || []) m.listeners = (m.listeners || []).filter((l) => l.id !== id); });
    if (st.smSel && st.smSel.id === id) st.smSel = null; emit('ui');
  }
  function addListenerAction(listenerId, type = 'vmSet') {
    update((d) => {
      const f = findListenerIn(d, listenerId); if (!f) return;
      const l = f.listener; const vms = d.viewModels || [];
      const findVmProp = (types) => { for (const vm of vms) { const p = (vm.properties || []).find((x) => types.includes(x.type)); if (p) return { vm, p }; } return { vm: null, p: null }; };
      const inputs = f.machine.inputs || []; const findIn = (t) => inputs.find((i) => i.type === t) || null;
      let a;
      switch (type) {
        case 'vmSet': { const { vm, p } = findVmProp(['number', 'boolean', 'string', 'color']); a = { type, vmId: vm ? vm.id : null, propertyId: p ? p.id : null, value: p ? defaultForType(p.type) : 0 }; break; }
        case 'vmToggle': { const { vm, p } = findVmProp(['boolean']); a = { type, vmId: vm ? vm.id : null, propertyId: p ? p.id : null }; break; }
        case 'vmFire': { const { vm, p } = findVmProp(['trigger']); a = { type, vmId: vm ? vm.id : null, propertyId: p ? p.id : null }; break; }
        case 'inputSet': { const i = findIn('bool'); a = { type, inputId: i ? i.id : null, value: 'toggle' }; break; }
        case 'inputNumber': { const i = findIn('number'); a = { type, inputId: i ? i.id : null, value: 0 }; break; }
        case 'inputFire': { const i = findIn('trigger'); a = { type, inputId: i ? i.id : null }; break; }
        case 'alignTarget': { const nid = l.targetId && d.nodes[l.targetId] ? l.targetId : (d.artboard.children || []).find((id) => d.nodes[id] && d.nodes[id].type === 'shape') || null; a = { type, targetId: nid, preserveOffset: true }; break; }
        case 'fireEvent': {
          d.events = d.events || []; if (!d.events.length) d.events.push({ id: S.newId('ev'), name: 'Event' });
          a = { type, eventId: d.events[0].id }; break;
        }
        default: a = { type };
      }
      l.actions = l.actions || []; l.actions.push(a);
    });
  }
  function updateListenerAction(listenerId, index, patch) { update((d) => { const a = findListenerIn(d, listenerId)?.listener?.actions?.[index]; if (a) Object.assign(a, patch); }); }
  /** Replace an action wholesale (used when its type changes, so stale fields do not linger). */
  function setListenerAction(listenerId, index, action) {
    update((d) => { const l = findListenerIn(d, listenerId)?.listener; if (l && l.actions && index >= 0 && index < l.actions.length) l.actions[index] = action; });
  }
  function removeListenerAction(listenerId, index) { update((d) => { const l = findListenerIn(d, listenerId)?.listener; if (l && l.actions) l.actions.splice(index, 1); }); }

  // --- data bindings on scene objects ----------------------------------------------------------
  function nodeBinds(nodeId) { const n = st.doc.nodes[nodeId]; return (n && n.binds) || []; }
  function addNodeBind(nodeId, property = 'x') {
    const typeFor = { colorValue: 'color', visible: 'boolean', fillRule: 'number' };
    update((d) => {
      const n = d.nodes[nodeId]; if (!n) return;
      const want = typeFor[property] || 'number';
      let vm = (d.viewModels || []).find((v) => (v.properties || []).some((p) => p.type === want));
      let p = vm ? vm.properties.find((x) => x.type === want) : null;
      if (!p) {
        vm = S.createViewModel(uniq((d.viewModels || []).map((v) => v.name), 'ViewModel'));
        p = S.createVmProperty(want, uniq([], want === 'boolean' ? 'Boolean' : want === 'color' ? 'Color' : 'Number'));
        vm.properties.push(p); const dflt = defaultForType(want);
        for (const inst of vm.instances) inst.values[p.id] = dflt;
        d.viewModels = d.viewModels || []; d.viewModels.push(vm);
        if (!d.artboard.viewModelId) { d.artboard.viewModelId = vm.id; d.artboard.viewModelInstanceId = vm.instances[0].id; }
      }
      if ((n.binds || []).some((b) => b.property === property)) return;
      n.binds = n.binds || []; n.binds.push(S.createBind(property, vm.id, p.id));
    });
  }
  function updateNodeBind(nodeId, index, patch) { update((d) => { const b = d.nodes[nodeId]?.binds?.[index]; if (b) Object.assign(b, patch); }); }
  function removeNodeBind(nodeId, index) { update((d) => { const n = d.nodes[nodeId]; if (n && n.binds) n.binds.splice(index, 1); }); }

  // --- data binding on the artboard background fill ---------------------------------------------
  // doc.artboard.binds: [{ property: 'fill' | 'colorValue', vmId, propertyId, converterId? }]. The runtime
  // reports the bound colour under ARTBOARD_FILL_ID (getOverrides), and the stage, the preview and the RML
  // exporter draw/emit it over the authored doc.artboard.fill. The bind editor only offers view model
  // colour properties; it reuses an existing colour property or creates a view model with one.
  function addArtboardBind() {
    update((d) => {
      let vm = (d.viewModels || []).find((v) => (v.properties || []).some((p) => p.type === 'color'));
      let p = vm ? vm.properties.find((x) => x.type === 'color') : null;
      if (!p) {
        vm = S.createViewModel(uniq((d.viewModels || []).map((v) => v.name), 'ViewModel'));
        p = S.createVmProperty('color', uniq([], 'Color'));
        vm.properties.push(p);
        for (const inst of vm.instances) inst.values[p.id] = defaultForType('color');
        d.viewModels = d.viewModels || []; d.viewModels.push(vm);
        if (!d.artboard.viewModelId) { d.artboard.viewModelId = vm.id; d.artboard.viewModelInstanceId = vm.instances[0].id; }
      }
      d.artboard.binds = d.artboard.binds || [];
      if (d.artboard.binds.some((b) => b.property === 'fill')) return;
      d.artboard.binds.push(S.createBind('fill', vm.id, p.id));
    });
  }
  function updateArtboardBind(index, patch) { update((d) => { const b = d.artboard?.binds?.[index]; if (b) Object.assign(b, patch); }); }
  function removeArtboardBind(index) { update((d) => { if (d.artboard?.binds) d.artboard.binds.splice(index, 1); }); }

  // --- data binding on constraints and IK constraints -------------------------------------------
  // holder.binds = [{ property, vmId, propertyId, converterId? }] on node.constraints[i] or bone.ik.
  // Bindable properties: S.constraintBindProps(c, isIk) (CLI schema B-flags; probed strength 172 / copyFactor 182).
  // At runtime the bind lands in overrides[constraint.id] (statemachine bindOverrides) and constraints.js's
  // propReader / rig.js's getIk resolve it like a keyed or authored value. The add action reuses an existing
  // view model property of the right type or creates a view model + property (same pattern as addNodeBind).
  function bindHolder(d, holderId) {
    for (const n of Object.values(d.nodes || {})) {
      if (!n) continue;
      const c = (n.constraints || []).find((x) => x.id === holderId);
      if (c) return { holder: c, isIk: false };
      if (n.ik && n.ik.id === holderId) return { holder: n.ik, isIk: true };
    }
    return null;
  }
  function constraintBinds(holderId) { const r = bindHolder(st.doc, holderId); return (r && r.holder.binds) || []; }
  function addConstraintBind(holderId, property) {
    update((d) => {
      const r = bindHolder(d, holderId); if (!r) return;
      const defs = S.constraintBindProps(r.holder, r.isIk);
      const def = defs.find((x) => x.prop === property) || defs[0];
      if (!def) return;
      const want = def.type;
      let vm = (d.viewModels || []).find((v) => (v.properties || []).some((p) => p.type === want));
      let p = vm ? vm.properties.find((x) => x.type === want) : null;
      if (!p) {
        vm = S.createViewModel(uniq((d.viewModels || []).map((v) => v.name), 'ViewModel'));
        p = S.createVmProperty(want, uniq([], want === 'boolean' ? 'Boolean' : 'Number'));
        vm.properties.push(p);
        for (const inst of vm.instances) inst.values[p.id] = defaultForType(want);
        d.viewModels = d.viewModels || []; d.viewModels.push(vm);
        if (!d.artboard.viewModelId) { d.artboard.viewModelId = vm.id; d.artboard.viewModelInstanceId = vm.instances[0].id; }
      }
      r.holder.binds = r.holder.binds || [];
      if (r.holder.binds.some((b) => b.property === def.prop)) return;
      r.holder.binds.push(S.createBind(def.prop, vm.id, p.id));
    });
  }
  function updateConstraintBind(holderId, index, patch) {
    update((d) => { const r = bindHolder(d, holderId); const b = r && (r.holder.binds || [])[index]; if (b) Object.assign(b, patch); });
  }
  function removeConstraintBind(holderId, index) {
    update((d) => { const r = bindHolder(d, holderId); if (r && r.holder.binds) r.holder.binds.splice(index, 1); });
  }

  /** Delete the selected state-machine item (Delete key in State mode). */
  function smDeleteSelected() {
    const sel = st.smSel; if (!sel) return;
    if (sel.kind === 'state') removeState(sel.id);
    else if (sel.kind === 'transition') removeTransition(sel.id);
    else if (sel.kind === 'listener') removeListener(sel.id);
  }
  /** Reset the preview runtime when a different document is loaded. */
  function resetSmState() {
    st.smSel = null; st.smConnect = null; st.smPlaying = false; st.smRuntime = null; st.smRuntimeStale = false;
    st.smMachineId = null; st.smLayerId = null; st.smVmInstance = {};
  }

  // --- M5: Motion Agent ---------------------------------------------------------------------
  /**
   * Write an agent plan (see scene/agent.js) into an animation as ONE undo step.
   *   o.mode: 'new' (default) creates a new animation named plan.animationName (made unique);
   *           'current' writes into the active animation (or the first) and replaces tracks the plan redefines.
   * The animation's duration, fps and loop are taken from the plan. Keys are stored sorted by frame.
   * Returns { animId, created } or null when the plan has no tracks.
   */
  function agentApply(plan, o = {}) {
    if (!plan || !Array.isArray(plan.tracks) || !plan.tracks.length) return null;
    const mode = o.mode || 'new';
    let animId = null; let created = false;
    update((d) => {
      let a = mode === 'current' ? (d.animations.find((x) => x.id === st.animId) || d.animations[0]) : null;
      if (!a) {
        const nm = uniq(d.animations.map((x) => x.name), plan.animationName || 'Motion');
        a = S.createAnimation(nm, plan.fps || 60, { loop: plan.loop || 'loop' });
        a.name = nm; a.duration = plan.duration; a.fps = plan.fps || 60; a.loop = plan.loop || 'loop';
        a.tracks = [];
        d.animations.push(a); created = true;
      } else {
        a.duration = plan.duration; a.fps = plan.fps || 60; a.loop = plan.loop || 'loop';
      }
      const keyOf = (t) => `${t.objectId}\u0000${t.property}`;
      const incoming = new Map(plan.tracks.map((t) => [keyOf(t), t]));
      a.tracks = (a.tracks || []).filter((t) => !incoming.has(keyOf(t)));
      for (const t of plan.tracks) {
        const keys = [...t.keyframes].sort((x, y) => x.frame - y.frame).map((k) => ({ ...k, ...(k.ease ? { ease: { ...k.ease } } : {}) }));
        a.tracks.push({ objectId: t.objectId, property: t.property, keyframes: keys });
      }
      animId = a.id;
    });
    set({ animId, frame: 0, playing: false, mode: 'animate', keySel: null, focusTrack: null, status: plan.summary || 'Motion applied' });
    return { animId, created };
  }

  // --- documents ----------------------------------------------------------------------------
  let docVersion = 0; // bumped only when a whole new document is loaded (not on undo/redo)
  function replaceDoc(next, keepName = true) {
    begin();
    docVersion += 1;
    doc = next; st.doc = next;
    st.sel = []; st.nodeEdit = false; st.editShapeId = null; st.vertSel = null; st.keySel = null; st.draft = null;
    st.animId = next.animations[0]?.id || null; st.frame = 0; st.playing = false;
    resetSmState();
    void keepName;
    autosave(); emit('doc');
  }
  function newDoc() { replaceDoc(starterDoc()); set({ mode: 'design', tool: 'select' }); }

  return {
    get state() { return st; }, get docVersion() { return docVersion; }, subscribe, getSnapshot,
    set, begin, mutate, update, undo, redo,
    anim, selNodes, primary, select, selectAll,
    addShape, addShapeSelected, addText, addGroup, addBone, addImage, uniqueName,
    selectedBones, addChildBone, bindSkinSelected, unbindSkinSelected, setIK,
    constraintTargetOk, addConstraint, updateConstraint, removeConstraint,
    deleteSelected, duplicateSelected, reorderSelected, reparent, ungroupSelected, rename, toggleFlag, setArtboard,
    isAnimated, animatedValue, getProp, isKeyAt, setProp, toggleKey, keyTransformSelected, selectKey, setKeyInterp, moveSelectedKey, deleteSelectedKey, removeTrack,
    addAnimation, removeAnimation, setAnimField, selectAnimation,
    agentApply,
    seek, play, pause, togglePlay, advance,
    replaceDoc, newDoc,
    // M3: state machines, preview runtime, inputs, events, view models, converters, joysticks, listeners, binds
    smMachine, smLayer, findTransitionIn, findStateIn, findListenerIn, forEachBind,
    setMode, smPlay, smPause, smTogglePlay, smReset, smRestart, smAdvance, smOverrides, smPointer, smLiveState,
    smVmSet, smVmFire, smSetVmInstance, smInput, smFireInput,
    addStateMachine, removeStateMachine, setDefaultMachine, updateMachine, selectMachine,
    addLayer, removeLayer, updateLayer, selectLayer, setSmSel, addState, updateState, removeState, smMoveState,
    addTransition, smStartConnect, smCancelConnect, updateTransition, removeTransition,
    addCondition, updateCondition, removeCondition, addOwnerAction, updateOwnerAction, removeOwnerAction,
    addInput, updateInput, removeInput, addEvent, updateEvent, removeEvent,
    addViewModel, removeViewModel, updateViewModel, setArtboardVm, addVmProperty, updateVmProperty, setVmDefault, removeVmProperty,
    addVmInstance, updateVmInstance, removeVmInstance,
    addConverter, updateConverter, removeConverter,
    addJoystick, updateJoystick, removeJoystick, addJoystickBind, updateJoystickBind, removeJoystickBind,
    addListener, updateListener, removeListener, addListenerAction, updateListenerAction, setListenerAction, removeListenerAction,
    nodeBinds, addNodeBind, updateNodeBind, removeNodeBind,
    constraintBinds, addConstraintBind, updateConstraintBind, removeConstraintBind,
    addArtboardBind, updateArtboardBind, removeArtboardBind, smDeleteSelected,
  };
}

function defaultName(kind) {
  return { rect: 'Rectangle', ellipse: 'Ellipse', triangle: 'Triangle', polygon: 'Polygon', star: 'Star', points: 'Path' }[kind] || 'Shape';
}

/** Flatten the tree for the Hierarchy panel: front-to-back order with depth. */
export function flattenTree(doc) {
  const out = [];
  const visit = (id, depth) => {
    const n = doc.nodes[id]; if (!n) return;
    out.push({ id, depth });
    for (const c of n.children || []) visit(c, depth + 1);
  };
  for (const id of doc.artboard.children) visit(id, 0);
  return out;
}

/** World-space bounds helper used by the stage controls (artboard coordinates). */
export function selWorldBounds(doc, ids, rc) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const id of ids) {
    const b = S.worldBounds(doc, id, rc); if (!b) continue;
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  if (!Number.isFinite(x0)) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
