'use strict';
// Stands in for Claude Code in tests: a program in a real terminal that uses the same launch options, the same
// hooks and the same tools. It has no model. Each thing it says and builds is written below.
const fs = require('fs'),
  path = require('path'),
  readline = require('readline');
const arg = n => process.argv[process.argv.indexOf(n) + 1];
const cfg = JSON.parse(fs.readFileSync(arg('--mcp-config'), 'utf8')).mcpServers.blockplan,
  hooks = JSON.parse(fs.readFileSync(arg('--settings'), 'utf8')).hooks,
  slow = +process.env.FAKE_SLOW || 0,
  clean = !!process.env.FAKE_CLEAN,
  who = decodeURIComponent(cfg.url.split('/').at(-2)),
  first = process.argv[2].startsWith('--') ? '' : process.argv[2];
const wait = ms => new Promise(r => setTimeout(r, ms * slow)),
  post = (url, headers, body) =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
const wrap = (t, by = '') => {
  const w = (process.stdout.columns || 80) - by.length - 1;
  return t.replace(new RegExp(`(.{1,${w}})(\\s+|$)`, 'g'), by + '$1\n').trimEnd();
};
const c = (n, t) => `\x1b[${n}m${t}\x1b[0m`;
let id = 0,
  turn = 0;
const mcp = async (method, params) =>
  await (await post(cfg.url, cfg.headers, { jsonrpc: '2.0', id: ++id, method, params })).json();
