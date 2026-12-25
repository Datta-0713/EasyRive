/**
 * Standalone HTML player export.
 * `riveRuntime` is never called in the editor bundle — it is stringified into the exported file, so it must stay
 * fully self-contained (no imports, no outer references). It plays the project's state machine: Entry transitions,
 * on-complete / pointer-down / boolean / trigger conditions, set complete.

 * Everything here runs in the exported page from the real project data: layers, parent chains, IK, bindings, tracks.
 */
function riveRuntime(PROJECT) {
  var project = PROJECT;
  var anims = project.animations || [];
  var layers = project.layers || [];
  var sm = project.stateMachine || { inputs: [], transitions: [] };
  var canvas = document.getElementById('rive-stage');
  var ctx = canvas.getContext('2d');
  var images = {};
  var dpr = Math.min(2, window.devicePixelRatio || 1);
  var run = { state: 'start', time: 0, done: false, pointerDown: false, playing: true };

  // one bitmap can be shared by many cropped layers (project.assets + layer.imageFrom)
  var assets = project.assets || {};
  function srcOf(l) { return l.imageFrom ? (assets[l.imageFrom] && assets[l.imageFrom].dataUrl) : l.imageData; }
  Object.keys(assets).forEach(function (k) { var d = assets[k] && assets[k].dataUrl; if (d && !images[d]) { var a = new Image(); a.onload = draw; a.src = d; images[d] = a; } });
  layers.forEach(function (l) {
    if (l.type !== 'image') return;
    var d = srcOf(l); if (!d || images[d]) return;
    var img = new Image(); img.onload = draw; img.src = d; images[d] = img;
  });

  function rad(d) { return (d * Math.PI) / 180; }
  function deg(r) { return (r * 180) / Math.PI; }
  function findAnim(id) { for (var i = 0; i < anims.length; i += 1) if (anims[i].id === id) return anims[i]; return anims[0]; }
  function ease(u, kind) {
    if (kind === 'linear') return u;
    if (kind === 'hold') return u < 1 ? 0 : 1;
    if (kind === 'easeIn') return u * u * u;
    if (kind === 'easeOut') return 1 - Math.pow(1 - u, 3);
    if (kind === 'backOut') { var c1 = 1.70158; var c3 = c1 + 1; return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); }
    if (kind === 'bounceOut') {
      var n1 = 7.5625; var d1 = 2.75; var x = u;
      if (x < 1 / d1) return n1 * x * x;
      if (x < 2 / d1) { x -= 1.5 / d1; return n1 * x * x + 0.75; }
      if (x < 2.5 / d1) { x -= 2.25 / d1; return n1 * x * x + 0.9375; }
      x -= 2.625 / d1; return n1 * x * x + 0.984375;
    }
    return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  }
  function sample(keys, t) {
    if (!keys || !keys.length) return null;
    if (t <= keys[0].t) return keys[0].value;
    var last = keys[keys.length - 1];
    if (t >= last.t) return last.value;
    for (var i = 0; i < keys.length - 1; i += 1) {
      var a = keys[i]; var b = keys[i + 1];
      if (t >= a.t && t <= b.t) { var span = b.t - a.t || 1; return a.value + (b.value - a.value) * ease((t - a.t) / span, b.ease || 'easeInOut'); }
    }
    return last.value;
  }
  function filterTrack(tracks, id) {
    if (!tracks || !tracks[id]) return null;
    var out = null; var lt = tracks[id];
    ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'].forEach(function (k) {
      if (lt[k] && lt[k].length) { out = out || {}; out[k] = lt[k]; }
    });
    return out;
  }
  function getFrame(layer, tracks, t) {
    var f = { x: layer.x, y: layer.y, rotation: layer.rotation || 0, scaleX: 1, scaleY: 1, opacity: layer.opacity == null ? 1 : layer.opacity };
    if (!tracks) return f;
    Object.keys(tracks).forEach(function (k) { var v = sample(tracks[k], t); if (v !== null && isFinite(v)) f[k] = v; });
    return f;
  }
  function findVmProp(vmId, propId) {
    var vms = project.viewModels || [];
    for (var i = 0; i < vms.length; i += 1) if (vms[i].id === vmId) { for (var j = 0; j < vms[i].props.length; j += 1) if (vms[i].props[j].id === propId) return vms[i].props[j]; }
    return null;
  }
  function bind(layer, f) {
    var out = { layer: layer, frame: f, hidden: false };
    (layer.bindings || []).forEach(function (b) {
      var p = findVmProp(b.vmId, b.propId); if (!p) return;
      var v = p.value;
      if (b.prop === 'opacity') out.frame = Object.assign({}, out.frame, { opacity: Math.max(0, Math.min(1, typeof v === 'number' ? v / 100 : v ? 1 : 0)) });
      else if (b.prop === 'x' || b.prop === 'y' || b.prop === 'rotation') { if (typeof v === 'number' && isFinite(v)) { var o = {}; o[b.prop] = v; out.frame = Object.assign({}, out.frame, o); } }
      else if (b.prop === 'w' || b.prop === 'h') { if (typeof v === 'number' && isFinite(v)) { var l = Object.assign({}, out.layer); l[b.prop] = Math.max(1, v); out.layer = l; } }
      else if (b.prop === 'fill' || b.prop === 'text') { var l2 = Object.assign({}, out.layer); l2[b.prop] = String(v); out.layer = l2; }
      else if (b.prop === 'visible') out.hidden = !v;
    });
    return out;
  }
  function worldMap(anim, t, overrides) {
    var byId = {}; layers.forEach(function (l) { byId[l.id] = l; });
    var memo = {};
    function resolve(layer) {
      if (memo[layer.id]) return memo[layer.id];
      var tracks = filterTrack(anim && anim.tracks, layer.id);
      var f = getFrame(layer, tracks, t);
      if (overrides && overrides[layer.id]) f = Object.assign({}, f, overrides[layer.id]);
      var b = bind(layer, f); f = b.frame;
      var out;
      if (layer.parentId && byId[layer.parentId]) {
        var pw = resolve(byId[layer.parentId]); if (!pw) return null;
        var px = f.x * (pw.sx || 1); var py = f.y * (pw.sy || 1);
        var a = rad(pw.rot) + Math.atan2(py, px);
        out = { x: pw.x + Math.cos(a) * Math.sqrt(px * px + py * py), y: pw.y + Math.sin(a) * Math.sqrt(px * px + py * py), rot: pw.rot + (f.rotation || 0), sx: (pw.sx || 1) * (f.scaleX == null ? 1 : f.scaleX), sy: (pw.sy || 1) * (f.scaleY == null ? 1 : f.scaleY) };
      } else out = { x: f.x, y: f.y, rot: f.rotation || 0, sx: f.scaleX == null ? 1 : f.scaleX, sy: f.scaleY == null ? 1 : f.scaleY };
      memo[layer.id] = { layer: b.layer, frame: f, x: out.x, y: out.y, rot: out.rot, sx: out.sx, sy: out.sy, hidden: b.hidden };
      return memo[layer.id];
    }
    layers.forEach(resolve);
    return memo;
  }
  function solveIK(byId, world, overrides, upperId, lowerId, targetId, bend) {
    var upper = byId[upperId]; var lower = byId[lowerId]; var target = byId[targetId];
    var uw = world[upperId]; var tw = world[targetId];
    if (!upper || !lower || !target || !uw || !tw) return false;
    var grand = upper.parentId ? byId[upper.parentId] : null; var grandRot = grand && world[grand.id] ? world[grand.id].rot : 0;
    var r0 = rad(uw.rot);
    var sx0 = uw.x - Math.cos(r0) * (upper.w / 2) * uw.sx; var sy0 = uw.y - Math.sin(r0) * (upper.w / 2) * uw.sy;
    var L1 = Math.max(1, upper.w * Math.abs(uw.sx)); var L2 = Math.max(1, lower.w * Math.abs(uw.sx));
    var dx = tw.x - sx0; var dy = tw.y - sy0;
    var dist = Math.max(Math.abs(L1 - L2) + 0.5, Math.min(L1 + L2 - 0.5, Math.sqrt(dx * dx + dy * dy)));
    var base = Math.atan2(dy, dx);
    var cosA = Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)));
    var upperAngle = base + (bend === -1 ? -1 : 1) * Math.acos(cosA);
    var ex = sx0 + Math.cos(upperAngle) * L1; var ey = sy0 + Math.sin(upperAngle) * L1;
    var lowerAngle = Math.atan2(tw.y - ey, tw.x - ex);
    overrides[upperId] = { rotation: deg(upperAngle) - grandRot };
    overrides[lowerId] = { rotation: deg(lowerAngle) - deg(upperAngle) };
    return true;
  }
  function rig(anim, t) {
    var byId = {}; layers.forEach(function (l) { byId[l.id] = l; });
    var overrides = {}; var world = worldMap(anim, t, overrides);
    layers.forEach(function (upper) {
      if (upper.type !== 'bone' || !upper.ik || !upper.ik.lowerId || !upper.ik.targetId) return;
      var lower = byId[upper.ik.lowerId];
      if (!lower || lower.parentId !== upper.id || !byId[upper.ik.targetId]) return;
      for (var i = 0; i < 2; i += 1) { if (!solveIK(byId, world, overrides, upper.id, lower.id, upper.ik.targetId, upper.ik.bend)) break; world = worldMap(anim, t, overrides); }
    });
    return world;
  }
  function star(c, spikes, outer, inner) {
    var rot = -Math.PI / 2; var step = Math.PI / spikes;
    c.beginPath(); c.moveTo(0, -outer);
    for (var i = 0; i < spikes; i += 1) { c.lineTo(Math.cos(rot + step) * inner, Math.sin(rot + step) * inner); rot += step * 2; c.lineTo(Math.cos(rot) * outer, Math.sin(rot) * outer); }
    c.closePath();
  }
  function drawLayer(c, layer, w) {
    c.save();
    c.translate(w.x, w.y); c.rotate(rad(w.rot)); c.scale(w.sx, w.sy);
    c.globalAlpha = Math.max(0, Math.min(1, w.frame.opacity == null ? 1 : w.frame.opacity));
    var lw = w.layer.w; var lh = w.layer.h; var hw = lw / 2; var hh = lh / 2; var fill = w.layer.fill || '#fff';
    if (w.layer.type === 'shape') {
      c.fillStyle = fill; c.beginPath();
      if (w.layer.shapeKind === 'ellipse') c.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
      else if (w.layer.shapeKind === 'star') star(c, 5, Math.min(hw, hh), Math.min(hw, hh) * 0.46);
      else if (w.layer.shapeKind === 'triangle') { c.moveTo(0, -hh); c.lineTo(hw, hh); c.lineTo(-hw, hh); c.closePath(); }
      else if (c.roundRect) c.roundRect(-hw, -hh, lw, lh, Math.max(0, Math.min(w.layer.radius || 0, hw, hh)));
      else c.rect(-hw, -hh, lw, lh);
      c.fill();
      if (w.layer.stroke && w.layer.stroke !== 'none' && w.layer.strokeWidth > 0) { c.strokeStyle = w.layer.stroke; c.lineWidth = w.layer.strokeWidth; c.stroke(); }
    } else if (w.layer.type === 'particle') {
      c.fillStyle = fill; c.strokeStyle = fill;
      if (w.layer.shapeKind === 'ring') { c.lineWidth = Math.max(2, lw * 0.14); c.beginPath(); c.ellipse(0, 0, hw * 0.76, hh * 0.76, 0, 0, Math.PI * 2); c.stroke(); }
      else if (w.layer.shapeKind === 'dot') { c.beginPath(); c.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2); c.fill(); }
      else { star(c, 4, Math.min(hw, hh) * 1.05, Math.min(hw, hh) * 0.28); c.fill(); }
    } else if (w.layer.type === 'text') {
      c.fillStyle = fill; c.font = (w.layer.fontWeight || 700) + ' ' + (w.layer.fontSize || 34) + 'px Inter, "Segoe UI", sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(w.layer.text || '', 0, 0, Math.max(lw, 40));
    } else if (w.layer.type === 'image' && srcOf(w.layer)) {
      var img = images[srcOf(w.layer)];
      if (img && img.complete && img.naturalWidth) {
        c.save(); c.beginPath();
        if (c.roundRect) c.roundRect(-hw, -hh, lw, lh, Math.max(0, Math.min(w.layer.radius || 0, hw, hh))); else c.rect(-hw, -hh, lw, lh);
        c.clip();
        var cr = null;
        if (w.layer.crop && w.layer.crop.w > 0 && w.layer.crop.h > 0) {
          var cx0 = Math.max(0, Math.min(img.naturalWidth - 1, w.layer.crop.x || 0)); var cy0 = Math.max(0, Math.min(img.naturalHeight - 1, w.layer.crop.y || 0));
          var cw = Math.min(img.naturalWidth - cx0, w.layer.crop.w); var chh = Math.min(img.naturalHeight - cy0, w.layer.crop.h);
          if (cw > 0 && chh > 0) cr = { x: cx0, y: cy0, w: cw, h: chh };
        }
        if (cr) c.drawImage(img, cr.x, cr.y, cr.w, cr.h, -hw, -hh, lw, lh); else c.drawImage(img, -hw, -hh, lw, lh);
        c.restore();
      }
    } else if (w.layer.type === 'path') {
      var pts = w.layer.points || [];
      if (pts.length) {
        c.beginPath(); c.moveTo(pts[0].x - hw, pts[0].y - hh);
        for (var i = 1; i < pts.length; i += 1) c.lineTo(pts[i].x - hw, pts[i].y - hh);
        if (w.layer.closed !== false) { c.closePath(); c.fillStyle = fill; c.fill(); }
        if (w.layer.stroke && w.layer.stroke !== 'none' && w.layer.strokeWidth > 0) { c.strokeStyle = w.layer.stroke; c.lineWidth = w.layer.strokeWidth; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke(); }
      }
    }
    c.restore();
  }

  function layout() {
    var wrap = document.getElementById('rive-wrap');
    var w = Math.max(80, wrap.clientWidth); var h = Math.max(80, wrap.clientHeight);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  }
  function draw() {
    layout();
    var w = canvas.clientWidth; var h = canvas.clientHeight;
    var ab = project.artboard;
    var fit = Math.min((w - 48) / ab.width, (h - 48) / ab.height); var scale = Math.max(0.05, fit);
    var ox = (w - ab.width * scale) / 2; var oy = (h - ab.height * scale) / 2;
    var anim = run.state === 'start' || run.state === 'exit' ? null : findAnim(run.state);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = ab.fill || '#3b3b3b';
    ctx.fillRect(ox, oy, ab.width * scale, ab.height * scale);
    ctx.save();
    ctx.beginPath(); ctx.rect(ox, oy, ab.width * scale, ab.height * scale); ctx.clip();
    ctx.translate(ox, oy); ctx.scale(scale, scale);
    var t = anim ? Math.max(0, Math.min(1, run.time / (anim.duration || 3000))) : 0;
    var world = rig(anim, t);
    for (var i = layers.length - 1; i >= 0; i -= 1) {
      var l = layers[i]; if (!l.visible || l.type === 'bone') continue;
      var wm = world[l.id]; if (!wm || wm.hidden) continue;
      drawLayer(ctx, l, wm);
    }
    ctx.restore();
  }

  function inputOn(id) { for (var i = 0; i < sm.inputs.length; i += 1) if (sm.inputs[i].id === id && sm.inputs[i].value) return true; return false; }
  function passes(tr, fromEntry, completed) {
    var c = tr.condition || 'onComplete';
    if (fromEntry) { if (c === 'always' || c === 'onComplete') return true; if (c === 'pointerDown') return run.pointerDown; return (c === 'bool' || c === 'trigger') ? inputOn(tr.inputId) : false; }
    if (c === 'onComplete') return completed;
    if (c === 'pointerDown') return run.pointerDown;
    return (c === 'bool' || c === 'trigger') ? inputOn(tr.inputId) : false;
  }
  function pick(from, completed) {
    var list = sm.transitions || [];
    var fromEntry = from === 'start';
    var i;
    if (fromEntry) { for (i = 0; i < list.length; i += 1) if (list[i].from === 'entry' && passes(list[i], true, completed)) return list[i]; return null; }
    // an Any State transition never re-enters the state the machine is already in (unless the animation just completed),
    // otherwise a condition that stays true would reset the state on every frame
    for (i = 0; i < list.length; i += 1) if (list[i].from === 'any' && (completed || list[i].to !== from) && passes(list[i], false, completed)) return list[i];
    for (i = 0; i < list.length; i += 1) if (list[i].from === from && passes(list[i], false, completed)) return list[i];
    return null;
  }
  function hasCompleteExit() {
    var list = sm.transitions || []; var i;
    for (i = 0; i < list.length; i += 1) if (list[i].condition === 'onComplete' && (list[i].from === 'any' || list[i].from === run.state)) return true;
    return false;
  }
  function enter(to, tr) {
    if (tr && tr.condition === 'trigger') { for (var i = 0; i < sm.inputs.length; i += 1) if (sm.inputs[i].id === tr.inputId) sm.inputs[i].value = false; }
    run.pointerDown = false;
    if (to === 'exit') { run.state = 'exit'; run.playing = false; return; }
    run.state = to; run.time = 0; run.done = false;
  }
  function hop(completed) {
    for (var n = 0; n < 6; n += 1) {
      var tr = pick(run.state, completed && n === 0);
      if (!tr) return;
      enter(tr.to, tr);
      if (run.state === 'exit') return;
      completed = false;
    }
  }
  function syncButtons() {
    var box = document.getElementById('rive-inputs'); if (!box) return;
    sm.inputs.forEach(function (inp) {
      var b = box.querySelector('[data-input="' + inp.id + '"]'); if (!b) return;
      b.className = inp.value ? 'on' : ''; b.textContent = inp.name + (inp.type === 'boolean' ? (inp.value ? ': true' : ': false') : '');
    });
  }
  var last = performance.now();
  function frame(now) {
    var dt = Math.min(64, now - last); last = now;
    if (run.playing) {
      if (run.state === 'start') hop(true);
      if (run.state === 'exit') { run.playing = false; }
      else if (run.state !== 'start') {
        if (!run.done) {
          // triggers, booleans and pointer-down switch states immediately while an animation is still playing
          hop(false);
          if (run.state === 'exit') { run.playing = false; }
          else if (run.state !== 'start') {
            var anim = findAnim(run.state); var dur = (anim && anim.duration) || 3000;
            run.time += dt;
            if (run.time >= dur) {
              run.time = dur; run.done = true;
              hop(true);
              if (!run.done && run.state !== 'exit' && run.state !== 'start' && !hasCompleteExit()) { run.time = 0; run.done = false; }
            }
          }
        } else {
          hop(true);
          if (run.done && !hasCompleteExit()) { run.time = 0; run.done = false; }
        }
      }
    }
    syncButtons();
    draw();
    requestAnimationFrame(frame);
  }

  // build input buttons
  var box = document.getElementById('rive-inputs');
  if (box) sm.inputs.forEach(function (inp) {
    var b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-input', inp.id); b.textContent = inp.name; b.className = inp.value ? 'on' : '';
    b.addEventListener('click', function () { inp.value = inp.type === 'trigger' ? true : !inp.value; syncButtons(); });
    box.appendChild(b);
  });
  canvas.addEventListener('pointerdown', function () { run.pointerDown = true; });
  window.addEventListener('resize', draw);
  hop(true);
  requestAnimationFrame(frame);
}

