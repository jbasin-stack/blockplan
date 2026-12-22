(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s),
    $$ = (s, r = document) => [...r.querySelectorAll(s)];
  // el('div.card.big', { onclick }, child, child)
  const el = (t, a = {}, ...kids) => {
    const [tag, ...c] = t.split('.'),
      n = document.createElement(tag || 'div');
    if (c.length) n.className = c.join(' ');
    for (const [k, v] of Object.entries(a)) {
      if (v == null || (v === false && !k.startsWith('aria-'))) continue;
      if (k.startsWith('on')) n[k] = v;
      else if (k in n && typeof v !== 'string') n[k] = v;
      else n.setAttribute(k, v);
    }
    n.append(...kids.flat(3).filter(x => x != null && x !== false));
    return n;
  };
  const fill = (n, ...k) => n.replaceChildren(...k.flat(4).filter(x => x != null && x !== false));
  const sv = (t, a) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', t);
    for (const k in a) n.setAttribute(k, a[k]);
    return n;
  };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const keep = {
    get: (k, d) => {
      try {
        return JSON.parse(localStorage.getItem('bp.' + k)) ?? d;
      } catch {
        return d;
      }
    },
    set: (k, v) => {
      try {
        localStorage.setItem('bp.' + k, JSON.stringify(v));
      } catch {}
    },
  };

  // ---------------------------------------------------------------- the engine
  const token = location.hash.slice(1),
    enc = f => f.split('/').map(encodeURIComponent).join('/');
  const api =
    window.BLOCKPLAN_API ||
    ((p, body) =>
      fetch('/api/' + p, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-blockplan': token },
        body: body && JSON.stringify(body),
      }).then(async r => {
        const j = await r.json();
        if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), j);
        return j;
      }));
  const listen =
    window.BLOCKPLAN_EVENTS ||
    (async cb => {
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
        } catch {}
        await new Promise(r => setTimeout(r, 1500));
      }
    });
  const rawUrl =
    window.BLOCKPLAN_RAW ||
    ((f, v) => `/raw/${P.key}/${P.id}/main/${enc(f)}?v=${encodeURIComponent(v || '')}`);
  const p = (path, body) => api(`p/${P.id}/${path}`, body);
  const say = (t, bad) => {
    const n = $('#toast');
    n.textContent = t;
    n.className = bad ? 'on bad' : 'on';
    clearTimeout(say.t);
    say.t = setTimeout(() => (n.className = ''), bad ? 7000 : 3500);
  };
  const tried = f =>
    Promise.resolve()
      .then(f)
      .catch(e => say(e.message, true));

  // ---------------------------------------------------------------- state
  let P = null, // the open project
    tab = 'map',
    open = [], // extra tabs: {id, kind: 'block'|'file', key}
    G = null, // the last layout
    V = { x: 0, y: 0, k: 1 },
    moved = false, // you panned or zoomed, so leave the view alone
    test = null,
    page = { url: '', name: '', w: 0 };
  const draft = () => P?.guide.draft,
    map = () => draft() || (P && !P.drawn ? P.map : { groups: [], blocks: [], links: [] }),
    B = id => map().blocks.find(b => b.id === id),
    ver = id => P.blocks[id]?.ver || '',
    json = (v, n = 90) => {
      const s = JSON.stringify(v) ?? '';
      return s.length > n ? s.slice(0, n - 1) + '…' : s;
    };

  // ---------------------------------------------------------------- top bar and tabs
  const NAMES = {
    problem: 'Problem',
    similar: 'Similar projects',
    layout: 'Layout',
    build: 'Build',
    test: 'Test',
  };
  function bar() {
    $('#proj').textContent = P ? P.map.brief?.name || P.guide.brief?.name || P.name : 'Open a project';
    document.title = P ? `${$('#proj').textContent} – Blockplan` : 'Blockplan';
    const at = P ? P.guide.stages.indexOf(P.guide.stage) : -1,
      ran = P?.map.tests?.length && P.guide.run?.ok;
    $('#stages').replaceChildren(
      ...Object.values(NAMES).map((n, i) =>
        el(
          'li',
          {
            class: i < at || (i === 4 && ran) ? 'done' : i === at ? 'now' : '',
            'aria-current': i === at ? 'step' : null,
          },
          n,
        ),
      ),
    );
    const t = (id, name, shut) =>
      el(
        'div.tab',
        { role: 'presentation', class: 'tab' + (tab === id ? ' on' : '') },
        el('button', { role: 'tab', 'aria-selected': tab === id, onclick: () => go(id) }, name),
        shut && el('button.shut', { 'aria-label': `Close ${name}`, onclick: () => close(id) }, '×'),
      );
    $('#tabs').replaceChildren(
      t('map', 'Map'),
      t('browser', 'Browser'),
      ...open.map(o =>
        t(
          o.id,
          o.kind === 'block' ? B(o.key)?.name || o.key : o.key.split('/').pop() + (o.dirty ? ' •' : ''),
          true,
        ),
      ),
    );
  }
  function go(id) {
    tab = id;
    bar();
    show();
  }
  function close(id) {
    const o = open.find(x => x.id === id);
    if (o?.dirty && !confirm(`Close ${o.key} without saving?`)) return;
    $(`[data-page="${CSS.escape(id)}"]`)?.remove();
    open = open.filter(x => x.id !== id);
    go(tab === id ? 'map' : tab);
  }
  const openTab = (kind, key) => {
    const id = `${kind}:${key}`;
    if (!open.some(o => o.id === id)) open.push({ id, kind, key });
    go(id);
  };
  // Each tab keeps its page, so a running web app or an unsaved file survives switching.
  function show() {
    const box = $('#pages');
    let n = $(`[data-page="${CSS.escape(tab)}"]`);
    if (!n) {
      const o = open.find(x => x.id === tab);
      n =
        tab === 'map'
          ? mapPage()
          : tab === 'browser'
            ? browserPage()
            : o.kind === 'block'
              ? el('div.block')
              : el('div.file');
      n.dataset.page = tab;
      box.append(n);
      if (o?.kind === 'file') filePage(n, o);
    }
    for (const x of box.children) x.hidden = x !== n;
    if (tab === 'map') draw();
    const o = open.find(x => x.id === tab);
    if (o?.kind === 'block') blockPage(n, o.key);
  }
  function menu(at, items) {
    $('#menu')?.remove();
    const r = at.getBoundingClientRect(),
      m = el(
        'div',
        { id: 'menu', role: 'menu' },
        items.filter(Boolean).map(([t, f, on, sub]) =>
          f
            ? el(
                'button',
                {
                  role: 'menuitem',
                  'aria-checked': on == null ? null : !!on,
                  onclick: () => (m.remove(), f()),
                },
                el('span', {}, t),
                sub && el('small', {}, sub),
                on && el('i', {}, '✓'),
              )
            : el('div.mhead', {}, t),
        ),
      );
    document.body.append(m);
    m.style.top = r.bottom + 2 + 'px';
    m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 8) + 'px';
    m.querySelector('button')?.focus();
    setTimeout(() =>
      addEventListener('pointerdown', e => !m.contains(e.target) && m.remove(), { once: true }),
    );
  }

  // ---------------------------------------------------------------- pictures: what a block looks like right now
  function picture(b, big) {
    const f = b.preview,
      v = ver(b.id),
      ext = f.split('.').pop().toLowerCase(),
      web = /^http:/.test(f);
    const box = el('div.pic', { 'data-v': v });
    if (web || /^html?$/.test(ext)) {
      const w = b.kind === 'phone' ? 390 : 1200,
        fr = el('iframe', {
          title: b.name,
          scrolling: big ? null : 'no',
          sandbox: 'allow-scripts allow-forms' + (web ? ' allow-same-origin' : ''),
          src: web ? f : rawUrl(f, v),
          tabindex: big ? null : '-1',
        });
      box.append(fr);
      const fit = () => {
        const k = box.clientWidth / w;
        if (!k) return;
        Object.assign(fr.style, {
          width: w + 'px',
          height: box.clientHeight / k + 'px',
          transform: `scale(${k})`,
        });
      };
      if (big && b.kind !== 'phone') fr.className = 'full';
      else {
        if (big) box.classList.add('phone');
        new ResizeObserver(fit).observe(box);
      }
    } else if (/^(png|jpe?g|gif|webp|svg)$/.test(ext))
      box.append(el('img', { src: rawUrl(f, v), alt: b.name }));
    else
      fetch(rawUrl(f, v))
        .then(async r => {
          if (!r.ok) return;
          if (ext === 'stl') {
            await script('stl.js');
            const d = await r.arrayBuffer();
            if (big) {
              const c = el('canvas');
              box.append(c);
              STL.viewer(c)(d);
            } else box.append(el('img', { src: STL.picture(d, 216, 122), alt: b.name }));
          } else if (ext === 'csv')
            box.append(
              el(
                'table',
                {},
                (await r.text())
                  .trim()
                  .split('\n')
                  .slice(0, big ? 200 : 6)
                  .map(l =>
                    el(
                      'tr',
                      {},
                      l.split(',').map(c => el('td', {}, c)),
                    ),
                  ),
              ),
            );
          else box.append(el('pre', {}, (await r.text()).slice(0, big ? 40000 : 900)));
        })
        .catch(() => {});
    return box;
  }
  const loaded = {},
    script = src =>
      (loaded[src] ||= new Promise((ok, no) => {
        if (
          { 'stl.js': () => typeof STL, 'elk.js': () => typeof ELK, 'editor.js': () => typeof CM }[src]() !==
          'undefined'
        )
          return ok();
        document.head.append(el('script', { src, onload: () => ok(), onerror: no }));
      }));

  // ---------------------------------------------------------------- the map
  function mapPage() {
    const n = el(
      'div.mapp',
      {},
      el(
        'div',
        { id: 'map' },
        el('div', { id: 'world' }, sv('svg', { id: 'lines' }), el('div', { id: 'nodes' })),
        el('div', { id: 'sheet' }),
        el(
          'div',
          { id: 'zoom' },
          el('button', { 'aria-label': 'Zoom out', onclick: () => zoom(V.k / 1.25) }, '−'),
          el('button', { id: 'pct', title: 'Fit everything', onclick: () => ((moved = false), fit()) }),
          el('button', { 'aria-label': 'Zoom in', onclick: () => zoom(V.k * 1.25) }, '+'),
        ),
      ),
      el('div', { id: 'gate', hidden: true }),
      el('div', { id: 'tests', hidden: true }),
    );
    const M = $('#map', n);
    M.onwheel = e => {
      e.preventDefault();
      moved = true;
      const r = M.getBoundingClientRect();
      if (e.ctrlKey || Math.abs(e.deltaY) >= 80)
        zoom(V.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.x, e.clientY - r.y);
      else {
        V.x -= e.deltaX;
        V.y -= e.deltaY;
        place();
      }
    };
    M.onpointerdown = e => {
      if (e.target.closest('button,a,input,select,.card,.hit,#sheet>*,form')) return;
      const o = [e.clientX - V.x, e.clientY - V.y];
      drag(z => {
        moved = true;
        V.x = z.clientX - o[0];
        V.y = z.clientY - o[1];
        place();
      });
    };
    let t;
    new ResizeObserver(() => {
      clearTimeout(t);
      t = setTimeout(() => tab === 'map' && draw(), 120);
    }).observe(M);
    return n;
  }
  const drag = (move, end) => {
    const up = e => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      document.body.classList.remove('dragging');
      end?.(e);
    };
    document.body.classList.add('dragging'); // so a page or the terminal can't swallow the pointer
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };
  const place = () => {
    const w = $('#world');
    if (!w) return;
    w.style.transform = `translate(${V.x}px,${V.y}px) scale(${V.k})`;
    w.classList.toggle('far', V.k < 0.62);
    $('#map').style.setProperty('--gx', V.x + 'px');
    $('#map').style.setProperty('--gy', V.y + 'px');
    $('#map').style.setProperty('--g', 24 * V.k * (V.k < 0.5 ? 4 : 1) + 'px');
    $('#pct').textContent = Math.round(V.k * 100) + '%';
  };
  function zoom(k, x, y) {
    const r = $('#map').getBoundingClientRect();
    x ??= r.width / 2;
    y ??= r.height / 2;
    k = Math.max(0.15, Math.min(2.5, k));
    V.x = x - ((x - V.x) * k) / V.k;
    V.y = y - ((y - V.y) * k) / V.k;
    V.k = k;
    moved = true;
    place();
  }
  function fit() {
    const r = $('#map').getBoundingClientRect();
    if (!G || !r.width) return;
    V.k = Math.max(0.2, Math.min(1.1, (r.width - 40) / (G.w + G.pad), (r.height - 60) / G.h));
    V.x = Math.max(16 + (G.pad / 2) * V.k, (r.width - G.w * V.k) / 2);
    V.y = Math.max(24, (r.height - G.h * V.k) / 2);
    place();
  }
  const path = pts => pts.map((a, i) => (i ? 'L' : 'M') + a.join(' ')).join('');
  const words = { planned: 'Planned', building: 'Building', 'needs you': 'Needs you', built: 'Built' };
  const cond = w => `${w.field} ${w.op === 'has' ? 'has' : w.op} ${w.value}`;
  // What the last test did, per block and per wire.
  function trace() {
    const r = P?.guide.run,
      t = { b: {}, w: new Map() };
    for (const s of r?.steps || []) {
      if (!s.held) t.b[s.block] = s;
      if (s.wire) t.w.set(`${s.wire.from}.${s.wire.out}>${s.wire.to}.${s.wire.in}`, s);
    }
    return t;
  }
  let drawing = 0;
  async function draw() {
    if (tab !== 'map' || !$('#map')) return;
    const me = ++drawing,
      m = map(),
      box = $('#map').getBoundingClientRect();
    sheet();
    gate();
    tests();
    if (!m.blocks.length) {
      $('#nodes').replaceChildren();
      $('#lines').replaceChildren();
      G = null;
      return place();
    }
    await script('elk.js');
    const g = await Layout(m, box.width, box.height);
    if (me !== drawing) return;
    G = g;
    const N = $('#nodes'),
      had = new Map([...N.children].map(n => [n.dataset.id, n])),
      T = trace(),
      out = [],
      put = (id, n) => {
        const r = g.at[id],
          o = had.get(id);
        n.dataset.id = id;
        Object.assign(n.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
        if (!o) n.classList.add('new');
        out.push(n);
      };
    for (const s of g.secs) put('s:' + s.id, el('section.area', {}, el('span', {}, s.name)));
    for (const b of m.blocks) {
      const n = card(b, T.b[b.id]),
        o = had.get(b.id)?.querySelector('.pic'),
        c = n.querySelector('.pic');
      if (o && c && o.dataset.v === c.dataset.v && had.get(b.id).dataset.f === b.preview) c.replaceWith(o); // don't reload a page that didn't change
      n.dataset.f = b.preview;
      put(b.id, n);
    }
    const tn = {};
    for (const w of g.tags) {
      const end = (id, pin, side, other) => {
        const [x, y] = g.pin(id, pin, side),
          k = `${x},${y}`,
          used = g.lines.some(l => (side ? l.p.at(-1) : l.p[0]).join() === k), // a tag never sits on a wire
          i = (tn[k] = (tn[k] ?? (used ? 0 : -1)) + 1);
        out.push(
          el(
            'button.tag',
            {
              class: 'tag ' + (side ? 'in' : 'out'),
              style: `left:${x}px;top:${y - i * 20}px`,
              title: 'Jump to the other end',
              onclick: () => center(other),
              'data-w': w.id,
            },
            `${side ? 'from' : 'to'} ${B(other).name}${side && w.when ? `, if ${cond(w.when)}` : ''}`,
          ),
        );
      };
      end(w.from, w.out, 0, w.to);
      end(w.to, w.in, 1, w.from);
    }
    N.replaceChildren(...out);
    const L = $('#lines');
    L.replaceChildren();
    for (const l of [...g.lines, ...g.tags.map(w => ({ w }))]) {
      const s = T.w.get(`${l.w.from}.${l.w.out}>${l.w.to}.${l.w.in}`),
        c = !s ? '' : s.why ? ' bad' : s.held ? ' held' : ' ran';
      if (!l.p) {
        if (c) $$(`.tag[data-w="${l.w.id}"]`, N).forEach(n => (n.className += c));
        continue;
      }
      const d = path(l.p),
        e = l.p.at(-1),
        n = sv('g', { class: 'wire' + c });
      n.append(
        sv('path', { d, class: 'hit' }),
        sv('path', { d, class: 'ln' }),
        sv('path', { d: 'M-8 -4L0 0L-8 4z', class: 'hd', transform: `translate(${e})` }),
      );
      for (const j of l.joins) n.append(sv('circle', { cx: j[0], cy: j[1], r: 3, class: 'hd' }));
      const t = sv('title', {});
      t.textContent = `${B(l.w.from).name} gives ${B(l.w.to).name} ${B(l.w.from).gives.find(q => q.id === l.w.out)?.label}${l.w.when ? `, if ${cond(l.w.when)}` : ''}${s?.got ? `\nLast test: ${json(s.got, 300)}` : ''}`;
      n.append(t);
      n.onclick = ev => wireBox(l.w, ev);
      L.append(n);
      if (l.w.when) {
        N.append(
          el(
            'button.when',
            {
              style: `left:${e[0] - 14}px;top:${e[1]}px`,
              onclick: ev => wireBox(l.w, ev),
            },
            `if ${cond(l.w.when)}`,
          ),
        );
      }
    }
    moved ? place() : fit();
  }
  function card(b, s) {
    const st = draft() ? 'planned' : b.state || 'built',
      live = P.touch?.[b.id],
      line = s?.why
        ? s.why
        : s
          ? json(s.gave && Object.keys(s.gave).length ? Object.values(s.gave)[0] : s.got, 60)
          : st === 'building' && live
            ? `Editing ${live}`
            : b.what;
    const pin = (q, out) =>
      el(
        'div.pin',
        { class: 'pin' + (out ? ' out' : ''), 'data-pin': `${b.id}.${q.id}`, 'data-type': q.type },
        el('i', {
          title: `${q.label}: ${q.type}${q.needs ? `, needs ${q.needs.join(', ')}` : ''}`,
          onpointerdown: out && !draft() ? e => pull(e, b, q) : null,
        }),
        el('span', {}, q.label),
      );
    return el(
      'div.card',
      {
        class: `card ${st.replace(' ', '-')}${s?.why ? ' stopped' : ''}`,
        tabindex: 0,
        role: 'button',
        'aria-label': `${b.name}, ${words[st]}`,
        onclick: e => !e.target.closest('i') && openTab('block', b.id),
        onkeydown: e => e.key === 'Enter' && openTab('block', b.id),
      },
      el('header', {}, el('b', {}, b.name), !draft() && el('span', {}, s?.why ? 'Stopped' : words[st])),
      b.preview && picture(b),
      el('p', { class: s ? 'data' : '', title: line }, line),
      el(
        'div.pins',
        {},
        el(
          'div',
          {},
          b.gets.map(q => pin(q)),
        ),
        el(
          'div',
          {},
          b.gives.map(q => pin(q, 1)),
        ),
      ),
    );
  }
  function center(id) {
    const r = G?.at[id],
      m = $('#map').getBoundingClientRect();
    if (!r) return;
    moved = true;
    V.x = m.width / 2 - (r.x + r.w / 2) * V.k;
    V.y = m.height / 2 - (r.y + r.h / 2) * V.k;
    place();
  }
  const change = fn => {
    const m = structuredClone(P.map);
    fn(m);
    return tried(() => p('map', { map: m }));
  };
  // Drag from a pin that gives to one that gets. Only pins of the same type can join.
  function pull(e, b, q) {
    e.preventDefault();
    e.stopPropagation();
    const r = $('#map').getBoundingClientRect(),
      at = z => [(z.clientX - r.x - V.x) / V.k, (z.clientY - r.y - V.y) / V.k],
      a = G.pin(b.id, q.id, 0),
      l = sv('path', { class: 'pull' });
    $('#lines').append(l);
    $$('.pin:not(.out)').forEach(n =>
      n.classList.add(n.dataset.type === q.type && !n.dataset.pin.startsWith(b.id + '.') ? 'yes' : 'no'),
    );
    drag(
      z => {
        const c = at(z),
          x = (a[0] + c[0]) / 2;
        l.setAttribute('d', path([a, [x, a[1]], [x, c[1]], c]));
      },
      z => {
        l.remove();
        $$('.pin').forEach(n => n.classList.remove('yes', 'no'));
        const t = document.elementFromPoint(z.clientX, z.clientY)?.closest('.pin:not(.out)');
        if (!t) return;
        if (t.dataset.type !== q.type)
          return say(`${q.label} is ${q.type}. That pin takes ${t.dataset.type}, so they can't join.`, true);
        const [to, i] = t.dataset.pin.split('.');
        change(m => m.links.push({ from: b.id, out: q.id, to, in: i, label: q.label }));
      },
    );
  }
  function wireBox(w, e) {
    if (draft()) return;
    $('#menu')?.remove();
    const same = l => l.from === w.from && l.out === w.out && l.to === w.to && l.in === w.in,
      c = { field: '', op: 'is', value: '', ...w.when },
      f = el(
        'form',
        {
          id: 'menu',
          class: 'rule',
          onsubmit: ev => {
            ev.preventDefault();
            const d = Object.fromEntries(new FormData(f));
            f.remove();
            change(m => {
              const l = m.links.find(same);
              d.field ? (l.when = d) : delete l.when;
            });
          },
        },
        el('p', {}, el('b', {}, B(w.from).name), ' to ', el('b', {}, B(w.to).name)),
        el('label', {}, 'Only pass it on if'),
        el(
          'div.row',
          {},
          el('input', { name: 'field', value: c.field, placeholder: 'field', 'aria-label': 'Field' }),
          el(
            'select',
            { name: 'op', 'aria-label': 'Compare' },
            ['is', 'is not', 'over', 'under', 'has'].map(o => el('option', { selected: o === c.op }, o)),
          ),
          el('input', { name: 'value', value: c.value, placeholder: 'value', 'aria-label': 'Value' }),
        ),
        el(
          'div.row',
          {},
          el(
            'button',
            {
              type: 'button',
              onclick: () => (f.remove(), change(m => (m.links = m.links.filter(l => !same(l))))),
            },
            'Remove wire',
          ),
          el('span.sp'),
          el('button.main', {}, 'Save'),
        ),
      );
    document.body.append(f);
    f.style.left = Math.min(e.clientX, innerWidth - 330) + 'px';
    f.style.top = Math.min(e.clientY + 8, innerHeight - 180) + 'px';
    setTimeout(() =>
      addEventListener(
        'pointerdown',
        function off(z) {
          if (f.contains(z.target)) return addEventListener('pointerdown', off, { once: true });
          f.remove();
        },
        { once: true },
      ),
    );
  }

  // ---------------------------------------------------------------- the first three stages, written on the empty sheet
  function sheet() {
    const n = $('#sheet'),
      g = P?.guide,
      b = g?.brief;
    n.hidden = !!map().blocks.length;
    if (n.hidden) return;
    if (!P) return fill(n, el('p.hint', {}, 'Open a folder to start. An empty one is fine.'));
    if (!b) return fill(n, el('p.hint', {}, 'Tell Claude what you want to build.'));
    fill(
      n,
      el(
        'article',
        {},
        el('h1', {}, b.name),
        el('p.lead', {}, b.problem),
        el(
          'div.cols',
          {},
          el(
            'div',
            {},
            el('h2', {}, 'What it has to do'),
            el(
              'ul',
              {},
              b.parts.map(x => el('li', {}, x)),
            ),
          ),
          b.leave_out?.length > 0 &&
            el(
              'div',
              {},
              el('h2', {}, 'Left out for now'),
              el(
                'ul',
                {},
                b.leave_out.map(x => el('li', {}, x)),
              ),
            ),
        ),
        b.similar?.length > 0 && [
          el('h2', {}, 'Similar projects'),
          el(
            'table.sim',
            {},
            b.similar.map(s =>
              el(
                'tr',
                {},
                el('td', {}, el('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.name)),
                el('td', {}, s.borrow),
              ),
            ),
          ),
        ],
        g.ask === 'problem'
          ? el(
              'div.row',
              {},
              el('button.main', { onclick: () => tried(() => p('agree', {})) }, 'That’s the problem'),
              el('button', { onclick: () => prompt_('Not quite. ') }, 'Not quite'),
            )
          : el(
              'p.mu',
              {},
              g.stage === 'similar'
                ? 'Claude is looking for similar projects to learn from.'
                : 'Claude is working out the layout.',
            ),
      ),
    );
  }
  function gate() {
    const n = $('#gate');
    n.hidden = P?.guide.ask !== 'layout' && !P?.leftover;
    if (n.hidden) return;
    if (P.guide.ask !== 'layout')
      return fill(
        n,
        el(
          'div.sp',
          {},
          'An older Blockplan left a .blockplan folder in this project. It isn’t needed any more: your map is kept outside the project now.',
        ),
        el('button.main', { onclick: () => shareMap(false) }, 'Remove it'),
      );
    const d = draft();
    fill(
      n,
      el(
        'div.sp',
        {},
        el('b', {}, 'Proposed layout. '),
        `${d.blocks.length} blocks in ${d.groups.length} sections. Nothing is built until you approve it.`,
      ),
      el('button', { onclick: () => prompt_('Change the layout: ') }, 'Ask for changes'),
      el('button.main', { onclick: () => tried(() => p('agree', {})) }, 'Approve and build'),
    );
  }
  // Puts words in Claude's prompt for you to finish.
  const prompt_ = t => tried(() => p('term', { type: t })).then(() => T?.focus());

  // ---------------------------------------------------------------- tests
  function tests() {
    const n = $('#tests'),
      l = (!draft() && P?.map.tests) || [];
    n.hidden = !l.length;
    if (n.hidden) return;
    if (!l.some(t => t.id === test)) test = l[0].id;
    const t = l.find(x => x.id === test),
      r = P.guide.run?.test === test ? P.guide.run : null,
      need = P.guide.allow || [],
      go = allow => tried(() => p('test', { id: test, allow }));
    const res = !r
      ? ''
      : !r.done
        ? 'Running'
        : r.ok
          ? 'Passed'
          : r.stopped
            ? `Stopped at ${B(r.stopped.block)?.name}`
            : 'Wrong result';
    fill(
      n,
      el(
        'div.tbar',
        {},
        el('b', {}, 'Tests'),
        el(
          'select',
          { 'aria-label': 'Test', onchange: e => ((test = e.target.value), tests()) },
          l.map(x => el('option', { value: x.id, selected: x.id === test }, x.name)),
        ),
        el('button.main', { disabled: !!r && !r.done, onclick: () => go() }, 'Run'),
        el('span', { class: 'res ' + (r?.done ? (r.ok ? 'ok' : 'bad') : ''), role: 'status' }, res),
        r?.done &&
          !r.ok &&
          el(
            'button',
            { onclick: () => prompt_('Read the test log and find out why it failed. ') },
            'Ask Claude why',
          ),
      ),
      need.length > 0 &&
        el(
          'div.allow',
          {},
          el(
            'div.sp',
            {},
            'This test starts these commands on your computer:',
            el('pre', {}, need.join('\n')),
          ),
          el('button.main', { onclick: () => go(true) }, 'Allow and run'),
        ),
      el(
        'div.tlog',
        {},
        el(
          'table',
          {},
          el(
            'thead',
            {},
            el(
              'tr',
              {},
              ['', 'Block', 'Got', 'Gave', 'Time'].map(h => el('th', {}, h)),
            ),
          ),
          el(
            'tbody',
            {},
            r
              ? r.steps.map(s =>
                  el(
                    'tr',
                    { class: s.why ? 'bad' : '', onclick: () => center(s.block) },
                    el('td', {}, s.n),
                    el('td', {}, el('b', {}, B(s.block)?.name), s.standin && el('small', {}, ' stand-in')),
                    el('td', { title: json(s.got, 4000) }, s.start ? 'Test data goes in' : json(s.got)),
                    el(
                      'td',
                      { title: json(s.gave, 4000) },
                      s.why
                        ? el('span', {}, s.why)
                        : s.held
                          ? `Held: ${cond(s.wire.when)} isn't true`
                          : s.gave
                            ? json(s.gave)
                            : '',
                    ),
                    el('td', {}, s.ms != null ? `${s.ms} ms` : ''),
                  ),
                )
              : el(
                  'tr',
                  {},
                  el('td', {}),
                  el('td', {}, el('b', {}, B(t.at.split('.')[0])?.name)),
                  el('td', { colSpan: 3 }, `Starts with ${json(t.data)}`),
                ),
            (r?.done ? r.checks : t.expect).map(c =>
              el(
                'tr',
                { class: 'chk' + (r?.done && !c.ok ? ' bad' : '') },
                el('td', {}, r?.done ? (c.ok ? '✓' : '✗') : ''),
                el('td', {}, el('b', {}, B(c.at.split('.')[0])?.name)),
                el(
                  'td',
                  { colSpan: 3 },
                  `Should have ${json(c.has)}${r?.done && !c.ok ? (c.seen ? `, but had ${json(c.seen)}` : ', but nothing got there') : ''}`,
                ),
              ),
            ),
          ),
        ),
      ),
    );
    if (r && !r.done) $('.tlog', n).scrollTop = 1e6;
  }

  // ---------------------------------------------------------------- one block
  function blockPage(n, id) {
    const b = B(id);
    if (!b) return fill(n, el('p.hint', {}, 'This block is no longer on the map.'));
    const s = trace().b[id],
      keepPic = $('.stage>.pic', n),
      links = (side, q) =>
        map()
          .links.filter(l => (side ? l.to === id && l.in === q.id : l.from === id && l.out === q.id))
          .map(l => (side ? l.from : l.to)),
      io = (t, l, side) =>
        l.length > 0 && [
          el('h2', {}, t),
          l.map(q => {
            const d = side ? (s?.pin === q.id ? s.got : undefined) : s?.gave?.[q.id];
            return el(
              'div.io',
              {},
              el('div', {}, el('b', {}, q.label), el('small', {}, q.type)),
              el(
                'div.mu',
                {},
                links(side, q).map((x, i) => [
                  i ? ', ' : side ? 'from ' : 'to ',
                  el('button.link', { onclick: () => openTab('block', x) }, B(x)?.name),
                ]),
              ),
              d !== undefined && el('pre', {}, JSON.stringify(d, null, 1)),
            );
          }),
        ];
    const pic =
        b.preview &&
        (keepPic?.dataset.v === ver(id) && n.dataset.f === b.preview ? keepPic : picture(b, true)),
      y = $('.info', n)?.scrollTop || 0;
    n.dataset.f = b.preview;
    fill(
      n,
      el(
        'div.stage',
        {},
        pic || el('p.hint', {}, 'No picture yet. Claude adds one once there is something to see.'),
      ),
      el(
        'div.info',
        {},
        el('h1', {}, b.name),
        el('p', {}, b.what),
        el('p.mu', {}, words[b.state || 'built'], P.touch?.[id] ? `, last edited ${P.touch[id]}` : ''),
        el(
          'div.row',
          {},
          el('button', { onclick: () => prompt_(`About the ${b.name} block: `) }, 'Tell Claude'),
          b.preview &&
            el(
              'button',
              {
                onclick: () =>
                  openPage(/^http:/.test(b.preview) ? b.preview : rawUrl(b.preview, ver(id)), b.preview),
              },
              'Open in browser',
            ),
        ),
        s?.why && [el('h2', {}, 'Last test'), el('p.badt', {}, `Stopped here: ${s.why}`)],
        io('Gets', b.gets, 1),
        io('Gives', b.gives, 0),
        b.run && [
          el('h2', {}, 'In a test'),
          el('pre', {}, b.run.cmd || b.run.url || `Stand-in, always gives ${json(b.run.give)}`),
        ],
        el('h2', {}, 'Files'),
        el('div.files', { 'data-files': id }),
        b.log?.length > 0 && [
          el('h2', {}, 'Change log'),
          el(
            'table.log',
            {},
            [...b.log].reverse().map(l =>
              el(
                'tr',
                {},
                el(
                  'td',
                  {},
                  new Date(l.at).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  }),
                ),
                el('td', {}, l.text),
              ),
            ),
          ),
        ],
      ),
    );
    $('.info', n).scrollTop = y;
    p('files').then(
      ({ files }) => {
        const l = files.filter(f => b.files.some(o => (o.endsWith('/') ? f.startsWith(o) : f === o)));
        $('.files', n)?.replaceChildren(
          ...(l.length
            ? l.slice(0, 80).map(f => el('button.link', { onclick: () => openTab('file', f) }, f))
            : [el('span.mu', {}, `None yet. It owns ${b.files.join(', ')}`)]),
        );
      },
      () => {},
    );
  }

  // ---------------------------------------------------------------- one file
  async function filePage(n, o) {
    await tried(async () => {
      await script('editor.js');
      const f = await p(`file?path=${encodeURIComponent(o.key)}`);
      o.time = f.time;
      const mark = d => {
        if (o.dirty === d) return;
        o.dirty = d;
        bar();
      };
      o.v = CM.make(
        n,
        o.key,
        f.text,
        () => mark(true),
        () =>
          tried(async () => {
            o.time = (await p('file', { path: o.key, text: o.v.state.doc.toString(), time: o.time })).time;
            mark(false);
          }),
        document.documentElement.dataset.theme === 'dark',
      );
    });
  }
  // Claude edited a file you have open: show it, unless you have changes of your own.
  const freshFiles = () =>
    open
      .filter(o => o.kind === 'file' && o.v && !o.dirty)
      .forEach(async o => {
        const f = await p(`file?path=${encodeURIComponent(o.key)}`).catch(() => null);
        if (!f || f.time === o.time || o.dirty) return;
        o.time = f.time;
        CM.set(o.v, f.text);
        o.dirty = false;
        bar();
      });

  // ---------------------------------------------------------------- the browser
  const inApp = () => !!window.desktop?.browser;
  function browserPage() {
    const v = el(inApp() ? 'webview' : 'iframe', {
        id: 'web',
        ...(inApp() ? { partition: 'persist:pages', allowpopups: false } : { title: 'Page' }),
      }),
      addr = el('input', {
        id: 'addr',
        placeholder: 'localhost:3000 or any address',
        'aria-label': 'Address',
        spellcheck: 'false',
      }),
      wide = w => {
        page.w = w;
        n.style.setProperty('--w', w ? w + 'px' : '100%');
        $$('.wid button', n).forEach(x => x.setAttribute('aria-pressed', +x.dataset.w === w));
      };
    const n = el(
      'div.web',
      {},
      el(
        'form.wbar',
        {
          onsubmit: e => {
            e.preventDefault();
            let u = addr.value.trim();
            if (!u) return;
            if (!/^[a-z]+:/i.test(u))
              u =
                (/^(localhost|127\.|\d+$)/.test(u) ? 'http://' : 'https://') +
                (/^\d+$/.test(u) ? 'localhost:' + u : u);
            openPage(u);
          },
        },
        el(
          'button',
          { type: 'button', 'aria-label': 'Back', onclick: () => (inApp() ? v.goBack() : 0) },
          '←',
        ),
        el(
          'button',
          { type: 'button', 'aria-label': 'Reload', onclick: () => (inApp() ? v.reload() : (v.src = v.src)) },
          '↻',
        ),
        addr,
        el(
          'div.wid',
          { role: 'group', 'aria-label': 'Page width' },
          [
            ['Full', 0],
            ['Tablet', 768],
            ['Phone', 390],
          ].map(([t, w]) =>
            el(
              'button',
              { type: 'button', 'data-w': w, 'aria-pressed': w === page.w, onclick: () => wide(w) },
              t,
            ),
          ),
        ),
        inApp() &&
          el(
            'button',
            {
              type: 'button',
              title: 'Puts a picture of this page in Claude’s prompt',
              onclick: () =>
                tried(async () => {
                  const f = await window.desktop.shot(v.getWebContentsId());
                  await prompt_(`Look at this page (${addr.value}): ${f} `);
                }),
            },
            'Show Claude',
          ),
      ),
      el(
        'div.wview',
        {},
        v,
        el('p.hint', {}, 'Pages Claude builds open here. You can also type an address.'),
      ),
    );
    if (inApp()) {
      const upd = () => {
        const u = v.getURL();
        if (u && u !== 'about:blank') addr.value = page.name && u === page.url ? page.name : u;
      };
      v.addEventListener('did-navigate', upd);
      v.addEventListener('did-navigate-in-page', upd);
      v.addEventListener(
        'did-fail-load',
        e =>
          e.isMainFrame &&
          e.errorCode !== -3 &&
          say(`${addr.value} didn’t open: ${e.errorDescription}`, true),
      );
    }
    return n;
  }
  function openPage(url, name) {
    if (!/^https?:/.test(url)) url = new URL(url, location.href).href;
    page.url = url;
    page.name = name || '';
    go('browser');
    $('.wview').classList.add('has');
    $('#web').src = url;
    $('#addr').value = name || url;
  }

  // ---------------------------------------------------------------- the terminal
  let T,
    F,
    chain = Promise.resolve();
  const typed = d => (chain = chain.then(() => p('term', { d })).catch(() => {})); // in order, one after another
  function terminal() {
    if (T) return;
    T = new XT.Terminal({
      fontFamily: '"IBM Plex Mono", Consolas, monospace',
      fontSize: keep.get('font', 13),
      lineHeight: 1.25,
      scrollback: 8000,
      cursorBlink: !calm.matches,
      allowProposedApi: true,
      theme: {
        background: '#161616',
        foreground: '#e4e4e4',
        cursor: '#e4e4e4',
        selectionBackground: '#4a4a4a',
        black: '#262626',
        brightBlack: '#7d7d7d',
        red: '#ff7a70',
        green: '#6cc070',
        yellow: '#dcb35c',
        blue: '#7fa8e8',
        magenta: '#c795d6',
        cyan: '#6bbcc4',
        white: '#d0d0d0',
        brightWhite: '#ffffff',
      },
    });
    F = new XT.FitAddon();
    T.loadAddon(F);
    T.loadAddon(
      new XT.WebLinksAddon((_e, u) =>
        /^http:\/\/(localhost|127\.0\.0\.1)/.test(u) ? openPage(u) : window.open(u, '_blank', 'noopener'),
      ),
    );
    T.open($('#term'));
    T.onData(typed);
    T.attachCustomKeyEventHandler(e => {
      // Ctrl+C copies when something is selected, and still interrupts when nothing is.
      if (e.type === 'keydown' && e.ctrlKey && e.key.toLowerCase() === 'c' && T.hasSelection()) {
        navigator.clipboard.writeText(T.getSelection());
        T.clearSelection();
        return false;
      }
      return !(e.ctrlKey && e.key.toLowerCase() === 'v'); // let the page paste
    });
    let t, was;
    new ResizeObserver(() => {
      clearTimeout(t);
      t = setTimeout(() => {
        if (!$('#term').clientWidth) return;
        F.fit();
        if (P && was !== T.cols + 'x' + T.rows) p('term', { size: [T.cols, T.rows] }).catch(() => {});
        was = T.cols + 'x' + T.rows;
      }, 60);
    }).observe($('#term'));
  }
  async function startLead(fresh) {
    terminal();
    F.fit();
    if (!fresh) {
      const s = await p('term');
      if (s.on) {
        T.reset();
        T.write(s.d);
        return p('term', { size: [T.cols, T.rows] });
      }
    }
    T.reset();
    await tried(() => p('term', { start: true, cols: T.cols, rows: T.rows, fresh }));
    T.focus();
  }
  function lead() {
    const g = P?.guide;
    $('#ltitle').textContent = g?.on ? 'Claude Code' : 'Terminal';
    $('#lstate').textContent = g?.on ? (g.busy ? 'Working' : g.ask ? 'Waiting for you' : '') : '';
    $('#again').hidden = !P || !g.found;
    $('#again').textContent = g?.on ? 'New session' : 'Start Claude Code';
    const n = $('#nolead');
    n.hidden = !!P && g.found;
    if (n.hidden) return;
    fill(
      n,
      ...(P
        ? [
            el(
              'p',
              {},
              'Claude Code isn’t installed on this computer, or Blockplan can’t find it. Install it, sign in, then restart Blockplan.',
            ),
          ]
        : [
            el('p', {}, 'Claude Code runs here, in your project’s folder.'),
            el('button.main', { onclick: pickFolder }, 'Open a folder'),
            recents.length > 0 &&
              el(
                'div.rec',
                {},
                recents.map(r =>
                  el('button.link', { onclick: () => openProject(r.root), title: r.root }, r.name),
                ),
              ),
          ].filter(Boolean)),
    );
  }

  // ---------------------------------------------------------------- projects
  let recents = [];
  const shareMap = on =>
    tried(async () => {
      if (
        on &&
        !confirm(
          'Save the map in this project, as .blockplan/map.json? Do this if others should get it with the project.',
        )
      )
        return;
      await p('share', { on });
      await refresh();
      say(
        on ? 'The map is now part of this project.' : 'Removed. Blockplan keeps the map in its own folder.',
      );
    });
  async function pickFolder() {
    const f = window.desktop ? await window.desktop.pick() : prompt('Folder');
    if (f) openProject(f);
  }
  async function openProject(root) {
    await tried(async () => {
      if (open.some(o => o.dirty) && !confirm('Close files with unsaved changes?')) return;
      P = await api('open', { root });
      P.touch = {};
      keep.set('last', P.root);
      open = [];
      tab = 'map';
      moved = false;
      test = null;
      page = { url: '', name: '', w: 0 };
      $('#pages').replaceChildren();
      all();
      if (P.guide.found) await startLead();
      recents = (await api('state')).recents;
    });
  }
  function all() {
    bar();
    lead();
    show();
  }
  let soon;
  const later = () => {
    clearTimeout(soon);
    soon = setTimeout(all, 40);
  };
  function heard(e) {
    if (!P || e.pid !== P.id) return;
    if (e.type === 'term') {
      T?.write(e.d);
      if (e.end !== undefined) T?.write(`\x1b[90mClaude Code closed.\x1b[0m\r\n`);
      return;
    }
    if (e.type === 'page') return openPage(e.url, e.name);
    if (e.type === 'run') {
      P.guide.run = e.run;
      return later();
    }
    if (e.type === 'touch') {
      P.touch[e.block] = e.file;
      freshFiles();
      return later();
    }
    if (e.type === 'guide') P.guide = e.guide;
    if (e.type === 'map') return refresh();
    if (e.type === 'blocks') {
      P.blocks = e.blocks;
      freshFiles();
    }
    later();
  }
  // The map can change several times in one step, so ask for the finished one.
  const refresh = async () => {
    const s = await api('open', { root: P.root }).catch(() => null);
    if (s && s.id === P.id) {
      Object.assign(P, s);
      later();
    }
  };

  // ---------------------------------------------------------------- the window
  const theme = t => {
      document.documentElement.dataset.theme = t;
      keep.set('theme', t);
    },
    dock = d => {
      document.body.dataset.dock = d;
      keep.set('dock', d);
      if (tab === 'map') draw();
    },
    font = d => {
      T.options.fontSize = Math.max(10, Math.min(22, d));
      keep.set('font', T.options.fontSize);
      F.fit();
      p('term', { size: [T.cols, T.rows] }).catch(() => {});
    };
  $('#proj').onclick = e =>
    menu(e.currentTarget, [
      ['Open a folder', pickFolder],
      P && window.desktop && ['Show in file manager', () => window.desktop.open(P.id, 'folder')],
      P &&
        !P.drawn && [
          P.mapHere ? 'Take the map out of this project' : 'Save the map with this project',
          () => shareMap(!P.mapHere),
        ],
      recents.length && ['Recent'],
      ...recents.filter(r => r.root !== P?.root).map(r => [r.name, () => openProject(r.root), null, r.root]),
    ]);
  $('#view').onclick = e => {
    const d = document.body.dataset.dock,
      t = document.documentElement.dataset.theme;
    menu(e.currentTarget, [
      ['Terminal'],
      ['On the right', () => dock('right'), d === 'right'],
      ['At the bottom', () => dock('bottom'), d === 'bottom'],
      ['Whole window', () => dock('full'), d === 'full'],
      T && ['Bigger text', () => font(T.options.fontSize + 1)],
      T && ['Smaller text', () => font(T.options.fontSize - 1)],
      ['Colors'],
      ['Light', () => theme('light'), t === 'light'],
      ['Dark', () => theme('dark'), t === 'dark'],
    ]);
  };
  $('#again').onclick = () => {
    if (
      P.guide.on &&
      !confirm(
        'Start a new session? Claude forgets this conversation, but keeps the map and the stage you are in.',
      )
    )
      return;
    startLead(true);
  };
  $('#grip').onpointerdown = e => {
    e.preventDefault();
    const m = $('main').getBoundingClientRect(),
      s = document.documentElement.style;
    drag(
      z =>
        document.body.dataset.dock === 'bottom'
          ? s.setProperty('--th', Math.max(140, Math.min(m.height - 160, m.bottom - z.clientY)) + 'px')
          : s.setProperty('--tw', Math.max(320, Math.min(m.width - 320, m.right - z.clientX)) + 'px'),
      () => keep.set('size', [s.getPropertyValue('--tw'), s.getPropertyValue('--th')]),
    );
  };
  addEventListener('keydown', e => e.key === 'Escape' && $('#menu')?.remove());
  addEventListener('beforeunload', e => open.some(o => o.dirty) && e.preventDefault());
  theme(keep.get('theme', 'light'));
  dock(keep.get('dock', 'right'));
  const [tw, th] = keep.get('size', []);
  if (tw) document.documentElement.style.setProperty('--tw', tw);
  if (th) document.documentElement.style.setProperty('--th', th);
  listen(heard);
  (async () => {
    all();
    window.desktop?.usable();
    ({ recents } = await api('state'));
    lead();
    const last = keep.get('last');
    if (last && recents.some(r => r.root === last)) await openProject(last);
  })().catch(e => say(e.message, true));
})();
