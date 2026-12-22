#!/usr/bin/env node
// Stands in for Claude Code in tests: same stdin/stdout protocol as the real one, scripted edits.
const fs = require('fs'),
  path = require('path'),
  rl = require('readline').createInterface({ input: process.stdin }),
  wait = ms => new Promise(r => setTimeout(r, ms));
const out = o =>
    process.stdout.write(JSON.stringify({ session_id: '11111111-2222-3333-4444-555555555555', ...o }) + '\n'),
  log = o => fs.appendFileSync(process.env.FAKE_LOG || '/dev/null', JSON.stringify(o) + '\n');
const box = [],
  waits = {};
let busy = false,
  ended = false,
  n = 0;
log({ args: process.argv.slice(2), cwd: process.cwd() });
const say = text =>
    out({
      type: 'assistant',
      parent_tool_use_id: null,
      message: { role: 'assistant', content: [{ type: 'text', text }] },
    }),
  done = (result, x = {}) => out({ type: 'result', subtype: 'success', is_error: false, result, ...x });
const ask = (tool_name, input, x = {}) =>
  new Promise(r => {
    const id = 'r' + ++n;
    waits[id] = r;
    out({
      type: 'control_request',
      request_id: id,
      request: { subtype: 'can_use_tool', tool_name, input, tool_use_id: 't' + n, ...x },
    });
  });
const edit = (f, fn) => {
  out({
    type: 'assistant',
    parent_tool_use_id: null,
    message: {
      role: 'assistant',
      content: [{ type: 'tool_use', id: 't', name: 'Edit', input: { file_path: path.resolve(f) } }],
    },
  });
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, fn(fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''));
  out({ type: 'user', message: { role: 'user', content: [] } });
};
async function turn(t) {
  log({ t });
  out({ type: 'system', subtype: 'init', apiKeySource: 'none' });
  if (t.includes('Reply with only JSON')) {
    const read = f => ({ type: 'tool_use', id: 't', name: 'Read', input: { file_path: path.resolve(f) } });
    out({
      type: 'assistant',
      parent_tool_use_id: null,
      message: { role: 'assistant', content: [read('docs/goal.md'), read('site/index.html')] },
    });
    await wait(+process.env.FAKE_DRAW || 0);
    return done(
      '```json\n{"name":"X","groups":[{"id":"a","name":"A"}],"blocks":[{"id":"one","name":"One","what":"w","group":"a","kind":"code","preview":"nope.py","files":["firmware/"]}],"links":[]}\n```',
    );
  }
  if (t.includes('CRASH')) {
    console.error('boom');
    process.exit(3);
  }
  if (t.includes('LOGIN')) return done('Not logged in · Please run /login', { is_error: true });
  if (t.includes('SLOW')) {
    say('Thinking');
    await wait(t.includes('SLOW3') ? 3000 : 20000);
  }
  if (t.includes('QUESTION')) {
    const a = await ask('AskUserQuestion', {
      questions: [
        {
          question: 'Blue or green?',
          header: 'Color',
          multiSelect: false,
          options: [
            { label: 'Blue', description: 'Calm' },
            { label: 'Green', description: 'Plants' },
          ],
        },
      ],
    });
    say(
      'You chose: ' +
        (a.behavior === 'allow' ? a.updatedInput.answers['Blue or green?'] : 'nothing, ' + a.message),
    );
    return done('ok');
  }
  if (t.includes('COMMAND')) {
    const a = await ask('Bash', { command: 'npm install left-pad', description: 'Install a package' });
    say('Command ' + a.behavior);
    return done('ok');
  }
  if (t.includes('RISKY')) {
    const a = await ask(
      'Bash',
      { command: 'npm install left-pad', description: 'x' },
      { decision_reason: 'HIGH IMPACT: test' },
    );
    say('Risky ' + a.behavior);
    return done('ok');
  }
  if (t.includes('PLAN')) {
    const a = await ask('ExitPlanMode', { plan: '1. Rename the title\n2. Stop' });
    if (a.behavior !== 'allow') {
      say('New plan needed: ' + a.message);
      return done('ok');
    }
    log({ mode: a.updatedPermissions });
  }
  edit('app/home/index.html', s =>
    s.replace(/(My|Your) plants/, t.includes('again') ? 'All my plants' : 'Your plants'),
  );
  await wait(1200);
  if (t.includes('OUTSIDE')) edit('site/index.html', s => s + '\n<!-- x -->');
  say('I changed the **title**.');
  done('I changed the title.');
}
async function pump() {
  if (busy) return;
  busy = true;
  while (box.length) await turn(box.shift());
  busy = false;
  if (ended) process.exit(0);
}
rl.on('line', l => {
  const m = JSON.parse(l);
  if (m.type === 'control_request') {
    out({
      type: 'control_response',
      response: {
        subtype: 'success',
        request_id: m.request_id,
        response: {
          commands: [],
          agents: [],
          models: [],
          account: {},
          output_style: 'default',
          available_output_styles: [],
        },
      },
    });
    if (m.request.subtype === 'initialize') log({ brief: JSON.stringify(m.request) });
    if (m.request.subtype === 'interrupt') process.exit(0);
  }
  if (m.type === 'control_response') {
    waits[m.response.request_id]?.(m.response.response || { behavior: 'deny', message: m.response.error });
    delete waits[m.response.request_id];
  }
  if (m.type === 'user') {
    const c = m.message.content;
    box.push(typeof c === 'string' ? c : c.map(x => x.text || '').join(''));
    pump();
  }
});
rl.on('close', () => {
  ended = true;
  if (!busy) process.exit(0);
});
