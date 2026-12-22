const { test, before, after } = require('node:test'),
  A = require('node:assert'),
  fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http'),
  { execFileSync: x } = require('child_process'),
  { start } = require('../engine');
let T, app, root, id, key;
const log = path.join(os.tmpdir(), 'fake.log');
process.env.FAKE_LOG = log;
const wait = ms => new Promise(r => setTimeout(r, ms));
const call = async (p, body, h = {}) => {
  const r = await fetch(new URL('/api/' + p, app.url), {
    method: body ? 'POST' : 'GET',
    headers: { 'x-blockplan': app.token, ...h },
    body: body && JSON.stringify(body),
  });
  return { c: r.status, ...(await r.json()) };
};
const st = async b => {
    for (let i = 0; ; i++) {
      const r = await call('open', { root });
      if (r.blocks) return r.blocks[b];
      console.log(`open failed (${r.c}): ${r.error}`);
      if (i === 4) throw new Error(r.error);
      await wait(200);
    }
  },
  until = async (b, f) => {
    for (let i = 0; i < 80; i++) {
      const s = await st(b);
      if (f(s)) return s;
      await wait(100);
    }
    throw new Error('timeout ' + JSON.stringify(await st(b)));
  };
const lines = () => fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse),
  act = (b, a, body = {}) => call(`p/${id}/block/${b}/${a}`, body);
const home = () => fs.readFileSync(path.join(root, 'app/home/index.html'), 'utf8'),
  send = (b, text) => call(`p/${id}/block/${b}/send`, { text });
