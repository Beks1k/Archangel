import { useEffect, useRef, useState } from 'react';
import type { SessionState } from '../../../shared/ipc';
import { useT } from '../i18n';
import type { ChatItem, RetryInfo } from '../store';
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

export function Chat({
  items, state, retry, cwd, onPickFolder, onNewChat, onSend, onStop,
}: {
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
      <div className="chat-scroll scroll" ref={ref} onScroll={onScroll} aria-live="polite" aria-relevant="additions">
        {items.length === 0 ? <p className="empty">{t('chatEmpty')}</p> : items.map((it) => <Item key={`${it.kind}-${it.id}`} item={it} />)}
      </div>
      {(retry || state === 'starting') && (
        <div className="chat-status" role="status">
          <span className="spinner" aria-hidden="true" />
          {retry
            ? t('retryLine', {
                detail: [retry.error, retry.status].filter((x) => x != null && x !== '').join(', '),
                s: Math.max(0, Math.round(retry.delayMs / 1000)),
                attempt: retry.attempt,
                max: retry.maxRetries,
              })
            : t('startingLine')}
        </div>
      )}
      <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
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
