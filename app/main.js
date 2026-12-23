'use strict';
const {
    app,
    BrowserWindow,
    dialog,
    ipcMain,
    shell,
    Menu,
    Notification,
    powerSaveBlocker,
    webContents,
  } = require('electron'),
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
// A page as a picture, so Claude can check its own work. It loads out of sight and closes again.
const look = async (url, width, height) => {
  const w = new BrowserWindow({
    width,
    height,
    useContentSize: true,
    show: false,
    webPreferences: { partition: 'look', sandbox: true, offscreen: true },
  });
  try {
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await Promise.race([
      w.loadURL(url),
      new Promise((_, no) =>
        setTimeout(no, 15000, new Error('That page took longer than 15 seconds to load.')),
      ),
    ]);
    await new Promise(r => setTimeout(r, 700)); // let it draw
    return (await w.webContents.capturePage()).toPNG();
  } finally {
    w.destroy();
  }
};
const addShortcuts = () => {
  // The path that stays the same from one version to the next.
  const exe = process.env.BLOCKPLAN_EXE || process.execPath;
  const icon = path.join(path.dirname(exe), 'resources', 'app', 'app', 'icons', 'icon.ico'),
    made = [
      app.getPath('desktop'),
      path.join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs'),
    ].map(d =>
      shell.writeShortcutLink(path.join(d, 'Blockplan.lnk'), 'create', {
        target: exe,
        cwd: path.dirname(exe),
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
    backgroundColor: '#ffffff',
    title: 'Blockplan',
    icon: path.join(__dirname, 'icons', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      webviewTag: true, // the browser tab; locked down in will-attach-webview
    },
  });
  times.window = Date.now();
  Menu.setApplicationMenu(null);
  eng = await require('../engine').start({
    data: path.join(app.getPath('userData'), 'engine'),
    look,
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
  // Pages in the browser tab get no access to the app: their own storage, no Node, no preload.
  win.webContents.on('will-attach-webview', (e, prefs, params) => {
    delete prefs.preload;
    Object.assign(prefs, {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    });
    params.partition = 'persist:pages';
    if (params.src && !/^(https?:|about:blank)/.test(params.src)) e.preventDefault();
  });
  win.webContents.on('did-attach-webview', (_e, w) => {
    const web = u => /^https?:/.test(u);
    w.on('will-navigate', (e, u) => web(u) || e.preventDefault());
    w.setWindowOpenHandler(({ url }) => {
      if (web(url)) w.loadURL(url);
      return { action: 'deny' };
    });
    w.session.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  });
  ipcMain.handle('shot', async (e, id) => {
    if (!mine(e)) return null;
    const w = webContents.fromId(+id);
    if (w?.hostWebContents !== win.webContents) return null;
    const f = path.join(app.getPath('temp'), `blockplan-page-${Date.now()}.png`);
    fs.writeFileSync(f, (await w.capturePage()).toPNG());
    return f;
  });
  // While Claude works, the computer doesn't go to sleep by itself. The screen may still turn off.
  let awake = null;
  setInterval(() => {
    const n = eng.busy();
    if (n && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
    else if (!n && awake !== null) {
      powerSaveBlocker.stop(awake);
      awake = null;
    }
  }, 5000).unref?.();
  win.on('close', e => {
    const n = eng.busy();
    if (
      n &&
      dialog.showMessageBoxSync(win, {
        type: 'question',
        buttons: ['Keep Blockplan open', 'Stop and close'],
        defaultId: 0,
        cancelId: 0,
        message: 'Claude is still working.',
        detail:
          'Closing Blockplan stops it. Files it already saved are kept, and you can continue from there next time.',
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
app.on('window-all-closed', () => app.quit());
// Everything Blockplan started ends before Blockplan does, so nothing stays behind. Five seconds at most.
let leaving = false;
app.on('will-quit', async e => {
  if (!eng) return;
  e.preventDefault();
  if (leaving) return;
  leaving = true;
  await Promise.race([eng.close(), new Promise(r => setTimeout(r, 5000))]).catch(() => {});
  app.exit(0);
});
