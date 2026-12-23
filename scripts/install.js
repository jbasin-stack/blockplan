'use strict';
// Builds the app and installs it for you alone, with shortcuts: npm run install-app. No administrator rights needed.
// Run it again after an update. BLOCKPLAN_INSTALL_DIR changes where it goes.
const { spawnSync } = require('child_process');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const root = path.join(__dirname, '..'),
  home = os.homedir(),
  // --here keeps the installed app inside this folder, next to the code. Later installs remember that.
  inside = path.join(root, 'installed'),
  given =
    process.env.BLOCKPLAN_INSTALL_DIR ||
    (process.argv.includes('--here') || fs.existsSync(inside) ? inside : ''),
  built = path.join(root, 'dist', `Blockplan-${process.platform}-${process.arch}`);

const stop = m => {
  console.error('\n' + m);
  process.exit(1);
};
const swap = (from, to) => {
  // Move the old one aside first, so a failed copy never leaves half an app.
  const old = to + '.old';
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(to))
    try {
      fs.renameSync(to, old);
    } catch {
      stop('Blockplan is open. Close it, then run this again.');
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
  // Windows locks the folder of a running program, and sometimes of one that already ended. So each install
  // gets a folder of its own, and "current" points to the newest. The shortcuts go through "current".
  const home_ = given || path.join(process.env.LOCALAPPDATA, 'Programs', 'Blockplan'),
    versions = path.join(home_, 'versions'),
    name = `${require('../package.json').version}-${Date.now().toString(36)}`,
    to = path.join(versions, name),
    current = path.join(home_, 'current');
  fs.mkdirSync(versions, { recursive: true });
  try {
    fs.cpSync(built, to, { recursive: true, verbatimSymlinks: true });
  } catch (e) {
    fs.rmSync(to, { recursive: true, force: true });
    stop(`Blockplan could not be copied: ${e.message}`);
  }
  if (fs.lstatSync(current, { throwIfNoEntry: false })) fs.unlinkSync(current); // only the link, not what it points to
  fs.symlinkSync(to, current, 'junction');
  console.log('Adding shortcuts. This first start is the slow one: your antivirus checks the app now.');
  const began = Date.now(),
    exe = path.join(current, 'Blockplan.exe'),
    r = spawnSync(path.join(to, 'Blockplan.exe'), ['--add-shortcuts'], {
      stdio: 'inherit',
      env: { ...process.env, BLOCKPLAN_EXE: exe },
    });
  if (r.status) stop(`The app is in ${to}, but the shortcuts could not be made. Open Blockplan.exe there.`);
  console.log(`Checked in ${Math.round((Date.now() - began) / 1000)} seconds.`);
  // Older versions go now if nothing uses them, or with a later install. The rename fails while one is in use.
  let kept = 0;
  const clear = f => {
    try {
      fs.renameSync(f, f + '.old');
      fs.rmSync(f + '.old', { recursive: true, force: true });
    } catch {
      kept++;
    }
  };
  for (const f of fs.readdirSync(versions)) if (f !== name) clear(path.join(versions, f));
  // Before 0.3 the program sat directly in this folder.
  if (!given && fs.existsSync(path.join(home_, 'Blockplan.exe')))
    for (const f of fs.readdirSync(home_))
      if (!['versions', 'current'].includes(f)) clear(path.join(home_, f));
  console.log(`\nInstalled in ${to}.\nOpen Blockplan from the desktop or the Start menu.`);
  if (kept)
    console.log(
      'An older version is still in use, so its files stay until a later install. If its window is open, close it to get the new one.',
    );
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
