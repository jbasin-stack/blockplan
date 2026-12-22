'use strict';
// The guided part: agreeing on work, refusals, agents, and tests that pass real data between real programs.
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
  for (let i = 0; i < 300; i++) {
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

const free = g => !g.agents.lead?.busy;
test('it starts blank, and refuses files before anything is agreed', async () => {
  const s = await open();
  A.equal(s.guide.work, null);
  A.equal((await p('term', { start: true, cols: 90, rows: 30 })).code, 200);
  await until(g => g.agents.lead?.on, 'running');
  await type('a weather station');
  await until(g => free(g) && fs.existsSync(log) && seen().some(l => l.name === 'Write'), 'first answer');
  A.match(refused('Write')[0], /too early for writing files/);
  A.ok(!fs.existsSync(path.join(root, 'index.html')));
});
test('the work needs your yes, and similar projects come before a layout', async () => {
  await type('frost, on my phone');
  let s = await until(g => g.ask === 'work' && free(g), 'the work');
  A.match(refused('propose_layout')[0], /start_work/);
  A.equal((await p('agree', {})).code, 200);
  s = await until(g => g.ask === 'layout' && free(g), 'the layout');
  A.match(refused('propose_layout')[1], /similar projects/);
  A.match(refused('propose_layout')[2], /same type/);
  A.equal(s.guide.work.similar.length, 2);
  A.equal(s.guide.draft.blocks.length, 6);
});
test('each block is built by its own agent, which only writes its own files', async () => {
  await type('looks good');
  const s = await until((g, s) => free(g) && s.map.tests?.length, 'everything built');
  A.match(
    refused('Write').find(t => /notes/.test(t)),
    /belong to any block/,
  );
  A.match(
    refused('Write').find(t => /blocks\/page/.test(t)),
    /you only own sensor/,
  );
  A.match(refused('update_block')[0], /way to run/);
  A.match(
    refused('send_agent').find(t => /limit/.test(t)),
    /3 agents/,
  );
  A.ok(refused('send_agent').some(t => /Only the lead/.test(t)));
  A.match(refused('finish_work')[0], /have to pass first/);
  A.deepEqual(
    s.map.blocks.map(b => b.state),
    Array(6).fill('built'),
  );
  A.equal(
    new Set(
      seen()
        .filter(l => l.name === 'Write' && !l.error)
        .map(l => l.who),
    ).size,
    0,
  ); // only refusals are logged
  A.match(fs.readFileSync(path.join(root, 'blocks/page/index.html'), 'utf8'), /Balcony/);
  A.deepEqual(fs.readdirSync(root).sort(), ['blocks', 'data']);
});
test('a test passes real data, stops where it breaks, and never writes to the chat', async () => {
  const prompts = () => seen().filter(l => l.prompt && l.who === 'lead').length,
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
  await until(
    g => free(g) && prompts() > n && seen().some(l => /now gives/.test(l.args?.summary)),
    'the fix',
  );
  for (let i = 0; i < 2; i++) {
    r = await p('test', { id: 'a-cold-evening' }); // twice, because a test must not change its own answer
    A.equal(r.ok, true, JSON.stringify(r.stopped || r.checks));
  }
  await p('test', { id: 'a-broken-reading' });
  A.equal(fs.readFileSync(path.join(root, 'data/history.csv'), 'utf8').trim().split('\n').length, 4);
});
test('work closes, and the next piece starts on the same map', async () => {
  await type('great');
  let s = await until(g => free(g) && !g.work, 'closed');
  A.equal(s.guide.works[0].title, 'Weather station');
  A.equal(s.guide.works[0].tests, 2);
  await type('I also want to measure rain');
  s = await until(g => g.ask === 'work' && free(g), 'the second piece');
  A.equal(s.map.blocks.length, 6);
  await type('yes');
  s = await until(g => g.ask === 'layout' && free(g), 'the change');
  A.match(refused('propose_change')[0], /similar projects first/);
  A.deepEqual(s.guide.adds, ['rain']);
  A.equal(s.map.blocks.length, 6); // only a proposal so far
  await p('agree', {});
  s = await until((g, s) => free(g) && s.map.tests.length === 3, 'the gauge');
  A.equal(s.map.blocks.length, 7);
  A.ok(s.map.blocks.find(b => b.id === 'page').gets.some(q => q.id === 'rainfall'));
  const r = await p('test', { id: 'a-wet-night', allow: true });
  A.equal(r.ok, true, JSON.stringify(r));
  A.equal((await p('drop', {})).code, 200);
});
test('you can talk to a block’s own agent, and the lead hears about it', async () => {
  const f = path.join(root, 'blocks/page/index.html');
  A.equal((await p('term', { who: 'page', stop: true })).code, 200);
  await p('term', { who: 'page', start: true, cols: 80, rows: 20 }); // closed and opened again
  await until(g => g.agents.page.on, 'its session');
  await wait(400);
  await p('term', { who: 'page', type: 'make the number bigger', enter: true });
  const s = await until(
    (g, s) =>
      !g.agents.page.busy &&
      /190px/.test(fs.readFileSync(f, 'utf8')) &&
      s.map.blocks.find(b => b.id === 'page').state === 'built',
    'the bigger number',
  );
  A.equal(s.guide.works[0].kind, 'direct');
  A.equal(s.guide.works[0].title, 'make the number bigger');
  await type('anything new?');
  await until(g => free(g) && seen().some(l => l.prompt === 'anything new?'), 'the lead');
  A.match(seen().find(l => l.prompt === 'anything new?').told, /page: "make the number bigger"/);
});
test('you can ask for your own test at any time, and the others stay', async () => {
  await type('Add a test: on a warm day nothing should warn me');
  const s = await until((g, s) => free(g) && s.map.tests.length === 4, 'the new test');
  A.equal(s.guide.work, null);
  A.equal((await p('test', { id: 'a-warm-day' })).ok, true);
});
test('a usage limit, Esc and closing the app all leave work you can continue', async () => {
  const say = (who, t) => p('term', { who, type: t, enter: true });
  await say('page', 'hit the limit');
  await until(g => g.cut.page === 'limit' && !g.agents.page.busy, 'the limit');
  await say('page', 'start, then I press Esc');
  await until(g => !g.cut.page && !g.agents.page.busy, 'stopped by you');
  await say('page', 'take an hour');
  await say('lead', 'take an hour too');
  await until(g => g.agents.page.busy && g.agents.lead.busy, 'both working');
  await wait(300);
  app.close();
  app = await start({ data: path.join(T, 'data'), claude: path.join(__dirname, 'fake-lead.js') });
  const s = await open();
  A.deepEqual(s.guide.cut, { page: 'closed', lead: 'closed' });
  A.equal(s.map.blocks.length, 7);
  A.equal(s.guide.works.at(-1).title, 'Weather station');
  await p('carry', { go: true });
  const back = w => seen().some(l => l.who === w && /cut off/.test(l.prompt || ''));
  await until(g => !Object.keys(g.cut).length && back('page') && back('lead'), 'carrying on');
  A.match(seen().findLast(l => l.who === 'lead' && l.prompt).prompt, /started again: Dashboard/);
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
        await fetch(`${at}/lead/${id}/lead/mcp`, {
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
