// Stage view: canvas wrapper around the v2 scene renderer.
// Owns the view transform (pan/zoom), the artboard backdrop/outline and the editor overlays
// (selection box + handles, path vertex/handle editing, gradient handles, bone glyphs).
// Pure ES module, no React, no DOM globals other than the canvas it is handed.
//
// Coordinates: artboard space has its origin at the artboard's top-left, y down, units = px.
// Screen space = canvas CSS pixels. view = { zoom, x, y }: artboard (ax,ay) -> screen (x + ax*zoom, y + ay*zoom).
import {
  drawArtboard, buildRenderContext, worldBounds, shapeWorldContours, flattenContours, transformContours,
  hitTest, hitTestAll, matApply, blendName, localMatrix, artboardFill,
} from './scene/index.js';

export const STAGE_THEME = {
  backdrop: '#181818', // measured from the real Rive editor's stage (rea-e2e-04-empty-editor.png)
  artboardShadow: 'rgba(0,0,0,0.55)',
  artboardOutline: '#3b3b45',
  artboardLabel: '#9b9ba8',
  artboardLabelActive: '#6ea8ff',
  selection: '#4c9aff',
  selectionFill: 'rgba(76,154,255,0.08)',
  handleFill: '#ffffff',
  handleStroke: '#2f6fd0',
  vertex: '#ffffff',
  handleLine: '#6ea8ff',
  handleDot: '#ffffff',
  pathOutline: 'rgba(110,168,255,0.9)',
  bone: '#8b5cf6',
  grain: 'rgba(255,255,255,0.035)',
};

