// Fake window.archangel for viewing the UI in a plain browser (vite dev). Never used in Electron:
// main.tsx only imports this when import.meta.env.DEV and window.archangel is undefined.
import { DEFAULT_SETTINGS, type AgentEvent, type ArchangelApi, type FileDiff, type Settings, type UsageSnapshot } from '../../shared/ipc';

if (!window.archangel) {
  const listeners = new Set<(e: AgentEvent) => void>();
  const emit = (e: AgentEvent) => listeners.forEach((l) => l(e));
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const KEY = 'archangel-mock-settings';
  let settings: Settings = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  let session = false, running = false, turn = 0, usageCalls = 0;
  const perms = new Map<string, (d: 'allow' | 'deny') => void>();
  const diffs = new Map<string, FileDiff>();

  const usage = (): UsageSnapshot =>
    usageCalls % 2 === 1 || usageCalls === 0
      ? {
          available: true,
          fiveHour: { utilization: 37.4, resetsAt: new Date(Date.now() + (2 * 60 + 14) * 60000).toISOString() },
          weekly: { utilization: 88, resetsAt: new Date(Date.now() + 3.2 * 86400000).toISOString() },
          source: 'usage_api',
          updatedAt: Date.now(),
          reason: null,
        }
      : { available: false, fiveHour: null, weekly: null, source: null, updatedAt: null, reason: 'not a claude.ai subscription (mock)' };

  async function stream(messageId: string, text: string) {
    for (const chunk of text.match(/.{1,6}/gs) ?? []) {
      if (!running) return;
      emit({ type: 'text_delta', messageId, text: chunk });
      await wait(18);
    }
    emit({ type: 'assistant_text', messageId, text });
  }

  async function runTurn(prompt: string, cwd: string) {
    running = true;
    const n = ++turn;
    if (!session) {
      emit({ type: 'state', state: 'starting' });
      await wait(400);
      emit({ type: 'retry', attempt: 3, maxRetries: 10, delayMs: 4200, error: 'overloaded', status: 503 });
      await wait(1500);
      emit({ type: 'retry_cleared' });
      session = true;
      emit({ type: 'session', sessionId: 'mock-session', model: settings.model || 'claude-opus-5-5', cwd, claudePath: 'C:\\Users\\dev\\.local\\bin\\claude.exe', claudeVersion: '3.1.4 (Claude Code)' });
    }
    emit({ type: 'state', state: 'running' });
    emit({ type: 'user_message', id: `u${n}`, text: prompt });
    await stream(`a${n}`, "I'll look at the project first, then fix the greeting.\n\nRunning the **tests** to see what fails:");
    const t1 = `bash${n}a`;
    emit({ type: 'tool_use', messageId: `a${n}`, toolUseId: t1, name: 'Bash', input: { command: 'npm test -- --reporter=dot', description: 'Run the test suite' } });
    emit({ type: 'command', entry: { id: t1, command: 'npm test -- --reporter=dot', description: 'Run the test suite', startedAt: Date.now(), status: 'running', stdout: '', stderr: '', exitCode: null } });
    await wait(900);
    emit({ type: 'command', entry: { id: t1, command: 'npm test -- --reporter=dot', description: 'Run the test suite', startedAt: Date.now() - 900, status: 'done', stdout: '> halo@1.0.0 test\n> vitest run --reporter=dot\n\n··×·\n\n 3 passed, 1 failed', stderr: 'npm warn config production Use `--omit=dev` instead.', exitCode: 0 } });
    emit({ type: 'tool_result', toolUseId: t1, isError: false, summary: '3 passed, 1 failed' });
    const t2 = `bash${n}b`;
    emit({ type: 'tool_use', messageId: `a${n}`, toolUseId: t2, name: 'Bash', input: { command: 'node scripts/lint.js src/greet.ts' } });
    emit({ type: 'command', entry: { id: t2, command: 'node scripts/lint.js src/greet.ts', description: null, startedAt: Date.now(), status: 'running', stdout: '', stderr: '', exitCode: null } });
    await wait(600);
    emit({ type: 'command', entry: { id: t2, command: 'node scripts/lint.js src/greet.ts', description: null, startedAt: Date.now() - 600, status: 'failed', stdout: '', stderr: "Error: Cannot find module 'scripts/lint.js'\n    at Module._resolveFilename (node:internal/modules/cjs/loader:1145:15)", exitCode: 1 } });
    emit({ type: 'tool_result', toolUseId: t2, isError: true, summary: 'Exit code 1' });

    const t3 = `edit${n}`;
    const path = `${cwd}\\src\\greet.ts`;
    emit({ type: 'tool_use', messageId: `a${n}`, toolUseId: t3, name: 'Edit', input: { file_path: path, old_string: 'Hello', new_string: 'Hail' } });
    const d = await new Promise<'allow' | 'deny'>((res) => {
      perms.set(`p${n}`, res);
      emit({ type: 'permission_request', request: { id: `p${n}`, toolName: 'Edit', input: { file_path: path, old_string: "return 'Hello, ' + name;", new_string: "return `Hail, ${name}!`;" }, title: 'Claude wants to edit greet.ts', description: null } });
      emit({ type: 'alert', kind: 'permissionNeeded' });
    });
    perms.delete(`p${n}`);
    emit({ type: 'permission_resolved', id: `p${n}` });
    if (!running) return;
    if (d === 'allow') {
      const unified = `===================================================================\n--- src/greet.ts\n+++ src/greet.ts\n@@ -1,6 +1,7 @@\n // Greets a visitor.\n-export function greet(name: string): string {\n-  return 'Hello, ' + name;\n+export function greet(name: string, loud = false): string {\n+  const s = \`Hail, \${name}!\`;\n+  return loud ? s.toUpperCase() : s;\n }\n \n export const DEFAULT = 'world';\n`;
      diffs.set(path, { path, before: '', after: '', unified });
      emit({ type: 'file_changed', file: { path, relPath: 'src\\greet.ts', kind: 'modified', additions: 3, deletions: 2, updatedAt: Date.now() } });
      emit({ type: 'file_changed', file: { path: `${cwd}\\CHANGELOG.md`, relPath: 'CHANGELOG.md', kind: 'created', additions: 4, deletions: 0, updatedAt: Date.now() } });
      diffs.set(`${cwd}\\CHANGELOG.md`, { path: `${cwd}\\CHANGELOG.md`, before: null, after: '', unified: '--- CHANGELOG.md\n+++ CHANGELOG.md\n@@ -0,0 +1,4 @@\n+# Changelog\n+\n+## 1.0.1\n+- Friendlier greeting\n' });
      emit({ type: 'tool_result', toolUseId: t3, isError: false, summary: 'File updated' });
    } else {
      emit({ type: 'tool_result', toolUseId: t3, isError: true, summary: 'Permission denied' });
    }
    await stream(`b${n}`, d === 'allow'
      ? 'Done. Changes:\n\n1. `greet()` now says *Hail* instead of Hello\n2. Added an optional `loud` flag\n\n```ts\ngreet("Gabriel", true) // "HAIL, GABRIEL!"\n```\n\nThe lint script does not exist, so I skipped it.'
      : 'Understood, I left `greet.ts` unchanged.');
    emit({ type: 'usage', usage: usage() });
    emit({ type: 'result', ok: true, text: '', costUsd: 0.0421, durationMs: 5230 });
    emit({ type: 'alert', kind: 'taskFinished' });
    emit({ type: 'state', state: 'idle' });
    running = false;
  }

  const api: ArchangelApi = {
    getSettings: async () => settings,
    setSettings: async (patch) => {
      settings = { ...settings, ...patch };
      localStorage.setItem(KEY, JSON.stringify(settings));
      return settings;
    },
    pickFolder: async () => 'C:\\Users\\dev\\projects\\halo',
    pickSoundFile: async () => null,
    readSoundFile: async () => null,
    sendPrompt: async ({ prompt, cwd }) => {
      if (running) throw new Error('A turn is already running');
      void runTurn(prompt, cwd);
    },
    stop: async () => {
      if (!running) return;
      running = false;
      perms.forEach((r) => r('deny'));
      emit({ type: 'error', message: 'Interrupted by user' });
      emit({ type: 'result', ok: false, text: 'Interrupted', costUsd: null, durationMs: null });
      emit({ type: 'state', state: 'idle' });
    },
    newSession: async () => {
      running = false;
      session = false;
      perms.forEach((r) => r('deny'));
      diffs.clear();
      emit({ type: 'cleared' });
      emit({ type: 'state', state: 'idle' });
    },
    respondPermission: async (id, d) => perms.get(id)?.(d),
    getFileDiff: async (p) => { await wait(150); return diffs.get(p) ?? null; },
    refreshUsage: async () => {
      await wait(300);
      usageCalls++;
      const u = usage();
      emit({ type: 'usage', usage: u });
      return u;
    },
    onEvent: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  window.archangel = api;
}
