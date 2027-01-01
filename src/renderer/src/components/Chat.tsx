import { useEffect, useRef, useState } from 'react';
import type { ContextSnapshot, ModelOption, SessionState, SlashCommandInfo } from '../../../shared/ipc';
import { clock, useT } from '../i18n';
import type { ActivityInfo, ChatItem, RetryInfo } from '../store';
import { Markdown } from './Markdown';
import { Emblem } from './Emblem';

/** Short human summary of a tool input for the compact tool line. */
export function toolSubject(name: string, input: Record<string, unknown>): string {
  const s = (k: string) => (typeof input[k] === 'string' ? (input[k] as string) : null);
  return s('command') ?? s('file_path') ?? s('notebook_path') ?? s('path') ?? s('pattern') ?? s('url') ?? s('query') ?? s('description') ?? '';
}

export function useStickyScroll(dep: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [dep]);
  const onScroll = () => {
    const el = ref.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };
  return { ref, onScroll };
}


function Item({ item }: { item: ChatItem }) {
  const { t } = useT();
  switch (item.kind) {
    case 'user':
      return (
        <div className="msg user">
          <div className="who">{t('you')}</div>
          <div className="bubble"><Markdown text={item.text} /></div>
        </div>
      );
    case 'assistant':
      return (
        <div className={`msg assistant${item.final ? '' : ' streaming'}`}>
          <div className="who"><Emblem size={16} className="who-mark" />{t('claude')}</div>
          <div className="bubble"><Markdown text={item.text} />{!item.final && <span className="caret" aria-hidden="true" />}</div>
        </div>
      );
    case 'tool': {
      const st = !item.result ? 'running' : item.result.isError ? 'error' : 'ok';
      return (
        <div className={`tool-line ${st}`} title={item.result?.summary || undefined}>
          <span className="tool-glyph" aria-hidden="true">{st === 'running' ? <span className="spinner" /> : st === 'ok' ? '✓' : '✕'}</span>
          <span className="tool-name">{item.name}</span>
          <span className="tool-subj">{toolSubject(item.name, item.input)}</span>
          <span className="tool-status">{t(st === 'running' ? 'toolRunning' : st === 'ok' ? 'toolOk' : 'toolError')}</span>
        </div>
      );
    }
    case 'note':
      return (
        <div className="sys-note">
          <div className="who">{t('commandOutput')}</div>
          <pre>{item.text}</pre>
        </div>
      );
    case 'resumed':
    case 'compact':
      return (
        <div className={`resumed ${item.kind}`} role="separator">
          <span className="turn-rule" aria-hidden="true" />
          <span>✦ {t(item.kind === 'resumed' ? 'resumed' : 'compacted')} ✦</span>
          <span className="turn-rule" aria-hidden="true" />
        </div>
      );
    case 'error':
      return (
        <div className="chat-error" role="alert">
          <strong>{t('errorLabel')}:</strong> {item.message}
        </div>
      );
    case 'result':
      return (
        <div className={`turn-end${item.ok ? '' : ' failed'}`}>
          <span className="turn-rule" aria-hidden="true" />
          <span>{t(item.ok ? 'turnDone' : 'turnFailed')}</span>
          {item.durationMs != null && <span>{(item.durationMs / 1000).toFixed(1)} s</span>}
          {item.costUsd != null && <span>${item.costUsd.toFixed(4)}</span>}
          <span className="turn-rule" aria-hidden="true" />
          {!item.ok && item.text && <div className="turn-text">{item.text}</div>}
        </div>
      );
  }
}

