import { app } from 'electron';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETTINGS, type Settings } from '../shared/ipc';
import { validateSettings } from './pure';

const file = () => join(app.getPath('userData'), 'settings.json');
let current: Settings | null = null;

export function getSettings(): Settings {
  if (!current) {
    try {
      current = validateSettings(JSON.parse(readFileSync(file(), 'utf8')), DEFAULT_SETTINGS);
    } catch {
      current = validateSettings({}); // missing or corrupt file → defaults
    }
  }
  return current;
}

/** Shallow-merges top-level keys; invalid values keep the current value. Written atomically. */
export function setSettings(patch: Partial<Settings>): Settings {
  const prev = getSettings();
  const next = validateSettings({ ...prev, ...(patch && typeof patch === 'object' ? patch : {}) }, prev);
  const tmp = file() + '.tmp';
  writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
  renameSync(tmp, file());
  current = next;
  return next;
}
