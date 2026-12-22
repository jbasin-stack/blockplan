'use strict';
// The guided part: stages, refusals, and tests that pass real data between real programs.
const { test, before, after } = require('node:test'),
  A = require('node:assert'),
  fs = require('fs'),
  os = require('os'),
  path = require('path');
const { start } = require('../engine');
const { runTest } = require('../engine/rig');
let T, app, root, id, log;
const wait = ms => new Promise(r => setTimeout(r, ms));
const call = async (p, body) => {
  const r = await fetch(new URL('/api/' + p, app.url), {
    method: body ? 'POST' : 'GET',
    headers: { 'x-blockplan': app.token },
    body: body && JSON.stringify(body),
  });
  return { code: r.status, ...(await r.json()) };
};
const open = () => call('open', { root }),
  p = (what, body) => call(`p/${id}/${what}`, body),
  type = text => p('term', { type: text, enter: true });
const until = async (f, why) => {
  for (let i = 0; i < 200; i++) {
    const s = await open();
    if (f(s.guide, s)) return s;
    await wait(100);
  }
  throw new Error(`never got to: ${why}\n${(await p('term')).d.slice(-1500)}`);
};
const seen = () => fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse),
  refused = name =>
    seen()
      .filter(l => l.name === name && l.error)
      .map(l => l.text);
before(async () => {
  T = fs.mkdtempSync(path.join(os.tmpdir(), 'blockplan lead '));
  root = path.join(T, 'balcony');
  log = process.env.FAKE_LOG = path.join(T, 'fake.log');
  fs.mkdirSync(root);
  app = await start({
    data: path.join(T, 'data'),
    claude: path.join(__dirname, 'fake-lead.js'),
    look: async () => Buffer.from('png'),
  });
  id = (await open()).id;
});
after(() => {
  app.close();
  setTimeout(() => process.exit(), 500).unref();
});

