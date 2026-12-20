/* Subhan Motion — Color Lab | WebGL renderer (WebGL2 with WebGL1 fallback; GLSL ES 1.00 shader runs on both) */
(function (global) {
  'use strict';
  var CL = (global.CL = global.CL || {});

  var VS = [
    'attribute vec2 aPos;',
    'uniform float uFlipY;',
    'varying vec2 vUv;',
    'void main(){',
    '  vec2 t = aPos * 0.5 + 0.5;',
    '  vUv = vec2(t.x, mix(1.0 - t.y, t.y, uFlipY));',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '}'
  ].join('\n');

  var FS = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    'varying vec2 vUv;',
    'uniform sampler2D uVideo;',
    'uniform sampler2D uCurves;',
    'uniform sampler2D uHueCurves;',
    'uniform sampler2D uLut;',
    'uniform vec2 uTexel;',
    'uniform float uAspect;',
    'uniform float uTime;',
    'uniform vec4 uA;',      // exposure(stops), contrast, pivot, saturation
    'uniform vec4 uB;',      // vibrance, hue(rad), fade, sharpen
    'uniform vec4 uC;',      // shadows, highlights, grain, mix
    'uniform vec3 uWB;',
    'uniform vec4 uVig;',    // amount, start, softness
    'uniform vec3 uLift;',
    'uniform vec3 uGamma;',
    'uniform vec3 uGain;',
    'uniform vec3 uOffset;',
    'uniform vec4 uFlags;',  // useCurves, useHueCurves, useLut, split
    'uniform vec4 uLutInfo;',// size, amount
    'uniform vec4 uSec0;',   // on, hue, halfWidth, hueSoft
    'uniform vec4 uSec1;',   // satMin, satMax, satSoft
    'uniform vec4 uSec2;',   // lumMin, lumMax, lumSoft, invert
    'uniform vec4 uSec3;',   // adjHue, adjSat, adjLum(stops), show
    'uniform float uStop;',
    'uniform float uBake;',
    'const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);',

    'vec3 rgb2hsv(vec3 c){',
    '  vec4 K = vec4(0.0, -1.0/3.0, 2.0/3.0, -1.0);',
    '  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));',
    '  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));',
    '  float d = q.x - min(q.w, q.y);',
    '  float e = 1.0e-10;',
    '  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);',
    '}',
    'vec3 hsv2rgb(vec3 c){',
    '  vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);',
    '  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);',
    '  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);',
    '}',
    'vec3 hueRotate(vec3 c, float a){',
    '  float cs = cos(a), sn = sin(a);',
    '  vec3 r0 = vec3(0.213 + cs*0.787 - sn*0.213, 0.715 - cs*0.715 - sn*0.715, 0.072 - cs*0.072 + sn*0.928);',
    '  vec3 r1 = vec3(0.213 - cs*0.213 + sn*0.143, 0.715 + cs*0.285 + sn*0.140, 0.072 - cs*0.072 - sn*0.283);',
    '  vec3 r2 = vec3(0.213 - cs*0.213 - sn*0.787, 0.715 - cs*0.715 + sn*0.715, 0.072 + cs*0.928 + sn*0.072);',
    '  return vec3(dot(r0, c), dot(r1, c), dot(r2, c));',
    '}',
    'float curve(sampler2D s, float x, float row){',
    '  float u = (clamp(x, 0.0, 1.0) * 255.0 + 0.5) / 256.0;',
    '  vec4 t = texture2D(s, vec2(u, (row + 0.5) / 4.0));',
    '  return (t.r * 255.0 * 256.0 + t.g * 255.0) / 65535.0;',
    '}',
    'vec3 applyLut(vec3 c){',
    '  float N = uLutInfo.x;',
    '  c = clamp(c, 0.0, 1.0);',
    '  float b = c.b * (N - 1.0);',
    '  float b0 = floor(b);',
    '  float b1 = min(b0 + 1.0, N - 1.0);',
    '  float fb = b - b0;',
    '  float rx = c.r * (N - 1.0) + 0.5;',
    '  float gy = (c.g * (N - 1.0) + 0.5) / N;',
    '  float W = N * N;',
    '  vec3 a = texture2D(uLut, vec2((b0 * N + rx) / W, gy)).rgb;',
    '  vec3 d = texture2D(uLut, vec2((b1 * N + rx) / W, gy)).rgb;',
    '  return mix(a, d, fb);',
    '}',
    'float hash(vec2 p){',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',

    'void main(){',
    '  vec3 raw = texture2D(uVideo, vUv).rgb;',
    '  if (uFlags.w >= 0.999) { gl_FragColor = vec4(raw, 1.0); return; }',
    '  vec3 c = raw;',
    '  if (uB.w > 0.001) {',
    '    vec3 bl = (texture2D(uVideo, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(uVideo, vUv - vec2(uTexel.x, 0.0)).rgb',
    '             + texture2D(uVideo, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(uVideo, vUv - vec2(0.0, uTexel.y)).rgb) * 0.25;',
    '    c += (c - bl) * uB.w * 1.5;',
    '  }',
    '  c = max(c, 0.0);',
    // exposure + white balance in linear light
    '  vec3 lin = pow(c, vec3(2.2));',
    '  lin *= exp2(uA.x) * uWB;',
    '  c = pow(max(lin, 0.0), vec3(1.0 / 2.2));',
    // contrast around pivot
    '  c = (c - uA.z) * uA.y + uA.z;',
    // shadows / highlights
    '  float l = dot(c, LUMA);',
    '  c += uC.x * 0.3 * (1.0 - smoothstep(0.0, 0.6, l)) + uC.y * 0.3 * smoothstep(0.4, 1.0, l);',
    // lift / gamma / gain / offset
    '  c += uOffset;',
    '  c *= uGain;',
    '  c += uLift * (1.0 - clamp(c, 0.0, 1.0));',
    '  c = pow(max(c, 0.0), 1.0 / uGamma);',
    '  c = clamp(c, 0.0, 1.0);',
    // curves: master then per channel
    '  if (uFlags.x > 0.5) {',
    '    c = vec3(curve(uCurves, c.r, 0.0), curve(uCurves, c.g, 0.0), curve(uCurves, c.b, 0.0));',
    '    c = vec3(curve(uCurves, c.r, 1.0), curve(uCurves, c.g, 2.0), curve(uCurves, c.b, 3.0));',
    '  }',
    // hue, saturation, vibrance
    '  if (abs(uB.y) > 0.0001) c = hueRotate(c, uB.y);',
    '  float lm = dot(c, LUMA);',
    '  c = mix(vec3(lm), c, uA.w);',
    '  if (abs(uB.x) > 0.001) {',
    '    float mx = max(c.r, max(c.g, c.b));',
    '    float mn = min(c.r, min(c.g, c.b));',
    '    float sat = (mx - mn) / (mx + 1.0e-4);',
    '    c = mix(vec3(dot(c, LUMA)), c, 1.0 + uB.x * (1.0 - sat));',
    '  }',
    '  c = clamp(c, 0.0, 1.0);',
    // hue-vs-hue / hue-vs-sat / hue-vs-lum / lum-vs-sat
    '  if (uFlags.y > 0.5) {',
    '    vec3 hsv = rgb2hsv(c);',
    '    float vHh = curve(uHueCurves, hsv.x, 0.0);',
    '    float vHs = curve(uHueCurves, hsv.x, 1.0);',
    '    float vHl = curve(uHueCurves, hsv.x, 2.0);',
    '    float vLs = curve(uHueCurves, dot(c, LUMA), 3.0);',
    '    float w = smoothstep(0.02, 0.15, hsv.y);',
    '    float satF = mix(1.0, vHs * 2.0, w) * (vLs * 2.0);',
    '    c = clamp(mix(vec3(dot(c, LUMA)), c, satF), 0.0, 1.0);',
    '    vec3 h3 = rgb2hsv(c);',
    '    h3.x = fract(h3.x + (vHh - 0.5) * 2.0 * (1.0 / 6.0) * w);',
    '    c = hsv2rgb(h3);',
    '    c = clamp(c * mix(1.0, vHl * 2.0, w), 0.0, 1.0);',
    '  }',
    '  if (uStop > 0.5) { gl_FragColor = vec4(c, 1.0); return; }',
    // secondary (HSL qualifier)
    '  vec3 c0 = c;',
    '  if (uSec0.x > 0.5) {',
    '    vec3 hsv = rgb2hsv(c);',
    '    float l0 = dot(c, LUMA);',
    '    float dh = abs(hsv.x - uSec0.y);',
    '    dh = min(dh, 1.0 - dh);',
    '    float mh = 1.0 - smoothstep(uSec0.z, uSec0.z + uSec0.w, dh);',
    '    float ms = smoothstep(uSec1.x - uSec1.z, uSec1.x, hsv.y) * (1.0 - smoothstep(uSec1.y, uSec1.y + uSec1.z, hsv.y));',
    '    float ml = smoothstep(uSec2.x - uSec2.z, uSec2.x, l0) * (1.0 - smoothstep(uSec2.y, uSec2.y + uSec2.z, l0));',
    '    float m = mh * ms * ml;',
    '    if (uSec2.w > 0.5) m = 1.0 - m;',
    '    if (uSec3.w > 0.5 && uBake < 0.5) { gl_FragColor = vec4(mix(vec3(l0 * 0.22), c0, m), 1.0); return; }',
    '    vec3 h2 = hsv;',
    '    h2.x = fract(h2.x + uSec3.x);',
    '    vec3 adj = hsv2rgb(h2);',
    '    adj = mix(vec3(dot(adj, LUMA)), adj, uSec3.y);',
    '    adj = clamp(adj, 0.0, 1.0) * exp2(uSec3.z);',
    '    c = mix(c, adj, m);',
    '  }',
    // vignette
    '  if (abs(uVig.x) > 0.001) {',
    '    vec2 q = (vUv - 0.5) * 2.0;',
    '    float d = length(q) * 0.70711;',
    '    float vm = smoothstep(uVig.y, uVig.y + uVig.z, d);',
    '    c = max(c * (1.0 + uVig.x * vm), 0.0);',
    '  }',
    // fade (matte blacks)
    '  c = c * (1.0 - 0.15 * uB.z) + 0.15 * uB.z;',
    '  c = clamp(c, 0.0, 1.0);',
    // creative LUT
    '  if (uFlags.z > 0.5) c = mix(c, applyLut(c), uLutInfo.y);',
    // blend with the original
    '  c = mix(raw, c, uC.w);',
    // film grain (resolution independent cell size)
    '  if (uC.z > 0.001 && uBake < 0.5) {',
    '    float n = hash(floor(vUv * vec2(1280.0, 720.0)) + vec2(uTime * 13.0, uTime * 7.0));',
    '    float lg = dot(c, LUMA);',
    '    c += (n - 0.5) * uC.z * 0.18 * (1.0 - 0.6 * abs(lg * 2.0 - 1.0));',
    '  }',
    '  c = clamp(c, 0.0, 1.0);',
    '  if (vUv.x < uFlags.w) c = raw;',
    '  gl_FragColor = vec4(c, 1.0);',
    '}'
  ].join('\n');

  var UNIFORMS = ['uFlipY', 'uVideo', 'uCurves', 'uHueCurves', 'uLut', 'uTexel', 'uAspect', 'uTime', 'uA', 'uB', 'uC', 'uWB',
    'uVig', 'uLift', 'uGamma', 'uGain', 'uOffset', 'uFlags', 'uLutInfo', 'uSec0', 'uSec1', 'uSec2', 'uSec3', 'uStop', 'uBake'];

  function Renderer(canvas, opts) {
    opts = opts || {};
    this.canvas = canvas;
    this.forceGL1 = !!opts.forceGL1;
    this.ok = false;
    this.lost = false;
    this.onLost = null;
    this.onRestored = null;
    this._curveData = null; this._hueData = null; this._lut = null;
    var self = this;
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); self.lost = true; if (self.onLost) self.onLost(); }, false);
    canvas.addEventListener('webglcontextrestored', function () {
      try { self._init(); self.lost = false; self._restore(); if (self.onRestored) self.onRestored(); } catch (err) { self.ok = false; }
    }, false);
    this._init();
  }
  CL.Renderer = Renderer;

  Renderer.prototype._init = function () {
    var canvas = this.canvas, gl = null;
    var attrs = { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
    if (!this.forceGL1) gl = canvas.getContext('webgl2', attrs);
    this.version = gl ? 2 : 1;
    if (!gl) gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
    if (!gl) { this.ok = false; return; }
    this.gl = gl;
    var vs = this._shader(gl.VERTEX_SHADER, VS), fs = this._shader(gl.FRAGMENT_SHADER, FS);
    var prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Shader link failed: ' + gl.getProgramInfoLog(prog));
    this.prog = prog;
    this.loc = {};
    for (var i = 0; i < UNIFORMS.length; i++) this.loc[UNIFORMS[i]] = gl.getUniformLocation(prog, UNIFORMS[i]);
    this.buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);

    this.texVideo = this._tex(gl.LINEAR);
    this.texCurves = this._tex(gl.LINEAR);
    this.texHue = this._tex(gl.LINEAR);
    this.texLut = this._tex(gl.LINEAR);
    this.texDummy = this._tex(gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, this.texDummy);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    var neutral = CL.packRows([0, 1, 2, 3].map(function () { var a = new Float32Array(256); for (var k = 0; k < 256; k++) a[k] = k / 255; return a; }));
    this._putTex(this.texCurves, 256, 4, neutral);
    this._putTex(this.texHue, 256, 4, neutral);
    this.vw = 0; this.vh = 0; this.hasLut = false; this.lutSize = 2;
    this.fbo = null; this.fboTex = null; this.fboW = 0; this.fboH = 0;
    this.ok = true;
  };
  Renderer.prototype._shader = function (type, src) {
    var gl = this.gl, s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader compile failed: ' + gl.getShaderInfoLog(s));
    return s;
  };
  Renderer.prototype._tex = function (filter) {
    var gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  Renderer.prototype._putTex = function (tex, w, h, data) {
    var gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  };
  Renderer.prototype._restore = function () {
    if (this._curveData) this.setCurveData(this._curveData);
    if (this._hueData) this.setHueData(this._hueData);
    if (this._lut) this.setLut(this._lut);
  };

  Renderer.prototype.maxSize = function () {
    var gl = this.gl;
    var a = gl.getParameter(gl.MAX_TEXTURE_SIZE), b = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), c = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    return Math.min(a, b, c[0], c[1]);
  };
  Renderer.prototype.resize = function (w, h) {
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  };
  Renderer.prototype.uploadVideo = function (video) {
    var gl = this.gl, w = video.videoWidth, h = video.videoHeight;
    if (!w || !h || video.readyState < 2 || this.lost) return false;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texVideo);
    if (w !== this.vw || h !== this.vh) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      this.vw = w; this.vh = h;
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, video);
    }
    return true;
  };
  Renderer.prototype.setCurveData = function (u8) { this._curveData = u8; this._putTex(this.texCurves, 256, 4, u8); };
  Renderer.prototype.setHueData = function (u8) { this._hueData = u8; this._putTex(this.texHue, 256, 4, u8); };
  Renderer.prototype.setLut = function (atlas) {
    this._lut = atlas;
    this._putTex(this.texLut, atlas.width, atlas.height, atlas.data);
    this.hasLut = true; this.lutSize = atlas.size;
  };
  Renderer.prototype.clearLut = function () { this._lut = null; this.hasLut = false; this.lutSize = 2; };

  Renderer.prototype._setUniforms = function (u) {
    var gl = this.gl;
    for (var k in u) {
      var loc = this.loc[k]; if (loc == null) continue;
      var v = u[k];
      if (typeof v === 'number') gl.uniform1f(loc, v);
      else if (v.length === 2) gl.uniform2f(loc, v[0], v[1]);
      else if (v.length === 3) gl.uniform3f(loc, v[0], v[1], v[2]);
      else if (v.length === 4) gl.uniform4f(loc, v[0], v[1], v[2], v[3]);
    }
  };
  Renderer.prototype._bind = function (srcTex) {
    var gl = this.gl;
    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex || this.texVideo);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texCurves);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.texHue);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.hasLut ? this.texLut : this.texDummy);
    gl.uniform1i(this.loc.uVideo, 0); gl.uniform1i(this.loc.uCurves, 1);
    gl.uniform1i(this.loc.uHueCurves, 2); gl.uniform1i(this.loc.uLut, 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  };

  /* draw the graded frame into the visible canvas */
  Renderer.prototype.draw = function (u) {
    if (!this.ok || this.lost) return;
    var gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this._bind(null);
    gl.uniform1f(this.loc.uFlipY, 0);
    this._setUniforms(u);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  Renderer.prototype._ensureFbo = function (w, h) {
    var gl = this.gl;
    if (this.fbo && this.fboW === w && this.fboH === h) return;
    if (this.fbo) { gl.deleteFramebuffer(this.fbo); gl.deleteTexture(this.fboTex); }
    this.fboTex = this._tex(gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fboTex, 0);
    this.fboW = w; this.fboH = h;
  };
  /* small offscreen render used by the scopes and the colour pickers; returns RGBA bytes (row 0 = bottom) */
  Renderer.prototype.renderSmall = function (u, w, h) {
    if (!this.ok || this.lost) return null;
    var gl = this.gl;
    this._ensureFbo(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, w, h);
    this._bind(null);
    gl.uniform1f(this.loc.uFlipY, 0);
    this._setUniforms(u);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    var buf = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return buf;
  };

  /* run an identity colour cube through the exact same shader -> pixel data for a .cube export */
  Renderer.prototype.bakeLut = function (u, N) {
    var gl = this.gl, W = N * N, H = N, r, g, b;
    var id = new Uint8Array(W * H * 4);
    for (b = 0; b < N; b++) for (g = 0; g < N; g++) for (r = 0; r < N; r++) {
      var o = (g * W + b * N + r) * 4;
      id[o] = Math.round(r / (N - 1) * 255); id[o + 1] = Math.round(g / (N - 1) * 255); id[o + 2] = Math.round(b / (N - 1) * 255); id[o + 3] = 255;
    }
    var src = this._tex(gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, id);
    var tex = this._tex(gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    var fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, W, H);
    this._bind(src);
    gl.uniform1f(this.loc.uFlipY, 1);
    this._setUniforms(u);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    var out = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb); gl.deleteTexture(tex); gl.deleteTexture(src);
    return { width: W, height: H, data: out };
  };

  /* WebGL capability report used for friendly error messages */
  CL.glSupport = function () {
    try {
      var c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'));
    } catch (e) { return false; }
  };
})(window);
