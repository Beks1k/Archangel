import type { AgentEvent, ChangedFile, CommandEntry, ContextSnapshot, ModelOption, PermissionRequest, SessionState, SlashCommandInfo, UsageSnapshot } from '../../shared/ipc';

export type SessionInfo = Extract<AgentEvent, { type: 'session' }>;
export type RetryInfo = Extract<AgentEvent, { type: 'retry' }>;
export type ActivityInfo = Extract<AgentEvent, { type: 'activity' }>;

export type ChatItem =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'assistant'; id: string; text: string; final: boolean }
  | { kind: 'tool'; id: string; name: string; input: Record<string, unknown>; result: { isError: boolean; summary: string } | null }
  | { kind: 'error'; id: string; message: string }
  | { kind: 'note'; id: string; text: string }
  | { kind: 'resumed'; id: string }
  | { kind: 'compact'; id: string }
  | { kind: 'result'; id: string; ok: boolean; text: string; costUsd: number | null; durationMs: number | null };

export interface AppState {
  items: ChatItem[];
  commands: CommandEntry[];
  files: ChangedFile[];
  permissions: PermissionRequest[];
  usage: UsageSnapshot | null;
  session: SessionInfo | null;
  state: SessionState;
  retry: RetryInfo | null;
  context: ContextSnapshot | null;
  slash: SlashCommandInfo[];
  models: { models: ModelOption[]; current: string } | null;
  activity: ActivityInfo | null;
  /** ms epoch when the current turn left idle; null while idle. */
  turnStart: number | null;
}

export const initialState: AppState = { items: [], commands: [], files: [], permissions: [], usage: null, session: null, state: 'idle', retry: null, context: null, slash: [], models: null, activity: null, turnStart: null };

export type Action = AgentEvent | { type: 'local_error'; message: string } | { type: 'perm_answered'; id: string };

let seq = 0;
const upsert = <T,>(list: T[], match: (x: T) => boolean, next: T) => {
  const i = list.findIndex(match);
  return i < 0 ? [...list, next] : list.map((x, j) => (j === i ? next : x));
};

export function reducer(s: AppState, e: Action): AppState {
  switch (e.type) {
    case 'session':
      return { ...s, session: e };
    case 'state':
      return e.state === 'idle'
        ? { ...s, state: e.state, activity: null, turnStart: null }
        : { ...s, state: e.state, turnStart: s.turnStart ?? Date.now() };
    case 'activity':
      return { ...s, activity: e };
    case 'retry':
      return { ...s, retry: e };
    case 'retry_cleared':
      return { ...s, retry: null };
    case 'user_message':
      return { ...s, items: [...s.items, { kind: 'user', id: e.id, text: e.text }] };
    case 'text_delta': {
      const i = s.items.findIndex((x) => x.kind === 'assistant' && x.id === e.messageId);
      if (i < 0) return { ...s, items: [...s.items, { kind: 'assistant', id: e.messageId, text: e.text, final: false }] };
      return {
        ...s,
        items: s.items.map((x, j) => (j === i && x.kind === 'assistant' ? { ...x, text: x.text + e.text } : x)),
      };
    }
    case 'assistant_text':
      return {
        ...s,
        items: upsert(s.items, (x) => x.kind === 'assistant' && x.id === e.messageId, { kind: 'assistant', id: e.messageId, text: e.text, final: true }),
      };
    case 'tool_use':
      return {
        ...s,
        items: upsert(s.items, (x) => x.kind === 'tool' && x.id === e.toolUseId, { kind: 'tool', id: e.toolUseId, name: e.name, input: e.input, result: null }),
      };
    case 'tool_result':
      return {
        ...s,
        items: s.items.map((x) => (x.kind === 'tool' && x.id === e.toolUseId ? { ...x, result: { isError: e.isError, summary: e.summary } } : x)),
      };
    case 'command':
      return { ...s, commands: upsert(s.commands, (c) => c.id === e.entry.id, e.entry) };
    case 'file_changed':
      return { ...s, files: upsert(s.files, (f) => f.path === e.file.path, e.file) };
    case 'permission_request':
      return { ...s, permissions: upsert(s.permissions, (p) => p.id === e.request.id, e.request) };
    case 'permission_resolved':
    case 'perm_answered':
      return { ...s, permissions: s.permissions.filter((p) => p.id !== e.id) };
    case 'usage':
      return { ...s, usage: e.usage };
    case 'result':
      return { ...s, retry: null, activity: null, items: [...s.items, { kind: 'result', id: `r${++seq}`, ok: e.ok, text: e.text, costUsd: e.costUsd, durationMs: e.durationMs }] };
    case 'error':
    case 'local_error':
      return { ...s, retry: e.type === 'error' ? null : s.retry, activity: e.type === 'error' ? null : s.activity, items: [...s.items, { kind: 'error', id: `e${++seq}`, message: e.message }] };
    case 'history': {
      const past: ChatItem[] = e.items.map((h) =>
        h.kind === 'assistant' ? { ...h, final: true }
        : h.kind === 'tool' ? { kind: 'tool', id: h.id, name: h.name, input: h.input, result: { isError: h.isError, summary: h.summary } }
        : h);
      return { ...s, items: [...past, ...(past.length ? [{ kind: 'resumed' as const, id: e.sessionId }] : []), ...s.items] };
    }
    case 'context':
      return { ...s, context: e.context };
    case 'models':
      return { ...s, models: { models: e.models, current: e.current } };
    case 'commands':
      return { ...s, slash: e.commands };
    case 'command_output':
      return { ...s, items: [...s.items, { kind: 'note', id: e.id, text: e.text }] };
    case 'cleared':
      return { ...initialState, usage: s.usage, models: s.models }; // list stays valid across sessions
    case 'alert':
      return s;
  }
}
