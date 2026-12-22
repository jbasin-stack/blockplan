const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  pick: () => ipcRenderer.invoke('pick'),
  open: (pid, how, file) => ipcRenderer.invoke('open', pid, how, file),
  browser: true,
  shot: id => ipcRenderer.invoke('shot', id),
  usable: () => ipcRenderer.send('usable'),
  onShow: fn => ipcRenderer.on('show', (_e, x) => fn(x)),
});
