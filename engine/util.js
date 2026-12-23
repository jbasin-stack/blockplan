'use strict';
const fs = require('fs'),
  fsp = fs.promises,
  path = require('path'),
  crypto = require('crypto');
const { execFile } = require('child_process');

const WIN = process.platform === 'win32';
// The native version also expands Windows short names like RUNNER~1, which git never returns.
const real = p => fs.realpathSync.native(p);
const fail = (msg, code = 400) => Object.assign(new Error(msg), { code });
const slug = s =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'block';

function run(cmd, args, opt = {}) {
  return new Promise((res, rej) =>
    execFile(cmd, args, { maxBuffer: 32e6, windowsHide: true, timeout: 60000, ...opt }, (e, out, err) =>
      e
        ? rej(
            Object.assign(fail((String(err).trim() || String(out).trim() || e.message).slice(0, 800)), {
              out: String(out),
            }),
          )
        : res(String(out)),
    ),
  );
}
const inside = (root, rel) => {
  if (typeof rel !== 'string' || rel.includes('\0')) throw fail('Bad path.');
  const full = path.resolve(root, rel),
    r = path.relative(root, full);
  if (!r || r.startsWith('..') || path.isAbsolute(r)) throw fail('That path is outside the project.', 403);
  if (r.split(path.sep).some(s => s === '.git')) throw fail('That path is off limits.', 403);
  // follow links: the nearest existing parent has to be in the project too
  let p = full;
  while (!fs.existsSync(p)) p = path.dirname(p);
  const rr = path.relative(real(root), real(p));
  if (rr.startsWith('..') || path.isAbsolute(rr)) throw fail('That path is outside the project.', 403);
  return full;
};
const writeAtomic = async (f, text) => {
  await fsp.mkdir(path.dirname(f), { recursive: true });
  const t = f + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  await fsp.writeFile(t, text);
  await fsp.rename(t, f);
};

const killTree = p => {
  if (!p?.pid) return;
  if (WIN) execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], () => {});
  else
    try {
      process.kill(-p.pid, 'SIGTERM');
    } catch {
      p.kill();
    }
};

// Ends a terminal and everything started in it, and says when it is gone.
const stopPty = p =>
  new Promise(done => {
    if (!p?.pid) return done(p?.kill?.());
    p.onExit(() => done());
    setTimeout(done, 3000);
    const kill = () => {
      try {
        p.kill();
      } catch {}
    };
    if (!WIN) return kill();
    // node-pty would start a second copy of Blockplan just to look up what runs in this terminal. taskkill
    // ends the whole tree without one.
    if (p._agent) p._agent._getConsoleProcessList = async () => [];
    execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }, kill);
  });

module.exports = {
  stopPty,
  WIN,
  real,
  fail,
  slug,
  run,
  inside,
  writeAtomic,
  killTree,
};
