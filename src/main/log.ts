import { app } from 'electron';
import { appendFile, mkdirSync } from 'node:fs';
import { join } from 'node:path';

let file: string | null = null;

/** Appends to %APPDATA%/Archangel/logs/main.log (and stdout). */
export function log(...parts: unknown[]) {
  const line = `${new Date().toISOString()} ${parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}\n`;
  process.stdout.write(line);
  try {
    if (!file) {
      const dir = join(app.getPath('userData'), 'logs');
      mkdirSync(dir, { recursive: true });
      file = join(dir, 'main.log');
    }
    appendFile(file, line, () => {});
  } catch { /* logging must never crash the app */ }
}
