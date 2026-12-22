'use strict';
const { app, BrowserWindow, dialog, ipcMain, shell, Menu, Notification } = require('electron'),
  path = require('path'),
  { start } = require('../engine');
let win, eng;
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
app.whenReady().then(async () => {
  eng = await start({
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
  app.setAppUserModelId('blockplan.desktop');
  const origin = new URL(eng.url).origin;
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
    },
  });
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
