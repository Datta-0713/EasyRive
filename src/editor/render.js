import { applyLayerBindings, computeRig } from './model.js';

/** Selection handles in artboard space (8 resize + 1 rotate). Kept in sync with drawScene so hit-testing matches what is drawn. */
export function selHandles(layer, frame, invScale) {
  const rot = ((frame.rotation || 0) * Math.PI) / 180;
  const sx = Math.abs(frame.scaleX ?? 1) || 1; const sy = Math.abs(frame.scaleY ?? 1) || 1;
  const hw = (layer.w / 2) * sx; const hh = (layer.h / 2) * sy;
  const local = [
    ['nw', -hw, -hh], ['n', 0, -hh], ['ne', hw, -hh], ['e', hw, 0],
    ['se', hw, hh], ['s', 0, hh], ['sw', -hw, hh], ['w', -hw, 0],
    ['rotate', 0, -hh - 26 * invScale],
  ];
  const cos = Math.cos(rot); const sin = Math.sin(rot);
  return local.map(([id, lx, ly]) => ({ id, x: frame.x + lx * cos - ly * sin, y: frame.y + lx * sin + ly * cos }));
}

export function hitHandle(layer, frame, ax, ay, invScale) {
  const tol = 9 * invScale;
  const handles = selHandles(layer, frame, invScale);
  for (let i = handles.length - 1; i >= 0; i -= 1) {
    const h = handles[i];
    if (Math.hypot(ax - h.x, ay - h.y) <= tol) return h.id;
  }
  return null;
}

/**
 * Source rectangle (in image pixels) for an image layer's `crop`, clamped to the bitmap.
 * One sheet image can be sliced into many layers this way; returns null when the whole image should draw.
 */
