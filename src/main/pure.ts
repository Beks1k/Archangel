// Pure helpers (no electron imports) so the self-check can run them under plain node.
import { structuredPatch, createTwoFilesPatch } from 'diff';
import {
  DEFAULT_SETTINGS,
  type Settings,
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