before(async () => {
  fs.rmSync(log, { force: true });
  T = fs.mkdtempSync(path.join(os.tmpdir(), 'blockplan '));
  root = path.join(T, 'my project');
  fs.cpSync(path.join(__dirname, '../examples/plant-monitor'), root, { recursive: true });
  root = fs.realpathSync.native(root);
  app = await start({ data: path.join(T, 'data'), claude: path.join(__dirname, 'fake-claude.js') });
});
after(() => {
  app.close();
  fs.rmSync(T, { recursive: true, force: true });
});
test('opens a folder and refuses strangers', async () => {
  const p = await call('open', { root });
  id = p.id;
  key = p.key;
  const noTrust = await call(`p/${id}/block/home/send`, { text: 'hi' });
  A.equal(noTrust.trust, true);
  await call(`p/${id}/trust`, {});
  A.equal(p.map.blocks.length, 10);
  A.equal(p.git.ok, false);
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
test('agent works in its own copy, then approve merges it', async () => {
  A.equal((await send('home', 'hi')).c, 409);
  A.equal((await call(`p/${id}/git`, {})).ok, true);
  A.ok(!x('git', ['ls-files'], { cwd: root }).toString().includes('.env'));
  A.equal((await send('home', 'Rename it')).c, 200);
  A.equal((await st('home')).status, 'working');
  const s = await until('home', s => s.status === 'review');
  A.deepEqual(
    s.changed.map(c => [c.path, c.outside]),
    [['app/home/index.html', false]],
  );
  A.match(home(), /My plants/);
  A.match((await call(`p/${id}/block/home/changes`)).diff, /\+.*Your plants/);
  A.equal((await call(`p/${id}/block/home/approve`, {})).c, 200);
  A.match(home(), /Your plants/);
  A.equal((await st('home')).status, 'idle');
  const l = lines();
  A.ok(l.some(x => x.brief?.includes('Block: Plant list')));
  A.ok(!l[0].args.some(a => /resume/.test(a)));
});
test('second message resumes, flags files outside, conflict leaves your copy alone', async () => {
  fs.writeFileSync(path.join(root, 'app/home/index.html'), home().replace('Your plants', 'My plants'));
  x('git', ['-c', 'user.name=a', '-c', 'user.email=a@a', 'commit', '-qam', 'me'], { cwd: root });
  await send('home', 'OUTSIDE again');
  await until('home', s => s.status === 'review');
  A.ok(
    lines()
      .filter(x => x.args)
      .at(-1)
      .args.some(a => /resume/.test(a)),
  );
  let r = await call(`p/${id}/block/home/approve`, {});
  A.deepEqual(r.outside, ['site/index.html']);
  fs.writeFileSync(path.join(root, 'app/home/index.html'), home().replace('My plants', 'Jungle'));
  x('git', ['-c', 'user.name=a', '-c', 'user.email=a@a', 'commit', '-qam', 'me2'], { cwd: root });
  r = await call(`p/${id}/block/home/approve`, { outsideOk: true });
  A.equal(r.c, 409);
  A.match(r.error, /both changed app\/home/);
  A.match(home(), /Jungle/);
  A.equal(x('git', ['status', '--porcelain', '-uno'], { cwd: root }).toString(), '');
  A.equal((await call(`p/${id}/block/home/discard`, {})).c, 200);
  A.equal((await st('home')).changed.length, 0);
});
test('questions, refusals, errors, stop', async () => {
  await send('alerts', 'QUESTION');
  let s = await until('alerts', s => s.status === 'asking');
  A.equal(s.asks[0].questions[0].options.length, 2);
  A.equal((await act('alerts', 'answer', { key: 'nope', ok: true })).c, 409);
  await act('alerts', 'answer', { key: s.asks[0].key, ok: true, answers: { 'Blue or green?': 'Green' } });
  s = await until('alerts', s => s.status === 'replied');
  A.match(JSON.stringify(s.chat), /You chose: Green/);
  await send('alerts', 'COMMAND');
  s = await until('alerts', s => s.status === 'asking');
  A.equal(s.asks[0].text, 'npm install left-pad');
  A.equal(s.asks[0].always, true);
  await act('alerts', 'answer', { key: s.asks[0].key, ok: false });
  s = await until('alerts', s => s.status === 'replied');
  A.match(JSON.stringify(s.chat), /Command deny/);
  await send('alerts', 'COMMAND');
  s = await until('alerts', s => s.status === 'asking');
  await act('alerts', 'answer', { key: s.asks[0].key, ok: true, always: true });
  s = await until('alerts', s => s.status === 'replied');
  await send('alerts', 'COMMAND');
  s = await until('alerts', s => s.status === 'replied');
  A.equal(s.chat.filter(c => c.text === 'Command allow').length, 2);
  await send('alerts', 'RISKY');
  s = await until('alerts', s => s.status === 'asking');
  A.equal(s.asks[0].always, false);
  A.match(s.asks[0].why, /HIGH IMPACT/);
  await act('alerts', 'stop');
  s = await until('alerts', s => s.status === 'stopped');
  A.equal(s.asks.length, 0);
  await send('case', 'LOGIN');
  s = await until('case', s => s.status === 'failed');
  A.match(s.error, /login/);
  await send('case', 'CRASH');
  s = await until('case', s => s.status === 'failed' && /boom/.test(s.error));
  await send('case', 'SLOW');
  await call(`p/${id}/block/case/stop`, {});
  await until('case', s => s.status === 'stopped');
});
test('two agents at once', async () => {
  await Promise.all([send('home', 'a'), send('site', 'OUTSIDE')]);
  const [a, b] = await Promise.all([
    until('home', s => s.status !== 'working'),
    until('site', s => s.status !== 'working'),
  ]);
  A.equal(b.status, 'review', b.error);
  A.deepEqual(
    b.changed.map(c => [c.path, c.outside]),
    [['site/index.html', false]],
  );
  A.notEqual(a.status, 'failed', a.error);
});
test('plan first, then message mid-task, then undo an approval', async () => {
  fs.writeFileSync(
    path.join(root, 'app/home/index.html'),
    home().replace(/<h1>.*?<\/h1>/, '<h1>My plants</h1>'),
  );
  x('git', ['-c', 'user.name=a', '-c', 'user.email=a@a', 'commit', '-qam', 'me3'], { cwd: root });
  await act('home', 'discard');
  await call(`p/${id}/block/home/send`, { text: 'PLAN', plan: true, notes: ['button "I watered it"'] });
  let s = await until('home', s => s.status === 'asking');
  A.equal(s.asks[0].kind, 'plan');
  A.ok(
    lines()
      .filter(x => x.args)
      .at(-1)
      .args.some(a => /plan/.test(a)),
  );
  A.match(
    lines()
      .filter(x => x.t)
      .at(-1).t,
    /\[1\] button "I watered it"/,
  );
  await act('home', 'answer', { key: s.asks[0].key, ok: true });
  s = await until('home', s => s.status === 'review');
  A.equal(
    lines()
      .filter(x => x.mode)
      .at(-1).mode[0].mode,
    'acceptEdits',
  );
  A.equal((await act('home', 'approve')).c, 200);
  A.match(home(), /Your plants/);
  const u = (await st('home')).chat.at(-1).undo;
  A.equal((await act('home', 'undo', { sha: u })).c, 200);
  A.match(home(), /My plants/);
  A.equal((await act('home', 'undo', { sha: u })).c, 404);
  await send('home', 'SLOW3 rename');
  await until('home', s => s.activity === 'Thinking');
  A.equal((await send('home', 'again please')).steered, true);
  s = await until('home', s => s.status === 'review');
  A.equal(
    lines()
      .filter(x => x.t)
      .at(-1).t,
    'again please',
  );
  A.match(
    (await act('home', 'changes', undefined), await call(`p/${id}/block/home/changes`)).diff,
    /All my plants/,
  );
  A.equal((await call(`p/${id}/grep?q=soil sensor`)).hits.length > 0, true);
  await act('home', 'discard');
});
test('checks, files, maps', async () => {
  let r = await call(`p/${id}/block/sensor/check`, {});
  A.equal(r.ok, true, r.text);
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
  r = await call(`p/${id}/propose`, {});
  A.equal(r.map.blocks[0].preview, '');
  A.equal((await call('open', { root })).drawing, null);
  const p2 = path.join(T, 'bare');
  fs.mkdirSync(p2 + '/src/ui', { recursive: true });
  fs.writeFileSync(p2 + '/src/ui/index.html', 'x');
  fs.writeFileSync(p2 + '/README.md', 'x');
  r = await call('open', { root: p2 });
  A.equal(r.drawn, true);
  A.deepEqual(
    r.map.blocks.map(b => b.kind),
    ['web', 'doc'],
  );
  A.ok(!fs.existsSync(p2 + '/.blockplan'));
});
