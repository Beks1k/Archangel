// Typed IPC contract between main (backend) and renderer (frontend).
// Owned by the lead: agents must not edit this file.

export type Language = 'en' | 'ru';
export type Theme = 'dark' | 'light';
/** Subset of the SDK's PermissionMode exposed in the UI. */
export type PermissionMode = 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions';
export type BuiltinSound = 'chime' | 'harp' | 'bell';
export type AlertKind = 'taskFinished' | 'permissionNeeded' | 'error';

export interface Settings {
  language: Language;
  theme: Theme;
  skipIntro: boolean;
  /** Absolute folder path, or null for none. */
  defaultProjectDir: string | null;
  /** Model alias or id passed to Claude Code; '' = Claude Code's own default. */
  model: string;
  permissionMode: PermissionMode;
  /** Folder of the last opened/used session; main keeps it updated. The renderer reopens its newest session on start. */
  lastProjectDir: string | null;
  notifications: Record<AlertKind, boolean>;
  sound: {
    enabled: boolean;
    choice: BuiltinSound | 'custom';
    /** Absolute path to an .mp3/.wav, used when choice === 'custom'. */
    customPath: string | null;
    /** 0..1 */
    volume: number;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'en',
  theme: 'dark',
  skipIntro: false,
  defaultProjectDir: null,
  model: '',
  permissionMode: 'default',
  lastProjectDir: null,
  notifications: { taskFinished: true, permissionNeeded: true, error: true },
  sound: { enabled: true, choice: 'chime', customPath: null, volume: 0.6 },
};

export interface CommandEntry {
  /** The Bash tool_use id. */
  id: string;
  command: string;
  description: string | null;
  startedAt: number;
  status: 'running' | 'done' | 'failed' | 'interrupted' | 'denied';
  stdout: string;
  stderr: string;
  /** 0 on success; parsed from the error on failure; null when unknown. */
  exitCode: number | null;
}

export interface ChangedFile {
  /** Absolute path, the key for getFileDiff. */
  path: string;
  /** Path relative to the project folder (or absolute if outside it). */
  relPath: string;
  kind: 'created' | 'modified' | 'deleted';
  additions: number;
  deletions: number;
  updatedAt: number;
}

export interface FileDiff {
  path: string;
  /** Content before Claude first touched it this session; null if it did not exist. */
  before: string | null;
  /** Current content; null if deleted. */
  after: string | null;
  /** Unified diff text (diff package createTwoFilesPatch). */
  unified: string;
}

export interface UsageWindow {
  /** Percent used, 0-100, as reported; null when not reported. */
  utilization: number | null;
  /** ISO 8601 reset time; null when not reported. */
  resetsAt: string | null;
}

export interface UsageSnapshot {
  /** false → UI shows "unavailable" for both windows. */
  available: boolean;
  fiveHour: UsageWindow | null;
  weekly: UsageWindow | null;
  source: 'usage_api' | 'rate_limit_event' | null;
  /** ms epoch of the last report, null if never. */
  updatedAt: number | null;
  /** Short English reason when unavailable (e.g. "not a claude.ai subscription"). */
  reason: string | null;
}

export interface PermissionRequest {
  id: string;
  toolName: string;
  input: Record<string, unknown>;
  /** SDK-provided human text if any (options.title / description / decisionReason). */
  title: string | null;
  description: string | null;
}

export type SessionState = 'idle' | 'starting' | 'running';

/** A saved Claude Code session (SDK listSessions), shared with the CLI's `claude --resume`. */
export interface SessionSummary {
  sessionId: string;
  /** customTitle, else SDK summary, else first prompt. */
  title: string;
  /** ms epoch. */
  lastModified: number;
  cwd: string;
}

/** One replayed item of a resumed session's transcript (SDK getSessionMessages). */
export type HistoryItem =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'assistant'; id: string; text: string }
  | { kind: 'tool'; id: string; name: string; input: Record<string, unknown>; isError: boolean; summary: string }
  /** The conversation was compacted here (earlier items are from before the compaction). */
  | { kind: 'compact'; id: string };

/** A model the live session offers (SDK supportedModels). */
export interface ModelOption {
  /** Passed to setModel / settings.model. */
  value: string;
  displayName: string;
  description: string;
}

/** Context window usage as reported by the SDK (getContextUsage); never estimated by the app. */
export interface ContextSnapshot {
  usedTokens: number;
  maxTokens: number;
  /** 0-100 as reported. */
  percentage: number;
  /** Rows with kind 'used' or 'buffer' only, largest first. */
  categories: { name: string; tokens: number; kind: 'used' | 'buffer' }[];
  model: string;
  updatedAt: number;
}

/** A slash command the live session accepts (SDK supportedCommands / commands_changed). */
export interface SlashCommandInfo {
  /** Without the leading slash. */
  name: string;
  description: string;
  argumentHint: string;
  aliases: string[];
  builtin: boolean;
}

