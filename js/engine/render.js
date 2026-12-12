// WebGL2 renderer (owner: dev-engine).
// SD.engine.init(canvas) -> Promise, SD.engine.buildLevel(world) (called by loadLevel), SD.engine.render(alpha).
// Pipeline: world + sprites drawn into a low-res framebuffer (640x360 * resScale) with per-pixel coloured lights and
// fog, then the first-person view model (SD.view.weapon, C9) on top, then one post pass (screen flash, vignette) to the #view canvas, which is sized to the internal resolution and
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
  // Sprite / view-model shading. Build 1 lit every sprite pixel with a flat 0.9 per light. Normal maps keep that as the
  // base and add SPR_SHAPE * N.(L) relative to the art's average normal (uNAvg), so a normal-mapped sprite is as bright
  // on average as the same sprite lit flat (no darker club), while pixels facing a light get brighter and pixels
  // facing away get darker. Sprites without normals (null page) get exactly the build-1 term.
  var SPR_BASE = 0.9, SPR_SHAPE = 0.55, SPR_MIN = 0.2;
  var SPR_NAVG = [0, 0.03, 0.72];   // average camera-space normal of the packed Blender sprites (measured)
  var VIEW_NAVG = [0, 0.3, 0.7];    // view models are seen from above: their normals lean up
  var VIEW_SPEC = 0.1;    // view-model specular strength (only with a normal map): a small highlight
  var VIEW_FILL = 0.1;    // view-model fill light added to the room's ambient
  var VIEW_MAX = 1.3;     // view-model light cap: it sits right under the lights, so keep its colours from clipping

  var gl, canvas, prog, post, U = {}, PU = {};
  var texArray, texNArray, spr = null, view = null, maskTex, fbo, fboTex, fboDepth, fboW = 0, fboH = 0;
  var texIndex = {}, fallbackLayer = 0;
  var staticBuf, staticCount = 0, dynBuf, glassBuf, sprBuf, viewBuf, vao = {}, postVao;
  var maskW = 0, maskH = 0, maskData = null, flagTex, flagData = null, flagKey = null, flashId = 0;
  var dynArr = new Float32Array(FLOATS * 6 * 256), sprArr = new Float32Array(FLOATS * 6 * 256), glassArr = new Float32Array(FLOATS * 6 * 64), viewArr = new Float32Array(FLOATS * 6);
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

  // Lighting: ambient (vertex colour) + every selected light whose bit is set in the fragment's cell mask, times its
  // path-strength nibble, times a diffuse term from the per-pixel normal (contract C6 normal maps):
  //  - world faces: tangent-space normal from uTexN; T = along u (viewer's right), B = up the wall / north on floors.
  //  - sprites (uMode 1) and the view model (3): camera-space normal from uSprN in basis uBR/uBU/uBF (right, up,
  //    toward the camera); vNrm.z = -1 on mirrored frames flips x. Wrapped (half-Lambert-like) so the side away from a
  //    light keeps some light, plus a small up/down tilt of the ambient. Flat normal maps reproduce build 1's look.
  var FS = [
    '#version 300 es',
    'precision highp float; precision highp int; precision highp sampler2DArray; precision highp usampler2D;',
    'uniform sampler2DArray uTex; uniform sampler2DArray uTexN; uniform sampler2DArray uSpr; uniform sampler2DArray uSprN;',
    'uniform usampler2D uMask; uniform usampler2D uFlags;',
    'uniform int uMode; uniform int uNumLights; uniform float uAlpha; uniform float uSpec;',
    'uniform vec3 uBR; uniform vec3 uBU; uniform vec3 uBF; uniform vec3 uNAvg;',
    'uniform vec4 uLPos[' + MAX_LIGHTS + ']; uniform vec4 uLCol[' + MAX_LIGHTS + ']; uniform vec4 uLExt[' + MAX_LIGHTS + '];',
    'uniform vec3 uCam; uniform vec3 uFogCol; uniform float uFogDen; uniform ivec2 uGrid;',
    'in vec3 vPos; in vec3 vUV; in vec3 vNrm; in vec4 vCol;',
    'out vec4 outColor;',
    'float hash1(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }',
    'vec3 discoCol(float h){ h=fract(h)*6.0; return clamp(vec3(abs(h-3.0)-1.0, 2.0-abs(h-2.0), 2.0-abs(h-4.0)),0.0,1.0); }',
    'void main(){',
    '  vec4 tex; bool sprite = uMode==1 || uMode==3; vec3 N; vec3 NA = vec3(0.0);',
    '  if (vCol.a > 1.5) { tex = vec4(1.0,0.0,1.0,1.0); N = sprite ? uBF : vNrm; NA = N; }',
    '  else if (sprite) {',
    '    tex = texture(uSpr, vUV); if (tex.a < 0.5) discard;',
    // vNrm.z: sign = mirror (flips the normal x), |z| > 1.5 = this page has no normal map (flat, build-1 lighting)
    '    vec3 n = texture(uSprN, vUV).xyz*2.0-1.0; n.x *= sign(vNrm.z);',
    '    N = normalize(uBR*n.x + uBU*n.y + uBF*n.z);',
    '    vec3 na = abs(vNrm.z) > 1.5 ? vec3(0.0,0.0,1.0) : uNAvg;',
    '    NA = uBR*na.x + uBU*na.y + uBF*na.z;',
    '  } else {',
    '    tex = texture(uTex, vUV);',
    '    vec3 n = texture(uTexN, vUV).xyz*2.0-1.0;',
    '    bool flr = abs(vNrm.z) > 0.5;',
    '    vec3 T = flr ? vec3(1.0,0.0,0.0) : vec3(vNrm.y,-vNrm.x,0.0);',
    '    vec3 B = flr ? vec3(0.0,-1.0,0.0) : vec3(0.0,0.0,1.0);',
    '    N = normalize(T*n.x + B*n.y + vNrm*n.z);',
    '  }',
    '  vec3 lit; vec3 spec = vec3(0.0);',
    '  if (vCol.a > 0.5) { lit = vec3(1.0); }',
    '  else {',
    '    vec2 lp = sprite ? vNrm.xy : vPos.xy + vNrm.xy*0.02;',
    '    ivec2 cell = clamp(ivec2(floor(lp)), ivec2(0), uGrid-1);',
    // closed door cell: use the open cell on this side of the panel
    '    uint fl = texelFetch(uFlags, cell, 0).r;',
    '    if (fl != 0u) {',
    '      float sp = (fl & 12u) == 4u ? ' + SD.collide.PANEL_T.toFixed(3) + ' : (fl & 12u) == 8u ? ' + (1 - SD.collide.PANEL_T).toFixed(3) + ' : 0.5;',
    '      if ((fl & 3u) == 1u) cell.y += fract(lp.y) < sp ? -1 : 1; else cell.x += fract(lp.x) < sp ? -1 : 1;',
    '    }',
    '    cell = clamp(cell, ivec2(0), uGrid-1);',
    '    uvec4 m4 = texelFetch(uMask, cell, 0);',
    '    lit = sprite ? vCol.rgb * (1.0 + 0.2*N.z) : vCol.rgb;',
    // the instrument in your hands gets a soft neutral fill (a key light from the player) so it reads in dark rooms
    '    if (uMode==3) lit += ' + VIEW_FILL.toFixed(3) + ' * (0.6 + 0.4*clamp(dot(N, normalize(uBF + uBU*0.5)), 0.0, 1.0));',
    '    vec3 V = normalize(uCam - vPos);',
    '    if ((m4.x|m4.y|m4.z|m4.w) != 0u) for (int i=0;i<' + MAX_LIGHTS + ';i++){',
    '      if (i>=uNumLights) break;',
    '      uint wd = i < 8 ? m4.x : i < 16 ? m4.y : i < 24 ? m4.z : m4.w;',
    '      uint nib = (wd >> uint((i&7)*4)) & 15u; if (nib==0u) continue;',
    '      float fac = float(nib) * (1.0/15.0);',
    '      vec3 L = uLPos[i].xyz - vPos; float d = length(L); float r = uLPos[i].w;',
    '      if (d>=r) continue;',
    '      vec3 Ld = L/max(d,1e-4); float nl = dot(N, Ld);',
    '      float lam = sprite ? max(' + SPR_BASE.toFixed(3) + ' + ' + SPR_SHAPE.toFixed(3) + '*(nl - dot(NA, Ld)), ' + SPR_MIN.toFixed(3) + ') : 0.25 + 0.75*max(nl, 0.0);',
    '      float a = 1.0 - d/r;',
    '      vec3 add;',
    '      if (uLExt[i].x > 0.5) {',
    // disco: rotating grid of coloured spots projected from the light
    '        vec3 dir = -Ld;',
    '        float az = atan(dir.y, dir.x) + uLExt[i].y; float el = asin(clamp(dir.z,-1.0,1.0));',
    '        vec2 g = vec2(az*2.546479, el*3.819719 + 0.35*sin(uLExt[i].y*0.7));',
    '        vec2 id = floor(g); vec2 f = fract(g)-0.5;',
    '        float on = step(0.35, hash1(id+3.1));',
    '        float spot = on*smoothstep(0.30, 0.18, length(f));',
    '        add = uLCol[i].rgb * (discoCol(hash1(id)) * spot * 1.8 + 0.08) * a * fac;',
    '      } else {',
    '        add = uLCol[i].rgb * (a*a*(3.0-2.0*a)) * fac;',
    '      }',
    '      lit += add * lam;',
    '      if (uSpec > 0.0 && nl > 0.0) spec += add * pow(max(dot(N, normalize(Ld+V)), 0.0), 20.0);',
    '    }',
    '    lit = min(lit, vec3(uMode==3 ? ' + VIEW_MAX.toFixed(3) + ' : 2.4));',
    '  }',
    '  vec3 c = tex.rgb * lit + spec * uSpec;',
    '  if (uMode != 3) {',
    '    float dist = length(vPos - uCam);',
    '    float fog = 1.0 - exp(-uFogDen*dist);',
    '    if (vCol.a > 0.5) fog *= 0.5;',
    '    c = mix(c, uFogCol, clamp(fog,0.0,1.0));',
    '  }',
    '  outColor = vec4(c, uMode==2 ? tex.a*uAlpha : uMode==3 ? uAlpha : 1.0);',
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
  var FLAT_N = [128, 128, 255, 255];
  function fillFlat(n) { var d = new Uint8Array(n * 4); for (var i = 0; i < d.length; i += 4) { d[i] = 128; d[i + 1] = 128; d[i + 2] = 255; d[i + 3] = 255; } return d; }
  // Normal maps are data: no colour-space conversion, no premultiplication.
  function rawUpload(on) {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, on ? gl.NONE : gl.BROWSER_DEFAULT_WEBGL);
  }
  function stripData(img, size, n) {
    var c = document.createElement('canvas'); c.width = size; c.height = size * n;
    var g = c.getContext('2d'); g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, size, size * n).data;
  }
  // Textures (contract C6): colour strip -> layers 0..n-1 plus a checker fallback layer; normals strip (or flat).
  function buildTextureArray(info, img, nimg) {
    var size = info.size || 64, names = (img && info.names) || [];
    var n = names.length + 1;
    fallbackLayer = names.length;
    var data = new Uint8Array(size * size * 4 * n);
    if (img && names.length) data.set(stripData(img, size, names.length), 0);
    data.set(checker(size), size * size * 4 * names.length);
    texIndex = {};
    names.forEach(function (nm, i) { texIndex[nm] = i; });
    texArray = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texArray);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, size, size, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    setNearest(gl.TEXTURE_2D_ARRAY, gl.REPEAT);
    texNArray = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texNArray);
    if (nimg && names.length) {
      var nd = fillFlat(size * size * n);
      rawUpload(true);
      // a DOM image uploaded with depth hn is split into hn slices of UNPACK_IMAGE_HEIGHT rows (no canvas round trip)
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, size, size, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, nd);
      var hn = Math.min(names.length, Math.floor(nimg.height / size));
      if (nimg.width === size && hn > 0) {
        gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, size);
        if (nimg.height === size * hn) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, size, size, hn, gl.RGBA, gl.UNSIGNED_BYTE, nimg);
        else gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, size, size, hn, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(stripData(nimg, size, hn).buffer));
        gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, 0);
      } else console.warn('engine: texture normals strip does not match the colour strip; using flat normals');
      rawUpload(false);
    } else {
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(FLAT_N));
    }
    setNearest(gl.TEXTURE_2D_ARRAY, gl.REPEAT);
  }
  // Atlas pages (sprites, view) as one TEXTURE_2D_ARRAY of the largest page size; normals as a second array whose
  // missing pages are flat. Returns { tex, ntex, w, h, pages }.
  function buildPages(imgs, nimgs, fallbackChecker) {
    var w = 0, h = 0, n = imgs.length;
    imgs.forEach(function (im) { if (im) { w = Math.max(w, im.width); h = Math.max(h, im.height); } });
    var out = { w: w || 8, h: h || 8, pages: n, has: imgs.map(function (im, i) { return !!(im && nimgs[i]); }) };
    out.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, out.tex);
    if (!w) {
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, 8, 8, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, fallbackChecker ? checker(8) : new Uint8Array(256));
    } else {
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, w, h, n);
      rawUpload(false);
      for (var i = 0; i < n; i++) if (imgs[i]) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, imgs[i].width, imgs[i].height, 1, gl.RGBA, gl.UNSIGNED_BYTE, imgs[i]);
    }
    setNearest(gl.TEXTURE_2D_ARRAY, gl.CLAMP_TO_EDGE);
    out.ntex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, out.ntex);
    var any = w && nimgs.some(function (im, i) { return im && i < n; });
    if (!any) {
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(FLAT_N));
      out.normals = 0;
    } else {
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, w, h, n);
      var flat = null;
      rawUpload(true);
      out.normals = 0;
      for (var j = 0; j < n; j++) {
        var im = nimgs[j];
        // a flat layer under every page first: pages smaller than the array and missing normal pages stay flat
        if (!im || im.width < w || im.height < h) {
          flat = flat || fillFlat(w * h);
          gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, j, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, flat);
        }
        if (im) { gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, j, Math.min(im.width, w), Math.min(im.height, h), 1, gl.RGBA, gl.UNSIGNED_BYTE, im); out.normals++; }
      }
      rawUpload(false);
    }
    setNearest(gl.TEXTURE_2D_ARRAY, gl.CLAMP_TO_EDGE);
    return out;
  }
  function dropPages(P) { if (P) { gl.deleteTexture(P.tex); gl.deleteTexture(P.ntex); } }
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
    maskW = w.w; maskH = w.h; maskData = new Uint32Array(maskW * maskH * 4);
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, maskW, maskH, 0, gl.RGBA_INTEGER, gl.UNSIGNED_INT, maskData);
    flagData = new Uint8Array(maskW * maskH); flagKey = null;
    gl.bindTexture(gl.TEXTURE_2D, flagTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8UI, maskW, maskH, 0, gl.RED_INTEGER, gl.UNSIGNED_BYTE, flagData);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    w.lights.forEach(function (l) { l._reach = null; });
    E._resetLights();
    builtWorld = w; doorKey = '';
    E.stats.staticVerts = staticCount;
  };

  function sideLight(w, c, dx, dy) {
    var n = SD.collide.cell(c.cx + dx, c.cy + dy);
    return baseLight(w, n && !n.solid ? n : c);
  }
  // Doors, lifts (dynamic) and glass panes, rebuilt every frame (few cells).
  function buildDynamic(w, D, G) {
    var T = SD.collide.PANEL_T;
    for (var i = 0; i < w.movers.length; i++) {
      var m = w.movers[i], c = w.cells[m.cy * w.w + m.cx], col = baseLight(w, c);
      if (m.kind === 'door') {
        var H = c.ch - c.fh, zb = c.fh + m.open * H, off = m.open * H, layer = E.texIndex((c.door && c.door.tex) || c.wall);
        if (m.open >= 0.999) continue;
        // each face takes the base light of the open cell it faces, like the walls beside it
        var pb = SD.collide.panelBox(c);
        if (c.axis === 'x') {
          var y0 = pb[1], y1 = pb[3];
          wallQuad(D, c.cx + 1, y0, c.cx, y0, -(c.cx + 1), -c.cx, zb, c.ch, off, layer, 0, -1, sideLight(w, c, 0, -1), 1);
          wallQuad(D, c.cx, y1, c.cx + 1, y1, c.cx, c.cx + 1, zb, c.ch, off, layer, 0, 1, sideLight(w, c, 0, 1), 1);
          if (m.open > 0) flatQuad(D, c.cx, y0, c.cx + 1, y1, zb, layer, -1, col, 0.6);
        } else {
          var x0 = pb[0], x1 = pb[2];
          wallQuad(D, x0, c.cy, x0, c.cy + 1, c.cy, c.cy + 1, zb, c.ch, off, layer, -1, 0, sideLight(w, c, -1, 0), 0.82);
          wallQuad(D, x1, c.cy + 1, x1, c.cy, -(c.cy + 1), -c.cy, zb, c.ch, off, layer, 1, 0, sideLight(w, c, 1, 0), 0.82);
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
  function cellPasses(w, cx, cy) { return cx >= 0 && cy >= 0 && cx < w.w && cy < w.h && lightPasses(w.cells[cy * w.w + cx]); }
  // 2D visibility between two points through the grid (walls and closed doors block; glass does not).
  function see2D(w, x0, y0, x1, y1) {
    var cx = Math.floor(x0), cy = Math.floor(y0), tx = Math.floor(x1), ty = Math.floor(y1);
    var dx = x1 - x0, dy = y1 - y0;
    var sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
    var tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity, tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    var tmx = dx !== 0 ? (dx > 0 ? cx + 1 - x0 : x0 - cx) * tdx : Infinity;
    var tmy = dy !== 0 ? (dy > 0 ? cy + 1 - y0 : y0 - cy) * tdy : Infinity;
    for (var g = 0; g < 256; g++) {
      if (cx === tx && cy === ty) return true;
      if (tmx < tmy) { if (tmx > 1) return true; cx += sx; tmx += tdx; } else { if (tmy > 1) return true; cy += sy; tmy += tdy; }
      if (!cellPasses(w, cx, cy)) return false;
    }
    return true;
  }
  function smooth(a) { a = a < 0 ? 0 : a > 1 ? 1 : a; return a * a * (3 - 2 * a); }
  var SAMPLES = [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]];
  // Which cells a light reaches and how strongly (factor 1..15 = n/15 of the shader's straight-line falloff).
  // Dijkstra over open cells gives the path length p; a cell's factor is the fraction of 5 sample points the light
  // can see directly (full strength) plus, for the hidden part, falloff(p)/falloff(straight distance): light that
  // turns a corner or goes through a doorway fades by path length and stops at the radius.
  // Returns { cells: Int32Array, f: Uint8Array, doors: [cell idx of door cells touched] }.
  function reach(w, x, y, radius) {
    var W_ = w.w, sx = Math.floor(x), sy = Math.floor(y), ox = x, oy = y;
    var dist = new Map(), heap = [], doors = [];
    function push(i, d) { heap.push([d, i]); var k = heap.length - 1; while (k > 0) { var pp = (k - 1) >> 1; if (heap[pp][0] <= heap[k][0]) break; var tt = heap[pp]; heap[pp] = heap[k]; heap[k] = tt; k = pp; } }
    function pop() { var top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; var k = 0; for (;;) { var l = 2 * k + 1, r = l + 1, m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; var tt = heap[m]; heap[m] = heap[k]; heap[k] = tt; k = m; } } return top; }
    function noteDoor(cx, cy) { if (cx >= 0 && cy >= 0 && cx < W_ && cy < w.h) { var c = w.cells[cy * W_ + cx]; if (c.door) doors.push(cy * W_ + cx); } }
    function seed(cx, cy) {
      var d = Math.hypot(cx + 0.5 - ox, cy + 0.5 - oy), i = cy * W_ + cx;
      if (!dist.has(i) || dist.get(i) > d) { dist.set(i, d); push(i, d); }
    }
    if (cellPasses(w, sx, sy)) seed(sx, sy);
    else { // mounted in a wall: light the open cells it touches, seen from just inside them
      for (var d0 = 0; d0 < 4; d0++) {
        var nx = sx + DX[d0], ny = sy + DY[d0];
        var ddx = Math.max(Math.abs(nx + 0.5 - x) - 0.5, 0), ddy = Math.max(Math.abs(ny + 0.5 - y) - 0.5, 0);
        if (ddx + ddy < 0.25 && cellPasses(w, nx, ny)) {
          if (!dist.size) { ox = Math.min(Math.max(x, nx + 0.02), nx + 0.98); oy = Math.min(Math.max(y, ny + 0.02), ny + 0.98); }
          seed(nx, ny);
        }
      }
    }
    var lim = radius + 0.75, done = new Set(), order = [];
    while (heap.length) {
      var top = pop(), i = top[1], g = top[0];
      if (done.has(i) || g > dist.get(i)) continue;
      done.add(i); order.push(i);
      var cx = i % W_, cy = (i / W_) | 0;
      for (var d = 0; d < 8; d++) {
        var ddx2 = d < 4 ? DX[d] : (d & 1 ? 1 : -1), ddy2 = d < 4 ? DY[d] : (d < 6 ? -1 : 1);
        var tx = cx + ddx2, ty = cy + ddy2;
        if (!cellPasses(w, tx, ty)) { if (d < 4) noteDoor(tx, ty); continue; }
        if (d >= 4 && (!cellPasses(w, tx, cy) || !cellPasses(w, cx, ty))) continue;
        var ng = g + (d < 4 ? 1 : 1.41421);
        // path length never below the straight distance
        ng = Math.max(ng, Math.hypot(tx + 0.5 - ox, ty + 0.5 - oy));
        if (ng > lim) continue;
        var ti = ty * W_ + tx;
        if (!dist.has(ti) || dist.get(ti) > ng) { dist.set(ti, ng); push(ti, ng); }
      }
    }
    var cells = [], fs = [];
    for (var k = 0; k < order.length; k++) {
      var idx = order[k], ccx = idx % W_, ccy = (idx / W_) | 0, c = w.cells[idx];
      if (c.door) doors.push(idx);
      var vis = 0;
      for (var s = 0; s < SAMPLES.length; s++) if (see2D(w, ox, oy, ccx + SAMPLES[s][0], ccy + SAMPLES[s][1])) vis++;
      vis /= SAMPLES.length;
      var f = vis;
      if (vis < 1) {
        var e = Math.hypot(ccx + 0.5 - ox, ccy + 0.5 - oy), p = dist.get(idx);
        var fe = smooth(1 - e / radius), fp = smooth(1 - p / radius);
        var ratio = fe > 1e-4 ? Math.min(1, fp / fe) : 0;
        f = vis + (1 - vis) * ratio;
      }
      var q = Math.round(f * 15);
      if (q <= 0) continue;
      cells.push(idx); fs.push(q);
    }
    return { cells: Int32Array.from(cells), f: Uint8Array.from(fs), doors: doors };
  }
  E._reach = reach;
  E._reachCells = function (w, x, y, r) { return Array.from(reach(w, x, y, r).cells); };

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

  // Door state per door cell; when one changes, only static lights whose reach touched that door are recomputed.
  var doorState = {};
  function refreshDoorReach(w) {
    for (var i = 0; i < w.movers.length; i++) {
      var m = w.movers[i]; if (m.kind !== 'door') continue;
      var idx = m.cy * w.w + m.cx, st = m.open < 0.1 ? 0 : 1;
      if (doorState[idx] === st) continue;
      var first = doorState[idx] === undefined;
      doorState[idx] = st;
      if (first) continue;
      for (var j = 0; j < w.lights.length; j++) {
        var l = w.lights[j];
        if (l._reach && l._reach.doors.indexOf(idx) >= 0) l._reach = null;
      }
    }
  }

  // Light selection: rank by estimated contribution (brightness * radius / distance, lights behind the camera count
  // less), keep last frame's picks a bit longer (hysteresis), and fade lights in/out over FADE_S instead of popping.
  var FADE_S = 0.2, fades = {}, lastSel = {}, lastFadeT = null, lastCam = null;
  function gatherLights(w, t, cam) {
    var beat = SD.beatInfo(t), list = [];
    refreshDoorReach(w);
    for (var j = 0; j < w.lights.length; j++) {
      var l = w.lights[j], f = modeFactor(l, t, beat);
      list.push({ key: 's' + j, src: l, x: l.x, y: l.y, z: l.z, r: l.radius, base: l.intensity * Math.max(l.color[0], l.color[1], l.color[2]),
        cr: l.color[0] * f * l.intensity, cg: l.color[1] * f * l.intensity, cb: l.color[2] * f * l.intensity,
        disco: l.mode === 'disco' ? 1 : 0, rot: t * 0.9 + l.index });
    }
    var es = w.entities, a = E._alpha;
    for (var k = 0; k < es.length; k++) {
      var e = es[k], L = e.light;
      if (!L || e.hidden) continue;
      var p = lerpPos(e, a), it = L.intensity == null ? 1 : L.intensity, c = L.color || [1, 1, 1];
      list.push({ key: 'e' + (e.id != null ? e.id : k), x: p[0], y: p[1], z: p[2] + (e.height || 0.3) * 0.5, r: L.radius || 3,
        base: it * Math.max(c[0], c[1], c[2]), cr: c[0] * it, cg: c[1] * it, cb: c[2] * it, disco: 0, rot: 0 });
    }
    for (var m = flashes.length - 1; m >= 0; m--) {
      var fl = flashes[m], age = t - fl.t0;
      if (age > 0.12 || age < -0.01) { flashes.splice(m, 1); continue; }
      var fk = fl.intensity * (1 - age / 0.12);
      list.push({ key: 'f' + fl.id, x: fl.x, y: fl.y, z: fl.z, r: fl.radius, base: fl.intensity * 1.5, cr: fl.color[0] * fk, cg: fl.color[1] * fk, cb: fl.color[2] * fk, disco: 0, rot: 0, noFade: true });
    }
    var fx = Math.cos(cam.a), fy = Math.sin(cam.a);
    for (var n = 0; n < list.length; n++) {
      var o = list[n], dx = o.x - cam.x, dy = o.y - cam.y, dz = o.z - cam.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      var imp = o.base * o.r / Math.max(d, o.r * 0.5, 0.5);
      if (dx * fx + dy * fy < -o.r) imp *= 0.3;        // wholly behind the camera
      if (lastSel[o.key]) imp *= 1.35;                 // hysteresis
      o.score = imp;
    }
    list.sort(function (p, q) { return q.score - p.score || (p.key < q.key ? -1 : 1); });
    var dt = lastFadeT == null ? 0 : Math.max(0, Math.min(0.1, t - lastFadeT));
    lastFadeT = t;
    // a camera cut (teleport, respawn) starts fresh: the new view's lights come on at full strength
    if (!lastCam || Math.abs(cam.x - lastCam.x) + Math.abs(cam.y - lastCam.y) > 1.5) fades = {};
    lastCam = { x: cam.x, y: cam.y };
    var step = dt / FADE_S, out = [], seen = {}, want = {}, fresh = [];
    for (var i = 0; i < list.length; i++) { seen[list[i].key] = true; if (i < MAX_LIGHTS) want[list[i].key] = true; }
    // lights already on screen keep their slot: fade up if still wanted, fade down (then free the slot) if not
    for (var i2 = 0; i2 < list.length; i2++) {
      var L2 = list[i2], fd = fades[L2.key];
      if (fd > 0 && !L2.noFade) {
        fd = want[L2.key] ? Math.min(1, fd + step) : Math.max(0, fd - step);
        fades[L2.key] = fd;
        if (fd > 0) out.push(L2);
      } else if (want[L2.key]) fresh.push(L2);
      else if (!L2.noFade) fades[L2.key] = 0;
    }
    // newly wanted lights take free slots (never-seen ones at full strength, returning ones fade in);
    // muzzle flashes may evict the dimmest fading-out light
    for (var j2 = 0; j2 < fresh.length; j2++) {
      var L3 = fresh[j2], fv = fades[L3.key] === undefined || L3.noFade ? 1 : Math.min(1, step);
      if (out.length >= MAX_LIGHTS) {
        if (!L3.noFade) { fades[L3.key] = 0; continue; }
        var ev = -1, evf = 2;
        for (var q2 = 0; q2 < out.length; q2++) if (!want[out[q2].key] && fades[out[q2].key] < evf) { evf = fades[out[q2].key]; ev = q2; }
        if (ev < 0) continue;
        fades[out[ev].key] = 0; out.splice(ev, 1);
      }
      fades[L3.key] = fv; out.push(L3);
    }
    for (var key in fades) if (!seen[key]) delete fades[key];
    lastSel = {};
    for (var oi = 0; oi < out.length; oi++) {
      var L4 = out[oi], fv = fades[L4.key];
      lastSel[L4.key] = true;
      L4.cr *= fv; L4.cg *= fv; L4.cb *= fv; L4.fade = fv;
    }
    E.stats.selected = out.map(function (o) { return o.key; });
    E.stats.fades = out.map(function (o) { return o.fade; });
    return out;
  }
  E._resetLights = function () { fades = {}; lastSel = {}; lastFadeT = null; lastCam = null; doorState = {}; };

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
      var u0, u1, v0, v1, flag, pg = 0;
      if (reg) {
        u0 = (reg.x + 0.01) / spr.w; u1 = (reg.x + reg.w - 0.01) / spr.w;
        v0 = (reg.y + 0.01) / spr.h; v1 = (reg.y + reg.h - 0.01) / spr.h;
        pg = reg.page || 0;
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
      // normal slot: entity position (light-mask cell) and the mirror sign for the normal map's x
      var ex = p[0], ey = p[1], ms = (flip ? -1 : 1) * (reg && spr.has[pg] ? 1 : 2);
      S.v(lx, ly, zb, u0, v1, pg, ex, ey, ms, col[0], col[1], col[2], flag);
      S.v(hx, hy, zb, u1, v1, pg, ex, ey, ms, col[0], col[1], col[2], flag);
      S.v(hx, hy, zt, u1, v0, pg, ex, ey, ms, col[0], col[1], col[2], flag);
      S.v(lx, ly, zb, u0, v1, pg, ex, ey, ms, col[0], col[1], col[2], flag);
      S.v(hx, hy, zt, u1, v0, pg, ex, ey, ms, col[0], col[1], col[2], flag);
      S.v(lx, ly, zt, u0, v0, pg, ex, ey, ms, col[0], col[1], col[2], flag);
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
    var tx = fovTan(), ty = tx / aspect;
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
  function fovTan() { return Math.tan(Math.max(60, Math.min(120, SD.settings.fov || 90)) * Math.PI / 360); }
  function camBasis(cam) {
    var ca = Math.cos(cam.a), sa = Math.sin(cam.a), cp = Math.cos(cam.p), sp = Math.sin(cam.p);
    return { f: [ca * cp, sa * cp, sp], r: [-sa, ca, 0], u: [-ca * sp, -sa * sp, cp] };
  }

  // ------------------------------------------------------------------ view model (contract C9)
  // SD.view.weapon = { key, dx, dy, scale, alpha }: region `key` of the view atlas drawn with its top-left at
  // (sx + dx, sy + dy) in 640x360 pixels, size w*scale x h*scale. The quad is placed on a plane VIEW_D in front of the
  // eye so the normal world shader lights it per pixel (camera-space normals, the player's cell light mask, muzzle
  // flashes at the instrument); drawn after the world with depth test off. A key missing from the view atlas draws a
  // magenta box; with no view atlas at all nothing is drawn.
  var VIEW_D = 0.25;
  E.hasView = function (key) { var v = SD.ASSETS && SD.ASSETS.view; return !!(v && v.regions && v.regions[key]); };
  function buildViewModel(w, Vw, cam, aspect) {
    var vw = SD.view && SD.view.weapon;
    if (!vw || !vw.key || !w.player || !view) return false;   // no view atlas (build-1 assets): the HUD draws it in 2D
    var regs = SD.ASSETS && SD.ASSETS.view && SD.ASSETS.view.regions, reg = regs && view && regs[vw.key];
    var sc = vw.scale == null ? 1 : vw.scale, x0, y0, pw, ph, flag = 0, u0 = 0, u1 = 0, v0 = 0, v1 = 0, pg = 0;
    if (reg) {
      x0 = (reg.sx || 0) + (vw.dx || 0); y0 = (reg.sy || 0) + (vw.dy || 0); pw = reg.w * sc; ph = reg.h * sc;
      u0 = (reg.x + 0.01) / view.w; u1 = (reg.x + reg.w - 0.01) / view.w;
      v0 = (reg.y + 0.01) / view.h; v1 = (reg.y + reg.h - 0.01) / view.h; pg = reg.page || 0;
    } else {
      if (!E._viewWarned) { E._viewWarned = true; console.warn('engine: no view-model frame ' + vw.key); }
      pw = ph = 96; x0 = 640 - 96 - 48 + (vw.dx || 0); y0 = 360 - 96 + (vw.dy || 0); flag = 2;
    }
    var B = camBasis(cam), tx = fovTan() * VIEW_D, ty = tx / aspect;
    var ox = cam.x + B.f[0] * VIEW_D, oy = cam.y + B.f[1] * VIEW_D, oz = cam.z + B.f[2] * VIEW_D;
    var p = lerpPos(w.player, E._alpha), col = baseLight(w, SD.collide.cellAt(p[0], p[1]));
    function vtx(px, py, u, v) {
      var nx = (px / 320 - 1) * tx, ny = (1 - py / 180) * ty;
      Vw.v(ox + B.r[0] * nx + B.u[0] * ny, oy + B.r[1] * nx + B.u[1] * ny, oz + B.r[2] * nx + B.u[2] * ny,
        u, v, pg, p[0], p[1], reg && view.has[pg] ? 1 : 2, col[0], col[1], col[2], flag);
    }
    var x1 = x0 + pw, y1 = y0 + ph;
    vtx(x0, y1, u0, v1); vtx(x1, y1, u1, v1); vtx(x1, y0, u1, v0);
    vtx(x0, y1, u0, v1); vtx(x1, y0, u1, v0); vtx(x0, y0, u0, v0);
    return true;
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
    var lights = gatherLights(w, cam.t, cam);
    maskData.fill(0);
    for (var i = 0; i < lights.length; i++) {
      var L = lights[i], R;
      if (L.src) { if (!L.src._reach) L.src._reach = reach(w, L.x, L.y, L.r); R = L.src._reach; }
      else R = reach(w, L.x, L.y, L.r);
      var word = i >> 3, shift = (i & 7) * 4, cells = R.cells, fs = R.f;
      for (var k = 0; k < cells.length; k++) { var mi = cells[k] * 4 + word; maskData[mi] = (maskData[mi] | (fs[k] << shift)) >>> 0; }
      lp[i * 4] = L.x; lp[i * 4 + 1] = L.y; lp[i * 4 + 2] = L.z; lp[i * 4 + 3] = L.r;
      lc[i * 4] = L.cr; lc[i * 4 + 1] = L.cg; lc[i * 4 + 2] = L.cb; lc[i * 4 + 3] = 0;
      lx[i * 4] = L.disco; lx[i * 4 + 1] = L.rot; lx[i * 4 + 2] = 0; lx[i * 4 + 3] = 0;
    }
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, flagTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, maskW, maskH, gl.RGBA_INTEGER, gl.UNSIGNED_INT, maskData);
    // closed doors: their cell's surfaces take the light of the open cell on the same side of the panel
    var fk = '';
    for (var di = 0; di < w.movers.length; di++) { var dm = w.movers[di]; if (dm.kind === 'door') fk += dm.open < 0.1 ? '1' : '0'; }
    if (fk !== flagKey) {
      flagKey = fk; flagData.fill(0);
      for (var dj = 0; dj < w.movers.length; dj++) {
        var mv = w.movers[dj];
        if (mv.kind === 'door' && mv.open < 0.1) {
          var dcell = w.cells[mv.cy * w.w + mv.cx], fs = dcell.flush;
          // bits 0-1: panel axis; bits 2-3: where the panel splits the cell (centre, near the low or the high edge)
          flagData[mv.cy * w.w + mv.cx] = (dcell.axis === 'x' ? 1 : 2) | (fs === 'n' || fs === 'w' ? 4 : fs === 's' || fs === 'e' ? 8 : 0);
        }
      }
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, flagTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, maskW, maskH, gl.RED_INTEGER, gl.UNSIGNED_BYTE, flagData);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    }

    // dynamic geometry + sprites
    var D = new Writer(dynArr), G = new Writer(glassArr), S = new Writer(sprArr);
    buildDynamic(w, D, G);
    var nSpr = buildSprites(w, S, cam.x, cam.y, cam.a);
    dynArr = D.a; glassArr = G.a; sprArr = S.a;
    // the HUD decides the view-model pose; ask it now so the drawn pose matches this frame (C9)
    if (SD.view && typeof SD.view.update === 'function') { try { SD.view.update(E._alpha); } catch (err) { console.error(err); } }
    var VW = new Writer(viewArr), hasView = buildViewModel(w, VW, cam, fboW / fboH);
    viewArr = VW.a;
    var B = camBasis(cam);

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
    gl.uniform1f(U.uSpec, 0);
    // sprites: camera-space normals with world up (billboards turn with the camera's yaw only)
    gl.uniform3f(U.uBR, B.r[0], B.r[1], 0); gl.uniform3f(U.uBU, 0, 0, 1);
    var hl = Math.hypot(B.f[0], B.f[1]) || 1;
    gl.uniform3f(U.uBF, -B.f[0] / hl, -B.f[1] / hl, 0);
    gl.uniform3fv(U.uNAvg, SPR_NAVG);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, texArray);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D_ARRAY, texNArray);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, spr.tex);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D_ARRAY, spr.ntex);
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
    if (hasView) {
      // view model: true camera space (pitch included), no depth test, its own atlas on the sprite units
      var vw = SD.view.weapon;
      gl.uniform1i(U.uMode, 3); gl.uniform1f(U.uAlpha, vw.alpha == null ? 1 : Math.max(0, Math.min(1, vw.alpha)));
      gl.uniform1f(U.uSpec, view && view.normals ? VIEW_SPEC : 0);
      gl.uniform3fv(U.uNAvg, VIEW_NAVG);
      gl.uniform3f(U.uBR, B.r[0], B.r[1], B.r[2]); gl.uniform3f(U.uBU, B.u[0], B.u[1], B.u[2]); gl.uniform3f(U.uBF, -B.f[0], -B.f[1], -B.f[2]);
      if (view) {
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, view.tex);
        gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D_ARRAY, view.ntex);
      }
      gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      upload(viewBuf, VW); gl.bindVertexArray(vao.view); gl.drawArrays(gl.TRIANGLES, 0, VW.count()); calls++;
      gl.disable(gl.BLEND); gl.depthMask(true);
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
    E.stats.drawCalls = calls; E.stats.lights = lights.length; E.stats.sprites = nSpr; E.stats.view = hasView ? 1 : 0;
    E.stats.cpuMs = performance.now() - t0;
  };
  function upload(buf, W) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, W.a.subarray(0, W.n), gl.STREAM_DRAW);
  }

  // Called by the ui after settings change (contract C8 'settings'): resolution scale / FOV take effect.
  E.applySettings = function () { if (E.ready) ensureFbo(); };

  // ------------------------------------------------------------------ events
  var SHOT_COLORS = { electric: [1.0, 0.55, 0.3], banjo: [1.0, 0.9, 0.45], bass: [0.6, 0.35, 1.0] };
  SD.on('shot', function (d) {
    if (!d || !SD.world || d.x == null) return;
    flashes.push({ id: ++flashId, x: d.x, y: d.y, z: d.z == null ? 1 : d.z, color: SHOT_COLORS[d.instrument] || [1, 0.8, 0.5],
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
  // Build 2 layout: sprites.pages[] / normals[], textures.normals, view {pages, normals, regions}. The build-1 layout
  // (sprites.image, no normals, no view) still loads: one sprite page, flat normals, no view model.
  E.loadAtlases = async function (A) {
    A = A || {};
    var T = A.textures || {}, Sp = A.sprites || {}, Vw = A.view || null;
    var sPages = Sp.pages || (Sp.image ? [Sp.image] : []), sNorms = Sp.normals || [];
    var vPages = (Vw && Vw.pages) || [], vNorms = (Vw && Vw.normals) || [];
    function all(list) { return Promise.all(list.map(loadImage)); }
    var r = await Promise.all([loadImage(T.image), loadImage(T.normals), all(sPages), all(sNorms), all(vPages), all(vNorms), loadImage(A.hud && A.hud.image)]);
    E.images = { textures: r[0], sprites: r[2][0] || null, spritePages: r[2], view: r[4], hud: r[6] };
    if (texArray) gl.deleteTexture(texArray);
    if (texNArray) gl.deleteTexture(texNArray);
    dropPages(spr); dropPages(view);
    buildTextureArray(T, r[0], r[1]);
    spr = buildPages(r[2], r[3], true);
    view = r[4].length && r[4].some(Boolean) ? buildPages(r[4], r[5], false) : null;
    E.stats.atlas = { spritePages: spr.pages, spriteNormals: spr.normals, texNormals: !!r[1], viewPages: view ? view.pages : 0, viewNormals: view ? view.normals : 0 };
    E._viewWarned = false;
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
      ['uVP', 'uTex', 'uTexN', 'uSpr', 'uSprN', 'uMask', 'uMode', 'uNumLights', 'uAlpha', 'uSpec', 'uBR', 'uBU', 'uBF', 'uNAvg', 'uLPos', 'uLCol', 'uLExt', 'uCam', 'uFogCol', 'uFogDen', 'uGrid', 'uFlags']
        .forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });
      gl.useProgram(prog);
      gl.uniform1i(U.uTex, 0); gl.uniform1i(U.uSpr, 1); gl.uniform1i(U.uMask, 2); gl.uniform1i(U.uFlags, 3); gl.uniform1i(U.uTexN, 4); gl.uniform1i(U.uSprN, 5);
      post = compile(PVS, PFS);
      PU.uImg = gl.getUniformLocation(post, 'uImg'); PU.uFlash = gl.getUniformLocation(post, 'uFlash');
      postVao = gl.createVertexArray();
      dynBuf = gl.createBuffer(); sprBuf = gl.createBuffer(); glassBuf = gl.createBuffer(); viewBuf = gl.createBuffer();
      vao.dyn = makeVao(dynBuf); vao.spr = makeVao(sprBuf); vao.glass = makeVao(glassBuf); vao.view = makeVao(viewBuf);
      maskTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, maskTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, 1, 1, 0, gl.RGBA_INTEGER, gl.UNSIGNED_INT, new Uint32Array(4));
      setNearest(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE);
      flagTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, flagTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8UI, 1, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_BYTE, new Uint8Array(4));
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
