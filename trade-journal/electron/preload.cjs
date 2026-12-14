const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('tj', {
  load: () => ipcRenderer.invoke('tj:load'),
  save: (data) => ipcRenderer.invoke('tj:save', data),
  openFile: (filters) => ipcRenderer.invoke('tj:open-file', filters),
  saveFile: (name, text) => ipcRenderer.invoke('tj:save-file', name, text),
  candles: (url) => ipcRenderer.invoke('tj:candles', url),
  candleGet: (id) => ipcRenderer.invoke('tj:candle-get', id),
  candlePut: (id, pack) => ipcRenderer.invoke('tj:candle-put', id, pack),
  candleList: () => ipcRenderer.invoke('tj:candle-list'),
  openDataFolder: () => ipcRenderer.invoke('tj:open-data-folder'),
});
