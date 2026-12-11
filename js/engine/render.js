// WebGL2 renderer (owner: dev-engine).
// SD.engine.init(canvas) -> Promise, SD.engine.buildLevel(world) (called by loadLevel), SD.engine.render(alpha).
// Pipeline: world + sprites drawn into a low-res framebuffer (640x360 * resScale) with per-pixel coloured lights and
// fog, then one post pass (screen flash, vignette) to the #view canvas, which is sized to the internal resolution and
// upscaled by CSS with image-rendering: pixelated.
//
// Light leaking: every frame up to MAX_LIGHTS lights are chosen (nearest to the camera first). Each light has a
// "reach" set of cells: a flood fill from the light's cell through open cells (walls and closed doors stop it,
// glass lets it through) up to its radius in path length. The reach sets become one 32-bit mask per cell in an R32UI
// texture; the fragment shader only adds light i where bit i of the fragment's cell is set. So a light never shines
// through a wall into the next room, and light that turns a corner fades by path distance. Static lights' reach is
// cached and recomputed only when a door opens or closes.
(function () {
  var E = SD.engine = SD.engine || {};
  var MAX_LIGHTS = 32;
  var BASE_W = 640, BASE_H = 360;
  var FLOATS = 13; // pos3 uvw3 nrm3 col3 flag1
  var PITCH_MAX = 35 * Math.PI / 180;

  var gl, canvas, prog, post, U = {}, PU = {};
  var texArray, sprTex, maskTex, fbo, fboTex, fboDepth, fboW = 0, fboH = 0;
  var texIndex = {}, fallbackLayer = 0;
  var sprAtlasW = 1, sprAtlasH = 1;
  var staticBuf, staticCount = 0, dynBuf, glassBuf, sprBuf, vao = {}, postVao;
  var maskW = 0, maskH = 0, maskData = null;
  var dynArr = new Float32Array(FLOATS * 6 * 256), sprArr = new Float32Array(FLOATS * 6 * 256), glassArr = new Float32Array(FLOATS * 6 * 64);
  var builtWorld = null, doorKey = '';
  var flashes = [];     // muzzle flashes {x,y,z,color,radius,intensity,t0}
  var screenFlash = null, shakeState = null;
  E.ready = false;
  E.stats = { drawCalls: 0, lights: 0, sprites: 0, cpuMs: 0 };
  E.images = {};        // decoded atlases (HTMLImageElement) for 2D canvas users (HUD)

  // ------------------------------------------------------------------ shaders
  var VS = [
    '#version 300 es',
    'layout(location=0) in vec3 aPos; layout(location=1) in vec3 aUV; layout(location=2) in vec3 aNrm;',
    'layout(location=3) in vec4 aCol;',
    'uniform mat4 uVP;',
    'out vec3 vPos; out vec3 vUV; out vec3 vNrm; out vec4 vCol;',
    'void main(){ vPos=aPos; vUV=aUV; vNrm=aNrm; vCol=aCol; gl_Position=uVP*vec4(aPos,1.0); }'
  ].join('\n');

  var FS = [
    '#version 300 es',
    'precision highp float; precision highp int; precision highp sampler2DArray; precision highp usampler2D;',
    'uniform sampler2DArray uTex; uniform sampler2D uSpr; uniform usampler2D uMask;',
    'uniform int uMode; uniform int uNumLights; uniform float uAlpha;',
    'uniform vec4 uLPos[' + MAX_LIGHTS + ']; uniform vec4 uLCol[' + MAX_LIGHTS + ']; uniform vec4 uLExt[' + MAX_LIGHTS + '];',
    'uniform vec3 uCam; uniform vec3 uFogCol; uniform float uFogDen; uniform ivec2 uGrid;',
    'in vec3 vPos; in vec3 vUV; in vec3 vNrm; in vec4 vCol;',
    'out vec4 outColor;',
    'float hash1(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }',
    'vec3 discoCol(float h){ h=fract(h)*6.0; return clamp(vec3(abs(h-3.0)-1.0, 2.0-abs(h-2.0), 2.0-abs(h-4.0)),0.0,1.0); }',
    'void main(){',
    '  vec4 tex; bool sprite = uMode==1;',
    '  if (vCol.a > 1.5) { tex = vec4(1.0,0.0,1.0,1.0); }',
    '  else if (sprite) { tex = texture(uSpr, vUV.xy); if (tex.a < 0.5) discard; }',
    '  else { tex = texture(uTex, vUV); }',
    '  vec3 lit;',
    '  if (vCol.a > 0.5) { lit = vec3(1.0); }',
    '  else {',
    '    vec3 N = sprite ? vec3(0.0) : vNrm;',
    '    vec2 lp = sprite ? vNrm.xy : vPos.xy + vNrm.xy*0.02;',
    '    ivec2 cell = clamp(ivec2(floor(lp)), ivec2(0), uGrid-1);',
    '    uint mask = texelFetch(uMask, cell, 0).r;',
    '    lit = vCol.rgb;',
    '    for (int i=0;i<' + MAX_LIGHTS + ';i++){',
    '      if (i>=uNumLights) break;',
    '      uint mi = mask>>uint(i); if (mi==0u) break; if ((mi&1u)==0u) continue;',
    '      vec3 L = uLPos[i].xyz - vPos; float d = length(L); float r = uLPos[i].w;',
    '      if (d>=r) continue;',
    '      float lam = sprite ? 0.9 : 0.25 + 0.75*max(dot(N, L/max(d,1e-4)), 0.0);',
    '      float a = 1.0 - d/r;',
    '      if (uLExt[i].x > 0.5) {',
    // disco: rotating grid of coloured spots projected from the light
    '        vec3 dir = -L/max(d,1e-4);',
    '        float az = atan(dir.y, dir.x) + uLExt[i].y; float el = asin(clamp(dir.z,-1.0,1.0));',
    '        vec2 g = vec2(az*2.546479, el*3.819719 + 0.35*sin(uLExt[i].y*0.7));',
    '        vec2 id = floor(g); vec2 f = fract(g)-0.5;',
    '        float on = step(0.35, hash1(id+3.1));',
    '        float spot = on*smoothstep(0.30, 0.18, length(f));',
    '        lit += uLCol[i].rgb * (discoCol(hash1(id)) * spot * 1.8 + 0.08) * a * lam;',
    '      } else {',
    '        lit += uLCol[i].rgb * (a*a*(3.0-2.0*a)) * lam;',
    '      }',
    '    }',
    '    lit = min(lit, vec3(2.4));',
    '  }',
    '  vec3 c = tex.rgb * lit;',
    '  float dist = length(vPos - uCam);',
    '  float fog = 1.0 - exp(-uFogDen*dist);',
    '  if (vCol.a > 0.5) fog *= 0.5;',
    '  c = mix(c, uFogCol, clamp(fog,0.0,1.0));',
    '  outColor = vec4(c, uMode==2 ? tex.a*uAlpha : 1.0);',
    '}'
  ].join('\n');

  var PVS = '#version 300 es\nout vec2 vUV; void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUV=p; gl_Position=vec4(p*2.0-1.0,0.0,1.0); }';
  var PFS = [
    '#version 300 es',
    'precision highp float; uniform sampler2D uImg; uniform vec4 uFlash; in vec2 vUV; out vec4 o;',
    'void main(){ vec3 c = texture(uImg, vUV).rgb;',
    '  vec2 q = vUV-0.5; c *= 1.0 - dot(q,q)*0.55;',
    '  c = mix(c, uFlash.rgb, uFlash.a);',
    '  o = vec4(c,1.0); }'
  ].join('\n');

  function compile(vs, fs) {
    function sh(type, src) {
      var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
      return s;
    }
    var p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    return p;
  }

  // ------------------------------------------------------------------ textures
  function loadImage(src) {
    return new Promise(function (res) {
      if (!src) return res(null);
      var img = new Image();
      img.onload = function () { res(img); };
      img.onerror = function () { console.warn('engine: could not decode an atlas image'); res(null); };
      img.src = src;
    });
  }
  function checker(size) {
    var d = new Uint8Array(size * size * 4);
    for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) {
      var i = (y * size + x) * 4, on = ((x >> 3) + (y >> 3)) & 1;
      d[i] = on ? 255 : 40; d[i + 1] = 0; d[i + 2] = on ? 255 : 40; d[i + 3] = 255;
    }
    return d;
  }
  function setNearest(target, wrap) {
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap);
  }
  function buildTextureArray(info, img) {
    var size = info.size || 64, names = (img && info.names) || [];
    var n = names.length + 1;
    fallbackLayer = names.length;
    var data = new Uint8Array(size * size * 4 * n);
    if (img && names.length) {
      var c = document.createElement('canvas'); c.width = size; c.height = size * names.length;
      var g = c.getContext('2d'); g.drawImage(img, 0, 0);
      data.set(g.getImageData(0, 0, size, size * names.length).data, 0);
    }
    data.set(checker(size), size * size * 4 * names.length);
    texIndex = {};
    names.forEach(function (nm, i) { texIndex[nm] = i; });
    texArray = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texArray);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, size, size, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    setNearest(gl.TEXTURE_2D_ARRAY, gl.REPEAT);
  }
  function buildSpriteTexture(img) {
    sprTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, sprTex);
    if (img) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
      sprAtlasW = img.width; sprAtlasH = img.height;
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 8, 8, 0, gl.RGBA, gl.UNSIGNED_BYTE, checker(8));
      sprAtlasW = sprAtlasH = 8;
    }
    setNearest(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE);
  }
  E.texIndex = function (name) { return name != null && texIndex[name] != null ? texIndex[name] : fallbackLayer; };

  // ------------------------------------------------------------------ buffers
  function makeVao(buf) {
    var v = gl.createVertexArray();
    gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    var st = FLOATS * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, st, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, st, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, st, 36);
    gl.bindVertexArray(null);
    return v;
  }

  // Growable float writer.
  function Writer(arr) { this.a = arr; this.n = 0; }
  Writer.prototype.v = function (x, y, z, u, v, l, nx, ny, nz, r, g, b, f) {
    if (this.n + FLOATS > this.a.length) { var na = new Float32Array(this.a.length * 2); na.set(this.a); this.a = na; }
    var a = this.a, i = this.n;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = u; a[i + 4] = v; a[i + 5] = l;
    a[i + 6] = nx; a[i + 7] = ny; a[i + 8] = nz; a[i + 9] = r; a[i + 10] = g; a[i + 11] = b; a[i + 12] = f;
    this.n = i + FLOATS;
  };
  Writer.prototype.count = function () { return this.n / FLOATS; };

  // ------------------------------------------------------------------ level geometry
  function ambientOf(w) { var a = w.level.ambient || [0.22, 0.2, 0.26]; return a; }
  function baseLight(w, c) {
    var a = ambientOf(w), t = (c && c.light) || [0, 0, 0];
    return [a[0] + t[0], a[1] + t[1], a[2] + t[2]];
  }
  E.baseLight = function (x, y) { var w = SD.world; return baseLight(w, SD.collide.cellAt(x, y)); };

  // Vertical quad from p0 to p1 (u grows p0->p1), z in [zb, zt]. v = -z + voff so textures align across cells.
  function wallQuad(W, x0, y0, x1, y1, u0, u1, zb, zt, voff, layer, nx, ny, col, shade) {
    if (zt - zb < 1e-4) return;
    var r = col[0] * shade, g = col[1] * shade, b = col[2] * shade;
    var vb = -zb + voff, vt = -zt + voff;
    W.v(x0, y0, zb, u0, vb, layer, nx, ny, 0, r, g, b, 0);
    W.v(x1, y1, zb, u1, vb, layer, nx, ny, 0, r, g, b, 0);
    W.v(x1, y1, zt, u1, vt, layer, nx, ny, 0, r, g, b, 0);
    W.v(x0, y0, zb, u0, vb, layer, nx, ny, 0, r, g, b, 0);
    W.v(x1, y1, zt, u1, vt, layer, nx, ny, 0, r, g, b, 0);
    W.v(x0, y0, zt, u0, vt, layer, nx, ny, 0, r, g, b, 0);
  }
  function flatQuad(W, x0, y0, x1, y1, z, layer, nz, col, shade) {
    var r = col[0] * shade, g = col[1] * shade, b = col[2] * shade;
    W.v(x0, y0, z, x0, y0, layer, 0, 0, nz, r, g, b, 0);
    W.v(x1, y0, z, x1, y0, layer, 0, 0, nz, r, g, b, 0);
    W.v(x1, y1, z, x1, y1, layer, 0, 0, nz, r, g, b, 0);
    W.v(x0, y0, z, x0, y0, layer, 0, 0, nz, r, g, b, 0);
    W.v(x1, y1, z, x1, y1, layer, 0, 0, nz, r, g, b, 0);
    W.v(x0, y1, z, x0, y1, layer, 0, 0, nz, r, g, b, 0);
  }
  // Edge of cell (cx,cy) toward direction d: 0 E, 1 W, 2 N, 3 S. Returns [x0,y0,x1,y1,u0,u1,nx,ny,shade].
  function edge(cx, cy, d) {
    switch (d) {
      case 0: return [cx + 1, cy, cx + 1, cy + 1, cy, cy + 1, -1, 0, 0.82];
      case 1: return [cx, cy + 1, cx, cy, -(cy + 1), -cy, 1, 0, 0.82];
      case 2: return [cx, cy, cx + 1, cy, cx, cx + 1, 0, 1, 1.0];
      default: return [cx + 1, cy + 1, cx, cy + 1, -(cx + 1), -cx, 0, -1, 1.0];
    }
  }
  var DX = [1, -1, 0, 0], DY = [0, 0, -1, 1];
  // voff: 0 = world-aligned (walls); zt = texture top pinned to the top edge (step fronts show their trim).
  function face(W, c, d, zb, zt, tex, col, voff) {
    var e = edge(c.cx, c.cy, d);
    wallQuad(W, e[0], e[1], e[2], e[3], e[4], e[5], zb, zt, voff || 0, E.texIndex(tex), e[6], e[7], col, e[8]);
  }
  function stepTex(b, a) { return b.side || b.wall || a.side || a.wall; }

  E.buildLevel = function (w) {
    var W = new Writer(new Float32Array(FLOATS * 6 * 4096));
    for (var i = 0; i < w.cells.length; i++) {
      var a = w.cells[i];
      if (a.solid) continue;
      var col = baseLight(w, a);
      if (!a.lift) flatQuad(W, a.cx, a.cy, a.cx + 1, a.cy + 1, a.fh, E.texIndex(a.floor), 1, col, 1.0);
      if (!a.sky) flatQuad(W, a.cx, a.cy, a.cx + 1, a.cy + 1, a.ch, E.texIndex(a.ceil), -1, col, 0.75);
      var afh = a.lift ? Math.min(a.mover.low, a.mover.high) : a.fh;
      for (var d = 0; d < 4; d++) {
        var b = SD.collide.cell(a.cx + DX[d], a.cy + DY[d]);
        if (!b || b.solid) { face(W, a, d, afh, a.ch, (b && b.wall) || a.wall, col); continue; }
        if (!a.lift && !b.lift && b.fh > a.fh) face(W, a, d, a.fh, b.fh, stepTex(b, a), col, b.fh);
        if (b.ch < a.ch) face(W, a, d, Math.max(b.ch, a.fh), a.ch, b.wall || a.wall, col);
      }
    }
    if (!staticBuf) staticBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, staticBuf);
    gl.bufferData(gl.ARRAY_BUFFER, W.a.subarray(0, W.n), gl.STATIC_DRAW);
    staticCount = W.count();
    if (!vao.stat) vao.stat = makeVao(staticBuf);
    // light mask texture sized to the grid
    maskW = w.w; maskH = w.h; maskData = new Uint32Array(maskW * maskH);
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, maskW, maskH, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, maskData);
    builtWorld = w; doorKey = '';
    E.stats.staticVerts = staticCount;
  };

  // Doors, lifts (dynamic) and glass panes, rebuilt every frame (few cells).
  function buildDynamic(w, D, G) {
    var T = 0.07;
    for (var i = 0; i < w.movers.length; i++) {
      var m = w.movers[i], c = w.cells[m.cy * w.w + m.cx], col = baseLight(w, c);
      if (m.kind === 'door') {
        var H = c.ch - c.fh, zb = c.fh + m.open * H, off = m.open * H, layer = E.texIndex((c.door && c.door.tex) || c.wall);
        if (m.open >= 0.999) continue;
        if (c.axis === 'x') {
          var y0 = c.cy + 0.5 - T, y1 = c.cy + 0.5 + T;
          wallQuad(D, c.cx + 1, y0, c.cx, y0, -(c.cx + 1), -c.cx, zb, c.ch, off, layer, 0, -1, col, 1);
          wallQuad(D, c.cx, y1, c.cx + 1, y1, c.cx, c.cx + 1, zb, c.ch, off, layer, 0, 1, col, 1);
          if (m.open > 0) flatQuad(D, c.cx, y0, c.cx + 1, y1, zb, layer, -1, col, 0.6);
        } else {
          var x0 = c.cx + 0.5 - T, x1 = c.cx + 0.5 + T;
          wallQuad(D, x0, c.cy, x0, c.cy + 1, c.cy, c.cy + 1, zb, c.ch, off, layer, -1, 0, col, 0.82);
          wallQuad(D, x1, c.cy + 1, x1, c.cy, -(c.cy + 1), -c.cy, zb, c.ch, off, layer, 1, 0, col, 0.82);
          if (m.open > 0) flatQuad(D, x0, c.cy, x1, c.cy + 1, zb, layer, -1, col, 0.6);
        }
      } else {
        var z = m.z;
        flatQuad(D, c.cx, c.cy, c.cx + 1, c.cy + 1, z, E.texIndex(c.floor), 1, col, 1);
        for (var d = 0; d < 4; d++) {
          var b = SD.collide.cell(c.cx + DX[d], c.cy + DY[d]);
          if (!b || b.solid) continue;
          if (b.lift && (b.cy * w.w + b.cx) < (c.cy * w.w + c.cx)) continue; // pair handled once
          if (b.fh > z) face(D, c, d, z, Math.min(b.fh, c.ch), stepTex(b, c), col, b.fh);
          else if (z > b.fh) face(D, b, d ^ 1, b.fh, Math.min(z, b.ch), c.side || c.wall || b.wall, baseLight(w, b), z);
        }
      }
    }
    for (var j = 0; j < w.cells.length; j++) {
      var g = w.cells[j];
      if (!g.glass || g.broken) continue;
      var gc = baseLight(w, g), gl_ = E.texIndex(g.glassTex || g.wall || 'glass');
      if (g.axis === 'x') {
        var gy = g.cy + 0.5;
        wallQuad(G, g.cx + 1, gy, g.cx, gy, -(g.cx + 1), -g.cx, g.fh, g.ch, 0, gl_, 0, -1, gc, 1);
        wallQuad(G, g.cx, gy, g.cx + 1, gy, g.cx, g.cx + 1, g.fh, g.ch, 0, gl_, 0, 1, gc, 1);
      } else {
        var gx = g.cx + 0.5;
        wallQuad(G, gx, g.cy, gx, g.cy + 1, g.cy, g.cy + 1, g.fh, g.ch, 0, gl_, -1, 0, gc, 1);
        wallQuad(G, gx, g.cy + 1, gx, g.cy, -(g.cy + 1), -g.cy, g.fh, g.ch, 0, gl_, 1, 0, gc, 1);
      }
    }
  }

  // ------------------------------------------------------------------ lights
  function lightPasses(c) {
    if (!c || c.solid) return false;
    if (c.door && c.mover && c.mover.open < 0.1) return false;
    return true;
  }
  // Flood fill from the light through open cells, limited by path length. Returns array of cell indices.
  function reach(w, x, y, radius) {
    var sx = Math.floor(x), sy = Math.floor(y), out = [], seen = new Map(), q = [];
    var lim = radius + 0.75;
    function add(cx, cy, d) {
      if (cx < 0 || cy < 0 || cx >= w.w || cy >= w.h) return;
      var idx = cy * w.w + cx;
      if (seen.has(idx) && seen.get(idx) <= d) return;
      if (!lightPasses(w.cells[idx])) return;
      if (!seen.has(idx)) out.push(idx);
      seen.set(idx, d); q.push(idx);
    }
    var sc = SD.collide.cell(sx, sy);
    if (lightPasses(sc)) add(sx, sy, 0);
    else for (var d0 = 0; d0 < 4; d0++) { // light mounted in a wall: light the cells in front of it
      var nx = sx + DX[d0], ny = sy + DY[d0];
      var ddx = Math.max(Math.abs(nx + 0.5 - x) - 0.5, 0), ddy = Math.max(Math.abs(ny + 0.5 - y) - 0.5, 0);
      if (ddx + ddy < 0.25) add(nx, ny, 0);
    }
    for (var qi = 0; qi < q.length; qi++) {
      var i = q[qi], cx = i % w.w, cy = (i / w.w) | 0, dist = seen.get(i);
      for (var d = 0; d < 4; d++) {
        var tx = cx + DX[d], ty = cy + DY[d];
        // distance from the light to the nearest point of the next cell, but never less than path so far + 1
        var ex = Math.max(Math.abs(tx + 0.5 - x) - 0.5, 0), ey = Math.max(Math.abs(ty + 0.5 - y) - 0.5, 0);
        var nd = Math.max(Math.sqrt(ex * ex + ey * ey), dist + 0.5 * (dist > 0 ? 1 : 0));
        if (nd > lim) continue;
        add(tx, ty, nd);
      }
    }
    return out;
  }
  E._reach = reach;

  function hash(n) { var s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
  function modeFactor(l, t, beat) {
    switch (l.mode) {
      case 'flicker': {
        var k = Math.floor(t * 14 + l.index * 3.7), h = hash(k + l.index * 13.3);
        return h < 0.12 ? 0.15 : 0.7 + 0.3 * hash(k * 1.7 + 5);
      }
      case 'pulse': {
        var f = l.beatSync ? beat.bpm / 60 / 2 : 0.5;
        return 0.55 + 0.45 * Math.sin((t * f + l.index * 0.13) * Math.PI * 2);
      }
      case 'beat': return 0.3 + 0.9 * Math.exp(-beat.phase * 5);
      case 'strobe': return l.beatSync ? (beat.phase < 0.12 ? 1.6 : 0) : ((t * 9 + l.index * 0.37) % 1 < 0.3 ? 1.6 : 0);
      default: return 1;
    }
  }

  function gatherLights(w, t, camX, camY, camZ) {
    var beat = SD.beatInfo(t), list = [];
    // door state key: static reach depends on which doors let light through
    var key = '';
    for (var i = 0; i < w.movers.length; i++) if (w.movers[i].kind === 'door') key += w.movers[i].open < 0.1 ? '0' : '1';
    if (key !== doorKey) { doorKey = key; w.lights.forEach(function (l) { l._reach = null; }); }
    for (var j = 0; j < w.lights.length; j++) {
      var l = w.lights[j], f = modeFactor(l, t, beat);
      if (f <= 0) continue;
      var s = f * l.intensity;
      list.push({ src: l, x: l.x, y: l.y, z: l.z, r: l.radius, cr: l.color[0] * s, cg: l.color[1] * s, cb: l.color[2] * s,
        disco: l.mode === 'disco' ? 1 : 0, rot: t * 0.9 + l.index });
    }
    var es = w.entities, a = E._alpha;
    for (var k = 0; k < es.length; k++) {
      var e = es[k], L = e.light;
      if (!L || e.hidden) continue;
      var p = lerpPos(e, a), it = L.intensity == null ? 1 : L.intensity, c = L.color || [1, 1, 1];
      list.push({ x: p[0], y: p[1], z: p[2] + (e.height || 0.3) * 0.5, r: L.radius || 3, cr: c[0] * it, cg: c[1] * it, cb: c[2] * it, disco: 0, rot: 0 });
    }
    for (var m = flashes.length - 1; m >= 0; m--) {
      var fl = flashes[m], age = t - fl.t0;
      if (age > 0.12 || age < -0.01) { flashes.splice(m, 1); continue; }
      var fk = fl.intensity * (1 - age / 0.12);
      list.push({ x: fl.x, y: fl.y, z: fl.z, r: fl.radius, cr: fl.color[0] * fk, cg: fl.color[1] * fk, cb: fl.color[2] * fk, disco: 0, rot: 0 });
    }
    for (var n = 0; n < list.length; n++) {
      var o = list[n], dx = o.x - camX, dy = o.y - camY, dz = o.z - camZ;
      o.score = Math.sqrt(dx * dx + dy * dy + dz * dz) - o.r * 0.5;
    }
    list.sort(function (p, q) { return p.score - q.score; });
    if (list.length > MAX_LIGHTS) list.length = MAX_LIGHTS;
    return list;
  }

  // ------------------------------------------------------------------ sprites
  function lerpPos(e, a) {
    if (e.px == null) return [e.x, e.y, e.z || 0];
    return [e.px + (e.x - e.px) * a, e.py + (e.y - e.py) * a, (e.pz == null ? e.z : e.pz + ((e.z || 0) - e.pz) * a) || 0];
  }
  var MIRROR = { 5: 3, 6: 2, 7: 1 };
  // Angle index: 0 = the thing faces the camera; indices go counter-clockwise around the thing as seen on the map
  // with north up (so angle 2 = we see its left side, it faces screen-left; 6 = it faces screen-right).
  E.angleIndex = function (e, camX, camY) {
    var toCam = Math.atan2(camY - e.y, camX - e.x);
    var rel = (e.angle || 0) - toCam;
    var i = Math.round(rel / (Math.PI / 4));
    return ((i % 8) + 8) % 8;
  };
  function spriteFrame(e, camX, camY) {
    var def = SD.SPRITES && SD.SPRITES[e.sprite];
    var regs = (SD.ASSETS && SD.ASSETS.sprites && SD.ASSETS.sprites.regions) || {};
    var anim = e.anim || 'idle', fr = 0;
    var ad = def && def.anims && def.anims[anim];
    if (ad) {
      var nf = ad.frames || 1, f = Math.floor((e.animT || 0) * (ad.fps || 8));
      fr = ad.loop === false ? Math.min(f, nf - 1) : ((f % nf) + nf) % nf;
    }
    var ang = 0, mirror = false;
    if (def && def.angles === 8) {
      ang = E.angleIndex(e, camX, camY);
      var base = e.sprite + '/' + anim + '_';
      if (!regs[base + ang + '_' + fr] && MIRROR[ang]) { ang = MIRROR[ang]; mirror = true; }
    }
    var key = e.sprite + '/' + anim + '_' + ang + '_' + fr;
    var reg = regs[key];
    if (!reg && fr) { key = e.sprite + '/' + anim + '_' + ang + '_0'; reg = regs[key]; }
    return { def: def, reg: reg, mirror: mirror };
  }

  function buildSprites(w, S, camX, camY, camA) {
    var es = w.entities, a = E._alpha, rx = -Math.sin(camA), ry = Math.cos(camA), count = 0;
    var fx = Math.cos(camA), fy = Math.sin(camA);
    for (var i = 0; i < es.length; i++) {
      var e = es[i];
      if (e.hidden || !e.sprite) continue;
      var p = lerpPos(e, a);
      var ddx = p[0] - camX, ddy = p[1] - camY;
      if (ddx * fx + ddy * fy < 0.05) continue; // behind the camera
      var fr = spriteFrame(e, camX, camY), def = fr.def, reg = fr.reg;
      var sc = ((def && def.scale) || 1 / 64) * (e.scale || 1);
      var pw, ph;
      if (reg) { pw = reg.w; ph = reg.h; }
      else if (def && def.size) { pw = def.size[0]; ph = def.size[1]; }
      else if (e.kind === 'projectile' || e.kind === 'fx') { pw = ph = 16; }
      else { pw = 32; ph = 48; }
      var ww = pw * sc, hh = ph * sc;
      var flip = !!e.flip !== fr.mirror;
      var u0, u1, v0, v1, flag;
      if (reg) {
        u0 = (reg.x + 0.01) / sprAtlasW; u1 = (reg.x + reg.w - 0.01) / sprAtlasW;
        v0 = (reg.y + 0.01) / sprAtlasH; v1 = (reg.y + reg.h - 0.01) / sprAtlasH;
        if (flip) { var t = u0; u0 = u1; u1 = t; }
        flag = (e.fullbright || (def && def.fullbright)) ? 1 : 0;
      } else { u0 = u1 = v0 = v1 = 0; flag = 2; }
      // Characters/props stand on their feet; projectiles and fx are centred on their position.
      var zb = (e.kind === 'projectile' || e.kind === 'fx') ? p[2] - hh / 2 : p[2];
      // pull the billboard a little toward the camera so it does not clip into walls behind it
      var dl = Math.sqrt(ddx * ddx + ddy * ddy) || 1, pull = Math.min(e.radius || 0.25, ww * 0.5, dl * 0.5);
      var cx = p[0] - ddx / dl * pull, cy = p[1] - ddy / dl * pull;
      var col = baseLight(w, SD.collide.cellAt(p[0], p[1]));
      var lx = cx - rx * ww / 2, ly = cy - ry * ww / 2, hx = cx + rx * ww / 2, hy = cy + ry * ww / 2, zt = zb + hh;
      var ex = p[0], ey = p[1];
      S.v(lx, ly, zb, u0, v1, 0, ex, ey, 0, col[0], col[1], col[2], flag);
      S.v(hx, hy, zb, u1, v1, 0, ex, ey, 0, col[0], col[1], col[2], flag);
      S.v(hx, hy, zt, u1, v0, 0, ex, ey, 0, col[0], col[1], col[2], flag);
      S.v(lx, ly, zb, u0, v1, 0, ex, ey, 0, col[0], col[1], col[2], flag);
      S.v(hx, hy, zt, u1, v0, 0, ex, ey, 0, col[0], col[1], col[2], flag);
      S.v(lx, ly, zt, u0, v0, 0, ex, ey, 0, col[0], col[1], col[2], flag);
      count++;
    }
    return count;
  }

  // ------------------------------------------------------------------ camera
  function camera(w, a) {
    var p = w.player, t = w.time + a * SD.TICK;
    var x, y, z, ang, pitch;
    if (p) {
      var q = lerpPos(p, a);
      x = q[0]; y = q[1]; z = q[2] + (p.eye != null ? p.eye : 0.64) + (p.bob || 0);
      ang = p.pangle != null ? lerpAngle(p.pangle, p.angle || 0, a) : (p.angle || 0);
      pitch = p.pitch || 0;
    } else {
      x = w.w / 2; y = w.h / 2; z = 1; ang = 0; pitch = 0;
    }
    pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pitch));
    if (shakeState) {
      var age = t - shakeState.t0, k = shakeState.amount * Math.max(0, 1 - age / 0.45);
      if (k <= 0.001 || age < -0.01) shakeState = null;
      else {
        var s = Math.min(k, 2);
        x += (hash(t * 60.1) - 0.5) * 0.06 * s; y += (hash(t * 60.1 + 7) - 0.5) * 0.06 * s;
        z += (hash(t * 60.1 + 13) - 0.5) * 0.05 * s; ang += (hash(t * 47.3 + 3) - 0.5) * 0.02 * s;
        pitch += (hash(t * 53.9 + 9) - 0.5) * 0.02 * s;
      }
    }
    return { x: x, y: y, z: z, a: ang, p: pitch, t: t };
  }
  function lerpAngle(a0, a1, t) {
    var d = a1 - a0;
    d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    return a0 + d * t;
  }
  E.lerpAngle = lerpAngle;
  function viewProj(cam, aspect) {
    var ca = Math.cos(cam.a), sa = Math.sin(cam.a), cp = Math.cos(cam.p), sp = Math.sin(cam.p);
    var f = [ca * cp, sa * cp, sp], r = [-sa, ca, 0], u = [-ca * sp, -sa * sp, cp];
    var e = [cam.x, cam.y, cam.z];
    var hfov = Math.max(60, Math.min(120, SD.settings.fov || 90)) * Math.PI / 180;
    var tx = Math.tan(hfov / 2), ty = tx / aspect;
    var n = 0.03, far = 120;
    // view rows
    var V = [r, u, [-f[0], -f[1], -f[2]]];
    var vt = [-(r[0] * e[0] + r[1] * e[1] + r[2] * e[2]), -(u[0] * e[0] + u[1] * e[1] + u[2] * e[2]), (f[0] * e[0] + f[1] * e[1] + f[2] * e[2])];
    var A = (far + n) / (n - far), B = 2 * far * n / (n - far);
    var m = new Float32Array(16);
    // clip = P * V; P = diag(1/tx, 1/ty, A) with w = -z_view
    for (var c = 0; c < 3; c++) {
      m[c * 4 + 0] = V[0][c] / tx;
      m[c * 4 + 1] = V[1][c] / ty;
      m[c * 4 + 2] = A * V[2][c];
      m[c * 4 + 3] = -V[2][c];
    }
    m[12] = vt[0] / tx; m[13] = vt[1] / ty; m[14] = A * vt[2] + B; m[15] = -vt[2];
    return m;
  }
  E.camera = function (a) { return SD.world ? camera(SD.world, a == null ? 1 : a) : null; };

  // ------------------------------------------------------------------ frame
  function ensureFbo() {
    var rs = Math.max(0.25, Math.min(3, SD.settings.resScale || 1));
    var w = Math.round(BASE_W * rs), h = Math.round(BASE_H * rs);
    if (w === fboW && h === fboH) return;
    fboW = w; fboH = h;
    canvas.width = w; canvas.height = h;
    if (!fbo) { fbo = gl.createFramebuffer(); fboTex = gl.createTexture(); fboDepth = gl.createRenderbuffer(); }
    gl.bindTexture(gl.TEXTURE_2D, fboTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    setNearest(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE);
    gl.bindRenderbuffer(gl.RENDERBUFFER, fboDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fboDepth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  var lp = new Float32Array(MAX_LIGHTS * 4), lc = new Float32Array(MAX_LIGHTS * 4), lx = new Float32Array(MAX_LIGHTS * 4);
  E.render = function (alpha) {
    if (!E.ready || !SD.world) return;
    var t0 = performance.now();
    var w = SD.world;
    if (builtWorld !== w) E.buildLevel(w);
    E._alpha = alpha == null ? 1 : alpha;
    ensureFbo();
    var cam = camera(w, E._alpha);
    var level = w.level, fogC = (level.fog && level.fog.color) || [0.05, 0.03, 0.08], fogD = level.fog && level.fog.density != null ? level.fog.density : 0.04;

    // lights + mask
    var lights = gatherLights(w, cam.t, cam.x, cam.y, cam.z);
    maskData.fill(0);
    for (var i = 0; i < lights.length; i++) {
      var L = lights[i], cells;
      if (L.src) { if (!L.src._reach) L.src._reach = reach(w, L.x, L.y, L.r); cells = L.src._reach; }
      else cells = reach(w, L.x, L.y, L.r);
      var bit = (1 << i) >>> 0;
      for (var k = 0; k < cells.length; k++) maskData[cells[k]] |= bit;
      lp[i * 4] = L.x; lp[i * 4 + 1] = L.y; lp[i * 4 + 2] = L.z; lp[i * 4 + 3] = L.r;
      lc[i * 4] = L.cr; lc[i * 4 + 1] = L.cg; lc[i * 4 + 2] = L.cb; lc[i * 4 + 3] = 0;
      lx[i * 4] = L.disco; lx[i * 4 + 1] = L.rot; lx[i * 4 + 2] = 0; lx[i * 4 + 3] = 0;
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, maskW, maskH, gl.RED_INTEGER, gl.UNSIGNED_INT, maskData);

    // dynamic geometry + sprites
    var D = new Writer(dynArr), G = new Writer(glassArr), S = new Writer(sprArr);
    buildDynamic(w, D, G);
    var nSpr = buildSprites(w, S, cam.x, cam.y, cam.a);
    dynArr = D.a; glassArr = G.a; sprArr = S.a;

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, fboW, fboH);
    gl.clearColor(fogC[0], fogC[1], fogC[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(true);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(U.uVP, false, viewProj(cam, fboW / fboH));
    gl.uniform1i(U.uNumLights, lights.length);
    gl.uniform4fv(U.uLPos, lp); gl.uniform4fv(U.uLCol, lc); gl.uniform4fv(U.uLExt, lx);
    gl.uniform3f(U.uCam, cam.x, cam.y, cam.z);
    gl.uniform3f(U.uFogCol, fogC[0], fogC[1], fogC[2]);
    gl.uniform1f(U.uFogDen, fogD);
    gl.uniform2i(U.uGrid, maskW, maskH);
    gl.uniform1f(U.uAlpha, 1);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, texArray);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sprTex);
    var calls = 0;
    gl.uniform1i(U.uMode, 0);
    if (staticCount) { gl.bindVertexArray(vao.stat); gl.drawArrays(gl.TRIANGLES, 0, staticCount); calls++; }
    if (D.n) { upload(dynBuf, D); gl.bindVertexArray(vao.dyn); gl.drawArrays(gl.TRIANGLES, 0, D.count()); calls++; }
    if (S.n) { gl.uniform1i(U.uMode, 1); upload(sprBuf, S); gl.bindVertexArray(vao.spr); gl.drawArrays(gl.TRIANGLES, 0, S.count()); calls++; }
    if (G.n) {
      gl.uniform1i(U.uMode, 2); gl.uniform1f(U.uAlpha, 0.45);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      upload(glassBuf, G); gl.bindVertexArray(vao.glass); gl.drawArrays(gl.TRIANGLES, 0, G.count()); calls++;
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);

    // post: to the canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(post);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fboTex);
    gl.uniform1i(PU.uImg, 0);
    var fa = 0, fc = [1, 1, 1];
    if (screenFlash) {
      var age = cam.t - screenFlash.t0;
      fa = screenFlash.amount * Math.max(0, 1 - age / 0.3);
      fc = screenFlash.color;
      if (fa <= 0 || age < -0.01) screenFlash = null;
    }
    gl.uniform4f(PU.uFlash, fc[0], fc[1], fc[2], Math.min(0.85, fa));
    gl.bindVertexArray(postVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3); calls++;
    gl.bindVertexArray(null);
    E.stats.drawCalls = calls; E.stats.lights = lights.length; E.stats.sprites = nSpr;
    E.stats.cpuMs = performance.now() - t0;
  };
  function upload(buf, W) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, W.a.subarray(0, W.n), gl.STREAM_DRAW);
  }

  // ------------------------------------------------------------------ events
  var SHOT_COLORS = { electric: [1.0, 0.55, 0.3], banjo: [1.0, 0.9, 0.45], bass: [0.6, 0.35, 1.0] };
  SD.on('shot', function (d) {
    if (!d || !SD.world || d.x == null) return;
    flashes.push({ x: d.x, y: d.y, z: d.z == null ? 1 : d.z, color: SHOT_COLORS[d.instrument] || [1, 0.8, 0.5],
      radius: 4, intensity: 1.6 * (d.intensity || 1), t0: SD.world.time });
    if (flashes.length > 8) flashes.shift();
  });
  SD.on('shake', function (d) {
    if (!SD.world) return;
    var amt = (d && d.amount) || 0.5;
    if (!shakeState || amt > shakeState.amount * 0.5) shakeState = { amount: amt, t0: SD.world.time };
  });
  SD.on('flash', function (d) {
    if (!SD.world || !d) return;
    screenFlash = { color: d.color || [1, 1, 1], amount: d.amount == null ? 0.5 : d.amount, t0: SD.world.time };
  });
  SD.on('level_start', function () { flashes.length = 0; screenFlash = null; shakeState = null; });

  // (Re)load the packed atlases (SD.ASSETS shape, contract C6). Also usable to hot-swap art in tests/tools.
  E.loadAtlases = async function (A) {
    A = A || {};
    var imgs = await Promise.all([loadImage(A.textures && A.textures.image), loadImage(A.sprites && A.sprites.image), loadImage(A.hud && A.hud.image)]);
    E.images = { textures: imgs[0], sprites: imgs[1], hud: imgs[2] };
    if (texArray) gl.deleteTexture(texArray);
    if (sprTex) gl.deleteTexture(sprTex);
    buildTextureArray(A.textures || {}, imgs[0]);
    buildSpriteTexture(imgs[1]);
    if (A !== SD.ASSETS) SD.ASSETS = A;
    if (E.ready && SD.world) E.buildLevel(SD.world); // texture layer indices may have changed
  };

  // ------------------------------------------------------------------ init
  var initPromise = null;
  E.init = function (viewCanvas) {
    if (initPromise) return initPromise;
    canvas = viewCanvas || document.getElementById('view');
    initPromise = (async function () {
      gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('WebGL2 is not available');
      E.gl = gl;
      prog = compile(VS, FS);
      ['uVP', 'uTex', 'uSpr', 'uMask', 'uMode', 'uNumLights', 'uAlpha', 'uLPos', 'uLCol', 'uLExt', 'uCam', 'uFogCol', 'uFogDen', 'uGrid']
        .forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });
      gl.useProgram(prog);
      gl.uniform1i(U.uTex, 0); gl.uniform1i(U.uSpr, 1); gl.uniform1i(U.uMask, 2);
      post = compile(PVS, PFS);
      PU.uImg = gl.getUniformLocation(post, 'uImg'); PU.uFlash = gl.getUniformLocation(post, 'uFlash');
      postVao = gl.createVertexArray();
      dynBuf = gl.createBuffer(); sprBuf = gl.createBuffer(); glassBuf = gl.createBuffer();
      vao.dyn = makeVao(dynBuf); vao.spr = makeVao(sprBuf); vao.glass = makeVao(glassBuf);
      maskTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, maskTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, 1, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, new Uint32Array(1));
      setNearest(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE);

      await E.loadAtlases(SD.ASSETS);
      ensureFbo();
      if (SD.input && SD.input.attach) SD.input.attach(canvas);
      E.ready = true;
      if (SD.world) E.buildLevel(SD.world);
      return E;
    })();
    return initPromise;
  };
})();
