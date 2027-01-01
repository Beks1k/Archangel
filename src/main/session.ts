import {
  getSessionMessages,
  listSessions,
  query,
  type CanUseTool,
  type HookCallback,
  type PermissionResult,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { AgentEvent, CommandEntry, FileDiff, ModelOption, SendPromptArgs, SessionSummary, Settings, UsageSnapshot } from '../shared/ipc';
import { buildEnv, CLAUDE_NOT_FOUND, claudeVersion, findClaude } from './claude';
import { log } from './log';
import { activityStep, type Activity, chainFromTranscript, commandsFromSdk, modelsFromSdk, contextFromApi, diffStats, fileKind, historyFromMessages, INTERRUPTED, retryEvent, sessionsFromSdk, parseExitCode, unavailableUsage, unifiedDiff, usageFromApi, usageFromRateLimit } from './pure';

const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
/** Shell tools shown in the command log (Claude Code on Windows often uses PowerShell instead of Bash). */
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const DENY_MESSAGE = 'Denied by user in Archangel';
// shortcut: command output is capped per stream to keep IPC light; raise if users need full logs.
const OUT_CAP = 200_000;

const waitingNow = (): Activity => ({ phase: 'waiting', tool: null, chars: 0, since: Date.now() });
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const cap = (s: unknown) => (typeof s === 'string' ? (s.length > OUT_CAP ? s.slice(0, OUT_CAP) + '\n…[truncated]' : s) : '');
const key = (p: string) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const readOrNull = (p: string) => readFile(p, 'utf8').catch(() => null);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function checkDir(cwd: unknown): string {
  if (typeof cwd !== 'string' || !isAbsolute(cwd) || !isDir(cwd)) throw new Error(`Project folder does not exist: ${cwd}`);
  return resolve(cwd);
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(`${what} timed out after ${ms / 1000}s`)), ms);
    p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });
}

/** Streaming-input prompt: an async iterable that yields user messages as they are pushed. */
class Inbox implements AsyncIterable<SDKUserMessage> {
  private items: SDKUserMessage[] = [];
  private wake?: () => void;
  private done = false;
  push(m: SDKUserMessage) { this.items.push(m); this.wake?.(); }
  end() { this.done = true; this.wake?.(); }
  async *[Symbol.asyncIterator]() {
    for (;;) {
      if (this.items.length) { yield this.items.shift()!; continue; }
      if (this.done) return;
      await new Promise<void>((r) => (this.wake = r));
      this.wake = undefined;
    }
  }
}

// shortcut: history shows the last 2000 items; raise if users need more of very long sessions.
const HISTORY_CAP = 2000;

/** Folder Claude Code stores transcripts in (~/.claude/projects, or $CLAUDE_CONFIG_DIR/projects). */
const projectsDir = () => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');

