import { contextBridge } from 'electron';
contextBridge.exposeInMainWorld('archangel', {});
