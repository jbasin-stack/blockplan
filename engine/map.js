'use strict';
const { fail, slug } = require('./util');

// A map can come from anyone's project, so every field is checked and every path has to stay inside.
function cleanMap(m) {
  if (!m || !Array.isArray(m.groups) || !Array.isArray(m.blocks))
    throw fail('That file is not a Blockplan map.');
  const str = (v, n = 200) => String(v ?? '').slice(0, n),
    num = v => (Number.isFinite(+v) ? Math.round(+v) : 0),
    id = v => slug(v);
  const rel = v => {
    const s = str(v, 400).replace(/\\/g, '/').replace(/^\.\//, '');
    if (/^([a-z]:|\/)/i.test(s) || s.split('/').includes('..'))
      throw fail(`The map points outside the project: ${s}`);
    return s;
  };
  const G = new Set(),
    B = new Set(),
    out = { version: 1, name: str(m.name, 80), goal: str(m.goal, 400) };
  out.groups = m.groups.slice(0, 60).map(g => {
    const i = id(g.id || g.name);
    if (G.has(i)) throw fail(`Two groups are called ${i}.`);
    G.add(i);
    return {
      id: i,
      name: str(g.name, 60) || i,
      x: num(g.x),
      y: num(g.y),
      cols: Math.min(6, Math.max(1, num(g.cols) || 3)),
    };
  });
  out.blocks = m.blocks.slice(0, 400).map(b => {
    const i = id(b.id || b.name);
    if (B.has(i)) throw fail(`Two blocks are called ${i}.`);
    B.add(i);
    if (!G.has(id(b.group))) throw fail(`Block ${i} is in a group that doesn't exist.`);
    const url = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(b.preview || '');
    return {
      id: i,
      name: str(b.name, 60) || i,
      what: str(b.what, 400),
      group: id(b.group),
      kind: ['web', 'phone', 'cad', 'image', 'code', 'doc', 'table'].includes(b.kind) ? b.kind : 'code',
      preview: url ? str(b.preview, 400) : rel(b.preview || ''),
      files: (Array.isArray(b.files) ? b.files : []).slice(0, 60).map(rel).filter(Boolean),
      check: str(b.check, 400),
    };
  });
  out.links = (Array.isArray(m.links) ? m.links : [])
    .slice(0, 800)
    .map(l => ({ from: id(l.from), to: id(l.to), label: str(l.label, 80) }))
    .filter(l => B.has(l.from) && B.has(l.to) && l.from !== l.to);
  return out;
}
const owns = (b, f) =>
  b.files.some(p => (p.endsWith('/') ? f.startsWith(p) : f === p || f.startsWith(p + '/'))) ||
  f === b.preview;

// First map for a folder that has none: top folders become groups, their folders become blocks.
function drawMap(name, files) {
  const all = files.filter(f => !f.startsWith('.')),
    groups = [],
    blocks = [],
    used = new Set();
  const best = fs => {
    const by = re => fs.filter(f => re.test(f)).sort((a, b) => a.split('/').length - b.split('/').length)[0];
    let p;
    if ((p = by(/(^|\/)index\.html$/i))) return ['web', p];
    if ((p = by(/\.stl$/i))) return ['cad', p];
    if ((p = by(/\.(svg|png|jpe?g|webp)$/i))) return ['image', p];
    if ((p = by(/\.(py|ts|tsx|js|jsx|rs|c|cpp|h|go|sh|ino|v|sv|il|ps1)$/i))) return ['code', p];
    if ((p = by(/\.csv$/i))) return ['table', p];
    if ((p = by(/\.(md|txt)$/i))) return ['doc', p];
    return ['code', fs[0] || ''];
  };
  const nice = s => {
    s = s
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim();
    return s[0].toUpperCase() + s.slice(1);
  };
  const add = (g, title, list, owned) => {
    let i = slug(title),
      n = 2;
    while (used.has(i)) i = slug(title) + '-' + n++;
    used.add(i);
    const [kind, preview] = best(list);
    blocks.push({
      id: i,
      name: nice(title),
      what: `${list.length} file${list.length > 1 ? 's' : ''} in ${owned[0]}`,
      group: g,
      kind,
      preview,
      files: owned,
    });
  };
  const top = {};
  for (const f of all) {
    const s = f.split('/');
    (top[s.length > 1 ? s[0] : ''] ||= []).push(f);
  }
  for (const [d, list] of Object.entries(top)
    .filter(([d]) => d)
    .slice(0, 24)) {
    const g = 'g-' + slug(d),
      subs = {};
    for (const f of list) {
      const s = f.split('/');
      (subs[s.length > 2 ? s[1] : ''] ||= []).push(f);
    }
    groups.push({ id: g, name: nice(d) });
    const ks = Object.keys(subs).filter(Boolean);
    if (subs[''])
      add(g, ks.length ? d + ' files' : d, subs[''], ks.length ? subs[''].slice(0, 60) : [d + '/']);
    for (const s of ks.slice(0, 11)) add(g, s, subs[s], [`${d}/${s}/`]);
  }
  if (top['']) {
    groups.unshift({ id: 'g-project', name: 'Project' });
    add('g-project', 'Top level', top[''], top[''].slice(0, 60));
  }
  if (!groups.length) groups.push({ id: 'g-project', name: 'Project' });
  return cleanMap({
    name: name,
    groups: groups.map(g => ({ ...g, cols: 3, x: 0, y: 0 })),
    blocks,
    links: [],
  });
}

module.exports = { cleanMap, drawMap, owns };
