const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('ragGeminiVault', {
  read: () => ipcRenderer.invoke('gemini-key', 'read'),
  write: value => ipcRenderer.invoke('gemini-key', 'write', value),
  remove: () => ipcRenderer.invoke('gemini-key', 'remove'),
})