export function cropRect(crop, natW, natH) {
  if (!crop || !(crop.w > 0) || !(crop.h > 0) || !(natW > 0) || !(natH > 0)) return null;
  const x = Math.max(0, Math.min(natW - 1, crop.x || 0));
  const y = Math.max(0, Math.min(natH - 1, crop.y || 0));
  const w = Math.min(natW - x, crop.w);
  const h = Math.min(natH - y, crop.h);
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

export function computeView(cw, ch, aw, ah, zoom = 1) {
  const pad = Math.max(26, Math.min(48, Math.min(cw, ch) * 0.08));
  const fit = Math.min((cw - pad * 2) / aw, (ch - pad * 2) / ah);
  const scale = fit * zoom;
  return { scale, ox: (cw - aw * scale) / 2, oy: (ch - ah * scale) / 2 };
}

export function screenToArtboard(clientX, clientY, canvas, view) {
  const r = canvas.getBoundingClientRect();
  return { x: (clientX - r.left - view.ox) / view.scale, y: (clientY - r.top - view.oy) / view.scale };
}

function starPath(ctx, spikes, outer, inner) {
  let rot = -Math.PI / 2;
  const step = Math.PI / spikes;
  ctx.beginPath();
  ctx.moveTo(0, -outer);
  for (let i = 0; i < spikes; i += 1) {
    ctx.lineTo(Math.cos(rot + step) * inner, Math.sin(rot + step) * inner);
    rot += step * 2;
    ctx.lineTo(Math.cos(rot) * outer, Math.sin(rot) * outer);
  }
  ctx.closePath();
}

function drawBone(ctx, w, view, selected, ghost) {
  const half = (w.layer.w / 2) * Math.abs(w.sx || 1);
  const thick = Math.max(4, Math.min(11, 6.5 * Math.abs(w.sy || 1)));
  ctx.save();
  ctx.translate(w.x, w.y);
  ctx.rotate((w.rot * Math.PI) / 180);
  ctx.globalAlpha = ghost ? 0.5 : 0.94;
  ctx.beginPath();
  ctx.moveTo(-half, -thick);
  ctx.lineTo(half - thick * 1.9, -thick * 0.32);
  ctx.lineTo(half, 0);
  ctx.lineTo(half - thick * 1.9, thick * 0.32);
  ctx.lineTo(-half, thick);
  ctx.arc(-half, 0, thick, Math.PI / 2, (Math.PI * 3) / 2, true);
  ctx.closePath();
  ctx.fillStyle = ghost ? '#5b4a9a' : (w.layer.fill || '#8b5cf6');
  ctx.fill();
  ctx.strokeStyle = selected ? '#ffffff' : 'rgba(8,6,18,.6)';
  ctx.lineWidth = (selected ? 2 : 1) / view.scale;
  ctx.stroke();
  ctx.beginPath(); ctx.arc(-half, 0, thick * 0.52, 0, Math.PI * 2); ctx.fillStyle = '#f4f1ff'; ctx.fill();
  if (w.layer.ik && w.layer.ik.lowerId) {
    ctx.beginPath(); ctx.arc(half, 0, thick * 0.42, 0, Math.PI * 2); ctx.fillStyle = '#3ddc84'; ctx.fill();
  }
  ctx.restore();
}

function drawLayerShape(ctx, layer, frame, state) {
  ctx.save();
  ctx.translate(frame.x, frame.y);
  ctx.rotate((frame.rotation * Math.PI) / 180);
  ctx.scale(frame.scaleX, frame.scaleY);
  ctx.globalAlpha = Math.max(0, Math.min(1, frame.opacity));
  const w = layer.w; const h = layer.h; const hw = w / 2; const hh = h / 2;
  const fill = layer.fill || '#ffffff';

  if (layer.type === 'shape') {
    ctx.fillStyle = fill;
    ctx.beginPath();
    if (layer.shapeKind === 'ellipse') ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
    else if (layer.shapeKind === 'star') starPath(ctx, 5, Math.min(hw, hh), Math.min(hw, hh) * 0.46);
    else if (layer.shapeKind === 'triangle') { ctx.moveTo(0, -hh); ctx.lineTo(hw, hh); ctx.lineTo(-hw, hh); ctx.closePath(); }
    else { const r = Math.min(layer.radius || 0, hw, hh); ctx.roundRect(-hw, -hh, w, h, Math.max(0, r)); }
    ctx.fill();
    if (layer.stroke && layer.stroke !== 'none' && layer.strokeWidth > 0) { ctx.strokeStyle = layer.stroke; ctx.lineWidth = layer.strokeWidth; ctx.stroke(); }
  } else if (layer.type === 'particle') {
    ctx.fillStyle = fill; ctx.strokeStyle = fill;
    if (layer.shapeKind === 'ring') { ctx.lineWidth = Math.max(2, w * 0.14); ctx.beginPath(); ctx.ellipse(0, 0, hw * 0.76, hh * 0.76, 0, 0, Math.PI * 2); ctx.stroke(); }
    else if (layer.shapeKind === 'dot') { ctx.beginPath(); ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2); ctx.fill(); }
    else if (layer.shapeKind === 'spark4') { starPath(ctx, 4, Math.min(hw, hh), Math.min(hw, hh) * 0.32); ctx.fill(); }
    else { starPath(ctx, 4, Math.min(hw, hh) * 1.05, Math.min(hw, hh) * 0.28); ctx.fill(); }
  } else if (layer.type === 'text') {
    ctx.fillStyle = fill;
    ctx.font = `${layer.fontWeight || 700} ${layer.fontSize || 34}px Inter, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (layer.letterSpacing) ctx.letterSpacing = `${layer.letterSpacing}px`;
    if (layer.stroke && layer.stroke !== 'none' && layer.strokeWidth > 0) { ctx.strokeStyle = layer.stroke; ctx.lineWidth = layer.strokeWidth; ctx.lineJoin = 'round'; ctx.strokeText(layer.text || '', 0, 0, Math.max(w, 40)); }
    ctx.fillText(layer.text || '', 0, 0, Math.max(w, 40));
  } else if (layer.type === 'image') {
    const src = layer.imageFrom ? state.assets?.[layer.imageFrom]?.dataUrl : layer.imageData;
    const img = src ? state.images?.get(src) : null;
    if (img && img.complete && img.naturalWidth) {
      const r = Math.min(layer.radius || 0, hw, hh);
      ctx.save();
      ctx.beginPath(); ctx.roundRect(-hw, -hh, w, h, Math.max(0, r)); ctx.clip();
      const c = cropRect(layer.crop, img.naturalWidth, img.naturalHeight);
      if (c) ctx.drawImage(img, c.x, c.y, c.w, c.h, -hw, -hh, w, h); else ctx.drawImage(img, -hw, -hh, w, h);
      ctx.restore();
      if (layer.stroke && layer.stroke !== 'none' && layer.strokeWidth > 0) { ctx.strokeStyle = layer.stroke; ctx.lineWidth = layer.strokeWidth; ctx.beginPath(); ctx.roundRect(-hw, -hh, w, h, Math.max(0, r)); ctx.stroke(); }
    } else {
      ctx.fillStyle = '#2a2a35'; ctx.beginPath(); ctx.roundRect(-hw, -hh, w, h, 10); ctx.fill();
      ctx.fillStyle = '#8888a0'; ctx.font = '600 12px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('Loading image…', 0, 0);
    }
  } else if (layer.type === 'path') {
    const pts = layer.points || [];
    if (pts.length) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x - hw, pts[0].y - hh);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x - hw, pts[i].y - hh);
      if (layer.closed !== false) ctx.closePath();
      if (layer.closed !== false) { ctx.fillStyle = fill; ctx.fill(); }
      if (layer.stroke && layer.stroke !== 'none' && layer.strokeWidth > 0) { ctx.strokeStyle = layer.stroke; ctx.lineWidth = layer.strokeWidth; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(); }
    }
  }
  ctx.restore();
}

export function drawScene(ctx, opts) {
  const { cw, ch, dpr, project, selectedId, playheadMs, zoom, images } = opts;
  const ab = project.artboard;
  const view = computeView(cw, ch, ab.width, ab.height, zoom);
  const anim = project.animations.find((a) => a.id === opts.animId) || project.animations[0];
  const dur = anim?.duration || 3000;
  const t = Math.max(0, Math.min(1, playheadMs / dur));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  ctx.fillStyle = '#151516';
  ctx.fillRect(0, 0, cw, ch);

  // artboard underlay shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 36; ctx.shadowOffsetY = 14;
  ctx.fillStyle = ab.fill || '#3b3b3b';
  ctx.fillRect(view.ox, view.oy, ab.width * view.scale, ab.height * view.scale);
  ctx.restore();

  // optional subtle checker to communicate transparency when fill isn't custom
  ctx.save();
  ctx.beginPath(); ctx.rect(view.ox, view.oy, ab.width * view.scale, ab.height * view.scale); ctx.clip();
  ctx.translate(view.ox, view.oy); ctx.scale(view.scale, view.scale);
  ctx.fillStyle = ab.fill || '#3b3b3b'; ctx.fillRect(0, 0, ab.width, ab.height);

  // grid when animate mode
  if (opts.mode === 'animate') {
    ctx.save(); ctx.globalAlpha = 0.08; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1 / view.scale;
    const g = 40;
    ctx.beginPath();
    for (let x = g; x < ab.width; x += g) { ctx.moveTo(x, 0); ctx.lineTo(x, ab.height); }
    for (let y = g; y < ab.height; y += g) { ctx.moveTo(0, y); ctx.lineTo(ab.width, y); }
    ctx.stroke(); ctx.restore();
  }

  // layers: index 0 is topmost, so paint in reverse; transforms come from the rig (parents + IK + bindings)
  const layers = project.layers || [];
  const world = opts.world || computeRig(project, anim, t).world;
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const layer = layers[i];
    if (!layer.visible) continue;
    const w = world.get(layer.id);
    if (!w || w.hidden) continue;
    if (layer.type === 'bone') {
      if (opts.showBones !== false && !opts.runtime) drawBone(ctx, w, view, layer.id === selectedId, !!opts.playing);
      continue;
    }
    drawLayerShape(ctx, w.layer, { ...w.frame, x: w.x, y: w.y, rotation: w.rot, scaleX: w.sx, scaleY: w.sy }, { images, assets: project.assets });
  }

  // shape draft
  const draft = opts.draft;
  if (draft) {
    ctx.save();
    if (draft.kind === 'pen') {
      const pts = draft.points || [];
      if (pts.length > 1) { ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y); ctx.strokeStyle = '#4c9aff'; ctx.lineWidth = 2 / view.scale; ctx.lineJoin = 'round'; ctx.stroke(); }
      pts.forEach((p, i) => { ctx.beginPath(); ctx.arc(p.x, p.y, (i === 0 ? 5 : 3.5) / view.scale, 0, Math.PI * 2); ctx.fillStyle = i === 0 ? '#4c9aff' : '#fff'; ctx.fill(); ctx.strokeStyle = '#4c9aff'; ctx.lineWidth = 1.5 / view.scale; ctx.stroke(); });
    } else {
      const x = Math.min(draft.x0, draft.x1); const y = Math.min(draft.y0, draft.y1); const w = Math.abs(draft.x1 - draft.x0); const h = Math.abs(draft.y1 - draft.y0);
      ctx.fillStyle = 'rgba(76,154,255,.18)'; ctx.strokeStyle = '#4c9aff'; ctx.lineWidth = 1.5 / view.scale;
      if (draft.kind === 'ellipse') { ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      else if (draft.kind === 'star') { ctx.save(); ctx.translate(x + w / 2, y + h / 2); starPath(ctx, 5, Math.min(w, h) / 2, Math.min(w, h) * 0.23); ctx.fill(); ctx.stroke(); ctx.restore(); }
      else if (draft.kind === 'triangle') { ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      else { ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.fill(); ctx.stroke(); }
    }
    ctx.restore();
  }

  // selection overlay
  const selRaw = layers.find((l) => l.id === selectedId);
  const selWorld = selRaw ? world.get(selRaw.id) : null;
  if (selRaw && selWorld && !opts.hideSelection) {
    const hs = selHandles(selWorld.layer, { ...selWorld.frame, x: selWorld.x, y: selWorld.y, rotation: selWorld.rot, scaleX: selWorld.sx, scaleY: selWorld.sy }, 1 / view.scale);
    const byId = Object.fromEntries(hs.map((h) => [h.id, h]));
    ctx.save();
    ctx.strokeStyle = '#4c9aff'; ctx.lineWidth = 1.5 / view.scale; ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(byId.nw.x, byId.nw.y); ctx.lineTo(byId.ne.x, byId.ne.y); ctx.lineTo(byId.se.x, byId.se.y); ctx.lineTo(byId.sw.x, byId.sw.y); ctx.closePath(); ctx.stroke();
    // rotation handle stem + knob
    ctx.beginPath(); ctx.moveTo(byId.n.x, byId.n.y); ctx.lineTo(byId.rotate.x, byId.rotate.y); ctx.stroke();
    ctx.beginPath(); ctx.arc(byId.rotate.x, byId.rotate.y, 5 / view.scale, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    const box = 7 / view.scale;
    ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach((id) => { const h = byId[id]; ctx.fillRect(h.x - box / 2, h.y - box / 2, box, box); ctx.strokeRect(h.x - box / 2, h.y - box / 2, box, box); });
    // highlight for active handle while dragging
    if (opts.activeHandle && byId[opts.activeHandle]) { const h = byId[opts.activeHandle]; ctx.fillStyle = '#4c9aff'; ctx.beginPath(); ctx.arc(h.x, h.y, 6.5 / view.scale, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
  ctx.restore();

  // artboard outline + selection
  if (selectedId === 'artboard') {
    ctx.save();
    ctx.strokeStyle = '#4c9aff'; ctx.lineWidth = 2;
    ctx.strokeRect(view.ox - 2, view.oy - 2, ab.width * view.scale + 4, ab.height * view.scale + 4);
    const hs = 9;
    ctx.fillStyle = '#fff';
    [[view.ox - 2, view.oy - 2], [view.ox + ab.width * view.scale / 2, view.oy - 2], [view.ox + ab.width * view.scale + 2, view.oy - 2], [view.ox + ab.width * view.scale + 2, view.oy + ab.height * view.scale / 2], [view.ox + ab.width * view.scale + 2, view.oy + ab.height * view.scale + 2], [view.ox + ab.width * view.scale / 2, view.oy + ab.height * view.scale + 2], [view.ox - 2, view.oy + ab.height * view.scale + 2], [view.ox - 2, view.oy + ab.height * view.scale / 2]].forEach(([hx, hy]) => { ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs); ctx.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs); });
    ctx.restore();
  }
  return view;
}

export function hitTest(project, ax, ay, playheadMs, animId, worldArg) {
  const anim = project.animations.find((a) => a.id === animId) || project.animations[0];
  const t = Math.max(0, Math.min(1, playheadMs / (anim?.duration || 3000)));
  const world = worldArg || computeRig(project, anim, t).world;
  const layers = project.layers || [];
  for (let i = 0; i < layers.length; i += 1) {
    const layer = layers[i];
    if (!layer.visible || layer.locked) continue;
    const w = world.get(layer.id);
    if (!w || w.hidden) continue;
    const radA = -(w.rot * Math.PI) / 180;
    const dx = ax - w.x; const dy = ay - w.y;
    const lx = dx * Math.cos(radA) - dy * Math.sin(radA);
    const ly = dx * Math.sin(radA) + dy * Math.cos(radA);
    if (layer.type === 'bone') {
      // bones are picked by their base joint so they don't block the art underneath
      if (Math.abs(lx + (w.layer.w / 2) * w.sx) <= 11 && Math.abs(ly) <= 11) return layer.id;
      continue;
    }
    const pad = layer.type === 'particle' ? 5 : 1;
    if (Math.abs(lx / (w.sx || 1)) <= w.layer.w / 2 + pad && Math.abs(ly / (w.sy || 1)) <= w.layer.h / 2 + pad) return layer.id;
  }
  return null;
}
