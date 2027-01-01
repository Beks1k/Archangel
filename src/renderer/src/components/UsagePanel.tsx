import { useEffect, useId, useState } from 'react';
import type { SessionState, SessionSummary, UsageSnapshot, UsageWindow } from '../../../shared/ipc';
import { relative, useT, type Key } from '../i18n';
import type { SessionInfo } from '../store';
import { WingSilhouette } from './Emblem';

function useNow(ms = 30000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const h = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(h);
  }, [ms]);
  return now;
}

function Halo({ pct }: { pct: number | null }) {
  const r = 38, c = 2 * Math.PI * r;
  const v = pct == null ? 0 : Math.max(0, Math.min(100, pct));
  const hot = v >= 80;
  const gid = `halo-${useId().replace(/:/g, '')}`;
  return (
    <svg className={`halo${hot ? ' hot' : ''}`} viewBox="0 0 96 96" width="96" height="96" aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          {hot ? (
            <><stop offset="0" className="rs-h0" /><stop offset="1" className="rs-h1" /></>
          ) : (
            <><stop offset="0" className="rs-0" /><stop offset="0.45" className="rs-1" /><stop offset="1" className="rs-2" /></>
          )}
        </linearGradient>
      </defs>
      <circle cx="48" cy="48" r={r + 6} className="halo-outer" />
      <circle cx="48" cy="48" r={r} className={pct == null ? 'halo-track empty' : 'halo-track'} />
      {pct != null && (
        <circle cx="48" cy="48" r={r} className="halo-fill" stroke={`url(#${gid})`} strokeDasharray={`${(v / 100) * c} ${c}`} transform="rotate(-90 48 48)" />
      )}
    </svg>
  );
}

function WindowMeter({ label, w, unavailable, now }: { label: string; w: UsageWindow | null; unavailable: boolean; now: number }) {
  const { t, lang } = useT();
  const pct = unavailable || !w ? null : w.utilization;
  const reset = unavailable || !w || !w.resetsAt ? null : new Date(w.resetsAt);
  const validReset = reset && !isNaN(reset.getTime()) ? reset : null;
  return (
    <div className="meter" role="group" aria-label={label}>
      <div className="meter-label">{label}</div>
      <div className="meter-ring">
        <Halo pct={pct} />
        <div className="meter-value">
          {pct == null ? (
            <span className="unavail">{t('usageUnavailable')}</span>
          ) : (
            <>
              <span className="pct">{Math.round(pct)}<small>%</small></span>
              <span className="pct-label">{t('usageUsed')}</span>
            </>
          )}
        </div>
      </div>
      <div className="meter-text">
        <div className="meter-reset">
          <span className="meter-reset-h">{t('usageResets')}</span>
          {validReset ? (
            <>
              <time dateTime={validReset.toISOString()}>
                {validReset.toLocaleString(lang, { weekday: 'short', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}
              </time>
              <span className="rel">{relative(t, validReset.getTime(), now)}</span>
            </>
          ) : (
            <span className="unavail">{t('usageUnavailable')}</span>
          )}
        </div>
      </div>
    </div>
  );
}

// Known English reasons from main (src/main/pure.ts, session.ts); anything else is shown raw.
const REASON_KEY: Record<string, Key> = {
  'not a claude.ai subscription': 'reasonNoSub',
  'plan rate limits not reported': 'reasonNoPlanLimits',
  'not reported yet': 'reasonNotYet',
};

const STATE_KEY: Record<SessionState, Key> = { idle: 'stateIdle', starting: 'stateStarting', running: 'stateRunning' };

export function UsagePanel({
  usage, session, state, onRefresh, sessions, onOpenSession,
}: {
  usage: UsageSnapshot | null; session: SessionInfo | null; state: SessionState; onRefresh: () => Promise<unknown>;
  /** null = no folder chosen. */
  sessions: SessionSummary[] | null;
  onOpenSession: (id: string) => void;
}) {
  const { t, lang } = useT();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const unavailable = !usage || !usage.available;
  const refresh = async () => {
    setBusy(true);
    try { await onRefresh(); } finally { setBusy(false); }
  };
  return (
    <section className="panel usage-panel" aria-labelledby="usage-h">
      <WingSilhouette className="panel-wing left" />
      <header className="panel-head">
        <h2 id="usage-h">{t('usageTitle')}</h2>
        <button className="icon-btn" onClick={refresh} disabled={busy} aria-label={t('usageRefresh')} title={t('usageRefresh')}>
          <svg viewBox="0 0 16 16" width="14" height="14" className={busy ? 'spin' : undefined} aria-hidden="true">
            <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </header>
      <div className="panel-body scroll">
        <WindowMeter label={t('usageFiveHour')} w={usage?.fiveHour ?? null} unavailable={unavailable} now={now} />
        <WindowMeter label={t('usageWeekly')} w={usage?.weekly ?? null} unavailable={unavailable} now={now} />
        <p className="usage-meta" aria-live="polite">
          {busy ? t('usageRefreshing') : usage?.updatedAt
            ? <>{t('usageUpdated', { time: new Date(usage.updatedAt).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) })}{usage.source && <>, {t(usage.source === 'usage_api' ? 'usageSourceApi' : 'usageSourceEvent')}</>}</>
            : t('usageNever')}
          {unavailable && usage?.reason && <span className="reason">{REASON_KEY[usage.reason] ? t(REASON_KEY[usage.reason]) : usage.reason}</span>}
        </p>

        <div className="rule" aria-hidden="true"><span /></div>

        <h2 className="sub-h">{t('sessionTitle')}</h2>
        <dl className="kv">
          <dt>{t('sessionState')}</dt>
          <dd><span className={`state-dot ${state}`} aria-hidden="true" />{t(STATE_KEY[state])}</dd>
          {session ? (
            <>
              <dt>{t('sessionModel')}</dt><dd>{session.model}</dd>
              <dt>{t('sessionVersion')}</dt><dd>{session.claudeVersion ?? t('versionUnknown')}</dd>
              <dt>{t('sessionPath')}</dt><dd className="path" title={session.claudePath}>{session.claudePath}</dd>
              <dt>{t('sessionCwd')}</dt><dd className="path" title={session.cwd}>{session.cwd}</dd>
            </>
          ) : null}
        </dl>
        {!session && <p className="muted small">{t('sessionNone')}</p>}

        <div className="rule" aria-hidden="true"><span /></div>

        <h2 className="sub-h" id="sessions-h">{t('sessionsTitle')}</h2>
        {sessions == null ? (
          <p className="muted small">{t('sessionsNoFolder')}</p>
        ) : sessions.length === 0 ? (
          <p className="muted small">{t('sessionsEmpty')}</p>
        ) : (
          <ul className="sessions" aria-labelledby="sessions-h">
            {sessions.map((x) => {
              const live = x.sessionId === session?.sessionId;
              return (
                <li key={x.sessionId}>
                  <button
                    className={`sess${live ? ' live' : ''}`}
                    onClick={() => onOpenSession(x.sessionId)}
                    disabled={state !== 'idle' || live}
                    aria-current={live || undefined}
                    title={state !== 'idle' ? t('sessionsBusy') : t('sessionsOpen', { title: x.title })}
                  >
                    <span className="sess-title">{x.title}</span>
                    <span className="sess-meta">
                      {live && <span className="sess-live">{t('sessionsLive')}</span>}
                      <time dateTime={new Date(x.lastModified).toISOString()}>{relative(t, x.lastModified, now)}</time>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