async function tool(name, args = {}) {
  const r = (await mcp('tools/call', { name, arguments: args })).result,
    t = r.content.map(x => x.text || `[${x.type}]`).join('\n');
  console.log(
    `${c(r.isError ? 31 : 32, '●')} blockplan ${c(1, name)}${args.id || args.block ? ` ${args.id || args.block}${args.state ? `, ${args.state}` : ''}` : ''}`,
  );
  if (r.isError) console.log(c(31, wrap(t, '  ')));
  await wait(250);
  if (process.env.FAKE_LOG)
    fs.appendFileSync(
      process.env.FAKE_LOG,
      JSON.stringify({ who, name, args, error: !!r.isError, text: t.slice(0, 3000) }) + '\n',
    );
  return { ok: !r.isError, t };
}
async function hook(ev, more) {
  const h = hooks[ev]?.[0].hooks[0];
  return (await post(h.url, h.headers, { hook_event_name: ev, cwd: process.cwd(), ...more })).json();
}
async function write(file, text) {
  const tool_input = { file_path: path.resolve(file) },
    d = (await hook('PreToolUse', { tool_name: 'Write', tool_input })).hookSpecificOutput;
  if (d?.permissionDecision === 'deny') {
    console.log(`${c(31, '●')} ${c(1, 'Write')} ${file}\n${c(31, wrap(d.permissionDecisionReason, '  '))}`);
    if (process.env.FAKE_LOG)
      fs.appendFileSync(
        process.env.FAKE_LOG,
        JSON.stringify({
          who,
          name: 'Write',
          args: { file },
          error: true,
          text: d.permissionDecisionReason,
        }) + '\n',
      );
    return false;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  console.log(`${c(32, '●')} ${c(1, 'Write')} ${file} ${c(90, `${text.trim().split('\n').length} lines`)}`);
  await hook('PostToolUse', { tool_name: 'Write', tool_input });
  await wait(300);
  return true;
}
const talk = async t => {
  console.log('\n' + wrap(t) + '\n');
  await wait(200);
};

const pin = (label, type, needs) => ({ id: label, label, type, ...(needs ? { needs } : {}) });
const LAYOUT = {
  sections: [
    { id: 'measure', name: 'Measure' },
    { id: 'decide', name: 'Decide' },
    { id: 'show', name: 'Show' },
  ],
  blocks: [
    {
      id: 'sensor',
      name: 'Sensor',
      section: 'measure',
      kind: 'image',
      what: 'Reads temperature and humidity every ten minutes.',
      gets: [],
      gives: [pin('reading', 'data')],
      files: ['blocks/sensor/'],
    },
    {
      id: 'cleanup',
      name: 'Clean up',
      section: 'measure',
      kind: 'image',
      what: 'Drops impossible values and rounds the rest.',
      gets: [pin('raw', 'data', ['celsius', 'humidity'])],
      gives: [pin('reading', 'data')],
      files: ['blocks/cleanup/'],
    },
    {
      id: 'history',
      name: 'History',
      section: 'decide',
      kind: 'table',
      what: 'Keeps readings and works out the change.',
      gets: [pin('reading', 'data', ['celsius'])],
      gives: [pin('trend', 'data')],
      files: ['blocks/history/', 'data/'],
    },
    {
      id: 'alerts',
      name: 'Frost alert',
      section: 'decide',
      kind: 'image',
      what: 'Decides whether frost is coming.',
      gets: [pin('trend', 'data', ['celsius', 'change'])],
      gives: [pin('alert', 'event')],
      files: ['blocks/alerts/'],
    },
    {
      id: 'page',
      name: 'Dashboard',
      section: 'show',
      kind: 'web',
      what: 'Shows the last readings on one page.',
      gets: [pin('trend', 'data')],
      gives: [],
      files: ['blocks/page/'],
    },
    {
      id: 'phone',
      name: 'Phone message',
      section: 'show',
      kind: 'phone',
      what: 'Tells you when frost is coming.',
      gets: [pin('alert', 'event', ['text'])],
      gives: [],
      files: ['blocks/phone/'],
    },
  ],
  wires: [
    { from: 'sensor.reading', to: 'cleanup.raw' },
    { from: 'cleanup.reading', to: 'history.reading' },
    { from: 'history.trend', to: 'alerts.trend' },
    { from: 'history.trend', to: 'page.trend' },
    { from: 'alerts.alert', to: 'phone.alert', when: { field: 'level', op: 'is', value: 'frost' } },
  ],
  shared: ['README.md', 'package.json'],
};
// Every block is a small program: one line of JSON in, one line of JSON out.
const io = body =>
  `const m = JSON.parse(require('fs').readFileSync(0, 'utf8'));\nconst d = m.data;\n${body}\n`;
const svg = (w, h, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="system-ui,Arial" font-size="13">${body}</svg>\n`;
const line = (f, w, h) =>
  Array.from({ length: 60 }, (_, i) => `${i ? 'L' : 'M'}${20 + (i * (w - 40)) / 59} ${f(i).toFixed(1)}`).join(
    '',
  );
const temp = i => 58 + 26 * Math.sin(i / 9) + 7 * Math.sin(i * 1.9),
  FILES = {
    'blocks/sensor/sensor.js': `// Stands in for the wire to a DHT22 until the board is connected.\nconst { data } = JSON.parse(require('fs').readFileSync(0, 'utf8'));\nconsole.log(JSON.stringify({ reading: data }));\n`,
    'blocks/sensor/sensor.svg': svg(
      216,
      122,
      `<rect x="78" y="14" width="60" height="76" fill="#fff" stroke="#161616" stroke-width="1.5"/>${[0, 1, 2, 3, 4].flatMap(r => [0, 1, 2].map(k => `<rect x="${86 + k * 16}" y="${22 + r * 12}" width="11" height="7" fill="none" stroke="#161616"/>`)).join('')}${[0, 1, 2, 3].map(k => `<path d="M${88 + k * 13} 90v18" stroke="#161616" stroke-width="2"/>`).join('')}<text x="150" y="56">DHT22</text>`,
    ),
    'blocks/cleanup/cleanup.js': io(
      `const ok = d.celsius > -60 && d.celsius < 60 && d.humidity >= 0 && d.humidity <= 100;\nconsole.log(JSON.stringify(ok ? { reading: { ...d, celsius: Math.round(d.celsius * 10) / 10 } } : {}));`,
    ),
    'blocks/cleanup/cleanup.svg': svg(
      216,
      122,
      `<path d="${line(temp, 216)}" fill="none" stroke="#bbb" stroke-width="1.5"/><path d="${line(i => 58 + 26 * Math.sin(i / 9), 216)}" fill="none" stroke="#161616" stroke-width="2"/>`,
    ),
    'data/history.csv': 'time,celsius\n06:00,9.1\n12:00,12.4\n18:00,7.8\n',
    'blocks/history/history.js': io(
      `const fs = require('fs'), f = 'data/history.csv';\nconst rows = fs.readFileSync(f, 'utf8').trim().split('\\n');\nconst before = +rows.at(-1).split(',')[1];\nrows.push((d.time || new Date().toISOString().slice(11, 16)) + ',' + d.celsius);\nfs.writeFileSync(process.env.BLOCKPLAN_TEST_DIR ? process.env.BLOCKPLAN_TEST_DIR + '/history.csv' : f, rows.join('\\n') + '\\n');\nconst drop = Math.round((d.celsius - before) * 10) / 10;\nconsole.log(JSON.stringify({ trend: { celsius: d.celsius, humidity: d.humidity, drop } }));`,
    ),
    'blocks/alerts/alerts.js': io(
      `const frost = d.celsius < 4 && d.change < -2;\nconsole.log(JSON.stringify({ alert: frost ? { level: 'frost', text: 'Frost tonight. It is ' + d.celsius + ' °C and falling.' } : { level: 'none', text: 'No frost' } }));`,
    ),
    'blocks/alerts/alerts.svg': svg(
      216,
      122,
      `<path d="M108 14L176 61L108 108L40 61z" fill="none" stroke="#161616" stroke-width="1.5"/><text x="108" y="58" text-anchor="middle">under 4 °C</text><text x="108" y="75" text-anchor="middle">and falling?</text>`,
    ),
    'blocks/page/index.html': `<!doctype html><meta charset="utf-8"><title>Weather station</title>
<style>body{margin:0;padding:48px 60px;font:20px system-ui;color:#1d2b24;background:#fff}h1{font-size:40px;margin:0}b{font-size:120px;font-weight:600;letter-spacing:-3px}svg{width:100%;height:300px}path{fill:none;stroke:#24704a;stroke-width:4}text{font-size:15px;fill:#5a675f}</style>
<h1>Balcony</h1><b id="now"></b><svg id="g" viewBox="0 0 1000 300" preserveAspectRatio="none"></svg>
<script>
fetch('../../data/history.csv').then(r => r.text()).then(t => {
  const r = t.trim().split('\\n').slice(1).map(l => l.split(',')), y = v => 260 - (v + 5) * 11, x = i => (i * 1000) / Math.max(1, r.length - 1);
  now.textContent = r.at(-1)[1] + ' °C';
  g.innerHTML = '<path d="' + r.map((p, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(+p[1])).join('') + '"/>';
});
</script>
`,
    'blocks/phone/message.js': io(
      `require('fs').writeFileSync('blocks/phone/last.json', JSON.stringify(d));\nconsole.log('{}');`,
    ),
    'blocks/phone/last.json': '{"text":"Nothing yet"}',
    'blocks/phone/index.html': `<!doctype html><meta charset="utf-8"><title>Message</title><style>body{margin:0;padding:90px 20px;font:18px system-ui;background:#e8ece9}div{padding:18px 20px;border-radius:14px;background:#fff}small{color:#5a675f}</style><div><small>Weather station</small><p id="t"></p></div><script>fetch('last.json').then(r=>r.json()).then(d=>{t.textContent=d.text})</script>\n`,
  };
const RUNS = {
    sensor: 'sensor/sensor.js',
    cleanup: 'cleanup/cleanup.js',
    history: 'history/history.js',
    alerts: 'alerts/alerts.js',
    phone: 'phone/message.js',
  },
  LOOK = {
    sensor: 'blocks/sensor/sensor.svg',
    cleanup: 'blocks/cleanup/cleanup.svg',
    history: 'data/history.csv',
    alerts: 'blocks/alerts/alerts.svg',
    page: 'blocks/page/index.html',
    phone: 'blocks/phone/index.html',
  };

const TESTS = [
  {
    name: 'A cold evening',
    at: 'sensor.reading',
    data: { celsius: 2.44, humidity: 81, time: '22:00' },
    expect: [
      { at: 'phone.alert', has: { level: 'frost' } },
      { at: 'page.trend', has: { celsius: 2.4 } },
    ],
  },
  {
    name: 'A broken reading',
    at: 'cleanup.raw',
    data: { celsius: 900, humidity: 40 },
    expect: [{ at: 'cleanup.raw', has: { celsius: 900 } }],
  },
];
const RAIN = {
  id: 'rain',
  name: 'Rain gauge',
  section: 'measure',
  kind: 'image',
  what: 'Counts bucket tips and turns them into millimetres.',
  gets: [pin('tips', 'data', ['tips'])],
  gives: [pin('rainfall', 'data')],
  files: ['blocks/rain/'],
};
const send = (block, task, model) => tool('send_agent', { block, task, ...(model ? { model } : {}) });
const steps = [
  async () => {
    await talk('Two questions first. What should it warn you about, and where do you want to see it?');
    if (!clean) await write('index.html', 'too early'); // refused: nothing is approved yet
  },
  async () => {
    if (!clean) await tool('propose_layout', LAYOUT); // refused: nothing is agreed yet
    await tool('start_work', {
      title: 'Weather station',
      assumed: ['One phone gets the warning'],
      later: ['Rain gauge'],
      blocks: [],
      kind: 'new',
      problem:
        'You have plants on a balcony and lose some of them to surprise frost. You want one small sensor outside, a page that shows the last readings, and a message on your phone before it freezes.',
      parts: [
        'Read temperature and humidity every ten minutes',
        'Keep the readings',
        'Warn your phone when frost is coming',
        'Show the readings on one page',
      ],
      leave_out: ['Forecasts from the internet', 'More than one sensor'],
    });
    await talk('That is how I understand it. Is it right?');
  },
  async () => {
    if (!clean) await tool('propose_layout', LAYOUT); // refused: no similar projects yet
    await tool('save_similar', {
      projects: [
        {
          name: 'WeeWX',
          url: 'https://github.com/weewx/weewx',
          borrow:
            'Readings pass through separate services in a fixed order: correct, check quality, then archive.',
        },
        {
          name: 'Home Assistant',
          url: 'https://github.com/home-assistant/core',
          borrow: 'Sensors only report. Automations decide, and notifications are their own part.',
        },
      ],
    });
    if (!clean)
      await tool('propose_layout', {
        ...LAYOUT,
        wires: [...LAYOUT.wires.slice(0, 4), { from: 'alerts.alert', to: 'page.trend' }],
      }); // refused: types don't match
    await tool('propose_layout', LAYOUT);
    await talk(
      'Six blocks in three sections. Measuring, deciding and showing stay apart, as in both projects, so you can change the sensor without touching the alert. Approve it, or tell me what to change.',
    );
  },
  async () => {
    if (!clean) await write('notes.txt', 'nobody owns this'); // refused: belongs to no block
    await send(
      'sensor',
      'Read the DHT22 and give one reading. Use a stand-in until the board is connected.',
      'sonnet',
    );
    await send('cleanup', 'Drop impossible values and round to one decimal.', 'sonnet');
    await send(
      'history',
      'Keep every reading in data/history.csv and give the change since the last one.',
      'sonnet',
    );
    if (!clean) await send('alerts', 'too many at once'); // refused: three are working
    await tool('wait_for_agents');
    await send('alerts', 'Warn when it is under 4 °C and falling by more than 2.', 'opus');
    await send('page', 'Show the current temperature and a line of the last readings.', 'sonnet');
    await send('phone', 'Show the message as it looks on a phone.', 'haiku');
    await tool('wait_for_agents');
    await tool('show_page', { page: 'blocks/page/index.html' });
    await tool('look', { page: 'blocks/page/index.html' });
    await tool('set_tests', { tests: TESTS });
    if (!clean) await tool('finish_work', { summary: 'too early' }); // refused: no test has passed
    await talk('All six blocks work alone. Two tests are under the map. Run them when you like.');
  },
  async () => {
    await tool('read_test_log');
    await talk(
      'Frost alert needs "change", but History calls that number "drop". I am asking its agent to rename it.',
    );
    await send('history', 'Rename "drop" to "change". Frost alert expects that name.');
    await tool('wait_for_agents');
    await talk('Fixed. Run the test again.');
  },
  async () => {
    const r = await tool('finish_work', {
      summary: 'One sensor, frost warnings on your phone and a page with the readings.',
    });
    await talk(r.ok ? 'The first version is done. What would you like next?' : 'Not finished yet.');
  },
  async () => {
    await tool('start_work', {
      title: 'Add a rain gauge',
      assumed: [],
      blocks: ['page'],
      kind: 'change',
      problem:
        'You want to know how much rain fell overnight, so you can skip watering. The number belongs on the page you already have.',
      parts: ['Count the rain in millimetres', 'Show the total since midnight on the dashboard'],
      leave_out: ['Watering the plants automatically'],
    });
    await talk('Is that what you want?');
  },
  async () => {
    const change = { add_blocks: [RAIN], add_wires: [{ from: 'rain.rainfall', to: 'page.rainfall' }] };
    if (!clean) await tool('propose_change', change); // refused: look at a similar project first
    await tool('save_similar', {
      projects: [
        {
          name: 'WeeWX',
          url: 'https://github.com/weewx/weewx/wiki',
          borrow: 'Rain is stored as the amount since the last reading, so a restart never counts it twice.',
        },
      ],
    });
    await tool('propose_change', change);
    await talk('One new block next to the sensor, wired to the dashboard. Nothing else changes. Approve it?');
  },
  async () => {
    await send('rain', 'Turn bucket tips into millimetres, 0.2794 each.', 'sonnet');
    await send('page', 'Show the rain since midnight next to the temperature.');
    await tool('wait_for_agents');
    await tool('set_tests', {
      tests: [
        ...TESTS,
        {
          name: 'A wet night',
          at: 'rain.tips',
          data: { tips: 18 },
          expect: [{ at: 'page.rainfall', has: { mm: 5 } }],
        },
      ],
    });
    await talk('The rain gauge is on the page. There is a new test, A wet night.');
  },
];
// What a block's own agent does with a message.
async function builder(said) {
  const has = f => fs.existsSync(f),
    page = 'blocks/page/index.html';
  if (/rename/i.test(said)) {
    const f = 'blocks/history/history.js';
    await write(f, fs.readFileSync(f, 'utf8').replace(/drop/g, 'change'));
    await tool('update_block', { state: 'built', note: 'Renamed "drop" to "change"' });
    return tool('report', { summary: 'History now gives "change".' });
  }
  if (/bigger/i.test(said)) {
    await write(page, fs.readFileSync(page, 'utf8').replace('font-size:120px', 'font-size:190px'));
    await tool('update_block', { state: 'built', note: 'Bigger temperature' });
    return talk('The temperature is much larger now. The line below it kept its size.');
  }
  if (who === 'page' && has(page)) {
    await write(
      page,
      fs
        .readFileSync(page, 'utf8')
        .replace('<svg id', '<p id="rain">5.0 mm of rain since midnight</p><svg id'),
    );
    await tool('update_block', { state: 'built', note: 'Shows the rain since midnight' });
    return tool('report', { summary: 'The page shows the rain.' });
  }
  if (who === 'rain') {
    await write(
      'blocks/rain/rain.js',
      io(`console.log(JSON.stringify({ rainfall: { mm: Math.round(d.tips * 2.794) / 10 } }));`),
    );
    await write(
      'blocks/rain/rain.svg',
      svg(
        216,
        122,
        `<path d="M72 18h72l-26 34v14h-20V52z" fill="none" stroke="#161616" stroke-width="1.5"/><path d="M80 96l28-14 28 14z" fill="none" stroke="#161616" stroke-width="1.5"/><path d="M108 82v26" stroke="#161616" stroke-width="1.5"/>`,
      ),
    );
    await tool('update_block', {
      state: 'built',
      note: 'First version',
      preview: 'blocks/rain/rain.svg',
      run: { cmd: 'node blocks/rain/rain.js' },
    });
    return tool('report', { summary: 'Rain gauge gives millimetres.' });
  }
  if (who === 'sensor' && !clean) {
    if (!clean) await write('blocks/page/index.html', 'not mine'); // refused: another block's file
    if (!clean) await tool('update_block', { state: 'built' }); // refused: no way to run, no picture
    if (!clean) await tool('send_agent', { block: 'page', task: 'no' }); // refused: only the lead can
  }
  for (const f of Object.keys(FILES).filter(
    f => f.startsWith(`blocks/${who}/`) || (who === 'history' && f.startsWith('data/')),
  ))
    await write(f, FILES[f]);
  await wait(1200);
  await tool('update_block', {
    state: 'built',
    note: 'First version',
    preview: LOOK[who],
    ...(RUNS[who] ? { run: { cmd: 'node blocks/' + RUNS[who] } } : {}),
  });
  await tool('report', { summary: 'It works alone.' });
}

(async () => {
  await mcp('initialize', { protocolVersion: '2025-06-18' });
  const { tools } = (await mcp('tools/list')).result;
  console.log(c(1, 'Stand-in for Claude Code') + c(90, `  ${tools.length} Blockplan tools`));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '\n> ' });
  const answer = async l => {
    const h = await hook('UserPromptSubmit', { prompt: l });
    if (process.env.FAKE_LOG)
      fs.appendFileSync(
        process.env.FAKE_LOG,
        JSON.stringify({ who, prompt: l, told: h.hookSpecificOutput?.additionalContext }) + '\n',
      );
    if (/hit the limit/.test(l)) return hook('StopFailure', { error: 'rate_limit' });
    if (who === 'lead' && /language flashcards|send a text to my neighbor/.test(l)) {
      const far = /flashcards/.test(l);
      await tool('check_scope', {
        title: far ? 'Language flashcards' : 'Tell the neighbor',
        asked: far
          ? 'An app that teaches you Spanish with flashcards.'
          : 'Your neighbor should get the frost warning on their phone too.',
        parts: far ? ['Make flashcards', 'Quiz you every day'] : ['Send the warning to a second number'],
        serves: 0,
        left_out: 0,
        replaces: 0,
        new_blocks: far ? 2 : 0,
        blocks: far ? [] : ['phone'],
        needs: far ? [] : ['a text message service'],
        other_product: far,
      });
      await talk('That is outside what we agreed. You can choose what happens to it on the map.');
      return hook('Stop', {});
    }
    if (/saved for later|^Never mind/.test(l)) {
      await talk('Fine. Carrying on.');
      return hook('Stop', {});
    }
    if (/then I press Esc/.test(l)) return hook('Interrupt', { source: 'user', reason: 'stop' });
    if (/take an hour/.test(l)) return new Promise(() => {});
    if (/^Add a test/.test(l)) {
      await tool('set_tests', {
        tests: [
          {
            name: 'A warm day',
            at: 'sensor.reading',
            data: { celsius: 24, humidity: 40, time: '14:00' },
            expect: [{ at: 'alerts.trend', has: { celsius: 24 } }],
          },
        ],
      });
    } else if (/cut off/.test(l)) await talk('Carrying on from the files I saved.');
    else if (who !== 'lead') await builder(l);
    else if (steps[turn]) await steps[turn++]();
    else console.log('That is everything I can do.');
    await hook('Stop', {});
  };
  rl.prompt();
  if (first) {
    console.log(first);
    await answer(first);
    rl.prompt();
  }
  for await (const l of rl) {
    if (!l.trim()) continue;
    await answer(l);
    rl.prompt();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
