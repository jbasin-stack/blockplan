'use strict';
// The local server between the window and the projects. It listens on this computer only, and every
// request needs the key made at launch.
const http = require('http'),
  fs = require('fs'),
  fsp = fs.promises,
  path = require('path'),
  os = require('os'),
  crypto = require('crypto');
const { real, fail, inside, writeAtomic } = require('./util');
const { findClaude } = require('./claude');
const { LeadProject } = require('./lead');
const UI = path.join(__dirname, '..', 'ui'),
  EXAMPLE = path.join(__dirname, '..', 'examples', 'plant-monitor');
const TYPES = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  json: 'application/json',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  woff2: 'font/woff2',
  stl: 'model/stl',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
};

function start({ data, claude, port = 0, onNeed, look } = {}) {
  const eng = {
    data: data || path.join(os.homedir(), '.blockplan'),
    claude: claude || process.env.BLOCKPLAN_CLAUDE,
    projects: new Map(),
    clients: new Set(),
    secret: crypto.randomBytes(32),
    look,
    origin: () => `http://127.0.0.1:${server.address().port}`,
    need: (p, b, text) => onNeed?.({ pid: p.id, project: p.map.name, block: b.id, name: b.name, text }),
  };
  const token = crypto.randomBytes(24).toString('hex'),
    recentFile = path.join(eng.data, 'recent.json');
  fs.mkdirSync(eng.data, { recursive: true });
  let recents = [];
  try {
    recents = JSON.parse(fs.readFileSync(recentFile, 'utf8'));
  } catch {}
  eng.emit = (p, e) => {
    const s = `data: ${JSON.stringify({ pid: p.id, ...e })}\n\n`;
    for (const c of eng.clients) c.write(s);
  };
  const same = (a, b) =>
    typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const open = async root => {
    root = path.resolve(String(root || ''));
    let ok;
    try {
      ok = fs.statSync(root).isDirectory();
    } catch {}
    if (!ok) throw fail(`There is no folder at ${root}.`, 404);
    root = real(root);
    let p = [...eng.projects.values()].find(x => x.root === root);
    if (!p) {
      p = await new LeadProject(root, eng).open();
      eng.projects.set(p.id, p);
    } else await p.gitInfo();
    recents = [{ root, name: path.basename(root) }, ...recents.filter(r => r.root !== root)].slice(0, 12);
    await writeAtomic(recentFile, JSON.stringify(recents));
    return p;
  };
  let looking = false;
  const tick = setInterval(async () => {
    if (!eng.clients.size || looking) return;
    looking = true;
    await Promise.all([...eng.projects.values()].map(p => p.scan().catch(() => {})));
    looking = false;
  }, 1000);
  // A project on a disconnected network drive can take ages to answer. Leave it out instead of waiting.
  const there = async l => {
    const ok = await Promise.all(
      l.map(x =>
        Promise.race([
          fsp.access(x.root).then(
            () => true,
            () => false,
          ),
          new Promise(r => setTimeout(r, 400, false)),
        ]),
      ),
    );
    return l.filter((_, i) => ok[i]);
  };
  tick.unref();
  const server = http.createServer(async (q, r) => {
    const send = (c, o) => {
      r.writeHead(c, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      r.end(JSON.stringify(o));
    };
    try {
      const at = server.address().port;
      if (![`127.0.0.1:${at}`, `localhost:${at}`].includes(q.headers.host))
        return send(403, { error: 'Wrong host.' });
      const u = new URL(q.url, 'http://x'),
        s = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      if (s[0] === 'raw') {
        // previews run in a sandbox with this key only, so they can't reach the API
        const p = eng.projects.get(s[2]);
        if (!p || q.method !== 'GET' || !same(s[1], p.key)) return send(403, { error: 'No.' });
        const rel = s.slice(4).join('/');
        if (/(^|\/)\.env/.test(rel)) return send(403, { error: 'No.' });
        const f = inside(p.base(s[3]), rel),
          st = await fsp.stat(f);
        if (!st.isFile()) return send(404, { error: 'No file.' });
        const mark = u.searchParams.has('mark') && /\.html?$/i.test(f);
        const part = !mark && /^bytes=0-(\d+)$/.exec(q.headers.range || ''),
          size = part ? Math.min(+part[1] + 1, st.size) : st.size;
        r.writeHead(200, {
          'content-type': TYPES[path.extname(f).slice(1).toLowerCase()] || 'text/plain; charset=utf-8',
          ...(mark ? {} : { 'content-length': size }),
          'content-security-policy': 'sandbox allow-scripts allow-forms',
          'access-control-allow-origin': '*',
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
        });
        if (mark)
          return r.end(
            (await fsp.readFile(f, 'utf8')) +
              `<script>${fs.readFileSync(path.join(UI, 'mark.js'), 'utf8')}</script>`,
          );
        if (!size) return r.end();
        return fs.createReadStream(f, { end: size - 1 }).pipe(r);
      }
      if (s[0] === 'lead') {
        // Claude Code, from the terminal this project started. Its key works for this project only.
        const p = eng.projects.get(s[1]);
        const who = s[2],
          key = p && Object.hasOwn(p.sess, who) && p.sess[who].key;
        if (!key || !same(q.headers.authorization, `Bearer ${key}`)) return send(403, { error: 'No.' });
        if (q.method !== 'POST') return send(405, { error: 'POST only.' });
        let t = '';
        for await (const c of q) {
          t += c;
          if (t.length > 12e6) throw fail('Too big.', 413);
        }
        if (s[3] === 'hook') return send(200, await p.hook(JSON.parse(t), who));
        const a = await p.mcp(JSON.parse(t), who);
        if (a) return send(200, a);
        r.writeHead(202);
        return r.end();
      }
      if (s[0] !== 'api') {
        const n = s.join('/') || 'index.html',
          f = path.join(UI, n);
        if (!/^[\w.-]+(\/[\w.-]+)?$/.test(n) || !fs.existsSync(f)) return send(404, { error: 'Not found.' });
        r.writeHead(200, {
          'content-type': TYPES[path.extname(f).slice(1)] || 'text/plain',
          'cache-control': 'no-store',
          'x-frame-options': 'DENY',
          'content-security-policy':
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: http://localhost:* http://127.0.0.1:*; frame-src 'self' http://localhost:* http://127.0.0.1:*; connect-src 'self'; font-src 'self'",
        });
        return fs.createReadStream(f).pipe(r);
      }
      if (!same(q.headers['x-blockplan'], token))
        return send(403, { error: 'Open Blockplan from its own window.' });
      let body = {};
      if (q.method === 'POST') {
        let t = '';
        for await (const c of q) {
          t += c;
          if (t.length > 12e6) throw fail('Too big.', 413);
        }
        body = t ? JSON.parse(t) : {};
      }
      const post = q.method === 'POST';
      if (s[1] === 'events') {
        r.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
        r.write(':ok\n\n');
        eng.clients.add(r);
        return q.on('close', () => eng.clients.delete(r));
      }
      if (s[1] === 'state') return send(200, { recents: await there(recents), example: EXAMPLE });
      if (s[1] === 'claude') return send(200, { found: !!findClaude(eng.claude) });
      if (s[1] === 'open' && post) return send(200, (await open(body.root)).snapshot());
      if (s[1] === 'example' && post) {
        const to = path.join(eng.data, 'examples', 'plant-monitor');
        if (!fs.existsSync(to)) await fsp.cp(EXAMPLE, to, { recursive: true });
        const p = await open(to);
        if (!p.gitOk) await p.setupGit();
        p.trust();
        return send(200, p.snapshot());
      }
      const p = eng.projects.get(s[2]);
      if (s[1] !== 'p' || !p) return send(404, { error: 'That project is not open.' });
      const [, , , what, id, act] = s;
      if (what === 'files') return send(200, { files: await p.files() });
      if (what === 'file' && !post) {
        const f = inside(p.base(u.searchParams.get('where')), u.searchParams.get('path')),
          st = await fsp.stat(f).catch(() => {
            throw fail('That file does not exist yet.', 404);
          });
        if (st.size > 2e6) throw fail('That file is too big to open here.');
        const b = await fsp.readFile(f);
        if (b.includes(0)) throw fail('That is not a text file.');
        return send(200, { text: b.toString('utf8'), time: st.mtimeMs });
      }
      if (what === 'file' && post) {
        const f = inside(p.base(body.where), body.path),
          now = p.mtime(f);
        if (body.time !== undefined && now && Math.abs(now - body.time) > 1)
          throw fail('This file changed on disk since you opened it.', 409);
        await fsp.mkdir(path.dirname(f), { recursive: true });
        await fsp.writeFile(f, String(body.text));
        if (body.where && body.where !== 'main') p.count(body.where);
        return send(200, { time: p.mtime(f) });
      }
      if (what === 'grep') return send(200, { hits: await p.grep(u.searchParams.get('q')) });
      if (what === 'ui' && post) {
        p.saved.ui = { x: +body.x || 0, y: +body.y || 0, k: Math.max(0.12, Math.min(4, +body.k || 1)) };
        writeAtomic(p.store, JSON.stringify(p.saved)).catch(() => {});
        return send(200, {});
      }
      if (what === 'map' && post) {
        await p.setMap(body.map);
        return send(200, {});
      }
      if (what === 'term') {
        const who = String(body.who || u.searchParams.get('who') || 'lead'),
          t = Object.hasOwn(p.sess, who) ? p.sess[who] : null;
        if (!post) return send(200, { d: t?.screen || '', on: !!t });
        if (body.start) await p.startSession(who, body);
        else if (body.stop) p.stopSession(who);
        else if (body.size)
          t?.pty?.resize(Math.max(20, +body.size[0] || 80), Math.max(5, +body.size[1] || 24));
        else if (body.type) p.type(body.type, body.enter, who);
        else if (t?.pty) {
          t.pty.write(String(body.d || ''));
          if (body.d === '\x1b' || body.d === '\x03') p.pressedStop(who);
        }
        if (body.watch) p.watching = who;
        return send(200, {});
      }
      if (what === 'carry' && post) {
        await p.carryOn(!!body.go);
        return send(200, {});
      }
      if (what === 'shift' && post) {
        p.settle(String(body.choice), true);
        return send(200, {});
      }
      if (what === 'later' && post) {
        p.fromLater(String(body.id), body.start ? 'start' : 'remove');
        return send(200, {});
      }
      if (what === 'resume' && post) {
        p.resume(String(body.id));
        return send(200, {});
      }
      if (what === 'drop' && post) {
        p.dropWork();
        return send(200, {});
      }
      if (what === 'max' && post) {
        p.saved.maxAgents = +body.n;
        p.tellGuide();
        return send(200, {});
      }
      if (what === 'agree' && post) {
        await p.agree(true);
        return send(200, {});
      }
      if (what === 'test' && post) return send(200, await p.test(body.id, true, body.allow));
      if (what === 'share' && post) {
        await p.shareMap(!!body.on);
        return send(200, {});
      }
      if (what === 'trust' && post) {
        p.trust();
        return send(200, {});
      }
      if (what === 'propose' && post) {
        if (!body.stop) return send(200, await p.propose());
        p.stopDrawing?.();
        return send(200, {});
      }
      if (what === 'git' && post) {
        await p.setupGit();
        return send(200, { ok: p.gitOk, why: p.gitWhy, branch: p.branch });
      }
      if (what === 'block') {
        if (act === 'changes') return send(200, await p.changes(id));
        if (post) {
          let o = {};
          if (act === 'send') o = await p.send(id, body.text, body);
          else if (act === 'answer') p.answer(id, body);
          else if (act === 'undo') await p.undo(id, String(body.sha));
          else if (act === 'stop') p.stop(id);
          else if (act === 'approve') await p.approve(id, body.outsideOk);
          else if (act === 'discard') await p.discard(id);
          else if (act === 'check') o = await p.check(id, true);
          else return send(404, { error: 'Unknown.' });
          return send(200, o || {});
        }
      }
      send(404, { error: 'Unknown.' });
    } catch (e) {
      if (r.headersSent) return r.end();
      send(typeof e.code === 'number' ? e.code : e.code === 'ENOENT' ? 404 : 500, {
        error: e.code === 'ENOENT' ? 'That file does not exist.' : e.message,
        outside: e.outside,
        trust: e.trust,
      });
    }
  });
  return new Promise(res =>
    server.listen(port, '127.0.0.1', () =>
      res({
        url: `http://127.0.0.1:${server.address().port}/#${token}`,
        token,
        folder: id => eng.projects.get(id)?.root,
        busy: () =>
          [...eng.projects.values()].reduce(
            (n, p) => n + Object.keys(p.procs).length + Object.values(p.sess).filter(x => x.busy).length,
            0,
          ),
        close: () => {
          clearInterval(tick);
          for (const p of eng.projects.values()) for (const i in p.procs) p.stop(i);
          for (const p of eng.projects.values()) {
            p.stopDrawing?.();
            p.stopLead();
          }
          for (const c of eng.clients) c.end();
          server.close();
        },
      }),
    ),
  );
}

module.exports = { start };
if (require.main === module)
  start({ port: +process.env.BLOCKPLAN_PORT || 0 }).then(x =>
    console.log('Blockplan is running. Open this on this computer:\n' + x.url),
  );