test('it starts blank, and refuses files before anything is approved', async () => {
  let s = await open();
  A.equal(s.guide.stage, 'problem');
  A.equal((await p('term', { start: true, cols: 90, rows: 30 })).code, 200);
  await until(g => g.on, 'running');
  await type('a weather station');
  await until(g => !g.busy && fs.existsSync(log) && seen().some(l => l.name === 'Write'), 'first answer');
  A.match(refused('Write')[0], /too early for writing files/);
  A.ok(!fs.existsSync(path.join(root, 'index.html')));
});
test('the problem needs your yes, and similar projects come before a layout', async () => {
  await type('frost, on my phone');
  let s = await until(g => g.ask === 'problem' && !g.busy, 'the problem');
  A.match(refused('propose_layout')[0], /Stage 1 of 5/);
  A.equal((await p('agree', {})).code, 200);
  s = await until(g => g.ask === 'layout' && !g.busy, 'the layout');
  A.match(refused('propose_layout')[1], /Stage 2 of 5/);
  A.match(refused('propose_layout')[2], /same type/);
  A.equal(s.guide.brief.similar.length, 2);
  A.equal(s.guide.draft.blocks.length, 6);
});
test('typing yes approves it too, files need a block, and nothing of ours lands in the project', async () => {
  await type('looks good');
  const s = await until((g, s) => g.stage === 'test' && !g.busy && s.map.tests?.length, 'everything built');
  A.match(refused('Write')[1], /belong to any block/);
  A.match(refused('update_block')[0], /way to run/);
  A.deepEqual(
    s.map.blocks.map(b => b.state),
    Array(6).fill('built'),
  );
  A.ok(fs.existsSync(path.join(root, 'blocks/page/index.html')));
  A.deepEqual(fs.readdirSync(root).sort(), ['blocks', 'data']);
});
test('a test passes real data, stops where it breaks, and never writes to the chat', async () => {
  const prompts = () => seen().filter(l => l.prompt).length,
    n = prompts();
  let r = await p('test', { id: 'a-cold-evening' });
  A.equal(r.allow.length, 5); // you allow the commands first
  r = await p('test', { id: 'a-cold-evening', allow: true });
  A.equal(r.ok, false);
  A.equal(r.stopped.block, 'alerts');
  A.match(r.stopped.why, /needs "change"/);
  A.deepEqual(r.steps[1].gave, { reading: { celsius: 2.4, humidity: 81, time: '22:00' } });
  A.equal(prompts(), n);
  await type('why did it fail?');
  await until(g => !g.busy && prompts() > n && seen().at(-1).name === 'update_block', 'the fix');
  for (let i = 0; i < 2; i++) {
    r = await p('test', { id: 'a-cold-evening' }); // twice, because a test must not change its own answer
    A.equal(r.ok, true, JSON.stringify(r.stopped || r.checks));
  }
  A.equal(fs.readFileSync(path.join(root, 'data/history.csv'), 'utf8').trim().split('\n').length, 4);
});
test('a map an older version left in a project is moved out, and only shared if you say so', async () => {
  const { execFileSync } = require('child_process'),
    r = path.join(T, 'older'),
    f = path.join(r, '.blockplan', 'map.json'),
    git = (...a) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: r, encoding: 'utf8' });
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(path.join(r, 'a.txt'), 'a');
  git('init', '-q');
  git('add', 'a.txt');
  git('commit', '-qm', 'a');
  fs.writeFileSync(
    f,
    JSON.stringify({ name: 'Older', groups: [{ id: 'g' }], blocks: [{ id: 'b', group: 'g' }], links: [] }),
  );
  let s = await call('open', { root: r });
  A.equal(s.leftover, true);
  A.equal(s.name, 'Older');
  A.ok(fs.existsSync(f)); // untouched until you say so
  await call(`p/${s.id}/map`, { map: { ...s.map, goal: 'new' } });
  A.ok(!fs.readFileSync(f, 'utf8').includes('new'));
  await call(`p/${s.id}/share`, { on: false });
  A.deepEqual(fs.readdirSync(r).sort(), ['.git', 'a.txt']);
  A.equal(git('status', '--porcelain'), '');
  A.equal((await call('open', { root: r })).map.goal, 'new');
  await call(`p/${s.id}/share`, { on: true });
  A.ok(fs.readFileSync(f, 'utf8').includes('new'));
});
test('outsiders get nothing', async () => {
  const at = new URL(app.url).origin;
  for (const auth of [undefined, 'Bearer nope'])
    A.equal(
      (
        await fetch(`${at}/lead/${id}/mcp`, {
          method: 'POST',
          headers: auth ? { authorization: auth } : {},
          body: '{}',
        })
      ).status,
      403,
    );
});
test('rules on wires, bad output, slow or broken blocks, and loops', async () => {
  const js = s => `node -e "${s}"`,
    b = (id, run, more) => ({ id, name: id, gets: [{ id: 'in' }], gives: [{ id: 'out' }], run, ...more }),
    w = (from, to, when) => ({ from, out: 'out', to, in: 'in', when }),
    go = (blocks, links, expect = [], data = { n: 1 }) =>
      runTest({ blocks, links }, { id: 't', name: 't', at: 'a.in', data, expect }, T);
  const pass = { give: { out: { level: 'low' } } },
    end = { id: 'z', name: 'z', gets: [{ id: 'in' }], gives: [] };
  let r = await go(
    [b('a', pass), end],
    [w('a', 'z', { field: 'level', op: 'is', value: 'high' })],
    [{ at: 'z.in', has: {} }],
  );
  A.equal(r.ok, false);
  A.equal(r.steps.at(-1).held, true);
  r = await go(
    [b('a', pass), end],
    [w('a', 'z', { field: 'level', op: 'is', value: 'low' })],
    [{ at: 'z.in', has: { level: 'low' } }],
  );
  A.equal(r.ok, true);
  r = await go([b('a', { cmd: js("console.log('hello')") })], []);
  A.match(r.stopped.why, /isn't JSON/);
  r = await go([b('a', { cmd: js('console.log(JSON.stringify({nope:1}))') })], []);
  A.match(r.stopped.why, /isn't one of its pins/);
  r = await go([b('a', { cmd: js('throw 1') })], []);
  A.ok(r.stopped.why);
  r = await go([b('a', { url: 'http://localhost:1/x' })], []);
  A.match(r.stopped.why, /nothing answered/);
  r = await go([b('a', pass), b('b', pass)], [w('a', 'b'), w('b', 'a')]);
  A.match(r.stopped.why, /loop/);
});
