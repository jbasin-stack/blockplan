// Where everything on the map goes. The rules are fixed, so the same project always looks the same:
// sections run left to right in their own order, and so do the blocks inside one. A wire going forward is
// drawn. A wire going back becomes a name tag at both ends, as on a circuit schematic. A new wire therefore
// never moves the blocks around.
const Layout = (() => {
  const W = 220,
    PIN = 24,
    PICTURE = 124,
    HEAD = 42;
  const head = b => HEAD + (b.preview ? PICTURE : 0),
    height = b => head(b) + Math.max(b.gets.length, b.gives.length, 1) * PIN + 10;
  const BASE = {
    'elk.algorithm': 'layered',
    'elk.direction': 'RIGHT',
    'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.spacing.nodeNode': '44',
    'elk.spacing.edgeNode': '22',
    'elk.spacing.edgeEdge': '14',
    'elk.layered.spacing.edgeEdgeBetweenLayers': '14',
    'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
    'elk.layered.nodePlacement.favorStraightEdges': 'true',
    'elk.layered.thoroughness': '60',
    'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    'elk.layered.crossingMinimization.forceNodeModelOrder': 'true',
  };
  let elk,
    last = {};
  const pinY = (b, side, id) =>
    head(b) + (side ? b.gets : b.gives).findIndex(p => p.id === id) * PIN + PIN / 2;

  return async function layout(map, width, height_) {
    elk ||= new ELK();
    const secs = map.groups.filter(g => map.blocks.some(b => b.group === g.id)),
      B = Object.fromEntries(map.blocks.map(b => [b.id, b])),
      order = secs.map(s => s.id),
      inSec = id => map.blocks.filter(b => b.group === id),
      flat = secs.flatMap(s => inSec(s.id)).map(b => b.id),
      wires = map.links.map((l, i) => ({ ...l, id: 'w' + i }));
    const back = wires.filter(w => flat.indexOf(w.to) <= flat.indexOf(w.from)),
      ahead = wires.filter(w => !back.includes(w)),
      tagged = new Set(back.flatMap(w => [w.from, w.to]));
    const ifs = ahead.some(w => w.when && B[w.from].group !== B[w.to].group),
      pad = tagged.size ? 250 : 70;
    const node = b => ({
      id: b.id,
      width: W,
      height: height(b),
      layoutOptions: { 'elk.portConstraints': 'FIXED_POS' },
      ports: [
        ...b.gets.map(p => ({ id: `${b.id}.${p.id}<`, x: 0, y: pinY(b, 1, p.id), side: 'WEST' })),
        ...b.gives.map(p => ({ id: `${b.id}.${p.id}>`, x: W, y: pinY(b, 0, p.id), side: 'EAST' })),
      ].map(({ side, ...p }) => ({ ...p, width: 0, height: 0, layoutOptions: { 'elk.port.side': side } })),
    });
    let up = null; // the sections in the upper row, when there are two
    const run = edges =>
      elk.layout({
        id: 'root',
        layoutOptions: {
          ...BASE,
          'elk.layered.spacing.nodeNodeBetweenLayers': tagged.size ? '230' : '90',
          'elk.layered.spacing.edgeNodeBetweenLayers': tagged.size || up ? '160' : ifs ? '120' : '34',
        },
        children: secs.map(s => ({
          id: 's:' + s.id,
          layoutOptions: {
            'elk.padding': '[top=48,left=24,bottom=34,right=24]',
            'elk.spacing.nodeNode': '40',
            'elk.layered.spacing.nodeNodeBetweenLayers': inSec(s.id).some(b => tagged.has(b.id))
              ? '150'
              : '70',
          },
          children: inSec(s.id).map(node),
        })),
        edges: edges.map(w => ({
          id: w.id,
          sources: [`${w.from}.${w.out}>`],
          targets: [`${w.to}.${w.in}<`],
        })),
      });
    const place = g => {
      const at = {};
      for (const s of g.children) {
        at[s.id] = { x: s.x, y: s.y, w: s.width, h: s.height };
        for (const c of s.children) at[c.id] = { x: s.x + c.x, y: s.y + c.y, w: c.width, h: c.height };
      }
      return at;
    };
    let g = await run(ahead),
      at = place(g),
      gap = 0;
    // One long row, or two shorter ones, whichever can be shown bigger. The split stays until the sections change.
    const size = (w, h) => Math.min(1.1, (width - 40) / (w + pad), (height_ - 60) / h),
      ends = l => {
        const r = l.map(s => at['s:' + s]);
        return [
          Math.min(...r.map(z => z.x)),
          Math.max(...r.map(z => z.x + z.w)),
          Math.min(...r.map(z => z.y)),
          Math.max(...r.map(z => z.y + z.h)),
        ];
      };
    const key = order.join() + Math.round(width / 260);
    if (last.key === key) up = last.up;
    else {
      let top = size(g.width, g.height) * 1.1;
      for (let i = 1; i < order.length; i++) {
        const a = ends(order.slice(0, i)),
          b = ends(order.slice(i));
        if (a[1] > b[0]) continue;
        const k = size(Math.max(a[1] - a[0], b[1] - b[0]) + 60, a[3] - a[2] + b[3] - b[2] + 84);
        if (k > top) {
          top = k;
          up = new Set(order.slice(0, i));
        }
      }
    }
    last = { key, up };
    const cross = [];
    let shift = () => [0, 0];
    if (up) {
      const high = id => up.has(B[id].group);
      for (const w of ahead) if (high(w.from) !== high(w.to)) cross.push(w);
      g = await run(ahead.filter(w => !cross.includes(w)));
      at = place(g);
      const a = ends(order.filter(s => up.has(s))),
        b = ends(order.filter(s => !up.has(s)));
      gap = a[3] - a[2];
      shift = id => (up.has(B[id]?.group ?? id.slice(2)) ? [44 - a[0], -a[2]] : [44 - b[0], gap + 84 - b[2]]);
      for (const id in at) {
        const [x, y] = shift(id);
        at[id] = { ...at[id], x: at[id].x + x, y: at[id].y + y };
      }
    }
    const lines = [],
      base = { root: [0, 0] };
    for (const s of g.children) base[s.id] = [s.x, s.y];
    const read = n => {
      for (const e of n.edges || []) {
        const w = wires.find(w => w.id === e.id),
          o = base[e.container || n.id] || [0, 0],
          m = shift(w.from),
          mv = p => [p.x + o[0] + m[0], p.y + o[1] + m[1]];
        for (const q of e.sections || [])
          lines.push({
            w,
            p: [q.startPoint, ...(q.bendPoints || []), q.endPoint].map(mv),
            joins: (e.junctionPoints || []).map(mv),
          });
      }
      (n.children || []).forEach(read);
    };
    read(g);
    const tags = [...back],
      pin = (id, p, side) => [at[id].x + (side ? 0 : W), at[id].y + pinY(B[id], side, p)];
    if (cross.length) {
      // Wires between the rows run down the right side and back along the gap. Ones that would have to pass
      // a block to get in become tags.
      const right = Math.max(...order.filter(s => up.has(s)).map(s => at['s:' + s].x + at['s:' + s].w)),
        near = cross.filter(w => at[w.to].x < 44 + 24 + 4),
        from = [...new Set(near.map(w => w.from + '.' + w.out))].sort((a, b) => {
          const y = k => pin(...k.split('.'), 0)[1];
          return y(a) - y(b);
        }),
        one = new Set(near.map(w => w.to + '.' + w.in)).size === 1;
      tags.push(...cross.filter(w => !near.includes(w)));
      for (const w of near) {
        const i = one ? 0 : from.indexOf(w.from + '.' + w.out),
          n = one ? 0 : from.length - i,
          a = pin(w.from, w.out, 0),
          b = pin(w.to, w.in, 1),
          x = right + (tags.length > back.length ? 140 : 26) + n * 12,
          y = gap + 42 + i * 10,
          x2 = 18 - i * 10;
        lines.push({
          w,
          p: [a, [x, a[1]], [x, y], [x2, y], [x2, b[1]], b],
          joins: one && from.indexOf(w.from + '.' + w.out) > 0 ? [[x, a[1]]] : [],
        });
      }
    }
    const all = Object.values(at);
    return {
      at,
      lines,
      tags,
      pad: tags.length ? 250 : 70,
      pin,
      head,
      secs,
      w: Math.max(...all.map(r => r.x + r.w)),
      h: Math.max(...all.map(r => r.y + r.h)),
    };
  };
})();
