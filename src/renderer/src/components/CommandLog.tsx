import { useState } from 'react';
import type { CommandEntry } from '../../../shared/ipc';
import { useT } from '../i18n';
import { useStickyScroll } from './Chat';

function Status({ c }: { c: CommandEntry }) {
  const { t } = useT();
  if (c.status === 'running') return <span className="cmd-status running"><span className="spinner" aria-hidden="true" />{t('logRunning')}</span>;
  const label =
    c.status === 'interrupted' ? t('logInterrupted')
    : c.status === 'denied' ? t('logDenied')
    : c.exitCode != null ? t('logExit', { code: c.exitCode })
    : t('logFailed');
  const ok = c.status === 'done' && (c.exitCode ?? 0) === 0;
  return <span className={`cmd-status ${ok ? 'ok' : 'bad'}`}>{label}</span>;
}

export function CommandLog({ commands }: { commands: CommandEntry[] }) {
  const { t, lang } = useT();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const { ref, onScroll } = useStickyScroll(commands);
  const toggle = (id: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  return (
    <section className="panel log" aria-labelledby="log-h">
      <header className="panel-head">
        <h2 id="log-h">{t('logTitle')}</h2>
        <span className="count">{commands.length || ''}</span>
      </header>
      <div className="log-scroll scroll mono" ref={ref} onScroll={onScroll} role="log" aria-readonly="true">
        {commands.length === 0 && <p className="empty">{t('logEmpty')}</p>}
        {commands.map((c) => {
          const open = !collapsed.has(c.id);
          const hasOut = !!(c.stdout || c.stderr);
          return (
            <article key={c.id} className={`cmd ${c.status}`}>
              <button className="cmd-head" onClick={() => toggle(c.id)} aria-expanded={open} title={t('logToggle')}>
                <span className="chev" aria-hidden="true">{open ? '▾' : '▸'}</span>
                <span className="prompt" aria-hidden="true">›</span>
                <span className="cmd-text">{c.command}</span>
                <Status c={c} />
                <time className="cmd-time" dateTime={new Date(c.startedAt).toISOString()}>
                  {new Date(c.startedAt).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </time>
              </button>
              {open && (
                <div className="cmd-body">
                  {c.description && <div className="cmd-desc">{c.description}</div>}
                  {c.stdout && <pre className="out" aria-label={t('logStdout')}>{c.stdout}</pre>}
                  {c.stderr && <pre className="err" aria-label={t('logStderr')}>{c.stderr}</pre>}
                  {!hasOut && c.status !== 'running' && <div className="cmd-desc">{t('logNoOutput')}</div>}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
