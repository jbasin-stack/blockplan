'use strict';
// The lead: your own Claude Code in a real terminal, plus the structure it has to follow. Blockplan gives it
// tools to work on the map, and hooks refuse anything that comes too early or lands outside a block.
const crypto = require('crypto'),
  fs = require('fs'),
  path = require('path');
const { fail, slug, writeAtomic, inside } = require('./util');
const { cleanMap, withPins, owns, TYPES, STATES, OPS, LOCAL } = require('./map');
const { findClaude, command } = require('./claude');
const { runTest, commands, reach } = require('./rig');
const { Project } = require('./project');
const { score, decide, LIMITS } = require('./scope');

const COMMON = `Blockplan is a desktop IDE. The project is a map of blocks. Each block does one job, owns its own files, and passes data to other blocks through typed pins. The user watches the map while you work.

A block needs a preview, the picture the user sees on the map: a page, a rendered image, an STL, a chart, an SVG. Set it as early as possible and keep it current. If the block has nothing visual, draw a small clean SVG or HTML of what it does.
A block that gives something needs a way to run in a test:
- {"cmd":"python blocks/maker.py"} receives one line of JSON on stdin, {"pin":"events","data":{...},"have":{...latest data on each pin}}, and prints one line of JSON, {"new-jobs":{...}}. Print {} when it is waiting for another pin.
- {"url":"http://localhost:3000/api/jobs"} receives the data as a POST and answers with JSON.
- {"give":{...}} is a stand-in with a fixed answer, for hardware or a paid service. Use it only when the real thing can't run here, and say so.
A test has to give the same answer twice. During one, BLOCKPLAN_TEST_DIR names an empty folder: a block that saves something saves it there instead, and never sends real messages.
For anything with a page, start its dev server, open it with show_page, and check your own work with look. Keep replies short: the map already shows the structure.`;
const LEAD = `You are the lead agent in Blockplan. ${COMMON}

The project keeps growing, so work comes in pieces: the first version, then a new feature, a change, a fix. Every piece starts with start_work and ends with finish_work, and Blockplan refuses edits outside one.

1. Say it back. Ask only the questions whose answers would change the design, with AskUserQuestion. Never ask about settings such as saving copies or permissions. Then call start_work: what they want in plain words, what it has to do, what you leave out. The user confirms it on the map or by replying. A "fix" repairs one or two existing blocks, adds nothing new, and needs no confirmation.
   If the request is vague, ask at most three questions, then pick a small first version yourself: list what you assumed, keep it to seven goals or fewer, and put the rest in later as pieces of their own.
   Stay on what was agreed. When the user asks for something new to exist, answer check_scope's questions before you research or build it. It counts the points and says whether to go ahead, so don't judge it yourself and don't pad or shave the answers. These are not requests for something new, so never check them: corrections, details of an agreed goal, questions, praise, complaints, and vague feedback such as "make it nicer" or "this feels off". For vague feedback, improve what the current work already covers, or ask one short question.
2. Look first. Before you add blocks, search the web for real, maintained projects that solve the same kind of problem, open their code or docs, and see how it is divided: what each part owns, how the parts talk, what people regret. Record what you will borrow with save_similar. Prefer boring, proven structure to something clever.
3. Lay it out. Draw the first version with propose_layout. After that, propose_change shows new, moved and removed blocks on the existing map. If two blocks always change together, make them one. The user approves it. A change inside existing blocks needs no layout.
4. Build. Give each block to its own agent with send_agent, and give the hard or risky ones a stronger model and more thinking. Independent blocks can run at the same time. The user can open any block's agent and talk to it directly, so its instructions may change: read what it reports. Then call wait_for_agents. Do small things yourself.
5. Test. Suggest two or three cases that matter: a normal one, an awkward one, and one that would catch the failure the user fears most. Save them with set_tests. The user can ask for any other test at any time, also when no work is open: write exactly what they describe. Never change what a test expects just to make it pass. A test puts real data on one pin and passes each block's real output along the wires. Results are never sent to you: when the user asks, use read_test_log. Then call finish_work.`;
const builder = b => `You are the agent for one block, "${b.name}", in Blockplan. ${COMMON}

You own only this block and its files. Its job: ${b.what} The lead agent sends you work, and the user can also talk to you here. If the job needs a change in another block, don't make it: say so with report. If the user asks this block to do something new that isn't its job, answer check_scope's questions before you build it. Corrections, questions and vague feedback about its job need no check. Keep the block's state, preview, run and note current with update_block. When you are done, or stuck, call report with one or two plain sentences.`;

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
const ADD = {
  add_sections: list(obj({ id: S, name: S })),
  add_blocks: list(BLOCK),
  remove_blocks: list(S),
  add_wires: list(WIRE),
  remove_wires: list(WIRE),
  move: list(obj({ block: S, section: S })),
  shared: { ...list(S), description: 'Files no single block owns, such as package.json' },
};
const TOOLS = {
  status: ['The project: the work in progress, the map, its agents and tests, and what comes next.', obj({})],
  start_work: [
    'Start a piece of work by saying it back to the user in plain words. They confirm or correct it.',
    obj(
      {
        title: { ...S, description: 'Two to five words' },
        kind: {
          enum: ['new', 'change', 'fix'],
          description: 'new: the first version. fix: repairs what exists.',
        },
        problem: { ...S, description: 'What they want and why, in a few full sentences' },
        parts: { ...list(S), description: 'What it has to do, seven at most' },
        leave_out: list(S),
        assumed: { ...list(S), description: 'What you decided because the user did not say' },
        later: { ...list(S), description: 'Pieces of work that should come after this one' },
        blocks: { ...list(S), description: 'Existing blocks this will change. Others stay locked.' },
      },
      ['title', 'kind', 'problem', 'parts', 'assumed', 'blocks'],
    ),
  ],
  save_similar: [
    'Record the real projects you read and what you will borrow from each.',
    obj({ projects: list(obj({ name: S, url: S, borrow: S })) }),
  ],
  propose_layout: [
    'Draw the first version: sections, blocks and wires, for the user to approve.',
    obj({ sections: ADD.add_sections, blocks: list(BLOCK), wires: list(WIRE), shared: ADD.shared }, [
      'sections',
      'blocks',
      'wires',
    ]),
  ],
  propose_change: [
    'Show new, moved or removed blocks and wires on the existing map, for the user to approve.',
    obj(ADD, []),
  ],
  send_agent: [
    "Give a block's own agent something to do. It keeps its conversation, so you can send it more later.",
    obj(
      {
        block: S,
        task: { ...S, description: 'What to build or change, and how you will know it works' },
        model: { enum: ['haiku', 'sonnet', 'opus'] },
        effort: { enum: ['low', 'medium', 'high'] },
      },
      ['block', 'task'],
    ),
  ],
  wait_for_agents: ['Wait until the agents you sent have finished, and read what they report.', obj({})],
  report: ['Tell the lead agent what you did, or what stops you.', obj({ summary: S })],
  finish_work: [
    'Close this piece of work, once its blocks are built and its tests pass.',
    obj({ summary: S }),
  ],
  check_scope: [
    'Before building something new the user asked for: answer these questions of fact. Blockplan counts the points and answers "go ahead", or shows the user the choice.',
    obj(
      {
        title: { ...S, description: 'Two to five words' },
        asked: { ...S, description: 'What they asked for, in one or two plain sentences' },
        parts: { ...list(S), description: 'What it would add to the plan' },
        serves: {
          type: 'integer',
          description:
            "Number of the agreed goal it is part of, 0 if none. For a block's own agent: 1 if it is that block's job, 0 if not.",
        },
        left_out: { type: 'integer', description: 'Number of the left-out item it brings back, 0 if none' },
        replaces: {
          type: 'integer',
          description: 'Number of the agreed goal it drops or contradicts, 0 if none',
        },
        new_blocks: { type: 'integer', description: 'How many new blocks it needs' },
        blocks: { ...list(S), description: 'Existing blocks it would change' },
        needs: { ...list(S), description: 'New hardware, accounts or paid services it needs' },
        other_product: {
          type: 'boolean',
          description: 'It would be a different product, for a different goal',
        },
      },
      [
        'title',
        'asked',
        'parts',
        'serves',
        'left_out',
        'replaces',
        'new_blocks',
        'blocks',
        'needs',
        'other_product',
      ],
    ),
  ],
  settle_plan: [
    'Only after the user answered in the terminal instead of on the map: record what they chose.',
    obj({ choice: { enum: ['later', 'add', 'switch', 'ignore'] } }),
  ],
  drop_work: ['Give up on this piece of work. Files stay as they are.', obj({})],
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
    'Add tests, or replace ones with the same name. The others stay. The user sees it when you change what a test expects.',
    obj(
      {
        tests: list(
          obj({
            name: S,
            at: { ...S, description: 'block.pin where the data goes in' },
            data: { type: 'object' },
            expect: list(obj({ at: S, has: { type: 'object' } })),
          }),
        ),
        remove: { ...list(S), description: 'Names, only when the user asks' },
      },
      ['tests'],
    ),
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
// These only draw, read or send work inside an approved piece. The rest makes Claude Code ask you first.
const FREE = [
    'status',
    'start_work',
    'save_similar',
    'propose_layout',
    'propose_change',
    'send_agent',
    'wait_for_agents',
    'report',
    'update_block',
    'set_tests',
    'run_test',
    'read_test_log',
    'show_page',
    'look',
    'finish_work',
    'check_scope',
    'settle_plan',
  ],
  BUILDER = ['status', 'update_block', 'report', 'check_scope', 'read_test_log', 'show_page', 'look'];
// Approval by typing counts only when the whole message is approval. "ok scrap this" is not.
const OK =
    /\b(y|yes|yep|yeah|yup|ok|okay|sure|approved?|confirm(ed)?|correct|exactly|perfect|great|good|right|lgtm|go( ahead)?|do it|build it|ship it)\b/i,
  FILLER =
    /\b(y|yes|yep|yeah|yup|ok|okay|sure|approved?|i|confirm(ed)?|correct|exactly|perfect|great|good|right|lgtm|go|ahead|do|it|build|ship|looks?|sounds?|that'?s|that|this|is|the|layout|plan|please|thanks|thank you|and|to me|all|very|claude)\b/gi,
  approves = t =>
    t.length < 80 &&
    !/\?/.test(t) &&
    OK.test(t) &&
    !t
      .replace(/’/g, "'")
      .replace(FILLER, '')
      .replace(/[\s.,!'\p{Emoji_Presentation}👍]/gu, '');

class LeadProject extends Project {
  constructor(...a) {
    super(...a);
    this.sess = {}; // running Claude Code sessions: "lead", or a block's id
    this.saved.sids ||= {};
    this.saved.works ||= [];
    this.saved.results ||= {};
    this.saved.edited ||= {};
    this.saved.cut ||= {};
    this.saved.later ||= []; // ideas you saved instead of building them right away
    // Whoever was working when Blockplan last closed, or crashed.
    for (const id of this.saved.running || []) this.saved.cut[id] = 'closed';
    this.saved.running = [];
  }
  // The piece of work in progress, if there is one.
  get work() {
    return this.saved.works.find(w => w.state === 'confirm' || w.state === 'open');
  }
  get blank() {
    return this.drawn || !this.map.blocks.length;
  }
  get max() {
    return Math.min(8, Math.max(1, +this.saved.maxAgents || 3));
  }
  working() {
    return Object.keys(this.sess).filter(id => id !== 'lead' && this.sess[id].busy);
  }
  guide() {
    const w = this.work,
      d = this.saved.draft,
      ids = m => new Set(m.blocks.map(b => b.id)),
      was = this.blank ? new Set() : ids(this.map),
      will = d && ids(d);
    return {
      work: w || null,
      works: this.saved.works
        .filter(x => x.state === 'done')
        .slice(-60)
        .reverse(),
      paused: this.saved.works.filter(x => x.state === 'paused'),
      later: this.saved.later,
      shift: this.saved.shift || null,
      ask: this.saved.shift ? 'shift' : w?.state === 'confirm' ? 'work' : d ? 'layout' : null,
      // How far this piece of work has grown since you first approved its layout.
      grown: d && w?.layouts ? { times: w.layouts, from: w.base, to: d.blocks.length } : null,
      draft: d || null,
      adds: d ? [...will].filter(i => !was.has(i)) : [],
      removes: d ? this.map.blocks.filter(b => was.has(b.id) && !will.has(b.id)).map(b => b.name) : [],
      agents: Object.fromEntries(
        [...new Set([...Object.keys(this.sess), ...Object.keys(this.saved.sids)])].map(id => {
          const s = this.sess[id];
          return [
            id,
            {
              on: !!s,
              busy: !!s?.busy,
              needs: s?.needs || '',
              model: s?.model || '',
              effort: s?.effort || '',
            },
          ];
        }),
      ),
      found: !!findClaude(this.eng.claude),
      max: this.max,
      strict: LIMITS[this.saved.strict] ? this.saved.strict : 'normal',
      cut: this.saved.cut,
      run: this.lastRun || null,
      allow: this.allow || [],
      results: this.saved.results,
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
    this.saved.running = Object.keys(this.sess).filter(id => this.sess[id].busy);
    this.save();
    this.eng.emit(this, { type: 'guide', guide: this.guide() });
  }
  hint(who = 'lead') {
    if (this.saved.shift)
      return `"${this.saved.shift.title}" is outside the plan, and the user is choosing what to do with it. Wait. If they answered here, call settle_plan.`;
    if (who !== 'lead') return `You are the agent for the block "${who}".`;
    const w = this.work;
    if (!w)
      return this.blank
        ? 'Nothing is on the map yet. Ask what matters, then say it back with start_work.'
        : 'No work is open. When the user wants something built, changed or fixed, start with start_work.';
    const t = `"${w.title}"`;
    if (w.state === 'confirm') return `${t} is on the map. Wait for the user to confirm or correct it.`;
    if (this.saved.draft)
      return `The layout for ${t} is on the map. Wait for the user to approve it or say what to change.`;
    if (this.blank)
      return w.similar?.length
        ? `${t}: draw the layout with propose_layout.`
        : `${t} is confirmed. Look at similar projects and call save_similar before you lay it out.`;
    const open = this.map.blocks.filter(b => w.blocks.includes(b.id) && b.state !== 'built').map(b => b.name);
    return `Working on ${t}.${open.length ? ` Not built yet: ${open.join(', ')}.` : ''} Call finish_work when its blocks are built and its tests pass.`;
  }

  // ---- your side: confirm, approve, drop, type
  async agree(byHand) {
    const what = this.guide().ask,
      w = this.work;
    if (!what || what === 'shift') throw fail('There is nothing to approve right now.', 409);
    if (what === 'work') {
      w.state = 'open';
      for (const t of w.later || []) this.keep({ title: t, asked: t });
    } else {
      const first = this.blank,
        had = first ? [] : this.map.blocks.map(b => b.id),
        d = this.saved.draft,
        old = withPins(structuredClone(this.map));
      await this.setMap(first ? { ...d, name: w.title, goal: w.problem } : d);
      const before = first ? { blocks: [], links: [] } : structuredClone(old),
        shape = (m, b) =>
          JSON.stringify([b.gets, b.gives, m.links.filter(l => l.from === b.id || l.to === b.id)]),
        changed = d.blocks.filter(b => {
          const x = before.blocks.find(y => y.id === b.id);
          return !x || shape(before, x) !== shape(d, b);
        });
      w.scope = [...new Set([...(w.scope || []), ...changed.map(b => b.id)])];
      w.base ??= d.blocks.length;
      w.layouts = (w.layouts || 0) + 1;
      w.blocks = [...new Set([...w.blocks, ...d.blocks.map(b => b.id).filter(i => !had.includes(i))])];
      delete this.saved.draft;
    }
    this.tellGuide();
    if (!byHand || !this.sess.lead) return;
    const t = what === 'work' ? "Yes, that's right." : 'I approve this layout. Go ahead.';
    // While Claude is still finishing its sentence, this waits for its turn to end.
    if (this.sess.lead.busy) this.sess.lead.next = t;
    else this.type(t, true);
  }
  tellLead(t) {
    const s = this.sess.lead;
    if (!s) return;
    if (s.busy) s.next = t;
    else this.type(t, true);
  }
  keep({ title, asked, parts }) {
    if (this.saved.later.some(x => slug(x.title) === slug(title))) return;
    this.saved.later.push({
      id: crypto.randomBytes(4).toString('hex'),
      title,
      asked,
      parts: parts || [],
      at: Date.now(),
    });
  }
  // What you chose for a request the plan didn't cover.
  settle(choice, byHand) {
    const x = this.saved.shift,
      w = this.work;
    if (!x) throw fail('There is nothing to choose right now.', 409);
    delete this.saved.shift;
    const on = w ? ` Carry on with "${w.title}".` : '';
    let say = `Never mind "${x.title}".${on}`;
    if (choice === 'later') {
      this.keep(x);
      say = `"${x.title}" is saved for later. Don't build it now.${on}`;
    } else if (choice === 'add') {
      if (w) {
        w.parts = [...w.parts, ...x.parts];
        w.added = [...(w.added || []), { title: x.title, points: x.points, at: Date.now() }];
        w.spent = 0; // you just looked at the whole plan, so small extras start from zero
        w.scope = [...new Set([...(w.scope || []), ...x.blocks, ...(x.from === 'lead' ? [] : [x.from])])];
        say = `Add "${x.title}" to "${w.title}". If it needs new blocks, show them with propose_change first.`;
      } else say = `Yes, do "${x.title}" in this project. Start it with start_work.`;
    } else if (choice === 'switch') {
      if (w?.state === 'confirm') this.saved.works = this.saved.works.filter(y => y !== w);
      else if (w) w.state = 'paused';
      delete this.saved.draft;
      say = `${w ? `Pause "${w.title}". ` : ''}Start "${x.title}" with start_work: ${x.asked}`;
    }
    this.tellGuide();
    if (byHand) {
      if (x.from !== 'lead' && this.sess[x.from] && choice !== 'switch') {
        const b = this.sess[x.from],
          t =
            choice === 'add'
              ? 'Yes, go ahead with it.'
              : `Not now. ${choice === 'later' ? 'It is saved for later.' : 'Never mind.'}`;
        if (b.busy) b.next = t;
        else this.type(t, true, x.from);
      } else this.tellLead(say);
    }
    return say;
  }
  fromLater(id, what) {
    const x = this.saved.later.find(y => y.id === id);
    if (!x) throw fail('That is no longer on the list.', 404);
    if (what === 'start' && this.work)
      throw fail(`"${this.work.title}" is still open. Finish or pause it first.`, 409);
    this.saved.later = this.saved.later.filter(y => y !== x);
    this.tellGuide();
    if (what === 'start') this.tellLead(`Start on this next: ${x.asked || x.title}`);
  }
  resume(id) {
    const x = this.saved.works.find(y => y.id === id && y.state === 'paused');
    if (!x) throw fail('That is not paused.', 404);
    if (this.work) throw fail(`"${this.work.title}" is still open. Finish it or stop it first.`, 409);
    x.state = 'open';
    this.tellGuide();
    this.tellLead(`Carry on with "${x.title}". Call status to see where it stands.`);
  }
  // Blocks this piece of work may touch. The first version may touch all of them.
  inScope(id) {
    const w = this.work;
    return !w || w.kind === 'new' || (w.scope || []).includes(id);
  }
  outside(b) {
    return `${b.name} isn't part of "${this.work.title}", so it stays as it is. If the user asked for this, or the work can't be done without it, call check_scope and name the block.`;
  }
  dropWork() {
    const w = this.work;
    if (!w) throw fail('No work is open.');
    delete this.saved.draft;
    delete this.saved.shift;
    if (w.state === 'confirm') this.saved.works = this.saved.works.filter(x => x !== w);
    else Object.assign(w, { state: 'done', dropped: true, done: Date.now() });
    this.tellGuide();
  }
  // Picks up whatever was cut off: by a usage limit, a lost connection, or Blockplan closing.
  async carryOn(go) {
    const ids = Object.keys(this.saved.cut).filter(id => !this.sess[id]?.busy);
    this.saved.cut = {};
    if (!go) return this.tellGuide();
    const blocks = ids.filter(id => id !== 'lead' && this.map.blocks.some(b => b.id === id)),
      names = blocks.map(id => this.block(id).name).join(', '),
      task =
        'You were cut off while working. Look at what you already saved, then carry on where you stopped.';
    for (const id of blocks) {
      if (this.sess[id]) {
        Object.assign(this.sess[id], { sent: task, busy: true });
        this.type(task, true, id);
      } else await this.startSession(id, { task });
    }
    if (ids.includes('lead')) {
      if (!this.sess.lead) await this.startSession('lead', {});
      // A session that has just started needs a moment before it takes typing.
      const t = `You were cut off while working. ${names ? `These agents have been started again: ${names}. Call wait_for_agents, then carry on.` : 'Call status, then carry on where you stopped.'}`,
        s = this.sess.lead;
      setTimeout(
        () => this.sess.lead === s && this.type(t, true),
        s.began && Date.now() - s.began > 6000 ? 0 : 4000,
      );
    }
    this.tellGuide();
  }
  // You pressed Esc or Ctrl+C. Claude Code says when that ended a turn; this covers a version that doesn't.
  pressedStop(who) {
    const s = this.sess[who],
      at = Date.now();
    setTimeout(() => {
      if (this.sess[who] !== s || !s.busy || s.last > at) return;
      s.busy = false;
      this.tellGuide();
    }, 3000);
  }
  type(text, enter, who = 'lead') {
    const s = this.sess[who];
    if (!s) throw fail('That session is not running.', 409);
    text = String(text);
    s.pty.write(/\n/.test(text) ? `\x1b[200~${text}\x1b[201~` : text);
    // Claude Code reads a fast burst as a paste, so Enter has to arrive on its own.
    if (enter) setTimeout(() => s.pty.write('\r'), 120);
  }

  // ---- sessions: the lead, and one for each block that has work
  async startSession(who = 'lead', { cols = 100, rows = 30, fresh, task, model, effort } = {}) {
    if (this.sess[who]) return;
    const b = who === 'lead' ? null : this.block(who),
      bin = findClaude(this.eng.claude);
    if (!bin)
      throw fail(
        'Claude Code was not found on this computer. Install it, sign in, then restart Blockplan.',
        409,
      );
    const s = (this.sess[who] = {
        sent: task,
        key: crypto.randomBytes(24).toString('hex'),
        screen: '',
        busy: !!task,
        model,
        effort,
      }),
      sids = this.saved.sids,
      dir = path.join(this.dir, 'sessions', who),
      at = `${this.eng.origin()}/lead/${this.id}/${who}`,
      headers = { Authorization: `Bearer ${s.key}` },
      hook = (event, matcher) => ({
        [event]: [
          {
            ...(matcher ? { matcher } : {}),
            hooks: [{ type: 'http', url: `${at}/hook`, headers, timeout: 20, onFailure: 'block' }],
          },
        ],
      });
    if (fresh) delete sids[who];
    const old = sids[who],
      file = (n, v) => writeAtomic(path.join(dir, n), typeof v === 'string' ? v : JSON.stringify(v));
    sids[who] ||= crypto.randomUUID();
    try {
      await Promise.all([
        file('rules.md', b ? builder(b) : LEAD),
        file('mcp.json', {
          mcpServers: { blockplan: { type: 'http', url: `${at}/mcp`, headers, alwaysLoad: true } },
        }),
        file('settings.json', {
          hooks: {
            ...hook('PreToolUse', 'Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell'),
            ...hook('PostToolUse', 'Write|Edit|MultiEdit'),
            ...hook('UserPromptSubmit'),
            ...hook('Notification'),
            ...hook('Stop'),
            ...hook('StopFailure'),
            ...hook('Interrupt'),
          },
        }),
      ]);
      const c = command(bin, [
          ...(task ? [task] : []),
          '--mcp-config',
          path.join(dir, 'mcp.json'),
          '--settings',
          path.join(dir, 'settings.json'),
          '--append-system-prompt-file',
          path.join(dir, 'rules.md'),
          '--allowedTools',
          [...(b ? BUILDER : FREE).map(t => 'mcp__blockplan__' + t), 'WebSearch'].join(','),
          ...(model ? ['--model', model] : []),
          ...(effort ? ['--effort', effort] : []),
          ...(b ? ['--permission-mode', 'acceptEdits'] : []), // its hooks still keep it inside its own block
          ...(old ? ['--resume', old] : ['--session-id', sids[who]]),
        ]),
        p = (s.pty = require('node-pty').spawn(c.file, c.args, {
          name: 'xterm-256color',
          cols,
          rows,
          cwd: this.root,
          env: { ...c.env, COLORTERM: 'truecolor', TERM_PROGRAM: 'Blockplan' },
        })),
        began = (s.began = Date.now());
      p.onData(d => {
        s.screen = (s.screen + d).slice(-300000);
        this.eng.emit(this, { type: 'term', who, d });
      });
      p.onExit(({ exitCode }) => {
        if (this.sess[who] !== s) return;
        if (s.busy && this.saved.sids[who]) this.saved.cut[who] = 'ended';
        delete this.sess[who];
        // The saved conversation can be gone, for example if it never got a first message. Start a new one.
        if (old && exitCode && Date.now() - began < 8000)
          return (
            delete this.saved.cut[who],
            this.startSession(who, { cols, rows, fresh: true, task, model, effort }).catch(() => {})
          );
        this.eng.emit(this, { type: 'term', who, d: '\r\n', end: exitCode });
        this.tellGuide();
      });
    } catch (e) {
      delete this.sess[who];
      throw e;
    }
    this.tellGuide();
  }
  stopSession(who) {
    const s = this.sess[who];
    delete this.sess[who];
    try {
      s?.pty.kill();
    } catch {}
    this.tellGuide();
  }
  // Finished agents keep their conversation on disk, so the oldest idle ones can close to save memory.
  tidy() {
    const idle = Object.entries(this.sess)
      .filter(([id, s]) => id !== 'lead' && !s.busy && !s.needs && id !== this.watching)
      .sort((a, b) => (a[1].last || 0) - (b[1].last || 0));
    for (const [id] of idle.slice(0, Math.max(0, idle.length - 3))) this.stopSession(id);
  }
  stopLead() {
    for (const id in this.sess) {
      const s = this.sess[id];
      delete this.sess[id];
      try {
        s.pty.kill();
      } catch {}
    }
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
  async hook(e, who) {
    const ev = e.hook_event_name,
      s = this.sess[who],
      say = o => ({ hookSpecificOutput: { hookEventName: ev, ...o } }),
      file = e.tool_input?.file_path || e.tool_input?.notebook_path;
    s.last = Date.now();
    if (ev === 'Notification') {
      if (e.notification_type === 'permission_prompt') {
        s.needs = String(e.message || 'Needs your OK').slice(0, 200);
        this.tellGuide();
        const b = who !== 'lead' && this.map.blocks.find(x => x.id === who);
        this.eng.need(this, b || { id: 'lead', name: 'Lead' }, 'Needs your OK');
      }
      return {};
    }
    if (s.needs) {
      s.needs = '';
      this.tellGuide();
    }
    if (ev === 'UserPromptSubmit') {
      const said = String(e.prompt || ''),
        flat = t =>
          String(t || '')
            .replace(/\s+/g, ' ')
            .trim();
      s.busy = true;
      delete this.saved.cut[who];
      s.entry = null;
      // Words from you, rather than a task from the lead.
      s.direct = who !== 'lead' && flat(said) !== flat(s.sent) ? flat(said).slice(0, 160) : '';
      s.sent = '';
      if (s.direct) (this.told ||= []).push({ block: who, said: s.direct });
      if (who === 'lead' && ['work', 'layout'].includes(this.guide().ask) && approves(said))
        await this.agree();
      else this.tellGuide();
      let more = '';
      if (who === 'lead' && this.told?.length) {
        more =
          ' Since your last turn the user talked to these agents directly: ' +
          this.told.map(t => `${t.block}: "${t.said}"`).join('; ') +
          '.';
        this.told = [];
      }
      const w = this.work,
        at = this.saved.shift && who === this.saved.shift.from;
      if (at) this.saved.shift.answered = true;
      const nr = l => l.map((x, i) => `${i + 1}. ${x}`).join(' ');
      if (who === 'lead' && w?.state === 'open' && !this.saved.shift)
        more += ` Agreed goals: ${nr(w.parts)}${w.leave_out.length ? ` Left out on purpose: ${nr(w.leave_out)}` : ''} If this message asks for something new to exist, answer check_scope first. Corrections, questions and vague feedback need no check.`;
      else if (who === 'lead' && !this.blank && !w && this.map.goal)
        more += ` Agreed goals: 1. ${this.map.goal} If this message is about something that doesn't serve it, answer check_scope first.`;
      else if (who !== 'lead') more += ` Its job: ${this.block(who).what}`;
      return say({ additionalContext: 'Blockplan: ' + this.hint(who) + more });
    }
    if (ev === 'Stop' || ev === 'StopFailure' || ev === 'Interrupt') {
      s.busy = false;
      if (ev === 'StopFailure') {
        this.saved.cut[who] = e.error === 'rate_limit' ? 'limit' : 'error';
        s.next = '';
        const b = this.map.blocks.find(x => x.id === who);
        this.eng.need(
          this,
          b || { id: 'lead', name: 'Lead' },
          e.error === 'rate_limit' ? 'Usage limit reached' : 'Was cut off',
        );
      }
      if (s.next) setTimeout(t => this.sess[who] === s && this.type(t, true, who), 300, s.next);
      s.next = '';
      this.tidy();
      this.tellGuide();
      return {};
    }
    if (ev === 'PreToolUse') {
      s.busy = true;
      const no = why => say({ permissionDecision: 'deny', permissionDecisionReason: 'Blockplan: ' + why });
      if (!file) return who === 'lead' && this.blank ? no(`too early for commands. ${this.hint()}`) : {};
      const w = this.blockOf(file);
      if (w.out) return {}; // outside the project, Claude Code's own rules apply
      if (this.saved.shift?.from === who) return no(`wait. ${this.hint()}`);
      if (who !== 'lead')
        return w.block?.id === who
          ? {}
          : no(
              `${w.rel} belongs to ${w.block ? w.block.name : 'no block'}, and you only own ${who}. Tell the lead with report.`,
            );
      if (this.blank || !this.work || this.guide().ask)
        return no(`too early for writing files. ${this.hint()}`);
      if (w.block && this.sess[w.block.id]?.busy)
        return no(
          `${w.block.name} has its own agent working on it right now. Wait for it, or send it the change.`,
        );
      if (w.block && !this.inScope(w.block.id)) return no(this.outside(w.block));
      const work = this.work;
      if (work.kind === 'fix' && !fs.existsSync(path.resolve(this.root, file))) {
        work.made = [...new Set([...(work.made || []), w.rel])];
        if (work.made.length > 2)
          return no(
            `a fix that needs ${work.made.length} new files is more than a fix. Say it back with start_work, kind "change".`,
          );
      }
      if (w.block || w.shared) return {};
      return no(
        `${w.rel} doesn't belong to any block. Give it to one with update_block (files), or list it as shared with propose_change.`,
      );
    }
    if (ev === 'PostToolUse') {
      const b = file && this.blockOf(file).block;
      if (b) {
        this.bump(b.id);
        this.saved.edited[b.id] = Date.now();
        const w = this.work;
        if (w && w.state === 'open') {
          if (!w.blocks.includes(b.id)) w.blocks.push(b.id);
        } else if (s.direct && !s.entry) {
          // You asked a block's own agent for something with no work open. It goes in the list of changes too.
          s.entry = {
            id: crypto.randomBytes(4).toString('hex'),
            title: s.direct,
            kind: 'direct',
            blocks: [b.id],
            state: 'done',
            at: Date.now(),
            done: Date.now(),
          };
          this.saved.works.push(s.entry);
        }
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
          this.saved.results[t.id] = { ok: run.ok, at: Date.now() };
          for (const s of run.steps) this.bump(s.block);
          this.eng.emit(this, { type: 'blocks', blocks: this.view() });
        }
        this.eng.emit(this, { type: 'run', run });
      });
    } finally {
      this.testing = false;
    }
  }
  // Tests that pass through any of these blocks.
  covering(ids) {
    return (this.map.tests || []).filter(t => reach(this.map, t).some(b => ids.includes(b)));
  }
  async call(name, a = {}, who = 'lead') {
    const w = this.work,
      text = v => [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 1) }],
      open = () => {
        if (!w || w.state === 'confirm') throw fail(`Not yet. ${this.hint()}`);
      },
      mapped = () => {
        if (this.blank || this.saved.draft) throw fail(`Not yet. ${this.hint()}`);
      },
      built = () => {
        open();
        if (this.blank || this.saved.draft) throw fail(`Not yet. ${this.hint()}`);
      };
    if (who !== 'lead') {
      if (!BUILDER.includes(name)) throw fail('Only the lead agent can do that. Tell it with report.');
      if (name === 'update_block') {
        a = { ...a, id: who };
        delete a.gets; // pins are part of the layout, and the layout is the lead's
        delete a.gives;
        delete a.files;
        if (a.what)
          throw fail(
            'What this block is for is part of the plan. If the user wants it to do something else, call check_scope.',
          );
      }
    }
    if (name === 'status')
      return text({
        next: this.hint(who),
        work: w || null,
        paused: this.saved.works.filter(x => x.state === 'paused').map(x => x.title),
        later: this.saved.later.map(x => x.title),
        map: this.blank ? 'Nothing is on the map yet.' : withPins(structuredClone(this.map)),
        agents: Object.fromEntries(
          Object.entries(this.sess)
            .filter(([i]) => i !== 'lead')
            .map(([i, s]) => [i, s.busy ? 'working' : s.report || 'idle']),
        ),
        tests: this.saved.results,
        ...(this.blank && (await this.files()).length
          ? { note: 'This folder already has files. Read them, and design around what is there.' }
          : {}),
      });
    if (name === 'start_work') {
      if (this.saved.shift) throw fail(this.hint());
      if (w && w.state !== 'confirm' && !(w.kind === 'fix' && a.kind === 'change'))
        throw fail(
          `"${w.title}" is still open. If the user wants something else now, call check_scope. Otherwise finish it with finish_work.`,
        );
      if (String(a.problem || '').length < 30) throw fail('Say it in a few full sentences.');
      if (this.blank && a.kind !== 'new')
        throw fail('The map is empty, so this is the first version: use kind "new".');
      const fix = a.kind === 'fix',
        ids = (a.blocks || []).map(slug),
        unknown = ids.filter(i => !this.map.blocks.some(b => b.id === i));
      if ((a.parts || []).length > 7)
        throw fail(
          `${a.parts.length} goals is too much for one piece of work. Keep the seven or fewer that make a useful first step, and put the rest in later.`,
        );
      if (!this.blank && unknown.length)
        throw fail(`There is no block called ${unknown.join(', ')}. New blocks come with propose_change.`);
      if (fix && (!ids.length || ids.length > 2))
        throw fail('A fix names the one or two blocks it repairs. If it reaches further, use kind "change".');
      const n = {
        id: w?.id || crypto.randomBytes(4).toString('hex'),
        title: String(a.title).slice(0, 60),
        kind: a.kind,
        problem: String(a.problem).slice(0, 1200),
        parts: (a.parts || []).slice(0, 12),
        leave_out: (a.leave_out || []).slice(0, 12),
        assumed: (a.assumed || []).slice(0, 8),
        later: (a.later || []).slice(0, 8),
        scope: this.blank ? [] : ids,
        similar: [],
        blocks: [],
        state: fix ? 'open' : 'confirm',
        at: Date.now(),
      };
      this.saved.works = [...this.saved.works.filter(x => x !== w), n];
      this.tellGuide();
      return text(
        fix
          ? 'Started. Go ahead.'
          : 'It is on the map. Stop here and wait for the user to confirm or correct it.',
      );
    }
    if (name === 'save_similar') {
      open();
      const ok = (a.projects || []).filter(p => /^https?:\/\//.test(p.url) && p.name && p.borrow),
        need = this.blank ? 2 : 1;
      if (new Set(ok.map(p => p.url)).size < need)
        throw fail(
          `Record at least ${need === 2 ? 'two real projects' : 'one real project'}, with its address and what you will borrow from it.`,
        );
      w.similar = ok.slice(0, 8);
      this.tellGuide();
      return text(
        this.blank
          ? 'Saved. Now draw the layout with propose_layout.'
          : 'Saved. Now show the change with propose_change.',
      );
    }
    const drawn = m => {
      this.saved.draft = this.check_(withPins(cleanMap(m)));
      this.tellGuide();
      return text(
        'It is on the map. Tell the user in two or three sentences why it is split this way and what you borrowed. Then stop and wait for their approval.',
      );
    };
    const make = b => ({ ...b, group: b.section, state: 'planned' });
    if (name === 'propose_layout') {
      open();
      if (!this.blank) throw fail('There is already a map. Use propose_change.');
      if (!w.similar.length) throw fail(`Not yet. ${this.hint()}`);
      if ((a.blocks || []).length > 10)
        throw fail(
          `${a.blocks.length} blocks is too much to approve at once. Lay out the part that is useful first, ten blocks at most. The rest comes as later pieces of work.`,
        );
      return drawn({
        name: w.title,
        goal: w.problem,
        groups: a.sections,
        blocks: (a.blocks || []).map(make),
        links: (a.wires || []).map(x => this.wire(x)),
        shared: a.shared || [],
      });
    }
    if (name === 'propose_change') {
      open();
      if (this.blank) throw fail('Nothing is on the map yet. Use propose_layout.');
      if (w.kind === 'fix' && a.add_blocks?.length)
        throw fail('A fix adds no blocks. Finish it, then start a change.');
      if (a.add_blocks?.length && !w.similar.length)
        throw fail(
          'New blocks need a look at similar projects first. Search, read one, then call save_similar.',
        );
      const m = withPins(structuredClone(this.map)),
        drop = new Set((a.remove_blocks || []).map(slug)),
        gone = (a.remove_wires || []).map(x => this.wire(x)),
        same = (x, y) => x.from === y.from && x.to === y.to && x.out === y.out && x.in === y.in;
      m.groups.push(...(a.add_sections || []));
      m.blocks = m.blocks.filter(b => !drop.has(b.id));
      m.blocks.push(...(a.add_blocks || []).map(make));
      for (const x of a.move || []) {
        const b = m.blocks.find(b => b.id === slug(x.block));
        if (!b) throw fail(`There is no block called ${x.block}.`);
        b.group = x.section;
      }
      // A wire can bring a new pin to a block that already exists.
      const wires = (a.add_wires || []).map(x => this.wire(x));
      for (const l of wires) {
        const f = m.blocks.find(b => b.id === l.from),
          t = m.blocks.find(b => b.id === l.to),
          o = f?.gives.find(p => p.id === l.out),
          i = t?.gets.find(p => p.id === l.in);
        if (o && t && !i) t.gets.push({ id: l.in, label: l.in, type: o.type });
        if (i && f && !o) f.gives.push({ id: l.out, label: l.out, type: i.type });
      }
      m.links = m.links
        .filter(k => !drop.has(k.from) && !drop.has(k.to) && !gone.some(g => same(g, k)))
        .concat(wires);
      m.groups = m.groups.filter(g => m.blocks.some(b => slug(b.group) === slug(g.id)));
      if (a.shared) m.shared = [...new Set([...(m.shared || []), ...a.shared])];
      return drawn(m);
    }
    if (name === 'send_agent') {
      built();
      const b = this.map.blocks.find(x => x.id === slug(a.block));
      if (!b)
        throw fail(
          `There is no block called ${a.block}. Blocks: ${this.map.blocks.map(x => x.id).join(', ')}.`,
        );
      if (!this.inScope(b.id)) throw fail(this.outside(b));
      if (this.saved.shift) throw fail(this.hint());
      const s = this.sess[b.id];
      if (s?.busy) throw fail(`${b.name}'s agent is still working. Call wait_for_agents first.`);
      if (this.working().length >= this.max)
        throw fail(
          `${this.max} agents are working, which is the user's limit. Call wait_for_agents, then send this one.`,
        );
      if (!w.blocks.includes(b.id)) w.blocks.push(b.id);
      await this.edit(m => (m.blocks.find(x => x.id === b.id).state = 'building'));
      if (s) {
        s.busy = true;
        s.report = '';
        s.sent = String(a.task);
        this.type(s.sent, true, b.id);
      } else
        await this.startSession(b.id, {
          task: String(a.task).slice(0, 8000),
          model: a.model,
          effort: a.effort,
        });
      this.tellGuide();
      return text(`Sent to ${b.name}'s agent. Send the others, then call wait_for_agents.`);
    }
    if (name === 'wait_for_agents') {
      // Answers within four minutes, before the connection counts as idle.
      for (let i = 0; i < 480 && this.working().length && this.sess.lead; i++)
        await new Promise(r => setTimeout(r, 500));
      const now = Object.entries(this.sess).filter(([i]) => i !== 'lead');
      return text({
        ...(this.working().length
          ? { still_working: this.working(), note: 'Call wait_for_agents again.' }
          : {}),
        agents: now.map(([i, s]) => ({
          block: i,
          state: this.saved.cut[i]
            ? 'cut off before it finished'
            : s.needs
              ? `waiting for the user: ${s.needs}`
              : s.busy
                ? 'working'
                : 'finished',
          report: s.report || 'It ended without a report.',
          built: this.map.blocks.find(b => b.id === i)?.state === 'built',
        })),
      });
    }
    if (name === 'report') {
      const s = this.sess[who];
      s.report = String(a.summary || '').slice(0, 1200);
      this.tellGuide();
      return text('The lead can read it now.');
    }
    if (name === 'finish_work') {
      built();
      const names = this.map.blocks
          .filter(b => w.blocks.includes(b.id) && b.state !== 'built')
          .map(b => b.name),
        cover = this.covering(w.blocks),
        stale = cover.filter(t => {
          const r = this.saved.results[t.id];
          return !r?.ok || reach(this.map, t).some(b => (this.saved.edited[b] || 0) > r.at);
        });
      if (names.length) throw fail(`Not built yet: ${names.join(', ')}.`);
      if (w.kind === 'new' && !this.map.tests?.length)
        throw fail('Agree on at least one test with the user first, and save it with set_tests.');
      if (stale.length)
        throw fail(
          `These tests have to pass first: ${stale.map(t => t.name).join(', ')}. Run them, or ask the user to.`,
        );
      Object.assign(w, {
        state: 'done',
        done: Date.now(),
        summary: String(a.summary || '').slice(0, 600),
        tests: cover.length,
      });
      this.tellGuide();
      return text(
        `Closed. It is in the list of changes. ${this.saved.later.length ? `Saved for later: ${this.saved.later.map(x => x.title).join(', ')}. ` : ''}Ask the user what comes next.`,
      );
    }
    if (name === 'check_scope') {
      if (this.saved.shift) throw fail(this.hint());
      if (this.blank && !w)
        throw fail('Nothing is agreed yet, so nothing is outside it. Say it back with start_work.');
      if (w?.state === 'confirm')
        throw fail('The plan is still waiting for the user. Correct it with start_work instead.');
      const own = who === 'lead' ? null : this.block(who),
        blocks = (a.blocks || []).map(slug).filter(i => this.map.blocks.some(b => b.id === i)),
        s = score(a, {
          goals: own ? [own.what] : w ? w.parts : [this.map.goal],
          leftOut: w?.leave_out,
          locked: blocks
            .filter(i => i !== who && (own || (w && !this.inScope(i))))
            .map(i => this.block(i).name),
        }),
        d = decide(s, w?.spent || 0, this.saved.strict),
        sum = `${s.points} of ${d.limit} points${s.why.length ? ` (${s.why.map(x => `${x.text} +${x.n}`).join('; ')})` : ''}.`;
      if (d.go === 'inside') return text(`Inside the plan. Go ahead.`);
      if (d.go === 'extra') {
        if (w) {
          w.spent = (w.spent || 0) + s.points;
          w.scope = [...new Set([...(w.scope || []), ...blocks])];
          (w.added ||= []).push({ title: String(a.title).slice(0, 60), points: s.points, at: Date.now() });
          this.tellGuide();
        }
        return text(
          `A small extra: ${sum} Go ahead${w ? '' : ' with start_work'}. ${+a.new_blocks > 0 ? 'Show the new block with propose_change first. ' : ''}Don't interrupt the user about it.`,
        );
      }
      this.saved.shift = {
        title: String(a.title).slice(0, 60),
        asked: String(a.asked).slice(0, 600),
        fit: a.other_product ? 'different' : 'bigger',
        parts: (a.parts || []).slice(0, 7),
        blocks,
        from: who,
        ...s,
        limit: d.limit,
        piled: d.piled || 0,
      };
      this.tellGuide();
      return text(
        `Outside the plan: ${sum} The user sees the choice on the map. Say so in one sentence, then stop and wait.`,
      );
    }
    if (name === 'settle_plan') {
      if (!this.saved.shift?.answered) throw fail('The user has not answered yet. Wait.');
      return text(this.settle(a.choice));
    }
    if (name === 'drop_work') {
      this.dropWork();
      return text('Dropped.');
    }
    if (name === 'update_block') {
      if (who === 'lead') built();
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
      return text(said);
    }
    if (name === 'set_tests') {
      mapped();
      await this.edit(m => {
        for (const t of a.tests || [])
          for (const at of [t.at, ...t.expect.map(e => e.at)]) {
            const [b, p] = String(at).split('.').map(slug),
              x = m.blocks.find(z => z.id === b);
            if (!x || ![...x.gets, ...x.gives].some(z => z.id === p))
              throw fail(`${at} isn't a pin on the map.`);
          }
        const dot = v => String(v).split('.').map(slug).join('.'),
          gone = (a.remove || []).map(slug),
          l = (m.tests || []).filter(t => !gone.includes(t.id));
        for (const t of a.tests || []) {
          if (!t.expect.length) throw fail(`"${t.name}" doesn't say what should come out.`);
          const n = {
              ...t,
              id: slug(t.name),
              at: dot(t.at),
              expect: t.expect.map(e => ({ ...e, at: dot(e.at) })),
            },
            i = l.findIndex(x => x.id === n.id),
            old = l[i];
          if (!old) l.push(n);
          else {
            // Changing what a test expects is allowed, but you get to see it.
            const say = x => JSON.stringify([x.at, x.data, x.expect]);
            if (say(old) !== say(n)) {
              n.was = old.was || { data: old.data, expect: old.expect };
              delete this.saved.results[n.id];
            } else n.was = old.was;
            l[i] = n;
          }
        }
        m.tests = l;
      });
      return text('Saved. They are in the Tests panel under the map.');
    }
    if (name === 'run_test') {
      mapped();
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
  async mcp(m, who) {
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
        tools: Object.entries(TOOLS)
          .filter(([n]) => (who === 'lead' ? !['report'].includes(n) : BUILDER.includes(n)))
          .map(([name, [description, inputSchema]]) => ({
            name,
            description,
            inputSchema,
          })),
      });
    if (m.method === 'tools/call')
      try {
        return ok({ content: await this.call(m.params.name, m.params.arguments, who) });
      } catch (e) {
        return ok({ isError: true, content: [{ type: 'text', text: e.message }] });
      }
    return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Unknown method' } };
  }
}
module.exports = { LeadProject, approves };
