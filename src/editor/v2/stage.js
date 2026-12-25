// Stage controller: owns the canvas (createStageView), all pointer/keyboard gestures on it, overlay
// chrome that sits above the core renderer (extra transform handles, marquee, pen draft, node-edit
// hit data) and the playback rAF loop. Imperative; talks to the store only.
import { createStageView } from '../scene-view.js';
import * as S from '../scene/index.js';

const HIT_PX = 9;
const TOOL_KEYS = { v: 'select', p: 'pen', r: 'rect', o: 'ellipse', t: 'text', s: 'star', g: 'polygon', l: 'triangle', b: 'bone', h: 'hand' };
const SHAPE_TOOLS = new Set(['rect', 'ellipse', 'triangle', 'polygon', 'star']);
const CORNERS = { nw: [0, 0], ne: [1, 0], se: [1, 1], sw: [0, 1] };
const EDGES = { n: [0.5, 0], e: [1, 0.5], s: [0.5, 1], w: [0, 0.5] };

export function createStageController(canvas, store, hooks = {}) {
  const view = createStageView(canvas, { doc: store.state.doc });
  let drag = null;
  let spaceDown = false;
  let stateHover = null;    // state-mode preview: node under the pointer
  let stateDown = false;    // state-mode preview: a press is in progress (pointer capture)
  let lastBox = null;       // world-space bounds of the primary selection (artboard coords)
  let vertexHandles = [];   // node-edit handles in artboard space: { vi, kind: 'v'|'in'|'out', x, y }
  let lastLinks = [];       // constraint / IK target links of the selection (artboard space), see constraintLinks()
  let hoverCursor = 'default';
  let rafId = 0; let lastT = 0; let lastFrame = -1; let lastAnimKey = '';
  let disposed = false;

  const st = () => store.state;

  // -------------------------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------------------------
  function currentAnimForRender() {
    const s = st(); const a = store.anim();
    return a && (s.mode === 'animate' || s.playing) ? a : null;
  }

  function draw() {
    if (disposed) return;
    const s = st();
    view.setDocument(s.doc);
    const a = currentAnimForRender();
    const inState = s.mode === 'state';
    // State mode: the canvas shows the live state-machine preview (runtime pose overrides) with no
    // design chrome; the pointer drives the machine's listeners instead of the selection tools.
    let overrides = null;
    if (inState) { try { overrides = store.smOverrides(); } catch (e) { console.error('state preview failed', e); } }
    let rc = null;
    try {
      rc = view.render({
        animationId: a ? a.id : undefined, frame: a ? s.frame : 0,
        overrides: overrides || undefined,
        selectedId: inState ? null : (s.nodeEdit ? s.editShapeId : (s.sel.length === 1 ? s.sel[0] : (s.sel[0] || null))),
        mode: s.nodeEdit ? 'node' : 'design',
        showOverlays: !inState, drawBones: inState ? false : (s.showBones && s.tool !== 'hand'),
        title: s.doc.name || 'Artboard', active: true,
        gradientHandles: !inState && s.tool === 'select' && !s.nodeEdit && s.sel.length === 1,
        nodeTargets: (!inState && !s.nodeEdit && s.sel.length > 1) ? s.sel : null,
      });
    } catch (e) { console.error('stage render failed', e); }
    if (hooks.onZoom) hooks.onZoom(view.getView().zoom);
    if (inState) { lastBox = null; vertexHandles = []; lastLinks = []; if (hooks.onSelectionBox) hooks.onSelectionBox(null); return; }

    // recompute handle lists
    lastBox = null; vertexHandles = [];
    lastLinks = constraintLinks(s, rc);
    const prim = s.sel.length === 1 ? s.doc.nodes[s.sel[0]] : null;
    if (prim && rc) {
      if (s.nodeEdit && prim.type === 'shape') {
        vertexHandles = nodeEditHandles(prim, rc);
      } else if (!['bone'].includes(prim.type) && prim.type !== 'clip') {
        const b = S.worldBounds(s.doc, prim.id, rc);
        if (b && b.w + b.h > 0) lastBox = { x: b.x, y: b.y, w: b.w, h: b.h };
        if (prim.type === 'node' && s.sel.length === 1) lastBox = null;
      }
    }
    drawOverlayChrome(s);
    if (hooks.onSelectionBox) hooks.onSelectionBox(lastBox);
  }

  function cssTransform() {
    const dpr = Math.min(3, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
    view.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return dpr;
  }
  /**
   * Node-edit handles. Unskinned points paths are read straight from the authored vertices (so `vi`
   * is the real vertex index and rounded straight vertices keep their handle at the corner); a
   * rounded corner expands into extra contour points, which the old contour-based scan indexed wrongly.
   * Skinned paths follow their bone-deformed geometry instead.
   */
  function nodeEditHandles(shape, rc) {
    const out = [];
    const wm = rc.worldMatrix(shape.id);
    let anySkinned = false;
    for (const path of shape.paths || []) {
      const verts = path.vertices || [];
      if (!verts.length) continue;
      if (path.skin && path.skin.tendons && path.skin.tendons.length) { anySkinned = true; continue; }
      const ox = path.x ?? 0; const oy = path.y ?? 0;
      for (let vi = 0; vi < verts.length; vi += 1) {
        const v = verts[vi];
        const lx = (v.x ?? 0) + ox; const ly = (v.y ?? 0) + oy;
        const vw = S.matApply(wm, lx, ly);
        out.push({ vi, kind: 'v', x: vw.x, y: vw.y });
        const t = v.type || 'straight';
        const hp = (a, d) => { const q = S.matApply(wm, lx + Math.cos(a) * d, ly + Math.sin(a) * d); return { x: q.x, y: q.y }; };
        if (t === 'mirrored') {
          const a = v.rotation ?? 0; const d = v.distance ?? 0;
          if (d > 1e-6) { out.push({ vi, kind: 'in', ...hp(a + Math.PI, d) }); out.push({ vi, kind: 'out', ...hp(a, d) }); }
        } else if (t === 'asymmetric') {
          const a = v.rotation ?? 0;
          if ((v.inDistance ?? 0) > 1e-6) out.push({ vi, kind: 'in', ...hp(a + Math.PI, v.inDistance) });
          if ((v.outDistance ?? 0) > 1e-6) out.push({ vi, kind: 'out', ...hp(a, v.outDistance) });
        } else if (t === 'detached') {
          if ((v.inDistance ?? 0) > 1e-6) out.push({ vi, kind: 'in', ...hp(v.inRotation ?? 0, v.inDistance) });
          if ((v.outDistance ?? 0) > 1e-6) out.push({ vi, kind: 'out', ...hp(v.outRotation ?? 0, v.outDistance) });
        }
      }
    }
    if (anySkinned) {
      for (const c of S.shapeSkinnedWorldContours(shape, rc)) {
        c.verts.forEach((v, vi) => {
          out.push({ vi, kind: 'v', x: v.x, y: v.y });
          if (v.ix != null || v.iy != null) out.push({ vi, kind: 'in', x: v.ix ?? v.x, y: v.iy ?? v.y });
          if (v.ox != null || v.oy != null) out.push({ vi, kind: 'out', x: v.ox ?? v.x, y: v.oy ?? v.y });
        });
      }
    }
    return out;
  }

  function handlePoints() {
    if (!lastBox) return [];
    const z = view.getView().zoom; const b = lastBox; const out = [];
    for (const k of Object.keys(CORNERS)) out.push({ id: k, x: b.x + CORNERS[k][0] * b.w, y: b.y + CORNERS[k][1] * b.h });
    for (const k of Object.keys(EDGES)) out.push({ id: k, x: b.x + EDGES[k][0] * b.w, y: b.y + EDGES[k][1] * b.h });
    out.push({ id: 'rotate', x: b.x + b.w / 2, y: b.y - 26 / z });
    return out;
  }

  /**
   * Constraint / IK target links for the selected layer(s), in artboard space:
   *   { fromId, targetId, targetName, kind, name, fx, fy, tx, ty }
   * One link per constraint (and per bone IK) that has a live target: `from` is the constrained node's world
   * origin, `target` the target node's world origin (both from the constrained render context, so a target that
   * is itself constrained lines up with where it is drawn). Hidden targets are dead constraints (no-op) -> no link.
   */
  function constraintLinks(s, rc) {
    const out = [];
    if (!rc || !s.sel.length || s.tool !== 'select' || s.nodeEdit || s.mode === 'state') return out;
    for (const id of s.sel) {
      const n = s.doc.nodes[id];
      if (!n) continue;
      const fm = rc.worldMatrix(id);
      if (!fm) continue;
      const add = (c, kind) => {
        if (!c || !c.targetId) return;
        const t = s.doc.nodes[c.targetId];
        if (!t || t.visible === false || t.id === id) return;
        const tm = rc.worldMatrix(t.id);
        if (!tm) return;
        out.push({ fromId: id, targetId: t.id, targetName: t.name || t.type, kind, name: c.name || null, fx: fm[4], fy: fm[5], tx: tm[4], ty: tm[5] });
      };
      for (const c of n.constraints || []) add(c, c.type === 'followPath' ? 'followPath' : (c.type || 'constraint'));
      if (n.ik) add(n.ik, 'ik');
    }
    return out;
  }

  /** Unique targets of `lastLinks`: { targetId, targetName, x, y, names:[...], ik } (artboard space). */
  function linkMarkers(links = lastLinks) {
    const by = new Map();
    for (const l of links) {
      let m = by.get(l.targetId);
      if (!m) { m = { targetId: l.targetId, targetName: l.targetName, x: l.tx, y: l.ty, names: [], ik: false }; by.set(l.targetId, m); }
      const nm = l.kind === 'ik' ? 'IK' : (l.name || l.kind);
      if (!m.names.includes(nm)) m.names.push(nm);
      if (l.kind === 'ik') m.ik = true;
    }
    return [...by.values()];
  }

  /** Target marker under an artboard point (screen-space hit radius, like the transform handles). */
  function linkMarkerAt(a) {
    const r = 12 / view.getView().zoom;
    let best = null; let bd = r;
    for (const m of linkMarkers()) {
      const d = Math.hypot(a.x - m.x, a.y - m.y);
      if (d <= bd) { bd = d; best = m; }
    }
    return best;
  }

  function drawOverlayChrome(s) {
    const ctx = view.ctx;
    cssTransform();
    // draw in CSS px screen space: artboard -> screen
    const sx = (x) => view.toScreen(x, 0).x; const sy = (y) => view.toScreen(0, y).y;

    // constraint / IK target links of the selected layer: dashed connector -> ring + crosshair on the target +
    // a label pill naming the constraint(s) and the target. Clicking a ring jumps the selection to the target.
    if (lastLinks.length) {
      const markers = linkMarkers();
      ctx.save();
      ctx.lineCap = 'round';
      for (const l of lastLinks) {
        const col = l.kind === 'ik' ? '#ffb648' : '#b18cff';
        const x0 = sx(l.fx); const y0 = sy(l.fy); const x1 = sx(l.tx); const y1 = sy(l.ty);
        ctx.save();
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1.4; ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(x0, y0, 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      for (const m of markers) {
        const col = m.ik && m.names.length === 1 ? '#ffb648' : '#b18cff';
        const x1 = sx(m.x); const y1 = sy(m.y);
        ctx.save();
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(x1, y1, 7, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x1 - 11, y1); ctx.lineTo(x1 + 11, y1);
        ctx.moveTo(x1, y1 - 11); ctx.lineTo(x1, y1 + 11);
        ctx.stroke();
        // label pill above-right of the ring; the pill background is opaque enough to read on any artboard
        const label = `${m.names.join(' + ')} \u2192 ${m.targetName}`;
        ctx.font = '600 11px Inter, "Segoe UI", sans-serif';
        ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        const tw = ctx.measureText(label).width;
        const lx = x1 + 12; const ly = y1 - 25;
        ctx.fillStyle = 'rgba(24,24,28,0.9)';
        ctx.beginPath(); ctx.roundRect(lx, ly, tw + 12, 18, 4); ctx.fill();
        ctx.fillStyle = col; ctx.fillText(label, lx + 6, ly + 9.5);
        ctx.restore();
      }
      ctx.restore();
    }

    // transform handles (single selection, select tool, not node edit, not bone)
    if (lastBox && s.tool === 'select' && !s.nodeEdit) {
      const hp = handlePoints();
      ctx.save();
      // rotate stem
      const top = hp.find((h) => h.id === 'n'); const rot = hp.find((h) => h.id === 'rotate');
      ctx.strokeStyle = '#4c9aff'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(sx(top.x), sy(top.y)); ctx.lineTo(sx(rot.x), sy(rot.y)); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      for (const h of hp) {
        if (h.id === 'rotate') { ctx.beginPath(); ctx.arc(sx(h.x), sy(h.y), 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
        else if (h.id.length === 2) {
          // edge handles: small pills
          const horiz = h.id === 'n' || h.id === 's';
          ctx.beginPath();
          if (horiz) ctx.roundRect(sx(h.x) - 6, sy(h.y) - 2.5, 12, 5, 2.5); else ctx.roundRect(sx(h.x) - 2.5, sy(h.y) - 6, 5, 12, 2.5);
          ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = '#2f6fd0'; ctx.lineWidth = 1.2; ctx.stroke();
        }
      }
      ctx.restore();
    }

    // node-edit handles (bezier handles, drawn here as bigger dots)
    if (s.nodeEdit && vertexHandles.length) {
      ctx.save();
      const vs = s.vertSel && s.vertSel.shapeId === s.editShapeId ? s.vertSel : null;
      if (vs) {
        const hv = vertexHandles.find((h) => h.kind === 'v' && h.vi === vs.vi);
        if (hv) {
          ctx.beginPath(); ctx.arc(sx(hv.x), sy(hv.y), 7.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,182,72,0.28)'; ctx.fill(); ctx.strokeStyle = '#ffb648'; ctx.lineWidth = 1.6; ctx.stroke();
        }
      }
      for (const h of vertexHandles) {
        if (h.kind === 'v') continue;
        ctx.beginPath(); ctx.arc(sx(h.x), sy(h.y), 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#6ea8ff'; ctx.fill(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2; ctx.stroke();
      }
      ctx.restore();
    }

    // marquee
    if (drag && drag.type === 'marquee') {
      const x0 = Math.min(sx(drag.a0.x), sx(drag.a1.x)); const y0 = Math.min(sy(drag.a0.y), sy(drag.a1.y));
      const w = Math.abs(sx(drag.a1.x) - sx(drag.a0.x)); const h = Math.abs(sy(drag.a1.y) - sy(drag.a0.y));
      ctx.save();
      ctx.fillStyle = 'rgba(76,154,255,0.10)'; ctx.strokeStyle = '#4c9aff'; ctx.lineWidth = 1;
      ctx.fillRect(x0, y0, w, h); ctx.strokeRect(x0 + 0.5, y0 + 0.5, w, h);
      ctx.restore();
    }

    // pen draft
    if (s.draft) drawDraft(ctx, s.draft, sx, sy);
  }

  function drawDraft(ctx, draft, sx, sy) {
    const vs = draft.vertices || [];
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const trace = (withCursor) => {
      ctx.beginPath();
      if (!vs.length) return;
      ctx.moveTo(sx(vs[0].x), sy(vs[0].y));
      const n = vs.length;
      const segs = withCursor ? n : n - 1;
      for (let i = 0; i < segs; i += 1) {
        const a = vs[i];
        let b = vs[(i + 1) % n];
        if (i === n - 1) b = draft.cursor || a;
        const out = handleXY(a, 'out');
        const inn = i === n - 1 && withCursor ? null : handleXY(b, 'in');
        if (out || inn) ctx.bezierCurveTo(sx(out ? out.x : a.x), sy(out ? out.y : a.y), sx(inn ? inn.x : b.x), sy(inn ? inn.y : b.y), sx(b.x), sy(b.y));
        else ctx.lineTo(sx(b.x), sy(b.y));
      }
    };
    trace(!!draft.cursor);
    ctx.strokeStyle = '#4c9aff'; ctx.lineWidth = 2; ctx.stroke();
    // closing hint
    if (vs.length >= 2 && draft.cursor && Math.hypot(draft.cursor.x - vs[0].x, draft.cursor.y - vs[0].y) < 10 / view.getView().zoom) {
      ctx.beginPath(); ctx.arc(sx(vs[0].x), sy(vs[0].y), 7, 0, Math.PI * 2); ctx.strokeStyle = '#4c9aff'; ctx.lineWidth = 2; ctx.stroke();
    }
    for (let i = 0; i < vs.length; i += 1) {
      const v = vs[i];
      const out = handleXY(v, 'out'); const inn = handleXY(v, 'in');
      ctx.strokeStyle = '#6ea8ff'; ctx.lineWidth = 1;
      for (const h of [out, inn]) {
        if (!h) continue;
        ctx.beginPath(); ctx.moveTo(sx(v.x), sy(v.y)); ctx.lineTo(sx(h.x), sy(h.y)); ctx.stroke();
        ctx.beginPath(); ctx.arc(sx(h.x), sy(h.y), 3.5, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
      }
      ctx.beginPath(); ctx.rect(sx(v.x) - 4, sy(v.y) - 4, 8, 8); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = '#2f6fd0'; ctx.lineWidth = 1.2; ctx.stroke();
    }
    ctx.restore();
  }

  function handleXY(v, which) {
    const t = v.type || 'straight';
    if (t === 'mirrored') {
      const d = v.distance ?? 0; const a = v.rotation ?? 0;
      return which === 'out' ? { x: v.x + Math.cos(a) * d, y: v.y + Math.sin(a) * d } : { x: v.x - Math.cos(a) * d, y: v.y - Math.sin(a) * d };
    }
    if (t === 'asymmetric') {
      const a = v.rotation ?? 0;
      return which === 'out' ? { x: v.x + Math.cos(a) * (v.outDistance ?? 0), y: v.y + Math.sin(a) * (v.outDistance ?? 0) } : { x: v.x - Math.cos(a) * (v.inDistance ?? 0), y: v.y - Math.sin(a) * (v.inDistance ?? 0) };
    }
    if (t === 'detached') {
      const a = which === 'out' ? (v.outRotation ?? 0) : (v.inRotation ?? 0); const d = which === 'out' ? (v.outDistance ?? 0) : (v.inDistance ?? 0);
      return { x: v.x + Math.cos(a) * d, y: v.y + Math.sin(a) * d };
    }
    return null;
  }

  // -------------------------------------------------------------------------------------------
  // Geometry helpers for gestures
  // -------------------------------------------------------------------------------------------
  function screenOf(ev) { const r = canvas.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }
  function artOf(ev) { const p = screenOf(ev); return view.toArtboard(p.x, p.y); }
  function parentWorld(doc, node) { return node && node.parent ? view.rc.worldMatrix(node.parent) : [1, 0, 0, 1, 0, 0]; }
  function parentInv(doc, node) { const n = doc.nodes[node.id]; const pm = parentWorld(doc, n); return S.matInvert(pm); }
  function vecThrough(inv, from, to) { const a = S.matApply(inv, from.x, from.y); const b = S.matApply(inv, to.x, to.y); return { x: b.x - a.x, y: b.y - a.y }; }

  function locked(id) { const n = st().doc.nodes[id]; return !n || n.locked; }

  /**
   * Live-set node props during a gesture. Same rule as store.setProp: in animate mode a property that is
   * animated gets a key at the playhead and its rest value is left alone; everything else is written.
   */
  function liveSet(changes) { // changes: { id: {prop: value, ...}, ... }
    store.mutate((d) => {
      const a = store.anim(); const animate = st().mode === 'animate' && a;
      for (const id of Object.keys(changes)) {
        const n = d.nodes[id]; if (!n) continue;
        for (const prop of Object.keys(changes[id])) {
          if (animate && S.findTrack(a, id, prop)) { S.upsertKeyframe(a, id, prop, st().frame, changes[id][prop]); continue; }
          n[prop] = changes[id][prop];
        }
      }
    });
  }

  // -------------------------------------------------------------------------------------------
  // Pointer gestures
  // -------------------------------------------------------------------------------------------
  function handleAt(a) {
    const z = view.getView().zoom; const r = HIT_PX / z;
    for (const h of handlePoints()) if (Math.hypot(a.x - h.x, a.y - h.y) <= r + (h.id === 'rotate' ? 2 / z : 0)) return h;
    return null;
  }
  function vertexHandleAt(s, a) {
    const z = view.getView().zoom; const r = (HIT_PX - 1) / z;
    let best = null; let bd = r;
    for (const h of vertexHandles) { const d = Math.hypot(a.x - h.x, a.y - h.y); if (d <= bd) { bd = d; best = h; } }
    return best;
  }

  canvas.addEventListener('pointerdown', (ev) => {
    focusCanvas();
    if (disposed) return;
    const s = st(); const a = artOf(ev);
    const pan = ev.button === 1 || s.tool === 'hand' || spaceDown;
    if (pan) {
      drag = { type: 'pan', sx: ev.clientX, sy: ev.clientY, vx: view.getView().x, vy: view.getView().y };
      canvas.setPointerCapture(ev.pointerId); ev.preventDefault(); return;
    }
    if (ev.button !== 0) return;
    canvas.setPointerCapture(ev.pointerId);

    // --- state machine preview: the pointer drives the machine's listeners (hover, click, drag, align) ---
    if (s.mode === 'state') {
      stateHover = stateHit(a);
      stateDown = true;
      store.smPointer('down', { nodeId: stateHover, x: a.x, y: a.y });
      return;
    }

    // --- node edit mode ---
    if (s.nodeEdit && s.editShapeId) {
      const hitH = vertexHandleAt(s, a);
      const shape = s.doc.nodes[s.editShapeId];
      if (hitH && shape) { startVertexDrag(shape, hitH, a); return; }
      const other = view.hit(a.x, a.y);
      if (other && other !== s.editShapeId) { store.select(other); return; }
      return;
    }

    // --- tools that create content ---
    if (s.tool === 'pen') { penDown(a); return; }
    if (s.tool === 'text') { store.addText(a.x, a.y, 'Text'); return; }
    if (s.tool === 'bone') { drag = { type: 'bone', a0: a, a1: a }; draw(); return; }
    if (SHAPE_TOOLS.has(s.tool)) { startShapeDrag(a, s.tool); return; }

    // --- select tool ---
    if (s.tool === 'select') {
      // constraint / IK target marker of the current selection (takes priority over whatever is painted at the
      // same spot, so a covered target can still be picked): select the target and let the same press drag it
      // (a plain click without movement just selects it; a drag moves the target and re-solves the constraint)
      const lm = linkMarkerAt(a);
      if (lm && lm.targetId !== s.sel[0]) {
        store.select(lm.targetId);
        if (!ev.shiftKey) startMoveDrag(a, ev.shiftKey);
        return;
      }
      const h = handleAt(a);
      if (h) { startTransformDrag(h, a); return; }
      const id = view.hit(a.x, a.y, { drawBones: s.showBones !== false });
      if (id) {
        const wasSelected = s.sel.includes(id);
        if (ev.shiftKey) { store.select(id, true); if (!st().sel.includes(id)) return; }
        else if (!wasSelected) store.select(id);
        // Clicking one layer of a multi-selection without dragging collapses the selection to it (on release).
        const collapseId = !ev.shiftKey && wasSelected && s.sel.length > 1 ? id : null;
        startMoveDrag(a, ev.shiftKey, collapseId);
        return;
      }
      if (!ev.shiftKey && s.sel.length) store.select([]);
      drag = { type: 'marquee', a0: a, a1: a };
      draw();
    }
  });

  function startMoveDrag(a0, additive, collapseId = null) {
    const s = st(); const doc = s.doc;
    const rc = S.buildRenderContext(doc, {});
    const items = s.sel.map((id) => doc.nodes[id]).filter((n) => n && !n.locked).map((n) => {
      const par = n.parent ? doc.nodes[n.parent] : null;
      // A child bone cannot translate (it hangs from its parent's tip): dragging it aims it at the pointer.
      if (n.type === 'bone' && par && par.type === 'bone') {
        const base = S.matApply(rc.worldMatrix(n.id), 0, 0);
        return { id: n.id, x: n.x || 0, y: n.y || 0, inv: parentInv(doc, n), parent: n.parent, childBone: true, base, rot0: n.rotation || 0, ang0: Math.atan2(a0.y - base.y, a0.x - base.x) };
      }
      return { id: n.id, x: n.x || 0, y: n.y || 0, inv: parentInv(doc, n), parent: n.parent };
    });
    if (!items.length) return;
    store.begin();
    drag = { type: 'move', a0, items, additive, moved: false, collapseId };
  }

  function startTransformDrag(h, a0) {
    const s = st(); const node = s.doc.nodes[s.sel[0]]; const b = lastBox;
    if (!node || !b || node.locked) return;
    const zoom = view.getView().zoom;
    const pm = parentWorld(s.doc, node); const inv = S.matInvert(pm);
    const centre = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const origin = S.matApply(pm, node.x || 0, node.y || 0);
    store.begin();
    if (h.id === 'rotate') {
      drag = { type: 'rotate', id: node.id, centre, origin, inv, rot0: node.rotation || 0, ang0: Math.atan2(a0.y - centre.y, a0.x - centre.x), zoom };
    } else {
      let hx; let hy; let ax; let ay;
      if (CORNERS[h.id]) { hx = b.x + CORNERS[h.id][0] * b.w; hy = b.y + CORNERS[h.id][1] * b.h; ax = b.x + (1 - CORNERS[h.id][0]) * b.w; ay = b.y + (1 - CORNERS[h.id][1]) * b.h; }
      else { hx = b.x + EDGES[h.id][0] * b.w; hy = b.y + EDGES[h.id][1] * b.h; ax = b.x + (1 - EDGES[h.id][0]) * b.w; ay = b.y + (1 - EDGES[h.id][1]) * b.h; }
      drag = {
        type: 'scale', id: node.id, hx, hy, ax, ay, edge: EDGES[h.id] ? h.id : null,
        centre, origin, inv, sx0: node.scaleX ?? 1, sy0: node.scaleY ?? 1, b,
      };
    }
  }

  function startVertexDrag(shape, h, a0) {
    const rc = view.rc; const wm = rc.worldMatrix(shape.id); const inv = S.matInvert(wm);
    const path = shape.paths.find((p) => (p.vertices || []).length);
    if (!path) return;
    const local = S.matApply(inv, a0.x, a0.y);
    const v = path.vertices[h.vi];
    if (!v) return;
    // Selecting a vertex or one of its handles exposes its numeric properties in the Inspector.
    store.set({ vertSel: { shapeId: shape.id, pathId: path.id, vi: h.vi } });
    store.begin();
    drag = { type: 'vertex', shapeId: shape.id, pathId: path.id, vi: h.vi, kind: h.kind, inv, v0: { ...v }, local0: local };
  }

  let shapeColorIdx = 0;
  function startShapeDrag(a0, kind) {
    const color = ['#57a5e0', '#f25f5c', '#ffd166', '#06d6a0', '#a78bfa', '#f78c6b'][shapeColorIdx++ % 6];
    store.begin();
    const parentId = null;
    let node;
    store.mutate((d) => {
      node = S.createShape(kind, a0.x, a0.y, 1, 1, { name: shapeName(d, kind), color });
      if (kind === 'star') node.paths[0].innerRadius = 0.45;
      else if (kind === 'polygon') node.paths[0].points = 6;
      S.addNode(d, node, parentId, 0);
    });
    store.set({ sel: [node.id] });
    drag = { type: 'shape', id: node.id, kind, a0, created: true };
  }
  function shapeName(d, kind) {
    const base = { rect: 'Rectangle', ellipse: 'Ellipse', triangle: 'Triangle', polygon: 'Polygon', star: 'Star' }[kind] || 'Shape';
    const names = new Set(Object.values(d.nodes).map((n) => n.name));
    if (!names.has(base)) return base; let i = 2; while (names.has(`${base} ${i}`)) i += 1; return `${base} ${i}`;
  }

  // --- pen ------------------------------------------------------------------------------------
  function penDown(a) {
    const s = st(); const draft = s.draft || { vertices: [], cursor: null };
    const z = view.getView().zoom;
    if (draft.vertices.length >= 2) {
      const f = draft.vertices[0];
      if (Math.hypot(a.x - f.x, a.y - f.y) < 10 / z) { finishPen(true); return; }
    }
    const verts = [...draft.vertices, { type: 'straight', x: a.x, y: a.y }];
    store.set({ draft: { vertices: verts, cursor: null } });
    drag = { type: 'pen', index: verts.length - 1, a0: a };
  }
  function finishPen(closed) {
    const s = st(); const draft = s.draft;
    if (!draft || draft.vertices.length < 2) { store.set({ draft: null }); return; }
    // Closing by clicking the first vertex does not add a vertex for that click, so every drafted
    // vertex is kept (popping here used to silently drop the last point of a closed pen path).
    const verts = draft.vertices.map((v) => ({ ...v }));
    const useFill = closed;
    const node = S.createShape('points', 0, 0, 0, 0, {
      name: store.uniqueName('Path'), vertices: verts, closed: closed || false,
      ...(useFill ? { color: '#57a5e0' } : { noFill: true, stroke: '#57a5e0', strokeWidth: 3, cap: 'round', join: 'round' }),
    });
    node.paths[0].closed = !!closed;
    store.update((d) => { S.addNode(d, node, null, 0); });
    store.set({ draft: null, tool: 'select', sel: [node.id] });
  }

  // -------------------------------------------------------------------------------------------
  // Pointer move / up
  // -------------------------------------------------------------------------------------------
  window.addEventListener('pointermove', onWindowPointerMove);
  window.addEventListener('pointerup', onWindowPointerUp);
  /** Hit test against the live state-machine pose (overrides) or the authored pose. */
  function stateHit(a) {
    const s = st();
    try { return view.hit(a.x, a.y, { drawBones: false, overrides: s.mode === 'state' ? store.smOverrides() : undefined }); }
    catch (e) { return null; }
  }

  function onWindowPointerMove(ev) {
    if (disposed) return;
    const s = st();
    if (s.mode === 'state' && !drag) {
      // preview hover / drag: only talk to the runtime when the hovered node changes, or while pressed
      const a = artOf(ev);
      const id = stateHit(a);
      if (id !== stateHover || stateDown) {
        stateHover = id;
        store.smPointer('move', { nodeId: id, x: a.x, y: a.y });
      }
      updateCursor(ev);
      return;
    }
    if (!drag) {
      // pen hover cursor line + cursor feedback
      if (s.draft) { const a = artOf(ev); if (Math.hypot(a.x - (s.draft.cursor?.x ?? 1e9), a.y - (s.draft.cursor?.y ?? 1e9)) > 0.5) store.set({ draft: { ...s.draft, cursor: a } }); }
      updateCursor(ev);
      return;
    }
    const a = artOf(ev);
    switch (drag.type) {
      case 'pan': {
        view.setView({ x: drag.vx + (ev.clientX - drag.sx), y: drag.vy + (ev.clientY - drag.sy) }); draw(); break;
      }
      case 'move': {
        let dx = a.x - drag.a0.x; let dy = a.y - drag.a0.y;
        if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        const changes = {};
        for (const it of drag.items) {
          if (it.childBone) {
            // aim the child bone from its base toward the pointer
            const ang = Math.atan2(a.y - it.base.y, a.x - it.base.x);
            let rot = it.rot0 + (ang - it.ang0);
            if (ev.shiftKey) { const step = Math.PI / 12; rot = Math.round(rot / step) * step; }
            changes[it.id] = { rotation: rot };
            continue;
          }
          const n = S.matApply(it.inv, a.x, a.y); const n0 = S.matApply(it.inv, drag.a0.x, drag.a0.y);
          changes[it.id] = { x: it.x + (n.x - n0.x), y: it.y + (n.y - n0.y) };
        }
        void dx; void dy;
        liveSet(changes); drag.moved = true; break;
      }
      case 'scale': {
        const d = drag;
        let sx = d.edge === 'n' || d.edge === 's' ? 1 : (a.x - d.ax) / (d.hx - d.ax || 1e-6);
        let sy = d.edge === 'e' || d.edge === 'w' ? 1 : (a.y - d.ay) / (d.hy - d.ay || 1e-6);
        sx = Math.abs(sx) < 0.02 ? Math.sign(sx || 1) * 0.02 : sx; sy = Math.abs(sy) < 0.02 ? Math.sign(sy || 1) * 0.02 : sy;
        if (ev.shiftKey && !d.edge) { const m = Math.max(Math.abs(sx), Math.abs(sy)); sx = Math.sign(sx) * m; sy = Math.sign(sy) * m; }
        const c1 = { x: d.ax + (d.centre.x - d.ax) * sx, y: d.ay + (d.centre.y - d.ay) * sy };
        const off = { x: (d.centre.x - d.origin.x) * sx, y: (d.centre.y - d.origin.y) * sy };
        const o1 = { x: c1.x - off.x, y: c1.y - off.y };
        const local = S.matApply(d.inv, o1.x, o1.y);
        liveSet({ [d.id]: { scaleX: d.sx0 * sx, scaleY: d.sy0 * sy, x: local.x, y: local.y } });
        break;
      }
      case 'rotate': {
        const d = drag;
        let delta = Math.atan2(a.y - d.centre.y, a.x - d.centre.x) - d.ang0;
        let rot = d.rot0 + delta;
        if (ev.shiftKey) { const step = Math.PI / 12; rot = Math.round(rot / step) * step; delta = rot - d.rot0; }
        const vx = d.centre.x - d.origin.x; const vy = d.centre.y - d.origin.y;
        const c = Math.cos(delta); const sn = Math.sin(delta);
        const o1 = { x: d.centre.x - (vx * c - vy * sn), y: d.centre.y - (vx * sn + vy * c) };
        const local = S.matApply(d.inv, o1.x, o1.y);
        liveSet({ [d.id]: { rotation: rot, x: local.x, y: local.y } });
        break;
      }
      case 'vertex': {
        const d = drag; const local = S.matApply(d.inv, a.x, a.y);
        store.mutate((doc) => {
          const shape = doc.nodes[d.shapeId]; const path = shape?.paths.find((p) => p.id === d.pathId); const v = path?.vertices[d.vi]; if (!v) return;
          const v0 = d.v0;
          if (d.kind === 'v') {
            const dx = local.x - d.local0.x; const dy = local.y - d.local0.y;
            v.x = v0.x + dx; v.y = v0.y + dy;
          } else {
            const hx = local.x - v.x; const hy = local.y - v.y;
            const rot = Math.atan2(hy, hx); const dist = Math.hypot(hx, hy);
            if (v.type === 'straight') { v.type = 'detached'; v.inRotation = rot + Math.PI; v.inDistance = 0; v.outRotation = rot; v.outDistance = dist; v.rotation = undefined; v.distance = undefined; v.radius = undefined; }
            if (v.type === 'detached') {
              if (d.kind === 'out') { v.outRotation = rot; v.outDistance = dist; } else { v.inRotation = rot; v.inDistance = dist; }
            } else {
              // mirrored / asymmetric: the in-handle points opposite the out direction
              const outRot = d.kind === 'out' ? rot : rot + Math.PI;
              const inDist = d.kind === 'in' ? dist : (v.inDistance ?? 24); const outDist = d.kind === 'out' ? dist : (v.outDistance ?? 24);
              if (v.type === 'asymmetric') { v.rotation = outRot; v.inDistance = inDist; v.outDistance = outDist; }
              else { v.rotation = outRot; v.distance = d.kind === 'out' ? dist : (v.distance ?? 24); }
            }
          }
        });
        break;
      }
      case 'pen': {
        // Click-and-drag on a new pen point pulls out tangent handles (mirrored bezier vertex).
        const d = drag; const dr = s.draft; const z = view.getView().zoom;
        if (!dr || !dr.vertices[d.index]) break;
        const dx = a.x - d.a0.x; const dy = a.y - d.a0.y; const dist = Math.hypot(dx, dy);
        if (dist > 2.5 / z) {
          d.pulled = true;
          const rot = Math.atan2(dy, dx);
          const verts = dr.vertices.map((v, i) => (i === d.index ? { type: 'mirrored', x: d.a0.x, y: d.a0.y, rotation: rot, distance: dist } : v));
          store.set({ draft: { ...dr, vertices: verts, cursor: null } });
        }
        break;
      }
      case 'shape': {
        const d = drag; const x0 = Math.min(d.a0.x, a.x); const y0 = Math.min(d.a0.y, a.y);
        const w = Math.max(1, Math.abs(a.x - d.a0.x)); const h = Math.max(1, Math.abs(a.y - d.a0.y));
        store.mutate((doc) => {
          const n = doc.nodes[d.id]; if (!n) return;
          n.x = x0 + w / 2; n.y = y0 + h / 2; n.paths[0].width = w; n.paths[0].height = h;
        });
        break;
      }
      case 'bone': { drag.a1 = a; draw(); break; }
      case 'marquee': { drag.a1 = a; draw(); break; }
      case 'keydrag': break;
      default: break;
    }
    if (drag && drag.type === 'bone') drawBoneGhost();
  }

  function drawBoneGhost() {
    // bone drag preview is drawn through the overlay chrome (uses drag.a0/a1)
    const ctx = view.ctx; const z = view.getView().zoom;
    ctx.save();
    cssTransform();
    ctx.beginPath(); ctx.arc(drag.a0.x * z + view.getView().x, drag.a0.y * z + view.getView().y, 4, 0, Math.PI * 2); ctx.fillStyle = '#8b5cf6'; ctx.fill();
    ctx.beginPath(); ctx.arc(drag.a1.x * z + view.getView().x, drag.a1.y * z + view.getView().y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function onWindowPointerUp(ev) {
    if (disposed || !drag) return;
    const d = drag; drag = null;
    const a = artOf(ev);
    try {
      if (d.type === 'shape') {
        const doc = st().doc; const n = doc.nodes[d.id];
        if (n && (Math.abs(a.x - d.a0.x) < 3 && Math.abs(a.y - d.a0.y) < 3)) {
          // plain click: default size centred on the click point
          const w = 100; const h = d.kind === 'rect' || d.kind === 'triangle' ? 80 : 100;
          store.mutate((dd) => { const nn = dd.nodes[d.id]; nn.x = d.a0.x; nn.y = d.a0.y; nn.paths[0].width = w; nn.paths[0].height = h; });
        }
        store.set({ tool: 'select' });
      } else if (d.type === 'bone') {
        if (Math.hypot(a.x - d.a0.x, a.y - d.a0.y) < 4) store.addBone(d.a0.x, d.a0.y, d.a0.x + 90, d.a0.y);
        else store.addBone(d.a0.x, d.a0.y, a.x, a.y);
        store.set({ tool: 'select' });
      } else if (d.type === 'marquee') {
        const x0 = Math.min(d.a0.x, d.a1.x); const y0 = Math.min(d.a0.y, d.a1.y); const x1 = Math.max(d.a0.x, d.a1.x); const y1 = Math.max(d.a0.y, d.a1.y);
        if (x1 - x0 > 2 || y1 - y0 > 2) {
          const rc = view.rc; const ids = [];
          if (rc) for (const id of st().doc.artboard.children) {
            const n = st().doc.nodes[id]; if (!n || n.locked || n.type === 'clip' || n.type === 'bone') continue;
            if (n.parent != null) continue;
            const b = S.worldBounds(st().doc, id, rc); if (!b) continue;
            if (b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0) ids.push(id);
          }
          store.select(ids, ev.shiftKey);
        }
      } else if (d.type === 'pen') {
        // finished a click or handle drag; stay in pen tool
      } else if (d.type === 'move') {
        if (!d.moved && d.collapseId) store.select(d.collapseId);
      }
    } finally { draw(); }
  }

  canvas.addEventListener('pointercancel', () => { drag = null; stateDown = false; draw(); });
  canvas.addEventListener('pointerup', (ev) => {
    const s = st(); if (s.mode !== 'state') return;
    const a = artOf(ev); const id = stateHit(a);
    stateDown = false; stateHover = id;
    store.smPointer('up', { nodeId: id, x: a.x, y: a.y });
  });
  canvas.addEventListener('pointerleave', () => {
    const s = st(); if (s.mode !== 'state' || stateDown || stateHover == null) return;
    stateHover = null;
    store.smPointer('leave', {});
  });
  canvas.addEventListener('dblclick', (ev) => {
    const s = st(); const a = artOf(ev);
    if (s.tool === 'pen' || s.draft) { finishPen(false); return; }
    if (s.tool !== 'select') return;
    // enter node-edit on a points shape, or exit
    const id = view.hit(a.x, a.y) || (s.sel.length === 1 ? s.sel[0] : null);
    const n = id && s.doc.nodes[id];
    if (n && n.type === 'shape' && n.paths.some((p) => p.type === 'points')) { store.set({ nodeEdit: true, editShapeId: n.id, sel: [n.id] }); draw(); return; }
    if (!id) { view.fit(40); draw(); }
  });

  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const p = screenOf(ev);
    view.zoomAt(p.x, p.y, Math.exp(-ev.deltaY * 0.0015));
    draw();
  }, { passive: false });

  function updateCursor(ev) {
    const s = st(); let c = 'default';
    if (s.mode === 'state' && !spaceDown) c = stateHover ? (stateDown ? 'grabbing' : 'pointer') : 'default';
    else if (s.tool === 'hand' || spaceDown) c = drag && drag.type === 'pan' ? 'grabbing' : 'grab';
    else if (s.tool === 'select') {
      const a = artOf(ev);
      if (s.nodeEdit) c = vertexHandleAt(s, a) ? 'pointer' : 'default';
      else {
        const h = handleAt(a);
        if (h) c = h.id === 'rotate' ? 'crosshair' : (h.id.length === 2 ? (h.id === 'n' || h.id === 's' ? 'ns-resize' : 'ew-resize') : (h.id === 'nw' || h.id === 'se' ? 'nwse-resize' : 'nesw-resize'));
        else if (view.hit(a.x, a.y, { drawBones: s.showBones !== false })) c = 'move';
      }
    } else c = 'crosshair';
    if (c !== hoverCursor) { hoverCursor = c; canvas.style.cursor = c; }
  }

  // -------------------------------------------------------------------------------------------
  // Keyboard
  // -------------------------------------------------------------------------------------------
  function isTyping(ev) {
    const t = ev.target; if (!t) return false;
    const tag = (t.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
  }
  function focusCanvas() { try { canvas.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  function onKeyDown(ev) {
    if (disposed || isTyping(ev)) return;
    const s = st(); const mod = ev.ctrlKey || ev.metaKey; const k = ev.key.toLowerCase();
    if (ev.code === 'Space') {
      if (s.mode === 'state') { ev.preventDefault(); store.smTogglePlay(); return; }
      if (s.mode === 'animate') { ev.preventDefault(); store.togglePlay(); return; }
      spaceDown = true; canvas.style.cursor = 'grab'; ev.preventDefault(); return;
    }
    if (mod) {
      if (k === 'z') { ev.preventDefault(); if (ev.shiftKey) store.redo(); else store.undo(); draw(); return; }
      if (k === 'y') { ev.preventDefault(); store.redo(); draw(); return; }
      if (k === 'd') { ev.preventDefault(); store.duplicateSelected(); draw(); return; }
      if (k === 'g') { ev.preventDefault(); if (ev.shiftKey) store.ungroupSelected(); else store.addGroup(); draw(); return; }
      if (k === 'a') { ev.preventDefault(); store.selectAll(); draw(); return; }
      return;
    }
    if (ev.key === 'Escape') {
      if (s.mode === 'state') {
        if (s.smConnect) { store.smCancelConnect(); return; }
        if (s.smSel) store.setSmSel(null);
        return;
      }
      if (s.draft) { store.set({ draft: null }); draw(); return; }
      if (s.nodeEdit) { store.set({ nodeEdit: false }); draw(); return; }
      if (s.tool !== 'select') { store.set({ tool: 'select' }); draw(); return; }
      if (s.sel.length) store.select([]);
      return;
    }
    if (ev.key === 'Enter') {
      if (s.draft) { finishPen(false); return; }
      if (s.tool === 'select' && s.sel.length === 1) {
        const n = s.doc.nodes[s.sel[0]];
        if (n && n.type === 'shape' && n.paths.some((p) => p.type === 'points')) store.set({ nodeEdit: !s.nodeEdit, editShapeId: n.id });
      }
      return;
    }
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault();
      if (s.mode === 'state') { store.smDeleteSelected(); return; }
      if (s.keySel) { store.deleteSelectedKey(); return; }
      if (s.nodeEdit && s.sel[0]) {
        // delete the vertex nearest the selection? Rive deletes the selected vertex; we remove when 3+ verts remain
        return;
      }
      store.deleteSelected(); draw(); return;
    }
    if (ev.key === '[') { store.reorderSelected('backward'); draw(); return; }
    if (ev.key === ']') { store.reorderSelected('forward'); draw(); return; }
    if (ev.key.startsWith('Arrow') && s.sel.length) {
      ev.preventDefault();
      const step = ev.shiftKey ? 10 : 1;
      const dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0; const dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0;
      store.begin();
      store.mutate((d) => {
        const a = store.anim(); const animate = s.mode === 'animate' && a;
        for (const id of s.sel) {
          const n = d.nodes[id]; if (!n || n.locked) continue;
          const inv = S.matInvert(n.parent && d.nodes[n.parent] ? view.rc.worldMatrix(n.parent) : [1, 0, 0, 1, 0, 0]);
          const v = vecThrough(inv, { x: 0, y: 0 }, { x: dx, y: dy });
          // Animate mode nudges what is on screen: an animated axis gets a key (rest untouched), the other moves the layer.
          for (const [prop, dv] of [['x', v.x], ['y', v.y]]) {
            const tr = animate ? S.findTrack(a, id, prop) : null;
            if (tr) S.upsertKeyframe(a, id, prop, s.frame, (store.getProp(id, prop) ?? n[prop] ?? 0) + dv);
            else n[prop] = (n[prop] || 0) + dv;
          }
        }
      });
      draw(); return;
    }
    if (s.mode === 'state') return; // design tool shortcuts are inactive while previewing a state machine
    if (k === 'f') { view.fit(40); draw(); return; }
    if (k === '0') { const c = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }; const z = view.getView().zoom; view.zoomAt(c.x, c.y, 1 / z); draw(); return; }
    if (k === '+' || k === '=') { const c = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }; view.zoomAt(c.x, c.y, 1.25); draw(); return; }
    if (k === '-') { const c = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }; view.zoomAt(c.x, c.y, 0.8); draw(); return; }
    if (TOOL_KEYS[k] && !ev.altKey) {
      const tool = TOOL_KEYS[k];
      if (s.draft && tool !== 'pen') store.set({ draft: null });
      store.set({ tool, nodeEdit: tool === 'select' ? s.nodeEdit : false });
      draw(); return;
    }
    if (k === 'k' && s.mode === 'animate' && s.sel.length) { store.keyTransformSelected(); return; }
  }
  function onKeyUp(ev) { if (ev.code === 'Space') { spaceDown = false; if (!drag) canvas.style.cursor = hoverCursor; } }

  // -------------------------------------------------------------------------------------------
  // Playback loop + store subscription
  // -------------------------------------------------------------------------------------------
  function tick(t) {
    if (disposed) return;
    const s = st();
    const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0; lastT = t;
    if (s.mode === 'state') {
      if (s.smPlaying) store.smAdvance(dt);
      rafId = requestAnimationFrame(tick);
      return;
    }
    if (s.playing) {
      store.advance(dt);
      rafId = requestAnimationFrame(tick);
      return;
    }
    if (s.frame !== lastFrame) { lastFrame = s.frame; draw(); }
    rafId = requestAnimationFrame(tick);
  }
  let lastDocVersion = store.docVersion;
  const unsub = store.subscribe((kind) => {
    const a = store.state; const key = `${a.animId}:${a.mode}`;
    if (key !== lastAnimKey) lastAnimKey = key;
    // opening another document (file, ?doc=, New) re-fits the artboard, like Rive does
    if (store.docVersion !== lastDocVersion) { lastDocVersion = store.docVersion; view.setDocument(a.doc); view.fit(40); }
    draw();
  });

  const ro = new ResizeObserver(() => { draw(); });
  ro.observe(canvas);

  function fit() { view.fit(40); draw(); }
  function zoomBy(f) { view.zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, f); draw(); }
  function zoom100() { const c = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }; const z = view.getView().zoom; view.zoomAt(c.x, c.y, 1 / z); draw(); }
  function dispose() {
    disposed = true; cancelAnimationFrame(rafId); unsub(); ro.disconnect();
    window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('pointermove', onWindowPointerMove); window.removeEventListener('pointerup', onWindowPointerUp);
    view.dispose();
  }

  // first frame
  requestAnimationFrame(() => { view.fit(40); draw(); rafId = requestAnimationFrame(tick); });

  return { view, draw, fit, zoomBy, zoom100, dispose, get rc() { return view.rc; }, get box() { return lastBox; }, get links() { return lastLinks; } };
}
