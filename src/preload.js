const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('peek', {
  getState: () => ipcRenderer.invoke('get-state'),
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  refresh: () => ipcRenderer.invoke('refresh'),
  signIn: () => ipcRenderer.invoke('sign-in'),
  signOut: () => ipcRenderer.invoke('sign-out'),
  setSettings: (patch) => ipcRenderer.invoke('set-settings', patch),
  testAlert: () => ipcRenderer.invoke('test-alert'),
  toggleWidget: () => ipcRenderer.invoke('toggle-widget'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openLogs: () => ipcRenderer.invoke('open-logs'),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  hidePopup: () => ipcRenderer.invoke('hide-popup'),
  openPopup: () => ipcRenderer.invoke('open-popup'),
  quit: () => ipcRenderer.invoke('quit')
});
