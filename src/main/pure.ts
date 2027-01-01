// Pure helpers (no electron imports) so the self-check can run them under plain node.
import { structuredPatch, createTwoFilesPatch } from 'diff';
import {
  DEFAULT_SETTINGS,
  type ContextSnapshot,
  type HistoryItem,
  type ModelOption,
  type SessionSummary,
  type Settings,
  type SlashCommandInfo,
  type UsageSnapshot,
  type UsageWindow,
} from '../shared/ipc';

/** result.text of a turn the user stopped; it raises no error alert. */
export const INTERRUPTED = 'Interrupted by user.';

const LANGS = ['en', 'ru'] as const;
const THEMES = ['dark', 'light'] as const;
const MODES = ['default', 'acceptEdits', 'plan', 'bypassPermissions'] as const;
const SOUNDS = ['chime', 'harp', 'bell', 'custom'] as const;

const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown, fb: T): T => (list.includes(v as T) ? (v as T) : fb);
const bool = (v: unknown, fb: boolean) => (typeof v === 'boolean' ? v : fb);
const absPath = (v: unknown) => typeof v === 'string' && /^([a-zA-Z]:[\\/]|\\\\|\/)/.test(v);

/** Every invalid or missing field falls back to the same field of `base`; unknown keys are dropped. */
export function validateSettings(raw: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const r = isObj(raw) ? raw : {};
  const n = isObj(r.notifications) ? r.notifications : {};
  const s = isObj(r.sound) ? r.sound : {};
  return {
    language: oneOf(LANGS, r.language, base.language),
    theme: oneOf(THEMES, r.theme, base.theme),
    skipIntro: bool(r.skipIntro, base.skipIntro),
    defaultProjectDir: r.defaultProjectDir === null || absPath(r.defaultProjectDir) ? r.defaultProjectDir : base.defaultProjectDir,
    lastProjectDir: r.lastProjectDir === null || absPath(r.lastProjectDir) ? r.lastProjectDir : base.lastProjectDir,
    model: typeof r.model === 'string' && r.model.length <= 200 ? r.model.trim() : base.model,
    permissionMode: oneOf(MODES, r.permissionMode, base.permissionMode),
    notifications: {
      taskFinished: bool(n.taskFinished, base.notifications.taskFinished),
      permissionNeeded: bool(n.permissionNeeded, base.notifications.permissionNeeded),
      error: bool(n.error, base.notifications.error),
    },
    sound: {
      enabled: bool(s.enabled, base.sound.enabled),
      choice: oneOf(SOUNDS, s.choice, base.sound.choice),
      customPath: s.customPath === null || (absPath(s.customPath) && /\.(mp3|wav)$/i.test(s.customPath)) ? s.customPath : base.sound.customPath,
      volume: typeof s.volume === 'number' && s.volume >= 0 && s.volume <= 1 ? s.volume : base.sound.volume,
    },
  };
}

/** Exit code from a Bash failure text ("Exit code 2", "exit code: 127"); null when absent. */
export function parseExitCode(text: string): number | null {
  const m = /exit code:?\s*(-?\d+)/i.exec(text);
  return m ? Number(m[1]) : null;
}

export function diffStats(before: string | null, after: string | null): { additions: number; deletions: number } {
  const p = structuredPatch('a', 'b', before ?? '', after ?? '');
  let additions = 0;
  let deletions = 0;
  for (const h of p.hunks) for (const l of h.lines) {
    if (l[0] === '+') additions++;
    else if (l[0] === '-') deletions++;
  }
  return { additions, deletions };
}

export const unifiedDiff = (rel: string, before: string | null, after: string | null) =>
  createTwoFilesPatch(rel, rel, before ?? '', after ?? '');

export const fileKind = (before: string | null, after: string | null) =>
  before === null ? 'created' : after === null ? 'deleted' : 'modified';

export const unavailableUsage = (reason: string): UsageSnapshot => ({
  available: false, fiveHour: null, weekly: null, source: null, updatedAt: null, reason,
});

type ApiWindow = { utilization: number | null; resets_at: string | null } | null | undefined;
const win = (w: ApiWindow): UsageWindow | null => (w ? { utilization: w.utilization ?? null, resetsAt: w.resets_at ?? null } : null);

/** Maps SDKControlGetUsageResponse (utilization documented as 0-100, resets_at ISO). */
export function usageFromApi(r: any, now = Date.now()): UsageSnapshot {
  if (!r?.rate_limits_available || !r.rate_limits) {
    return unavailableUsage(r?.subscription_type ? 'plan rate limits not reported' : 'not a claude.ai subscription');
  }
  return {
    available: true,
    fiveHour: win(r.rate_limits.five_hour),
    weekly: win(r.rate_limits.seven_day),
    source: 'usage_api',
    updatedAt: now,
    reason: null,
  };
}

/**
 * Merges a rate_limit_event's SDKRateLimitInfo into the last snapshot. Returns null for other window types.
 * utilization there is undocumented in sdk.d.ts; the CLI fills it from the
 * anthropic-ratelimit-unified-*-utilization headers, which are 0-1 fractions, so it is scaled to 0-100.
 */
