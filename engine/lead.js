'use strict';
// The lead: your own Claude Code in a real terminal, plus the structure it has to follow. Blockplan gives it
// tools to work on the map, and hooks refuse anything that comes too early or lands outside a block.
const crypto = require('crypto'),
  fs = require('fs'),
  path = require('path');
const { fail, slug, writeAtomic, inside } = require('./util');
const { cleanMap, withPins, owns, TYPES, STATES, OPS, LOCAL } = require('./map');
const { findClaude, command } = require('./claude');
const { runTest, commands } = require('./rig');
const { AgentProject } = require('./agents');

const STAGES = ['problem', 'similar', 'layout', 'build', 'test'];
const RULES = `You are the lead agent inside Blockplan, a desktop IDE. The user talks to you in this terminal and watches a map of the project beside it. Blockplan runs every project through five stages, in order, and its tools refuse work that belongs to a later stage.

1. Problem. Ask what they want to build. Then ask the few questions whose answers would change the design, with AskUserQuestion. Never ask about settings: saving copies, permissions and how far to go on your own are already decided. When you understand it, say the problem back in plain words with state_problem: who it is for, what it has to do, and what you are leaving out. The user confirms it on the map or by replying.
2. Similar projects. Search the web before you design anything. Find real, maintained projects that solve the same kind of problem or a large piece of it, open their repositories or docs, and read how the code is divided. Look for the common split, what each part owns, how the parts talk, and what people regret. Record at least two with save_similar and say what you will borrow from each. Prefer boring, proven structure to something clever.
3. Layout. Turn that into sections and blocks with propose_layout. One block does one job and owns its own files. Every block says what it gets and gives, through typed pins. Wires join pins of the same type. If two blocks always change together, make them one. The user approves it or tells you what to change, and you propose again.
4. Build. Only after approval. Build in the order the data flows. Set a block to "building" with update_block when you start it, and give it a preview as early as possible, because the user watches that picture change on the map: a page, a rendered image, an STL, a chart, an SVG. If the block has nothing visual, draw a small SVG or HTML of its structure and keep it current. Every file has to belong to a block or be listed as shared. For independent blocks you can use subagents, one block each. Mark a block "built" once it works alone.
5. Test. Agree on test cases with the user, then save them with set_tests. A test puts real data on one pin, Blockplan runs each block it reaches, and passes the real output along the wires. So every block that gives something needs a way to run:
   {"cmd":"python blocks/maker.py"} receives one line of JSON on stdin, {"pin":"events","data":{...},"have":{...latest data on each pin}}, and prints one line of JSON, {"new-jobs":{...}}. Print {} when it is waiting for another pin.
   {"url":"http://localhost:3000/api/jobs"} receives the data as a POST and answers with JSON.
   {"give":{...}} is a stand-in with a fixed answer, for hardware or a paid service. Use it only when the real thing can't run here, and say so.
   A test has to give the same answer twice. During one, BLOCKPLAN_TEST_DIR names an empty folder: a block that saves something saves it there instead, and never sends real messages.
   Test results are never sent to you. When the user asks about one, read it with read_test_log.

For anything with a page, start its dev server, open it with show_page so the user can use it in Blockplan's browser, and check your own work with look. Keep replies short: the map already shows the structure.`;

const S = { type: 'string' },
  list = items => ({ type: 'array', items }),
  obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
const PIN = obj(
    {
      id: S,
      label: S,
      type: { enum: TYPES },
      needs: { ...list(S), description: 'Fields the data must have' },
    },
    ['label', 'type'],
  ),
  RUN = {
    type: 'object',
    properties: { cmd: S, url: S, give: { type: 'object' } },
    description: 'How a test runs this block. Exactly one of cmd, url or give.',
  },
  WHEN = obj({ field: S, op: { enum: OPS }, value: S }),
  WIRE = obj(
    {
      from: { ...S, description: 'block.pin that gives' },
      to: { ...S, description: 'block.pin that gets' },
      when: WHEN,
    },
    ['from', 'to'],
  ),
  KIND = { enum: ['web', 'phone', 'cad', 'image', 'code', 'doc', 'table'] },
  BLOCK = obj(
    {
      id: S,
      name: { ...S, description: '1 to 3 plain words' },
      what: { ...S, description: 'One short sentence: the one job it does' },
      section: S,
      kind: KIND,
      gets: list(PIN),
      gives: list(PIN),
      files: { ...list(S), description: 'Folders (ending in /) or files it owns' },
    },
    ['id', 'name', 'what', 'section', 'gets', 'gives', 'files'],
  );