export function buildPlayerHtml(project) {
  const safe = JSON.stringify(project).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const title = String(project.name || 'Untitled').replace(/[<>&"]/g, '');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} — exported player</title>
<link rel="icon" href="data:," />
<style>
  html, body { margin: 0; height: 100%; background: #151516; color: #e8e8ee; font-family: Inter, "Segoe UI", sans-serif; }
  body { display: flex; flex-direction: column; }
  header { display: flex; align-items: center; gap: 10px; padding: 10px 14px; background: #1c1c1f; border-bottom: 1px solid #2b2b30; font-size: 13px; }
  header b { font-weight: 600; } header span { color: #85858f; font-size: 11px; }
  #rive-inputs { margin-left: auto; display: flex; gap: 6px; flex-wrap: wrap; }
  #rive-inputs button { height: 26px; padding: 0 10px; border-radius: 13px; border: 1px solid #3a3a42; background: #232327; color: #cfd0d8; font-size: 11px; cursor: pointer; }
  #rive-inputs button.on { background: #2a4a6e; border-color: #4b90e0; color: #fff; }
  #rive-wrap { flex: 1; min-height: 0; position: relative; }
  #rive-stage { position: absolute; inset: 0; display: block; touch-action: none; }
</style>
</head>
<body>
<header><b>${title}</b><span>Rive clone · exported HTML player</span><div id="rive-inputs"></div></header>
<div id="rive-wrap"><canvas id="rive-stage" aria-label="Animation player"></canvas></div>
<script>
(${riveRuntime.toString()})(${safe});
</script>
</body>
</html>
`;
}
