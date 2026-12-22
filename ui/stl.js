// Small binary STL viewer. One shared context draws the card pictures; the panel gets its own.
const STL = (() => {
  function parse(buf) {
    const d = new DataView(buf),
      n = d.getUint32(80, true),
      v = new Float32Array(n * 18);
    let lo = [1e9, 1e9, 1e9],
      hi = [-1e9, -1e9, -1e9],
      o = 0;
    for (let i = 0; i < n; i++) {
      const b = 84 + i * 50,
        g = k => d.getFloat32(b + k * 4, true),
        P = [0, 1, 2].map(j => [g(3 + j * 3), g(4 + j * 3), g(5 + j * 3)]);
      const [A, B, C] = P,
        u = B.map((x, k) => x - A[k]),
        w = C.map((x, k) => x - A[k]);
      let N = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const L = Math.hypot(...N) || 1;
      N = N.map(x => x / L);
      for (const q of P) {
        v.set([...q, ...N], o);
        o += 6;
        q.forEach((x, k) => {
          lo[k] = Math.min(lo[k], x);
          hi[k] = Math.max(hi[k], x);
        });
      }
    }
    return {
      v,
      n: n * 3,
      c: lo.map((x, k) => (x + hi[k]) / 2),
      r: Math.hypot(...hi.map((x, k) => x - lo[k])) / 2,
    };
  }
  let turn = [-0.75, 0.55];
  function viewer(cv) {
    const gl = cv.getContext('webgl', { antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('nogl');
    const sh = (t, s) => {
        const x = gl.createShader(t);
        gl.shaderSource(x, s);
        gl.compileShader(x);
        return x;
      },
      pr = gl.createProgram();
    gl.attachShader(
      pr,
      sh(
        gl.VERTEX_SHADER,
        'attribute vec3 p,n;uniform mat3 r;uniform vec3 c;uniform vec2 s;varying float l;void main(){vec3 q=r*(p-c);vec3 m=r*n;l=.38+.62*max(0.,dot(m,normalize(vec3(-.35,.75,.55))));gl_Position=vec4(q.x*s.x,q.y*s.y,-q.z*s.y*.4,1.);}',
      ),
    );
    gl.attachShader(
      pr,
      sh(
        gl.FRAGMENT_SHADER,
        'precision mediump float;varying float l;void main(){gl_FragColor=vec4(vec3(.62,.9,.96)*l,1.);}',
      ),
    );
    gl.linkProgram(pr);
    gl.useProgram(pr);
    gl.enable(gl.DEPTH_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    [
      ['p', 0],
      ['n', 12],
    ].forEach(([a, o]) => {
      const i = gl.getAttribLocation(pr, a);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, o);
    });
    let m;
    const U = k => gl.getUniformLocation(pr, k),
      draw = () => {
        if (!m) return;
        const k = devicePixelRatio || 1,
          w = (cv.width = cv.clientWidth * k),
          H = (cv.height = cv.clientHeight * k);
        if (!w) return;
        gl.viewport(0, 0, w, H);
        gl.clearColor(0.055, 0.086, 0.122, 1);
        gl.clear(16640);
        const [a, b] = turn,
          ca = Math.cos(a),
          sa = Math.sin(a),
          cb = Math.cos(b),
          sb = Math.sin(b);
        gl.uniformMatrix3fv(U('r'), false, [ca, sb * sa, -cb * sa, -sa, sb * ca, -cb * ca, 0, cb, sb]);
        gl.uniform3fv(U('c'), m.c);
        const z = 0.92 / m.r;
        gl.uniform2f(U('s'), z * Math.min(1, H / w), z * Math.min(1, w / H));
        gl.drawArrays(gl.TRIANGLES, 0, m.n);
      };
    let last;
    cv.onpointerdown = e => {
      last = [e.clientX, e.clientY];
      cv.setPointerCapture(e.pointerId);
    };
    cv.onpointermove = e => {
      if (!last) return;
      turn = [
        turn[0] + (e.clientX - last[0]) * 0.01,
        Math.max(-1.5, Math.min(1.5, turn[1] + (e.clientY - last[1]) * 0.01)),
      ];
      last = [e.clientX, e.clientY];
      draw();
    };
    cv.onpointerup = cv.onpointercancel = () => (last = null);
    new ResizeObserver(draw).observe(cv);
    // which point of the part is under the pointer (fractions of the canvas), in the model's own units
    cv.pick = (fx, fy) => {
      if (!m) return null;
      const w = cv.clientWidth,
        H = cv.clientHeight,
        z = 0.92 / m.r,
        sx = z * Math.min(1, H / w),
        sy = z * Math.min(1, w / H),
        X = (fx * 2 - 1) / sx,
        Y = (1 - fy * 2) / sy,
        [a, b] = turn,
        ca = Math.cos(a),
        sa = Math.sin(a),
        cb = Math.cos(b),
        sb = Math.sin(b),
        R = (x, y, k) => [
          ca * x - sa * y,
          sb * sa * x + sb * ca * y + cb * k,
          -cb * sa * x - cb * ca * y + sb * k,
        ];
      let best = null,
        top = -Infinity;
      for (let i = 0; i < m.v.length; i += 18) {
        const P = [0, 6, 12].map(o => [m.v[i + o], m.v[i + o + 1], m.v[i + o + 2]]),
          [A, B, C] = P.map(p => R(p[0] - m.c[0], p[1] - m.c[1], p[2] - m.c[2])),
          d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
        if (Math.abs(d) < 1e-9) continue;
        const u = ((B[1] - C[1]) * (X - C[0]) + (C[0] - B[0]) * (Y - C[1])) / d,
          v = ((C[1] - A[1]) * (X - C[0]) + (A[0] - C[0]) * (Y - C[1])) / d,
          t = 1 - u - v;
        if (u < 0 || v < 0 || t < 0) continue;
        const q = u * A[2] + v * B[2] + t * C[2];
        if (q > top) {
          top = q;
          best = [0, 1, 2].map(k => u * P[0][k] + v * P[1][k] + t * P[2][k]);
        }
      }
      return best;
    };
    return x => {
      m = x.v ? x : parse(x);
      gl.bufferData(gl.ARRAY_BUFFER, m.v, gl.STATIC_DRAW);
      draw();
    };
  }

  let shot;
  function picture(buf, w, h) {
    const n = new DataView(buf).getUint32(80, true);
    if (buf.byteLength < 84 + n * 50 || !n) return '';
    if (!shot) {
      const c = document.createElement('canvas');
      c.style.cssText = 'position:fixed;left:-9999px;top:0;width:' + w * 3 + 'px;height:' + h * 3 + 'px';
      document.body.append(c);
      shot = [c, viewer(c)];
    }
    const t = turn;
    turn = [-0.75, 0.55];
    shot[1](buf);
    const u = shot[0].toDataURL();
    turn = t;
    return u;
  }
  return { viewer, picture };
})();