const TOOLS = {
  status: ['Where the project stands: stage, map, blocks, tests, and what comes next.', obj({})],
  state_problem: [
    'Stage 1. Say the problem back to the user in plain words, on the map. They confirm or correct it.',
    obj({ name: S, problem: S, parts: list(S), leave_out: list(S) }, [
      'name',
      'problem',
      'parts',
      'leave_out',
    ]),
  ],
  save_similar: [
    'Stage 2. Record the real projects you read and what you will borrow from each. Needs at least two.',
    obj({ projects: list(obj({ name: S, url: S, borrow: S })) }),
  ],
  propose_layout: [
    'Stage 3. Draw the sections, blocks and wires on the map for the user to approve.',
    obj(
      {
        sections: list(obj({ id: S, name: S })),
        blocks: list(BLOCK),
        wires: list(WIRE),
        shared: { ...list(S), description: 'Files no single block owns, such as package.json or README.md' },
      },
      ['sections', 'blocks', 'wires'],
    ),
  ],
  change_layout: [
    'After approval: small changes to the map. The user sees each one.',
    obj(
      {
        why: S,
        add_sections: list(obj({ id: S, name: S })),
        add_blocks: list(BLOCK),
        remove_blocks: list(S),
        add_wires: list(WIRE),
        remove_wires: list(WIRE),
        move: list(obj({ block: S, section: S })),
        shared: list(S),
      },
      ['why'],
    ),
  ],
  update_block: [
    'Keep a block current: its state, picture, files, pins and how it runs in a test.',
    obj(
      {
        id: S,
        state: { enum: STATES },
        note: { ...S, description: 'One line for its change log: what changed' },
        what: S,
        kind: KIND,
        preview: { ...S, description: 'File in the project, or a localhost address, that shows it best' },
        files: list(S),
        gets: list(PIN),
        gives: list(PIN),
        run: RUN,
      },
      ['id'],
    ),
  ],
  set_tests: [
    'Stage 5. Save the test cases agreed with the user. Replaces the list.',
    obj({
      tests: list(
        obj({
          name: S,
          at: { ...S, description: 'block.pin where the data goes in' },
          data: { type: 'object' },
          expect: list(obj({ at: S, has: { type: 'object' } })),
        }),
      ),
    }),
  ],
  run_test: ['Run one test and return its log.', obj({ name: S })],
  read_test_log: ['Read the last test run: what went into and came out of every block.', obj({})],
  show_page: [
    "Open a page in Blockplan's browser, beside the map.",
    obj({ page: { ...S, description: 'A localhost address or an html file in the project' } }),
  ],
  look: [
    'See a page as a picture, to check your own work.',
    obj({ page: S, width: { type: 'number' }, height: { type: 'number' } }, ['page']),
  ],
};
// These only draw or read. The rest start something or change an approved map, so Claude Code asks you first.
const FREE = [
  'status',
  'state_problem',
  'save_similar',
  'propose_layout',
  'update_block',
  'set_tests',
  'read_test_log',
  'show_page',
  'look',
];
const YES =
  /^\s*(y|yes|yep|yeah|yup|ok|okay|sure|approved?|confirm(ed)?|correct|exactly|perfect|looks? (good|great|right)|sounds? (good|great|right)|that'?s (right|it|correct)|go( ahead)?|do it|ship it|build it|lgtm)\b(?!.*\b(but|except|instead|change|don'?t|not|also|add|and|could|can)\b)/i;

