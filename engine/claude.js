'use strict';
// Finding and starting the Claude Code that is already on this computer. Blockplan never signs anyone in
// and never reads a credential: Claude Code handles that itself.
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const { spawn } = require('child_process');
const { WIN, fail } = require('./util');

function findClaude(given) {
  if (given) return given;
  const names = WIN ? ['claude.exe', 'claude.cmd'] : ['claude'];
  for (const d of [
    ...(process.env.PATH || '').split(path.delimiter),
    path.join(os.homedir(), '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ])
    for (const n of names) if (d && fs.existsSync(path.join(d, n))) return path.join(d, n);
  return null;
}

// npm's claude.cmd is only a pointer. Follow it, so nothing ever goes through a shell.
function realClaude(bin) {
  if (!/\.cmd$/i.test(bin)) return bin;
  const m = fs.readFileSync(bin, 'utf8').match(/%~?dp0%?\\([^"\r\n]+?\.(?:exe|[cm]?js))"/i);
  if (!m)
    throw fail(
      `Blockplan can't tell what ${bin} starts. Install Claude Code with its own installer instead.`,
      409,
    );
  return path.join(path.dirname(bin), m[1]);
}
function launch(bin, args, cwd) {
  const env = { ...process.env };
  for (const k of [
    'CLAUDECODE',
    'CLAUDE_CODE_ENTRYPOINT',
    'CLAUDE_CODE_SESSION_ID',
    'CLAUDE_CODE_CHILD_SESSION',
    'NODE_OPTIONS',
  ])
    delete env[k];
  bin = realClaude(bin);
  const js = /\.[cm]?js$/i.test(bin);
  if (js) env.ELECTRON_RUN_AS_NODE = '1';
  return spawn(js ? process.execPath : bin, js ? [bin, ...args] : args, {
    cwd,
    env,
    windowsHide: true,
    detached: !WIN,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}
// A message stream that stays open, so you can talk to an agent while it works.
function inbox() {
  const q = [];
  let wake,
    shut = false;
  return {
    push(text) {
      q.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null });
      wake?.();
    },
    close() {
      shut = true;
      wake?.();
    },
    get open() {
      return !shut;
    },
    get waiting() {
      return q.length;
    },
    async *[Symbol.asyncIterator]() {
      for (;;) {
        if (q.length) yield q.shift();
        else if (shut) return;
        else await new Promise(r => (wake = r));
      }
    },
  };
}

module.exports = { findClaude, launch, inbox };
