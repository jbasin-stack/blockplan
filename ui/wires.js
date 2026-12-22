// Right-angle wiring. Lines run in the gaps, never across a block, and turn as little as possible.
const WIRES = (() => {
  function heap() {
    const h = [];
    return {
      get n() {
        return h.length;
      },
      push(x) {
        let i = h.push(x) - 1;
        while (i) {
          const p = (i - 1) >> 1;
          if (h[p][0] <= h[i][0]) break;
          [h[p], h[i]] = [h[i], h[p]];
          i = p;
        }
      },
      pop() {
        const t = h[0],
          l = h.pop();
        if (h.length) {
          h[0] = l;
          let i = 0;
          for (;;) {
            let c = 2 * i + 1;
            if (c >= h.length) break;
            if (c + 1 < h.length && h[c + 1][0] < h[c][0]) c++;
            if (h[i][0] <= h[c][0]) break;
            [h[c], h[i]] = [h[i], h[c]];
            i = c;
          }
        }
        return t;
      },
    };
  }
  const ports = (r, at, m) =>
    at.flatMap(f => {
      const x = r.x + r.w * f[0] + (f[1] || 0),
        y = r.y + r.h * f[0] + (f[1] || 0);
      return [
        { p: [x, r.y - m], e: [x, r.y], d: 3 },
        { p: [x, r.y + r.h + m], e: [x, r.y + r.h], d: 1 },
        { p: [r.x - m, y], e: [r.x, y], d: 2 },
        { p: [r.x + r.w + m, y], e: [r.x + r.w, y], d: 0 },
      ];
    });
  // solid: rectangles to stay out of. jobs: { from, to, kind }. Same kind may share a line; different kinds keep apart.
  function route(solid, jobs, { m, lanes = [m], at, straight }) {
    const X = new Set(),
      Y = new Set(),
      put = ([x, y]) => {
        X.add(x);
        Y.add(y);
      };
    for (const r of solid) {
      X.add(r.x + r.w / 2);
      Y.add(r.y + r.h / 2);
      for (const l of lanes) {
        put([r.x - l, r.y - l]);
        put([r.x + r.w + l, r.y + r.h + l]);
      }
    }
    // where two boxes face each other, offer both the same spot so the line can run straight
    const facing = (r, o) => {
      const q = [],
        x = [Math.max(r.x, o.x), Math.min(r.x + r.w, o.x + o.w)],
        y = [Math.max(r.y, o.y), Math.min(r.y + r.h, o.y + o.h)];
      if (x[1] - x[0] > 60) {
        const c = (x[0] + x[1]) / 2;
        q.push({ p: [c, r.y - m], e: [c, r.y], d: 3 }, { p: [c, r.y + r.h + m], e: [c, r.y + r.h], d: 1 });
      }
      if (y[1] - y[0] > 60) {
        const c = (y[0] + y[1]) / 2;
        q.push({ p: [r.x - m, c], e: [r.x, c], d: 2 }, { p: [r.x + r.w + m, c], e: [r.x + r.w, c], d: 0 });
      }
      return q;
    };
    const J = jobs.map(j => {
      const a = ports(j.from, at(j, 'from'), m),
        b = ports(j.to, at(j, 'to'), m);
      if (straight) {
        a.push(...facing(j.from, j.to));
        b.push(...facing(j.to, j.from));
      }
      [...a, ...b].forEach(q => put(q.p));
      return { ...j, a, b };
    });
    const xs = [...X].sort((a, b) => a - b),
      ys = [...Y].sort((a, b) => a - b),
      W = xs.length,
      H = ys.length,
      ix = new Map(xs.map((v, i) => [v, i])),
      iy = new Map(ys.map((v, i) => [v, i]));
    if (W * H > 90000) return jobs.map(() => null);
    const shut = new Uint8Array(W * H),
      low = (a, v) => {
        let l = 0,
          h = a.length;
        while (l < h) {
          const c = (l + h) >> 1;
          if (a[c] <= v) l = c + 1;
          else h = c;
        }
        return l;
      };
    for (const r of solid)
      for (let i = low(xs, r.x); i < W && xs[i] < r.x + r.w; i++)
        for (let k = low(ys, r.y); k < H && ys[k] < r.y + r.h; k++) shut[k * W + i] = 1;
    const used = new Map(),
      D = [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ],
      bend = 60;
    return J.map(j => {
      const best = new Float64Array(W * H * 4).fill(Infinity),
        back = new Int32Array(W * H * 4).fill(-1),
        q = heap(),
        goal = new Map(),
        S = new Map();
      for (const p of j.b) {
        const n = iy.get(p.p[1]) * W + ix.get(p.p[0]);
        if (!shut[n]) goal.set(n, p);
      }
      for (const p of j.a) {
        const n = iy.get(p.p[1]) * W + ix.get(p.p[0]),
          s = n * 4 + p.d;
        if (!shut[n]) {
          best[s] = 0;
          S.set(s, p);
          q.push([0, s]);
        }
      }
      let end = -1,
        stop = null;
      while (q.n) {
        const [c, s] = q.pop();
        if (s < 0) {
          end = -s - 1;
          stop = goal.get(end >> 2);
          break;
        }
        if (c > best[s]) continue;
        const n = s >> 2,
          d = s & 3,
          x = n % W,
          y = (n - x) / W;
        if (goal.has(n)) {
          const g = goal.get(n),
            into = (g.d + 2) % 4;
          if (d !== g.d) q.push([c + (d === into ? 0 : bend), -s - 1]);
        }
        for (let e = 0; e < 4; e++) {
          if (e === (d + 2) % 4) continue;
          const a = x + D[e][0],
            b = y + D[e][1];
          if (a < 0 || b < 0 || a >= W || b >= H) continue;
          const t = b * W + a;
          if (shut[t]) continue;
          const u = used.get(Math.min(n, t) * 2 + (e & 1)),
            len = Math.abs(xs[a] - xs[x]) + Math.abs(ys[b] - ys[y]);
          const v =
              c +
              len * (u ? (u === j.kind ? 0.6 : 7) : 1) +
              (e === d ? 0 : bend) +
              (used.get('n' + t) && used.get('n' + t) !== j.kind ? 25 : 0),
            z = t * 4 + e;
          if (v < best[z]) {
            best[z] = v;
            back[z] = s;
            q.push([v, z]);
          }
        }
      }
      if (end < 0) return null;
      const line = [stop.e];
      let s = end;
      for (;;) {
        const n = s >> 2,
          x = n % W,
          y = (n - x) / W;
        line.push([xs[x], ys[y]]);
        used.set('n' + n, j.kind);
        const p = back[s];
        if (p < 0) {
          line.push(S.get(s).e);
          break;
        }
        const o = p >> 2;
        used.set(Math.min(n, o) * 2 + (s & 1), j.kind);
        s = p;
      }
      line.reverse();
      return line.filter(
        (p, i) =>
          !i ||
          i === line.length - 1 ||
          !(
            (line[i - 1][0] === p[0] && p[0] === line[i + 1][0]) ||
            (line[i - 1][1] === p[1] && p[1] === line[i + 1][1])
          ),
      );
    });
  }
  const path = (l, r = 10) =>
    l
      .map((p, i) => {
        if (!i) return `M${p[0]} ${p[1]}`;
        const n = l[i + 1];
        if (!n) return `L${p[0]} ${p[1]}`;
        const o = l[i - 1],
          a = Math.hypot(p[0] - o[0], p[1] - o[1]),
          b = Math.hypot(n[0] - p[0], n[1] - p[1]),
          k = Math.min(r, a / 2, b / 2),
          u = [p[0] - ((p[0] - o[0]) / (a || 1)) * k, p[1] - ((p[1] - o[1]) / (a || 1)) * k],
          v = [p[0] + ((n[0] - p[0]) / (b || 1)) * k, p[1] + ((n[1] - p[1]) / (b || 1)) * k];
        return `L${u[0]} ${u[1]}Q${p[0]} ${p[1]} ${v[0]} ${v[1]}`;
      })
      .join('');
  // the straight parts of a line, best place for a label first: [start, end, is it level, does it run right or down]
  const stretches = l =>
    l
      .slice(1)
      .map((b, i) => {
        const a = l[i],
          flat = a[1] === b[1];
        return [a, b, flat, flat ? b[0] > a[0] : b[1] > a[1]];
      })
      .sort((p, q) => size(q) - size(p));
  const size = ([a, b, flat]) => Math.hypot(b[0] - a[0], b[1] - a[1]) * (flat ? 1.6 : 1);
  return { route, path, stretches };
})();
