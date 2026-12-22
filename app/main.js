'use strict';
const { app, BrowserWindow, dialog, ipcMain, shell, Menu, Notification } = require('electron'),
  fs = require('fs'),
  path = require('path');
let win, eng;
const times = { began: Math.round(process.getCreationTime() || Date.now()), code: Date.now() },
  installing = process.argv.includes('--add-shortcuts');
app.setAppUserModelId('blockplan.desktop');
// Nothing here needs the internet, so don't check for updates or download anything at launch.
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
if (!installing && !app.requestSingleInstanceLock()) app.exit();
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
// The installer runs the installed app once with this, so Windows and the antivirus check it then, not when you first open it.
const addShortcuts = () => {
  const icon = path.join(__dirname, 'icons', 'icon.ico'),
    made = [
      app.getPath('desktop'),
      path.join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs'),
    ].map(d =>
      shell.writeShortcutLink(path.join(d, 'Blockplan.lnk'), 'create', {
        target: process.execPath,
        cwd: path.dirname(process.execPath),
        description: 'A map of everything you are building',
        icon,
        iconIndex: 0,
        appUserModelId: 'blockplan.desktop',
      }),
    );
  app.exit(made.every(Boolean) ? 0 : 1);
};
// How long the last launches took, in milliseconds since you clicked: startup.log in the app's data folder.
const note = () => {
  const f = path.join(app.getPath('userData'), 'startup.log'),
    ms = k => `${k} ${times[k] - times.began}`;
  let old = [];
  try {
    old = fs.readFileSync(f, 'utf8').trim().split('\n').slice(-19);
  } catch {}
  const line = [new Date(times.began).toISOString(), ...['code', 'ready', 'window', 'usable'].map(ms)].join(
    '  ',
  );
  fs.promises.writeFile(f, [...old, line].join('\n') + '\n').catch(() => {});
};
app.whenReady().then(async () => {
  if (installing) return addShortcuts();
  times.ready = Date.now();
  win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: '#0d141d',
    title: 'Blockplan',
    icon: path.join(__dirname, 'icons', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  times.window = Date.now();
  Menu.setApplicationMenu(null);
  eng = await require('../engine').start({
    data: path.join(app.getPath('userData'), 'engine'),
    onNeed: n => {
      // only when you're looking elsewhere
      if (!win || win.isDestroyed() || win.isFocused()) return;
      win.flashFrame(true);
      if (!Notification.isSupported()) return;
      const t = new Notification({ title: `${n.name}: ${n.text}`, body: n.project });
      t.on('click', () => {
        win.show();
        win.focus();
        win.webContents.send('show', { pid: n.pid, block: n.block });
      });
      t.show();
    },
  });
  if (win.isDestroyed()) return eng.close(); // closed while starting
  const origin = new URL(eng.url).origin;
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }],
      },
      { role: 'windowMenu' },
    ]),
  );
  win.setMenuBarVisibility(false);
  win.setAutoHideMenuBar(true);
  const mine = e =>
    e.senderFrame &&
    e.senderFrame.url.startsWith(origin + '/') &&
    e.senderFrame === win.webContents.mainFrame;
  ipcMain.handle('pick', async e => {
    if (!mine(e)) return null;
    const r = await dialog.showOpenDialog(win, {
      title: 'Open a project folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    return r.canceled ? null : r.filePaths[0];
  });
  win.on('focus', () => win.flashFrame(false));
  ipcMain.once('usable', () => {
    times.usable = Date.now();
    note();
  });
  ipcMain.handle('open', async (e, pid, how, file) => {
    if (!mine(e)) return;
    const root = eng.folder(String(pid));
    if (!root) return;
    if (how === 'folder') return shell.openPath(root);
    const full = file ? path.resolve(root, String(file)) : root;
    if (path.relative(root, full).startsWith('..')) return;
    return shell.openExternal('vscode://file/' + encodeURI(full.replace(/\\/g, '/').replace(/^\//, '')));
  });
  win.webContents.on('will-navigate', (e, u) => {
    if (!u.startsWith(origin + '/')) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.session.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  win.on('close', e => {
    const n = eng.busy();
    if (
      n &&
      dialog.showMessageBoxSync(win, {
        type: 'question',
        buttons: ['Keep Blockplan open', 'Stop agents and close'],
        defaultId: 0,
        cancelId: 0,
        message: `${n} agent${n > 1 ? 's are' : ' is'} still working.`,
        detail: 'Closing Blockplan stops them. Work they already saved is kept.',
      }) === 0
    )
      e.preventDefault();
  });
  // The page asks to stay open when a file has unsaved edits. Without this, Electron silently refuses to close.
  win.webContents.on('will-prevent-unload', e => {
    if (
      dialog.showMessageBoxSync(win, {
        type: 'question',
        buttons: ['Keep editing', 'Close without saving'],
        defaultId: 0,
        cancelId: 0,
        message: 'You have unsaved edits.',
      }) === 1
    )
      e.preventDefault();
  });
  win.loadURL(eng.url);
});
app.on('window-all-closed', () => {
  if (eng) eng.close();
  app.quit();
});