function ContextMeter({ ctx }: { ctx: ContextSnapshot | null }) {
  const { t, lang } = useT();
  const n = new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 1 });
  const pct = ctx ? Math.max(0, Math.min(100, ctx.percentage)) : null;
  return (
    <div className={`ctx${pct != null && pct >= 80 ? ' hot' : ''}`}>
      <button type="button" className="ctx-btn" aria-describedby="ctx-pop" aria-label={ctx ? `${t('contextLabel')}: ${Math.round(pct!)}%` : t('contextNone')}>
        <span className="ctx-label">{t('contextLabel')}</span>
        <span className="ctx-bar" aria-hidden="true"><span style={{ transform: `scaleX(${(pct ?? 0) / 100})` }} /></span>
        <span className="ctx-val">{ctx ? `${Math.round(pct!)}% · ${t('contextTokens', { used: n.format(ctx.usedTokens), max: n.format(ctx.maxTokens) })}` : '—'}</span>
      </button>
      <div className="ctx-pop" id="ctx-pop" role="tooltip">
        {ctx ? (
          <>
            <div className="ctx-pop-h">{t('contextBreakdown')} · {ctx.model}</div>
            <table>
              <tbody>
                {ctx.categories.map((c) => (
                  <tr key={c.name} className={c.kind}>
                    <td>{c.name}</td>
                    <td className="num">{n.format(c.tokens)}</td>
                    <td className="num">{ctx.maxTokens ? `${((c.tokens / ctx.maxTokens) * 100).toFixed(1)}%` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : t('contextNone')}
      </div>
    </div>
  );
}

/** Live "what is Claude doing" line; ticks every second so long silent phases never look frozen. */
function ActivityLine({ activity, turnStart, state }: { activity: ActivityInfo | null; turnStart: number | null; state: SessionState }) {
  const { t, lang } = useT();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, []);
  const start = turnStart ?? now;
  const phaseStart = activity?.since ?? start;
  const label = !activity
    ? t(state === 'starting' ? 'startingLine' : 'actWorking')
    : activity.phase === 'writing'
      ? t('actWriting', { tool: activity.tool ?? '', size: t('sizeKB', { n: (activity.chars / 1024).toLocaleString(lang, { maximumFractionDigits: 1, minimumFractionDigits: 1 }) }) })
      : t(({ waiting: 'actWaiting', thinking: 'actThinking', responding: 'actResponding' } as const)[activity.phase]);
  const inPhase = now - phaseStart;
  return (
    <>
      <span className="act-label">{label}</span>
      <span className="act-clock">{clock(t, inPhase)}</span>
      {activity && <span className="act-turn">· {t('actTurn', { t: clock(t, now - start) })}</span>}
      {inPhase >= 60000 && <span className="act-hint">{t('actStopHint')}</span>}
    </>
  );
}

type Models = { models: ModelOption[]; current: string } | null;

/** Label for a model value: the reported displayName, else the raw id. */
export function modelName(t: ReturnType<typeof useT>['t'], models: Models, value: string): string {
  const o = models?.models.find((m) => m.value === value);
  return o ? o.displayName : value || t('modelDefault');
}

function ModelPicker({ models, fallback, busy, onPick }: { models: Models; fallback: string | null; busy: boolean; onPick: (v: string) => void }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const list = models?.models ?? [];
  const name = models ? modelName(t, models, models.current) : fallback ?? '—';
  const disabled = busy || !models || list.length === 0;
  const choose = (v: string) => { setOpen(false); if (v !== models?.current) onPick(v); };
  useEffect(() => { if (busy) setOpen(false); }, [busy]);
  return (
    <div className="model-pick" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <button
        type="button" className="model-btn" disabled={disabled}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? 'model-list' : undefined}
        aria-label={t('modelPick', { name })} title={busy ? t('modelBusy') : !models ? t('modelNoList') : t('modelPick', { name })}
        onClick={() => { setSel(Math.max(0, list.findIndex((m) => m.value === models?.current))); setOpen((o) => !o); }}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setSel((sel + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length); }
          else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(list[sel].value); }
          else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
        }}
        aria-activedescendant={open ? `model-${sel}` : undefined}
      >
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 1.5l1.6 4.9H14.5l-4 2.9 1.6 4.9L8 11.3l-4.1 2.9 1.6-4.9-4-2.9h4.9z" fill="currentColor" /></svg>
        <span className="model-name">{name}</span>
        <span className="chev" aria-hidden="true">▾</span>
      </button>
      {open && (
        <ul className="model-pop" id="model-list" role="listbox" aria-label={t('model')}>
          {list.map((m, i) => (
            <li
              key={m.value || 'default'} id={`model-${i}`} role="option" aria-selected={m.value === models?.current}
              className={`${i === sel ? 'on' : ''}${m.value === models?.current ? ' current' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); choose(m.value); }} onMouseMove={() => setSel(i)}
            >
              <span className="model-opt-name">{m.displayName}</span>
              <span className="model-opt-desc">{m.description}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Commands matching a draft like "/pl"; null when the popover should not show. */
export function matchSlash(draft: string, list: SlashCommandInfo[]): SlashCommandInfo[] | null {
  const m = /^\/(\S*)$/.exec(draft);
  if (!m) return null;
  const q = m[1].toLowerCase();
  const names = (c: SlashCommandInfo) => [c.name, ...c.aliases].map((x) => x.toLowerCase());
  const starts = list.filter((c) => names(c).some((x) => x.startsWith(q)));
  const rest = list.filter((c) => !starts.includes(c) && c.name.toLowerCase().includes(q));
  return [...starts, ...rest];
}

export function Chat({
  activity, turnStart, items, state, retry, cwd, onPickFolder, onNewChat, onSend, onStop, context, slash, models, sessionModel, onSetModel,
}: {
  activity: ActivityInfo | null;
  turnStart: number | null;
  models: Models;
  sessionModel: string | null;
  onSetModel: (v: string) => void;
  context: ContextSnapshot | null;
  slash: SlashCommandInfo[];
  items: ChatItem[];
  retry: RetryInfo | null;
  state: SessionState;
  cwd: string | null;
  onPickFolder: () => void;
  onNewChat: () => void;
  onSend: (text: string) => Promise<boolean>;
  onStop: () => void;
}) {
  const { t } = useT();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const { ref, onScroll } = useStickyScroll(items);
  const busy = state !== 'idle';
  const [sel, setSel] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const matches = draft === dismissed ? null : matchSlash(draft, slash);
  const open = !!matches && matches.length > 0;
  const active = open ? Math.min(sel, matches.length - 1) : -1;
  const pick = (c: SlashCommandInfo) => { setDraft(`/${c.name} `); setSel(0); };
  const send = async () => {
    const text = draft.trim();
    if (!text || busy || sending) return;
    setSending(true);
    if (await onSend(text)) setDraft('');
    setSending(false);
  };
  return (
    <section className="panel chat" aria-labelledby="chat-h">
      <header className="panel-head chat-head">
        <h2 id="chat-h">{t('chatTitle')}</h2>
        <button className="folder" onClick={onPickFolder} title={cwd ?? undefined} aria-label={`${t('folderLabel')}: ${cwd ?? t('folderNone')}. ${t('folderChoose')}`}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M1.5 4.5v8h13v-7h-6l-1.5-1.5h-5.5z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" /></svg>
          <span className={cwd ? 'folder-path' : 'folder-path none'}>{cwd ?? t('folderNone')}</span>
        </button>
        <button className="btn ghost" onClick={onNewChat}>{t('newChat')}</button>
      </header>
      <div className="chat-strip">
        <ContextMeter ctx={context} />
        <ModelPicker models={models} fallback={sessionModel} busy={busy} onPick={onSetModel} />
      </div>
      <div className="chat-scroll scroll" ref={ref} onScroll={onScroll} aria-live="polite" aria-relevant="additions">
        {items.length === 0 ? <p className="empty">{t('chatEmpty')}</p> : items.map((it) => <Item key={`${it.kind}-${it.id}`} item={it} />)}
      </div>
      {(retry || busy) && (
        <div className="chat-status" role="status" aria-live="off">
          <span className="spinner" aria-hidden="true" />
          {retry
            ? t('retryLine', {
                detail: [retry.error, retry.status].filter((x) => x != null && x !== '').join(', '),
                s: Math.max(0, Math.round(retry.delayMs / 1000)),
                attempt: retry.attempt,
                max: retry.maxRetries,
              })
            : <ActivityLine activity={activity} turnStart={turnStart} state={state} />}
        </div>
      )}
      <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        {open && (
          <ul className="slash-pop" id="slash-list" role="listbox" aria-label={t('slashList')}>
            {matches.map((c, i) => (
              <li
                key={c.name} id={`slash-${i}`} role="option" aria-selected={i === active}
                className={i === active ? 'on' : undefined}
                onMouseDown={(e) => { e.preventDefault(); pick(c); }}
                onMouseMove={() => setSel(i)}
              >
                <span className="slash-name">/{c.name}</span>
                {c.argumentHint && <span className="slash-arg">{c.argumentHint}</span>}
                {c.builtin && <span className="slash-badge">{t('slashBuiltin')}</span>}
                <span className="slash-desc">{c.description}</span>
              </li>
            ))}
          </ul>
        )}
        <textarea
          value={draft}
          onChange={(e) => { setDraft(e.target.value); setSel(0); }}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? 'slash-list' : undefined}
          aria-activedescendant={open ? `slash-${active}` : undefined}
          onKeyDown={(e) => {
            if (open) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const d = e.key === 'ArrowDown' ? 1 : -1;
                setSel((active + d + matches.length) % matches.length);
                return;
              }
              if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing)) { e.preventDefault(); pick(matches[active]); return; }
              if (e.key === 'Escape') { e.preventDefault(); setDismissed(draft); return; }
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
          }}
          placeholder={t('promptPlaceholder')}
          aria-label={t('promptLabel')}
          rows={3}
        />
        <div className="composer-actions">
          <button type="button" className="btn danger" onClick={onStop} disabled={!busy}>{t('stop')}</button>
          <button type="submit" className="btn primary" disabled={busy || sending || !draft.trim()}>{t('send')}</button>
        </div>
      </form>
    </section>
  );
}
