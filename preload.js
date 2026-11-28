'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const listeners = new Set();
ipcRenderer.on('store:changed', (_e, key) => { for (const fn of listeners) { try { fn(key); } catch {} } });

contextBridge.exposeInMainWorld('arbolesNative', {
  read: rel => ipcRenderer.invoke('store:read', rel),
  write: (rel, text) => ipcRenderer.invoke('store:write', rel, text),
  remove: rel => ipcRenderer.invoke('store:remove', rel),
  list: rel => ipcRenderer.invoke('store:list', rel),
  onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); },
  mkdir: p => ipcRenderer.invoke('disk:mkdir', p),
  exists: p => ipcRenderer.invoke('disk:exists', p),
  writeFile: (p, text) => ipcRenderer.invoke('disk:writeFile', p, text),
  openPath: p => ipcRenderer.invoke('disk:openPath', p),
  openData: () => ipcRenderer.invoke('data:open'),
  save: (name, text) => ipcRenderer.invoke('download:save', name, text),
  aiStatus: () => ipcRenderer.invoke('ai:status'),
  aiSetKey: k => ipcRenderer.invoke('ai:setKey', k),
  aiClearKey: () => ipcRenderer.invoke('ai:clearKey'),
  aiCall: body => ipcRenderer.invoke('ai:call', body),
  checkUpdates: () => ipcRenderer.invoke('upd:check'),
  info: () => ipcRenderer.invoke('app:info')
});
