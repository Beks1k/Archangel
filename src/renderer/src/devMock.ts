// Fake window.archangel for viewing the UI in a plain browser (vite dev). Never used in Electron:
// main.tsx only imports this when import.meta.env.DEV and window.archangel is undefined.
import { DEFAULT_SETTINGS, type AgentEvent, type ArchangelApi, type ContextSnapshot, type FileDiff, type ModelOption, type SessionSummary, type Settings, type SlashCommandInfo, type UsageSnapshot } from '../../shared/ipc';

if (!window.archangel) {
  const listeners = new Set<(e: AgentEvent) => void>();
  const emit = (e: AgentEvent) => listeners.forEach((l) => l(e));
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const KEY = 'archangel-mock-settings';
  let settings: Settings = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  let session = false, running = false, turn = 0, usageCalls = 0;
  const perms = new Map<string, (d: 'allow' | 'deny') => void>();
  const diffs = new Map<string, FileDiff>();
  const H = 3600000;
  const saved: SessionSummary[] = [
    { sessionId: 's-old-1', title: 'Add a loud flag to greet()', lastModified: Date.now() - 2 * H, cwd: 'C:\\Users\\dev\\projects\\halo' },
    { sessionId: 's-old-2', title: 'Set up vitest and write the first tests', lastModified: Date.now() - 26 * H, cwd: 'C:\\Users\\dev\\projects\\halo' },
    { sessionId: 's-old-3', title: 'Explain the project structure', lastModified: Date.now() - 9 * 24 * H, cwd: 'C:\\Users\\dev\\projects\\halo' },
  ];
  let liveId: string | null = null, ctxUsed = 18400;
  const slash: SlashCommandInfo[] = [
    { name: 'plugin', description: 'Manage Claude Code plugins', argumentHint: '[install|list] <name>', aliases: [], builtin: true },
    { name: 'compact', description: 'Clear history but keep a summary in context', argumentHint: '<instructions>', aliases: [], builtin: true },
    { name: 'context', description: 'Show current context usage', argumentHint: '', aliases: [], builtin: true },
    { name: 'cost', description: 'Show the total cost of this session', argumentHint: '', aliases: [], builtin: true },
    { name: 'review', description: 'Review a pull request', argumentHint: '<pr>', aliases: [], builtin: false },
    { name: 'deploy-docs', description: 'Build and publish the docs site (project command)', argumentHint: '', aliases: ['docs'], builtin: false },
  ];
  const ctx = (): ContextSnapshot => ({
    usedTokens: ctxUsed, maxTokens: 200000, percentage: (ctxUsed / 200000) * 100, model: settings.model || 'claude-opus-5-5', updatedAt: Date.now(),
    categories: [
      { name: 'Messages', tokens: Math.max(0, ctxUsed - 15200), kind: 'used' as const },
      { name: 'System tools', tokens: 11800, kind: 'used' as const },
      { name: 'System prompt', tokens: 3400, kind: 'used' as const },
      { name: 'Autocompact buffer', tokens: 33000, kind: 'buffer' as const },
    ].sort((a, b) => b.tokens - a.tokens),
  });
  const MODELS: ModelOption[] = [
    { value: '', displayName: 'Default (recommended)', description: 'Claude Code picks the model for your plan' },
    { value: 'opus', displayName: 'Opus 5.5', description: 'Most capable, for complex work' },
    { value: 'sonnet', displayName: 'Sonnet 5.6', description: 'Fast and capable for everyday tasks' },
    { value: 'haiku', displayName: 'Haiku 5.5', description: 'Fastest, for quick answers' },
  ];
  const saveSettings = (patch: Partial<Settings>) => { settings = { ...settings, ...patch }; localStorage.setItem(KEY, JSON.stringify(settings)); };
  function start(cwd: string, resumeId: string | null) {
    session = true;
    saveSettings({ lastProjectDir: cwd });
    liveId = resumeId ?? `s-new-${Date.now()}`;
    emit({ type: 'session', sessionId: liveId, model: settings.model || 'claude-opus-5-5', cwd, claudePath: 'C:\\Users\\dev\\.local\\bin\\claude.exe', claudeVersion: '3.1.4 (Claude Code)' });
    emit({ type: 'commands', commands: slash });
    emit({ type: 'models', models: MODELS, current: settings.model });
    emit({ type: 'context', context: ctx() });
  }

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

  const act = (phase: 'waiting' | 'thinking' | 'writing' | 'responding', tool: string | null = null, chars = 0, since = Date.now()) =>
    emit({ type: 'activity', phase, tool, chars, since });
  async function stream(messageId: string, text: string) {
    act('responding');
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
      start(cwd, null);
    }
    if (!saved.some((x) => x.sessionId === liveId)) saved.unshift({ sessionId: liveId!, title: prompt, lastModified: Date.now(), cwd });
    emit({ type: 'state', state: 'running' });
    emit({ type: 'user_message', id: `u${n}`, text: prompt });
    act('waiting');
    await wait(2200);
    act('thinking');
    await wait(prompt.includes('slow') ? 300 : 2500);
    if (prompt.includes('slow')) {
      // A long silent Write, like the real bug: phase started 70 s ago so the Stop hint shows.
      const since = Date.now() - 70000;
      for (let c = 20000; c < 60000 && running; c += 2600) { act('writing', 'Write', c, since); await wait(250); }
    }
    if (prompt.startsWith('/')) {
      await wait(500);
      emit({ type: 'command_output', id: `o${n}`, text: prompt.startsWith('/context') ? `Context Usage\nclaude-opus-5-5 · ${Math.round(ctxUsed / 1000)}k/200k tokens (${((ctxUsed / 200000) * 100).toFixed(1)}%)` : `Ran ${prompt.split(' ')[0]} (mock)` });
      emit({ type: 'result', ok: true, text: '', costUsd: null, durationMs: 500 });
      emit({ type: 'state', state: 'idle' });
      running = false;
      return;
    }
    await stream(`a${n}`, "I'll look at the project first, then fix the greeting.\n\nRunning the **tests** to see what fails:");
    act('waiting');
    await wait(1200);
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
    ctxUsed = Math.min(196000, ctxUsed + 61000);
    const me = saved.find((x) => x.sessionId === liveId);
    if (me) me.lastModified = Date.now();
    emit({ type: 'context', context: ctx() });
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
      liveId = null;
      perms.forEach((r) => r('deny'));
      diffs.clear();
      emit({ type: 'cleared' });
      emit({ type: 'state', state: 'idle' });
    },
    listSessions: async (cwd) => { await wait(120); return saved.filter((x) => x.cwd === cwd).sort((a, b) => b.lastModified - a.lastModified); },
    openSession: async ({ cwd, resumeId }) => {
      if (running) throw new Error('A turn is running');
      perms.forEach((r) => r('deny'));
      diffs.clear();
      emit({ type: 'cleared' });
      emit({ type: 'state', state: 'starting' });
      await wait(500);
      if (resumeId) {
        ctxUsed = 42600;
        emit({ type: 'history', sessionId: resumeId, items: [
          { kind: 'user', id: 'h1', text: saved.find((x) => x.sessionId === resumeId)?.title ?? 'Earlier prompt' },
          { kind: 'assistant', id: 'h2', text: 'Let me read `src/greet.ts` first.' },
          { kind: 'tool', id: 'h3', name: 'Read', input: { file_path: `${cwd}\\src\\greet.ts` }, isError: false, summary: '7 lines' },
          { kind: 'tool', id: 'h4', name: 'Bash', input: { command: 'npm test' }, isError: true, summary: 'Exit code 1' },
          { kind: 'compact', id: 'h4c' },
          { kind: 'user', id: 'h4u', text: 'Now add a **loud** option' },
          { kind: 'assistant', id: 'h5', text: 'Done: `greet()` now takes an optional **loud** flag.' },
        ] });
      } else ctxUsed = 18400;
      start(cwd, resumeId);
      emit({ type: 'state', state: 'idle' });
    },
    setModel: async (model) => {
      if (running) throw new Error('A turn is running');
      await wait(200);
      saveSettings({ model });
      emit({ type: 'models', models: MODELS, current: model });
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