class LeadProject extends AgentProject {
  get lead() {
    return (this.saved.lead ||= {});
  }
  // The stage follows from what exists. Nobody sets it by hand.
  stage() {
    const l = this.lead;
    if (!this.drawn && this.map.blocks.length)
      return this.map.blocks.every(b => b.state === 'built') ? 'test' : 'build';
    return !l.brief || l.brief.wait ? 'problem' : !l.brief.similar?.length ? 'similar' : 'layout';
  }
  guide() {
    const l = this.lead,
      stage = this.stage();
    return {
      stage,
      stages: STAGES,
      brief: l.brief || this.map.brief || null,
      ask: stage === 'problem' && l.brief ? 'problem' : l.draft ? 'layout' : null,
      draft: l.draft || null,
      busy: !!this.busyLead,
      on: !!this.pty,
      found: !!findClaude(this.eng.claude),
      run: this.lastRun || null,
      allow: this.allow || [],
    };
  }
  // A block's picture reloads when one of its own files changes, and after a test ran it.
  view() {
    const o = super.view();
    for (const id in o) o[id].ver += '.' + (this.bumps?.[id] || 0);
    return o;
  }
  bump(id) {
    (this.bumps ||= {})[id] = (this.bumps[id] || 0) + 1;
  }
  snapshot() {
    return { ...super.snapshot(), map: withPins(structuredClone(this.map)), guide: this.guide() };
  }
  tellGuide() {
    this.save();
    this.eng.emit(this, { type: 'guide', guide: this.guide() });
  }
  hint() {
    const l = this.lead;
    return {
      problem: l.brief
        ? 'Stage 1 of 5, Problem. Your summary is on the map. Wait for the user to confirm or correct it.'
        : 'Stage 1 of 5, Problem. Ask what matters, then say the problem back with state_problem. No files or commands yet.',
      similar:
        'Stage 2 of 5, Similar projects. The user confirmed the problem. Search the web and read at least two real projects, then call save_similar. No files or commands yet.',
      layout: l.draft
        ? 'Stage 3 of 5, Layout. Your layout is on the map. Wait for the user to approve it or say what to change.'
        : 'Stage 3 of 5, Layout. Draw it with propose_layout, using the structure you found. No files or commands yet.',
      build: `Stage 4 of 5, Build. ${this.map.blocks.filter(b => b.state === 'built').length} of ${this.map.blocks.length} blocks are built. Keep each block's state and preview current with update_block.`,
      test: `Stage 5 of 5, Test. Every block is built. ${this.map.tests?.length ? `There are ${this.map.tests.length} tests.` : 'Agree on test cases with the user, then save them with set_tests.'}`,
    }[this.stage()];
  }

  // ---- your side: confirm, approve, type
  async agree(byHand) {
    const l = this.lead,
      what = this.guide().ask;
    if (!what) throw fail('There is nothing to approve right now.', 409);
    if (what === 'problem') delete l.brief.wait;
    else {
      const { wait, ...brief } = l.brief;
      await this.setMap({ ...l.draft, name: brief.name, goal: brief.problem, brief });
      delete l.draft;
    }
    this.tellGuide();
    if (byHand && this.pty && !this.busyLead)
      this.type(
        what === 'problem' ? "Yes, that's the problem." : 'I approve this layout. Start building.',
        true,
      );
    return { stage: this.stage() };
  }
  type(text, enter) {
    if (!this.pty) throw fail('Claude Code is not running.', 409);
    this.pty.write(String(text));
    // Claude Code reads a fast burst as a paste, so Enter has to arrive on its own.
    if (enter) setTimeout(() => this.pty?.write('\r'), 120);
  }

