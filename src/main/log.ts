import { app } from 'electron';
import { appendFile, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MAX = 5 * 1024 * 1024; // trim to the newest KEEP bytes once the log passes MAX
const KEEP = 2 * 1024 * 1024;
let file: string | null = null;
let lines = 0;

function trim(f: string) {
  try {
    if (statSync(f).size <= MAX) return;
    const buf = readFileSync(f);
    const tail = buf.subarray(buf.length - KEEP);
    writeFileSync(f, tail.subarray(tail.indexOf(10) + 1)); // start at a whole line
  } catch { /* missing file is fine */ }
}

/** Appends to %APPDATA%/Archangel/logs/main.log (and stdout when there is one). */
export function log(...parts: unknown[]) {
  const line = `${new Date().toISOString()} ${parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}\n`;
  try {
    if (!app.isPackaged) process.stdout.write(line); // a packaged GUI app may have no usable stdout
    if (!file) {
      const dir = join(app.getPath('userData'), 'logs');
      mkdirSync(dir, { recursive: true });
      file = join(dir, 'main.log');
    }
    if (lines++ % 1000 === 0) trim(file); // on start, then every 1000 lines
    appendFile(file, line, () => {});
  } catch { /* logging must never crash the app */ }
}
