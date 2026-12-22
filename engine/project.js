'use strict';
// One open folder: its map, its files, and a separate git working copy for each block's agent.
const fs = require('fs'),
  fsp = fs.promises,
  path = require('path'),
  crypto = require('crypto');
const { spawn } = require('child_process');
const { WIN, real, fail, slug, run, writeAtomic, killTree } = require('./util');
const { cleanMap, drawMap, owns } = require('./map');

const SKIP = new Set([
  'node_modules',
  '.git',
  '.venv',
  'venv',
  '__pycache__',
  'dist',
  'build',
  'target',
  '.next',
  '.cache',
  '.pytest_cache',
]);
// Ignore the user's display settings, and never start a helper program that a project's git config names.
const GIT = [
  'commit.gpgsign=false',
  'core.quotepath=off',
  'core.fsmonitor=false',
  'diff.noprefix=false',
  'diff.mnemonicPrefix=false',
  'color.ui=false',
].flatMap(x => ['-c', x]);

class Project {
  constructor(root, eng) {
    this.root = root;
    this.eng = eng;
    this.id = crypto.createHash('sha256').update(root).digest('hex').slice(0, 12);
    this.store = path.join(eng.data, 'projects', this.id + '.json');
    this.trees = path.join(eng.data, 'worktrees', this.id);
    this.key = crypto.createHmac('sha256', eng.secret).update(this.id).digest('hex').slice(0, 36);
    this.live = {};
    this.procs = {};
    this.lock = Promise.resolve();
    // Everything Blockplan keeps about a project is in its own folder: projects/<id>/. Your project stays
    // as it was, unless you choose to save the map with it so others get it too.
    this.dir = path.join(eng.data, 'projects', this.id);
    this.shared = path.join(root, '.blockplan', 'map.json');
    this.mapFile = path.join(this.dir, 'map.json');
    try {
      this.saved = JSON.parse(fs.readFileSync(this.store, 'utf8'));
    } catch {
      this.saved = {};
    }
    this.saved.blocks ||= {};
    this.saved.okChecks ||= [];
    this.saved.okCommands ||= [];
    for (const s of Object.values(this.saved.blocks)) {
      s.asks = [];
      s.next = [];
      if (['working', 'asking'].includes(s.status)) {
        s.status = 'stopped';
        s.activity = 'Blockplan closed while the agent was working.';
      }
    }
  }
  // Starting an agent runs the project's own Claude Code settings and hooks, so you say yes once per project.
  trust() {
    this.saved.trusted = true;
    this.save();
  }
  serial(fn) {
    const p = this.lock.then(fn);
    this.lock = p.catch(() => {});
    return p;
  }
  git(args, cwd = this.root) {
    return run('git', [...GIT, ...args], { cwd });
  }
  st(b) {
    return (this.saved.blocks[b] ||= {
      status: 'idle',
      activity: '',
      chat: [],
      changed: [],
      check: null,
      asks: [],
      next: [],
    });
  }
  block(id) {
    const b = this.map.blocks.find(x => x.id === id);
    if (!b) throw fail('That block is not on the map.', 404);
    return b;
  }
  tree(id) {
    return path.join(this.trees, slug(id));
  }
  base(where) {
    return where && where !== 'main' && fs.existsSync(this.tree(where)) ? this.tree(where) : this.root;
  }
  // Which map to use. One that is part of the project is there on purpose. One that git doesn't know was left
  // by an older Blockplan: copy it out, and offer to remove it.
  async findMap() {
    this.leftover = false;
    if (!fs.existsSync(this.shared)) return;
    const inGit = await this.git(['rev-parse', '--is-inside-work-tree']).then(
        () => true,
        () => false,
      ),
      tracked =
        !inGit ||
        (await this.git(['ls-files', '--error-unmatch', '.blockplan/map.json']).then(
          () => true,
          () => false,
        ));
    if (tracked || this.saved.shareMap) return void (this.mapFile = this.shared);
    if (!fs.existsSync(this.mapFile)) {
      await fsp.mkdir(this.dir, { recursive: true });
      await fsp.copyFile(this.shared, this.mapFile);
    }
    this.leftover = true;
  }
  // Saving the map with the project is your choice, and so is taking it out again.
  async shareMap(on) {
    const to = on ? this.shared : path.join(this.dir, 'map.json');
    if (!this.drawn) await writeAtomic(to, JSON.stringify(this.map, null, 1) + '\n');
    if (!on) {
      await fsp.rm(this.shared, { force: true });
      await fsp.rmdir(path.dirname(this.shared)).catch(() => {}); // only if nothing else is in it
    }
    this.mapFile = to;
    this.mapTime = this.mtime(to);
    this.saved.shareMap = !!on;
    this.leftover = false;
    this.save();
  }
  async open() {
    const git = this.gitInfo();
    await this.findMap();
    try {
      this.map = cleanMap(JSON.parse(await fsp.readFile(this.mapFile, 'utf8')));
      this.drawn = false;
    } catch (e) {
      if (e.code !== 'ENOENT')
        this.mapError = `The saved map could not be read (${e.message}), so this one was drawn from your folders. The saved file is untouched until you change something.`;
      this.map = drawMap(path.basename(this.root), await this.files());
      this.drawn = true;
    }
    this.mapTime = this.mtime(this.mapFile);
    await Promise.all([git, this.scan(true)]);
    return this;
  }
  changed(f) {
    return fsp.stat(f).then(
      s => s.mtimeMs,
      () => 0,
    );
  }
  mtime(f) {
    try {
      return fs.statSync(f).mtimeMs;
    } catch {
      return 0;
    }
  }
  async gitInfo() {
    try {
      // one git start instead of three: each one is slow on Windows
      const [root, , name] = (
        await this.git(['rev-parse', '--show-toplevel', 'HEAD', '--abbrev-ref', 'HEAD']).catch(() => '')
      ).split('\n');
      if (name && real(root) === real(this.root)) {
        this.gitOk = true;
        this.gitWhy = '';
        this.branch = name.trim();
        return;
      }
      const top = (await this.git(['rev-parse', '--show-toplevel'])).trim();
      this.gitOk = real(top) === real(this.root);
      this.gitWhy = this.gitOk
        ? ''
        : 'This folder sits inside a bigger git project. Open the top folder to use agents.';
      await this.git(['rev-parse', 'HEAD']);
      this.branch = (await this.git(['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
    } catch {
      this.gitWhy ||= 'nogit';
      this.gitOk = false;
    }
  }
  async setupGit() {
    if (fs.existsSync(path.join(this.root, '.git')) === false) await this.git(['init', '-b', 'main']);
    const ig = path.join(this.root, '.gitignore');
    if (!fs.existsSync(ig))
      await fsp.writeFile(ig, '.env\n.env.*\n!.env.example\nnode_modules/\n__pycache__/\n.venv/\n');
    await this.git(['add', '-A', '--', '.', ':(exclude,glob)**/.env', ':(exclude,glob)**/.env.*']);
    await this.git([
      ...(await this.who()),
      'commit',
      '--allow-empty',
      '-m',
      'Starting point, saved by Blockplan',
    ]);
    this.gitWhy = '';
    await this.gitInfo();
  }
  async who() {
    try {
      await this.git(['config', 'user.email']);
      return [];
    } catch {
      return ['-c', 'user.name=Blockplan', '-c', 'user.email=blockplan@localhost'];
    }
  }
  async files() {
    let l;
    try {
      const [all, gone] = await Promise.all(
        [['-co', '--exclude-standard'], ['-d']].map(a => this.git(['ls-files', '-z', ...a])),
      );
      const lost = new Set(gone.split('\0'));
      l = all.split('\0').filter(f => f && !lost.has(f));
    } catch {
      l = [];
      const walk = async (d, r) => {
        for (const e of await fsp.readdir(d, { withFileTypes: true })) {
          if (l.length > 8000 || SKIP.has(e.name)) continue;
          const p = r ? r + '/' + e.name : e.name;
          if (e.isDirectory()) await walk(path.join(d, e.name), p);
          else if (e.isFile()) l.push(p);
        }
      };
      await walk(this.root, '');
    }
    return [...new Set(l)].sort().slice(0, 8000);
  }
  async setMap(m) {
    this.map = cleanMap(m);
    this.drawn = false;
    await writeAtomic(this.mapFile, JSON.stringify(this.map, null, 1) + '\n');
    this.mapTime = this.mtime(this.mapFile);
    await this.scan(true);
    this.eng.emit(this, { type: 'map', map: this.map });
  }
  save() {
    clearTimeout(this.t);
    this.t = setTimeout(() => {
      writeAtomic(this.store, JSON.stringify(this.saved)).catch(() => {});
      this.eng.emit(this, { type: 'blocks', blocks: this.view() });
    }, 80);
  }
  view() {
    const o = {};
    for (const b of this.map.blocks) {
      const s = this.st(b.id);
      o[b.id] = {
        ...s,
        sid: undefined,
        asks: (s.asks || []).map(({ input, ...a }) => a),
        chat: s.chat.slice(-120),
        ver: this.live[b.id]?.ver || '',
        where: s.changed.length || this.procs[b.id] ? b.id : 'main',
        exists: !!this.live[b.id]?.ok,
      };
    }
    return o;
  }
  // Watches each block's picture, in your copy and the agent's.
  async scan(quiet) {
    let hit = false;
    const look = async b => {
      const w = this.saved.blocks[b.id],
        rel = /^http:/.test(b.preview) ? '' : b.preview,
        own = b.files.filter(f => !f.endsWith('/')).slice(0, 12),
        agent = w && (w.changed.length || this.procs[b.id]);
      const v = (
        await Promise.all(
          [this.root, ...(agent ? [this.tree(b.id)] : [])].map(async r =>
            (await Promise.all([rel, ...own].map(f => (f ? this.changed(path.join(r, f)) : 0)))).join(),
          ),
        )
      ).join('|');
      if (this.live[b.id]?.ver !== v) {
        this.live[b.id] = {
          ver: v,
          ok:
            (!!rel && fs.existsSync(path.join(agent ? this.tree(b.id) : this.root, rel))) ||
            (!rel && !!b.preview),
        };
        hit = true;
      }
    };
    await Promise.all(this.map.blocks.map(look));
    if (this.mapTime !== this.mtime(this.mapFile)) {
      this.mapTime = this.mtime(this.mapFile);
      try {
        this.map = cleanMap(JSON.parse(await fsp.readFile(this.mapFile, 'utf8')));
        this.eng.emit(this, { type: 'map', map: this.map });
        hit = true;
      } catch {
        /* half-written: try again on the next change */
      }
    }
    if (hit && !quiet) this.eng.emit(this, { type: 'blocks', blocks: this.view() });
  }
  async pending(id) {
    const t = this.tree(id);
    if (!fs.existsSync(t)) return { files: [], diff: '' };
    await this.git(['add', '-A'], t);
    const mb = (
      await this.git(['merge-base', 'HEAD', (await this.git(['rev-parse', 'HEAD'])).trim()], t)
    ).trim();
    const raw = (await this.git(['diff', '--cached', '--no-renames', '--name-status', '-z', mb], t))
        .split('\0')
        .filter(Boolean),
      files = [],
      b = this.map.blocks.find(x => x.id === id);
    for (let i = 0; i + 1 < raw.length; i += 2)
      files.push({ status: raw[i], path: raw[i + 1], outside: !!b && !owns(b, raw[i + 1]) });
    return { files, mb };
  }
  async changes(id) {
    this.block(id);
    return this.serial(async () => {
      const p = await this.pending(id);
      let diff = p.files.length
        ? await this.git(['diff', '--cached', '--no-renames', '--no-ext-diff', p.mb], this.tree(id))
        : '';
      const cut = diff.length > 400000;
      return { files: p.files, diff: diff.slice(0, 400000), cut };
    });
  }
  async ready(id) {
    if (!this.gitOk)
      throw fail(
        this.gitWhy === 'nogit' ? 'Agents need a saved starting point in this folder first.' : this.gitWhy,
        409,
      );
    const t = this.tree(id),
      br = 'blockplan/' + id;
    if (!fs.existsSync(t)) {
      await this.git(['worktree', 'prune']);
      let has = true;
      try {
        await this.git(['rev-parse', '--verify', '-q', 'refs/heads/' + br]);
      } catch {
        has = false;
      }
      await fsp.mkdir(this.trees, { recursive: true });
      await this.git(has ? ['worktree', 'add', t, br] : ['worktree', 'add', '-b', br, t]);
    }
    if (!(await this.pending(id)).files.length) {
      const head = (await this.git(['rev-parse', 'HEAD'])).trim();
      try {
        await this.git(['merge', '--ff-only', head], t);
      } catch {
        throw fail(`The agent's copy (branch ${br}) has commits yours doesn't. Sort that branch out first.`);
      }
    }
    return t;
  }
  async count(id) {
    try {
      const p = await this.serial(() => this.pending(id));
      this.st(id).changed = p.files;
    } catch {
      /* git busy: the next step recounts */
    }
    await this.scan(true);
    this.save();
  }
  async approve(id, outsideOk) {
    const b = this.block(id),
      s = this.st(id);
    if (this.procs[id]) throw fail('Wait for the agent to finish, or stop it.', 409);
    return this.serial(async () => {
      const t = this.tree(id),
        { files } = await this.pending(id);
      if (!files.length) throw fail('There is nothing to approve.');
      const out = files.filter(f => f.outside);
      if (out.length && !outsideOk)
        throw Object.assign(fail('This also changes files outside the block.', 409), {
          outside: out.map(f => f.path),
        });
      const who = await this.who(),
        msg = `${b.name}: ${(s.task || 'update').slice(0, 60)}`;
      if ((await this.git(['diff', '--cached', '--name-only'], t)).trim())
        await this.git([...who, 'commit', '--no-verify', '-m', msg], t);
      try {
        await this.git([...who, 'merge', '--no-ff', '--no-verify', '-m', msg, 'blockplan/' + id]);
      } catch (e) {
        const both = (await this.git(['diff', '--name-only', '--diff-filter=U']).catch(() => '')).trim();
        if (both) await this.git(['merge', '--abort']).catch(() => {});
        throw fail(
          both
            ? `You and the agent both changed ${both.split('\n').join(', ')}. Nothing was merged.`
            : 'Nothing was merged. Git said: ' + e.message,
          409,
        );
      }
      await this.git(['merge', '--ff-only', (await this.git(['rev-parse', 'HEAD'])).trim()], t);
      s.changed = [];
      s.status = 'idle';
      s.activity = 'Approved';
      s.chat.push({
        who: 'note',
        text: `You approved ${files.length} file${files.length > 1 ? 's' : ''}. They're in your project now.`,
        at: Date.now(),
        undo: (await this.git(['rev-parse', 'HEAD'])).trim(),
      });
      await this.scan(true);
      this.save();
    });
  }
  // Takes back one approval with a new commit, so nothing is erased.
  async undo(id, sha) {
    this.block(id);
    const s = this.st(id),
      n = s.chat.find(c => c.undo === sha);
    if (!n || !/^[0-9a-f]{40}$/.test(sha)) throw fail('That approval is not here.', 404);
    return this.serial(async () => {
      try {
        await this.git([...(await this.who()), 'revert', '--no-edit', '-m', '1', sha]);
      } catch (e) {
        await this.git(['revert', '--abort']).catch(() => {});
        throw fail(
          'Those files have changed since, so Blockplan left them alone. Git said: ' +
            e.message.split('\n')[0],
          409,
        );
      }
      delete n.undo;
      s.chat.push({ who: 'note', text: 'You undid that approval.', at: Date.now() });
      await this.scan(true);
      this.save();
    });
  }
  async grep(q) {
    q = String(q || '').slice(0, 200);
    if (q.length < 3) return [];
    const git = this.gitOk || fs.existsSync(path.join(this.root, '.git'));
    const out = await this.git([
      'grep',
      '-n',
      '-I',
      '-i',
      '-F',
      '--max-count=3',
      ...(git ? ['--untracked'] : ['--no-index', '--exclude-standard']),
      '-e',
      q,
      '--',
      '.',
      ':(exclude,glob)**/.env',
      ':(exclude,glob)**/.env.*',
    ]).catch(e => e.out || '');
    return out
      .split('\n')
      .filter(Boolean)
      .slice(0, 30)
      .map(l => {
        const m = l.match(/^(.*?):(\d+):(.*)$/);
        return m && { f: m[1], n: +m[2], text: m[3].trim().slice(0, 140) };
      })
      .filter(Boolean);
  }
  async discard(id) {
    this.block(id);
    if (this.procs[id]) throw fail('Stop the agent first.', 409);
    const s = this.st(id);
    return this.serial(async () => {
      const t = this.tree(id);
      if (fs.existsSync(t)) {
        await this.git(['reset', '--hard', (await this.git(['rev-parse', 'HEAD'])).trim()], t);
        await this.git(['clean', '-fdq'], t);
      }
      s.changed = [];
      s.status = 'idle';
      s.activity = 'Changes thrown away';
      s.chat.push({ who: 'note', text: "You threw away the agent's changes.", at: Date.now() });
      await this.scan(true);
      this.save();
    });
  }
  async check(id, byHand) {
    const b = this.block(id),
      s = this.st(id);
    if (!b.check) throw fail('This block has no check yet.');
    if (byHand && !this.saved.okChecks.includes(b.check)) this.saved.okChecks.push(b.check);
    s.check = { running: true };
    this.save();
    const cwd = s.changed.length ? this.tree(id) : this.root;
    return new Promise(res => {
      const p = spawn(b.check, { cwd, shell: true, windowsHide: true, detached: !WIN });
      let o = '';
      const add = d => (o = (o + d).slice(-8000));
      p.stdout.on('data', add);
      p.stderr.on('data', add);
      const k = setTimeout(() => {
        o += '\nStopped after 2 minutes.';
        if (WIN) execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], () => {});
        else
          try {
            process.kill(-p.pid);
          } catch {}
      }, 120000);
      p.on('error', e => add(e.message));
      p.on('close', c => {
        clearTimeout(k);
        s.check = { ok: c === 0, text: o.trim(), at: Date.now(), on: cwd === this.root ? 'main' : 'agent' };
        this.save();
        res(s.check);
      });
    });
  }
  snapshot() {
    return {
      id: this.id,
      name: this.map.name || path.basename(this.root),
      root: this.root,
      map: this.map,
      drawn: this.drawn,
      drawing: this.drawing || null,
      warn: this.mapError || '',
      mapHere: this.mapFile === this.shared,
      leftover: !!this.leftover,
      git: { ok: this.gitOk, why: this.gitWhy, branch: this.branch },
      key: this.key,
      trusted: !!this.saved.trusted,
      blocks: this.view(),
      ui: this.saved.ui || null,
    };
  }
}

module.exports = { Project };
