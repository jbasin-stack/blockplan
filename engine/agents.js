'use strict';
// Runs Claude Code for each block, through Anthropic's Agent SDK, and turns its questions into cards.
const crypto = require('crypto'),
  fs = require('fs'),
  path = require('path');
const { fail, killTree } = require('./util');
const { cleanMap, owns } = require('./map');
const { findClaude, launch, inbox } = require('./claude');
const { Project } = require('./project');
const loadSdk = () => import('@anthropic-ai/claude-agent-sdk');

class AgentProject extends Project {
  async send(id, text, { revision, notes, plan, quiet } = {}) {
    const b = this.block(id),
      s = this.st(id),
      live = this.procs[id];
    text = String(text || '')
      .trim()
      .slice(0, 20000);
    if (!this.saved.trusted)
      throw Object.assign(fail('Agents need your OK for this project first.', 409), { trust: true });
    s.asks ||= [];
    s.next ||= [];
    const marks = (Array.isArray(notes) ? notes : [])
      .slice(0, 30)
      .map((n, i) => `[${i + 1}] ${String(n).slice(0, 600)}`)
      .join('\n');
    if (!text) throw fail('Write a message first.');
    const full =
        (revision ? 'Requested change: ' : '') +
        text +
        (marks ? `\n\nPlaces the user marked:\n${marks}` : ''),
      mine = { who: 'you', text, marks, at: Date.now() };
    if (live) {
      s.chat.push(mine);
      if (live.box?.open) live.box.push(full);
      else s.next.push(full);
      this.save();
      return { steered: true };
    }
    const bin = findClaude(this.eng.claude);
    if (!bin)
      throw fail(
        'Claude Code was not found on this computer. Install it, sign in, then restart Blockplan.',
        409,
      );
    const run = (this.procs[id] = {});
    let cwd, sdk;
    try {
      cwd = await this.serial(() => this.ready(id));
      sdk = await loadSdk();
    } catch (e) {
      delete this.procs[id];
      throw e;
    }
    Object.assign(run, { box: inbox(), waits: new Map() });
    if (!quiet) s.chat.push(mine);
    Object.assign(s, {
      status: 'working',
      activity: 'Starting',
      since: Date.now(),
      task: text.split('\n')[0].slice(0, 200),
      error: '',
      asks: [],
    });
    const near = this.map.links
      .filter(l => l.from === id || l.to === id)
      .map(l =>
        l.from === id
          ? `- gives "${l.label || 'something'}" to ${this.block(l.to).name}`
          : `- gets "${l.label || 'something'}" from ${this.block(l.from).name}`,
      )
      .join('\n');
    const brief = `You are the agent for one block of a project called "${this.map.name}", working inside Blockplan, a desktop app.\nBlock: ${b.name}\nWhat it is for: ${b.what || 'not written yet'}\nIts files: ${b.files.join(', ') || 'none yet'}\nIts preview, which the user watches live: ${b.preview || 'none'}${b.check ? `\nIts check: ${b.check}` : ''}${near ? `\nConnections:\n${near}` : ''}\n${this.map.goal ? `Project goal: ${this.map.goal}\n` : ''}\nYou are in your own copy of the repository. Do not commit, push or switch branches: the user reviews your changes and merges them. Only change this block's files. If the job needs a change elsewhere, stop and say which file and why. Save working steps often, because the preview updates on each save. When you need a decision, use AskUserQuestion: the user sees it as buttons. End with one or two plain sentences: what changed, and anything you need from the user.`;
    let q,
      done = null,
      err = '',
      crash = '';
    const saved = {};
    const line = e => {
      if (e.session_id && /^[0-9a-f-]{36}$/i.test(e.session_id)) saved.sid = e.session_id;
      if (
        e.type === 'system' &&
        e.subtype === 'init' &&
        e.apiKeySource &&
        !['none', 'oauth'].includes(e.apiKeySource) &&
        !s.keyed
      ) {
        s.keyed = true;
        s.chat.push({
          who: 'note',
          text: `Claude Code is using an API key (${String(e.apiKeySource).slice(0, 40)}), so this agent is billed to that key.`,
          at: Date.now(),
        });
      }
      if (e.type === 'system' && e.subtype === 'api_retry') {
        s.activity = 'Waiting for Claude to respond';
        this.save();
      }
      if (e.type === 'assistant' && !e.parent_tool_use_id)
        for (const c of e.message?.content || []) {
          if (c.type === 'text' && c.text.trim()) {
            s.chat.push({ who: 'agent', text: c.text.trim().slice(0, 8000), at: Date.now() });
            s.activity = c.text.trim().split('\n')[0].slice(0, 160);
          }
          if (c.type === 'tool_use') {
            const i = c.input || {},
              f = i.file_path ? path.basename(String(i.file_path)) : '';
            s.activity =
              {
                Read: `Reading ${f}`,
                Edit: `Editing ${f}`,
                MultiEdit: `Editing ${f}`,
                Write: `Writing ${f}`,
                Bash: `Running ${String(i.description || i.command || 'a command').slice(0, 100)}`,
                PowerShell: `Running ${String(i.description || i.command || 'a command').slice(0, 100)}`,
                Grep: 'Searching the files',
                Glob: 'Looking for files',
                AskUserQuestion: 'Asking you',
                ExitPlanMode: 'Showing you its plan',
              }[c.name] || `Using ${c.name}`;
            if (/^(Edit|MultiEdit|Write|Bash|PowerShell)$/.test(c.name))
              s.chat.push({ who: 'step', text: s.activity, at: Date.now() });
          }
          this.save();
        }
      if (e.type === 'user') {
        clearTimeout(run.pt);
        run.pt = setTimeout(() => this.count(id), 300);
      }
      if (e.type === 'result') {
        done = e;
        if (!run.box.waiting) run.box.close();
      }
    };
    // Anything Claude Code would ask in a terminal becomes a card in the block's panel.
    const ask = (tool, input, o) => {
      const cmd = /^(Bash|PowerShell)$/.test(tool) ? String(input.command || '') : '',
        why = String(o.decisionReason || '').slice(0, 600);
      if (cmd && !why && this.saved.okCommands.includes(cmd))
        return { behavior: 'allow', updatedInput: input };
      return new Promise(res => {
        const key = crypto.randomBytes(8).toString('hex'),
          kind = tool === 'AskUserQuestion' ? 'question' : tool === 'ExitPlanMode' ? 'plan' : 'allow';
        const a = { key, kind, tool, why, input, title: String(o.title || '').slice(0, 300) };
        if (kind === 'question')
          a.questions = (input.questions || []).slice(0, 4).map(z => ({
            question: String(z.question).slice(0, 500),
            multi: !!z.multiSelect,
            options: (z.options || []).slice(0, 6).map(p => ({
              label: String(p.label).slice(0, 120),
              description: String(p.description || '').slice(0, 240),
            })),
          }));
        else
          a.text = String(
            kind === 'plan'
              ? input.plan || 'The agent has a plan. Read it in the conversation, then decide.'
              : cmd || input.file_path || JSON.stringify(input),
          ).slice(0, 12000);
        if (cmd) {
          a.say = String(input.description || '').slice(0, 300);
          a.always = !why && !o.suppressAlwaysAllowRule;
        }
        const finish = v => {
          if (!run.waits.delete(key)) return;
          s.asks = s.asks.filter(z => z.key !== key);
          if (this.procs[id] === run && !run.stopped) {
            s.status = s.asks.length ? 'asking' : 'working';
            s.activity = s.asks.length ? 'Needs an answer' : 'Carrying on';
          }
          this.save();
          res(v);
        };
        run.waits.set(key, finish);
        o.signal?.addEventListener('abort', () => finish({ behavior: 'deny', message: 'Cancelled.' }));
        s.asks.push(a);
        s.status = 'asking';
        s.activity =
          kind === 'question'
            ? 'Has a question for you'
            : kind === 'plan'
              ? 'Has a plan for you to approve'
              : 'Needs your OK';
        this.save();
        this.eng.need(this, b, s.activity);
      });
    };
    (async () => {
      try {
        q = run.q = sdk.query({
          prompt: run.box,
          options: {
            cwd,
            pathToClaudeCodeExecutable: bin,
            resume: s.sid || undefined,
            permissionMode: plan ? 'plan' : 'acceptEdits',
            systemPrompt: { type: 'preset', preset: 'claude_code', append: brief },
            disallowedTools: ['EnterWorktree', 'ExitWorktree'],
            canUseTool: async (t, i, o) => ask(t, i, o),
            stderr: d => (err = (err + d).slice(-2000)),
            spawnClaudeCodeProcess: o => {
              const p = launch(bin, o.args, cwd);
              run.pid = p;
              p.stderr.on('data', d => (err = (err + d).slice(-2000)));
              return p;
            },
          },
        });
        run.box.push(full);
        for await (const e of q) line(e);
      } catch (e) {
        crash = e.message || String(e);
      }
      for (const f of [...run.waits.values()]) f({ behavior: 'deny', message: 'Stopped.' });
      clearTimeout(run.pt);
      run.box.close();
      if (this.procs[id] !== run) return;
      delete this.procs[id];
      const bad = run.stopped
        ? ''
        : done?.is_error
          ? String(done.result || (done.errors || []).join(' ') || 'The agent hit an error.')
          : done
            ? ''
            : err.trim() || crash || 'Claude Code stopped early.';
      if (saved.sid && !(bad && !s.sid)) s.sid = saved.sid;
      if (bad && /No conversation found/i.test(bad + err)) delete s.sid;
      await this.count(id);
      s.asks = [];
      s.error = bad.slice(0, 600);
      if (bad && s.chat.at(-1)?.text === bad) s.chat.pop();
      s.status = run.stopped ? 'stopped' : bad ? 'failed' : s.changed.length ? 'review' : 'replied';
      s.activity = run.stopped
        ? 'You stopped it.'
        : bad
          ? bad.split('\n')[0].slice(0, 200)
          : s.changed.length
            ? `${s.changed.length} file${s.changed.length > 1 ? 's' : ''} to review`
            : 'Replied, nothing changed';
      this.save();
      const more = s.next.splice(0);
      if (more.length && !run.stopped && !bad) {
        return this.send(id, more.join('\n\n'), { quiet: true }).catch(e => {
          s.status = 'failed';
          s.error = e.message;
          this.save();
        });
      }
      if (!run.stopped)
        this.eng.need(
          this,
          b,
          bad ? 'Hit a problem' : s.changed.length ? 'Ready for you to review' : 'Replied to you',
        );
      if (b.check && s.changed.length && this.saved.okChecks.includes(b.check))
        this.check(id).catch(() => {});
    })();
    this.save();
    const dirty = await this.git(['status', '--porcelain', '-uno']).catch(() => '');
    return {
      unsaved: dirty
        .split('\n')
        .map(x => x.slice(3))
        .filter(f => f && owns(b, f)),
    };
  }
  answer(id, { key, ok, always, answers, say }) {
    const s = this.st(id),
      run = this.procs[id],
      a = (s.asks || []).find(z => z.key === key),
      f = run?.waits?.get(key);
    if (!a || !f) throw fail('That question is no longer open.', 409);
    say = String(say || '')
      .trim()
      .slice(0, 4000);
    const note = text => s.chat.push({ who: 'note', text, at: Date.now() });
    if (a.kind === 'question') {
      if (!ok) {
        note('You skipped its question.');
        return f({
          behavior: 'deny',
          message: say || 'The user skipped the question. Use your best judgment and say what you chose.',
        });
      }
      const out = {};
      for (const z of a.questions)
        out[z.question] = String(answers?.[z.question] || '').slice(0, 2000) || 'No preference';
      s.chat.push({ who: 'you', text: Object.values(out).join('\n'), at: Date.now() });
      return f({ behavior: 'allow', updatedInput: { questions: a.input.questions, answers: out } });
    }
    if (!ok) {
      note(a.kind === 'plan' ? 'You asked for a different plan.' : `You said no to: ${a.text.slice(0, 200)}`);
      if (say) s.chat.push({ who: 'you', text: say, at: Date.now() });
      return f({
        behavior: 'deny',
        message:
          say ||
          (a.kind === 'plan'
            ? 'The user wants a different plan. Ask what to change.'
            : 'The user said no. Do not retry it or reach the same result another way.'),
      });
    }
    if (always && a.always && !this.saved.okCommands.includes(a.text)) this.saved.okCommands.push(a.text);
    note(a.kind === 'plan' ? 'You approved the plan.' : `You allowed: ${a.text.slice(0, 200)}`);
    f({
      behavior: 'allow',
      updatedInput: a.input,
      ...(a.kind === 'plan'
        ? { updatedPermissions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }] }
        : {}),
    });
  }
  stop(id) {
    const r = this.procs[id];
    if (!r || r.stopped) return;
    r.stopped = true;
    const s = this.st(id);
    s.next = [];
    s.activity = 'Stopping';
    for (const f of [...(r.waits?.values() || [])])
      f({ behavior: 'deny', message: 'The user stopped the agent.' });
    r.box?.close();
    r.q?.interrupt?.().catch(() => {});
    setTimeout(() => killTree(r.pid), 1200);
    this.save();
  }
  // Read-only pass: Claude proposes a map, the app draws it, and Undo brings the old one back.
  async propose() {
    if (this.drawing) throw fail('Claude is already redrawing this map.', 409);
    if (!this.saved.trusted)
      throw Object.assign(fail('Agents need your OK for this project first.', 409), { trust: true });
    const bin = findClaude(this.eng.claude);
    if (!bin) throw fail('Claude Code was not found on this computer.', 409);
    const sdk = await loadSdk();
    const ask = `Read this project and draw a map of its working parts for its owner. Reply with only JSON, no other text:\n{"name":"","goal":"one sentence","groups":[{"id":"slug","name":"2-3 words"}],"blocks":[{"id":"slug","name":"2-4 plain words","what":"what it does, one short sentence","group":"group id","kind":"web|phone|cad|image|code|doc|table","preview":"the one existing file that best shows it","files":["folder/ or file it owns"],"check":"existing test command or empty"}],"links":[{"from":"block id","to":"block id","label":"what is passed"}]}\nGroup by what a part is for, not by folder. Use 3 to 6 groups and 6 to 20 blocks. Every path must exist and be relative. The kind describes the preview file: image for png, jpg or svg, web or phone for html, cad for stl, table for csv, doc for md, code for everything else. Prefer a picture or a page when one shows the part well. Only include links you can see in the code.`;
    let r,
      err = '',
      stopped = false;
    const seen = new Set(),
      tell = activity => {
        this.drawing = { ...this.drawing, ...(activity ? { activity } : {}), read: seen.size };
        this.eng.emit(this, { type: 'drawing', drawing: this.drawing });
      };
    this.drawing = { since: Date.now() };
    this.stopDrawing = () => {
      stopped = true;
      tell('Stopping');
      q.interrupt?.().catch(() => {});
      setTimeout(() => killTree(kid), 1200);
    };
    let q, kid;
    tell('Starting Claude Code');
    try {
      q = sdk.query({
        prompt: ask,
        options: {
          cwd: this.root,
          pathToClaudeCodeExecutable: bin,
          tools: ['Read', 'Glob', 'Grep'],
          permissionMode: 'dontAsk',
          spawnClaudeCodeProcess: o => {
            const p = (kid = launch(bin, o.args, this.root));
            p.stderr.on('data', d => (err = (err + d).slice(-800)));
            return p;
          },
        },
      });
      for await (const e of q) {
        if (e.type === 'result') r = e;
        if (e.type !== 'assistant' || stopped) continue;
        const used = (e.message?.content || []).filter(c => c.type === 'tool_use');
        for (const { name, input = {} } of used) {
          if (name === 'Read') {
            seen.add(input.file_path);
            tell(`Reading ${path.relative(this.root, String(input.file_path)).replace(/\\/g, '/')}`);
          } else
            tell(
              name === 'Grep'
                ? `Searching for “${String(input.pattern).slice(0, 60)}”`
                : 'Looking through the folders',
            );
        }
        if (!used.length) tell('Working out the blocks and connections');
      }
    } catch (e) {
      err ||= e.message;
    } finally {
      this.drawing = this.stopDrawing = null;
      this.eng.emit(this, { type: 'drawing', drawing: null });
    }
    if (stopped) return { stopped };
    if (!r || r.is_error) throw fail(String(r?.result || err || 'Claude Code hit an error.').slice(0, 400));
    const j = r.result.slice(r.result.indexOf('{'), r.result.lastIndexOf('}') + 1);
    let m;
    try {
      m = JSON.parse(j);
    } catch {
      throw fail('The map Claude sent back was not readable. Try again.');
    }
    m = cleanMap(m);
    m.blocks = m.blocks.map(b => ({
      ...b,
      preview: /^http/.test(b.preview) || fs.existsSync(path.join(this.root, b.preview)) ? b.preview : '',
    }));
    this.eng.emit(this, { type: 'drawn', map: m });
    return { map: m };
  }
}

module.exports = { AgentProject };
