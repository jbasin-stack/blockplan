'use strict';
// Builds the app and installs it for you alone, with shortcuts: npm run install-app. No administrator rights needed.
// Run it again after an update. BLOCKPLAN_INSTALL_DIR changes where it goes.
const { spawnSync } = require('child_process');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const root = path.join(__dirname, '..'),
  home = os.homedir(),
  given = process.env.BLOCKPLAN_INSTALL_DIR,
  built = path.join(root, 'dist', `Blockplan-${process.platform}-${process.arch}`);

const stop = m => {
  console.error('\n' + m);
  process.exit(1);
};
// On Windows a program that already ended can stay listed and keep its folder locked until a restart.
const stuck = () => {
  if (process.platform !== 'win32') return 'Blockplan is open. Close it, then run this again.';
  const r = spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      '@(Get-Process Blockplan -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }).Count',
    ],
    { encoding: 'utf8' },
  );
  return r.status === 0 && r.stdout.trim() === '0'
    ? 'Blockplan has no window open, but Windows still holds its folder. Restart the computer (Restart, not Shut down), then run this again before opening Blockplan.'
    : 'Blockplan is open. Close it, then run this again.';
};
const swap = (from, to) => {
  // Move the old one aside first, so a failed copy never leaves half an app.
  const old = to + '.old';
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(to))
    try {
      fs.renameSync(to, old);
    } catch {
      stop(stuck());
    }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });
  } catch (e) {
    fs.rmSync(to, { recursive: true, force: true });
    if (fs.existsSync(old)) fs.renameSync(old, to);
    stop(`Blockplan could not be copied: ${e.message}`);
  }
  fs.rmSync(old, { recursive: true, force: true });
};

if (process.platform === 'darwin') {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'package.js')], {
    cwd: root,
    stdio: 'inherit',
  });
  if (r.status || !fs.existsSync(built)) stop('Building the app failed. The message above says why.');
} else {
  // Electron's own program file, copied as it is and only renamed. Stamping our icon and name into it, as
  // packagers do, makes a program no antivirus has seen before, and Windows can hold those for a long check.
  const bare = path.dirname(require('electron')),
    app = path.join(built, 'resources', 'app'),
    exe = process.platform === 'win32' ? '.exe' : '';
  console.log('Copying the app...');
  fs.rmSync(built, { recursive: true, force: true });
  fs.cpSync(bare, built, { recursive: true, verbatimSymlinks: true });
  fs.renameSync(path.join(built, 'electron' + exe), path.join(built, 'Blockplan' + exe));
  fs.rmSync(path.join(built, 'resources', 'default_app.asar'), { force: true });
  for (const f of ['app', 'engine', 'ui', 'package.json', 'LICENSE', 'THIRD_PARTY.md'])
    fs.cpSync(path.join(root, f), path.join(app, f), {
      recursive: true,
      filter: f => !/\.src\.js$|__pycache__/.test(f),
    });
  // The terminal: only the part built for this system.
  const pty = path.join('node_modules', 'node-pty'),
    here = `${process.platform}-${process.arch}`;
  for (const f of ['package.json', 'LICENSE', 'lib', 'build/Release', 'prebuilds/' + here])
    if (fs.existsSync(path.join(root, pty, f)))
      fs.cpSync(path.join(root, pty, f), path.join(app, pty, f), {
        recursive: true,
        filter: f => !/\.(pdb|test\.js|map)$|obj\.target/.test(f),
      });
}

if (process.platform === 'win32') {
  const to = given || path.join(process.env.LOCALAPPDATA, 'Programs', 'Blockplan'),
    exe = path.join(to, 'Blockplan.exe');
  swap(built, to);
  console.log('Adding shortcuts. This first start is the slow one: your antivirus checks the app now.');
  const began = Date.now(),
    r = spawnSync(exe, ['--add-shortcuts'], { stdio: 'inherit' });
  if (r.status) stop(`The app is in ${to}, but the shortcuts could not be made. Open Blockplan.exe there.`);
  console.log(`Checked in ${Math.round((Date.now() - began) / 1000)} seconds.`);
  console.log(`\nInstalled in ${to}.\nOpen Blockplan from the desktop or the Start menu.`);
} else if (process.platform === 'darwin') {
  const to = path.join(given || path.join(home, 'Applications'), 'Blockplan.app');
  swap(path.join(built, 'Blockplan.app'), to);
  console.log(`\nInstalled in ${to}. Open Blockplan from Launchpad or Spotlight.`);
} else {
  const to = given || path.join(home, '.local', 'share', 'blockplan'),
    apps = path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'applications');
  swap(built, to);
  fs.mkdirSync(apps, { recursive: true });
  fs.writeFileSync(
    path.join(apps, 'blockplan.desktop'),
    `[Desktop Entry]
Type=Application
Name=Blockplan
Comment=A map of everything you're building, with a coding agent on each block
Exec="${to}/Blockplan"
Icon=${to}/resources/app/app/icons/icon.png
Categories=Development;
Terminal=false
`,
  );
  console.log(`\nInstalled in ${to}. Open Blockplan from your applications menu.`);
}
