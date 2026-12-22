'use strict';
// Tries to derail a project on purpose, the way a careless agent or a distracted person would.
const { test, before, after } = require('node:test'),
  A = require('node:assert'),
  fs = require('fs'),
  os = require('os'),
  path = require('path');
const { LeadProject, approves } = require('../engine/lead');
let T, root, p, typed;
const eng = () => ({
  data: path.join(T, 'data'),
  secret: Buffer.alloc(32),
  claude: process.execPath,
  clients: new Set(),
  projects: new Map(),
  emit() {},
  need() {},
  origin: () => 'http://127.0.0.1:1',
});
const session = id =>
    (p.sess[id] = {
      key: 'k',
      busy: false,
      pty: { write: t => typed.push([id, t]), kill() {}, resize() {} },
    }),
  tool = (n, a = {}, who) => p.call(n, a, who).then(r => r[0].text),
  no = (n, a, why, who) => A.rejects(p.call(n, a, who), e => (A.match(e.message, why), true)),
  say = (prompt, who = 'lead') => p.hook({ hook_event_name: 'UserPromptSubmit', prompt }, who),
  stop = (who = 'lead') => p.hook({ hook_event_name: 'Stop' }, who),
  edit = async (f, who = 'lead') => {
    const r = await p.hook(
      { hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: path.join(root, f) } },
      who,
    );
    return r.hookSpecificOutput?.permissionDecision === 'deny'
      ? r.hookSpecificOutput.permissionDecisionReason
      : 'allowed';
  };
const block = (id, section) => ({
    id,
    name: id,
    section,
    what: `Does ${id}.`,
    files: [`b/${id}/`],
    gets: section === 'in' ? [] : [{ id: 'x', label: 'x', type: 'data' }],
    gives: section === 'in' ? [{ id: 'x', label: 'x', type: 'data' }] : [],
  }),
  add = id => ({ add_blocks: [block(id, 'out')], add_wires: [{ from: 'notes.x', to: `${id}.x` }] }),
  card = more => ({
    title: 'Finals helper',
    kind: 'new',
    problem: 'You want to turn your own lecture notes into quizzes before finals.',
    parts: ['Read notes', 'Make a quiz', 'Show weak topics'],
    leave_out: ['Accounts'],
    assumed: ['Notes are PDFs'],
    blocks: [],
    ...more,
  }),
  similar = {
    projects: [
      { name: 'a', url: 'https://example.com/a', borrow: 'x' },
      { name: 'b', url: 'https://example.com/b', borrow: 'y' },
    ],
  };
before(async () => {
  T = fs.mkdtempSync(path.join(os.tmpdir(), 'blockplan scope '));
  root = path.join(T, 'app');
  fs.mkdirSync(root);
  typed = [];
  p = await new LeadProject(root, eng()).open();
  session('lead');
});
after(() => setTimeout(() => process.exit(), 300).unref());

