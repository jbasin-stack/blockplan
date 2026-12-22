'use strict';
(() => {
  const $ = (s, r = document) => r.querySelector(s),
    demo = window.BLOCKPLAN_DEMO;
  const el = (t, a = {}, ...kids) => {
    const [tag, ...cl] = t.split('.'),
      n = document.createElement(tag || 'div');
    if (cl.length) n.className = cl.join(' ');
    for (const [k, v] of Object.entries(a)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) n[k] = v;
      else if (k in n && k !== 'list' && typeof v !== 'string') n[k] = v;
      else n.setAttribute(k, v === true ? (k.startsWith('aria-') ? 'true' : '') : v);
    }
    n.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
    return n;
  };
  const NS = 'http://www.w3.org/2000/svg',
    I = {
      map: 'M5 3h6v6H5zM13 15h6v6h-6zM8 9v9h5M3 15h0',
      files: 'M4 4h6l2 3h8v12H4z',
      bell: 'M6 17V11a6 6 0 0112 0v6l2 2H4zM10 21h4',
      plus: 'M12 5v14M5 12h14',
      minus: 'M5 12h14',
      x: 'M6 6l12 12M18 6L6 18',
      find: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5',
      down: 'M12 4v11M7 11l5 5 5-5M4 20h16',
      up: 'M12 16V5M7 9l5-5 5 5M4 20h16',
      link: 'M8 12h8M7 8a4 4 0 100 8M17 8a4 4 0 110 8',
      group: 'M4 4h16v16H4zM4 9h16',
      tidy: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
      fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
      send: 'M4 12l16-8-6 16-3-7z',
      undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 010 12h-3',
      edit: 'M4 20l1-5L16 4l4 4L9 19z',
      check: 'M5 12l5 5L20 7',
      web: 'M3 5h18v14H3zM3 9h18',
      phone: 'M8 3h8v18H8zM11 18h2',
      cad: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.500M12 12v9M12 12L4 7.500',
      image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4',
      code: 'M9 7l-5 5 5 5M15 7l5 5-5 5',
      doc: 'M6 3h9l4 4v14H6zM9 12h6M9 16h6',
      table: 'M4 5h16v14H4zM4 10h16M4 14h16M10 5v14',
      target: 'M12 5a7 7 0 100 14 7 7 0 000-14zM12 2v4M12 18v4M2 12h4M18 12h4',
      pin: 'M12 21s7-6.500 7-12a7 7 0 10-14 0c0 5.500 7 12 7 12zM12 7a2 2 0 100 4 2 2 0 000-4z',
      ask: 'M9 9a3 3 0 115 2c-1.500 1-2 1.500-2 3M12 18v.010M12 3a9 9 0 100 18 9 9 0 000-18z',
      key: 'M4 7h16v10H4zM7 10v.010M11 10v.010M15 10v.010M8 14h8',
      wand: 'M5 19L15 9M14 4v3M19 9h3M18 5l2-2M10 5l-1-1',
    };
  const ic = k => {
    const s = document.createElementNS(NS, 'svg'),
      p = document.createElementNS(NS, 'path');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('class', 'i');
    s.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', I[k]);
    s.append(p);
    return s;
  };
  const logo = () => {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('class', 'logo');
    s.setAttribute('aria-hidden', 'true');
    [
      ['#5fd3ea', 2, 2],
      ['#e8a94a', 13, 2],
      ['#7da7e8', 2, 13],
      ['#5fd39a', 13, 13],
    ].forEach(([f, x, y]) => {
      const r = document.createElementNS(NS, 'rect');
      for (const [k, v] of Object.entries({ x, y, width: 9, height: 9, rx: 2, fill: f }))
        r.setAttribute(k, v);
      s.append(r);
    });
    return s;
  };
  const KIND = {
      web: 'Web page',
      phone: 'Phone screen',
      cad: '3D part',
      image: 'Picture',
      code: 'Code',
      doc: 'Document',
      table: 'Table',
    },
    START = {
      web: 'index.html',
      phone: 'index.html',
      cad: 'model.stl',
      image: 'picture.svg',
      code: 'main.py',
      doc: 'README.md',
      table: 'table.csv',
    };
  const slug = s =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40) || 'block',
    enc = p => p.split('/').map(encodeURIComponent).join('/');
  const toast = (t, bad, act) => {
    const d = el(
      bad ? 'div.bad' : 'div',
      {},
      el('span.sp', {}, t),
      act &&
        el(
          'button.btn',
          {
            onclick: () => {
              act[1]();
              d.remove();
            },
          },
          act[0],
        ),
    );
    $('#toast').replaceChildren(d);
    clearTimeout(toast.t);
    toast.t = setTimeout(() => d.remove(), bad || act ? 9000 : 4000);
  };

  // ---- the engine, or the built-in demo
  const token = location.hash.slice(1);
  let P = null;
  const net = demo || {
    async call(p, body) {
      const r = await fetch('/api/' + p, {
          method: body ? 'POST' : 'GET',
          headers: { 'x-blockplan': token, ...(body ? { 'content-type': 'application/json' } : {}) },
          body: body && JSON.stringify(body),
        }),
        j = await r.json();
      if (!r.ok) throw Object.assign(new Error(j.error), j, { code: r.status });
      return j;
    },
    async listen(cb) {
      for (;;) {
        try {
          const r = await fetch('/api/events', { headers: { 'x-blockplan': token } }),
            d = r.body.getReader(),
            t = new TextDecoder();
          let b = '';
          for (;;) {
            const { value, done } = await d.read();
            if (done) break;
            b += t.decode(value, { stream: true });
            const l = b.split('\n\n');
            b = l.pop();
            for (const x of l) if (x.startsWith('data: ')) cb(JSON.parse(x.slice(6)));
          }
        } catch {
          /* retry */
        }
        await new Promise(r => setTimeout(r, 1500));
      }
    },
    url: (where, f, v) => `/raw/${P.key}/${P.id}/${where}/${enc(f)}?v=${encodeURIComponent(v || '')}`,
    frame(n, where, f, v, mark) {
      n.src = this.url(where, f, v) + (mark ? '&mark=1' : '');
    },
    // start: only the first part of the file, which is all a card shows
    async get(where, f, v, start) {
      const r = await fetch(this.url(where, f, v), start ? { headers: { range: 'bytes=0-15999' } } : {});
      if (!r.ok) throw new Error('missing');
      return r;
    },
  };
  const on =
    fn =>
    async (...a) => {
      try {
        return await fn(...a);
      } catch (e) {
        toast(e.message, true);
      }
    };
  const api = (what, body) => net.call(`p/${P.id}/${what}`, body);

  // ---- state
  let M,
    S = {},
    sel = null,
    view = { x: 40, y: 90, k: 1 },
    tab = 'map',
    files = null,
    opened = [],
    side = '',
    linking = null,
    undo = [],
    cards = {},
    pan = null,
    quiet = false,
    panel = null;
  const B = id => M.blocks.find(b => b.id === id),
    s_ = id => S[id] || { status: 'idle', chat: [], changed: [], where: 'main' };
  const CW = 232,
    CH = 196,
    GAP = 24;
  const layout = () => {
    const g = {},
      c = {};
    for (const G of M.groups) {
      const bs = M.blocks.filter(b => b.group === G.id),
        cols = Math.max(1, Math.min(G.cols, bs.length || 1)),
        rows = Math.max(1, Math.ceil(bs.length / cols));
      g[G.id] = {
        x: G.x,
        y: G.y,
        w: cols * CW + (cols + 1) * GAP,
        h: 44 + rows * CH + (rows + 1) * GAP,
        cols,
      };
      bs.forEach(
        (b, i) =>
          (c[b.id] = {
            x: G.x + GAP + (i % cols) * (CW + GAP),
            y: G.y + 44 + GAP + Math.floor(i / cols) * (CH + GAP),
            w: CW,
            h: CH,
          }),
      );
    }
    return { g, c };
  };
  const bounds = () => {
    const r = Object.values(layout().g);
    return r.length
      ? {
          x: Math.min(...r.map(q => q.x)),
          y: Math.min(...r.map(q => q.y)),
          X: Math.max(...r.map(q => q.x + q.w)),
          Y: Math.max(...r.map(q => q.y + q.h)),
        }
      : { x: 0, y: 0, X: 500, Y: 300 };
  };
  // Puts connected groups next to each other, in the shape that fills the window best.
  function tidy() {
    const N = M.groups.length;
    if (!N) return;
    const near = M.groups.map(() => new Array(N).fill(0)),
      at = new Map(M.groups.map((G, i) => [G.id, i])),
      count = M.groups.map(G => M.blocks.filter(b => b.group === G.id).length);
    for (const l of M.links) {
      const a = at.get(B(l.from).group),
        b = at.get(B(l.to).group);
      if (a !== b) near[a][b] = near[b][a] = 1 + Math.min(4, near[a][b]) * 0.25;
    }
    const cost = (o, n) => {
      let t = 0;
      for (let i = 0; i < N; i++)
        for (let j = i + 1; j < N; j++) {
          const w = near[o[i]][o[j]];
          if (!w) continue;
          const dx = Math.abs((i % n) - (j % n)),
            dy = Math.abs(Math.floor(i / n) - Math.floor(j / n));
          t += w * (dx + dy === 1 ? 0 : dx && dy ? dx + dy : 1.5 * (dx + dy));
        }
      return t;
    };
    const order = n => {
      let o = M.groups.map((_, i) => i),
        c = cost(o, n);
      for (let better = N < 40; better;) {
        better = false;
        for (let i = 0; i < N; i++)
          for (let j = i + 1; j < N; j++) {
            const q = [...o];
            [q[i], q[j]] = [q[j], q[i]];
            const k = cost(q, n);
            if (k < c - 1e-9) [o, c, better] = [q, k, true];
          }
      }
      return [o, c];
    };
    const r = $('#cv')?.getBoundingClientRect(),
      W = (r?.width || 1400) - 32,
      H = (r?.height || 760) - 96,
      links = near.flat().reduce((a, b) => a + b, 0) / 2 || 1;
    let best = null;
    for (let n = 1; n <= Math.min(N, 8); n++) {
      const [o, c] = order(n);
      for (let most = 1; most <= 4; most++) {
        const cols = count.map(k => Math.max(1, Math.min(k, most))),
          size = o.map(i => [
            cols[i] * CW + (cols[i] + 1) * GAP,
            44 + Math.max(1, Math.ceil(count[i] / cols[i])) * (CH + GAP) + GAP,
          ]),
          ws = [],
          hs = [];
        size.forEach(([w, h], i) => {
          ws[i % n] = Math.max(ws[i % n] || 0, w);
          hs[Math.floor(i / n)] = Math.max(hs[Math.floor(i / n)] || 0, h);
        });
        const sum = (l, gap) => l.reduce((a, b) => a + b, 0) + gap * (l.length - 1),
          k = Math.min(1, W / sum(ws, 216), H / sum(hs, 96)),
          score = k * (1 - Math.min(0.35, (0.12 * c) / links));
        if (!best || score > best.score + 1e-6) best = { score, n, o, cols, ws, hs };
      }
    }
    best.o.forEach((g, i) => {
      const G = M.groups[g],
        x = i % best.n,
        y = Math.floor(i / best.n);
      G.cols = best.cols[g];
      G.x = best.ws.slice(0, x).reduce((a, w) => a + w + 216, 0);
      G.y = best.hs.slice(0, y).reduce((a, h) => a + h + 96, 0);
    });
  }
  const change = async fn => {
    const old = JSON.stringify(M);
    fn();
    undo.push(old);
    if (undo.length > 50) undo.shift();
    drawMap();
    await on(() => api('map', { map: M }))();
  };
  const undoIt = () => {
    if (!undo.length) return toast('Nothing to undo.');
    M = JSON.parse(undo.pop());
    if (sel && !B(sel)) pick(null);
    drawMap();
    on(() => api('map', { map: M }))();
  };

  // Agents send updates several times a second. Rebuilding a button between press and release loses the click,
  // so a part of the page is only rebuilt when what it shows has changed.
  const fresh = (node, ...key) => {
    const k = JSON.stringify(key);
    if (node.shown === k) return false;
    node.shown = k;
    return true;
  };

  // ---- pictures: every card shows the real file
  const live = s => s.status === 'working' || s.status === 'asking',
    ago = t => {
      const m = Math.floor((Date.now() - t) / 60000);
      return !(m >= 1) ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
    };
  // agents write a little markdown: bold, code and lists are enough
  const rich = text =>
    text.split('\n').map(l => {
      const h = /^#{1,4}\s/.test(l);
      l = l.replace(/^#{1,4}\s/, '').replace(/^(\s*)[-*]\s/, '$1• ');
      const n = el(
        'div',
        {},
        ...l
          .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
          .map(p =>
            /^\*\*.+\*\*$/.test(p)
              ? el('b', {}, p.slice(2, -2))
              : /^`.+`$/.test(p)
                ? el('code', {}, p.slice(1, -1))
                : p,
          ),
      );
      if (h) n.style.fontWeight = 600;
      if (!l) n.style.height = '8px';
      return n;
    });
  const isUrl = p => /^http:/.test(p || '');
  // Maps can call a picture "code". The file's ending decides how it is shown.
  const kindOf = b => {
    const p = b.preview || '',
      e = /\.([a-z0-9]+)$/i.exec(p)?.[1].toLowerCase() || '',
      screen = b.kind === 'phone' ? 'phone' : 'web';
    if (!p) return b.kind;
    if (isUrl(p) || /^html?$/.test(e)) return screen;
    if (/^(png|jpe?g|gif|webp|svg|avif|ico|bmp)$/.test(e)) return 'image';
    if (e === 'stl') return 'cad';
    if (e === 'csv') return 'table';
    if (/^(md|markdown|txt|rst)$/.test(e)) return 'doc';
    return 'code';
  };
  const asText = buf => {
    const b = new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
    if (b.subarray(0, 8000).includes(0)) throw new Error('binary');
    return new TextDecoder().decode(b);
  };
  async function show(box, b, where, ver, big, mark) {
    box.className = big ? 'pv' : 'th';
    const none = t => box.replaceChildren(el('div.none', {}, t));
    if (!b.preview) return none('No preview file yet');
    const kind = kindOf(b);
    const W = box.clientWidth || (big ? 366 : 214),
      H = box.clientHeight || (big ? 246 : 112);
    try {
      if (kind === 'web' || kind === 'phone') {
        if (!isUrl(b.preview)) await net.get(where, b.preview, ver, true); // a missing file should say so, not show an error page
        const ph = kind === 'phone',
          w = ph ? 390 : 1200,
          z = ph ? (big ? (H - 16) / 844 : 0.33) : W / w,
          f = el('iframe', {
            title: `${b.name} preview`,
            sandbox: isUrl(b.preview)
              ? 'allow-scripts allow-forms allow-same-origin'
              : 'allow-scripts allow-forms',
            loading: 'lazy',
            tabindex: big ? '0' : '-1',
          });
        f.style.cssText = `width:${w}px;height:${ph ? 844 : Math.ceil(H / z)}px;transform:scale(${z});left:${ph ? (W - w * z) / 2 : 0}px;top:${ph ? (big ? 8 : 4) : 0}px;${ph ? (big ? 'border-radius:44px' : 'border-radius:36px 36px 0 0') : ''}`;
        if (isUrl(b.preview)) f.src = b.preview;
        else net.frame(f, where, b.preview, ver, mark);
        return box.replaceChildren(f);
      }
      if (kind === 'image') {
        const m = el('img', { alt: `${b.name} preview`, draggable: false, decoding: 'async' });
        m.onerror = () => none('Nothing here yet');
        // a tall screenshot would shrink to a sliver, so a card shows its top instead
        m.onload = () => !big && m.classList.toggle('tall', m.naturalHeight > m.naturalWidth);
        m.src = net.url(where, b.preview, ver);
        return box.replaceChildren(m);
      }
      const r = await net.get(where, b.preview, ver, !big && kind !== 'cad');
      if (kind === 'cad') {
        const d = await r.arrayBuffer();
        if (big) {
          if (box.cad) return box.cad(d);
          const c = el('canvas', { 'aria-label': `${b.name} in 3D. Drag to turn it.` });
          box.canvas = c;
          box.replaceChildren(c);
          box.cad = STL.viewer(c);
          return box.cad(d);
        }
        const u = STL.picture(d, W, H);
        return u
          ? box.replaceChildren(el('img', { src: u, alt: `${b.name} in 3D`, draggable: false }))
          : none('The 3D file is not ready');
      }
      const t = asText(await r.arrayBuffer()).slice(0, big ? 200000 : 4000);
      if (kind === 'table')
        return box.replaceChildren(
          el(
            'table',
            {},
            t
              .trim()
              .split('\n')
              .slice(0, big ? 200 : 7)
              .map(l =>
                el(
                  'tr',
                  {},
                  l.split(',').map(c => el('td', {}, c)),
                ),
              ),
          ),
        );
      if (kind === 'doc')
        return box.replaceChildren(
          el(
            'div.doc',
            {},
            t
              .split('\n')
              .filter(x => x.trim() && x !== '---')
              .slice(0, big ? 400 : 11)
              .map(l => {
                const x = l.replace(/\*\*|`/g, '');
                return /^#/.test(x)
                  ? el('b', {}, x.replace(/^#+\s*/, ''))
                  : el('div', {}, x.replace(/^\s*[-*]\s/, '• '));
              }),
          ),
        );
      box.replaceChildren(el('pre', {}, t));
    } catch (e) {
      none(
        e.message === 'nogl'
          ? '3D needs graphics acceleration on this computer'
          : s_(b.id).status === 'working'
            ? 'Waiting for the first save'
            : e.message === 'missing'
              ? 'Nothing here yet'
              : e.message === 'binary'
                ? `No picture for .${b.preview.split('.').pop()} files yet`
                : "This file can't be shown",
      );
    }
  }
  // Cards load their pictures a few at a time, once the map is drawn, so opening a big project never freezes.
  const queue = new Map();
  let busy = 0;
  const soon = (box, ...a) => {
    if (!box.firstChild) box.replaceChildren(el('div.none.load'));
    queue.delete(box);
    queue.set(box, a);
    if (!soon.t) soon.t = requestAnimationFrame(() => setTimeout(() => ((soon.t = 0), next())));
  };
  const next = async () => {
    while (busy < 4 && queue.size) {
      const [box, a] = queue.entries().next().value;
      queue.delete(box);
      if (!box.isConnected) continue;
      busy++;
      show(box, ...a)
        .then(() => {
          const n = box.querySelector('iframe,img');
          return (
            n &&
            Promise.race([
              new Promise(r => n.addEventListener('load', r, { once: true })),
              new Promise(r => setTimeout(r, 1200)),
            ])
          );
        })
        .finally(() => {
          busy--;
          next();
        });
    }
  };
  const STAT = {
    working: 'Working',
    asking: 'Needs an answer',
    review: 'Ready for you to review',
    replied: 'Replied to you',
    failed: 'Hit a problem',
    stopped: 'Stopped',
  };
  const drafts = {},
    draft = id => (drafts[id] ||= { text: '', notes: [], plan: false });
  const needs = () =>
    M ? M.blocks.filter(b => ['asking', 'review', 'replied', 'failed'].includes(s_(b.id).status)) : [];
  const line = b => {
    const s = s_(b.id);
    return ['working', 'asking', 'stopped'].includes(s.status)
      ? s.activity || STAT[s.status]
      : STAT[s.status] || '';
  };

  // ---- map
  function drawMap() {
    if (!$('#w')) return;
    const L = layout(),
      w = $('#w');
    w.querySelectorAll('.g').forEach(n => n.remove());
    for (const G of M.groups) {
      const r = L.g[G.id],
        n = M.blocks.filter(b => b.group === G.id).length;
      w.prepend(
        el(
          'div.g',
          { 'data-g': G.id, style: `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px` },
          el(
            'header',
            {},
            M.links.length > 0 && el('i', { style: `background:${HUES[hueOf(G.id)]}` }),
            G.name,
            el('span', {}, String(n)),
            el(
              'button',
              { title: 'Edit group', 'aria-label': `Edit group ${G.name}`, onclick: () => groupDialog(G) },
              ic('edit'),
            ),
          ),
          !n && el('div.none', { style: 'top:44px' }, 'Drag a block here'),
        ),
      );
    }
    for (const id in cards)
      if (!B(id)) {
        cards[id].n.remove();
        delete cards[id];
      }
    for (const b of M.blocks) {
      let c = cards[b.id];
      if (!c) {
        const n = el(
          'div.c',
          { 'data-b': b.id, tabindex: '0', role: 'button' },
          el('h3'),
          el('div.th'),
          el('div.cap'),
        );
        n.onkeydown = e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            pick(b.id);
          }
        };
        // a screen reader clicks without pressing a pointer first
        n.onclick = () => Date.now() - wire.down > 1500 && (linking ? linkTo(b.id) : pick(b.id));
        w.append(n);
        c = cards[b.id] = { n };
      }
      const r = L.c[b.id];
      c.n.style.left = r.x + 'px';
      c.n.style.top = r.y + 'px';
      paint(b);
    }
    if (quiet) {
      $('#ln').replaceChildren();
      $('#w')
        .querySelectorAll('.lb')
        .forEach(n => n.remove());
    } else lines(L);
    place();
    hint();
  }
  // The card at the bottom: offers a better map, then shows how Claude is getting on with it.
  function hint() {
    clearInterval(hint.t);
    $('#hint')?.remove();
    const d = P.drawing;
    if (!$('#cv') || (!d && (!P.drawn || P.hid))) return;
    const n = el('div', { id: 'hint', class: d ? 'busy' : '' });
    if (d) {
      const time = el('span.mu'),
        tick = () => {
          const t = Math.max(0, Math.floor((Date.now() - d.since) / 1000));
          time.textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
        };
      tick();
      hint.t = setInterval(tick, 1000);
      n.append(
        el(
          'div.sp',
          {},
          el('div.row', {}, el('b.sp', {}, 'Claude is redrawing your map'), time),
          el('div.mu.now', { role: 'status' }, d.activity),
          el('div.go', { role: 'progressbar', 'aria-label': 'Redrawing the map' }),
          el(
            'div.mu.sm',
            {},
            `${d.read} file${d.read === 1 ? '' : 's'} read. This usually takes a few minutes, and you can keep working.`,
          ),
        ),
        el('button.btn', { onclick: on(() => api('propose', { stop: true })) }, 'Stop'),
      );
    } else
      n.append(
        el(
          'span',
          {},
          'This is a rough map made from your folders. Claude can read the project and draw a better one.',
        ),
        el('button.btn.a', { onclick: propose }, 'Redraw with Claude'),
        el(
          'button.ib',
          {
            'aria-label': 'Dismiss',
            onclick: () => {
              P.hid = true;
              hint();
            },
          },
          ic('x'),
        ),
      );
    $('#cv').append(n);
  }
  function paint(b) {
    const c = cards[b.id],
      s = s_(b.id);
    if (!c) return;
    const st = line(b);
    c.n.querySelector('h3').textContent = b.name;
    const give = sel
        ? M.links.filter(l => l.to === sel && l.from === b.id).map(l => l.label || 'something')
        : [],
      get = sel ? M.links.filter(l => l.from === sel && l.to === b.id).map(l => l.label || 'something') : [];
    c.n
      .querySelector('.cap')
      .replaceChildren(
        ...[
          give.length && el('div.tag.gv', {}, 'Gives ', el('b', {}, give.join(', '))),
          get.length && el('div.tag.gt', {}, 'Gets ', el('b', {}, get.join(', '))),
          (st || (!give.length && !get.length)) &&
            (st ? el(`div.s.${s.status}`, {}, st) : el('div.what', {}, b.what)),
        ].filter(Boolean),
      );
    c.n.setAttribute('aria-label', `${b.name}. ${st || b.what}`);
    const near = give.length || get.length;
    c.n.className = `c ${s.status} ${sel === b.id ? 'sel' : ''} ${give.length ? 'gives' : get.length ? 'gets' : ''} ${sel && sel !== b.id && !near && !['working', 'review', 'asking'].includes(s.status) ? 'dim' : ''}`;
    const v = [b.kind, b.preview, s.where, s.ver].join('|');
    if (c.v !== v) {
      c.v = v;
      soon(c.n.querySelector('.th'), b, s.where || 'main', s.ver);
    }
  }
  function lines(L) {
    const g = $('#ln');
    g.replaceChildren();
    $('#w')
      .querySelectorAll('.lb')
      .forEach(n => n.remove());
    const mk = (t, a) => {
      const n = document.createElementNS(NS, t);
      for (const k in a) n.setAttribute(k, a[k]);
      return n;
    };
    const d = mk('defs', {});
    for (const [k, c] of [
      ['two', TWO],
      ['in', '#e8a94a'],
      ['out', '#5fd3ea'],
      ...HUES.map((h, i) => ['h' + i, h]),
    ]) {
      const m = mk('marker', {
        id: 'a' + k,
        viewBox: '0 0 10 10',
        refX: 9.5,
        refY: 5,
        markerWidth: 9,
        markerHeight: 9,
        markerUnits: 'userSpaceOnUse',
        orient: 'auto-start-reverse',
      });
      m.append(mk('path', { d: 'M0 0L10 5L0 10z', style: `fill:${c};stroke:none` }));
      d.append(m);
    }
    g.append(d);
    const draw = (l, k, both, hue) => {
      if (!l) return;
      const n = mk('path', {
        class: hue ? '' : k,
        d: WIRES.path(l),
        'marker-end': `url(#a${k})`,
        ...(both ? { 'marker-start': `url(#a${k})` } : {}),
      });
      if (hue) n.style.stroke = hue;
      g.append(n);
      return n;
    };
    key();
    if (sel && M.links.some(l => l.from === sel || l.to === sel)) {
      // one block: only its own wires, and each neighbour's card says what is passed
      const jobs = M.links
          .filter(l => l.from === sel || l.to === sel)
          .map(l => ({ from: L.c[l.from], to: L.c[l.to], kind: l.from === sel ? 'out' : 'in' })),
        heads = M.groups.map(G => {
          const r = L.g[G.id];
          return { x: r.x + 14, y: r.y + 1, w: Math.min(r.w - 70, 44 + G.name.length * 8), h: 42 };
        });
      return WIRES.route([...Object.values(L.c), ...heads], jobs, {
        m: GAP / 2,
        at: j => [[0.5, j.kind === 'out' ? 16 : -16]],
      }).forEach((l, i) => draw(l, jobs[i].kind));
    }
    const pairs = {};
    for (const l of M.links) {
      const a = B(l.from).group,
        b = B(l.to).group;
      if (a === b) continue;
      const [p, q] = [a, b].sort(),
        o = (pairs[p + '|' + q] ||= { a: p, b: q, ab: [], ba: [] });
      o[a === p ? 'ab' : 'ba'].push(l);
    }
    const jobs = Object.values(pairs)
      .map((o, i) => {
        const [s, e] = o.ab.length ? [o.a, o.b] : [o.b, o.a];
        return {
          o,
          s,
          e,
          from: L.g[s],
          to: L.g[e],
          kind: i + 1,
          d: Math.hypot(L.g[s].x - L.g[e].x, L.g[s].y - L.g[e].y),
        };
      })
      .sort((a, b) => a.d - b.d);
    const placed = [];
    WIRES.route(Object.values(L.g), jobs, {
      m: 16,
      lanes: [16, 30, 44],
      straight: true,
      at: () => [[0.5], [0.25], [0.75]],
    }).forEach((l, i) => {
      if (!l) return;
      const { o, s, e } = jobs[i],
        all = [...o.ab, ...o.ba],
        both = o.ab.length && o.ba.length,
        h_ = hueOf(s),
        hue = both ? TWO : HUES[h_],
        path = draw(l, both ? 'two' : 'h' + h_, both, hue);
      const words = (flat, fwd) => {
        const [there, back] = flat ? (fwd ? '→←' : '←→') : fwd ? '↓↑' : '↑↓',
          // each line of the label starts with an arrow that points the way that thing travels
          say = (z, a) => {
            const u = [...new Set(z.map(q => q.label || 'connected'))],
              t = u[0].length > 24 ? u[0].slice(0, 23).trim() + '…' : u[0];
            return `${a} ${t}${u.length > 1 ? `  +${u.length - 1}` : ''}`;
          };
        return [say(o.ab.length ? o.ab : o.ba, there), ...(both ? [say(o.ba, back)] : [])];
      };
      const w = Math.max(...words(true, true).map(z => z.length)) * 6.8 + 24,
        h = words(true, true).length * 19 + 8,
        clear = ([X, Y]) =>
          ![...Object.values(L.g), ...placed].some(
            r => X + w / 2 > r.x && X - w / 2 < r.x + r.w && Y + h / 2 > r.y && Y - h / 2 < r.y + r.h,
          ),
        // beside the line if there is room, else on it, trying the long stretches first
        spots = WIRES.stretches(l).flatMap(([a, b, flat, fwd]) =>
          [0.5, 0.25, 0.75].flatMap(t => {
            const x = a[0] + (b[0] - a[0]) * t,
              y = a[1] + (b[1] - a[1]) * t,
              d = flat ? [0, h / 2 + 8] : [w / 2 + 8, 0];
            return (flat ? [-1, 1, 0] : [0, -1, 1]).map(n => [x + d[0] * n, y + d[1] * n, flat, fwd]);
          }),
        ),
        [px, py, flat, fwd] = spots.find(clear) || spots[2],
        text = words(flat, fwd).join('\n'),
        N = k => M.groups.find(z => z.id === k).name;
      placed.push({ x: px - w / 2, y: py - h / 2, w, h });
      $('#w').append(
        el(
          'button.lb',
          {
            style: `left:${px}px;top:${py}px;--hue:${hue}`,
            title: all
              .map(z => `${B(z.from).name} gives ${z.label || 'something'} to ${B(z.to).name}`)
              .join('\n'),
            onpointerenter: () => glow(path, [s, e]),
            onpointerleave: () => glow(),
            'aria-label': `${N(s)} to ${N(e)}: ${all.map(z => z.label || 'connected').join(', ')}`,
            onclick: () => {
              const D = el(
                'dialog',
                { 'aria-label': 'Connections' },
                el(
                  'div.st',
                  {},
                  el('h2', {}, `${N(s)} ${o.ab.length && o.ba.length ? 'and' : 'to'} ${N(e)}`),
                  el(
                    'div',
                    {},
                    all.map(z =>
                      el(
                        'button.f',
                        {
                          style: 'white-space:normal;padding:8px',
                          onclick: () => {
                            D.close();
                            pick(z.from);
                          },
                        },
                        el(
                          'span',
                          {},
                          `${B(z.from).name} gives `,
                          el('b', { style: 'font-weight:600;color:var(--ac)' }, z.label || 'something'),
                          ` to ${B(z.to).name}`,
                        ),
                      ),
                    ),
                  ),
                  el('div.end', {}, el('button.btn', { onclick: () => D.close() }, 'Close')),
                ),
              );
              D.onclose = () => D.remove();
              document.body.append(D);
              D.showModal();
            },
          },
          el('span.full', {}, text),
          el('span.short', {}, `${both ? (flat ? '↔' : '↕') : text[0]} ${all.length}`),
        ),
      );
    });
  }
  // Every one-way line has the color of the group it starts from. The same color marks that group's name.
  const HUES = ['#5fd3ea', '#f0b35c', '#8fb4f5', '#6fdca4', '#d79be8', '#f2917f', '#cbd56c', '#9fb3c8'],
    TWO = '#b9c6d6',
    hueOf = g => M.groups.findIndex(G => G.id === g) % HUES.length;
  const glow = (path, ids = []) => {
    $('#w').classList.toggle('glow', !!path);
    document.querySelectorAll('#ln .hot, .g.hot').forEach(n => n.classList.remove('hot'));
    path?.classList.add('hot');
    for (const i of ids) $(`.g[data-g="${i}"]`)?.classList.add('hot');
  };
  // Says what the lines mean right now: the whole map, or one block's own connections.
  function key() {
    let n = $('#key');
    if (!n) $('#cv').append((n = el('div', { id: 'key' })));
    n.hidden = !M.links.length;
    const line = (c, two) => {
        const v = document.createElementNS(NS, 'svg');
        v.setAttribute('viewBox', '0 0 34 10');
        v.setAttribute('aria-hidden', 'true');
        const p = document.createElementNS(NS, 'path');
        p.setAttribute('d', `M${two ? 8 : 0} 5H26M25 1L33 5L25 9z${two ? 'M9 1L1 5L9 9z' : ''}`);
        p.setAttribute('style', `stroke:${c};fill:${c};stroke-width:2`);
        v.append(p);
        return v;
      },
      row = (i, t) => el('div.row', {}, i, el('span', {}, t));
    const has = sel && M.links.some(l => l.from === sel || l.to === sel);
    if (!fresh(n, sel, has, sel && B(sel)?.name)) return;
    n.replaceChildren(
      ...(has
        ? [
            row(line('#e8a94a'), `Comes into ${B(sel).name}`),
            row(line('#5fd3ea'), `Goes out of ${B(sel).name}`),
          ]
        : [
            ...(sel ? [el('b', {}, `${B(sel).name} has no connections.`)] : []),
            row(line(HUES[0]), 'A line has the color of the group it starts from'),
            row(line(TWO, true), 'Goes both ways'),
            row(el('b', {}, '+2'), 'More on this line: click the label'),
          ]),
    );
  }
  function place() {
    const c = $('#cv'),
      w = $('#w');
    if (!c) return;
    w.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`;
    c.style.backgroundPosition = `${view.x}px ${view.y}px`;
    // Everything below depends on the zoom alone. Skipping it while the map slides saves restyling every block.
    if (w.zoom !== view.k) {
      w.zoom = view.k;
      const d = 24 * view.k * (view.k < 0.5 ? 3 : 1);
      c.style.backgroundSize = `${d}px ${d}px`;
      w.style.setProperty('--k', view.k);
      w.classList.toggle('far', view.k < 0.5);
      w.classList.toggle('vfar', view.k < 0.3);
      w.classList.toggle('near', view.k >= 1.6);
      const z = $('#z');
      if (z) z.textContent = Math.round(view.k * 100) + '%';
    }
    keepView();
  }
  const keepView = () => {
    clearTimeout(keepView.t);
    keepView.t = setTimeout(() => P && $('#w') && api('ui', view).catch(() => {}), 800);
  };
  const zoom = (k, x, y) => {
    const c = $('#cv').getBoundingClientRect();
    x ??= c.width / 2;
    y ??= c.height / 2;
    k = Math.max(0.12, Math.min(4, k));
    view.x = x - ((x - view.x) * k) / view.k;
    view.y = y - ((y - view.y) * k) / view.k;
    view.k = k;
    place();
  };
  const frame = (b, max = 1, top = 72) => {
    const c = $('#cv').getBoundingClientRect(),
      w = b.X - b.x,
      h = b.Y - b.y;
    if (M.links.length) c.height -= 36;
    if ($('#hint')) c.height -= $('#hint').offsetHeight + 8;
    view.k = Math.max(0.12, Math.min(max, (c.width - 32) / w, (c.height - top - 24) / h));
    view.x = (c.width - w * view.k) / 2 - b.x * view.k;
    view.y = top + (c.height - top - 24 - h * view.k) / 2 - b.y * view.k;
    place();
  };
  const fit = () => frame(bounds(), 1.1, innerWidth < 700 ? 120 : 72),
    zoomTo = id => {
      const r = layout().c[id];
      frame({ x: r.x - 12, y: r.y - 12, X: r.x + r.w + 12, Y: r.y + r.h + 12 }, 2.6);
    };

  function wire(c) {
    const pts = new Map();
    let act = null,
      pinch = null,
      tap = {};
    const at = e => {
      const r = c.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    c.onwheel = e => {
      e.preventDefault();
      const [x, y] = at(e),
        wheel = e.ctrlKey || e.deltaMode || (!e.deltaX && Math.abs(e.deltaY) >= 90);
      if (wheel)
        zoom(
          view.k *
            Math.exp(-Math.sign(e.deltaY) * Math.min(0.22, Math.abs(e.deltaY) * (e.ctrlKey ? 0.01 : 0.0018))),
          x,
          y,
        );
      else {
        view.x -= e.deltaX;
        view.y -= e.deltaY;
        place();
      }
    };
    wire.down = 0;
    c.onpointerdown = e => {
      wire.down = Date.now();
      if (e.target.closest('button,#hint,#tool,#key')) return;
      pts.set(e.pointerId, at(e));
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: view.k };
        act = null;
        drawMap();
        return;
      }
      if (pts.size > 2) return;
      const card = e.target.closest('.c'),
        hd = e.target.closest('.g header');
      act = {
        x: e.clientX,
        y: e.clientY,
        vx: view.x,
        vy: view.y,
        b: e.button === 0 && card?.dataset.b,
        g: e.button === 0 && hd?.parentNode.dataset.g,
        card,
      };
      if (act.g) {
        const G = M.groups.find(g => g.id === act.g);
        act.gx = G.x;
        act.gy = G.y;
      }
      if (act.b) {
        const r = layout().c[act.b];
        act.cx = r.x;
        act.cy = r.y;
      }
      try {
        c.setPointerCapture(e.pointerId);
      } catch {}
    };
    c.onpointermove = e => {
      if (!pts.has(e.pointerId)) return;
      const was = [...pts.values()];
      pts.set(e.pointerId, at(e));
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()],
          m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
          o = [(was[0][0] + was[1][0]) / 2, (was[0][1] + was[1][1]) / 2];
        view.x += m[0] - o[0];
        view.y += m[1] - o[1];
        zoom((pinch.k * Math.hypot(a[0] - b[0], a[1] - b[1])) / pinch.d, ...m);
        return;
      }
      if (!act) return;
      const dx = e.clientX - act.x,
        dy = e.clientY - act.y;
      if (!act.on && Math.hypot(dx, dy) < 6) return;
      if (!act.on) {
        act.on = true;
        act.old = JSON.stringify(M);
      }
      if (linking) act.b = act.g = null;
      const touch = e.pointerType === 'touch';
      if (act.g && !touch) {
        const G = M.groups.find(g => g.id === act.g);
        G.x = Math.round((act.gx + dx / view.k) / 8) * 8;
        G.y = Math.round((act.gy + dy / view.k) / 8) * 8;
        quiet = true;
        drawMap();
        quiet = false;
      } else if (act.b && !touch) {
        act.card.classList.add('drag');
        act.card.style.left = act.cx + dx / view.k + 'px';
        act.card.style.top = act.cy + dy / view.k + 'px';
        act.over = drop(e);
        document.querySelectorAll('.g').forEach(n => n.classList.toggle('over', n.dataset.g === act.over?.g));
      } else {
        view.x = act.vx + dx;
        view.y = act.vy + dy;
        c.classList.add('pan');
        place();
      }
    };
    const drop = e => {
      const [x, y] = at(e),
        X = (x - view.x) / view.k,
        Y = (y - view.y) / view.k,
        L = layout();
      for (const G of M.groups) {
        const r = L.g[G.id];
        if (X >= r.x && X <= r.x + r.w && Y >= r.y && Y <= r.y + r.h) {
          const i =
            Math.max(0, Math.floor((Y - r.y - 44) / (CH + GAP))) * r.cols +
            Math.min(r.cols - 1, Math.max(0, Math.floor((X - r.x) / (CW + GAP))));
          return { g: G.id, i };
        }
      }
    };
    const up = e => {
      if (!pts.delete(e.pointerId)) return;
      c.classList.remove('pan');
      if (pts.size < 2) pinch = null;
      const a = act;
      act = null;
      if (!a) return;
      if (!a.on) {
        if (e.type === 'pointercancel') return;
        if (a.b) {
          if (linking) return linkTo(a.b);
          const twice = tap.b === a.b && e.timeStamp - tap.t < 400;
          tap = { b: a.b, t: e.timeStamp };
          if (twice) zoomTo(a.b);
          else if (sel !== a.b) pick(a.b);
        } else if (!a.g && !linking) pick(null);
        return;
      }
      if (a.g && e.pointerType !== 'touch') {
        const now = JSON.stringify(M);
        M = JSON.parse(a.old);
        change(() => (M = JSON.parse(now)));
      } else if (a.b && a.over)
        change(() => {
          const b = B(a.b);
          M.blocks = M.blocks.filter(z => z !== b);
          b.group = a.over.g;
          const same = M.blocks.filter(z => z.group === b.group),
            nx = same[a.over.i];
          nx ? M.blocks.splice(M.blocks.indexOf(nx), 0, b) : M.blocks.push(b);
        });
      else if (a.b) drawMap();
    };
    c.onpointerup = c.onpointercancel = e => {
      wire.down = Date.now();
      up(e);
    };
  }
  function linkTo(id) {
    if (linking === true) {
      linking = id;
      say();
      return;
    }
    if (linking === id) return;
    const from = linking;
    linking = null;
    say();
    ask(
      'Connect blocks',
      el(
        'label',
        {},
        `What does ${B(from).name} give to ${B(id).name}?`,
        el('input', { name: 'v', placeholder: 'moisture level', maxlength: 80, autofocus: true }),
      ),
      'Connect',
      f => change(() => M.links.push({ from, to: id, label: f.get('v').trim() })),
    );
  }
  const say = () => {
    $('#cv')?.classList.toggle('link', !!linking);
    $('#lk')?.setAttribute('aria-pressed', !!linking);
    if (linking)
      toast(
        linking === true
          ? 'Click the block that gives something.'
          : `Now click the block that gets it from ${B(linking).name}.`,
      );
  };

  // ---- dialogs
  function ask(title, body, go, fn, extra) {
    const d = el('dialog', { 'aria-label': title }),
      f = el(
        'form',
        { method: 'dialog' },
        el('h2', {}, title),
        body,
        el(
          'div.end',
          {},
          extra,
          el('button.btn.q', { type: 'button', onclick: () => d.close() }, 'Cancel'),
          el('button.btn.a', {}, go),
        ),
      );
    f.onsubmit = async e => {
      e.preventDefault();
      try {
        await fn(new FormData(f), e.submitter);
        d.close();
      } catch (x) {
        toast(x.message, true);
      }
    };
    d.onclose = () => d.remove();
    d.append(f);
    document.body.append(d);
    d.showModal();
    return d;
  }
  function groupDialog(G) {
    ask(
      G ? 'Edit group' : 'Add a group',
      el(
        'label',
        {},
        'Name',
        el('input', {
          name: 'n',
          required: true,
          maxlength: 60,
          value: G?.name || '',
          placeholder: 'Hardware',
        }),
      ),
      G ? 'Save' : 'Add group',
      f => {
        const n = f.get('n').trim();
        if (G) return change(() => (M.groups.find(g => g.id === G.id).name = n));
        let i = slug(n),
          k = 2;
        while (M.groups.some(g => g.id === i)) i = slug(n) + '-' + k++;
        const b = bounds();
        change(() => M.groups.push({ id: i, name: n, x: b.x, y: M.groups.length ? b.Y + 96 : 0, cols: 3 }));
        fit();
      },
      G &&
        !M.blocks.some(b => b.group === G.id) &&
        el(
          'button.btn.q',
          {
            type: 'button',
            onclick: e => {
              e.target.closest('dialog').close();
              change(() => (M.groups = M.groups.filter(g => g.id !== G.id)));
            },
          },
          'Remove group',
        ),
    );
  }
  function blockDialog(b) {
    const h = (t, s) => [t, s && el('small', {}, s)],
      kinds = el(
        'fieldset.kinds',
        { 'aria-label': 'Kind of block' },
        Object.entries(KIND).map(([k, n]) =>
          el(
            'label',
            {},
            el('input', { type: 'radio', name: 'kind', value: k, checked: (b?.kind || 'web') === k }),
            ic(k),
            n,
          ),
        ),
      );
    const d = ask(
      b ? `Edit ${b.name}` : 'Add a block',
      el(
        'div.st',
        {},
        kinds,
        el(
          'label',
          {},
          h('Name'),
          el('input', {
            name: 'name',
            required: true,
            maxlength: 60,
            value: b?.name || '',
            placeholder: 'Checkout screen',
          }),
        ),
        el(
          'label',
          {},
          h('What should it do?'),
          el('textarea', { name: 'what', rows: 3, maxlength: 400, required: !b }, b?.what || ''),
        ),
        el(
          'label',
          {},
          h('Group'),
          el(
            'select',
            { name: 'group' },
            M.groups.map(g => el('option', { value: g.id, selected: g.id === b?.group }, g.name)),
            !M.groups.length && el('option', { value: '' }, 'Main'),
          ),
        ),
        el(
          'details',
          { open: !!b },
          el('summary', {}, 'Files and check'),
          el(
            'div.st',
            { style: 'margin-top:12px' },
            el(
              'label',
              {},
              h('Folder or files it owns', 'One per line. The app flags changes outside them.'),
              el('textarea', { name: 'files', rows: 2 }, b?.files.join('\n') || ''),
            ),
            el(
              'label',
              {},
              h('Preview', 'A file, or a local address such as http://localhost:3000'),
              el('input', { name: 'preview', value: b?.preview || '' }),
            ),
            el(
              'label',
              {},
              h('Check', 'A command that passes when the block works'),
              el('input', { name: 'check', value: b?.check || '', placeholder: 'npm test' }),
            ),
          ),
        ),
      ),
      b ? 'Save' : 'Add block',
      async (f, by) => {
        const v = k => (f.get(k) || '').trim(),
          name = v('name');
        let id = b?.id || slug(name),
          n = 2;
        if (!b) while (B(id)) id = slug(name) + '-' + n++;
        const kind = v('kind'),
          fl = v('files')
            .split('\n')
            .map(x => x.trim())
            .filter(Boolean),
          own = fl.length || b ? fl : [`${id}/`],
          pv = v('preview') || (b ? '' : (own[0].endsWith('/') ? own[0] : own[0] + '/') + START[kind]);
        await change(() => {
          if (!M.groups.length) M.groups.push({ id: 'main', name: 'Main', x: 0, y: 0, cols: 3 });
          const o = {
            id,
            name,
            what: v('what'),
            group: v('group') || M.groups[0].id,
            kind,
            preview: pv,
            files: own,
            check: v('check'),
          };
          if (b) Object.assign(B(id), o);
          else M.blocks.push(o);
        });
        pick(id);
        if (by?.value === 'go') await send(id, `Build a first version. ${v('what')}`);
      },
      b
        ? el(
            'button.btn.q',
            {
              type: 'button',
              onclick: e => {
                e.target.closest('dialog').close();
                pick(null);
                change(() => {
                  M.blocks = M.blocks.filter(x => x.id !== b.id);
                  M.links = M.links.filter(l => l.from !== b.id && l.to !== b.id);
                });
                toast('Removed from the map. Its files are still there.', false, ['Undo', undoIt]);
              },
            },
            'Remove from map',
          )
        : null,
    );
    if (!b) {
      const e = d.querySelector('.end');
      e.lastChild.className = 'btn';
      e.append(el('button.btn.a', { value: 'go', name: 'go' }, 'Add and start an agent'));
    }
  }
  const propose = on(async () => {
    if (P.drawing) return toast('Claude is already redrawing this map.');
    if (!P.trusted && !demo)
      return trustFirst(() => {
        propose();
      });
    openTab('map');
    P.drawing = { since: Date.now(), activity: 'Starting Claude Code', read: 0 };
    hint();
    try {
      const r = await api('propose', {});
      if (r.stopped) toast('Stopped. Your map is unchanged.');
    } finally {
      P.drawing = null;
      hint();
    }
  });
  async function redrawn(map) {
    P.drawing = null;
    P.drawn = false;
    await change(() => {
      M = map;
      if (sel && !B(sel)) pick(null);
      tidy();
    });
    fit();
    toast(`Claude drew a new map with ${M.blocks.length} block${M.blocks.length === 1 ? '' : 's'}.`, false, [
      'Undo',
      () => {
        undoIt();
        fit();
      },
    ]);
  }

  // ---- talking to agents
  const trustFirst = go =>
    new Promise(done => {
      const d = ask(
        'Do you trust this project?',
        el(
          'p',
          {},
          `An agent will read and change a copy of ${P.name}. Starting one also runs any Claude Code settings and hooks saved in the project, so only say yes to code you trust.`,
        ),
        'I trust it',
        async () => {
          await api('trust', {});
          P.trusted = true;
          done(await go());
        },
      );
      d.addEventListener('close', () => done(false));
    });
  const send = on(async (id, text, revision, notes, plan) => {
    if (!P.git.ok && !demo) {
      if (P.git.why !== 'nogit') throw new Error(P.git.why);
      return ask(
        'Save a starting point first',
        el(
          'p',
          {},
          'Each agent works in its own copy, so you can compare and undo. That needs git in this folder. Blockplan will save everything here as the first version, on this computer only. Files named .env are left out.',
        ),
        'Save and start',
        async () => {
          P.git = await api('git', {});
          await send(id, text, revision, notes, plan);
        },
      );
    }
    if (!P.trusted && !demo) return trustFirst(() => send(id, text, revision, notes, plan));
    const r = await api(`block/${id}/send`, { text, revision, notes, plan });
    if (r.steered) toast('Sent. The agent will see it at its next step.');
    if (r.unsaved?.length)
      toast(
        `The agent started from your last commit, so it can't see your uncommitted edits to ${r.unsaved.join(', ')}.`,
        true,
      );
    return true;
  });
  const approve = on(async (id, ok) => {
    try {
      await api(`block/${id}/approve`, { outsideOk: ok });
      toast('Approved. The changes are in your project.');
      files = null;
      if (panel?.id === id) panel.tab('work');
    } catch (e) {
      if (!e.outside) throw e;
      ask(
        'This reaches outside the block',
        el(
          'div',
          {},
          el('p', {}, 'The agent also changed:'),
          el(
            'ul',
            { style: 'margin:8px 0' },
            e.outside.map(f => el('li', {}, f)),
          ),
        ),
        'Approve all of it',
        () => approve(id, true),
      );
    }
  });

  // ---- the agent panel
  function pick(id) {
    if (id && tab !== 'map') openTab('map');
    sel = id;
    for (const b of M.blocks) paint(b);
    lines(layout());
    panel?.end();
    panel?.n.remove();
    panel = null;
    if (id) {
      panel = makePanel(B(id));
      $('#main').append(panel.n);
      panel.up();
      if (innerWidth <= 700) return;
      const r = cards[id].n.getBoundingClientRect(),
        c = $('#cv').getBoundingClientRect(),
        R = innerWidth <= 1100 ? c.right - Math.min(400, c.width) : c.right;
      if (r.right > R) view.x -= r.right - R + 24;
      if (r.left < c.left) view.x += c.left - r.left + 24;
      if (r.bottom > c.bottom) view.y -= r.bottom - c.bottom + 24;
      if (r.top < c.top + 60) view.y += c.top + 60 - r.top;
      place();
    }
  }
  function makePanel(b0) {
    const id = b0.id,
      h = el('h2'),
      st = el('div'),
      pv = el('div.pv'),
      sw = el('div.row'),
      asks = el('div'),
      task = el('div'),
      ck = el('div.ck'),
      cn = el('div'),
      log = el('div', { role: 'log' }),
      body = el('div.pb'),
      ft = el('div.ft'),
      box = el('textarea', { 'aria-label': 'Message to this agent' }),
      two = el('div.two'),
      stop = el('button.btn', { onclick: on(() => api(`block/${id}/stop`, {})) }, 'Stop agent');
    let cur = 'work',
      want = null,
      pk = '',
      lk = '',
      ak = '',
      diffKey = '',
      marking = false;
    const D = draft(id),
      chips = el('div.chips'),
      plan = el('input', { type: 'checkbox', checked: D.plan, onchange: () => (D.plan = plan.checked) }),
      planRow = el('label.plan', {}, plan, 'Show me a plan first'),
      pin = el(
        'button.btn.pinb',
        {
          onclick: () => {
            marking = !marking;
            pk = '';
            pv.cad = null;
            up();
            if (marking) body.scrollTop = 0; // the preview sits at the top
          },
        },
        ic('pin'),
        el('span', {}, 'Point'),
      );
    box.value = D.text;
    box.oninput = () => (D.text = box.value);
    const addNote = (text, seed = '') => {
        D.notes.push(text);
        const at = `[${D.notes.length}] `;
        box.value = (box.value.trimEnd() ? box.value.trimEnd() + '\n' : '') + at + seed;
        D.text = box.value;
        drawChips();
        box.focus();
        box.setSelectionRange(box.value.length, box.value.length);
      },
      drawChips = () =>
        chips.replaceChildren(
          ...D.notes.map((n, i) =>
            el(
              'button',
              {
                title: n + '\nClick to remove',
                'aria-label': `Remove mark ${i + 1}: ${n}`,
                onclick: () => {
                  D.notes.splice(i, 1);
                  box.value = D.text = box.value
                    .replace(new RegExp(`\\[${i + 1}\\] ?`), '')
                    .replace(/\[(\d+)\]/g, (m, k) => (+k > i + 1 ? `[${k - 1}]` : m));
                  drawChips();
                },
              },
              el('b', {}, String(i + 1)),
              n,
              ' ×',
            ),
          ),
        );
    const go = rev => {
      const t = box.value.trim();
      if (!t) {
        box.focus();
        box.placeholder = rev ? 'Say what to change' : box.placeholder;
        return;
      }
      send(id, t, rev, D.notes.slice(), D.plan).then(ok => {
        if (ok) {
          box.value = D.text = '';
          D.notes = [];
          D.plan = plan.checked = false;
          marking = false;
          pk = '';
          pv.cad = null;
          drawChips();
          up();
        }
      });
    };
    box.onkeydown = e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        go(s_(id).changed.length > 0 && !live(s_(id)));
      }
    };
    const tb = (k, n) => el('button', { role: 'tab', 'data-t': k, onclick: () => tab_(k) }, n),
      tabs = el(
        'div.pt',
        { role: 'tablist' },
        tb('work', 'Workspace'),
        tb('diff', 'Changes'),
        tb('files', 'Files'),
      );
    const tab_ = k => {
      cur = k;
      marking = false;
      pk = diffKey = '';
      pv.cad = null;
      up();
    };
    const n = el(
      'aside',
      { id: 'pn', 'aria-label': 'Agent panel' },
      el(
        'div.hd',
        {},
        el(
          'div.row',
          {},
          h,
          el('span.sp'),
          el(
            'button.ib',
            { title: 'Zoom to it', 'aria-label': 'Zoom to it', onclick: () => zoomTo(id) },
            ic('target'),
          ),
          el(
            'button.ib',
            { title: 'Edit block', 'aria-label': 'Edit block', onclick: () => blockDialog(B(id)) },
            ic('edit'),
          ),
          el('button.ib', { title: 'Close', 'aria-label': 'Close', onclick: () => pick(null) }, ic('x')),
        ),
        st,
      ),
      tabs,
      body,
      ft,
    );
    // pointing: a page reports the element, a 3D part the exact spot in its own units, a picture the position
    const spots = () => pv.querySelectorAll('.spot').forEach(n => n.remove()),
      dot = (x, y) => pv.append(el('div.spot', { style: `left:${x}px;top:${y}px` }, String(D.notes.length))),
      round = v => Math.round(v * 10) / 10;
    function setMark(b) {
      pv.classList.toggle('marking', marking);
      spots();
      pv.querySelector('.catch')?.remove();
      if (pv.canvas) pv.canvas.onclick = null;
      if (!marking) return;
      if (kindOf(b) === 'cad') {
        const c = pv.canvas;
        if (!c?.isConnected) return;
        let d;
        c.addEventListener('pointerdown', e => {
          d = [e.clientX, e.clientY];
          spots();
        });
        c.onclick = e => {
          if (d && Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 4) return;
          const q = c.getBoundingClientRect(),
            p = c.pick?.((e.clientX - q.x) / q.width, (e.clientY - q.y) / q.height);
          if (!p) return toast('Click on the part itself.');
          addNote(
            `the surface of ${b.preview} at x ${round(p[0])}, y ${round(p[1])}, z ${round(p[2])} (model units)`,
          );
          dot(e.clientX - pv.getBoundingClientRect().x, e.clientY - pv.getBoundingClientRect().y);
        };
      } else if (kindOf(b) === 'image' || isUrl(b.preview)) {
        const n = el('div.catch');
        n.onclick = e => {
          const q = (pv.querySelector('img,iframe') || pv).getBoundingClientRect();
          let { x, y, width: w, height: h } = q;
          const m = pv.querySelector('img');
          if (m?.naturalWidth) {
            const z = Math.min(w / m.naturalWidth, h / m.naturalHeight);
            x += (w - m.naturalWidth * z) / 2;
            y += (h - m.naturalHeight * z) / 2;
            w = m.naturalWidth * z;
            h = m.naturalHeight * z;
          }
          const X = ((e.clientX - x) / w) * 100,
            Y = ((e.clientY - y) / h) * 100;
          if (X < 0 || Y < 0 || X > 100 || Y > 100) return toast('Click on the picture itself.');
          addNote(`${b.preview}, ${Math.round(X)}% from the left and ${Math.round(Y)}% from the top`);
          const o = pv.getBoundingClientRect();
          dot(e.clientX - o.x, e.clientY - o.y);
        };
        pv.append(n);
      }
    }
    const heard = e => {
      const d = e.data;
      if (!marking || d?.blockplan !== 'mark' || e.source !== pv.querySelector('iframe')?.contentWindow)
        return;
      const q = v => String(v || '').slice(0, 300);
      addNote(
        `${B(id).preview}: <${q(d.tag).slice(0, 20)}>${d.text ? ` "${q(d.text).slice(0, 80)}"` : ''} (${q(d.path)})`,
      );
    };
    addEventListener('message', heard);
    // questions, permissions and plans from the agent
    function drawAsks(s) {
      const k = JSON.stringify(s.asks || []);
      if (k === ak) return;
      ak = k;
      const reply = (a, x) => on(() => api(`block/${id}/answer`, { key: a.key, ...x }))();
      asks.replaceChildren(
        ...(s.asks || []).map(a => {
          if (a.kind === 'question') {
            const pick = {};
            const goQ = el(
                'button.btn.a',
                {
                  disabled: true,
                  onclick: () =>
                    reply(a, {
                      ok: true,
                      answers: Object.fromEntries(
                        a.questions.map(q => [q.question, [...(pick[q.question] || [])].join(', ')]),
                      ),
                    }),
                },
                'Answer',
              ),
              chk = () => (goQ.disabled = !a.questions.every(q => pick[q.question]?.size));
            return el(
              'div.ask',
              {},
              a.questions.map(q => {
                const own = el('input', {
                    placeholder: 'Or type your own answer',
                    'aria-label': 'Your own answer',
                    maxlength: 500,
                  }),
                  bs = q.options.map(o =>
                    el(
                      'button.opt',
                      {
                        'aria-pressed': 'false',
                        onclick: e => {
                          const S = (pick[q.question] ||= new Set()),
                            n = e.currentTarget;
                          if (!q.multi) {
                            S.clear();
                            bs.forEach(z => z.setAttribute('aria-pressed', 'false'));
                            own.value = '';
                          }
                          if (S.has(o.label)) {
                            S.delete(o.label);
                            n.setAttribute('aria-pressed', 'false');
                          } else {
                            S.add(o.label);
                            n.setAttribute('aria-pressed', 'true');
                          }
                          chk();
                        },
                      },
                      el('b', {}, o.label),
                      o.description,
                    ),
                  );
                own.oninput = () => {
                  bs.forEach(z => z.setAttribute('aria-pressed', 'false'));
                  pick[q.question] = new Set(own.value.trim() ? [own.value.trim()] : []);
                  chk();
                };
                return el('div.st', { style: 'gap:8px' }, el('h3', {}, q.question), bs, own);
              }),
              el(
                'div.row',
                {},
                goQ,
                el('button.btn.q', { onclick: () => reply(a, { ok: false }) }, 'You decide'),
              ),
            );
          }
          const plan = a.kind === 'plan',
            no = el('input', {
              placeholder: plan ? 'What should change in the plan?' : 'If not, what should it do instead?',
              'aria-label': 'What to do instead',
              maxlength: 2000,
            });
          return el(
            'div.ask',
            {},
            el(
              'h3',
              {},
              plan
                ? 'Its plan'
                : a.title && !/^Claude wants/.test(a.title)
                  ? a.title
                  : a.tool === 'Bash' || a.tool === 'PowerShell'
                    ? 'It wants to run a command'
                    : `It wants to use ${a.tool}`,
            ),
            a.why && el('p.why', {}, a.why),
            a.say && el('p.mu', {}, a.say),
            plan ? el('div.planb', {}, rich(a.text)) : el('pre', {}, a.text),
            no,
            el(
              'div.row',
              { style: 'flex-wrap:wrap' },
              el(
                'button.btn.ok',
                { onclick: () => reply(a, { ok: true }) },
                plan ? 'Approve plan' : 'Allow once',
              ),
              a.always &&
                el(
                  'button.btn',
                  {
                    title: 'Never ask again about this exact command in this project',
                    onclick: () => reply(a, { ok: true, always: true }),
                  },
                  'Always allow this',
                ),
              el(
                'button.btn',
                { onclick: () => reply(a, { ok: false, say: no.value }) },
                plan ? 'Change the plan' : 'No',
              ),
            ),
          );
        }),
      );
    }
    async function up() {
      const b = B(id);
      if (!b) return;
      const s = s_(id),
        t = line(b);
      h.textContent = b.name;
      st.replaceChildren(
        el(
          `div.s.${s.status === 'idle' ? 'mu' : s.status}`,
          {},
          (t || 'No agent working') + (live(s) && ago(s.since) ? ` · ${ago(s.since)}` : ''),
        ),
      );
      tabs.querySelectorAll('button').forEach(x => {
        x.setAttribute('aria-selected', x.dataset.t === cur);
        if (x.dataset.t === 'diff')
          x.textContent = s.changed.length ? `Changes (${s.changed.length})` : 'Changes';
      });
      const going = live(s);
      if (fresh(two, going, s.changed.length > 0, s.chat.length > 0))
        two.replaceChildren(
          ...(going
            ? [stop, el('button.btn.a', { onclick: () => go(false) }, ic('send'), 'Send now')]
            : s.changed.length
              ? [
                  el('button.btn.ok', { onclick: () => approve(id) }, ic('check'), 'Approve changes'),
                  el('button.btn.am', { onclick: () => go(true) }, ic('edit'), 'Request revision'),
                ]
              : [
                  el(
                    'button.btn.a',
                    { style: 'grid-column:1/-1', onclick: () => go(false) },
                    ic('send'),
                    s.chat.length ? 'Send to agent' : 'Start an agent',
                  ),
                ]),
        );
      planRow.hidden = going || s.changed.length > 0;
      box.placeholder = going
        ? 'Tell it something while it works'
        : s.changed.length
          ? 'What should it change?'
          : `What should happen with ${b.name}?`;
      if (!ft.firstChild) {
        ft.append(chips, box, planRow, two);
        drawChips();
      }
      if (cur === 'work') {
        const both = s.changed.length > 0,
          where = both ? want || s.where : s.where || 'main',
          k = [b.kind, b.preview, where, s.ver, marking].join('|');
        if (body.dataset.t !== 'work') {
          body.dataset.t = 'work';
          body.replaceChildren(el('div', { style: 'display:grid;gap:8px' }, asks, pv, sw), task, ck, log, cn);
        }
        if (fresh(sw, both, where !== 'main', b.kind, !!b.preview))
          sw.replaceChildren(
            ...(both
              ? [
                  el(
                    'div.sw',
                    { role: 'group', 'aria-label': 'Which version' },
                    el(
                      'button',
                      {
                        'aria-pressed': where !== 'main',
                        onclick: () => {
                          want = id;
                          up();
                        },
                      },
                      "Agent's version",
                    ),
                    el(
                      'button',
                      {
                        'aria-pressed': where === 'main',
                        onclick: () => {
                          want = 'main';
                          up();
                        },
                      },
                      'Yours now',
                    ),
                  ),
                ]
              : []),
            el('span.sp'),
            ...(['web', 'phone', 'cad', 'image'].includes(kindOf(b)) && b.preview ? [pin] : []),
          );
        pin.setAttribute('aria-pressed', marking);
        pin.lastChild.textContent = marking ? 'Done pointing' : 'Point at it';
        pin.title = 'Click a spot on the preview to talk about it';
        drawAsks(s);
        if (pk !== k) {
          pk = k;
          Promise.resolve(show(pv, b, where, s.ver, true, marking)).then(() => setMark(b));
        }
        if (fresh(task, s.task, s.status !== 'idle', b.what, s.error))
          task.replaceChildren(
            el('h3', {}, s.task && s.status !== 'idle' ? 'Current task' : 'What it does'),
            el('p.mu', {}, s.task && s.status !== 'idle' ? s.task : b.what || 'Nothing written yet.'),
            s.error
              ? el('p', { style: 'color:var(--er);margin-top:8px;overflow-wrap:anywhere' }, s.error)
              : '',
          );
        const c = s.check;
        if (fresh(ck, b.check, s.check))
          ck.replaceChildren(
            ...(b.check
              ? [
                  el(
                    'div.row',
                    {},
                    el('h3', { style: 'margin:0' }, 'Check'),
                    el(
                      'span' + (c?.running ? '.s.working' : c ? (c.ok ? '.s.good' : '.s.failed') : '.mu'),
                      {},
                      c?.running ? 'Running' : c ? (c.ok ? 'Passed' : 'Failed') : 'Not run yet',
                    ),
                    el('span.sp'),
                    el(
                      'button.btn',
                      {
                        title: b.check,
                        disabled: !!c?.running,
                        onclick: on(() => api(`block/${id}/check`, {})),
                      },
                      'Run check',
                    ),
                  ),
                  (c?.text &&
                    el(
                      'details',
                      { open: c.ok === false },
                      el('summary.mu', {}, 'Output'),
                      el('pre', {}, c.text),
                    )) ||
                    el('code.mu', { style: 'font:12px var(--mono)' }, b.check),
                ]
              : []),
          );
        const row = (l, o, w) =>
            el(
              'div.row',
              {},
              el('span', { style: `color:var(--${w === 'Gives' ? 'ac' : 'am'});width:40px` }, w),
              el(
                'button.btn.q',
                { style: 'padding:0 4px;min-height:32px', onclick: () => pick(o) },
                B(o).name,
              ),
              el(
                'span.mu.sp',
                { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' },
                l.label,
              ),
              el(
                'button.ib',
                {
                  'aria-label': `Remove connection to ${B(o).name}`,
                  onclick: () =>
                    change(
                      () =>
                        (M.links = M.links.filter(
                          x => x.from !== l.from || x.to !== l.to || x.label !== l.label,
                        )),
                    ),
                },
                ic('x'),
              ),
            ),
          ls = [
            ...M.links.filter(l => l.to === id).map(l => row(l, l.from, 'Gets')),
            ...M.links.filter(l => l.from === id).map(l => row(l, l.to, 'Gives')),
          ];
        if (
          fresh(
            cn,
            M.links.filter(l => l.from === id || l.to === id).map(l => [l, B(l.from).name, B(l.to).name]),
          )
        )
          cn.replaceChildren(...(ls.length ? [el('h3', {}, 'Connections'), ...ls] : []));
        const m = JSON.stringify([s.chat.length, s.chat.at(-1), s.chat.filter(c => c.undo).length]);
        if (m !== lk || !log.firstChild) {
          lk = m;
          const end = body.scrollTop > 0 && body.scrollHeight - body.scrollTop - body.clientHeight < 80,
            had = log.firstChild;
          log.replaceChildren(
            el('h3', {}, 'Conversation'),
            ...(s.chat.length
              ? s.chat.map(x =>
                  el(
                    `div.msg.${x.who}`,
                    {},
                    (x.who === 'you' || x.who === 'agent') && el('b', {}, x.who === 'you' ? 'You' : 'Agent'),
                    x.who === 'agent' ? rich(x.text) : x.text,
                    x.marks && el('div.marks', {}, x.marks),
                    x.undo &&
                      el(
                        'button.btn',
                        {
                          style: 'justify-self:start;margin-top:4px',
                          onclick: on(async () => {
                            await api(`block/${id}/undo`, { sha: x.undo });
                            toast('Undone. Your project is back to how it was before that approval.');
                          }),
                        },
                        ic('undo'),
                        'Undo approval',
                      ),
                  ),
                )
              : [el('p.mu', {}, 'No messages yet.')]),
          );
          if (end && had) body.scrollTop = 1e9;
        }
      } else if (cur === 'files') {
        body.dataset.t = 'files';
        const list = (await getFiles()).filter(
          f => b.files.some(p => f === p || f.startsWith(p.endsWith('/') ? p : p + '/')) || f === b.preview,
        );
        if (cur !== 'files' || (body.firstChild?.dataset?.files === list.join('|') && list.length)) return;
        body.replaceChildren(
          el(
            'div',
            { 'data-files': list.join('|') },
            list.length ? list.map(f => fileBtn(f, 'main', f)) : el('p.mu', {}, 'No files yet.'),
          ),
        );
      } else {
        const k = s.changed.map(c => c.path).join() + s.ver + s.status;
        if (k === diffKey) return;
        diffKey = k;
        body.dataset.t = 'diff';
        if (!s.changed.length)
          return body.replaceChildren(
            el(
              'p.mu',
              {},
              'No changes waiting. When an agent edits this block, you can compare it here before it reaches your project.',
            ),
          );
        try {
          const d = await api(`block/${id}/changes`);
          if (cur !== 'diff') return;
          body.replaceChildren(
            ...[
              el(
                'div',
                {},
                d.files.map(f =>
                  el(
                    'div.row',
                    {},
                    fileBtn(
                      `${{ A: 'New', D: 'Deleted', M: 'Edited' }[f.status] || 'Changed'}: ${f.path}`,
                      id,
                      f.path,
                      f.status === 'D',
                    ),
                    f.outside && el('span.s.failed', { style: 'white-space:nowrap' }, 'outside block'),
                  ),
                ),
              ),
              el(
                'div.df',
                { tabindex: 0 },
                diffRows(d.diff).map(({ l, f, n }) =>
                  el(
                    l[0] === '+' && !l.startsWith('+++')
                      ? 'i.p'
                      : l[0] === '-'
                        ? 'i.m'
                        : /^(@@|\+\+\+)/.test(l)
                          ? 'i.h'
                          : 'i',
                    n
                      ? {
                          title: 'Click to comment on this line',
                          onclick: () => {
                            if (String(getSelection())) return;
                            addNote(`${f} line ${n}: ${l.slice(1).trim().slice(0, 160)}`);
                          },
                        }
                      : {},
                    l.replace(/^\+\+\+ (b\/)?/, '') || ' ',
                  ),
                ),
              ),
              (d.cut || d.diff.split('\n').length > 1500) && el('p.mu', {}, 'Only the first part is shown.'),
              s.status !== 'working' &&
                el(
                  'button.btn',
                  {
                    onclick: () =>
                      ask(
                        'Throw away these changes?',
                        el('p', {}, `This deletes the agent's work on ${b.name}. You can't undo it.`),
                        'Throw away',
                        () => api(`block/${id}/discard`, {}),
                      ),
                  },
                  'Throw away changes',
                ),
            ].filter(Boolean),
          );
        } catch (e) {
          toast(e.message, true);
        }
      }
    }
    return { id, n, up, tab: tab_, end: () => removeEventListener('message', heard) };
  }

  const diffRows = d => {
    let f = '',
      n = 0;
    return d
      .split('\n')
      .slice(0, 1500)
      .filter(l => !/^(index |diff |--- |old mode|new mode|new file|deleted file)/.test(l))
      .map(l => {
        const h = l.match(/^\+\+\+ (?:b\/)?(.*)/),
          g = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
        if (h) {
          f = h[1];
          return { l };
        }
        if (g) {
          n = +g[1];
          return { l };
        }
        if (l[0] === '\\') return { l };
        return { l, f, n: l[0] === '-' ? n || 1 : n++ || 1 };
      });
  };

  // ---- files and editor
  const getFiles = async () => (files ||= (await api('files')).files);
  const fileBtn = (label, where, f, off) =>
    el(
      'button.f',
      { title: f, disabled: !!off, onclick: () => openFile(f, where) },
      ic('doc'),
      el('span', {}, label),
    );
  // The editor is most of the page's code, so it loads when you first open a file.
  const editor = () =>
    window.CM ||
    (editor.p ||= new Promise((ok, no) => {
      const n = el('script', { src: 'editor.js' });
      n.onload = ok;
      n.onerror = () => {
        editor.p = null;
        no(new Error('The editor could not be loaded.'));
      };
      document.head.append(n);
    }));
  const openFile = on(async (f, where = 'main', ln) => {
    const k = where + ':' + f;
    await editor();
    if (!opened.some(o => o.k === k)) {
      const r = await api(`file?where=${encodeURIComponent(where)}&path=${encodeURIComponent(f)}`);
      opened.push({ k, f, where, text: r.text, time: r.time });
    }
    if (innerWidth < 700) {
      pick(null);
      setSide('');
    }
    openTab(k);
    if (ln) CM.go(opened.find(o => o.k === k).v, ln);
  });
  const freshen = on(async () => {
    for (const o of opened.filter(o => !o.dirty && o.v)) {
      const r = await api(`file?where=${encodeURIComponent(o.where)}&path=${encodeURIComponent(o.f)}`).catch(
        () => null,
      );
      if (!r || o.dirty || r.text === o.text) {
        if (r) o.time = r.time;
        continue;
      }
      o.text = r.text;
      o.time = r.time;
      o.quiet = true;
      CM.set(o.v, r.text);
      o.quiet = false;
    }
  });
  const save = on(async o => {
    const text = o.v.state.doc.toString(),
      r = await api('file', { path: o.f, where: o.where, text, time: o.time });
    o.time = r.time;
    o.dirty = false;
    o.text = text;
    drawTabs();
    toast(`Saved ${o.f}`);
  });
  function openTab(k) {
    tab = k;
    drawTabs();
    const m = k === 'map',
      e = $('#ed');
    $('#cv').hidden = !m;
    e.hidden = m;
    if (m) return;
    const o = opened.find(x => x.k === k);
    if (!o.host) {
      o.host = el('div.host');
      o.v = CM.make(
        o.host,
        o.f,
        o.text,
        () => {
          if (!o.dirty && !o.quiet) {
            o.dirty = true;
            drawTabs();
          }
        },
        () => save(o),
      );
    }
    const own = M.blocks.find(b =>
      b.files.some(p => o.f === p || o.f.startsWith(p.endsWith('/') ? p : p + '/')),
    );
    e.replaceChildren(
      el(
        'div.bar',
        {},
        el(
          'span.mu.sp',
          { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' },
          o.f + (o.where === 'main' ? '' : " (agent's copy)"),
        ),
        own && el('button.btn', { onclick: () => pick(own.id) }, ic('map'), own.name),
        el('button.btn.a', { onclick: () => save(o) }, 'Save'),
      ),
      o.host,
    );
    o.v.requestMeasure();
  }
  function drawTabs() {
    const t = $('#tabs');
    t.hidden = !opened.length;
    t.replaceChildren(
      el(tab === 'map' ? 'div.on' : 'div', {}, el('button', { onclick: () => openTab('map') }, 'Map')),
      ...opened.map(o =>
        el(
          tab === o.k ? 'div.on' : 'div',
          {},
          el(
            'button',
            { title: o.f, onclick: () => openTab(o.k) },
            (o.dirty ? '● ' : '') + o.f.split('/').pop(),
          ),
          el(
            'button.x',
            {
              'aria-label': `Close ${o.f}`,
              onclick: () => {
                const c = () => {
                  opened = opened.filter(x => x !== o);
                  openTab(tab === o.k ? 'map' : tab);
                };
                o.dirty
                  ? ask(
                      'Close without saving?',
                      el('p', {}, `Your edits to ${o.f} will be lost.`),
                      'Close it',
                      c,
                    )
                  : c();
              },
            },
            '×',
          ),
        ),
      ),
    );
  }
  async function setSide(k) {
    side = side === k ? '' : k;
    const n = $('#side');
    n.hidden = !side;
    document
      .querySelectorAll('#rail [data-s]')
      .forEach(b => b.setAttribute('aria-pressed', b.dataset.s === (side || 'map')));
    n.shown = ''; // files and alerts share this panel
    if (!side) return;
    if (side === 'bell') return drawBell();
    const l = (await on(getFiles)()) || [],
      tree = {};
    for (const f of l) {
      let t = tree;
      const s = f.split('/');
      s.forEach((p, i) => (i < s.length - 1 ? (t = t['/' + p] ||= {}) : (t[p] = f)));
    }
    const rows = (t, d) =>
      Object.entries(t)
        .sort(([a], [b]) => (b[0] === '/') - (a[0] === '/') || a.localeCompare(b))
        .map(([k, v]) => {
          if (typeof v === 'string') {
            const b = fileBtn(k, 'main', v);
            b.style.paddingLeft = 8 + d * 14 + 'px';
            return b;
          }
          const box = el('div', { hidden: true }),
            b = el(
              'button.f',
              {
                'aria-expanded': 'false',
                style: `padding-left:${8 + d * 14}px`,
                onclick: () => {
                  if (!box.firstChild) box.append(...rows(v, d + 1));
                  box.hidden = !box.hidden;
                  b.setAttribute('aria-expanded', !box.hidden);
                },
              },
              ic('files'),
              el('span', {}, k.slice(1)),
            );
          return el('div', {}, b, box);
        });
    n.replaceChildren(el('h2', {}, 'Files'), ...rows(tree, 0));
  }
  function drawBell() {
    const l = needs(),
      w = M.blocks.filter(b => s_(b.id).status === 'working'),
      r = b =>
        el(
          'button.f',
          {
            style: 'height:auto;padding:8px',
            onclick: () => {
              if (innerWidth < 700) setSide('bell');
              pick(b.id);
            },
          },
          el(
            'span',
            {},
            el('b', { style: 'font-weight:600' }, b.name),
            el(`div.s.${s_(b.id).status}`, {}, line(b)),
          ),
        );
    const seen = [l, w].map(z => z.map(b => [b.id, b.name, s_(b.id).status, line(b)]));
    if (!fresh($('#side'), 'bell', seen)) return;
    $('#side').replaceChildren(
      el('h2', {}, 'Needs you'),
      ...(l.length ? l.map(r) : [el('p.mu', { style: 'padding:0 8px 16px' }, 'Nothing right now.')]),
      el('h2', { style: 'margin-top:12px' }, 'Working'),
      ...(w.length ? w.map(r) : [el('p.mu', { style: 'padding:0 8px' }, 'No agents are running.')]),
    );
  }

  // ---- shell
  const commands = () => [
    ['plus', 'Add a block', () => blockDialog()],
    ['group', 'Add a group', () => groupDialog()],
    ['bell', 'Go to the next block that needs you', nextNeed],
    [
      'fit',
      'See everything',
      () => {
        openTab('map');
        fit();
      },
    ],
    [
      'tidy',
      'Tidy up the map',
      () => {
        change(tidy);
        fit();
      },
    ],
    ['undo', 'Undo the last map change', undoIt],
    ['wand', 'Redraw the map with Claude', propose],
    ['files', 'Show files', () => side !== 'files' && setSide('files')],
    ['map', 'Switch project', home],
    ['key', 'Keyboard shortcuts', shortcuts],
    ...(window.desktop?.open
      ? [
          ['code', 'Open project in VS Code', () => desktop.open(P.id, 'code')],
          ['files', 'Open project folder', () => desktop.open(P.id, 'folder')],
        ]
      : []),
  ];
  function nextNeed() {
    const l = needs();
    if (!l.length) return toast('Nothing needs you right now.');
    const n = l[(l.findIndex(b => b.id === sel) + 1) % l.length];
    pick(n.id);
  }
  function shortcuts() {
    ask(
      'Keyboard shortcuts',
      el(
        'table.keys',
        {},
        [
          ['Ctrl K', 'Find a block, file, text or command'],
          ['N', 'Next block that needs you'],
          ['A', 'Add a block'],
          ['0', 'See the whole map'],
          ['+  and  -', 'Zoom'],
          ['Ctrl Z', 'Undo a map change'],
          ['Ctrl S', 'Save the open file'],
          ['Ctrl Enter', 'Send your message'],
          ['Esc', 'Close the panel'],
        ].map(([k, v]) => el('tr', {}, el('td', {}, el('kbd', {}, k)), el('td', {}, v))),
      ),
      'Close',
      () => {},
    );
  }
  function finder() {
    const i = el('input', {
        type: 'search',
        placeholder: 'Find a block, file, text or command',
        'aria-label': 'Find a block, file, text or command',
      }),
      d = el('div.drop', { hidden: true }),
      box = el('div', { id: 'find' }, ic('find'), i, d);
    let at = 0,
      hits = [],
      turn = 0,
      busy = false;
    const paintHits = () => {
      d.hidden = false;
      let last = '';
      d.replaceChildren(
        ...(hits.length
          ? hits.flatMap((h, n) => {
              const head = h.g !== last && el('div.gh', {}, (last = h.g));
              return [
                head,
                el(
                  n === at ? 'button.on' : 'button',
                  {
                    onmousedown: e => {
                      e.preventDefault();
                      done(n);
                    },
                  },
                  ic(h.i),
                  el('span.sp', {}, h.t),
                  h.s && el('span.mu.sub', {}, h.s),
                ),
              ].filter(Boolean);
            })
          : []),
        ...(busy || !hits.length
          ? [el('p.mu', { style: 'padding:8px' }, busy ? 'Looking' : 'No match.')]
          : []),
      );
      d.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    };
    const draw = async () => {
      const q = i.value.trim().toLowerCase(),
        me = ++turn,
        words = q.split(/\s+/),
        fits = s => words.every(w => s.toLowerCase().includes(w));
      const cm = commands()
        .filter(c => fits(c[1]))
        .slice(0, q ? 4 : 20)
        .map(c => ({ g: 'Commands', i: c[0], t: c[1], go: c[2] }));
      if (!q) {
        busy = false;
        hits = [
          ...needs().map(b => ({ g: 'Needs you', i: b.kind, t: b.name, s: line(b), go: () => pick(b.id) })),
          ...cm,
        ];
        at = 0;
        return paintHits();
      }
      busy = true;
      hits = [];
      paintHits();
      const fs = (await on(getFiles)()) || [];
      if (me !== turn) return;
      const base = [
        ...M.blocks
          .filter(b => fits(b.name + ' ' + b.what))
          .slice(0, 8)
          .map(b => ({
            g: 'Blocks',
            i: b.kind,
            t: b.name,
            s: b.what,
            go: () => {
              pick(b.id);
              zoomTo(b.id);
            },
          })),
        ...cm,
        ...fs
          .filter(fits)
          .slice(0, 8)
          .map(f => ({ g: 'Files', i: 'doc', t: f, go: () => openFile(f) })),
      ];
      hits = base;
      at = Math.min(at, Math.max(0, hits.length - 1));
      busy = q.length > 2;
      paintHits();
      if (q.length > 2) {
        await new Promise(r => setTimeout(r, 180));
        if (me !== turn) return;
        const g = await api('grep?q=' + encodeURIComponent(i.value.trim())).catch(() => null);
        if (me !== turn) return;
        busy = false;
        hits = [
          ...base,
          ...(g?.hits || []).slice(0, 12).map(h => ({
            g: 'Inside files',
            i: 'code',
            t: h.text,
            s: `${h.f}:${h.n}`,
            go: () => openFile(h.f, 'main', h.n),
          })),
        ];
        paintHits();
      }
    };
    const done = n => {
      const h = hits[n];
      i.value = '';
      turn++;
      d.hidden = true;
      i.blur();
      h?.go();
    };
    i.oninput = () => {
      at = 0;
      draw();
    };
    i.onfocus = draw;
    i.onblur = () => {
      d.hidden = true;
      turn++;
    };
    i.onkeydown = e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (hits.length) at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length;
        paintHits();
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (hits.length || !busy) done(at);
      }
      if (e.key === 'Escape') {
        i.value = '';
        i.blur();
      }
    };
    return box;
  }
  function shell() {
    const t = (k, n, fn, a = {}) =>
        el('button.btn', { title: n, 'aria-label': n, onclick: fn, ...a }, ic(k), el('span.t', {}, n)),
      rb = (k, n, fn, s) =>
        el(
          'button',
          {
            title: n,
            'aria-label': n,
            'data-s': s,
            'aria-pressed': s ? String(s === 'map') : undefined,
            onclick: fn,
          },
          ic(k),
        );
    cards = {};
    panel = null;
    opened = [];
    tab = 'map';
    side = '';
    files = null;
    undo = [];
    sel = null;
    linking = null;
    $('#app').replaceChildren(
      el(
        'div',
        { id: 'top' },
        logo(),
        el('button.proj', { title: 'Switch project', onclick: home }, P.name),
        demo && el('span.demo', {}, P.id === 'plant' ? 'Demo with a made-up product' : 'Demo'),
        finder(),
        el(
          'button.btn.a',
          { onclick: () => blockDialog(), 'aria-label': 'Add block' },
          ic('plus'),
          el('span.nm', {}, 'Add block'),
        ),
      ),
      el(
        'nav',
        { id: 'rail', 'aria-label': 'Views' },
        rb(
          'map',
          'Map',
          () => {
            if (side) setSide(side);
            openTab('map');
          },
          'map',
        ),
        rb('files', 'Files', () => setSide('files'), 'files'),
        rb('bell', 'Needs you', () => setSide('bell'), 'bell'),
      ),
      el(
        'div',
        { id: 'main' },
        el('div', { id: 'side', hidden: true }),
        el(
          'div',
          { id: 'mid' },
          el('div', { id: 'tabs', hidden: true }),
          el(
            'div',
            { id: 'cv' },
            el('div', { id: 'w' }),
            el(
              'div',
              { id: 'tool' },
              el(
                'div.seg',
                {},
                el('button', { 'aria-label': 'Zoom out', onclick: () => zoom(view.k / 1.25) }, ic('minus')),
                el('span', { id: 'z' }),
                el('button', { 'aria-label': 'Zoom in', onclick: () => zoom(view.k * 1.25) }, ic('plus')),
                el(
                  'button',
                  { title: 'See everything', 'aria-label': 'See everything', onclick: fit },
                  ic('fit'),
                ),
              ),
              t(
                'link',
                'Connect',
                () => {
                  linking = linking ? null : true;
                  if (linking) pick(null);
                  say();
                },
                { id: 'lk', 'aria-pressed': 'false' },
              ),
              t('group', 'Add group', () => groupDialog()),
              t('tidy', 'Tidy up', () => {
                change(tidy);
                fit();
              }),
              t('undo', 'Undo', undoIt),
              t('down', 'Save map', () => {
                const a = el('a', {
                  href: URL.createObjectURL(
                    new Blob([JSON.stringify(M, null, 1)], { type: 'application/json' }),
                  ),
                  download: `${slug(P.name)}-map.json`,
                });
                a.click();
              }),
              t('up', 'Load map', () => {
                const i = el('input', { type: 'file', accept: '.json' });
                i.onchange = on(async () => {
                  const m = JSON.parse(await i.files[0].text());
                  await api('map', { map: m });
                  undo.push(JSON.stringify(M));
                  if (demo) M = m;
                  P.drawn = false;
                  setTimeout(fit, 200);
                });
                i.click();
              }),
            ),
          ),
          el('div', { id: 'ed', hidden: true }),
        ),
      ),
    );
    const ln = document.createElementNS(NS, 'svg');
    ln.id = 'ln';
    $('#w').append(ln);
    wire($('#cv'));
    if (M.groups.length > 1 && M.groups.every(g => !g.x && !g.y)) tidy();
    drawMap();
    const u = P.ui,
      bb = bounds(),
      cr = $('#cv').getBoundingClientRect();
    if (
      u &&
      bb.X * u.k + u.x > 80 &&
      bb.Y * u.k + u.y > 80 &&
      bb.x * u.k + u.x < cr.width - 80 &&
      bb.y * u.k + u.y < cr.height - 80
    ) {
      view = { ...u };
      place();
    } else fit();
    bell();
    if (P.warn) toast(P.warn, true);
  }
  function bell() {
    const b = $('#rail [data-s=bell]'),
      n = needs().length;
    b.querySelector('b')?.remove();
    if (n) b.append(el('b', {}, String(n)));
    if (side === 'bell') drawBell();
    document.title = (n ? `(${n}) ` : '') + P.name + ' · Blockplan';
  }
  const load = p => {
    P = p;
    M = p.map;
    S = p.blocks;
    shell();
  };
  const open = on(async root => {
    if (root) load(await net.call('open', { root }));
  });
  async function home() {
    if (opened.some(o => o.dirty)) return toast('Save or close your edited files first.', true);
    let s;
    try {
      s = await net.call('state');
    } catch (e) {
      return $('#app').replaceChildren(
        el('div', { id: 'start' }, el('p', {}, e.message || 'Blockplan is not running.')),
      );
    }
    const back = P,
      missing = el('div');
    // Looking for Claude Code can be slow when PATH has network folders, so the page doesn't wait for it.
    if (!demo)
      net
        .call('claude')
        .then(
          c =>
            c.found ||
            missing.append(
              el(
                'p',
                { style: 'color:var(--am)' },
                'Claude Code was not found, so agents will not run yet. Install it, sign in, then restart Blockplan.',
              ),
            ),
        )
        .catch(() => {});
    const choose = async () => {
      if (window.desktop) return open(await desktop.pick());
      ask(
        'Open a folder',
        el('label', {}, 'Folder path', el('input', { name: 'p', required: true })),
        'Open',
        f => net.call('open', { root: f.get('p').trim() }).then(load),
      );
    };
    $('#app').replaceChildren(
      el(
        'div',
        { id: 'start' },
        el(
          'div.st',
          {},
          el('div.row', {}, logo(), el('span', {}, 'Blockplan')),
          el('h1', {}, demo ? 'Demo projects' : 'Open a project'),
          !demo && el('p.mu', {}, 'Pick any folder. Its files stay where they are.'),
          !demo &&
            el(
              'div.row',
              {},
              el('button.btn.a', { onclick: choose }, ic('files'), 'Open folder'),
              el(
                'button.btn',
                { onclick: on(async () => load(await net.call('example', {}))) },
                'Try the example',
              ),
            ),
          missing,
          s.recents.length > 0 && el('h2', { style: 'font-size:16px' }, 'Projects'),
          el(
            'ul',
            { style: 'display:grid;gap:8px' },
            s.recents.map(r =>
              el(
                'li',
                {},
                el(
                  'button.btn',
                  { onclick: () => open(r.root) },
                  ic('map'),
                  el('b', { style: 'font-weight:600' }, r.name),
                  el('span.mu', { style: 'overflow:hidden;text-overflow:ellipsis' }, r.note || r.root),
                ),
              ),
            ),
          ),
          back && el('button.btn.q', { onclick: () => load(back) }, `Back to ${back.name}`),
        ),
      ),
    );
  }
  net.listen(e => {
    if (!P || e.pid !== P.id) return;
    if (e.type === 'drawing') {
      P.drawing = e.drawing;
      return hint();
    }
    if (e.type === 'drawn') return redrawn(e.map);
    if (e.type === 'map') {
      M = e.map;
      P.drawn = false;
      if (sel && !B(sel)) pick(null);
      drawMap();
    }
    if (e.type === 'blocks') {
      S = P.blocks = e.blocks;
      if (!$('#w')) return;
      files = null;
      for (const b of M.blocks) paint(b);
      panel?.up();
      bell();
      clearTimeout(freshen.t);
      freshen.t = setTimeout(freshen, 500);
    }
  });
  addEventListener('keydown', e => {
    const typing = e.target.closest?.('input,textarea,select,.cm-editor,dialog');
    if ((e.ctrlKey || e.metaKey) && ['k', 'p'].includes(e.key) && P) {
      e.preventDefault();
      $('#find input')?.focus();
    }
    if (typing || !$('#cv')) return;
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
      e.preventDefault();
      undoIt();
    }
    if (e.key === 'Escape') {
      if (linking) {
        linking = null;
        say();
      } else pick(null);
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest?.('button') && [' ', 'Enter'].includes(e.key)) return;
    const k = e.key.toLowerCase();
    if (k === '0') fit();
    if (k === 'n') nextNeed();
    if (k === 'a') {
      e.preventDefault();
      blockDialog();
    }
    if (k === '?') shortcuts();
    if (k === '=' || k === '+') zoom(view.k * 1.25);
    if (k === '-') zoom(view.k / 1.25);
  });
  setInterval(() => {
    if (panel && live(s_(panel.id))) panel.up();
  }, 20000);
  window.desktop?.onShow?.(async x => {
    if (P?.id === x.pid && B(x.block)) pick(x.block);
  });
  addEventListener('beforeunload', e => {
    if (opened.some(o => o.dirty)) e.preventDefault();
  });
  window.BLOCKPLAN = { pick, zoomTo, fit };
  if (demo)
    net.call('open', { root: demo.first }).then(p => {
      load(p);
      demo.ready?.();
    });
  else home().then(() => window.desktop?.usable?.());
})();
