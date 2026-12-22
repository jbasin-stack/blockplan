'use strict';
// The local server: who may talk to it, which files it gives out, and maps.
const { test, before, after } = require('node:test'),
  A = require('node:assert'),
  fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http');
const { start } = require('../engine');
let T, root, app, id, key;
const call = async (p, body, h = {}) => {
  const r = await fetch(new URL('/api/' + p, app.url), {
    method: body ? 'POST' : 'GET',
    headers: { 'x-blockplan': app.token, ...h },
    body: body && JSON.stringify(body),
  });
  return { c: r.status, ...(await r.json()) };
};
before(async () => {
  T = fs.mkdtempSync(path.join(os.tmpdir(), 'blockplan '));
  root = path.join(T, 'my project');
  fs.cpSync(path.join(__dirname, 'plant-monitor'), root, { recursive: true });
  root = fs.realpathSync.native(root);
  app = await start({ data: path.join(T, 'data') });
});
after(() => {
  app.close();
  fs.rmSync(T, { recursive: true, force: true });
});
test('opens a folder and refuses strangers', async () => {
  const p = await call('open', { root });
  id = p.id;
  key = p.key;
  A.equal(p.map.blocks.length, 10);
  A.equal((await call('state', null, { 'x-blockplan': 'no' })).c, 403);
  const code = (path_, host) =>
    new Promise(r => {
      const u = new URL(app.url);
      http.get({ host: '127.0.0.1', port: u.port, path: path_, headers: { host } }, q => {
        q.resume();
        r(q.statusCode);
      });
    });
  const h = new URL(app.url).host;
  A.equal(await code('/', 'evil.test'), 403);
  A.equal(await code('/', h), 200);
  A.equal(await code(`/raw/${key}/${id}/main/app/home/index.html`, h), 200);
  A.equal(await code(`/raw/bad/${id}/main/app/home/index.html`, h), 403);
  A.equal(await code(`/raw/${key}/${id}/main/..%2f..%2fdata%2frecent.json`, h), 403);
  fs.writeFileSync(path.join(root, '.env'), 'S=1');
  A.equal(await code(`/raw/${key}/${id}/main/.env`, h), 403);
  fs.symlinkSync(T, path.join(root, 'out'));
  A.equal((await call(`p/${id}/file?path=out/data/recent.json`)).c, 403);
  fs.unlinkSync(path.join(root, 'out'));
  A.equal((await call(`p/${id}/file`, { path: '../x', text: 'a' })).c, 403);
  A.equal((await call(`p/${id}/file`, { path: '.git/hooks/x', text: 'a' })).c, 403);
});
test('files and maps', async () => {
  const f = await call(`p/${id}/file?path=firmware/sleep.py`);
  A.equal((await call(`p/${id}/file`, { path: 'firmware/sleep.py', text: 'x', time: f.time - 50 })).c, 409);
  A.equal((await call(`p/${id}/file`, { path: 'firmware/sleep.py', text: 'x', time: f.time })).c, 200);
  A.equal(
    (
      await call(`p/${id}/map`, {
        map: { groups: [{ id: 'a' }], blocks: [{ id: 'b', group: 'a', preview: '../../etc/passwd' }] },
      })
    ).c,
    400,
  );
  const p2 = path.join(T, 'bare');
  fs.mkdirSync(p2 + '/src/ui', { recursive: true });
  fs.writeFileSync(p2 + '/src/ui/index.html', 'x');
  fs.writeFileSync(p2 + '/README.md', 'x');
  const r = await call('open', { root: p2 });
  A.equal(r.drawn, true);
  A.deepEqual(
    r.map.blocks.map(b => b.kind),
    ['web', 'doc'],
  );
  A.ok(!fs.existsSync(p2 + '/.blockplan'));
});
