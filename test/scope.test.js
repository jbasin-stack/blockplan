'use strict';
// Tries to derail a project on purpose, the way a careless agent or a distracted person would.
const { test, before, after } = require('node:test'),
  A = require('node:assert'),
  fs = require('fs'),
  os = require('os'),
  path = require('path');
const { LeadProject, approves } = require('../engine/lead');
const { score, decide } = require('../engine/scope');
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
  // A request, as Claude would describe it. Nothing about it is off the plan unless a test says so.
  ask = more => ({
    title: 'Something',
    asked: 'Something new.',
    parts: ['Something'],
    serves: 0,
    left_out: 0,
    replaces: 0,
    new_blocks: 0,
    blocks: [],
    needs: [],
    other_product: false,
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
  A.match(c, /Agreed goals: 1. Read notes 2. Make a quiz/);
  A.match(c, /Left out on purpose: 1. Accounts/);
  A.match(c, /check_scope/);
  A.match(c, /vague feedback need no check/);
});
test('the same request always gets the same score, and small things never interrupt', () => {
  const plan = {
      goals: ['Queue prints', 'Show what is printing', 'Estimate the finish time', 'Tell the next person'],
      leftOut: ['Payments'],
    },
    rate = (a, locked = []) => {
      const s = score(ask(a), { ...plan, locked });
      return [s.points, ...['relaxed', 'normal', 'strict'].map(l => decide(s, 0, l).go)].join(' ');
    };
  A.equal(rate({ serves: 3 }), '0 inside inside inside'); // show hours, not minutes
  A.equal(rate({}), '2 extra extra ask'); // dark mode
  A.equal(rate({ serves: 2, new_blocks: 1 }), '2 extra extra ask'); // a photo of each print
  A.equal(rate({ serves: 4, needs: ['a mail account'] }), '1 extra extra extra');
  A.equal(rate({ new_blocks: 1 }), '4 extra ask ask'); // a chat
  A.equal(rate({ new_blocks: 1 }, ['History']), '5 extra ask ask'); // leaderboards
  A.equal(rate({ left_out: 1, needs: ['Stripe'] }), '5 extra ask ask');
  A.equal(rate({ replaces: 3 }), '5 ask ask ask'); // dropping a goal always asks
  A.equal(rate({ other_product: true, new_blocks: 3 }), '12 ask ask ask'); // a stock bot
  A.equal(rate({ serves: 'x', new_blocks: -4, left_out: 99 }), '2 extra extra ask'); // nonsense can't lower it
});
test('small extras are built and written down, until they add up', async () => {
  for (let i = 1; i <= 4; i++) A.match(await tool('check_scope', ask({ title: 'Extra ' + i })), /Go ahead/);
  A.equal(p.guide().ask, null);
  A.equal(p.work.spent, 8);
  A.equal(p.work.added.length, 4);
  A.match(await tool('check_scope', ask({ title: 'Extra 5' })), /Outside the plan/);
  A.equal(p.guide().shift.piled, 8);
  await stop();
  p.settle('add', true);
  A.equal(p.work.spent, 0); // you saw it all, so counting starts again
  p.work.parts.pop();
  p.work.added = [];
  A.match(await tool('check_scope', ask({ serves: 1 })), /Inside the plan/);
});
test('a shift stops work until you choose, and yes doesn’t settle it', async () => {
  const shift = ask({ title: 'Trading bot', asked: 'Trade stocks for me.', other_product: true });
  await no('settle_plan', { choice: 'add' }, /not answered/);
  await tool('check_scope', shift);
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
  await tool('check_scope', ask({ title: 'Timer', new_blocks: 1, parts: ['Count down'] }));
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
  await tool('check_scope', ask({ title: 'Dark mode', needs: ['a', 'b'] }));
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
  await tool('check_scope', ask({ title: 'Stock ticker', replaces: 1 }), 'quiz');
  A.match(await edit('b/quiz/ticker.js', 'quiz'), /outside the plan/);
  await stop('quiz');
  typed.length = 0;
  p.settle('ignore', true);
  A.equal(typed[0][0], 'quiz');
  A.equal(p.block('quiz').what, 'Does quiz.');
});