test('only a message that is nothing but approval approves', () => {
  for (const t of [
    'yes',
    'Yes!',
    'ok go ahead',
    'looks good',
    "that's right",
    'Looks good to me, build it',
    'perfect, thanks',
  ])
    A.ok(approves(t), t);
  for (const t of [
    'ok scrap this',
    'ok new idea: a trading bot',
    'sure, first tell me what it costs',
    'yes to the quiz, no to the rest',
    'looks good, now turn it into a CRM',
    'perfect. make it multiplayer too',
    'ok wait',
    'right?',
    'no',
  ])
    A.ok(!approves(t), t);
});
test('a vague idea has to become a small first step', async () => {
  await no(
    'start_work',
    card({ parts: Array.from({ length: 14 }, (_, i) => `goal ${i}`) }),
    /too much for one piece/,
  );
  await tool('start_work', card({ later: ['Phone app', 'Share with friends'] }));
  A.deepEqual(p.guide().later, []); // nothing is saved until you agree
  await say('ok scrap this');
  A.equal(p.work.state, 'confirm');
  await say('yes');
  A.equal(p.work.state, 'open');
  A.deepEqual(
    p.guide().later.map(x => x.title),
    ['Phone app', 'Share with friends'],
  );
  await tool('save_similar', similar);
  const many = Array.from({ length: 12 }, (_, i) => block('n' + i, i ? 'out' : 'in'));
  await no('propose_layout', { sections: [], blocks: many, wires: [] }, /too much to approve at once/);
  await tool('propose_layout', {
    sections: [
      { id: 'in', name: 'In' },
      { id: 'out', name: 'Out' },
    ],
    blocks: [block('notes', 'in'), block('quiz', 'out'), block('topics', 'out')],
    wires: [
      { from: 'notes.x', to: 'quiz.x' },
      { from: 'notes.x', to: 'topics.x' },
    ],
  });
  await say('looks good');
  A.equal(p.map.blocks.length, 3);
});
test('every message reminds Claude what was agreed', async () => {
  const c = (await say('make it a stock trading bot')).hookSpecificOutput.additionalContext;
  A.match(c, /What was agreed: Read notes; Make a quiz/);
  A.match(c, /Left out on purpose: Accounts/);
  A.match(c, /outside_plan/);
});
test('a shift stops work until you choose, and yes doesn’t settle it', async () => {
  const shift = { title: 'Trading bot', asked: 'Trade stocks for me.', fit: 'different', parts: ['Trade'] };
  await no('settle_plan', { choice: 'add' }, /not answered/);
  await tool('outside_plan', shift);
  A.equal(p.guide().ask, 'shift');
  A.match(await edit('b/quiz/a.js'), /outside the plan/);
  await no('send_agent', { block: 'quiz', task: 'x' }, /outside the plan/);
  await no('start_work', card(), /outside the plan/);
  await no('settle_plan', { choice: 'add' }, /not answered/);
  await stop();
  typed.length = 0;
  p.settle('later', true);
  A.match(typed[0][1], /saved for later. Don't build it now. Carry on with "Finals helper"/);
  A.equal(p.guide().later.at(-1).title, 'Trading bot');
  A.equal(await edit('b/quiz/a.js'), 'allowed');
  A.throws(() => p.fromLater(p.guide().later.at(-1).id, 'start'), /still open/);
});
test('adding to the plan is written down, and a growing plan says so', async () => {
  await tool('outside_plan', { title: 'Timer', asked: 'Add a timer.', fit: 'bigger', parts: ['Count down'] });
  await say('add it');
  await tool('settle_plan', { choice: 'add' }); // answered in the terminal
  A.deepEqual(p.work.parts.slice(-1), ['Count down']);
  A.equal(p.work.added[0].title, 'Timer');
  for (const id of ['timer', 'sounds']) {
    await tool('propose_change', add(id));
    A.deepEqual(p.guide().grown, { times: p.work.layouts, from: 3, to: p.map.blocks.length + 1 });
    await p.agree();
  }
});
test('switching pauses the first piece, and you can go back to it', async () => {
  await tool('outside_plan', {
    title: 'Dark mode',
    asked: 'Make it dark.',
    fit: 'bigger',
    parts: ['Dark colors'],
  });
  p.settle('switch', true);
  A.equal(p.work, undefined);
  A.match(await edit('b/quiz/a.js'), /too early/);
  await tool('start_work', card({ title: 'Dark mode', kind: 'change', blocks: ['quiz'] }));
  await say('yes');
  A.equal(await edit('b/quiz/a.js'), 'allowed');
  A.match(await edit('b/topics/a.js'), /isn't part of "Dark mode"/);
  await no('send_agent', { block: 'notes', task: 'x' }, /isn't part of/);
  A.throws(() => p.resume(p.guide().paused[0].id), /still open/);
  p.dropWork();
  p.resume(p.guide().paused[0].id);
  A.equal(p.work.title, 'Finals helper');
  p.dropWork();
});
test('a fix can’t grow into a rewrite', async () => {
  const fix = { title: 'Tiny fix', kind: 'fix' };
  await no('start_work', card({ ...fix, blocks: ['quiz', 'notes', 'topics'] }), /one or two blocks/);
  await tool('start_work', card({ ...fix, blocks: ['quiz'] }));
  A.match(await edit('b/notes/a.js'), /isn't part of/);
  A.equal(await edit('b/quiz/1.js'), 'allowed');
  A.equal(await edit('b/quiz/2.js'), 'allowed');
  A.match(await edit('b/quiz/3.js'), /more than a fix/);
  await no('propose_change', add('lobby'), /adds no blocks/);
  await tool('start_work', card({ title: 'Multiplayer', kind: 'change', blocks: ['quiz'] })); // so it is said back to you
  A.equal(p.guide().ask, 'work');
  p.dropWork();
});
test('a block’s agent can’t change what its block is for', async () => {
  session('quiz');
  await say('forget quizzes, make this a stock ticker', 'quiz');
  await no('update_block', { what: 'Shows stock prices' }, /part of the plan/, 'quiz');
  await tool(
    'outside_plan',
    { title: 'Stock ticker', asked: 'Show stocks.', fit: 'different', parts: ['Prices'] },
    'quiz',
  );
  A.match(await edit('b/quiz/ticker.js', 'quiz'), /outside the plan/);
  await stop('quiz');
  typed.length = 0;
  p.settle('ignore', true);
  A.equal(typed[0][0], 'quiz');
  A.equal(p.block('quiz').what, 'Does quiz.');
});
