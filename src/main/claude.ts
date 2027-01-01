import { execFile, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { childEnv } from './pure';

let cachedPath: string | null | undefined;
let cachedVersion: Promise<string | null> | undefined;

/** The user's installed Claude Code: first .exe from `where.exe claude`, else ~/.local/bin/claude.exe. */
export function findClaude(): string | null {
  if (cachedPath) return cachedPath;
  try {
    const out = execFileSync('where.exe', ['claude'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    cachedPath = out.split(/\r?\n/).map((l) => l.trim()).find((l) => /\.exe$/i.test(l) && existsSync(l)) ?? null;
  } catch {
    cachedPath = null;
  }
  if (!cachedPath) {
    const fb = join(process.env.USERPROFILE ?? homedir(), '.local', 'bin', 'claude.exe');
    cachedPath = existsSync(fb) ? fb : null;
  }
  return cachedPath;
}

export const CLAUDE_NOT_FOUND =
  'Claude Code was not found. Install it (https://claude.com/claude-code) so that `claude` is on PATH or at %USERPROFILE%\\.local\\bin\\claude.exe, then restart Archangel.';

/**
 * Env for the child CLI. When Archangel itself was started from inside a Claude Code session
 * (CLAUDECODE=1, e.g. during development), the host session's CLAUDECODE / CLAUDE_CODE_* /
 * ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN ... leak into the child and make it talk to the host's
 * endpoint with the host's token (401), so they are removed and the user's own ~/.claude config applies.
 * A normally launched app passes its env unchanged.
 */
export const buildEnv = () => ({ ...childEnv(process.env), CLAUDE_AGENT_SDK_CLIENT_APP: 'archangel/1.0.0' });

export function claudeVersion(path: string): Promise<string | null> {
  cachedVersion ??= new Promise((resolve) => {
    execFile(path, ['--version'], { env: buildEnv() as NodeJS.ProcessEnv, windowsHide: true, timeout: 15000 }, (err, stdout) =>
      resolve(err ? null : stdout.trim().split(/\r?\n/)[0] || null),
    );
  });
  return cachedVersion;
}
