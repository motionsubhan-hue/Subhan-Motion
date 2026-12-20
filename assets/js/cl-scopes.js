/* Subhan Motion — Color Lab | video scopes computed from the graded frame */
(function (global) {
  'use strict';
  var CL = (global.CL = global.CL || {});

  function Scopes(canvases) {
    this.c = canvases; // {wave, parade, vector, hist}
    this.ctx = {};
    for (var k in canvases) if (canvases[k]) this.ctx[k] = canvases[k].getContext('2d');
    if (canvases.wave) { canvases.wave.width = 320; canvases.wave.height = 256; }
    if (canvases.parade) { canvases.parade.width = 480; canvases.parade.height = 256; }
    if (canvases.vector) { canvases.vector.width = 256; canvases.vector.height = 256; }
    if (canvases.hist) { canvases.hist.width = 256; canvases.hist.height = 160; }
  }
  CL.Scopes = Scopes;

  var L = CL.LUMA;

  /* Rec.709 colour difference of an RGB triple (0..1): Cb, Cr in -0.5..0.5 */
  function cbcr(r, g, b) {
    var y = L[0] * r + L[1] * g + L[2] * b;
    return [(b - y) / 1.8556, (r - y) / 1.5748];
  }
  Scopes.cbcr = cbcr;

  Scopes.prototype.update = function (px, w, h, wanted) {
    if (!px) return;
    wanted = wanted || { wave: 1, parade: 1, vector: 1, hist: 1 };
    if (wanted.wave && this.ctx.wave) this._wave(px, w, h);
    if (wanted.parade && this.ctx.parade) this._parade(px, w, h);
    if (wanted.vector && this.ctx.vector) this._vector(px, w, h);
    if (wanted.hist && this.ctx.hist) this._hist(px, w, h);
  };

  function grid(ctx, W, H, rows) {
    ctx.save();
    ctx.lineWidth = 1;
    for (var i = 0; i <= rows; i++) {
      var y = Math.round(H - (i / rows) * (H - 1)) + 0.5;
      ctx.strokeStyle = i === 0 || i === rows ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    ctx.restore();
  }

  Scopes.prototype._wave = function (px, w, h) {
    var cv = this.c.wave, ctx = this.ctx.wave, W = cv.width, H = cv.height;
    var acc = new Uint16Array(W * 256), i, x, y;
    for (i = 0; i < px.length; i += 4) {
      x = ((i >> 2) % w); x = Math.min(W - 1, Math.floor(x * W / w));
      y = Math.round(L[0] * px[i] + L[1] * px[i + 1] + L[2] * px[i + 2]);
      acc[y * W + x]++;
    }
    var img = ctx.createImageData(W, H), d = img.data, k = 48 / h;
    for (y = 0; y < 256; y++) {
      var row = (255 - y) * W;
      for (x = 0; x < W; x++) {
        var n = acc[y * W + x];
        if (!n) continue;
        var v = Math.min(1, Math.pow(n * k, 0.55)), o = (row + x) * 4;
        d[o] = 140 * v + 20; d[o + 1] = 255 * v; d[o + 2] = 170 * v + 20; d[o + 3] = 255 * Math.min(1, v * 1.4 + 0.05);
      }
    }
    ctx.clearRect(0, 0, W, H);
    ctx.putImageData(img, 0, 0);
    grid(ctx, W, H, 4);
  };

  Scopes.prototype._parade = function (px, w, h) {
    var cv = this.c.parade, ctx = this.ctx.parade, W = cv.width, H = cv.height, CW = W / 3;
    var acc = [new Uint16Array(CW * 256), new Uint16Array(CW * 256), new Uint16Array(CW * 256)], i, x, c, y;
    for (i = 0; i < px.length; i += 4) {
      x = Math.min(CW - 1, Math.floor(((i >> 2) % w) * CW / w));
      for (c = 0; c < 3; c++) acc[c][px[i + c] * CW + x]++;
    }
    var img = ctx.createImageData(W, H), d = img.data, k = 48 / h;
    var col = [[255, 80, 80], [80, 255, 110], [90, 140, 255]];
    for (c = 0; c < 3; c++) {
      for (y = 0; y < 256; y++) {
        var row = (255 - y) * W + c * CW;
        for (x = 0; x < CW; x++) {
          var n = acc[c][y * CW + x];
          if (!n) continue;
          var v = Math.min(1, Math.pow(n * k, 0.55)), o = (row + x) * 4;
          d[o] = col[c][0] * v; d[o + 1] = col[c][1] * v; d[o + 2] = col[c][2] * v; d[o + 3] = 255 * Math.min(1, v * 1.4 + 0.05);
        }
      }
    }
    ctx.clearRect(0, 0, W, H);
    ctx.putImageData(img, 0, 0);
    grid(ctx, W, H, 4);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.moveTo(CW + 0.5, 0); ctx.lineTo(CW + 0.5, H); ctx.moveTo(2 * CW + 0.5, 0); ctx.lineTo(2 * CW + 0.5, H); ctx.stroke();
  };

  Scopes.prototype._vector = function (px, w, h) {
    var cv = this.c.vector, ctx = this.ctx.vector, S = cv.width, R = S / 2 - 4;
    var acc = new Uint16Array(S * S), i, n = px.length / 4;
    for (i = 0; i < px.length; i += 4) {
      var cc = cbcr(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255);
      var x = Math.round(S / 2 + cc[0] * 2 * R), y = Math.round(S / 2 - cc[1] * 2 * R);
      if (x >= 0 && x < S && y >= 0 && y < S) acc[y * S + x]++;
    }
    var img = ctx.createImageData(S, S), d = img.data, k = 2600 / n;
    var vv = new Float32Array(S * S), j;
    for (i = 0; i < acc.length; i++) if (acc[i]) vv[i] = Math.min(1, Math.pow(acc[i] * k / 20, 0.5) + 0.35);
    // dilate so single-bin colours (flat areas) show as soft blobs instead of 1px dots
    for (y = 1; y < S - 1; y++) for (x = 1; x < S - 1; x++) {
      j = y * S + x;
      var m = vv[j];
      var nb = Math.max(vv[j - 1], vv[j + 1], vv[j - S], vv[j + S]);
      var dg = Math.max(vv[j - S - 1], vv[j - S + 1], vv[j + S - 1], vv[j + S + 1]);
      m = Math.max(m, nb * 0.75, dg * 0.5);
      if (m > 0.02) { var o = j * 4; d[o] = 120 * m + 30; d[o + 1] = 255 * m; d[o + 2] = 190 * m + 20; d[o + 3] = 255 * Math.min(1, m * 1.3); }
    }
    ctx.clearRect(0, 0, S, S);
    // graticule first so the data sits on top
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1;
    [R, R * 0.75, R * 0.5, R * 0.25].forEach(function (r) { ctx.beginPath(); ctx.arc(S / 2, S / 2, r, 0, Math.PI * 2); ctx.stroke(); });
    ctx.beginPath(); ctx.moveTo(S / 2, S / 2 - R); ctx.lineTo(S / 2, S / 2 + R); ctx.moveTo(S / 2 - R, S / 2); ctx.lineTo(S / 2 + R, S / 2); ctx.stroke();
    // skin tone line (~123 deg)
    ctx.strokeStyle = 'rgba(255,190,120,0.55)';
    var a = 123 * Math.PI / 180;
    ctx.beginPath(); ctx.moveTo(S / 2, S / 2); ctx.lineTo(S / 2 + Math.cos(a) * R, S / 2 - Math.sin(a) * R); ctx.stroke();
    // 75% colour targets
    var targets = [['R', 1, 0, 0], ['Y', 1, 1, 0], ['G', 0, 1, 0], ['C', 0, 1, 1], ['B', 0, 0, 1], ['M', 1, 0, 1]];
    ctx.font = '10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    targets.forEach(function (t) {
      var q = cbcr(t[1] * 0.75, t[2] * 0.75, t[3] * 0.75), tx = S / 2 + q[0] * 2 * R, ty = S / 2 - q[1] * 2 * R;
      ctx.strokeStyle = 'rgba(' + t[1] * 255 + ',' + t[2] * 255 + ',' + t[3] * 255 + ',0.75)';
      ctx.strokeRect(tx - 7, ty - 7, 14, 14);
    });
    ctx.restore();
    var tmp = document.createElement('canvas'); tmp.width = S; tmp.height = S;
    tmp.getContext('2d').putImageData(img, 0, 0);
    ctx.drawImage(tmp, 0, 0);
  };

  Scopes.prototype._hist = function (px, w, h) {
    var cv = this.c.hist, ctx = this.ctx.hist, W = cv.width, H = cv.height;
    var hr = new Uint32Array(256), hg = new Uint32Array(256), hb = new Uint32Array(256), hl = new Uint32Array(256), i;
    for (i = 0; i < px.length; i += 4) {
      hr[px[i]]++; hg[px[i + 1]]++; hb[px[i + 2]]++;
      hl[Math.round(L[0] * px[i] + L[1] * px[i + 1] + L[2] * px[i + 2])]++;
    }
    var mx = 1;
    for (i = 1; i < 255; i++) mx = Math.max(mx, hr[i], hg[i], hb[i], hl[i]);
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    var series = [[hr, 'rgba(255,70,70,0.65)'], [hg, 'rgba(70,255,100,0.65)'], [hb, 'rgba(80,130,255,0.65)']];
    series.forEach(function (s) {
      ctx.fillStyle = s[1];
      for (var x = 0; x < 256; x++) {
        var v = Math.min(1, Math.sqrt(s[0][x] / mx)), bh = Math.round(v * (H - 4));
        ctx.fillRect(x, H - bh, 1, bh);
      }
    });
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1; ctx.beginPath();
    for (var x = 0; x < 256; x++) {
      var v = Math.min(1, Math.sqrt(hl[x] / mx)), y = H - Math.round(v * (H - 4));
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    for (i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(i * 64 + 0.5, 0); ctx.lineTo(i * 64 + 0.5, H); ctx.stroke(); }
  };
})(window);
