/* Subhan Motion — Color Lab | application controller */
(function (global) {
  'use strict';
  var CL = (global.CL = global.CL || {});
  var $ = function (id) { return document.getElementById(id); };
  var clamp = CL.clamp;

  var App = (CL.app = {
    params: CL.defaultParams(), video: null, canvas: null, renderer: null, scopes: null,
    hasVideo: false, fileName: 'clip', fps: 30, exporting: false, splitPos: 0.5, compare: false, holdOrig: false,
    lutName: null, curvesDirty: true, frame: 0, pick: null
  });

  var hist = [], histIdx = -1, drawQueued = false, scopeQueued = false, lastScopeAt = 0, objectUrl = null;
  var scopeMode = 'wave', exportCtl = null, lastResultUrl = null, playing = false;

  var fmtTime = function (t) {
    t = Math.max(0, t || 0);
    var m = Math.floor(t / 60), s = t - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  };
  var download = function (blob, name) {
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 4000);
  };
  var baseName = function () { return (App.fileName || 'clip').replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '_').slice(0, 40) || 'clip'; };

  /* ---------- history ---------- */
  function updateHistoryButtons() { $('btnUndo').disabled = histIdx <= 0; $('btnRedo').disabled = histIdx >= hist.length - 1; }
  App.commit = function () {
    var s = JSON.stringify(App.params);
    if (hist[histIdx] === s) return;
    hist.length = histIdx + 1; hist.push(s);
    if (hist.length > 80) hist.shift();
    histIdx = hist.length - 1; updateHistoryButtons();
  };
  function restore(s) {
    App.params = CL.mergeParams(CL.defaultParams(), JSON.parse(s));
    App.curvesDirty = true; CL.ui.syncAll(); CL.ui.curveSync(); scheduleDraw(); scheduleScopes(); updateHistoryButtons();
  }
  App.undo = function () { if (histIdx > 0) { histIdx--; restore(hist[histIdx]); } };
  App.redo = function () { if (histIdx < hist.length - 1) { histIdx++; restore(hist[histIdx]); } };

  App.changed = function (o) {
    if (o && o.curves) App.curvesDirty = true;
    scheduleDraw(); scheduleScopes();
  };
  App.setParams = function (p) {
    App.params = p; App.curvesDirty = true;
    CL.ui.syncAll(); CL.ui.curveSync(); App.changed(); App.commit();
  };
  App.applyLook = function (lk) {
    var p = CL.applyLook(lk); p.lutIntensity = App.params.lutIntensity;
    App.setParams(p); CL.ui.toast('Look applied: ' + lk.name);
  };
  App.resetGrade = function () {
    var p = CL.defaultParams(); p.lutIntensity = App.params.lutIntensity; App.setParams(p);
  };

  /* ---------- GPU state + drawing ---------- */
  function refreshGPU() {
    if (!App.curvesDirty) return;
    App.renderer.setCurveData(CL.curveTextureData(App.params));
    App.renderer.setHueData(CL.hueTextureData(App.params));
    App.curvesDirty = false;
  }
  function uniforms(x) {
    var r = App.renderer, v = App.video;
    x = x || {};
    return CL.buildUniforms(App.params, {
      vw: r.vw || v.videoWidth, vh: r.vh || v.videoHeight, aspect: (v.videoWidth || 16) / (v.videoHeight || 9),
      time: App.frame % 1000, hasLut: r.hasLut, lutSize: r.lutSize, split: x.split || 0, stop: x.stop, bake: x.bake
    });
  }
  App.drawFrame = function () {
    if (!App.hasVideo || !App.renderer.ok) return;
    App.renderer.uploadVideo(App.video);
    refreshGPU();
    App.frame++;
    var split = App.holdOrig ? 1 : (App.compare ? App.splitPos : 0);
    App.renderer.draw(uniforms({ split: split }));
    if (!App.exporting) { updateTime(); if (playing) scopesThrottled(); }
  };
  function scheduleDraw() {
    if (drawQueued || App.exporting) return;
    drawQueued = true;
    requestAnimationFrame(function () { drawQueued = false; App.drawFrame(); });
  }
  function scopeSize() {
    var v = App.video, sw = 320, sh = clamp(Math.round(sw * (v.videoHeight || 9) / (v.videoWidth || 16)), 48, 480);
    return [sw, sh];
  }
  function wanted() {
    return scopeMode === 'quad' ? { wave: 1, parade: 1, vector: 1, hist: 1 } : (function () { var o = {}; o[scopeMode] = 1; return o; })();
  }
  function updateScopes() {
    if (!App.hasVideo || App.exporting || !App.renderer.ok) return;
    var s = scopeSize();
    App.renderer.uploadVideo(App.video);
    refreshGPU();
    var px = App.renderer.renderSmall(uniforms({ split: 0 }), s[0], s[1]);
    App.scopes.update(px, s[0], s[1], wanted());
    lastScopeAt = performance.now();
  }
  function scheduleScopes() {
    if (scopeQueued || App.exporting) return;
    scopeQueued = true;
    setTimeout(function () { scopeQueued = false; updateScopes(); }, 40);
  }
  function scopesThrottled() { if (performance.now() - lastScopeAt > 90) updateScopes(); }

  App.samplePrimary = function (nx, ny, stop) {
    var s = scopeSize(), sw = 256, sh = clamp(Math.round(sw * s[1] / s[0]), 32, 256);
    App.renderer.uploadVideo(App.video); refreshGPU();
    var px = App.renderer.renderSmall(uniforms({ stop: stop === false ? 0 : 1 }), sw, sh);
    var x = clamp(Math.floor(nx * sw), 0, sw - 1), y = clamp(Math.floor((1 - ny) * sh), 0, sh - 1), o = (y * sw + x) * 4;
    return [px[o] / 255, px[o + 1] / 255, px[o + 2] / 255];
  };

  /* ---------- layout ---------- */
  function fitViewer() {
    var vw = App.video.videoWidth || 16, vh = App.video.videoHeight || 9, box = $('viewer');
    var maxW = Math.max(120, box.clientWidth - 16), maxH = Math.max(120, box.clientHeight - 16), ar = vw / vh;
    var w = maxW, h = w / ar; if (h > maxH) { h = maxH; w = h * ar; }
    var f = $('frame'); f.style.width = Math.floor(w) + 'px'; f.style.height = Math.floor(h) + 'px';
    if (!App.exporting && App.renderer && App.renderer.ok && App.hasVideo) {
      var dpr = Math.min(2, global.devicePixelRatio || 1), pw = Math.min(vw, Math.round(w * dpr), 2560);
      pw = Math.max(2, pw); var ph = Math.max(2, Math.round(pw * vh / vw));
      App.renderer.resize(pw, ph);
    }
  }
  App.beginExport = function (w, h) { App.exporting = true; App.renderer.resize(w, h); document.body.classList.add('exporting'); };
  App.endExport = function () {
    App.exporting = false; document.body.classList.remove('exporting');
    fitViewer(); App.video.currentTime = 0; scheduleDraw(); scheduleScopes();
  };

  /* ---------- transport ---------- */
  function updateTime() {
    var v = App.video;
    $('timeLbl').textContent = fmtTime(v.currentTime) + ' / ' + fmtTime(v.duration);
    if (!seekDrag && v.duration) $('seek').value = Math.round(v.currentTime / v.duration * 1000);
  }
  var seekDrag = false;
  function setPlayIcon() { $('btnPlay').textContent = App.video.paused ? '▶' : '❚❚'; $('btnPlay').setAttribute('aria-label', App.video.paused ? 'Play' : 'Pause'); }
  var lastMedia = 0;
  function playLoop() {
    if (App.video.paused || App.exporting) { playing = false; return; }
    var t = App.video.currentTime;
    if (t !== lastMedia) {
      var dt = Math.abs(t - lastMedia);
      if (dt > 0.008 && dt < 0.09) App.fps = clamp(Math.round(App.fps * 0.8 + (1 / dt) * 0.2), 15, 60);
      lastMedia = t; App.drawFrame();
    }
    requestAnimationFrame(playLoop);
  }
  function play() {
    if (!App.hasVideo || App.exporting) return;
    if (CL.audio.ensure(App.video)) CL.audio.resume();
    var p = App.video.play(); if (p && p.catch) p.catch(function () { CL.ui.toast('Press play again to start playback.'); });
  }
  function pause() { App.video.pause(); }
  function togglePlay() { if (App.video.paused) play(); else pause(); }
  function step(frames) {
    if (!App.hasVideo || App.exporting) return;
    pause();
    App.video.currentTime = clamp(App.video.currentTime + frames / App.fps, 0, App.video.duration);
  }

  /* ---------- loading ---------- */
  function showMsg(html, isError) {
    var m = $('viewMsg'); m.innerHTML = html; m.className = 'view-msg show' + (isError ? ' error' : '');
  }
  function hideMsg() { $('viewMsg').className = 'view-msg'; }
  function probe(url) {
    return new Promise(function (res, rej) {
      var v = document.createElement('video'), t = setTimeout(function () { rej(new Error('timeout')); }, 25000);
      v.preload = 'metadata'; v.muted = true; v.playsInline = true;
      v.onloadedmetadata = function () { clearTimeout(t); res(v); };
      v.onerror = function () { clearTimeout(t); rej(new Error('decode')); };
      v.src = url;
    });
  }
  function fixInfinite(v) {
    return new Promise(function (res) {
      if (isFinite(v.duration)) { res(); return; }
      var done = function () { v.removeEventListener('durationchange', check); res(); }, check = function () { if (isFinite(v.duration)) done(); };
      v.addEventListener('durationchange', check); v.currentTime = 1e7; setTimeout(done, 4000);
    });
  }
  var errBox = function (title, body) {
    return '<div class="msg-card"><b>' + title + '</b><p>' + body + '</p><button type="button" class="btn-s accent" id="msgPick">Choose another video</button></div>';
  };
  var loading = false;
  async function loadFile(file) {
    if (!file || App.exporting) return;
    if (loading) { CL.ui.toast('Still opening the previous video — one moment.'); return; }
    loading = true;
    try { await loadFileInner(file); } finally { loading = false; }
  }
  async function loadFileInner(file) {
    var url = URL.createObjectURL(file), pv = null;
    showMsg('<div class="msg-card"><b>Loading…</b><p>Reading your video.</p></div>');
    try {
      pv = await probe(url);
      await fixInfinite(pv);
      var d = pv.duration, w = pv.videoWidth, h = pv.videoHeight;
      if (!isFinite(d) || d <= 0) throw new Error('decode');
      if (!w || !h) throw Object.assign(new Error('audio'), { kind: 'audio' });
      if (d > CL.MAX_SECONDS + CL.DURATION_TOLERANCE) throw Object.assign(new Error('long'), { kind: 'long', dur: d });
    } catch (e) {
      URL.revokeObjectURL(url);
      var msg;
      if (e.kind === 'long') msg = errBox('Clip is too long (' + fmtTime(e.dur).replace(/\.\d$/, '') + ')',
        'Color Lab works on clips up to <b>60 seconds</b>. Trim your clip in your editor and open it again. Need your full video graded? <a href="https://wa.me/923062548373" target="_blank" rel="noopener">Message Subhan</a>.');
      else if (e.kind === 'audio') msg = errBox('No picture found', 'This file has no video track. Please choose a video file.');
      else msg = errBox('This video can’t be opened', 'Your browser could not decode it. Use an MP4 (H.264) or WebM file. On iPhone, open this page in Safari.');
      showMsg(msg, true); bindMsgPick();
      CL.ui.toast('Video not loaded.', 'error');
      return;
    }
    // accepted: swap into the main player
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = url; App.fileName = file.name || 'clip';
    var v = App.video; v.pause(); App.hasVideo = false;
    await new Promise(function (res, rej) {
      var ok = function () { v.removeEventListener('loadeddata', ok); v.removeEventListener('error', bad); res(); },
          bad = function () { v.removeEventListener('loadeddata', ok); v.removeEventListener('error', bad); rej(new Error('decode')); };
      v.addEventListener('loadeddata', ok); v.addEventListener('error', bad); v.src = url; v.load();
    }).catch(function () { showMsg(errBox('This video can’t be opened', 'Your browser could not decode it. Use an MP4 (H.264) or WebM file.'), true); bindMsgPick(); return Promise.reject(); });
    App.hasVideo = true; lastMedia = 0;
    await new Promise(function (res) { var f = function () { v.removeEventListener('seeked', f); res(); }; v.addEventListener('seeked', f); v.currentTime = 0.0001; setTimeout(res, 1200); });
    document.body.classList.add('has-video'); hideMsg();
    App.renderer.vw = 0; App.renderer.vh = 0;
    fitViewer(); App.drawFrame(); updateScopes(); updateTime(); setPlayIcon();
    $('fileLbl').textContent = App.fileName + '  ·  ' + v.videoWidth + '×' + v.videoHeight + '  ·  ' + fmtTime(v.duration).replace(/\.\d$/, '') + 's';
    ['btnPlay', 'btnPrev', 'btnNext', 'seek', 'btnMute', 'btnSplit', 'btnOrig', 'btnStill'].forEach(function (id) { if ($(id)) $(id).disabled = false; });
    $('btnExportMenu').disabled = false;
    CL.ui.toast('Loaded. Start grading — everything stays on your device.');
  }
  function bindMsgPick() { var b = $('msgPick'); if (b) b.addEventListener('click', function () { $('fileInput').click(); }); }
  App.loadFile = function (f) { return loadFile(f).catch(function () {}); };

  /* ---------- auto balance ---------- */
  App.autoBalance = function () {
    if (!App.hasVideo) { CL.ui.toast('Open a video first.'); return; }
    var c = document.createElement('canvas'), v = App.video, w = 192, h = Math.max(2, Math.round(w * v.videoHeight / v.videoWidth));
    c.width = w; c.height = h; var ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(v, 0, 0, w, h);
    var st = CL.frameStats(ctx.getImageData(0, 0, w, h).data), p = CL.autoParams(st, App.params);
    App.setParams(p); CL.ui.toast('Auto balance applied — fine-tune it with the sliders.');
  };

  /* ---------- colour pickers ---------- */
  App.startPick = function (kind, cb) {
    if (!App.hasVideo) { CL.ui.toast('Open a video first.'); return; }
    pause(); App.pick = { kind: kind, cb: cb }; $('frame').classList.add('picking');
    CL.ui.toast('Click a color in the video (Esc to cancel).');
  };
  function endPick() { App.pick = null; $('frame').classList.remove('picking'); }

  /* ---------- LUT ---------- */
  App.loadLutFile = function (file) {
    if (!file) return;
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var lut = CL.parseCube(String(rd.result));
        var maxN = Math.min(33, Math.floor(Math.sqrt(App.renderer.maxSize())));
        lut = CL.resampleLut(lut, maxN);
        App.renderer.setLut(CL.lutAtlas(lut));
        App.lutName = file.name; CL.ui.setLutName(file.name);
        App.changed(); CL.ui.toast('LUT loaded: ' + file.name);
      } catch (e) { CL.ui.toast(e.message || 'Could not read that LUT.', 'error'); }
    };
    rd.onerror = function () { CL.ui.toast('Could not read that file.', 'error'); };
    rd.readAsText(file);
  };
  App.clearLut = function () { App.renderer.clearLut(); App.lutName = null; CL.ui.setLutName(null); App.changed(); };

  /* ---------- exports ---------- */
  function exportStill() {
    if (!App.hasVideo) return;
    var v = App.video, max = Math.min(App.renderer.maxSize(), 4096), s = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
    var w = Math.round(v.videoWidth * s), h = Math.round(v.videoHeight * s);
    pause();
    App.exporting = true; App.renderer.resize(w, h); App.drawFrame();
    var name = baseName() + '_frame.png';
    App.canvas.toBlob(function (b) { if (b) download(b, name); else CL.ui.toast('Could not save the frame.', 'error'); }, 'image/png');
    App.exporting = false; fitViewer(); scheduleDraw();
  }
  function exportLut() {
    if (!App.hasVideo) return;
    var N = 33, u = uniforms({ bake: true, split: 0 });
    var out = App.renderer.bakeLut(u, N), W = out.width;
    var txt = CL.writeCube(N, function (r, g, b) { var o = (g * W + b * N + r) * 4; return [out.data[o], out.data[o + 1], out.data[o + 2]]; }, 'Subhan Motion Grade');
    download(new Blob([txt], { type: 'text/plain' }), baseName() + '_grade.cube');
    CL.ui.toast('LUT saved. Works in DaVinci Resolve, Premiere, Final Cut and CapCut.');
  }
  function saveGrade() {
    download(new Blob([JSON.stringify({ app: 'Subhan Motion Color Lab', version: 1, params: App.params }, null, 1)], { type: 'application/json' }), baseName() + '_grade.json');
  }
  function loadGrade(file) {
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var j = JSON.parse(String(rd.result)); if (!j || !j.params) throw new Error('bad');
        var p = CL.mergeParams(CL.defaultParams(), j.params); App.setParams(p); CL.ui.toast('Grade loaded.');
      } catch (e) { CL.ui.toast('That is not a valid grade file.', 'error'); }
    };
    rd.readAsText(file);
  }

  /* ---------- export dialog ---------- */
  function exportOptions() {
    var v = App.video, long = Math.max(v.videoWidth, v.videoHeight), cap = Math.min(3840, App.renderer.maxSize());
    var top = Math.min(long, cap), sides = [top];
    [2560, 1920, 1280, 854].forEach(function (s) { if (s < top - 40) sides.push(s); });
    return sides.map(function (s, i) {
      var k = s / long, w = Math.max(2, Math.round(v.videoWidth * k / 2) * 2), h = Math.max(2, Math.round(v.videoHeight * k / 2) * 2);
      var m = Math.max(w, h), tagc = m >= 3800 ? ' (4K)' : m >= 2500 ? ' (1440p)' : m >= 1900 ? ' (1080p)' : m >= 1270 ? ' (720p)' : '';
      var label = (i === 0 ? 'Original — ' : '') + w + '×' + h + tagc;
      return { w: w, h: h, label: label };
    });
  }
  /* quick render-speed check at the chosen export size (draw only, no encoding) */
  function benchmark(w, h) {
    var r = App.renderer, gl = r.gl, n = 6;
    App.exporting = true; r.resize(w, h);
    var t0 = performance.now();
    for (var i = 0; i < n; i++) { App.drawFrame(); }
    gl.finish();
    var ms = (performance.now() - t0) / n;
    App.exporting = false; fitViewer(); scheduleDraw();
    return ms;
  }
  var benchTimer = 0;
  function refreshSpeed() {
    clearTimeout(benchTimer);
    benchTimer = setTimeout(function () {
      var sel = $('expRes'), op = sel.options[sel.selectedIndex]; if (!op || $('exportModal').hidden || exportCtl) return;
      var ms = benchmark(op._o.w, op._o.h), fps = Math.round(1000 / Math.max(0.5, ms)), src = Math.round(App.fps);
      var ok = fps >= src * 1.6, tight = fps >= src * 1.05, el = $('expSpeed');
      el.className = 'hint ' + (ok ? 'good' : 'warn');
      el.textContent = ok ? 'This device renders ' + op._o.w + '×' + op._o.h + ' smoothly (about ' + fps + ' fps available for a ' + src + ' fps clip).'
        : (tight ? 'This size is borderline on this device (about ' + fps + ' fps available). A lower resolution is safer.'
        : 'This device renders this size too slowly (about ' + fps + ' fps) — the export would drop frames. Please choose a lower resolution.');
      el.dataset.ok = ok ? '1' : '0';
    }, 60);
  }
  function openExport() {
    if (!App.hasVideo) return;
    pause();
    var sup = CL.exportSupported();
    var sel = $('expRes'); sel.innerHTML = '';
    exportOptions().forEach(function (o, i) { var op = document.createElement('option'); op.value = i; op.textContent = o.label; op._o = o; sel.appendChild(op); });
    var fm = $('expFmt'); fm.innerHTML = '';
    var fopts = [['auto', 'Auto (recommended)']]; if (CL.pickMime('mp4') && CL.pickMime('mp4').ext === 'mp4') fopts.push(['mp4', 'MP4']); if (CL.pickMime('webm')) fopts.push(['webm', 'WebM']);
    fopts.forEach(function (f) { var op = document.createElement('option'); op.value = f[0]; op.textContent = f[1]; fm.appendChild(op); });
    $('expSettings').hidden = false; $('expProgress').hidden = true; $('expDone').hidden = true; $('expError').hidden = true;
    updateFormatInfo();
    $('expStart').disabled = !(sup && CL.pickMime('auto'));
    $('exportModal').hidden = false;
    $('expSpeed').textContent = sup ? 'Checking this device…' : ''; $('expSpeed').className = 'hint';
    if (sup) refreshSpeed();
  }
  function updateFormatInfo() {
    var sup = CL.exportSupported(), mm = CL.pickMime($('expFmt').value || 'auto');
    if (!(sup && mm)) { $('expInfo').textContent = 'Video export is not available in this browser. Please use the latest Chrome, Edge or Safari on a computer.'; return; }
    var t = 'Format: ' + mm.label;
    if (mm.ext === 'mp4') t += mm.aac ? ' with AAC audio — ready for Instagram, TikTok, YouTube and every editor.' : ' with Opus audio — plays in browsers, VLC and most apps. If an editor shows no sound, choose WebM or convert it with CapCut/HandBrake.';
    else t += ' — plays in Chrome, Edge and VLC. Instagram prefers MP4: use Chrome/Edge/Safari on a computer, or convert it.';
    $('expInfo').textContent = t;
  }
  function closeExport() { if (exportCtl) return; $('exportModal').hidden = true; }
  function startExport() {
    var op = $('expRes').options[$('expRes').selectedIndex], o = op._o, mm = CL.pickMime($('expFmt').value || 'auto');
    $('expSettings').hidden = true; $('expProgress').hidden = false; $('expDone').hidden = true; $('expError').hidden = true;
    $('expBar').style.width = '0%'; $('expPct').textContent = '0%';
    $('expTitle').textContent = 'Exporting ' + o.w + '×' + o.h;
    var t0 = Date.now();
    exportCtl = CL.runExport({ width: o.w, height: o.h, mime: mm.mime, audio: $('expAudio').checked, quality: $('expQual').value, fps: App.fps }, {
      onProgress: function (p) {
        $('expBar').style.width = (p * 100).toFixed(1) + '%'; $('expPct').textContent = Math.round(p * 100) + '%';
        var el = (Date.now() - t0) / 1000; $('expEta').textContent = p > 0.03 ? 'About ' + Math.max(1, Math.round(el / p - el)) + ' s left' : 'Starting…';
      }
    });
    exportCtl.promise.then(function (r) {
      exportCtl = null;
      if (lastResultUrl) URL.revokeObjectURL(lastResultUrl);
      lastResultUrl = URL.createObjectURL(r.blob);
      var name = baseName() + '_graded_' + o.w + 'x' + o.h + '.' + r.ext;
      $('expPreview').src = lastResultUrl; $('expDownload').href = lastResultUrl; $('expDownload').download = name;
      $('expSize').textContent = (r.blob.size / 1048576).toFixed(1) + ' MB · ' + r.ext.toUpperCase();
      var notes = []; if (r.note) notes.push(r.note);
      var ratio = r.expected ? Math.min(1, r.frames / r.expected) : 1;
      if (r.fps > 10 && r.fps < 130) App.fps = Math.round(r.fps * 100) / 100;
      if (r.dropped > Math.max(3, r.expected * 0.08)) notes.push('Your browser dropped ' + r.dropped + ' frames while decoding the source video, so the export may stutter slightly. A smaller export size or a lighter source file (H.264 MP4) helps.');
      if (ratio < 0.88) notes.push('This device could not keep up at ' + o.w + '×' + o.h + ': about ' + Math.round(ratio * 100) + '% of frames were captured, so motion may look choppy. Export again at a lower resolution for a smooth result.');
      if (r.hidden) notes.push('The tab was in the background during export, so a few frames may have been skipped. Keep this tab visible next time.');
      $('expNote').textContent = notes.join(' ');
      $('expProgress').hidden = true; $('expDone').hidden = false;
    }).catch(function (e) {
      exportCtl = null;
      if (e && e.cancelled) { $('expProgress').hidden = true; $('expSettings').hidden = false; return; }
      $('expProgress').hidden = true; $('expError').hidden = false;
      $('expErrMsg').textContent = (e && e.message) || 'Something went wrong while exporting.';
    });
  }

  /* ---------- init ---------- */
  App.init = function () {
    App.video = $('srcVideo'); App.canvas = $('view');
    if (!CL.glSupport()) {
      showMsg('<div class="msg-card"><b>Graphics acceleration is needed</b><p>Your browser or device does not support WebGL, which Color Lab uses to grade video. Please try the latest Chrome, Edge, Safari or Firefox.</p></div>', true);
      $('dropzone').hidden = true; return;
    }
    try { App.renderer = new CL.Renderer(App.canvas, { forceGL1: /[?&]gl=1/.test(location.search) }); }
    catch (e) { console.error(e); showMsg('<div class="msg-card"><b>Could not start the color engine</b><p>' + String(e.message).slice(0, 160) + '</p></div>', true); $('dropzone').hidden = true; return; }
    if (!App.renderer.ok) { showMsg('<div class="msg-card"><b>Graphics acceleration is needed</b><p>WebGL could not be started on this device.</p></div>', true); $('dropzone').hidden = true; return; }
    App.renderer.onLost = function () { CL.ui.toast('Graphics were interrupted. Restoring…'); };
    App.renderer.onRestored = function () { App.curvesDirty = true; App.renderer.vw = 0; scheduleDraw(); scheduleScopes(); };
    App.scopes = new CL.Scopes({ wave: $('scWave'), parade: $('scParade'), vector: $('scVector'), hist: $('scHist') });
    CL.ui.build();
    hist = [JSON.stringify(App.params)]; histIdx = 0; updateHistoryButtons();

    // video events
    var v = App.video;
    v.addEventListener('play', function () { setPlayIcon(); playing = true; requestAnimationFrame(playLoop); });
    v.addEventListener('pause', function () { setPlayIcon(); playing = false; scheduleDraw(); scheduleScopes(); });
    v.addEventListener('seeked', function () { if (!App.exporting) { scheduleDraw(); scheduleScopes(); } });
    v.addEventListener('timeupdate', function () { if (!App.exporting) updateTime(); });

    // keep keyboard shortcuts working after a mouse click on a button
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.transport button, .top-actions button');
      if (b && e.detail > 0) b.blur();
    });
    // transport
    $('btnPlay').addEventListener('click', togglePlay);
    $('btnPrev').addEventListener('click', function () { step(-1); });
    $('btnNext').addEventListener('click', function () { step(1); });
    var seek = $('seek');
    seek.addEventListener('input', function () { seekDrag = true; if (App.video.duration) App.video.currentTime = seek.value / 1000 * App.video.duration; });
    seek.addEventListener('change', function () { seekDrag = false; });
    $('btnMute').addEventListener('click', function () {
      var m = !CL.audio.muted; CL.audio.ensure(v); CL.audio.setMuted(m, v); $('btnMute').textContent = m ? '🔇' : '🔊';
    });
    $('btnSplit').addEventListener('click', function () {
      App.compare = !App.compare; $('btnSplit').classList.toggle('on', App.compare); $('splitLine').hidden = !App.compare;
      positionSplit(); scheduleDraw();
    });
    var holdOn = function () { App.holdOrig = true; scheduleDraw(); }, holdOff = function () { App.holdOrig = false; scheduleDraw(); };
    $('btnOrig').addEventListener('pointerdown', holdOn); $('btnOrig').addEventListener('pointerup', holdOff);
    $('btnOrig').addEventListener('pointerleave', holdOff); $('btnOrig').addEventListener('pointercancel', holdOff);
    function positionSplit() { $('splitLine').style.left = (App.splitPos * 100) + '%'; }
    var sd = false, sl = $('splitLine');
    sl.addEventListener('pointerdown', function (e) { sd = true; sl.setPointerCapture(e.pointerId); e.preventDefault(); });
    sl.addEventListener('pointermove', function (e) { if (!sd) return; var r = $('frame').getBoundingClientRect(); App.splitPos = clamp((e.clientX - r.left) / r.width, 0.03, 0.97); positionSplit(); scheduleDraw(); });
    sl.addEventListener('pointerup', function () { sd = false; }); sl.addEventListener('pointercancel', function () { sd = false; });

    // picker
    $('view').addEventListener('click', function (e) {
      if (!App.pick) return;
      var r = $('view').getBoundingClientRect(), nx = clamp((e.clientX - r.left) / r.width, 0, 1), ny = clamp((e.clientY - r.top) / r.height, 0, 1);
      var p = App.pick; endPick(); p.cb(App.samplePrimary(nx, ny, true));
    });

    // files
    var fi = $('fileInput');
    var pickFile = function () { fi.click(); };
    $('btnOpen').addEventListener('click', pickFile); $('dropBtn').addEventListener('click', pickFile);
    fi.addEventListener('change', function () { if (fi.files[0]) App.loadFile(fi.files[0]); fi.value = ''; });
    $('lutInput').addEventListener('change', function (e) { App.loadLutFile(e.target.files[0]); e.target.value = ''; });
    $('gradeInput').addEventListener('change', function (e) { if (e.target.files[0]) loadGrade(e.target.files[0]); e.target.value = ''; });
    ['dragenter', 'dragover'].forEach(function (ev) { document.addEventListener(ev, function (e) { e.preventDefault(); document.body.classList.add('dragging'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { document.addEventListener(ev, function (e) { e.preventDefault(); if (ev === 'drop' || e.target === document.documentElement) document.body.classList.remove('dragging'); }); });
    document.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) App.loadFile(f); });

    // header buttons
    $('btnUndo').addEventListener('click', App.undo); $('btnRedo').addEventListener('click', App.redo);
    $('btnReset').addEventListener('click', App.resetGrade);
    var menu = $('exportMenu'), mb = $('btnExportMenu');
    mb.addEventListener('click', function (e) { e.stopPropagation(); menu.hidden = !menu.hidden; });
    document.addEventListener('click', function () { menu.hidden = true; });
    $('menuVideo').addEventListener('click', openExport); $('menuStill').addEventListener('click', exportStill);
    $('menuLut').addEventListener('click', exportLut); $('menuSave').addEventListener('click', saveGrade);
    $('menuLoad').addEventListener('click', function () { $('gradeInput').click(); });
    $('btnStill').addEventListener('click', exportStill);
    mb.disabled = true;

    // export modal
    $('expStart').addEventListener('click', startExport);
    $('expRes').addEventListener('change', refreshSpeed); $('expFmt').addEventListener('change', updateFormatInfo);
    $('expClose').addEventListener('click', closeExport); $('expCloseDone').addEventListener('click', closeExport); $('expCloseErr').addEventListener('click', function () { $('exportModal').hidden = true; });
    $('expCancel').addEventListener('click', function () { if (exportCtl) exportCtl.cancel(); });
    $('expAgain').addEventListener('click', function () { $('expDone').hidden = true; $('expSettings').hidden = false; });
    $('expRetry').addEventListener('click', function () { $('expError').hidden = true; $('expSettings').hidden = false; });

    // tabs
    var tabs = document.querySelectorAll('[data-tab]');
    tabs.forEach(function (t) {
      t.addEventListener('click', function () {
        tabs.forEach(function (x) { x.classList.toggle('on', x === t); x.setAttribute('aria-selected', x === t ? 'true' : 'false'); });
        document.querySelectorAll('.pane').forEach(function (p) { p.hidden = p.id !== t.dataset.tab; });
        if (t.dataset.tab === 'paneCurves') CL.ui.curveResize();
      });
    });
    var stabs = document.querySelectorAll('[data-scope]');
    stabs.forEach(function (t) {
      t.addEventListener('click', function () {
        scopeMode = t.dataset.scope;
        stabs.forEach(function (x) { x.classList.toggle('on', x === t); });
        $('scopeGrid').className = 'scope-grid ' + scopeMode;
        scheduleScopes();
      });
    });

    // keyboard
    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
      if (tag === 'textarea' || tag === 'select') return;
      var mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') { endPick(); menu.hidden = true; return; }
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) App.redo(); else App.undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); App.redo(); return; }
      if (!App.hasVideo || App.exporting || mod) return;
      if (e.key === ' ' && tag !== 'button') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'ArrowRight' && tag !== 'input') { e.preventDefault(); step(e.shiftKey ? App.fps : 1); }
      else if (e.key === 'ArrowLeft' && tag !== 'input') { e.preventDefault(); step(e.shiftKey ? -App.fps : -1); }
      else if (e.key.toLowerCase() === 'c' && tag !== 'input') { $('btnSplit').click(); }
      else if (e.key === '\\') { holdOn(); }
    });
    document.addEventListener('keyup', function (e) { if (e.key === '\\') holdOff(); });

    var setHdr = function () { var hd = document.querySelector('.lab-top'); if (hd) document.documentElement.style.setProperty('--hdr-h', hd.offsetHeight + 'px'); };
    setHdr();
    global.addEventListener('resize', function () { setHdr(); if (App.hasVideo) { fitViewer(); scheduleDraw(); } else fitViewer(); });
    fitViewer();
    if (!CL.exportSupported()) CL.ui.toast('Video export needs a recent Chrome, Edge or Safari. Grading still works here.');
    document.body.classList.add('ready');
  };

  document.addEventListener('DOMContentLoaded', function () { try { App.init(); } catch (e) { console.error(e); } });
})(window);
