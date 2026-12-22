// Browser-only stand-in for the engine, used by the shareable demo. The app itself never loads this.
(() => {
  const D = window.BLOCKPLAN_DATA,
    wait = ms => new Promise(r => setTimeout(r, ms)),
    bytes = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));
  let cur,
    say = () => {};
  for (const p of Object.values(D)) {
    p.over = {};
    p.ver = {};
    p.S = {};
    for (const b of p.map.blocks)
      p.S[b.id] = {
        status: 'idle',
        activity: '',
        chat: [],
        changed: [],
        check: null,
        where: 'main',
        ver: '0',
      };
  }
  const look = (w, f) => cur.over[w]?.[f] ?? cur.files[f],
    bump = id => {
      cur.S[id].ver = String(Math.random());
    },
    out = p => say({ pid: p.id, type: 'blocks', blocks: structuredClone(p.S) });
  const mime = f => (f.endsWith('.svg') ? 'image/svg+xml' : 'text/plain'),
    at = Date.now();
  const plant = D.plant,
    S = plant.S;
  plant.over.home = {
    'app/home/index.html': plant.files['app/home/index.html'].replace(
      'My plants</h1><p class="m">1 needs water',
      'Water the basil</h1><p class="m">Your other 2 plants are fine',
    ),
  };
  Object.assign(S.home, {
    status: 'review',
    where: 'home',
    ver: 'a',
    task: 'Put the plant that needs water in the title.',
    changed: [{ path: 'app/home/index.html', status: 'M' }],
    chat: [
      { who: 'you', text: 'Put the plant that needs water in the title.', at },
      { who: 'step', text: 'Editing index.html', at },
      {
        who: 'agent',
        text: 'The title now names the plant that needs water. Should it list every dry plant when there is more than one?',
        at,
      },
    ],
  });
  plant.files['hardware/case/model.stl'] = 'b64:' + plant.steps[0];
  Object.assign(S.battery, {
    status: 'asking',
    since: at,
    activity: 'Has a question for you',
    task: 'Make one charge last 6 months or more.',
    asks: [
      {
        key: 'q',
        kind: 'question',
        questions: [
          {
            question: 'How often should it check the soil?',
            multi: false,
            options: [
              { label: 'Every 30 minutes', description: 'About 14 months on a charge' },
              {
                label: 'Every 2 hours',
                description: 'Longer battery life, but alerts can arrive 2 hours late',
              },
            ],
          },
        ],
      },
    ],
    chat: [
      { who: 'you', text: 'Make one charge last 6 months or more.', at },
      {
        who: 'agent',
        text: 'The board now sleeps between readings, so it already lasts longer than 6 months. One choice is yours.',
        at,
      },
    ],
  });
  const build = async () => {
    const s = S.case;
    Object.assign(s, {
      status: 'working',
      since: Date.now(),
      where: 'case',
      task: 'Add a stake for the soil, then vents.',
      activity: 'Reading model.py',
      chat: [{ who: 'you', text: 'Add a stake for the soil, then vents.', at }],
    });
    out(plant);
    await wait(4000);
    for (const [i, t] of [
      [1, 'Adding the stake'],
      [2, 'Cutting the vents'],
    ]) {
      if (s.status !== 'working') return;
      s.activity = t;
      s.chat.push({ who: 'step', text: 'Editing model.py', at });
      out(plant);
      await wait(3500);
      if (s.status !== 'working') return;
      plant.over.case = { 'hardware/case/model.stl': 'b64:' + plant.steps[i] };
      s.changed = [{ path: 'hardware/case/model.stl', status: 'M' }];
      s.ver = 'c' + i;
      out(plant);
      await wait(4000);
    }
    if (s.status !== 'working') return;
    s.status = 'review';
    s.chat.push({ who: 'agent', text: 'I added a 55 mm stake, three vents and a hole for the light.', at });
    out(plant);
  };
  window.BLOCKPLAN_DEMO = {
    first: 'plant',
    ready: () => build(),
    async listen(cb) {
      say = cb;
    },
    url: (w, f) => {
      const v = look(w, f);
      return `data:${mime(f)};base64,` + btoa(unescape(encodeURIComponent(v)));
    },
    frame(n, w, f, v, mark) {
      n.srcdoc = look(w, f) + (mark ? `<script>${window.BLOCKPLAN_MARK}<\/script>` : '');
    },
    async get(w, f) {
      const v = look(w, f);
      if (v === undefined) throw new Error('missing');
      return new Response(v.startsWith('b64:') ? bytes(v.slice(4)) : v);
    },
    async call(p, body) {
      if (p === 'state')
        return {
          recents: Object.values(D).map(x => ({ root: x.id, name: x.map.name, note: x.note })),
          claude: true,
        };
      if (p === 'open') {
        cur = D[body.root];
        return {
          id: cur.id,
          name: cur.map.name,
          root: cur.id,
          map: structuredClone(cur.map),
          drawn: false,
          git: { ok: true },
          blocks: structuredClone(cur.S),
        };
      }
      const [, , what, id, act] = p.split('?')[0].split('/'),
        me = cur,
        s = me.S[id];
      if (what === 'propose')
        throw new Error('This is the demo, so no map is drawn. In the app, Claude reads your project first.');
      if (what === 'files') return { files: Object.keys(cur.files).sort() };
      if (what === 'file') {
            'This is the demo, so no map is drawn. In the app, Claude reads your project first.',
          );
        if (body) {
          (body.where !== 'main' ? (cur.over[body.where] ||= {}) : cur.files)[body.path] = body.text;
          for (const b of cur.map.blocks) if (b.preview === body.path) bump(b.id);
          out(cur);
          return { time: 0 };
        }
        const q = new URLSearchParams(p.split('?')[1]),
          v = look(q.get('where'), q.get('path'));
        if (v === undefined || v.startsWith('b64:')) throw new Error('That is not a text file.');
        return { text: v, time: 0 };
      }
      if (what === 'map') {
        cur.map = structuredClone(body.map);
        for (const b of cur.map.blocks)
          cur.S[b.id] ||= {
            status: 'idle',
            activity: '',
            chat: [],
            changed: [],
            check: null,
            where: 'main',
            ver: '0',
          };
        out(cur);
        return {};
      }
      if (act === 'changes') {
        let diff = '';
        for (const c of s.changed) {
          const a = String(cur.files[c.path] ?? '').split('\n'),
            b = String(look(id, c.path)).split('\n');
          diff += `+++ b/${c.path}\n`;
          if (b[0].startsWith('b64:')) {
            diff += ' 3D file changed. See it in Workspace.\n';
            continue;
          }
          b.forEach((l, i) => {
            if (l !== a[i]) diff += `-${a[i] ?? ''}\n+${l}\n`;
          });
        }
        return { files: s.changed, diff };
      }
      if (what === 'ui') return {};
      if (what === 'grep') {
        const q = new URLSearchParams(p.split('?')[1]).get('q').toLowerCase(),
          hits = [];
        for (const [f, v] of Object.entries(cur.files))
          if (!v.startsWith('b64:'))
            v.split('\n').forEach(
              (l, i) =>
                l.toLowerCase().includes(q) &&
                hits.length < 30 &&
                hits.push({ f, n: i + 1, text: l.trim().slice(0, 140) }),
            );
        return { hits };
      }
      if (act === 'answer') {
        s.asks = [];
        s.status = 'replied';
        s.activity = '';
        if (body.ok)
          s.chat.push({ who: 'you', text: Object.values(body.answers || {}).join('\n'), at: Date.now() });
        s.chat.push({
          who: 'note',
          text: 'This is the demo, so it stops here. In the app, the agent carries on with your answer.',
          at: Date.now(),
        });
        out(cur);
        return {};
      }
      if (act === 'undo') {
        const n = s.chat.find(c => c.undo === body.sha);
        Object.assign(cur.files, n.back);
        delete n.undo;
        s.chat.push({ who: 'note', text: 'You undid that approval.', at: Date.now() });
        bump(id);
        out(cur);
        return {};
      }
      if (act === 'send') {
        s.chat.push(
          {
            who: 'you',
            text: body.text,
            marks: (body.notes || []).map((n, i) => `[${i + 1}] ${n}`).join('\n'),
            at: Date.now(),
          },
          {
            who: 'note',
            text: 'This is the demo, so no agent ran. In the app, your message goes to a Claude Code agent working on your real files.',
            at: Date.now(),
          },
        );
        out(cur);
        return {};
      }
      if (act === 'approve') {
        const back = Object.fromEntries(Object.keys(cur.over[id]).map(k => [k, cur.files[k]]));
        Object.assign(cur.files, cur.over[id]);
        delete cur.over[id];
        Object.assign(s, { status: 'idle', changed: [], where: 'main' });
        s.chat.push({
          who: 'note',
          text: 'You approved this.',
          at: Date.now(),
          undo: String(Math.random()),
          back,
        });
        bump(id);
        out(cur);
        return {};
      }
      if (act === 'discard') {
        delete cur.over[id];
        Object.assign(s, { status: 'idle', changed: [], where: 'main' });
        bump(id);
        out(cur);
        return {};
      }
      if (act === 'stop') {
        s.status = s.changed.length ? 'review' : 'stopped';
        out(cur);
        return {};
      }
      if (act === 'check') {
        s.check = { running: true };
        out(cur);
        await wait(900);
        s.check = { ok: true, text: 'Ran 4 tests in 0.000s\n\nOK', at: Date.now() };
        out(me);
        return {};
      }
      return {};
    },
  };
})();
