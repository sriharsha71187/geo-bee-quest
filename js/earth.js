/* GeoBee Quest — the real-Earth surface under the globes.
 *
 * Paints Natural Earth II (public domain shaded relief: green forests, tan
 * deserts, shaded mountains, white ice, deep-blue ocean trenches) onto a
 * WebGL canvas that sits under the globe's SVG. It uses the same orthographic
 * maths as d3.geoOrthographic().rotate([λ, φ, 0]), so the country borders,
 * markers and tap targets drawn in SVG line up with the picture exactly.
 *
 *   const e = Earth.create(hostEl)   → null when WebGL is missing (the
 *                                      globe then keeps its flat colours)
 *   e.draw(size, cssSize, scale, rot)  size = viewBox px, rot = [λ, φ]
 *   e.onReady(fn)                    called once the picture has loaded
 *   e.destroy()
 *
 * The small picture (2048 px) loads first; the sharp one (4096 px) follows.
 */
window.Earth = (function () {
  const SRC = ["img/earth-2k.jpg?v=1", "img/earth.jpg?v=1"];
  const VS = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;
  // screen pixel → point on the ball → undo the rotation → lon/lat → picture
  const FS = (lod) => `
    ${lod === 2 ? "#extension GL_EXT_shader_texture_lod : enable" : ""}
    precision highp float;
    uniform sampler2D tex; uniform vec2 c; uniform float k; uniform vec2 r; uniform float bias; uniform float dpr;
    const float PI = 3.14159265;
    void main(){
      vec2 s = vec2(gl_FragCoord.x - c.x, gl_FragCoord.y - c.y) / k;
      float rr = dot(s, s);
      if (rr > 1.0) { gl_FragColor = vec4(0.0); return; }
      float X = sqrt(1.0 - rr), Y = s.x, Z = s.y;
      float cp = cos(r.y), sp = sin(r.y);
      float lam = atan(Y, X * cp + Z * sp);
      float phi = asin(clamp(Z * cp - X * sp, -1.0, 1.0));
      float lon = lam - r.x;
      vec2 uv = vec2(fract((lon + PI) / (2.0 * PI)), (PI * 0.5 - phi) / PI);
      ${lod === 1 ? "vec3 col = textureLod(tex, uv, bias).rgb;" : lod === 2 ? "vec3 col = texture2DLodEXT(tex, uv, bias).rgb;" : "vec3 col = texture2D(tex, uv).rgb;"}
      // a little more colour, so desert, forest and ice read apart
      float g = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(g), col, 1.22);
      // sunlight from the upper left, soft so nothing goes dark
      vec3 n = vec3(Y, Z, X);
      float sun = max(dot(n, normalize(vec3(-0.45, 0.55, 0.7))), 0.0);
      col *= 0.78 + 0.32 * sun;
      // the edge of the ball fades into sky-blue air
      float rim = smoothstep(0.55, 1.0, rr);
      col = mix(col, vec3(0.62, 0.82, 1.0), rim * 0.32);
      float a = 1.0 - smoothstep(1.0 - 2.5 / k, 1.0, sqrt(rr));
      gl_FragColor = vec4(col * a, a);
    }`;
  const FS2 = (src) => "#version 300 es\n" + src
    .replace("precision highp float;", "precision highp float; out vec4 outColor;")
    .replace(/gl_FragColor/g, "outColor").replace("texture2D(", "texture(");
  const VS2 = "#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }";

  let shared = null;   // the decoded pictures, shared by every globe on the page
  function loadImages(cb) {
    if (shared) { if (shared.img) cb(shared.img); shared.wait.push(cb); return; }
    shared = { img: null, wait: [cb] };
    SRC.forEach((src, i) => {
      const im = new Image();
      im.decoding = "async";
      im.onload = () => {
        // never swap the sharp one back for the small one
        if (shared.img && shared.img.naturalWidth >= im.naturalWidth) return;
        shared.img = im; shared.wait.forEach((f) => f(im));
      };
      // the sharp one only after the small one has started showing
      if (i === 0) im.src = src; else setTimeout(() => (im.src = src), 600);
    });
  }

  function create(host) {
    const canvas = document.createElement("canvas");
    canvas.className = "earth-canvas";
    canvas.setAttribute("aria-hidden", "true");
    let gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false }), v2 = !!gl;
    if (!gl) gl = canvas.getContext("webgl", { premultipliedAlpha: true }) || canvas.getContext("experimental-webgl");
    if (!gl) return null;
    const lodExt = !v2 && gl.getExtension("EXT_shader_texture_lod");
    const mode = v2 ? 1 : lodExt ? 2 : 0;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, v2 ? VS2 : VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, v2 ? FS2(FS(1)) : FS(mode)));
    gl.bindAttribLocation(prog, 0, "p");
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const U = {};
    ["tex", "c", "k", "r", "bias", "dpr"].forEach((n) => (U[n] = gl.getUniformLocation(prog, n)));
    const tex = gl.createTexture();
    let texW = 0, ready = false, last = null, lost = false;
    const readyFns = [];
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; });
    host.insertBefore(canvas, host.firstChild);

    loadImages((img) => {
      if (lost) return;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      // mipmaps keep the far-away view from shimmering; without an explicit
      // level (old WebGL) they draw a hairline at the date line, so skip them
      if (mode) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
      else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      texW = img.naturalWidth;
      const first = !ready;
      ready = true;
      if (last) draw.apply(null, last);
      if (first) readyFns.splice(0).forEach((f) => Promise.resolve().then(f));
    });

    // size × size (or size × sizeH) drawing units shown at cssSize × cssH css pixels
    function draw(size, cssSize, scale, rot, sizeH, cssH) {
      last = [size, cssSize, scale, rot, sizeH, cssH];
      if (lost) return;
      if (sizeH == null) sizeH = size;
      if (cssH == null) cssH = cssSize * sizeH / size;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const px = Math.round(cssSize * dpr), py = Math.round(cssH * dpr);
      if (canvas.width !== px || canvas.height !== py) { canvas.width = px; canvas.height = py; }
      canvas.style.width = cssSize + "px"; canvas.style.height = cssH + "px";
      gl.viewport(0, 0, px, py);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      if (!ready) return;
      const f = px / size, kpx = scale * f;   // ball radius in device pixels
      gl.uniform1i(U.tex, 0);
      gl.uniform2f(U.c, px / 2, py / 2);
      gl.uniform1f(U.k, kpx);
      gl.uniform2f(U.r, rot[0] * Math.PI / 180, rot[1] * Math.PI / 180);
      // texels per screen pixel across the middle of the ball
      gl.uniform1f(U.bias, Math.max(0, Math.log2(texW / (2 * Math.PI * kpx))));
      gl.uniform1f(U.dpr, dpr);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    return {
      draw,
      // always after create() returns, so the caller has finished setting up
      onReady(fn) { if (ready) Promise.resolve().then(fn); else readyFns.push(fn); },
      destroy() { lost = true; const x = gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); canvas.remove(); },
    };
  }
  return { create };
})();
