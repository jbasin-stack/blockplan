'use strict';
// Builds the app for the system you're on: npm run package. Extra words go to the packager,
// for example: npm run package -- --platform=win32 --arch=x64
const { spawnSync } = require('child_process');
const leaveOut = [
  '^/(dist|test|demo|docs|scripts|\\.github)($|/)',
  'editor\\.src\\.js$',
  'claude-agent-sdk-',
];
const args = [
  '--yes',
  '@electron/packager@20',
  '.',
  'Blockplan',
  '--out=dist',
  '--overwrite',
  '--prune=true',
  '--no-asar',
  '--icon=app/icons/icon',
];
const quote = s => (process.platform === 'win32' ? `"${s}"` : `'${s}'`);
const all = [...args, ...leaveOut.map(p => quote('--ignore=' + p)), ...process.argv.slice(2)];
process.exit(spawnSync('npx ' + all.join(' '), { stdio: 'inherit', shell: true }).status ?? 1);
