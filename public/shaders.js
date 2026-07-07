// ============================================================
// SHADERS — ambient WebGL background + katana-slash effect.
// Both degrade gracefully: if WebGL isn't available, the
// background falls back to a static CSS gradient and the slash
// falls back to a Canvas2D glowing line. Gameplay never depends
// on shaders working.
// ============================================================
(function (global) {

  const FULLSCREEN_VS = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main(){
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  const BG_FS = `
    precision highp float;
    varying vec2 v_uv;
    uniform float u_time;
    uniform vec2 u_resolution;

    float hash(vec2 p){
      p = fract(p*vec2(123.34, 456.21));
      p += dot(p, p+45.32);
      return fract(p.x*p.y);
    }
    float noise(vec2 p){
      vec2 i = floor(p);
      vec2 f = fract(p);
      float a = hash(i);
      float b = hash(i+vec2(1.0,0.0));
      float c = hash(i+vec2(0.0,1.0));
      float d = hash(i+vec2(1.0,1.0));
      vec2 u = f*f*(3.0-2.0*f);
      return mix(a,b,u.x) + (c-a)*u.y*(1.0-u.x) + (d-b)*u.x*u.y;
    }
    float fbm(vec2 p){
      float v=0.0; float amp=0.55;
      for(int i=0;i<5;i++){
        v += amp*noise(p);
        p *= 2.02;
        amp *= 0.5;
      }
      return v;
    }
    void main(){
      vec2 uv = v_uv;
      vec2 aspectUv = (uv-0.5) * vec2(u_resolution.x/u_resolution.y, 1.0) + 0.5;
      vec2 p = aspectUv * 3.1;
      float t = u_time * 0.028;
      float n1 = fbm(p + vec2(t, -t*0.6));
      float n2 = fbm(p*1.7 - vec2(t*0.35, t*0.22) + 4.1);
      float ink = smoothstep(0.18, 0.92, n1*0.6 + n2*0.4);

      vec3 base = vec3(0.075, 0.102, 0.133);   /* --ink */
      vec3 gold = vec3(0.788, 0.631, 0.353);   /* --gold */
      vec3 verm = vec3(0.722, 0.271, 0.184);   /* --vermillion */

      vec3 col = base;
      col = mix(col, gold, ink*0.10);
      col = mix(col, verm, pow(n2,3.2)*0.09);

      float vig = smoothstep(1.15, 0.2, length(uv-0.5)*1.35);
      col *= mix(0.72, 1.05, vig);

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const SLASH_FS = `
    precision highp float;
    uniform vec2 u_p1;
    uniform vec2 u_p2;
    uniform float u_progress;
    uniform float u_alpha;
    uniform float u_dpr;
    void main(){
      vec2 fragCoord = gl_FragCoord.xy;
      vec2 ba = u_p2 - u_p1;
      float baLen2 = max(dot(ba,ba), 1e-4);
      vec2 pa = fragCoord - u_p1;
      float h = clamp(dot(pa, ba)/baLen2, 0.0, clamp(u_progress, 0.0, 1.0));
      vec2 closest = u_p1 + ba*h;
      float d = distance(fragCoord, closest);

      float core = smoothstep(4.2*u_dpr, 0.0, d);
      float glow = smoothstep(30.0*u_dpr, 0.0, d) * 0.55;
      vec3 col = mix(vec3(0.80,0.63,0.36), vec3(1.0,0.99,0.93), core);
      float a = clamp(core+glow, 0.0, 1.0) * clamp(u_alpha, 0.0, 1.0);
      if (a < 0.004) discard;
      gl_FragColor = vec4(col, a);
    }
  `;

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('Shader compile error: ' + log);
    }
    return sh;
  }

  function link(gl, vsSrc, fsSrc) {
    const vs = compile(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      throw new Error('Program link error: ' + log);
    }
    return prog;
  }

  function makeFullscreenBuffer(gl) {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    // one oversized triangle covering the whole clip space — no seams, only 3 verts
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1,   3, -1,   -1, 3,
    ]), gl.STATIC_DRAW);
    return buf;
  }

  // ---------------- ambient background ----------------
  function initBackground(canvas) {
    let gl;
    try {
      gl = canvas.getContext('webgl', { alpha: false, antialias: false }) ||
           canvas.getContext('experimental-webgl', { alpha: false, antialias: false });
      if (!gl) throw new Error('WebGL unavailable');

      const prog = link(gl, FULLSCREEN_VS, BG_FS);
      const buf = makeFullscreenBuffer(gl);
      const aPos = gl.getAttribLocation(prog, 'a_pos');
      const uTime = gl.getUniformLocation(prog, 'u_time');
      const uRes = gl.getUniformLocation(prog, 'u_resolution');

      const RENDER_SCALE = 0.55; // internal buffer is smaller than CSS size; soft look + fast
      function resize() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, Math.round(window.innerWidth * dpr * RENDER_SCALE));
        const h = Math.max(1, Math.round(window.innerHeight * dpr * RENDER_SCALE));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
          gl.viewport(0, 0, w, h);
        }
      }
      window.addEventListener('resize', resize);
      resize();

      const start = performance.now();
      function frame() {
        gl.useProgram(prog);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
        gl.uniform1f(uTime, (performance.now() - start) / 1000);
        gl.uniform2f(uRes, canvas.width, canvas.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
      return true;
    } catch (e) {
      console.warn('[Onitama] Background shader unavailable, using flat fallback.', e);
      canvas.classList.add('bg-fallback');
      return false;
    }
  }

  // ---------------- katana slash ----------------
  class SlashRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.active = [];
      this.mode = 'none';
      this._dpr = Math.min(window.devicePixelRatio || 1, 2);

      try {
        const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false }) ||
                   canvas.getContext('experimental-webgl', { alpha: true });
        if (!gl) throw new Error('WebGL unavailable');
        this.gl = gl;
        this.program = link(gl, FULLSCREEN_VS, SLASH_FS);
        this.buf = makeFullscreenBuffer(gl);
        this.aPos = gl.getAttribLocation(this.program, 'a_pos');
        this.uP1 = gl.getUniformLocation(this.program, 'u_p1');
        this.uP2 = gl.getUniformLocation(this.program, 'u_p2');
        this.uProgress = gl.getUniformLocation(this.program, 'u_progress');
        this.uAlpha = gl.getUniformLocation(this.program, 'u_alpha');
        this.uDpr = gl.getUniformLocation(this.program, 'u_dpr');
        this.mode = 'webgl';
      } catch (e) {
        console.warn('[Onitama] Slash WebGL unavailable, using Canvas2D fallback.', e);
        this.ctx2d = canvas.getContext('2d');
        this.mode = this.ctx2d ? '2d' : 'none';
      }

      if (this.mode !== 'none') {
        this._resize();
        window.addEventListener('resize', () => this._resize());
        this._loop();
      }
    }

    _resize() {
      const c = this.canvas;
      const dpr = this._dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(c.clientWidth * dpr));
      const h = Math.max(1, Math.round(c.clientHeight * dpr));
      if (c.width !== w || c.height !== h) {
        c.width = w; c.height = h;
        if (this.mode === 'webgl') this.gl.viewport(0, 0, w, h);
      }
    }

    // x1,y1,x2,y2 are CSS pixels relative to the canvas element's own box
    play(x1, y1, x2, y2, opts) {
      if (this.mode === 'none') return;
      opts = opts || {};
      this.active.push({
        x1, y1, x2, y2,
        start: performance.now(),
        drawMs: opts.drawMs || 120,
        holdMs: opts.holdMs || 80,
        fadeMs: opts.fadeMs || 260,
      });
    }

    _progressAlpha(s, now) {
      const t = now - s.start;
      if (t < s.drawMs) return [t / s.drawMs, Math.min(1, t / (s.drawMs * 0.6))];
      if (t < s.drawMs + s.holdMs) return [1, 1];
      const ft = (t - s.drawMs - s.holdMs) / s.fadeMs;
      return [1, Math.max(0, 1 - ft)];
    }

    _loop() {
      const render = () => {
        this._resize();
        const now = performance.now();
        this.active = this.active.filter(s => now - s.start < s.drawMs + s.holdMs + s.fadeMs);
        if (this.mode === 'webgl') this._renderGL(now);
        else this._render2D(now);
        requestAnimationFrame(render);
      };
      requestAnimationFrame(render);
    }

    _renderGL(now) {
      const gl = this.gl;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!this.active.length) return;
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      gl.enableVertexAttribArray(this.aPos);
      gl.vertexAttribPointer(this.aPos, 2, gl.FLOAT, false, 0, 0);
      const dpr = this._dpr;
      for (const s of this.active) {
        const [progress, alpha] = this._progressAlpha(s, now);
        // flip Y: gl_FragCoord is bottom-up, CSS coords are top-down
        const p1x = s.x1 * dpr, p1y = this.canvas.height - s.y1 * dpr;
        const p2x = s.x2 * dpr, p2y = this.canvas.height - s.y2 * dpr;
        gl.uniform2f(this.uP1, p1x, p1y);
        gl.uniform2f(this.uP2, p2x, p2y);
        gl.uniform1f(this.uProgress, progress);
        gl.uniform1f(this.uAlpha, alpha);
        gl.uniform1f(this.uDpr, dpr);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }

    _render2D(now) {
      const ctx = this.ctx2d;
      const dpr = this._dpr;
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      for (const s of this.active) {
        const [progress, alpha] = this._progressAlpha(s, now);
        const x1 = s.x1 * dpr, y1 = s.y1 * dpr;
        const x2 = x1 + (s.x2 - s.x1) * dpr * progress;
        const y2 = y1 + (s.y2 - s.y1) * dpr * progress;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = 'rgba(255,250,240,0.95)';
        ctx.lineWidth = 3 * dpr;
        ctx.lineCap = 'round';
        ctx.shadowColor = 'rgba(201,161,90,0.9)';
        ctx.shadowBlur = 16 * dpr;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  global.Shaders = { initBackground, SlashRenderer };

})(window);
