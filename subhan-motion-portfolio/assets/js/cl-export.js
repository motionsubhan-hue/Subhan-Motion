/* Subhan Motion — Color Lab | video export (real-time render of the graded canvas + original audio) */
(function (global) {
  'use strict';
  var CL = (global.CL = global.CL || {});

  /* ---------- audio routing: keeps preview audible and lets the recorder capture it ---------- */
  var audio = (CL.audio = {
    ctx: null, src: null, speaker: null, dest: null, failed: false, muted: false,
    ensure: function (video) {
      if (this.ctx) return true;
      if (this.failed) return false;
      try {
        var AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) throw new Error('no WebAudio');
        this.ctx = new AC();
        this.src = this.ctx.createMediaElementSource(video);
        this.speaker = this.ctx.createGain();
        this.dest = this.ctx.createMediaStreamDestination();
        this.src.connect(this.speaker); this.speaker.connect(this.ctx.destination);
        this.src.connect(this.dest);
        this.speaker.gain.value = this.muted ? 0 : 1;
        return true;
      } catch (e) { this.ctx = null; this.failed = true; return false; }
    },
    resume: function () { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(function () {}); },
    setMuted: function (m, video) {
      this.muted = m;
      if (this.speaker) this.speaker.gain.value = m ? 0 : 1; else video.muted = m;
    }
  });

  CL.exportSupported = function () {
    try {
      var c = document.createElement('canvas');
      return typeof MediaRecorder !== 'undefined' && typeof c.captureStream === 'function';
    } catch (e) { return false; }
  };

  /* pref: 'auto' | 'mp4' | 'webm'. aac=true when the browser can write AAC audio into MP4 */
  CL.pickMime = function (pref) {
    var mp4 = [
      ['video/mp4;codecs=avc1.640034,mp4a.40.2', true], ['video/mp4;codecs=avc1.64002A,mp4a.40.2', true], ['video/mp4;codecs=avc1,mp4a.40.2', true],
      ['video/mp4;codecs=avc1.640034,opus', false], ['video/mp4;codecs=avc1,opus', false], ['video/mp4;codecs=avc1', false], ['video/mp4', false]
    ];
    var webm = [['video/webm;codecs=vp9,opus', 'VP9'], ['video/webm;codecs=vp8,opus', 'VP8'], ['video/webm', '']];
    if (typeof MediaRecorder === 'undefined') return null;
    var sup = function (m) { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } };
    var i, r;
    if (pref !== 'webm') for (i = 0; i < mp4.length; i++) if (sup(mp4[i][0])) { r = { mime: mp4[i][0], ext: 'mp4', label: 'MP4 (H.264)', aac: mp4[i][1] }; break; }
    if (r && pref !== 'webm') return r;
    if (pref !== 'mp4' || !r) for (i = 0; i < webm.length; i++) if (sup(webm[i][0])) return { mime: webm[i][0], ext: 'webm', label: 'WebM' + (webm[i][1] ? ' (' + webm[i][1] + ')' : ''), aac: false };
    return pref === 'mp4' ? null : { mime: '', ext: 'webm', label: 'WebM', aac: false };
  };

  CL.bitrate = function (w, h, fps, quality) {
    var bpp = quality === 'max' ? 0.24 : quality === 'standard' ? 0.10 : 0.16;
    return Math.round(CL.clamp(w * h * Math.min(60, Math.max(24, fps)) * bpp, 2e6, 80e6));
  };

  function seek(video, t) {
    return new Promise(function (res) {
      if (Math.abs(video.currentTime - t) < 0.001 && video.readyState >= 2) { res(); return; }
      var done = function () { video.removeEventListener('seeked', done); res(); };
      video.addEventListener('seeked', done);
      video.currentTime = t;
      setTimeout(done, 3000);
    });
  }

  /* open the finished file in a hidden player to confirm it really contains picture of the right size */
  function validate(blob) {
    return new Promise(function (res) {
      var v = document.createElement('video'), url = URL.createObjectURL(blob), done = false;
      v.muted = true; v.preload = 'metadata';
      var fin = function (o) { if (done) return; done = true; clearTimeout(t); URL.revokeObjectURL(url); v.removeAttribute('src'); res(o); };
      var t = setTimeout(function () { fin({ unverified: true }); }, 8000);
      v.onloadedmetadata = function () { fin({ w: v.videoWidth, h: v.videoHeight, d: v.duration }); };
      v.onerror = function () { fin({ w: 0, h: 0, d: 0, err: true }); };
      v.src = url;
    });
  }

  /* opts: {width,height,mime,ext,audio,quality,fps}   returns {promise, cancel} */
  CL.runExport = function (opts, hooks) {
    hooks = hooks || {};
    var cancelled = false, cancelFn = function () { cancelled = true; if (cancelHook) cancelHook(); }, cancelHook = null;
    var promise = (async function () {
      var app = CL.app, video = app.video, dur = video.duration;
      if (!(dur > 0) || dur > CL.MAX_SECONDS + CL.DURATION_TOLERANCE) throw new Error('Clip length is outside the 60 second limit.');
      var wasMuted = audio.muted, wake = null;
      app.beginExport(opts.width, opts.height);
      var stream = null, rec = null, active = true, hiddenDuringExport = false, rvfcId = 0, rafId = 0, watchdog = 0;
      var onVis = function () { if (document.hidden) hiddenDuringExport = true; };
      document.addEventListener('visibilitychange', onVis);
      try {
        try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) {}
        video.pause(); video.loop = false;
        await seek(video, 0);
        app.drawFrame();
        stream = app.canvas.captureStream();
        var vtracks = stream.getVideoTracks();
        if (!vtracks.length) throw new Error('This browser cannot capture the canvas for export.');
        var audioNote = '';
        if (opts.audio) {
          if (audio.ensure(video) && audio.dest) {
            audio.resume();
            audio.dest.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); });
            if (audio.speaker) audio.speaker.gain.value = 0;
          } else { audioNote = 'Audio could not be captured in this browser, so the export has no sound.'; }
        }
        var bps = CL.bitrate(opts.width, opts.height, opts.fps || 30, opts.quality);
        var ro = { videoBitsPerSecond: bps };
        if (opts.audio) ro.audioBitsPerSecond = 192000;
        if (opts.mime) ro.mimeType = opts.mime;
        try { rec = new MediaRecorder(stream, ro); } catch (e1) { try { rec = new MediaRecorder(stream); } catch (e2) { throw new Error('Video recording is not supported in this browser. Try the latest Chrome, Edge or Safari on a computer.'); } }
        var chunks = [], recError = null;
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        var stopped = new Promise(function (res) { rec.onstop = res; });
        rec.onerror = function (e) { recError = (e && e.error) || new Error('Recorder error'); };

        var ended = new Promise(function (res) {
          video.addEventListener('ended', function f() { video.removeEventListener('ended', f); res('ended'); });
          cancelHook = function () { res('cancel'); };
        });
        var lastT = -1, lastProgressAt = Date.now(), seen = false, useRaf = false, drawn = 0;
        var q0 = video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality() : null;
        var tf0 = q0 ? q0.totalVideoFrames : 0, df0 = q0 ? q0.droppedVideoFrames : 0;
        var onFrame = function () {
          if (!active) return;
          app.drawFrame(); drawn++;
          if (video.currentTime !== lastT) { lastT = video.currentTime; lastProgressAt = Date.now(); }
          if (hooks.onProgress) hooks.onProgress(Math.min(1, video.currentTime / dur));
        };
        var rafLoop = function () { if (!active) return; if (video.currentTime !== lastT) onFrame(); rafId = requestAnimationFrame(rafLoop); };
        if (typeof video.requestVideoFrameCallback === 'function') {
          var cb = function () { seen = true; onFrame(); rvfcId = video.requestVideoFrameCallback(cb); };
          rvfcId = video.requestVideoFrameCallback(cb);
        } else { useRaf = true; }
        rec.start(1000);
        app.drawFrame(); drawn++;
        await video.play();
        if (useRaf) rafLoop();
        setTimeout(function () { if (active && !seen && !useRaf) { useRaf = true; rafLoop(); } }, 800);
        watchdog = setInterval(function () {
          if (active && Date.now() - lastProgressAt > 12000) { cancelHook && cancelHook(); recError = recError || new Error('Playback stalled during export. Please try again, or pick a lower resolution.'); }
        }, 1000);

        var why = await ended;
        active = false; clearInterval(watchdog);
        if (rvfcId && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(rvfcId);
        cancelAnimationFrame(rafId);
        video.pause();
        if (why === 'ended' && !cancelled) { app.drawFrame(); await new Promise(function (r) { setTimeout(r, 450); }); }
        if (rec.state !== 'inactive') rec.stop();
        await stopped;
        if (cancelled) { var ce = new Error('cancelled'); ce.cancelled = true; throw ce; }
        if (recError) throw recError;
        var type = (rec.mimeType || opts.mime || 'video/webm').split(';')[0];
        var blob = new Blob(chunks, { type: type });
        if (blob.size < 1000) throw new Error('The export came out empty. Try a lower resolution.');
        var ext = /mp4/.test(type) ? 'mp4' : 'webm';
        if (ext === 'webm' && global.ysFixWebmDuration) blob = await global.ysFixWebmDuration(blob, Math.round(dur * 1000));
        var q1 = video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality() : null;
        var played = q1 ? q1.totalVideoFrames - tf0 : 0, dropped = q1 ? q1.droppedVideoFrames - df0 : 0;
        var expected = played > 3 ? played : Math.round(dur * (opts.fps || 30));
        if (drawn < 3 || drawn < expected * 0.2) {
          throw new Error('This device is too slow to export at ' + opts.width + '×' + opts.height + ' (only ' + drawn + ' frames could be rendered). Please choose a lower resolution and try again.');
        }
        var chk = await validate(blob);
        if (!chk.unverified && (!chk.w || !chk.h)) {
          throw new Error('The exported file has no picture. Please try a lower resolution, or another format.');
        }
        return { blob: blob, ext: ext, type: type, note: audioNote, hidden: hiddenDuringExport, bps: bps, frames: drawn, expected: expected, dropped: dropped, fps: played > 3 ? played / dur : 0 };
      } finally {
        active = false; clearInterval(watchdog);
        document.removeEventListener('visibilitychange', onVis);
        try { if (rec && rec.state !== 'inactive') rec.stop(); } catch (e) {}
        try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        try { if (wake) wake.release(); } catch (e) {}
        if (audio.speaker) audio.speaker.gain.value = wasMuted ? 0 : 1;
        video.pause(); video.loop = true;
        app.endExport();
      }
    })();
    return { promise: promise, cancel: cancelFn };
  };
})(window);