export function createStageView(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  const theme = { ...STAGE_THEME, ...(opts.theme || {}) };
  let doc = opts.doc || null;
  let view = { zoom: 1, x: 0, y: 0 };
  let lastRc = null;
  let disposed = false;

  function cssSize() {
    return { w: canvas.clientWidth || canvas.width || 800, h: canvas.clientHeight || canvas.height || 600 };
  }

  function resize() {
    const dpr = Math.min(3, opts.dpr || (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1));
    const { w, h } = cssSize();
    const bw = Math.max(1, Math.round(w * dpr));
    const bh = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
    return { w, h, dpr };
  }

  function setDocument(next) { doc = next; }
  function getDocument() { return doc; }
  function setView(next) { view = { zoom: next.zoom ?? view.zoom, x: next.x ?? view.x, y: next.y ?? view.y }; }
  function getView() { return { ...view }; }
  function panBy(dx, dy) { view.x += dx; view.y += dy; }

  /** Zoom keeping artboard point under (sx, sy) screen px fixed. */
  function zoomAt(sx, sy, factor) {
    const next = Math.max(0.05, Math.min(64, view.zoom * factor));
    const k = next / view.zoom;
    view.x = sx - (sx - view.x) * k;
    view.y = sy - (sy - view.y) * k;
    view.zoom = next;
  }

  /** Fit the artboard in the canvas with `pad` CSS px margin. */
  function fit(pad = 56) {
    if (!doc) return;
    const { w, h } = cssSize();
    const ab = doc.artboard;
    const zoom = Math.max(0.05, Math.min((w - pad * 2) / ab.width, (h - pad * 2) / ab.height));
    view = { zoom, x: (w - ab.width * zoom) / 2, y: (h - ab.height * zoom) / 2 };
  }

  /** Canvas-local CSS px -> artboard space. */
  function toArtboard(sx, sy) {
    return { x: (sx - view.x) / view.zoom, y: (sy - view.y) / view.zoom };
  }
  /** Artboard space -> canvas-local CSS px. */
  function toScreen(ax, ay) {
    return { x: view.x + ax * view.zoom, y: view.y + ay * view.zoom };
  }
  /** Pointer event -> artboard space using the canvas' client rect. */
  function eventToArtboard(ev) {
    const r = canvas.getBoundingClientRect();
    return toArtboard(ev.clientX - r.left, ev.clientY - r.top);
  }

  // -------------------------------------------------------------------------------------------
  // Overlays (drawn in artboard space; sizes divided by zoom so they stay constant on screen)
  // -------------------------------------------------------------------------------------------
  function strokeScreenRect(x, y, w, h, px) {
    ctx.lineWidth = px / view.zoom;
    ctx.strokeRect(x, y, w, h);
  }

  function drawSelectionBox(id, rc, px) {
    const b = worldBounds(doc, id, rc);
    if (!b) return null;
    ctx.save();
    ctx.fillStyle = theme.selectionFill;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = theme.selection;
    strokeScreenRect(b.x, b.y, b.w, b.h, 1.5);
    // corner handles
    const s = 7 * px;
    ctx.fillStyle = theme.handleFill;
    ctx.strokeStyle = theme.handleStroke;
    ctx.lineWidth = px;
    for (const [hx, hy] of [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]]) {
      ctx.beginPath();
      ctx.rect(hx - s / 2, hy - s / 2, s, s);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    return b;
  }

  /** World-space contours of all shapes selected for node editing (shape ids). */
  function nodeEditContours(ids, rc) {
    const out = [];
    for (const id of ids) {
      const n = doc.nodes[id];
      if (!n || n.type !== 'shape') continue;
      for (const c of shapeWorldContours(doc, id, rc)) out.push({ shapeId: id, contour: c });
    }
    return out;
  }

  function drawNodeOverlay(ids, rc, px) {
    const list = nodeEditContours(ids, rc);
    const r = 4 * px;
    ctx.save();
    for (const { contour } of list) {
      // path outline through the actual curve points
      const flat = flattenContours([contour], 0.1)[0];
      if (flat) {
        ctx.beginPath();
        ctx.moveTo(flat.pts[0].x, flat.pts[0].y);
        for (let i = 1; i < flat.pts.length; i += 1) ctx.lineTo(flat.pts[i].x, flat.pts[i].y);
        if (flat.closed) ctx.closePath();
        ctx.strokeStyle = theme.pathOutline;
        ctx.lineWidth = 1 * px;
        ctx.stroke();
      }
      const vs = contour.verts;
      const n = vs.length;
      const segs = contour.closed ? n : n - 1;
      // cubic handle arms first, then vertices on top
      for (let i = 0; i < segs; i += 1) {
        const a = vs[i];
        const b = vs[(i + 1) % n];
        if (a.ox != null || a.oy != null) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(a.ox, a.oy);
          ctx.strokeStyle = theme.handleLine;
          ctx.lineWidth = 1 * px;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(a.ox, a.oy, r * 0.8, 0, Math.PI * 2);
          ctx.fillStyle = theme.handleDot;
          ctx.fill();
        }
        if (b.ix != null || b.iy != null) {
          ctx.beginPath();
          ctx.moveTo(b.x, b.y);
          ctx.lineTo(b.ix, b.iy);
          ctx.strokeStyle = theme.handleLine;
          ctx.lineWidth = 1 * px;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(b.ix, b.iy, r * 0.8, 0, Math.PI * 2);
          ctx.fillStyle = theme.handleDot;
          ctx.fill();
        }
      }
      for (const v of vs) {
        const k = r * 1.15;
        ctx.beginPath();
        ctx.rect(v.x - k, v.y - k, k * 2, k * 2);
        ctx.fillStyle = theme.vertex;
        ctx.fill();
        ctx.strokeStyle = theme.handleStroke;
        ctx.lineWidth = px;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Gradient handles for a selected shape's gradient paints (paint coords are shape-local). */
  function drawGradientOverlay(id, rc, px) {
    const n = doc.nodes[id];
    if (!n || n.type !== 'shape') return;
    const wm = rc.worldMatrix(id);
    ctx.save();
    for (const paint of n.paints || []) {
      const src = paint.source;
      if (!src || (src.type !== 'linear' && src.type !== 'radial')) continue;
      const s = matApply(wm, rc.get(src.id, 'startX', src.startX) || 0, rc.get(src.id, 'startY', src.startY) || 0);
      const e = matApply(wm, rc.get(src.id, 'endX', src.endX) || 0, rc.get(src.id, 'endY', src.endY) || 0);
      const off = { x: e.x - s.x, y: e.y - s.y };
      if (src.type === 'radial') {
        ctx.beginPath();
        ctx.arc(s.x, s.y, Math.hypot(off.x, off.y), 0, Math.PI * 2);
        ctx.strokeStyle = theme.selection;
        ctx.lineWidth = 1.2 * px;
        ctx.setLineDash([4 * px, 3 * px]);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const st of src.stops || []) {
          const t = Math.max(0, Math.min(1, rc.get(st.id, 'stopPosition', st.position) || 0));
          const p = { x: s.x + off.x * t, y: s.y + off.y * t };
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4.5 * px, 0, Math.PI * 2);
          ctx.fillStyle = rc.get(st.id, 'colorValue', st.color) || '#fff';
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.2 * px;
          ctx.stroke();
        }
      } else {
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(e.x, e.y);
        ctx.strokeStyle = theme.selection;
        ctx.lineWidth = 1.4 * px;
        ctx.stroke();
      }
      for (const p of [s, e]) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5 * px, 0, Math.PI * 2);
        ctx.fillStyle = theme.handleFill;
        ctx.fill();
        ctx.strokeStyle = theme.handleStroke;
        ctx.lineWidth = 1.5 * px;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------------------------
  // Main render
  // -------------------------------------------------------------------------------------------
  /**
   * opts: {
   *   animationId?, frame?, seconds?, overrides?, images?: Map, runtime?: boolean, hidden?: Set,
   *   selectedId? (single selection), mode?: 'design'|'animate'|'node'|'rig',
   *   showOverlays?: boolean (default true), title?: string, active?: boolean, drawBones?: boolean
   * }
   */
  function render(renderOpts = {}) {
    if (disposed) return null;
    const size = resize();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = theme.backdrop;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!doc) return null;

    const dpr = size.dpr;
    const toCss = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const toArt = () => ctx.setTransform(dpr * view.zoom, 0, 0, dpr * view.zoom, dpr * view.x, dpr * view.y);

    // backdrop draw: artboard body + shadow in screen-ish space (shadow blur is in device px, so draw in css px)
    toCss();
    ctx.save();
    ctx.shadowColor = theme.artboardShadow;
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 8;
    // a data bind on the background fill (overrides[ARTBOARD_FILL_ID]) wins over doc.artboard.fill
    ctx.fillStyle = artboardFill(doc, renderOpts.overrides) || '#ffffff';
    ctx.fillRect(view.x, view.y, doc.artboard.width * view.zoom, doc.artboard.height * view.zoom);
    ctx.restore();

    // artboard content, clipped to the artboard rectangle (doc.artboard.clip === false opts out)
    toArt();
    const rc = buildRenderContext(doc, renderOpts);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, doc.artboard.width, doc.artboard.height);
    ctx.clip();
    drawArtboard(ctx, doc, { ...renderOpts, rc });
    ctx.restore();
    lastRc = rc;

    // artboard outline
    ctx.save();
    ctx.strokeStyle = theme.artboardOutline;
    ctx.lineWidth = 1 / view.zoom;
    ctx.strokeRect(0, 0, doc.artboard.width, doc.artboard.height);
    ctx.restore();

    // overlays
    const overlays = renderOpts.showOverlays !== false;
    const selId = renderOpts.selectedId || null;
    const mode = renderOpts.mode || 'design';
    if (overlays) {
      if (mode === 'node' && selId) drawNodeOverlay([selId], rc, 1 / view.zoom);
      else {
        if (renderOpts.nodeTargets && renderOpts.nodeTargets.length) drawNodeOverlay(renderOpts.nodeTargets, rc, 1 / view.zoom);
        if (selId) drawSelectionBox(selId, rc, 1 / view.zoom);
      }
      if (selId && renderOpts.gradientHandles !== false) drawGradientOverlay(selId, rc, 1 / view.zoom);
    }

    // artboard title in screen space
    const title = renderOpts.title || 'Artboard';
    const sp = toScreen(0, 0);
    toCss();
    ctx.font = '600 12px Inter, "Segoe UI", sans-serif';
    ctx.fillStyle = renderOpts.active === false ? theme.artboardLabel : theme.artboardLabelActive;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(title + (renderOpts.active === false ? '' : '  [Active]'), sp.x, sp.y - 8);
    return rc;
  }

  // -------------------------------------------------------------------------------------------
  // Hit testing (artboard space into the v2 scene)
  // -------------------------------------------------------------------------------------------
  function hit(ax, ay, hitOpts = {}) {
    if (!doc) return null;
    const rc = lastRc || buildRenderContext(doc, hitOpts);
    return hitTest(doc, ax, ay, { ...hitOpts, rc });
  }
  function hitAll(ax, ay, hitOpts = {}) {
    if (!doc) return [];
    const rc = lastRc || buildRenderContext(doc, hitOpts);
    return hitTestAll(doc, ax, ay, { ...hitOpts, rc });
  }

  function dispose() { disposed = true; }

  return {
    canvas, ctx, theme,
    setDocument, getDocument, setView, getView, panBy, zoomAt, fit, resize,
    toArtboard, toScreen, eventToArtboard, render, hit, hitAll, dispose,
    get rc() { return lastRc; },
  };
}

/** Convenience: world matrix of any node in the document (rest pose unless overrides given). */
export function nodeWorldMatrix(doc, id, overrides) {
  const rc = buildRenderContext(doc, { overrides });
  return rc.worldMatrix(id);
}

export { localMatrix, blendName, transformContours };
