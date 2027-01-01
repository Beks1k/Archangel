import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC, type AgentEvent, type ArchangelApi } from '../shared/ipc';

const api: ArchangelApi = {
  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  setSettings: (patch) => ipcRenderer.invoke(IPC.setSettings, patch),
  pickFolder: () => ipcRenderer.invoke(IPC.pickFolder),
  pickSoundFile: () => ipcRenderer.invoke(IPC.pickSoundFile),
  readSoundFile: (path) => ipcRenderer.invoke(IPC.readSoundFile, path),
  sendPrompt: (args) => ipcRenderer.invoke(IPC.sendPrompt, args),
  stop: () => ipcRenderer.invoke(IPC.stop),
  newSession: () => ipcRenderer.invoke(IPC.newSession),
  listSessions: (cwd) => ipcRenderer.invoke(IPC.listSessions, cwd),
  openSession: (args) => ipcRenderer.invoke(IPC.openSession, args),
  setModel: (model) => ipcRenderer.invoke(IPC.setModel, model),
  respondPermission: (id, decision) => ipcRenderer.invoke(IPC.respondPermission, id, decision),
  getFileDiff: (path) => ipcRenderer.invoke(IPC.getFileDiff, path),
  refreshUsage: () => ipcRenderer.invoke(IPC.refreshUsage),
  onEvent: (cb) => {
    const listener = (_: IpcRendererEvent, e: AgentEvent) => cb(e);
    ipcRenderer.on(IPC.event, listener);
    return () => { ipcRenderer.removeListener(IPC.event, listener); };
  },
};

contextBridge.exposeInMainWorld('archangel', api);