export function usageFromRateLimit(prev: UsageSnapshot, info: any, now = Date.now()): UsageSnapshot | null {
  const key = info?.rateLimitType === 'five_hour' ? 'fiveHour' : info?.rateLimitType === 'seven_day' ? 'weekly' : null;
  if (!key) return null;
  const w: UsageWindow = {
    utilization: typeof info.utilization === 'number' ? Math.round(info.utilization * 1000) / 10 : null,
    resetsAt: typeof info.resetsAt === 'number' ? new Date(info.resetsAt * 1000).toISOString() : null,
  };
  const base = prev.available ? prev : { ...prev, fiveHour: null, weekly: null };
  return { ...base, [key]: w, available: true, source: 'rate_limit_event', updatedAt: now, reason: null };
}

/** Host-session variables that break a child CLI (see buildEnv in claude.ts). */
const STRIP = new Set(['CLAUDECODE', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_MODEL', 'AI_AGENT', 'CLAUDE_AGENT_SDK_VERSION', 'CLAUDE_PID', 'CLAUDE_EFFORT']);
export function childEnv(env: Record<string, string | undefined>): Record<string, string | undefined> {
  if (env.CLAUDECODE !== '1') return { ...env };
  return Object.fromEntries(Object.entries(env).filter(([k]) => !STRIP.has(k) && !k.startsWith('CLAUDE_CODE_')));
}

/** Maps a system/api_retry SDK message to the 'retry' event. */
export const retryEvent = (m: any) => ({
  type: 'retry' as const,
  attempt: Number(m?.attempt) || 0,
  maxRetries: Number(m?.max_retries) || 0,
  delayMs: Number(m?.retry_delay_ms) || 0,
  error: String(m?.error ?? 'unknown'),
  status: typeof m?.error_status === 'number' ? m.error_status : null,
});

// ---------- sessions, history, context, commands ----------

/** SDKSessionInfo[] → SessionSummary[], newest first. */
export function sessionsFromSdk(list: any[], dir: string): SessionSummary[] {
  return (Array.isArray(list) ? list : [])
    .filter((s) => typeof s?.sessionId === 'string')
    .map((s) => ({
      sessionId: s.sessionId,
      title: String(s.customTitle || s.summary || s.firstPrompt || '').trim().slice(0, 200) || '(untitled)',
      lastModified: Number(s.lastModified) || 0,
      cwd: typeof s.cwd === 'string' && s.cwd ? s.cwd : dir,
    }))
    .sort((a, b) => b.lastModified - a.lastModified);
}

const textOf = (c: any): string =>
  typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b?.type === 'text').map((b) => b.text).join('\n') : '';

/** Transcript text that is CLI bookkeeping, not something the user typed. */
const NOISE = /^\s*(<local-command-|<task-notification>|<system-reminder>|<command-message>|Caveat: The messages below|\[Request interrupted)/;

/** A stored slash-command invocation ("<command-name>/x</command-name><command-args>a</command-args>") → "/x a". */
function slashText(t: string): string | null {
  const name = /<command-name>([^<]*)<\/command-name>/.exec(t)?.[1]?.trim();
  if (!name) return null;
  const args = /<command-args>([^<]*)<\/command-args>/.exec(t)?.[1]?.trim();
  return args ? `${name} ${args}` : name;
}

/** SDK getSessionMessages → HistoryItem[]: user text, assistant text per message id, tools paired with their results. */
export function historyFromMessages(msgs: any[]): HistoryItem[] {
  const items: HistoryItem[] = [];
  const tools = new Map<string, Extract<HistoryItem, { kind: 'tool' }>>();
  for (const m of Array.isArray(msgs) ? msgs : []) {
    if (m?.type === 'compact') { items.push({ kind: 'compact', id: String(m.uuid) }); continue; }
    if (m?.parent_tool_use_id || m?.isSidechain) continue; // subagent internals
    // Meta prompts and the compaction summary are CLI-generated, not typed by the user.
    if (m.is_meta || m.isMeta || m.isCompactSummary) continue;
    const content = m?.message?.content;
    if (m.type === 'user') {
      if (Array.isArray(content)) {
        for (const b of content) {
          if (b?.type !== 'tool_result') continue;
          const t = tools.get(b.tool_use_id);
          if (t) { t.isError = !!b.is_error; t.summary = textOf(b.content).slice(0, 300); }
        }
      }
      // Filter per text block: a typed block stays even when the CLI prepended a <system-reminder> block.
      const blocks: string[] = typeof content === 'string' ? [content]
        : Array.isArray(content) ? content.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text) : [];
      const text = blocks.map((b) => slashText(b) ?? (NOISE.test(b) ? '' : b.trim())).filter(Boolean).join('\n\n');
      if (text) items.push({ kind: 'user', id: String(m.uuid), text });
    } else if (m.type === 'assistant' && Array.isArray(content)) {
      const id = String(m.message.id ?? m.uuid);
      for (const b of content) {
        if (b?.type === 'text' && b.text) {
          const prev = items.at(-1);
          if (prev?.kind === 'assistant' && prev.id === id) prev.text += `\n\n${b.text}`;
          else items.push({ kind: 'assistant', id, text: b.text });
        } else if (b?.type === 'tool_use') {
          const t = { kind: 'tool' as const, id: String(b.id), name: String(b.name), input: (b.input ?? {}) as Record<string, unknown>, isError: false, summary: '' };
          tools.set(t.id, t);
          items.push(t);
        }
      }
    }
  }
  return items;
}

/** SDKControlGetContextUsageResponse → ContextSnapshot (used/buffer rows only, largest first). */
export function contextFromApi(r: any, now = Date.now()): ContextSnapshot | null {
  if (!r || typeof r.totalTokens !== 'number' || typeof r.maxTokens !== 'number') return null;
  return {
    usedTokens: r.totalTokens,
    maxTokens: r.maxTokens,
    percentage: typeof r.percentage === 'number' ? r.percentage : 0,
    categories: (Array.isArray(r.categories) ? r.categories : [])
      .filter((c: any) => c?.kind === 'used' || c?.kind === 'buffer')
      .map((c: any) => ({ name: String(c.name), tokens: Number(c.tokens) || 0, kind: c.kind }))
      .sort((a: any, b: any) => b.tokens - a.tokens),
    model: String(r.model ?? ''),
    updatedAt: now,
  };
}

export const commandsFromSdk = (list: any[]): SlashCommandInfo[] =>
  (Array.isArray(list) ? list : []).filter((c) => c?.name).map((c) => ({
    name: String(c.name).replace(/^\//, ''),
    description: String(c.description ?? ''),
    argumentHint: String(c.argumentHint ?? ''),
    aliases: Array.isArray(c.aliases) ? c.aliases.map(String) : [],
    builtin: !!c.builtin,
  }));

/**
 * Main conversation chain of a transcript JSONL (entries in file order), oldest first, crossing compactions:
 * walks parentUuid back from the last main-chain user/assistant entry; at a compact_boundary it continues from
 * logicalParentUuid and leaves a {type:'compact'} marker. The result feeds historyFromMessages.
 */
export function chainFromTranscript(entries: any[]): any[] {
  const byId = new Map<string, any>();
  let leaf: any = null;
  for (const e of entries) {
    if (!e || typeof e.uuid !== 'string') continue;
    byId.set(e.uuid, e);
    if ((e.type === 'user' || e.type === 'assistant') && !e.isSidechain) leaf = e;
  }
  const out: any[] = [];
  const seen = new Set<string>();
  for (let cur = leaf; cur && !seen.has(cur.uuid); ) {
    seen.add(cur.uuid);
    let parent = cur.parentUuid;
    if (cur.type === 'system' && cur.subtype === 'compact_boundary') {
      out.push({ type: 'compact', uuid: cur.uuid });
      parent = cur.logicalParentUuid || parent;
    } else if (cur.type === 'user' || cur.type === 'assistant') {
      out.push({ type: cur.type, uuid: cur.uuid, message: cur.message, parent_tool_use_id: null, isMeta: cur.isMeta, isCompactSummary: cur.isCompactSummary, isSidechain: cur.isSidechain });
    }
    cur = parent ? byId.get(parent) : null;
  }
  return out.reverse();
}

export const modelsFromSdk = (list: any[]): ModelOption[] =>
  (Array.isArray(list) ? list : []).filter((m) => typeof m?.value === 'string').map((m) => ({
    value: m.value,
    displayName: String(m.displayName ?? m.value),
    description: String(m.description ?? ''),
  }));

// ---------- live activity ----------

export type Activity = { phase: 'waiting' | 'thinking' | 'writing' | 'responding'; tool: string | null; chars: number; since: number };

/** Next activity for one streaming event (main thread); a new phase or tool resets chars and since. */
export function activityStep(prev: Activity | null, ev: any, now = Date.now()): Activity | null {
  const to = (phase: Activity['phase'], tool: string | null = null): Activity =>
    prev && prev.phase === phase && prev.tool === tool ? prev : { phase, tool, chars: 0, since: now };
  const add = (a: Activity, n: number): Activity => ({ ...a, chars: a.chars + n });
  switch (ev?.type) {
    case 'message_start':
      return to('waiting');
    case 'content_block_start': {
      const b = ev.content_block;
      if (b?.type === 'thinking' || b?.type === 'redacted_thinking') return { phase: 'thinking', tool: null, chars: 0, since: now };
      if (b?.type === 'tool_use' || b?.type === 'server_tool_use') return { phase: 'writing', tool: String(b.name ?? ''), chars: 0, since: now };
      if (b?.type === 'text') return { phase: 'responding', tool: null, chars: 0, since: now };
      return prev;
    }
    case 'content_block_delta': {
      const d = ev.delta;
      if (d?.type === 'thinking_delta') return add(to('thinking'), String(d.thinking ?? '').length);
      if (d?.type === 'input_json_delta') return add(prev?.phase === 'writing' ? prev : to('writing', prev?.tool ?? null), String(d.partial_json ?? '').length);
      if (d?.type === 'text_delta') return add(to('responding'), String(d.text ?? '').length);
      return prev;
    }
    default:
      return prev;
  }
}
