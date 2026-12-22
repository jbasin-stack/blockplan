'use strict';
// One open folder: its map and its files.
const fs = require('fs'),
  fsp = fs.promises,
  path = require('path'),
  crypto = require('crypto');
const { fail, run, writeAtomic } = require('./util');
const { cleanMap, drawMap } = require('./map');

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
    this.key = crypto.createHmac('sha256', eng.secret).update(this.id).digest('hex').slice(0, 36);
    this.live = {};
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
    delete this.saved.blocks; // from 0.2
  }
  // Changes to the map happen one after another.
  serial(fn) {
    const p = this.lock.then(fn);
    this.lock = p.catch(() => {});
    return p;
  }
  git(args, cwd = this.root) {
    return run('git', [...GIT, ...args], { cwd });
  }
  block(id) {
    const b = this.map.blocks.find(x => x.id === id);
    if (!b) throw fail('That block is not on the map.', 404);
    return b;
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
    await this.scan(true);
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
    return Object.fromEntries(this.map.blocks.map(b => [b.id, { ver: this.live[b.id]?.ver || '' }]));
  }
  // Watches each block's picture.
  async scan(quiet) {
    let hit = false;
    const look = async b => {
      const rel = /^http:/.test(b.preview) ? '' : b.preview,
        own = b.files.filter(f => !f.endsWith('/')).slice(0, 12),
        v = (
          await Promise.all([rel, ...own].map(f => (f ? this.changed(path.join(this.root, f)) : 0)))
        ).join();
      if (this.live[b.id]?.ver !== v) {
        this.live[b.id] = { ver: v };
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
  snapshot() {
    return {
      id: this.id,
      name: this.map.name || path.basename(this.root),
      root: this.root,
      map: this.map,
      drawn: this.drawn,
      warn: this.mapError || '',
      mapHere: this.mapFile === this.shared,
      leftover: !!this.leftover,
      key: this.key,
      blocks: this.view(),
      ui: this.saved.ui || null,
    };
  }
}

module.exports = { Project };
