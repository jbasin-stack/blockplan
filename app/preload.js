const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  pick: () => ipcRenderer.invoke('pick'),
  open: (pid, how, file) => ipcRenderer.invoke('open', pid, how, file),
  onShow: fn => ipcRenderer.on('show', (_e, x) => fn(x)),
});