/** <projects>/<encoded cwd>/<id>.jsonl, or any project folder holding <id>.jsonl. Read-only. */
async function findTranscript(cwd: string, id: string): Promise<string | null> {
  const root = projectsDir();
  const isFile = (p: string) => { try { return statSync(p).isFile(); } catch { return false; } };
  const direct = join(root, cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`);
  if (isFile(direct)) return direct;
  for (const d of await readdir(root).catch(() => [] as string[])) if (isFile(join(root, d, `${id}.jsonl`))) return join(root, d, `${id}.jsonl`);
  return null;
}

/** Full history across compactions from the transcript file; falls back to the SDK's getSessionMessages. */
async function loadHistory(cwd: string, id: string) {
  try {
    const file = await findTranscript(cwd, id);
    if (file) {
      const entries = (await readFile(file, 'utf8')).split('\n').map((l) => { try { return l ? JSON.parse(l) : null; } catch { return null; } });
      const chain = chainFromTranscript(entries);
      if (chain.length) return historyFromMessages(chain).slice(-HISTORY_CAP);
    }
  } catch (e) {
    log('transcript read failed', msg(e));
  }
  const msgs = await getSessionMessages(id, { dir: cwd });
  if (!msgs.length) throw new Error(`Session ${id} was not found in ${cwd}.`);
  return historyFromMessages(msgs).slice(-HISTORY_CAP);
}

interface Live { q: Query; inbox: Inbox; cwd: string; claudePath: string; sessionId: string; model: string; version: string | null; }
interface Tracked { path: string; rel: string; before: string | null; emitted: boolean; }
type Finish = (allow: boolean, byUser: boolean) => void;

export class Session {
  private live: Live | null = null;
  private running = false;
  private initSeen = false;
  private stderrTail = '';
  private pending = new Map<string, Finish>();
  private commands = new Map<string, CommandEntry>();
  private deniedToolUses = new Set<string>();
  private files = new Map<string, Tracked>();
  private texts = new Map<string, string>();
  private streamMsgId = '';
  private usage: UsageSnapshot = unavailableUsage('not reported yet');
  private usageInFlight?: Promise<UsageSnapshot>;

  private emit: (e: AgentEvent) => void;
  private settings: () => Settings;
  private interrupted = false;
  private retryShown = false;
  private loggedShapes = new Set<string>();

  private save: (patch: Partial<Settings>) => void;
  private models: ModelOption[] = [];
  private activity: Activity | null = null;
  private activityAt = 0;

  constructor(emit: (e: AgentEvent) => void, settings: () => Settings, save: (patch: Partial<Settings>) => void = () => {}) {
    this.emit = emit;
    this.settings = settings;
    this.save = save;
  }

  // ---------- public API ----------

  async sendPrompt(args: SendPromptArgs): Promise<void> {
    const prompt = args?.prompt;
    const cwd = args?.cwd;
    if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('The prompt is empty.');
    checkDir(cwd);
    if (this.running) throw new Error('A turn is already running. Stop it or wait for it to finish.');
    if (this.live && key(cwd) !== key(this.live.cwd)) {
      throw new Error(`This chat runs in ${this.live.cwd}. Start a new chat to use another folder.`);
    }
    if (!this.live) this.start(resolve(cwd), null);
    this.rememberDir(this.live!.cwd);
    this.running = true;
    this.emit({ type: 'user_message', id: randomUUID(), text: prompt });
    this.emit({ type: 'state', state: 'running' });
    this.setActivity(waitingNow());
    this.live!.inbox.push({ type: 'user', message: { role: 'user', content: prompt }, parent_tool_use_id: null });
  }

  async stop(): Promise<void> {
    const live = this.live;
    if (!live) return;
    this.interrupted = this.running;
    this.clearRetry();
    for (const f of [...this.pending.values()]) f(false, false);
    for (const e of this.commands.values()) if (e.status === 'running') this.setCmd(e.id, undefined, { status: 'interrupted' });
    await live.q.interrupt().catch((e) => log('interrupt failed', msg(e)));
  }

  async newSession(): Promise<void> {
    this.reset();
  }

  async listSessions(cwd: string): Promise<SessionSummary[]> {
    const dir = checkDir(cwd);
    return sessionsFromSdk(await listSessions({ dir }), dir);
  }

  /** Ends any live session, replays the saved transcript (if resuming) and starts Claude Code without a prompt. */
  async openSession(args: { cwd: string; resumeId: string | null }): Promise<void> {
    const cwd = checkDir(args?.cwd);
    const resumeId = args?.resumeId ?? null;
    if (resumeId !== null && (typeof resumeId !== 'string' || !UUID_RE.test(resumeId))) throw new Error('Invalid session id.');
    if (this.running) throw new Error('A turn is already running. Stop it or wait for it to finish.');
    this.reset();
    if (resumeId) this.emit({ type: 'history', sessionId: resumeId, items: await loadHistory(cwd, resumeId) });
    this.start(cwd, resumeId);
    this.rememberDir(cwd);
  }

  /** Applies a model to the live session (between turns) and saves it for future sessions. '' = default. */
  async setModel(model: string): Promise<void> {
    if (typeof model !== 'string' || model.length > 200) throw new Error('Invalid model.');
    model = model.trim();
    if (this.running) throw new Error('Wait for the current turn to finish before switching models.');
    const live = this.live;
    if (live) {
      await live.q.setModel(model || undefined);
      live.model = model || 'default';
    }
    this.save({ model });
    this.emit({ type: 'models', models: this.models, current: model });
    if (live) this.emitSession(live);
  }

  private rememberDir(cwd: string) {
    if (this.settings().lastProjectDir !== cwd) this.save({ lastProjectDir: cwd });
  }

  /** Emits 'activity' on every phase/tool change, otherwise at most every 250 ms; only while a turn runs. */
  private setActivity(next: Activity | null) {
    const prev = this.activity;
    if (!this.running || !next) { this.activity = null; return; }
    if (next === prev) return;
    this.activity = next;
    const now = Date.now();
    if (prev && prev.phase === next.phase && prev.tool === next.tool && now - this.activityAt < 250) return;
    // shortcut: no trailing emit, so the last <250 ms of char growth may not be shown before the next event.
    this.activityAt = now;
    this.emit({ type: 'activity', ...next });
  }

  private emitSession(live: Live) {
    this.emit({ type: 'session', sessionId: live.sessionId, model: live.model, cwd: live.cwd, claudePath: live.claudePath, claudeVersion: live.version });
  }

  private reset() {
    const live = this.live;
    this.live = null;
    for (const f of [...this.pending.values()]) f(false, false);
    if (live) { live.inbox.end(); live.q.close(); }
    this.clearRetry();
    this.running = false;
    this.activity = null;
    this.interrupted = false;
    this.initSeen = false;
    this.commands.clear();
    this.deniedToolUses.clear();
    this.files.clear();
    this.texts.clear();
    this.emit({ type: 'cleared' });
    this.emit({ type: 'state', state: 'idle' });
  }

  async respondPermission(id: string, decision: 'allow' | 'deny'): Promise<void> {
    this.pending.get(id)?.(decision === 'allow', true);
  }

  /** Only files Claude edited in this session can be read (security boundary). */
  async getFileDiff(path: string): Promise<FileDiff | null> {
    const t = typeof path === 'string' ? this.files.get(key(path)) : undefined;
    if (!t) return null;
    const after = await readOrNull(t.path);
    return { path: t.path, before: t.before, after, unified: unifiedDiff(t.rel, t.before, after) };
  }

  applySettings(prev: Settings, next: Settings) {
    const q = this.live?.q;
    if (!q) return;
    if (prev.permissionMode !== next.permissionMode) {
      q.setPermissionMode(next.permissionMode).catch((e) => this.emit({ type: 'error', message: `Could not change permission mode: ${msg(e)}` }));
    }
    if (prev.model !== next.model) {
      q.setModel(next.model || undefined).catch((e) => this.emit({ type: 'error', message: `Could not change model: ${msg(e)}` }));
    }
  }

  refreshUsage(): Promise<UsageSnapshot> {
    this.usageInFlight ??= this.fetchUsage().finally(() => (this.usageInFlight = undefined));
    return this.usageInFlight;
  }

  dispose() { this.live?.inbox.end(); this.live?.q.close(); this.live = null; }

  // ---------- session lifecycle ----------

  private start(cwd: string, resumeId: string | null) {
    const claudePath = findClaude();
    if (!claudePath) {
      this.emit({ type: 'error', message: CLAUDE_NOT_FOUND });
      throw new Error(CLAUDE_NOT_FOUND);
    }
    const s = this.settings();
    const inbox = new Inbox();
    this.stderrTail = '';
    // Known up front so 'session' can be sent before any prompt; sessions persist (SDK default) for later resume.
    const sessionId = resumeId ?? randomUUID();
    const q = query({
      prompt: inbox,
      options: {
        cwd,
        ...(resumeId ? { resume: resumeId } : { sessionId }),
        pathToClaudeCodeExecutable: claudePath,
        env: buildEnv(),
        includePartialMessages: true,
        permissionMode: s.permissionMode,
        // Lets the user switch to bypassPermissions in Settings mid-session; the mode is only used if they pick it.
        allowDangerouslySkipPermissions: true,
        ...(s.model ? { model: s.model } : {}),
        // Same as the SDK default (all sources), stated so the user's settings and CLAUDE.md always apply.
        settingSources: ['user', 'project', 'local'],
        canUseTool: this.canUseTool,
        hooks: {
          PreToolUse: [{ matcher: 'Edit|Write|MultiEdit|NotebookEdit', hooks: [this.preHook] }],
          PostToolUse: [{ hooks: [this.postHook] }],
          PostToolUseFailure: [{ hooks: [this.failHook] }],
        },
        stderr: (d) => { this.stderrTail = (this.stderrTail + d).slice(-1500); log('[claude stderr]', d.trimEnd()); },
      },
    });
    this.live = { q, inbox, cwd, claudePath, sessionId, model: s.model || 'default', version: null };
    this.emit({ type: 'state', state: 'starting' });
    void this.pump(this.live);
    void this.afterStart(this.live);
  }

  /** Control requests that work before any prompt: session info, slash commands, context. */
  private async afterStart(live: Live) {
    try {
      const cmds = await withTimeout(live.q.supportedCommands(), 60_000, 'Loading slash commands');
      if (this.live !== live) return;
      live.version ??= await claudeVersion(live.claudePath);
      if (!this.initSeen) this.emitSession(live);
      this.emit({ type: 'commands', commands: commandsFromSdk(cmds) });
    } catch (e) {
      log('supportedCommands failed', msg(e));
    }
    try {
      const models = modelsFromSdk(await withTimeout(live.q.supportedModels(), 30_000, 'Loading models'));
      if (this.live === live) {
        this.models = models;
        this.emit({ type: 'models', models, current: this.settings().model });
      }
    } catch (e) {
      log('supportedModels failed', msg(e));
    }
    if (this.live === live) {
      if (!this.running) this.emit({ type: 'state', state: 'idle' }); // ready for a prompt
      await this.refreshContext();
    }
  }

  private async refreshContext() {
    const live = this.live;
    if (!live) return;
    try {
      const r = await withTimeout(live.q.getContextUsage({ detail: 'summary' }), 30_000, 'Context usage');
      if (this.live === live) this.emit({ type: 'context', context: contextFromApi(r) });
    } catch (e) {
      log('getContextUsage failed', msg(e));
      if (this.live === live) this.emit({ type: 'context', context: null });
    }
  }

  private async pump(live: Live) {
    let failure: string | null = null;
    try {
      for await (const m of live.q) this.handle(m, live);
      failure = 'Claude Code session ended unexpectedly.';
    } catch (e) {
      failure = `Claude Code stopped: ${msg(e)}`;
    } finally {
      if (this.live === live) {
        const tail = this.stderrTail.trim();
        this.live = null;
        this.running = false;
        this.activity = null;
        this.initSeen = false;
        for (const f of [...this.pending.values()]) f(false, false);
        this.clearRetry();
        // The SDK's own error usually quotes stderr already; add our tail only when it does not.
        this.emit({ type: 'error', message: failure + (tail && !/stderr/i.test(failure ?? '') ? `\n${tail}` : '') });
        this.emit({ type: 'state', state: 'idle' });
      }
    }
  }

  private handle(m: SDKMessage, live: Live) {
    if (m.type !== 'stream_event') log('[sdk]', m.type, 'subtype' in m ? m.subtype : '');
    switch (m.type) {
      case 'system':
        if (m.subtype === 'api_retry') {
          this.retryShown = true;
          this.emit(retryEvent(m));
        } else if (m.subtype === 'init') {
          const first = !this.initSeen;
          this.initSeen = true;
          void (async () => {
            const claudeVer = m.claude_code_version || (await claudeVersion(live.claudePath));
            Object.assign(live, { sessionId: m.session_id, model: m.model, version: claudeVer });
            this.emitSession(live);
          })();
          if (first) void this.refreshUsage();
        } else if (m.subtype === 'commands_changed') {
          this.emit({ type: 'commands', commands: commandsFromSdk(m.commands) });
        } else if (m.subtype === 'compact_boundary') {
          void this.refreshContext();
        } else if (m.subtype === 'local_command_output') {
          this.emit({ type: 'command_output', id: m.uuid, text: m.content });
        }
        break;
      case 'stream_event': {
        this.clearRetry();
        if (m.parent_tool_use_id) break; // subagent internals are not streamed into the chat
        const ev = m.event;
        this.setActivity(activityStep(this.activity, ev));
        if (ev.type === 'message_start') this.streamMsgId = ev.message.id;
        else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
          this.emit({ type: 'text_delta', messageId: this.streamMsgId, text: ev.delta.text });
        }
        break;
      }
      case 'assistant': {
        this.clearRetry();
        const id = m.message.id;
        for (const b of m.message.content) {
          if (b.type === 'text' && !m.parent_tool_use_id) {
            // Each streamed assistant frame usually carries one block of the message; join them per message id.
            const prev = this.texts.get(id);
            const text = prev ? `${prev}\n\n${b.text}` : b.text;
            this.texts.set(id, text);
            this.emit({ type: 'assistant_text', messageId: id, text });
          } else if (b.type === 'tool_use') {
            const input = (b.input ?? {}) as Record<string, unknown>;
            this.emit({ type: 'tool_use', messageId: id, toolUseId: b.id, name: b.name, input });
            if (SHELL_TOOLS.has(b.name) && !this.commands.has(b.id)) this.setCmd(b.id, input, {});
          }
        }
        break;
      }
      case 'user': {
        const content = m.message.content;
        if (!Array.isArray(content)) break;
        if (!m.parent_tool_use_id && content.some((b: any) => b?.type === 'tool_result')) this.setActivity(waitingNow());
        for (const b of content as any[]) {
          if (b?.type !== 'tool_result') continue;
          const text = typeof b.content === 'string'
            ? b.content
            : Array.isArray(b.content) ? b.content.filter((c: any) => c?.type === 'text').map((c: any) => c.text).join('\n') : '';
          this.emit({ type: 'tool_result', toolUseId: b.tool_use_id, isError: !!b.is_error, summary: text.slice(0, 300) });
          this.commandFromResult(b.tool_use_id, !!b.is_error, text, m.tool_use_result);
        }
        break;
      }
      case 'result': {
        this.clearRetry();
        this.running = false;
        this.activity = null;
        const ok = m.subtype === 'success' && !m.is_error;
        const text = this.interrupted && !ok ? INTERRUPTED : m.subtype === 'success' ? m.result : m.errors?.join('\n') || m.subtype;
        this.interrupted = false;
        this.emit({ type: 'result', ok, text, costUsd: m.total_cost_usd ?? null, durationMs: m.duration_ms ?? null });
        this.emit({ type: 'state', state: 'idle' });
        void this.refreshUsage();
        void this.refreshContext();
        break;
      }
      case 'rate_limit_event': {
        const next = usageFromRateLimit(this.usage, m.rate_limit_info);
        if (next) { this.usage = next; this.emit({ type: 'usage', usage: next }); }
        break;
      }
    }
  }

  private clearRetry() {
    if (!this.retryShown) return;
    this.retryShown = false;
    this.emit({ type: 'retry_cleared' });
  }

  // ---------- permissions ----------

  private canUseTool: CanUseTool = (toolName, input, opts) =>
    new Promise<PermissionResult>((resolvePerm) => {
      const id = randomUUID();
      const onAbort = () => finish(false, false);
      const finish: Finish = (allow, byUser) => {
        if (!this.pending.delete(id)) return;
        opts.signal.removeEventListener('abort', onAbort);
        if (!allow && byUser && SHELL_TOOLS.has(toolName)) {
          this.deniedToolUses.add(opts.toolUseID);
          this.setCmd(opts.toolUseID, input, { status: 'denied' });
        }
        resolvePerm(allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: DENY_MESSAGE });
        this.emit({ type: 'permission_resolved', id });
      };
      if (opts.signal.aborted) return resolvePerm({ behavior: 'deny', message: DENY_MESSAGE });
      opts.signal.addEventListener('abort', onAbort);
      this.pending.set(id, finish);
      const description = opts.description ?? opts.decisionReason ?? (opts.blockedPath ? `Path: ${opts.blockedPath}` : null);
      this.emit({
        type: 'permission_request',
        request: { id, toolName, input, title: opts.title ?? opts.displayName ?? null, description },
      });
    });

  // ---------- command log ----------

  private setCmd(id: string, input: Record<string, unknown> | undefined, patch: Partial<CommandEntry>) {
    let e = this.commands.get(id);
    if (!e) {
      e = {
        id,
        command: String(input?.command ?? ''),
        description: typeof input?.description === 'string' ? input.description : null,
        startedAt: Date.now(),
        status: this.deniedToolUses.has(id) ? 'denied' : 'running',
        stdout: '',
        stderr: '',
        exitCode: null,
      };
      this.commands.set(id, e);
    }
    Object.assign(e, patch);
    this.emit({ type: 'command', entry: { ...e } });
  }

  /** Fallback when no hook updated the entry: use the tool_result (structured BashOutput if present). */
  private commandFromResult(id: string, isError: boolean, text: string, structured: unknown) {
    const e = this.commands.get(id);
    if (!e || e.status !== 'running') return;
    const r = structured as { stdout?: unknown; stderr?: unknown; interrupted?: unknown } | undefined;
    if (!isError && r && typeof r.stdout === 'string') {
      this.setCmd(id, undefined, { status: r.interrupted ? 'interrupted' : 'done', exitCode: r.interrupted ? null : 0, stdout: cap(r.stdout), stderr: cap(r.stderr) });
    } else if (isError) {
      this.setCmd(id, undefined, { status: 'failed', exitCode: parseExitCode(text), stderr: cap(text) });
    } else {
      this.setCmd(id, undefined, { status: 'done', exitCode: 0, stdout: cap(text) });
    }
  }

  // ---------- hooks ----------

  private filePath(input: any): string | null {
    const p = input?.tool_input?.file_path ?? input?.tool_input?.notebook_path;
    if (typeof p !== 'string' || !p) return null;
    return resolve(this.live?.cwd ?? input.cwd ?? homedir(), p);
  }

  private preHook: HookCallback = async (input) => {
    if (input.hook_event_name === 'PreToolUse' && FILE_TOOLS.has(input.tool_name)) {
      const p = this.filePath(input);
      if (p && !this.files.has(key(p))) {
        const cwd = this.live?.cwd ?? input.cwd;
        const rel = relative(cwd, p);
        this.files.set(key(p), { path: p, rel: !rel || rel.startsWith('..') || isAbsolute(rel) ? p : rel, before: await readOrNull(p), emitted: false });
      }
    }
    return {};
  };

  private postHook: HookCallback = async (input) => {
    if (input.hook_event_name !== 'PostToolUse') return {};
    if (SHELL_TOOLS.has(input.tool_name)) {
      const raw = input.tool_response;
      if (!this.loggedShapes.has(input.tool_name)) {
        this.loggedShapes.add(input.tool_name);
        log(`[shape] ${input.tool_name} tool_response`, raw && typeof raw === 'object' ? Object.keys(raw) : typeof raw);
      }
      const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      // PowerShell's output shape is not in sdk-tools.d.ts: read BashOutput-like fields if present,
      // otherwise leave the entry running so the tool_result text fills it (commandFromResult).
      const stdout = typeof raw === 'string' ? raw : r.stdout;
      if (typeof stdout === 'string') {
        const code = typeof r.exitCode === 'number' ? r.exitCode : typeof r.exit_code === 'number' ? r.exit_code : 0;
        this.setCmd(input.tool_use_id, input.tool_input as Record<string, unknown>, {
          status: r.interrupted ? 'interrupted' : 'done',
          exitCode: r.interrupted ? null : code,
          stdout: cap(stdout),
          stderr: cap(r.stderr),
        });
      }
    } else if (FILE_TOOLS.has(input.tool_name)) {
      await this.trackAfter(input);
    }
    return {};
  };

  private failHook: HookCallback = async (input) => {
    if (input.hook_event_name !== 'PostToolUseFailure') return {};
    if (SHELL_TOOLS.has(input.tool_name)) {
      const e = this.commands.get(input.tool_use_id);
      if (e?.status !== 'denied') {
        const err = String(input.error ?? '');
        this.setCmd(input.tool_use_id, input.tool_input as Record<string, unknown>, {
          status: input.is_interrupt ? 'interrupted' : 'failed',
          exitCode: parseExitCode(err),
          stderr: e?.stderr || cap(err),
        });
      }
    } else if (FILE_TOOLS.has(input.tool_name)) {
      await this.trackAfter(input);
    }
    return {};
  };

  private async trackAfter(input: unknown) {
    const p = this.filePath(input);
    const t = p ? this.files.get(key(p)) : undefined;
    if (!t) return;
    const after = await readOrNull(t.path);
    if (after === t.before && !t.emitted) return; // nothing changed yet (e.g. failed edit)
    t.emitted = true;
    const { additions, deletions } = diffStats(t.before, after);
    this.emit({ type: 'file_changed', file: { path: t.path, relPath: t.rel, kind: fileKind(t.before, after), additions, deletions, updatedAt: Date.now() } });
  }

  // ---------- usage ----------

  private async fetchUsage(): Promise<UsageSnapshot> {
    let snap: UsageSnapshot;
    try {
      const r = this.live
        ? await withTimeout(this.live.q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }), 30_000, 'Usage request')
        : await this.controlUsage();
      snap = usageFromApi(r);
    } catch (e) {
      snap = unavailableUsage(msg(e));
    }
    this.usage = snap;
    this.emit({ type: 'usage', usage: snap });
    return snap;
  }

  /** A control-only session: streaming input that never sends a prompt, so no model call is made. */
  private async controlUsage() {
    const claudePath = findClaude();
    if (!claudePath) throw new Error(CLAUDE_NOT_FOUND);
    const dir = this.settings().defaultProjectDir;
    const inbox = new Inbox();
    const q = query({
      prompt: inbox,
      options: {
        cwd: dir && isDir(dir) ? dir : homedir(),
        pathToClaudeCodeExecutable: claudePath,
        env: buildEnv(),
        settingSources: ['user'], // login/config only; no project hooks for a background probe
        persistSession: false, // the probe must not show up as a saved session
        stderr: (d) => log('[usage stderr]', d.trimEnd()),
      },
    });
    void (async () => { try { for await (const _ of q) { /* drain */ } } catch { /* closed */ } })();
    try {
      return await withTimeout(q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }), 45_000, 'Usage request');
    } finally {
      inbox.end();
      q.close();
    }
  }
}
