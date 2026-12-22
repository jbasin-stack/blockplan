'use strict';
// Builds the app and installs it for you alone, with shortcuts: npm run install-app. No administrator rights needed.
// Run it again after an update. BLOCKPLAN_INSTALL_DIR changes where it goes.
const { spawnSync, execFileSync } = require('child_process');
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

const r = spawnSync(process.execPath, [path.join(__dirname, 'package.js')], { cwd: root, stdio: 'inherit' });
if (r.status || !fs.existsSync(built)) stop('Building the app failed. The message above says why.');

if (process.platform === 'win32') {
  const to = given || path.join(process.env.LOCALAPPDATA, 'Programs', 'Blockplan'),
    exe = path.join(to, 'Blockplan.exe');
  swap(built, to);
  // Windows knows where the desktop really is, which can be inside OneDrive.
  const ps = `$s = New-Object -ComObject WScript.Shell
foreach ($d in 'Desktop', 'Programs') {
  $l = $s.CreateShortcut((Join-Path ([Environment]::GetFolderPath($d)) 'Blockplan.lnk'))
  $l.TargetPath = $env:BLOCKPLAN_EXE
  $l.WorkingDirectory = Split-Path $env:BLOCKPLAN_EXE
  $l.Save()
}`;
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    env: { ...process.env, BLOCKPLAN_EXE: exe },
    stdio: 'inherit',
  });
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