/** Events pushed from main to renderer on channel 'agent:event'. */
export type AgentEvent =
  | { type: 'session'; sessionId: string; model: string; cwd: string; claudePath: string; claudeVersion: string | null }
  | { type: 'state'; state: SessionState }
  /** Transient API retry notice (system api_retry). Main sends retry_cleared on the next streamed output, result, stop or error. */
  | { type: 'retry'; attempt: number; maxRetries: number; delayMs: number; error: string; status: number | null }
  | { type: 'retry_cleared' }
  /**
   * Live progress while a turn runs, so long silent phases don't look frozen. Throttled (at most ~4/s).
   * waiting: request sent, no stream yet; thinking: extended thinking; writing: streaming a tool call's input
   * (e.g. a big Write) — tool = tool name, chars = input size so far; responding: streaming text.
   * Cleared by 'result', 'error' or state 'idle'.
   */
  | { type: 'activity'; phase: 'waiting' | 'thinking' | 'writing' | 'responding'; tool: string | null; chars: number; since: number }
  /** Echo of the user's prompt as accepted. */
  | { type: 'user_message'; id: string; text: string }
  /** Streaming text for an assistant message; append in order. */
  | { type: 'text_delta'; messageId: string; text: string }
  /** Complete text of an assistant message; replaces accumulated deltas for messageId. */
  | { type: 'assistant_text'; messageId: string; text: string }
  /** Any tool call (shown inline in chat as a compact line). */
  | { type: 'tool_use'; messageId: string; toolUseId: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; toolUseId: string; isError: boolean; summary: string }
  /** Added or updated command-log entry (replace by id). */
  | { type: 'command'; entry: CommandEntry }
  /** Added or updated changed file (replace by path). */
  | { type: 'file_changed'; file: ChangedFile }
  | { type: 'permission_request'; request: PermissionRequest }
  /** Request answered or cancelled (e.g. on Stop); close its dialog. */
  | { type: 'permission_resolved'; id: string }
  | { type: 'usage'; usage: UsageSnapshot }
  /** End of one prompt's turn. */
  | { type: 'result'; ok: boolean; text: string; costUsd: number | null; durationMs: number | null }
  | { type: 'error'; message: string }
  /** Replayed transcript after openSession with a resumeId; renderer shows it as past chat (after 'cleared'). */
  | { type: 'history'; sessionId: string; items: HistoryItem[] }
  /** Context usage; sent after the session initializes and after every result/compaction. */
  | { type: 'context'; context: ContextSnapshot | null }
  /** Full slash-command list for the live session; replaces the previous list. */
  | { type: 'commands'; commands: SlashCommandInfo[] }
  /** Output of a local slash command (system local_command_output), shown in chat as a system note. */
  | { type: 'command_output'; id: string; text: string }
  /** Models the live session offers and the one in use ('' = Claude Code default); sent after init and after setModel. */
  | { type: 'models'; models: ModelOption[]; current: string }
  /** Renderer plays the configured sound; main already decided the category is enabled. */
  | { type: 'alert'; kind: AlertKind }
  /** Full reset after newSession(). */
  | { type: 'cleared' };

export interface SendPromptArgs {
  prompt: string;
  /** Absolute project folder; must exist. */
  cwd: string;
}

/** The API exposed on window.archangel by the preload script. */
export interface ArchangelApi {
  getSettings(): Promise<Settings>;
  /** Shallow-merges top-level keys (nested objects replace whole); returns the saved settings. */
  setSettings(patch: Partial<Settings>): Promise<Settings>;
  pickFolder(): Promise<string | null>;
  /** Opens a file dialog filtered to mp3/wav. */
  pickSoundFile(): Promise<string | null>;
  /** data: URL of the sound file, or null if unreadable. */
  readSoundFile(path: string): Promise<string | null>;
  /** Starts a session in cwd if none, or sends a follow-up. A prompt starting with '/' is a slash command, passed through as is. Rejects if a turn is running or cwd differs from the live session's. */
  sendPrompt(args: SendPromptArgs): Promise<void>;
  /** Interrupts the running turn; pending permission requests are denied. */
  stop(): Promise<void>;
  /** Ends the session; clears chat, commands and changed files (emits 'cleared'). */
  newSession(): Promise<void>;
  /** Saved sessions for this folder, newest first. */
  listSessions(cwd: string): Promise<SessionSummary[]>;
  /**
   * Ends any live session (rejects while a turn runs), emits 'cleared', then starts Claude Code in cwd
   * without sending a prompt: resumeId → SDK resume (emits 'history' first); null → fresh session.
   * Then emits 'session', 'commands' and 'context'. sendPrompt continues this session.
   */
  openSession(args: { cwd: string; resumeId: string | null }): Promise<void>;
  /**
   * Switches the model: applies it to the live session (SDK setModel, works mid-conversation when idle)
   * and saves it as settings.model for future sessions. '' = Claude Code default. Emits 'models'.
   */
  setModel(model: string): Promise<void>;
  respondPermission(id: string, decision: 'allow' | 'deny'): Promise<void>;
  getFileDiff(path: string): Promise<FileDiff | null>;
  /** Re-queries usage (starts a lightweight control session if none); also emits a 'usage' event. */
  refreshUsage(): Promise<UsageSnapshot>;
  /** Subscribes to main events; returns an unsubscribe function. */
  onEvent(cb: (e: AgentEvent) => void): () => void;
}

/** ipcRenderer.invoke channel names, one per ArchangelApi method except onEvent. */
export const IPC = {
  getSettings: 'settings:get',
  setSettings: 'settings:set',
  pickFolder: 'dialog:pickFolder',
  pickSoundFile: 'dialog:pickSound',
  readSoundFile: 'sound:read',
  sendPrompt: 'agent:send',
  stop: 'agent:stop',
  newSession: 'agent:new',
  listSessions: 'sessions:list',
  openSession: 'sessions:open',
  setModel: 'agent:setModel',
  respondPermission: 'agent:permission',
  getFileDiff: 'files:diff',
  refreshUsage: 'usage:refresh',
  event: 'agent:event',
} as const;

declare global {
  interface Window {
    archangel: ArchangelApi;
  }
}