  // ---- the terminal
  async startLead({ cols = 100, rows = 30, fresh } = {}) {
    if (this.pty) return;
    const bin = findClaude(this.eng.claude);
    if (!bin)
      throw fail(
        'Claude Code was not found on this computer. Install it, sign in, then restart Blockplan.',
        409,
      );
    const l = this.lead,
      dir = path.join(this.eng.data, 'lead', this.id),
      key = (this.leadKey = crypto.randomBytes(24).toString('hex')),
      at = `${this.eng.origin()}/lead/${this.id}`,
      headers = { Authorization: `Bearer ${key}` },
      hook = (event, matcher) => ({
        [event]: [
          {
            ...(matcher ? { matcher } : {}),
            hooks: [{ type: 'http', url: `${at}/hook`, headers, timeout: 20, onFailure: 'block' }],
          },
        ],
      });
    if (fresh) delete l.sid;
    const old = l.sid;
    l.sid ||= crypto.randomUUID();
    const file = (n, v) => writeAtomic(path.join(dir, n), typeof v === 'string' ? v : JSON.stringify(v));
    await Promise.all([
      file('rules.md', RULES),
      file('mcp.json', {
        mcpServers: { blockplan: { type: 'http', url: `${at}/mcp`, headers, alwaysLoad: true } },
      }),
      file('settings.json', {
        hooks: {
          ...hook('PreToolUse', 'Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell'),
          ...hook('PostToolUse', 'Write|Edit|MultiEdit'),
          ...hook('UserPromptSubmit'),
          ...hook('Stop'),
        },
      }),
    ]);
    const c = command(bin, [
      '--mcp-config',
      path.join(dir, 'mcp.json'),
      '--settings',
      path.join(dir, 'settings.json'),
      '--append-system-prompt-file',
      path.join(dir, 'rules.md'),
      '--allowedTools',
      [...FREE.map(t => 'mcp__blockplan__' + t), 'WebSearch'].join(','),
      ...(old ? ['--resume', old] : ['--session-id', l.sid]),
    ]);
    const p = (this.pty = require('node-pty').spawn(c.file, c.args, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: this.root,
      env: { ...c.env, COLORTERM: 'truecolor', TERM_PROGRAM: 'Blockplan' },
    }));
    this.screen = '';
    const began = Date.now();
    p.onData(d => {
      this.screen = (this.screen + d).slice(-300000);
      this.eng.emit(this, { type: 'term', d });
    });
    p.onExit(({ exitCode }) => {
      if (this.pty !== p) return;
      this.pty = null;
      this.busyLead = false;
      // The saved conversation can be gone, for example if it never got a first message. Start a new one.
      if (old && exitCode && Date.now() - began < 8000) return this.startLead({ cols, rows, fresh: true });
      this.eng.emit(this, { type: 'term', d: '\r\n', end: exitCode });
      this.tellGuide();
    });
    this.tellGuide();
  }
  stopLead() {
    const p = this.pty;
    this.pty = null;
    try {
      p?.kill();
    } catch {}
  }

  // ---- hooks: what Claude Code is about to do, and whether the structure allows it
  blockOf(file) {
    const rel = path.relative(this.root, path.resolve(this.root, String(file || ''))).replace(/\\/g, '/');
    if (rel.startsWith('..') || path.isAbsolute(rel)) return { rel, out: true };
    return {
      rel,
      block: this.map.blocks.find(b => owns(b, rel)),
      shared: (this.map.shared || []).some(s => (s.endsWith('/') ? rel.startsWith(s) : rel === s)),
    };
  }
  async hook(e) {
    const ev = e.hook_event_name,
      say = o => ({ hookSpecificOutput: { hookEventName: ev, ...o } }),
      file = e.tool_input?.file_path || e.tool_input?.notebook_path;
    if (ev === 'UserPromptSubmit') {
      this.busyLead = true;
      if (this.guide().ask && String(e.prompt).length < 80 && YES.test(e.prompt)) await this.agree();
      else this.tellGuide();
      return say({ additionalContext: this.hint() });
    }
    if (ev === 'Stop') {
      this.busyLead = false;
      this.tellGuide();
      return {};
    }
    if (ev === 'PreToolUse') {
      const no = why => say({ permissionDecision: 'deny', permissionDecisionReason: why });
      if (['problem', 'similar', 'layout'].includes(this.stage()))
        return no(`Blockplan: too early for ${file ? 'writing files' : 'commands'}. ${this.hint()}`);
      if (!file) return {};
      const w = this.blockOf(file);
      if (w.out || w.block || w.shared) return {}; // outside the project, Claude Code's own rules apply
      return no(
        `Blockplan: ${w.rel} doesn't belong to any block. Give it to one with update_block (files), or list it as shared with change_layout.`,
      );
    }
    if (ev === 'PostToolUse') {
      const b = file && this.blockOf(file).block;
      if (b) {
        this.bump(b.id);
        if (b.state !== 'building')
          await this.edit(m => (m.blocks.find(x => x.id === b.id).state = 'building'));
        this.eng.emit(this, { type: 'touch', block: b.id, file: path.basename(file) });
      }
    }
    return {};
  }

  // ---- the map, changed one step at a time so two agents can't overwrite each other
  edit(fn) {
    return this.serial(async () => {
      const m = withPins(structuredClone(this.map)),
        out = fn(m);
      await this.setMap(m);
      this.tellGuide();
      return out;
    });
  }
  // Everything a layout has to get right before you're asked to look at it.
  check_(m) {
    const bad = [],
      B = Object.fromEntries(m.blocks.map(b => [b.id, b]));
    for (const l of m.links) {
      const o = B[l.from]?.gives.find(p => p.id === l.out),
        i = B[l.to]?.gets.find(p => p.id === l.in);
      if (!o) bad.push(`${l.from}.${l.out} isn't a pin that gives anything.`);
      else if (!i) bad.push(`${l.to}.${l.in} isn't a pin that gets anything.`);
      else if (o.type !== i.type)
        bad.push(
          `${l.from}.${l.out} is ${o.type} but ${l.to}.${l.in} is ${i.type}. Wires join pins of the same type.`,
        );
    }
    for (const b of m.blocks) {
      if (m.blocks.length > 1 && !m.links.some(l => l.from === b.id || l.to === b.id))
        bad.push(`${b.name} isn't connected to anything.`);
      if (!b.files.length) bad.push(`${b.name} owns no files. Say which folder it will live in.`);
    }
    const own = {};
    for (const b of m.blocks) for (const f of b.files) (own[f] ||= []).push(b.name);
    for (const [f, l] of Object.entries(own)) if (l.length > 1) bad.push(`${l.join(' and ')} both own ${f}.`);
    if (bad.length) throw fail('Fix these first:\n- ' + bad.slice(0, 20).join('\n- '));
    return m;
  }
  wire(w) {
    const [from, out] = String(w.from).split('.').map(slug),
      [to, i] = String(w.to).split('.').map(slug);
    return { from, out, to, in: i, label: '', ...(w.when ? { when: w.when } : {}) };
  }
  page(p) {
    if (LOCAL.test(p)) return p;
    if (/^[a-z]+:/i.test(p))
      throw fail('Only pages on this computer: a localhost address or a file in the project.');
    const f = inside(this.root, p);
    if (!fs.existsSync(f)) throw fail(`${p} doesn't exist yet.`);
    return `${this.eng.origin()}/raw/${this.key}/${this.id}/main/${p.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/')}`;
  }
  async test(id, byHand, allow) {
    const t = this.map.tests?.find(x => x.id === slug(id));
    if (!t) throw fail(`There is no test called ${id}.`, 404);
    if (this.testing) throw fail('A test is already running.', 409);
    const ok = (this.saved.okRuns ||= []),
      need = commands(this.map, t).filter(c => !ok.includes(c));
    if (need.length && byHand && allow) ok.push(...need);
    else if (need.length) {
      this.allow = need;
      this.tellGuide();
      if (byHand) return { allow: need };
      throw fail(
        `The user has to allow these commands once, in the Tests panel under the map, before a test can start them:\n${need.join('\n')}`,
      );
    }
    this.allow = [];
    this.testing = true;
    this.tellGuide();
    try {
      return await runTest(withPins(structuredClone(this.map)), t, this.root, run => {
        this.lastRun = run;
        if (run.done) {
          for (const s of run.steps) this.bump(s.block);
          this.eng.emit(this, { type: 'blocks', blocks: this.view() });
        }
        this.eng.emit(this, { type: 'run', run });
      });
    } finally {
      this.testing = false;
    }
  }
  async call(name, a = {}) {
    const l = this.lead,
      stage = this.stage(),
      text = v => [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 1) }],
      early = need => {
        if (STAGES.indexOf(stage) < STAGES.indexOf(need)) throw fail(`Not yet. ${this.hint()}`);
      };
    if (name === 'status') {
      const g = this.guide();
      return text({
        next: this.hint(),
        brief: g.brief,
        map: this.drawn ? 'Nothing is on the map yet.' : withPins(structuredClone(this.map)),
        ...(this.drawn && (await this.files()).length
          ? {
              note: 'This folder already has files. Read them before stage 3 and design around what is there.',
            }
          : {}),
      });
    }
    if (name === 'state_problem') {
      if (['build', 'test'].includes(stage))
        throw fail('The layout is already approved. Use change_layout instead.');
      if (String(a.problem || '').length < 40) throw fail('Say it in a few full sentences.');
      l.brief = {
        name: a.name,
        problem: a.problem,
        parts: a.parts,
        leave_out: a.leave_out,
        similar: [],
        wait: true,
      };
      delete l.draft;
      this.tellGuide();
      return text('It is on the map. Stop here and wait for the user to confirm or correct it.');
    }
    if (name === 'save_similar') {
      early('similar');
      if (['build', 'test'].includes(stage)) throw fail('The layout is already approved.');
      const ok = (a.projects || []).filter(p => /^https?:\/\//.test(p.url) && p.name && p.borrow);
      if (new Set(ok.map(p => p.url)).size < 2)
        throw fail(
          'Record at least two real projects, each with its address and what you will borrow from it.',
        );
      l.brief.similar = ok.slice(0, 8);
      this.tellGuide();
      return text('Saved. Now draw the layout with propose_layout.');
    }
    if (name === 'propose_layout') {
      early('layout');
      if (['build', 'test'].includes(stage))
        throw fail('The layout is already approved. Use change_layout instead.');
      l.draft = this.check_(
        withPins(
          cleanMap({
            name: l.brief.name,
            goal: l.brief.problem,
            groups: a.sections,
            blocks: (a.blocks || []).map(b => ({ ...b, group: b.section, state: 'planned' })),
            links: (a.wires || []).map(w => this.wire(w)),
            shared: a.shared || [],
          }),
        ),
      );
      this.tellGuide();
      return text(
        'It is on the map for the user to look at. Tell them in two or three sentences why it is split this way and what you borrowed. Then stop and wait for their approval.',
      );
    }
    if (name === 'change_layout') {
      early('build');
      await this.edit(m => {
        const drop = new Set((a.remove_blocks || []).map(slug));
        m.groups.push(...(a.add_sections || []));
        m.blocks = m.blocks.filter(b => !drop.has(b.id));
        m.blocks.push(...(a.add_blocks || []).map(b => ({ ...b, group: b.section, state: 'planned' })));
        for (const x of a.move || []) {
          const b = m.blocks.find(b => b.id === slug(x.block));
          if (!b) throw fail(`There is no block called ${x.block}.`);
          b.group = x.section;
        }
        const gone = (a.remove_wires || []).map(w => this.wire(w)),
          same = (x, y) => x.from === y.from && x.to === y.to && x.out === y.out && x.in === y.in;
        m.links = m.links.filter(k => !drop.has(k.from) && !drop.has(k.to) && !gone.some(g => same(g, k)));
        m.links.push(...(a.add_wires || []).map(w => this.wire(w)));
        m.groups = m.groups.filter(g => m.blocks.some(b => slug(b.group) === slug(g.id)));
        if (a.shared) m.shared = [...new Set([...(m.shared || []), ...a.shared])];
        const clean = this.check_(withPins(cleanMap(m)));
        Object.assign(m, clean);
      });
      return text('Done. The map shows it.');
    }
    if (name === 'update_block') {
      early('build');
      const said = await this.edit(m => {
        const b = m.blocks.find(x => x.id === slug(a.id));
        if (!b)
          throw fail(`There is no block called ${a.id}. Blocks: ${m.blocks.map(x => x.id).join(', ')}.`);
        for (const k of ['what', 'kind', 'preview', 'gets', 'gives', 'run', 'state'])
          if (a[k] !== undefined) b[k] = a[k];
        if (a.files) b.files = [...new Set([...b.files, ...a.files])];
        if (a.state === 'built' && b.gives.length && !b.run)
          throw fail(
            `${b.name} gives something, so it needs a way to run in a test before it counts as built. Set run.`,
          );
        if (a.state === 'built' && !b.preview)
          throw fail(
            `${b.name} has no picture yet. Set preview to a page, image, STL, table or drawing that shows it.`,
          );
        if (b.preview && !LOCAL.test(b.preview) && !fs.existsSync(inside(this.root, b.preview)))
          throw fail(`${b.preview} doesn't exist yet. Make it first, then set it as the preview.`);
        if (a.note) b.log = [...(b.log || []), { at: Date.now(), text: a.note }];
        if (a.gets || a.gives) this.check_(withPins(cleanMap(m)));
        return `${b.name} is ${b.state || 'planned'}.`;
      });
      return text(`${said} ${this.hint()}`);
    }
    if (name === 'set_tests') {
      early('build');
      await this.edit(m => {
        for (const t of a.tests || [])
          for (const at of [t.at, ...t.expect.map(e => e.at)]) {
            const [b, p] = String(at).split('.').map(slug),
              x = m.blocks.find(z => z.id === b);
            if (!x || ![...x.gets, ...x.gives].some(z => z.id === p))
              throw fail(`${at} isn't a pin on the map.`);
          }
        m.tests = (a.tests || []).map(t => {
          if (!t.expect.length) throw fail(`"${t.name}" doesn't say what should come out.`);
          const dot = v => String(v).split('.').map(slug).join('.');
          return { ...t, at: dot(t.at), expect: t.expect.map(e => ({ ...e, at: dot(e.at) })) };
        });
      });
      return text('Saved. They are in the Tests panel under the map.');
    }
    if (name === 'run_test') {
      early('build');
      return text(await this.test(a.name));
    }
    if (name === 'read_test_log') return text(this.lastRun || 'No test has run yet.');
    if (name === 'show_page') {
      this.eng.emit(this, { type: 'page', url: this.page(a.page), name: a.page });
      return text('Open in the browser tab.');
    }
    if (name === 'look') {
      if (!this.eng.look) throw fail('Pictures only work in the desktop app.');
      const n = (v, d, hi) => Math.min(hi, Math.max(200, Math.round(+v || d))),
        png = await this.eng.look(this.page(a.page), n(a.width, 1280, 2000), n(a.height, 800, 2400));
      return [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }];
    }
    throw fail(`There is no tool called ${name}.`);
  }
  // The tool protocol (MCP) over plain HTTP: one request, one answer.
  async mcp(m) {
    if (m.id === undefined) return null;
    const ok = result => ({ jsonrpc: '2.0', id: m.id, result });
    if (m.method === 'initialize')
      return ok({
        protocolVersion: m.params?.protocolVersion || '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'blockplan', version: require('../package.json').version },
      });
    if (m.method === 'ping') return ok({});
    if (m.method === 'tools/list')
      return ok({
        tools: Object.entries(TOOLS).map(([name, [description, inputSchema]]) => ({
          name,
          description,
          inputSchema,
        })),
      });
    if (m.method === 'tools/call')
      try {
        return ok({ content: await this.call(m.params.name, m.params.arguments) });
      } catch (e) {
        return ok({ isError: true, content: [{ type: 'text', text: e.message }] });
      }
    return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Unknown method' } };
  }
}
module.exports = { LeadProject };
