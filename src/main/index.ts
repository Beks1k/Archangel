import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import { readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { IPC, type AgentEvent } from '../shared/ipc';
import { log } from './log';
import { alertFor, showNotification } from './notify';
import { Session } from './session';
import { getSettings, setSettings } from './settings';

let win: BrowserWindow | null = null;

function emit(e: AgentEvent) {
  if (e.type === 'error') log('[event error]', e.message);
  if (win && !win.isDestroyed()) win.webContents.send(IPC.event, e);
  const kind = alertFor(e);
  if (kind && getSettings().notifications[kind]) {
    const detail = e.type === 'error' ? e.message.split('\n')[0] : e.type === 'permission_request' ? e.request.toolName : undefined;
    showNotification(win, kind, getSettings().language, detail);
    if (win && !win.isDestroyed()) win.webContents.send(IPC.event, { type: 'alert', kind } satisfies AgentEvent);
  }
}

const session = new Session(emit, getSettings, (patch) => { setSettings(patch); });

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 650,
    title: 'Archangel',
    backgroundColor: '#07060f',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.once('ready-to-show', () => win?.show());
  win.on('closed', () => (win = null));
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else win.loadFile(join(__dirname, '../renderer/index.html'));
}

const SOUND_TYPES: Record<string, string> = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };

function registerIpc() {
  ipcMain.handle(IPC.getSettings, () => getSettings());
  ipcMain.handle(IPC.setSettings, (_e, patch) => {
    const prev = getSettings();
    const next = setSettings(patch);
    session.applySettings(prev, next);
    return next;
  });
  ipcMain.handle(IPC.pickFolder, async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0] ?? null;
  });
  ipcMain.handle(IPC.pickSoundFile, async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Audio', extensions: ['mp3', 'wav'] }] });
    return r.canceled ? null : r.filePaths[0] ?? null;
  });
  ipcMain.handle(IPC.readSoundFile, async (_e, path: unknown) => {
    const type = typeof path === 'string' ? SOUND_TYPES[extname(path).toLowerCase()] : undefined;
    if (!type) return null;
    try {
      if ((await stat(path as string)).size > 10 * 1024 * 1024) return null;
      return `data:${type};base64,${(await readFile(path as string)).toString('base64')}`;
    } catch {
      return null;
    }
  });
  ipcMain.handle(IPC.sendPrompt, (_e, args) => session.sendPrompt(args));
  ipcMain.handle(IPC.stop, () => session.stop());
  ipcMain.handle(IPC.newSession, () => session.newSession());
  ipcMain.handle(IPC.listSessions, (_e, cwd) => session.listSessions(cwd));
  ipcMain.handle(IPC.openSession, (_e, args) => session.openSession(args));
  ipcMain.handle(IPC.setModel, (_e, model) => session.setModel(model));
  ipcMain.handle(IPC.respondPermission, (_e, id, decision) => session.respondPermission(String(id), decision === 'allow' ? 'allow' : 'deny'));
  ipcMain.handle(IPC.getFileDiff, (_e, path) => session.getFileDiff(path));
  ipcMain.handle(IPC.refreshUsage, () => session.refreshUsage());
}

process.on('uncaughtException', (e) => log('[uncaught]', e.stack ?? String(e)));
process.on('unhandledRejection', (e) => log('[unhandled rejection]', e instanceof Error ? e.stack : String(e)));

app.setAppUserModelId('app.archangel.client'); // required for Windows toast notifications
Menu.setApplicationMenu(null);

app.whenReady().then(() => {
  log('Archangel starting', app.getVersion(), 'electron', process.versions.electron);
  registerIpc();
  createWindow();
  setTimeout(() => void session.refreshUsage(), 3000);
  setInterval(() => void session.refreshUsage(), 5 * 60 * 1000);
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => session.dispose());
