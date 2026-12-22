'use strict';
// Finding and starting the Claude Code that is already on this computer. Blockplan never signs anyone in
// and never reads a credential: Claude Code handles that itself.
const fs = require('fs'),
  os = require('os'),
  path = require('path');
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
// What to start, and with which settings, so a session inside Blockplan never thinks it is inside another one.
function command(bin, args) {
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
  let node = process.execPath;
  // On Windows our own program can't print to a terminal, so a script needs the real Node.
  if (js && WIN)
    node =
      (process.env.PATH || '')
        .split(path.delimiter)
        .map(d => d && path.join(d, 'node.exe'))
        .find(f => f && fs.existsSync(f)) || node;
  if (js && node === process.execPath) env.ELECTRON_RUN_AS_NODE = '1';
  return { file: js ? node : bin, args: js ? [bin, ...args] : args, env };
}
module.exports = { findClaude, command };
