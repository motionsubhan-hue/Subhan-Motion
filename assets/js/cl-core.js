/* Subhan Motion — Color Lab
   core: parameter model, color math, spline curves, .cube LUT helpers, looks */
(function (global) {
  'use strict';
  var CL = (global.CL = global.CL || {});

  CL.MAX_SECONDS = 60;
  CL.DURATION_TOLERANCE = 0.06;
  CL.LUMA = [0.2126, 0.7152, 0.0722];

  var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
  CL.clamp = clamp;
  CL.clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  CL.getPath = function (o, path) {
    var k = path.split('.');
    for (var i = 0; i < k.length; i++) { if (o == null) return undefined; o = o[k[i]]; }
    return o;
  };
  CL.setPath = function (o, path, val) {
    var k = path.split('.');
    for (var i = 0; i < k.length - 1; i++) o = o[k[i]];
    o[k[k.length - 1]] = val;
  };

  /* ---------- colour conversions (match the GLSL versions) ---------- */
  CL.hsv2rgb = function (h, s, v) {
    h = ((h % 1) + 1) % 1;
    var i = Math.floor(h * 6), f = h * 6 - i;
    var p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    switch (i % 6) {
      case 0: return [v, t, p];
      case 1: return [q, v, p];
      case 2: return [p, v, t];
      case 3: return [p, q, v];
      case 4: return [t, p, v];
      default: return [v, p, q];
    }
  };
  CL.rgb2hsv = function (r, g, b) {
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d > 1e-9) {
      if (mx === r) h = ((g - b) / d) % 6;
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6; if (h < 0) h += 1;
    }
    return [h, mx <= 0 ? 0 : d / mx, mx];
  };

  /* A wheel puck is stored as {x,y,m}: x,y inside the unit disc (y up), m = master (-1..1).
     hueDeg: 0 red, 60 yellow, 120 green, 180 cyan, 240 blue, 300 magenta */
  CL.puck = function (hueDeg, amt, m) {
    var a = hueDeg * Math.PI / 180;
    return { x: Math.cos(a) * amt, y: Math.sin(a) * amt, m: m || 0 };
  };
  CL.wheelTint = function (w) {
    var r = Math.min(1, Math.hypot(w.x, w.y));
    if (r < 1e-6) return [0, 0, 0];
    var h = Math.atan2(w.y, w.x) / (2 * Math.PI); if (h < 0) h += 1;
    var c = CL.hsv2rgb(h, 1, 1), mean = (c[0] + c[1] + c[2]) / 3;
    return [(c[0] - mean) * r, (c[1] - mean) * r, (c[2] - mean) * r];
  };

  /* ---------- default parameters ---------- */
  CL.defaultCurves = function () {
    var id = function () { return [{ x: 0, y: 0 }, { x: 1, y: 1 }]; };
    return { m: id(), r: id(), g: id(), b: id() };
  };
  CL.defaultHueCurves = function () {
    var flat = function () { return [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }]; };
    return { hh: flat(), hs: flat(), hl: flat(), ls: flat() };
  };
  CL.defaultParams = function () {
    return {
      v: 1,
      exposure: 0, contrast: 0, pivot: 0.435, saturation: 0, vibrance: 0, hue: 0,
      temp: 0, tint: 0, highlights: 0, shadows: 0, fade: 0,
      sharpen: 0, vignette: 0, vigSize: 50, vigSoft: 50, grain: 0, mix: 100,
      lift: { x: 0, y: 0, m: 0 }, gamma: { x: 0, y: 0, m: 0 },
      gain: { x: 0, y: 0, m: 0 }, offset: { x: 0, y: 0, m: 0 },
      curves: CL.defaultCurves(),
      hueCurves: CL.defaultHueCurves(),
      sec: {
        on: false, hue: 30, width: 40, soft: 20,
        satMin: 0.15, satMax: 1, satSoft: 0.1,
        lumMin: 0, lumMax: 1, lumSoft: 0.1,
        invert: false, show: false, aHue: 0, aSat: 0, aLum: 0
      },
      lutIntensity: 100
    };
  };

  var isObj = function (o) { return o && typeof o === 'object' && !Array.isArray(o); };
  var validPts = function (pts) {
    if (!Array.isArray(pts) || pts.length < 2 || pts.length > 40) return false;
    return pts.every(function (q) { return q && isFinite(q.x) && isFinite(q.y); });
  };
  /* merge untrusted/loaded params onto defaults, keeping only known keys */
  CL.mergeParams = function (base, src) {
    if (!isObj(src)) return base;
    Object.keys(base).forEach(function (k) {
      if (!(k in src)) return;
      if (k === 'curves' || k === 'hueCurves') {
        if (!isObj(src[k])) return;
        Object.keys(base[k]).forEach(function (c) {
          if (validPts(src[k][c])) {
            base[k][c] = src[k][c].map(function (q) { return { x: clamp(+q.x, 0, 1), y: clamp(+q.y, 0, 1) }; });
          }
        });
      } else if (isObj(base[k])) {
        Object.keys(base[k]).forEach(function (kk) {
          if (isObj(src[k]) && kk in src[k] && typeof src[k][kk] === typeof base[k][kk]) base[k][kk] = src[k][kk];
        });
      } else if (typeof src[k] === typeof base[k] && (typeof src[k] !== 'number' || isFinite(src[k]))) {
        base[k] = src[k];
      }
    });
    return base;
  };

  /* ---------- curves ---------- */
  CL.isIdentity = function (pts, kind) {
    if (!pts || pts.length < 2) return true;
    for (var i = 0; i < pts.length; i++) {
      var target = kind === 'diag' ? pts[i].x : 0.5;
      if (Math.abs(pts[i].y - target) > 0.0015) return false;
    }
    return true;
  };
  CL.curvesActive = function (p) {
    var c = p.curves;
    return !(CL.isIdentity(c.m, 'diag') && CL.isIdentity(c.r, 'diag') && CL.isIdentity(c.g, 'diag') && CL.isIdentity(c.b, 'diag'));
  };
  CL.hueCurvesActive = function (p) {
    var c = p.hueCurves;
    return !(CL.isIdentity(c.hh, 'flat') && CL.isIdentity(c.hs, 'flat') && CL.isIdentity(c.hl, 'flat') && CL.isIdentity(c.ls, 'flat'));
  };

  /* Monotone cubic (Fritsch–Carlson) — smooth, never overshoots between points. */
  CL.buildCurveLUT = function (points, n) {
    var pts = points.slice().sort(function (a, b) { return a.x - b.x; });
    var m = pts.length, out = new Float32Array(n), i, k;
    if (m === 0) { for (k = 0; k < n; k++) out[k] = k / (n - 1); return out; }
    if (m === 1) { out.fill(clamp(pts[0].y, 0, 1)); return out; }
    var xs = pts.map(function (q) { return q.x; }), ys = pts.map(function (q) { return q.y; });
    var d = [], t = new Array(m);
    for (i = 0; i < m - 1; i++) { var dx = xs[i + 1] - xs[i]; d[i] = dx > 1e-9 ? (ys[i + 1] - ys[i]) / dx : 0; }
    t[0] = d[0]; t[m - 1] = d[m - 2];
    for (i = 1; i < m - 1; i++) t[i] = (d[i - 1] * d[i] <= 0) ? 0 : (d[i - 1] + d[i]) / 2;
    for (i = 0; i < m - 1; i++) {
      if (Math.abs(d[i]) < 1e-12) { t[i] = 0; t[i + 1] = 0; continue; }
      var a = t[i] / d[i], b = t[i + 1] / d[i], s2 = a * a + b * b;
      if (s2 > 9) { var tau = 3 / Math.sqrt(s2); t[i] = tau * a * d[i]; t[i + 1] = tau * b * d[i]; }
    }
    var seg = 0;
    for (k = 0; k < n; k++) {
      var x = k / (n - 1);
      if (x <= xs[0]) { out[k] = clamp(ys[0], 0, 1); continue; }
      if (x >= xs[m - 1]) { out[k] = clamp(ys[m - 1], 0, 1); continue; }
      while (seg < m - 2 && x > xs[seg + 1]) seg++;
      var h = xs[seg + 1] - xs[seg], s = (x - xs[seg]) / h, ss = s * s, sss = ss * s;
      var v = (2 * sss - 3 * ss + 1) * ys[seg] + (sss - 2 * ss + s) * h * t[seg] +
              (-2 * sss + 3 * ss) * ys[seg + 1] + (sss - ss) * h * t[seg + 1];
      out[k] = clamp(v, 0, 1);
    }
    return out;
  };

  /* 4 rows x 256 entries packed as 16-bit (R = high byte, G = low byte) in an RGBA8 texture */
  CL.packRows = function (rows) {
    var out = new Uint8Array(256 * 4 * 4);
    rows.forEach(function (row, r) {
      for (var i = 0; i < 256; i++) {
        var v16 = Math.round(clamp(row[i], 0, 1) * 65535), o = (r * 256 + i) * 4;
        out[o] = v16 >> 8; out[o + 1] = v16 & 255; out[o + 2] = 0; out[o + 3] = 255;
      }
    });
    return out;
  };
  CL.curveTextureData = function (p) {
    var c = p.curves;
    return CL.packRows([c.m, c.r, c.g, c.b].map(function (pts) { return CL.buildCurveLUT(pts, 256); }));
  };
  CL.hueTextureData = function (p) {
    var c = p.hueCurves;
    return CL.packRows([c.hh, c.hs, c.hl, c.ls].map(function (pts) { return CL.buildCurveLUT(pts, 256); }));
  };

  /* ---------- uniforms for the grading shader ---------- */
  CL.buildUniforms = function (p, ctx) {
    ctx = ctx || {};
    var L = CL.LUMA, bake = !!ctx.bake;
    var t = p.temp / 100, s = p.tint / 100;
    var wb = [1 + 0.4 * t + 0.08 * s, 1 - 0.25 * s, 1 - 0.4 * t + 0.08 * s];
    var k = wb[0] * L[0] + wb[1] * L[1] + wb[2] * L[2];
    wb = wb.map(function (v) { return v / k; });
    var lt = CL.wheelTint(p.lift), gm = CL.wheelTint(p.gamma), gn = CL.wheelTint(p.gain), of = CL.wheelTint(p.offset);
    var idx = [0, 1, 2];
    var sec = p.sec;
    var lutN = ctx.lutSize || 2;
    return {
      uA: [p.exposure / 50, 1 + (p.contrast / 100) * 0.95, p.pivot, 1 + p.saturation / 100],
      uB: [p.vibrance / 100, p.hue * Math.PI / 180, p.fade / 100, bake ? 0 : p.sharpen / 100],
      uC: [p.shadows / 100, p.highlights / 100, bake ? 0 : p.grain / 100, p.mix / 100],
      uWB: wb,
      uVig: [bake ? 0 : p.vignette / 100, 0.15 + 0.75 * (p.vigSize / 100), 0.05 + 0.75 * (p.vigSoft / 100), 0],
      uLift: idx.map(function (i) { return p.lift.m * 0.25 + lt[i] * 0.20; }),
      uGamma: idx.map(function (i) { return Math.max(0.2, Math.pow(2, p.gamma.m) * (1 + gm[i] * 0.6)); }),
      uGain: idx.map(function (i) { return Math.pow(2, p.gain.m) * (1 + gn[i] * 0.5); }),
      uOffset: idx.map(function (i) { return p.offset.m * 0.1 + of[i] * 0.08; }),
      uFlags: [CL.curvesActive(p) ? 1 : 0, CL.hueCurvesActive(p) ? 1 : 0, ctx.hasLut ? 1 : 0, ctx.split || 0],
      uLutInfo: [lutN, p.lutIntensity / 100, 0, 0],
      uSec0: [sec.on ? 1 : 0, sec.hue / 360, sec.width / 720, Math.max(0.002, sec.soft / 360)],
      uSec1: [sec.satMin, sec.satMax, Math.max(0.002, sec.satSoft), 0],
      uSec2: [sec.lumMin, sec.lumMax, Math.max(0.002, sec.lumSoft), sec.invert ? 1 : 0],
      uSec3: [sec.aHue / 360, 1 + sec.aSat / 100, sec.aLum / 50, sec.show ? 1 : 0],
      uStop: ctx.stop ? 1 : 0,
      uBake: bake ? 1 : 0,
      uTexel: [1 / (ctx.vw || 1920), 1 / (ctx.vh || 1080)],
      uAspect: ctx.aspect || 1,
      uTime: ctx.time || 0
    };
  };

  /* ---------- .cube 3D LUT ---------- */
  CL.parseCube = function (text) {
    var lines = text.split(/\r?\n/), N = 0, is1D = false, title = '', data = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line || line[0] === '#') continue;
      var up = line.toUpperCase();
      if (up.indexOf('TITLE') === 0) { title = line.slice(5).trim().replace(/^"|"$/g, ''); continue; }
      if (up.indexOf('LUT_3D_SIZE') === 0) { N = parseInt(line.split(/\s+/)[1], 10); continue; }
      if (up.indexOf('LUT_1D_SIZE') === 0) { is1D = true; continue; }
      if (up.indexOf('DOMAIN_') === 0 || up.indexOf('LUT_') === 0) continue;
      if (/^[-+0-9.]/.test(line)) {
        var p = line.split(/\s+/);
        if (p.length >= 3) {
          var r = +p[0], g = +p[1], b = +p[2];
          if (isFinite(r) && isFinite(g) && isFinite(b)) data.push(r, g, b);
        }
      }
    }
    if (is1D && !N) throw new Error('This is a 1D LUT. Please use a 3D .cube LUT (LUT_3D_SIZE).');
    if (!N || N < 2 || N > 129) throw new Error('Not a valid 3D .cube LUT file.');
    if (data.length !== N * N * N * 3) throw new Error('The LUT data is incomplete or damaged.');
    return { size: N, data: Float32Array.from(data), title: title };
  };
  /* resample a LUT to a smaller cube so the atlas texture always fits in GPU limits */
  CL.resampleLut = function (lut, M) {
    var N = lut.size, d = lut.data;
    if (N <= M) return lut;
    var out = new Float32Array(M * M * M * 3);
    var at = function (r, g, b, c) { return d[((b * N + g) * N + r) * 3 + c]; };
    for (var b = 0; b < M; b++) for (var g = 0; g < M; g++) for (var r = 0; r < M; r++) {
      var fr = r / (M - 1) * (N - 1), fg = g / (M - 1) * (N - 1), fb = b / (M - 1) * (N - 1);
      var r0 = Math.floor(fr), g0 = Math.floor(fg), b0 = Math.floor(fb);
      var r1 = Math.min(N - 1, r0 + 1), g1 = Math.min(N - 1, g0 + 1), b1 = Math.min(N - 1, b0 + 1);
      var tr = fr - r0, tg = fg - g0, tb = fb - b0;
      for (var c = 0; c < 3; c++) {
        var c00 = at(r0, g0, b0, c) * (1 - tr) + at(r1, g0, b0, c) * tr;
        var c10 = at(r0, g1, b0, c) * (1 - tr) + at(r1, g1, b0, c) * tr;
        var c01 = at(r0, g0, b1, c) * (1 - tr) + at(r1, g0, b1, c) * tr;
        var c11 = at(r0, g1, b1, c) * (1 - tr) + at(r1, g1, b1, c) * tr;
        out[((b * M + g) * M + r) * 3 + c] = (c00 * (1 - tg) + c10 * tg) * (1 - tb) + (c01 * (1 - tg) + c11 * tg) * tb;
      }
    }
    return { size: M, data: out, title: lut.title };
  };
  /* atlas: width N*N, height N. pixel (x = b*N + r, y = g) */
  CL.lutAtlas = function (lut) {
    var N = lut.size, W = N * N, H = N, out = new Uint8Array(W * H * 4);
    for (var b = 0; b < N; b++) for (var g = 0; g < N; g++) for (var r = 0; r < N; r++) {
      var s = ((b * N + g) * N + r) * 3, o = (g * W + b * N + r) * 4;
      out[o] = Math.round(clamp(lut.data[s], 0, 1) * 255);
      out[o + 1] = Math.round(clamp(lut.data[s + 1], 0, 1) * 255);
      out[o + 2] = Math.round(clamp(lut.data[s + 2], 0, 1) * 255);
      out[o + 3] = 255;
    }
    return { size: N, width: W, height: H, data: out };
  };
  CL.writeCube = function (N, readPixel, title) {
    var lines = ['# Created with Subhan Motion Color Lab', 'TITLE "' + (title || 'Subhan Motion Grade') + '"',
                 'LUT_3D_SIZE ' + N, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0', ''];
    for (var b = 0; b < N; b++) for (var g = 0; g < N; g++) for (var r = 0; r < N; r++) {
      var px = readPixel(r, g, b);
      lines.push((px[0] / 255).toFixed(6) + ' ' + (px[1] / 255).toFixed(6) + ' ' + (px[2] / 255).toFixed(6));
    }
    return lines.join('\n') + '\n';
  };

  /* ---------- frame statistics for the auto tools ---------- */
  CL.frameStats = function (data) {
    var n = data.length / 4, hist = new Uint32Array(256), sr = 0, sg = 0, sb = 0;
    for (var i = 0; i < data.length; i += 4) {
      var r = data[i], g = data[i + 1], b = data[i + 2];
      sr += r; sg += g; sb += b;
      hist[Math.round(CL.LUMA[0] * r + CL.LUMA[1] * g + CL.LUMA[2] * b)]++;
    }
    var pct = function (q) { var acc = 0, tgt = q * n; for (var k = 0; k < 256; k++) { acc += hist[k]; if (acc >= tgt) return k / 255; } return 1; };
    return { r: sr / n / 255, g: sg / n / 255, b: sb / n / 255, p2: pct(0.02), p50: pct(0.5), p98: pct(0.98) };
  };
  CL.autoParams = function (stats, base) {
    var p = CL.clone(base), lin = function (x) { return Math.pow(x, 2.2); };
    var stops = Math.log(lin(0.45) / lin(Math.max(0.03, stats.p50))) / Math.LN2;
    p.exposure = Math.round(clamp(stops * 0.7, -1.5, 1.5) * 50);
    var range = Math.max(0.05, stats.p98 - stats.p2);
    p.contrast = Math.round(clamp((0.88 / range - 1) * 60, 0, 45));
    var mean = (stats.r + stats.g + stats.b) / 3 + 1e-4;
    p.temp = Math.round(clamp((stats.b - stats.r) / mean * 120, -35, 35) * 0.7);
    p.tint = Math.round(clamp((stats.g - (stats.r + stats.b) / 2) / mean * 120, -25, 25) * 0.7);
    return p;
  };

  /* ---------- looks (one-click starting points) ---------- */
  CL.looks = [
    { name: 'Clean Pop', sw: ['#ff7a59', '#ffd166'], set: function (p) { p.contrast = 14; p.saturation = 10; p.vibrance = 25; p.sharpen = 25; p.highlights = -10; p.shadows = 10; } },
    { name: 'Teal & Orange', sw: ['#0f8b8d', '#ff9f1c'], set: function (p) { p.contrast = 18; p.saturation = 8; p.vignette = -25; p.fade = 6; p.lift = CL.puck(185, 0.5); p.gain = CL.puck(28, 0.4); } },
    { name: 'Cinematic Cool', sw: ['#1d3557', '#a8dadc'], set: function (p) { p.contrast = 22; p.saturation = -8; p.vignette = -35; p.shadows = -10; p.lift = CL.puck(215, 0.35); p.gamma = CL.puck(205, 0.12); p.gain = CL.puck(195, 0.1); } },
    { name: 'Warm Film', sw: ['#c1121f', '#fdf0d5'], set: function (p) { p.temp = 12; p.contrast = 8; p.saturation = -4; p.fade = 14; p.grain = 20; p.vignette = -15; p.highlights = -10; p.lift = CL.puck(25, 0.15); p.gamma = CL.puck(30, 0.12); p.gain = CL.puck(35, 0.3); } },
    { name: 'Golden Hour', sw: ['#f77f00', '#fcbf49'], set: function (p) { p.temp = 38; p.tint = 5; p.contrast = 8; p.saturation = 10; p.highlights = -12; p.vignette = -14; p.gain = CL.puck(35, 0.3); } },
    { name: 'Moody Matte', sw: ['#2b2d42', '#8d99ae'], set: function (p) { p.fade = 30; p.contrast = 10; p.saturation = -8; p.shadows = 6; p.vignette = -20; p.lift = CL.puck(220, 0.18); } },
    { name: 'Bleach Bypass', sw: ['#6c757d', '#dee2e6'], set: function (p) { p.saturation = -45; p.contrast = 32; p.shadows = -8; p.sharpen = 25; p.grain = 10; p.vignette = -15; } },
    { name: 'Vintage Fade', sw: ['#bc6c25', '#fefae0'], set: function (p) { p.fade = 38; p.saturation = -18; p.temp = 14; p.tint = 6; p.contrast = -6; p.grain = 26; p.vignette = -22; p.lift = CL.puck(40, 0.2); } },
    { name: 'Vibrant Travel', sw: ['#06d6a0', '#ffd166'], set: function (p) { p.saturation = 22; p.vibrance = 30; p.contrast = 12; p.sharpen = 25; p.highlights = -10; p.shadows = 12; } },
    { name: 'Neon Night', sw: ['#7b2cbf', '#ff4d9d'], set: function (p) { p.contrast = 25; p.saturation = 20; p.vibrance = 20; p.shadows = -12; p.vignette = -30; p.lift = CL.puck(270, 0.35); p.gain = CL.puck(320, 0.2); } },
    { name: 'Black & White', sw: ['#111111', '#f5f5f5'], set: function (p) { p.saturation = -100; p.contrast = 35; p.grain = 12; p.vignette = -18; p.highlights = -6; } }
  ];
  CL.applyLook = function (look) {
    var p = CL.defaultParams();
    look.set(p);
    return p;
  };
})(window);
