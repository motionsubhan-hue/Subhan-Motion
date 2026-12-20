/* Subhan Motion — Color Lab | UI components */
(function (global) {
  'use strict';
  var CL = (global.CL = global.CL || {});
  var clamp = CL.clamp;
  var ui = (CL.ui = { controls: [] });

  function h(tag, props, kids) {
    var el = document.createElement(tag);
    if (props) for (var k in props) {
      if (k === 'class') el.className = props[k];
      else if (k === 'text') el.textContent = props[k];
      else if (k === 'html') el.innerHTML = props[k];
      else el.setAttribute(k, props[k]);
    }
    (kids || []).forEach(function (c) { if (c) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }
  ui.h = h;
  var P = function () { return CL.app.params; };
  var reg = function (c) { ui.controls.push(c); return c; };
  ui.syncAll = function () { ui.controls.forEach(function (c) { if (c.sync) c.sync(); }); };

  ui.toast = function (msg, kind) {
    var t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg; t.className = 'toast show ' + (kind || '');
    clearTimeout(ui._tt);
    ui._tt = setTimeout(function () { t.className = 'toast'; }, kind === 'error' ? 6500 : 3200);
  };

  /* ---------- slider ---------- */
  function slider(cfg) {
    var scale = cfg.scale || 1, step = cfg.step || 1;
    var dec = step < 1 ? (String(step).split('.')[1] || '').length : 0;
    var input = h('input', { type: 'range', min: cfg.min, max: cfg.max, step: step, 'aria-label': cfg.label });
    var num = h('input', { type: 'number', class: 'num', min: cfg.min, max: cfg.max, step: step, 'aria-label': cfg.label + ' value' });
    var lab = h('label', { text: cfg.label, title: 'Double-click to reset' });
    var el = h('div', { class: 'sl' }, [lab, input, num]);
    if (cfg.rainbow) input.classList.add('rainbow');
    var get = function () { return CL.getPath(P(), cfg.path) * scale; };
    var set = function (v) { CL.setPath(P(), cfg.path, v / scale); };
    var def = function () { return CL.getPath(CL.defaultParams(), cfg.path) * scale; };
    var fmt = function (v) { return dec ? v.toFixed(dec) : String(Math.round(v)); };
    function paint() {
      var v = get(), lo = cfg.min, hi = cfg.max, z = (def() - lo) / (hi - lo), p = (v - lo) / (hi - lo);
      input.style.setProperty('--lo', (Math.min(z, p) * 100).toFixed(1) + '%');
      input.style.setProperty('--hi', (Math.max(z, p) * 100).toFixed(1) + '%');
    }
    var ctl = { path: cfg.path, el: el };
    ctl.sync = function () { var v = get(); input.value = v; num.value = fmt(v); paint(); };
    input.addEventListener('input', function () {
      var v = parseFloat(input.value); set(v); num.value = fmt(v); paint(); CL.app.changed();
    });
    input.addEventListener('change', function () { CL.app.commit(); });
    num.addEventListener('change', function () {
      var v = parseFloat(num.value); if (!isFinite(v)) { ctl.sync(); return; }
      v = clamp(v, cfg.min, cfg.max); set(v); ctl.sync(); CL.app.changed(); CL.app.commit();
    });
    lab.addEventListener('dblclick', function () { set(def()); ctl.sync(); CL.app.changed(); CL.app.commit(); });
    reg(ctl); ctl.sync();
    return el;
  }
  ui.slider = slider;

  function toggle(cfg) {
    var cb = h('input', { type: 'checkbox' });
    var el = h('label', { class: 'tg' }, [cb, h('span', { text: cfg.label })]);
    var ctl = { sync: function () { cb.checked = !!CL.getPath(P(), cfg.path); } };
    cb.addEventListener('change', function () { CL.setPath(P(), cfg.path, cb.checked); CL.app.changed(); CL.app.commit(); if (cfg.after) cfg.after(cb.checked); });
    reg(ctl); ctl.sync();
    return el;
  }
  ui.toggle = toggle;

  function section(title, kids, open) {
    var d = h('details', { class: 'sec' }, [h('summary', { text: title })].concat(kids));
    if (open !== false) d.open = true;
    return d;
  }

  /* ---------- colour wheel ---------- */
  function wheelBase(S) {
    var cv = document.createElement('canvas'); cv.width = cv.height = S;
    var ctx = cv.getContext('2d'), img = ctx.createImageData(S, S), d = img.data, c = S / 2;
    for (var y = 0; y < S; y++) for (var x = 0; x < S; x++) {
      var dx = (x + 0.5 - c) / c, dy = (y + 0.5 - c) / c, r = Math.hypot(dx, dy), o = (y * S + x) * 4;
      if (r > 1.0) continue;
      var hue = Math.atan2(-dy, dx) / (2 * Math.PI), col = CL.hsv2rgb(hue, 0.85, 0.95), t = Math.min(1, r * 1.1);
      d[o] = 36 + (col[0] * 255 - 36) * t; d[o + 1] = 37 + (col[1] * 255 - 37) * t; d[o + 2] = 42 + (col[2] * 255 - 42) * t;
      d[o + 3] = Math.max(0, Math.min(1, (1 - r) * c)) * 255;
    }
    ctx.putImageData(img, 0, 0);
    return cv;
  }
  function wheel(cfg) {
    var S = 124, dpr = Math.min(2, global.devicePixelRatio || 1), PS = Math.round(S * dpr);
    var cv = h('canvas', { class: 'wheel-cv', width: PS, height: PS, 'aria-label': cfg.label + ' color wheel' });
    cv.style.width = S + 'px'; cv.style.height = S + 'px';
    var ctx = cv.getContext('2d'), base = wheelBase(PS);
    var R = PS / 2 - 3 * dpr;
    var info = h('span', { class: 'wheel-info', text: '' });
    var master = h('input', { type: 'range', min: -100, max: 100, step: 1, 'aria-label': cfg.label + ' master' });
    var get = function () { return CL.getPath(P(), cfg.path); };
    function draw() {
      var w = get();
      ctx.clearRect(0, 0, PS, PS); ctx.drawImage(base, 0, 0);
      var cx = PS / 2 + w.x * R, cy = PS / 2 - w.y * R;
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(PS / 2, 4 * dpr); ctx.lineTo(PS / 2, PS - 4 * dpr); ctx.moveTo(4 * dpr, PS / 2); ctx.lineTo(PS - 4 * dpr, PS / 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 6.5 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fill();
      ctx.lineWidth = 2 * dpr; ctx.strokeStyle = '#fff'; ctx.stroke();
      var amt = Math.min(1, Math.hypot(w.x, w.y)), hue = Math.round(((Math.atan2(w.y, w.x) / (2 * Math.PI) + 1) % 1) * 360);
      info.textContent = amt < 0.01 ? 'neutral' : hue + '°  ' + Math.round(amt * 100) + '%';
      master.style.setProperty('--lo', '50%');
      var p = (w.m * 100 + 100) / 200;
      master.style.setProperty('--lo', Math.min(50, p * 100) + '%'); master.style.setProperty('--hi', Math.max(50, p * 100) + '%');
    }
    var dragging = false;
    function setFromEvent(e) {
      var r = cv.getBoundingClientRect(), k = (S / 2) / (S / 2 - 3);
      var x = ((e.clientX - r.left) / r.width * 2 - 1) * k, y = -((e.clientY - r.top) / r.height * 2 - 1) * k;
      var len = Math.hypot(x, y); if (len > 1) { x /= len; y /= len; }
      var w = get(); w.x = x; w.y = y; draw(); CL.app.changed();
    }
    var lastTap = 0;
    cv.addEventListener('pointerdown', function (e) {
      var now = Date.now();
      if (now - lastTap < 350) { lastTap = 0; var w0 = get(); w0.x = 0; w0.y = 0; draw(); CL.app.changed(); CL.app.commit(); e.preventDefault(); return; }
      lastTap = now; dragging = true; cv.setPointerCapture(e.pointerId); setFromEvent(e); e.preventDefault();
    });
    cv.addEventListener('pointermove', function (e) { if (dragging) setFromEvent(e); });
    var end = function () { if (dragging) { dragging = false; CL.app.commit(); } };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    master.addEventListener('input', function () { get().m = parseFloat(master.value) / 100; draw(); CL.app.changed(); });
    master.addEventListener('change', function () { CL.app.commit(); });
    var reset = h('button', { class: 'mini', type: 'button', text: 'Reset', title: 'Reset ' + cfg.label });
    reset.addEventListener('click', function () { var w = get(); w.x = 0; w.y = 0; w.m = 0; ctl.sync(); CL.app.changed(); CL.app.commit(); });
    var el = h('div', { class: 'wheel' }, [
      h('div', { class: 'wheel-head' }, [h('b', { text: cfg.label }), reset]),
      cv, master, info
    ]);
    var ctl = { sync: function () { master.value = get().m * 100; draw(); } };
    reg(ctl); ctl.sync();
    return el;
  }

  /* ---------- curve editor ---------- */
  function curveEditor(opts) {
    var cv = h('canvas', { class: 'curve-cv', 'aria-label': 'Curve editor' });
    var read = h('div', { class: 'curve-read', text: 'Click to add a point · drag to move · double-click a point to remove' });
    var el = h('div', { class: 'curve' }, [cv, read]);
    var ctx = cv.getContext('2d'), src = null, drag = -1, hover = -1, dpr = 1, W = 0, H = 0, pad = 10;
    var px = function (x) { return pad + x * (W - 2 * pad); };
    var py = function (y) { return H - pad - y * (H - 2 * pad); };
    function size() {
      dpr = Math.min(2, global.devicePixelRatio || 1);
      var w = cv.clientWidth || 300; cv.width = Math.round(w * dpr); cv.height = Math.round(w * 0.78 * dpr);
      W = cv.width; H = cv.height; pad = 10 * dpr; draw();
    }
    function draw() {
      if (!src || !W) return;
      var pts = src.pts();
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#0d0e11'; ctx.fillRect(0, 0, W, H);
      if (src.bg === 'hue') {
        var g = ctx.createLinearGradient(px(0), 0, px(1), 0);
        for (var i = 0; i <= 12; i++) { var c = CL.hsv2rgb(i / 12, 0.9, 0.9); g.addColorStop(i / 12, 'rgba(' + (c[0] * 255 | 0) + ',' + (c[1] * 255 | 0) + ',' + (c[2] * 255 | 0) + ',0.30)'); }
        ctx.fillStyle = g; ctx.fillRect(pad, pad, W - 2 * pad, H - 2 * pad);
      } else if (src.bg === 'lum') {
        var g2 = ctx.createLinearGradient(px(0), 0, px(1), 0); g2.addColorStop(0, 'rgba(0,0,0,0.5)'); g2.addColorStop(1, 'rgba(255,255,255,0.25)');
        ctx.fillStyle = g2; ctx.fillRect(pad, pad, W - 2 * pad, H - 2 * pad);
      }
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,0.09)';
      for (var k = 0; k <= 4; k++) {
        ctx.beginPath(); ctx.moveTo(px(k / 4), py(0)); ctx.lineTo(px(k / 4), py(1)); ctx.moveTo(px(0), py(k / 4)); ctx.lineTo(px(1), py(k / 4)); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.setLineDash([4 * dpr, 4 * dpr]); ctx.beginPath();
      if (src.kind === 'diag') { ctx.moveTo(px(0), py(0)); ctx.lineTo(px(1), py(1)); } else { ctx.moveTo(px(0), py(0.5)); ctx.lineTo(px(1), py(0.5)); }
      ctx.stroke(); ctx.setLineDash([]);
      var lut = CL.buildCurveLUT(pts, 160);
      ctx.strokeStyle = src.color; ctx.lineWidth = 2 * dpr; ctx.beginPath();
      for (var j = 0; j < 160; j++) { var X = px(j / 159), Y = py(lut[j]); if (j) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }
      ctx.stroke();
      pts.forEach(function (q, idx) {
        ctx.beginPath(); ctx.arc(px(q.x), py(q.y), (idx === drag || idx === hover ? 6.5 : 5) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = idx === drag ? '#fff' : '#101114'; ctx.fill();
        ctx.lineWidth = 2 * dpr; ctx.strokeStyle = src.color; ctx.stroke();
      });
    }
    function toXY(e) {
      var r = cv.getBoundingClientRect();
      return { x: clamp(((e.clientX - r.left) / r.width * cv.width - pad) / (W - 2 * pad), 0, 1), y: clamp(1 - ((e.clientY - r.top) / r.height * cv.height - pad) / (H - 2 * pad), 0, 1) };
    }
    function nearest(e) {
      var r = cv.getBoundingClientRect(), mx = (e.clientX - r.left) / r.width * cv.width, my = (e.clientY - r.top) / r.height * cv.height, best = -1, bd = 14 * dpr;
      src.pts().forEach(function (q, i) { var d = Math.hypot(px(q.x) - mx, py(q.y) - my); if (d < bd) { bd = d; best = i; } });
      return best;
    }
    function readout(q) {
      if (!q) { read.textContent = 'Click to add a point · drag to move · double-click a point to remove'; return; }
      read.textContent = src.fmt ? src.fmt(q) : ('in ' + Math.round(q.x * 255) + '  →  out ' + Math.round(q.y * 255));
    }
    var lastDown = { t: 0, i: -2 };
    cv.addEventListener('pointerdown', function (e) {
      if (!src) return;
      var pts = src.pts(), i = nearest(e), now = Date.now();
      if (i > 0 && i < pts.length - 1 && lastDown.i >= 0 && now - lastDown.t < 380 && Math.abs(i - lastDown.i) === 0) {
        pts.splice(i, 1); drag = -1; lastDown = { t: 0, i: -2 }; draw(); readout(null); src.changed(true); e.preventDefault(); return;
      }
      lastDown = { t: now, i: i };
      if (i < 0) {
        var q = toXY(e); if (pts.length >= 24) return;
        pts.push(q); pts.sort(function (a, b) { return a.x - b.x; }); i = pts.indexOf(q);
        if (src.cyclic) { /* keep wrap continuity */ }
      }
      drag = i; cv.setPointerCapture(e.pointerId); draw(); readout(pts[i]); e.preventDefault();
    });
    cv.addEventListener('pointermove', function (e) {
      if (!src) return;
      var pts = src.pts();
      if (drag < 0) { var n = nearest(e); if (n !== hover) { hover = n; draw(); } return; }
      var p = toXY(e), q = pts[drag], last = pts.length - 1;
      if (drag === 0 || drag === last) {
        q.y = p.y;
        if (src.cyclic) { pts[0].y = p.y; pts[last].y = p.y; }
      } else {
        q.x = clamp(p.x, pts[drag - 1].x + 0.004, pts[drag + 1].x - 0.004); q.y = p.y;
      }
      draw(); readout(q); src.changed(false);
    });
    var end = function () { if (drag >= 0) { drag = -1; draw(); src.changed(true); } };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    cv.addEventListener('pointerleave', function () { hover = -1; draw(); });
    var ro = global.ResizeObserver ? new ResizeObserver(function () { size(); }) : null;
    if (ro) ro.observe(cv); else global.addEventListener('resize', size);
    return {
      el: el,
      setSource: function (s) { src = s; drag = -1; hover = -1; if (W) draw(); else size(); readout(null); },
      redraw: draw, size: size
    };
  }

  /* ---------- panels ---------- */
  ui.build = function () {
    var easy = document.getElementById('paneEasy'), wheels = document.getElementById('paneWheels'),
        curves = document.getElementById('paneCurves'), sec = document.getElementById('paneSecondary'),
        looks = document.getElementById('paneLooks');

    /* Easy */
    var autoRow = h('div', { class: 'row2' });
    var bAuto = h('button', { class: 'btn-s accent', type: 'button', text: 'Auto balance', title: 'Analyzes the current frame and suggests exposure, contrast and white balance' });
    var bReset = h('button', { class: 'btn-s', type: 'button', text: 'Reset grade' });
    bAuto.addEventListener('click', function () { CL.app.autoBalance(); });
    bReset.addEventListener('click', function () { CL.app.resetGrade(); });
    autoRow.appendChild(bAuto); autoRow.appendChild(bReset);
    easy.appendChild(autoRow);
    easy.appendChild(section('Light', [
      slider({ label: 'Exposure', path: 'exposure', min: -100, max: 100 }),
      slider({ label: 'Contrast', path: 'contrast', min: -100, max: 100 }),
      slider({ label: 'Highlights', path: 'highlights', min: -100, max: 100 }),
      slider({ label: 'Shadows', path: 'shadows', min: -100, max: 100 }),
      slider({ label: 'Fade', path: 'fade', min: 0, max: 100 })
    ]));
    easy.appendChild(section('Color', [
      slider({ label: 'Temperature', path: 'temp', min: -100, max: 100 }),
      slider({ label: 'Tint', path: 'tint', min: -100, max: 100 }),
      slider({ label: 'Saturation', path: 'saturation', min: -100, max: 100 }),
      slider({ label: 'Vibrance', path: 'vibrance', min: -100, max: 100 })
    ]));
    easy.appendChild(section('Finish', [
      slider({ label: 'Sharpen', path: 'sharpen', min: 0, max: 100 }),
      slider({ label: 'Vignette', path: 'vignette', min: -100, max: 100 }),
      slider({ label: 'Vignette size', path: 'vigSize', min: 0, max: 100 }),
      slider({ label: 'Vignette feather', path: 'vigSoft', min: 0, max: 100 }),
      slider({ label: 'Film grain', path: 'grain', min: 0, max: 100 }),
      slider({ label: 'Grade strength', path: 'mix', min: 0, max: 100 })
    ]));

    /* Wheels */
    var grid = h('div', { class: 'wheels' }, [
      wheel({ label: 'Lift', path: 'lift' }), wheel({ label: 'Gamma', path: 'gamma' }),
      wheel({ label: 'Gain', path: 'gain' }), wheel({ label: 'Offset', path: 'offset' })
    ]);
    wheels.appendChild(grid);
    wheels.appendChild(h('p', { class: 'hint', text: 'Drag the dot toward a color to tint that range. The slider under each wheel changes its brightness. Double-click a wheel to reset it.' }));
    wheels.appendChild(section('Primaries', [
      slider({ label: 'Contrast', path: 'contrast', min: -100, max: 100 }),
      slider({ label: 'Pivot', path: 'pivot', min: 0, max: 1, step: 0.005 }),
      slider({ label: 'Saturation', path: 'saturation', min: -100, max: 100 }),
      slider({ label: 'Hue', path: 'hue', min: -180, max: 180 }),
      slider({ label: 'Color boost', path: 'vibrance', min: -100, max: 100 }),
      slider({ label: 'Temperature', path: 'temp', min: -100, max: 100 }),
      slider({ label: 'Tint', path: 'tint', min: -100, max: 100 }),
      slider({ label: 'Shadows', path: 'shadows', min: -100, max: 100 }),
      slider({ label: 'Highlights', path: 'highlights', min: -100, max: 100 })
    ]));

    /* Curves */
    var curveChanged = function (commit) { CL.app.changed({ curves: true }); if (commit) CL.app.commit(); };
    var rgbEd = curveEditor(), hueEd = curveEditor();
    var rgbDefs = [
      { key: 'm', label: 'Master', color: '#e9e9ee' }, { key: 'r', label: 'Red', color: '#ff5a5a' },
      { key: 'g', label: 'Green', color: '#4cff7a' }, { key: 'b', label: 'Blue', color: '#5a8cff' }
    ];
    var hueDefs = [
      { key: 'hh', label: 'Hue vs Hue', color: '#ffffff', bg: 'hue', kind: 'flat', cyclic: true, fmt: function (q) { return 'hue ' + Math.round(q.x * 360) + '°  shift ' + Math.round((q.y - 0.5) * 120) + '°'; } },
      { key: 'hs', label: 'Hue vs Sat', color: '#ffd166', bg: 'hue', kind: 'flat', cyclic: true, fmt: function (q) { return 'hue ' + Math.round(q.x * 360) + '°  saturation ×' + (q.y * 2).toFixed(2); } },
      { key: 'hl', label: 'Hue vs Lum', color: '#9be7ff', bg: 'hue', kind: 'flat', cyclic: true, fmt: function (q) { return 'hue ' + Math.round(q.x * 360) + '°  brightness ×' + (q.y * 2).toFixed(2); } },
      { key: 'ls', label: 'Lum vs Sat', color: '#ff9bd2', bg: 'lum', kind: 'flat', cyclic: false, fmt: function (q) { return 'luma ' + Math.round(q.x * 100) + '%  saturation ×' + (q.y * 2).toFixed(2); } }
    ];
    var rgbSel = 'm', hueSel = 'hh';
    function rgbSource() {
      var d = rgbDefs.filter(function (x) { return x.key === rgbSel; })[0];
      return { pts: function () { return P().curves[rgbSel]; }, kind: 'diag', color: d.color, bg: 'none', changed: curveChanged };
    }
    function hueSource() {
      var d = hueDefs.filter(function (x) { return x.key === hueSel; })[0];
      return { pts: function () { return P().hueCurves[hueSel]; }, kind: d.kind, color: d.color, bg: d.bg, cyclic: d.cyclic, fmt: d.fmt, changed: curveChanged };
    }
    function chips(defs, onPick, getSel) {
      var wrap = h('div', { class: 'chips' });
      defs.forEach(function (d) {
        var b = h('button', { class: 'chip', type: 'button', text: d.label });
        b.addEventListener('click', function () { onPick(d.key); mark(); });
        wrap.appendChild(b); d.btn = b;
      });
      function mark() { defs.forEach(function (d) { d.btn.classList.toggle('on', d.key === getSel()); }); }
      mark();
      return { el: wrap, mark: mark };
    }
    var rgbChips = chips(rgbDefs, function (k) { rgbSel = k; rgbEd.setSource(rgbSource()); }, function () { return rgbSel; });
    var hueChips = chips(hueDefs, function (k) { hueSel = k; hueEd.setSource(hueSource()); }, function () { return hueSel; });
    var rgbReset = h('button', { class: 'mini', type: 'button', text: 'Reset this curve' });
    rgbReset.addEventListener('click', function () { P().curves[rgbSel] = CL.defaultCurves()[rgbSel]; rgbEd.redraw(); curveChanged(true); });
    var hueReset = h('button', { class: 'mini', type: 'button', text: 'Reset this curve' });
    hueReset.addEventListener('click', function () { P().hueCurves[hueSel] = CL.defaultHueCurves()[hueSel]; hueEd.redraw(); curveChanged(true); });
    var hueNames = ['Hue vs Hue', 'Hue vs Sat', 'Hue vs Lum'];
    var pickHue = h('button', { class: 'mini accent', type: 'button', text: 'Pick color from video' });
    pickHue.addEventListener('click', function () {
      if (hueSel === 'ls') { ui.toast('Picking works on the Hue curves. Choose Hue vs Hue, Hue vs Sat or Hue vs Lum.'); return; }
      CL.app.startPick('hue', function (rgb) {
        var hsv = CL.rgb2hsv(rgb[0], rgb[1], rgb[2]);
        if (hsv[1] < 0.04) { ui.toast('That spot is almost gray — pick a more colorful area.'); return; }
        var pts = P().hueCurves[hueSel], hu = hsv[0], span = 0.07, add = [hu - span, hu, hu + span];
        add.forEach(function (x) {
          x = ((x % 1) + 1) % 1;
          if (x < 0.01 || x > 0.99) return;
          if (pts.some(function (q) { return Math.abs(q.x - x) < 0.02; })) return;
          pts.push({ x: x, y: 0.5 });
        });
        pts.sort(function (a, b) { return a.x - b.x; });
        hueEd.redraw(); curveChanged(true);
        ui.toast('Points added — drag the middle one up or down.');
      });
    });
    curves.appendChild(section('RGB curves', [rgbChips.el, rgbEd.el, h('div', { class: 'row2' }, [rgbReset])]));
    curves.appendChild(section('Hue and luma curves', [hueChips.el, hueEd.el, h('div', { class: 'row2' }, [pickHue, hueReset]),
      h('p', { class: 'hint', text: 'A flat middle line means no change. Pull a point up or down to shift, boost or reduce that range.' })]));
    rgbEd.setSource(rgbSource()); hueEd.setSource(hueSource());
    ui.curveSync = function () { rgbEd.redraw(); hueEd.redraw(); rgbChips.mark(); hueChips.mark(); };
    ui.curveResize = function () { rgbEd.size(); hueEd.size(); };

    /* Secondary */
    var pickSec = h('button', { class: 'btn-s accent', type: 'button', text: 'Pick color from video' });
    pickSec.addEventListener('click', function () {
      CL.app.startPick('sec', function (rgb) {
        var hsv = CL.rgb2hsv(rgb[0], rgb[1], rgb[2]), l = CL.LUMA[0] * rgb[0] + CL.LUMA[1] * rgb[1] + CL.LUMA[2] * rgb[2], s = P().sec;
        s.on = true; s.hue = Math.round(hsv[0] * 360); s.width = 36; s.soft = 18;
        s.satMin = Math.max(0, +(hsv[1] - 0.3).toFixed(2)); s.satMax = Math.min(1, +(hsv[1] + 0.3).toFixed(2));
        s.lumMin = Math.max(0, +(l - 0.35).toFixed(2)); s.lumMax = Math.min(1, +(l + 0.35).toFixed(2));
        s.show = true; ui.syncAll(); CL.app.changed(); CL.app.commit();
        ui.toast('Color selected. Adjust below — turn off "Show selection" to see the result.');
      });
    });
    var secReset = h('button', { class: 'btn-s', type: 'button', text: 'Reset selection' });
    secReset.addEventListener('click', function () { P().sec = CL.defaultParams().sec; ui.syncAll(); CL.app.changed(); CL.app.commit(); });
    sec.appendChild(h('p', { class: 'hint', text: 'Pick one color in your clip (skin, sky, grass…) and change only that color. This works like the qualifier in DaVinci Resolve.' }));
    sec.appendChild(h('div', { class: 'row2' }, [pickSec, secReset]));
    sec.appendChild(h('div', { class: 'tgrow' }, [
      toggle({ label: 'Enable', path: 'sec.on' }), toggle({ label: 'Show selection', path: 'sec.show' }), toggle({ label: 'Invert', path: 'sec.invert' })
    ]));
    sec.appendChild(section('Select', [
      slider({ label: 'Hue', path: 'sec.hue', min: 0, max: 360, rainbow: true }),
      slider({ label: 'Hue width', path: 'sec.width', min: 1, max: 360 }),
      slider({ label: 'Hue softness', path: 'sec.soft', min: 0, max: 120 }),
      slider({ label: 'Saturation min', path: 'sec.satMin', min: 0, max: 100, scale: 100 }),
      slider({ label: 'Saturation max', path: 'sec.satMax', min: 0, max: 100, scale: 100 }),
      slider({ label: 'Brightness min', path: 'sec.lumMin', min: 0, max: 100, scale: 100 }),
      slider({ label: 'Brightness max', path: 'sec.lumMax', min: 0, max: 100, scale: 100 }),
      slider({ label: 'Edge softness', path: 'sec.lumSoft', min: 0, max: 50, scale: 100 })
    ]));
    sec.appendChild(section('Adjust the selection', [
      slider({ label: 'Hue shift', path: 'sec.aHue', min: -180, max: 180 }),
      slider({ label: 'Saturation', path: 'sec.aSat', min: -100, max: 100 }),
      slider({ label: 'Brightness', path: 'sec.aLum', min: -100, max: 100 })
    ]));

    /* Looks + LUT + presets */
    var lg = h('div', { class: 'looks' });
    CL.looks.forEach(function (lk) {
      var b = h('button', { class: 'look', type: 'button' }, [
        h('i', { style: 'background:linear-gradient(135deg,' + lk.sw[0] + ',' + lk.sw[1] + ')' }), h('span', { text: lk.name })
      ]);
      b.addEventListener('click', function () { CL.app.applyLook(lk); });
      lg.appendChild(b);
    });
    looks.appendChild(section('Looks', [h('p', { class: 'hint', text: 'One-click starting points. Fine-tune them in the other tabs, and use "Grade strength" to blend them with the original.' }), lg]));
    var lutName = h('span', { class: 'lut-name', text: 'No LUT loaded' });
    var lutBtn = h('button', { class: 'btn-s', type: 'button', text: 'Load .cube LUT' });
    var lutClr = h('button', { class: 'btn-s', type: 'button', text: 'Remove' });
    lutBtn.addEventListener('click', function () { document.getElementById('lutInput').click(); });
    lutClr.addEventListener('click', function () { CL.app.clearLut(); });
    ui.setLutName = function (n) { lutName.textContent = n || 'No LUT loaded'; lutClr.disabled = !n; };
    ui.setLutName(null);
    looks.appendChild(section('LUT', [
      h('p', { class: 'hint', text: 'Load a 3D .cube LUT (for example a camera log-to-Rec.709 LUT or a creative look). It is applied after your grade.' }),
      h('div', { class: 'row2' }, [lutBtn, lutClr]), lutName,
      slider({ label: 'LUT intensity', path: 'lutIntensity', min: 0, max: 100 })
    ]));
  };
})(window);
