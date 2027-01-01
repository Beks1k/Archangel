import { BrowserWindow, Notification } from 'electron';
import type { AgentEvent, AlertKind, Language } from '../shared/ipc';
import { INTERRUPTED } from './pure';

const BODY: Record<Language, Record<AlertKind, string>> = {
  en: { taskFinished: 'Task finished', permissionNeeded: 'Claude needs your permission', error: 'Something went wrong' },
  ru: { taskFinished: 'Задача выполнена', permissionNeeded: 'Claude запрашивает разрешение', error: 'Произошла ошибка' },
};

/** Which alert an event triggers, if any. */
export function alertFor(e: AgentEvent): AlertKind | null {
  if (e.type === 'result') return e.ok ? 'taskFinished' : e.text === INTERRUPTED ? null : 'error';
  if (e.type === 'permission_request') return 'permissionNeeded';
  if (e.type === 'error') return 'error';
  return null;
}

const alive = new Set<Notification>(); // keep references so Windows click handlers are not GC'd

export function showNotification(win: BrowserWindow | null, kind: AlertKind, lang: Language, detail?: string) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: 'Archangel', body: detail ? `${BODY[lang][kind]}: ${detail.slice(0, 120)}` : BODY[lang][kind] });
  alive.add(n);
  const drop = () => alive.delete(n);
  n.on('click', () => {
    drop();
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  });
  n.on('close', drop);
  n.show();
}
