import { useEffect, useRef, useState } from 'react';
import type { PermissionRequest } from '../../../shared/ipc';
import { useT } from '../i18n';

export function PermissionDialog({ queue, onAnswer }: { queue: PermissionRequest[]; onAnswer: (id: string, d: 'allow' | 'deny') => Promise<void> }) {
  const { t } = useT();
  const req = queue[0];
  const [pending, setPending] = useState(false);
  const allowRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setPending(false);
    allowRef.current?.focus();
  }, [req?.id]);
  if (!req) return null;
  const str = (k: string) => (typeof req.input[k] === 'string' ? (req.input[k] as string) : null);
  const command = str('command');
  const file = str('file_path') ?? str('notebook_path') ?? str('path');
  const answer = async (d: 'allow' | 'deny') => {
    setPending(true);
    try { await onAnswer(req.id, d); } catch { setPending(false); }
  };
  return (
    <div className="overlay">
      <div
        className="dialog perm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="perm-h"
        onKeyDown={(e) => e.key === 'Escape' && !pending && void answer('deny')}
      >
        <header className="dialog-head">
          <h2 id="perm-h">{t('permTitle', { tool: req.toolName })}</h2>
          {queue.length > 1 && <span className="count">{t('permQueued', { n: queue.length - 1 })}</span>}
        </header>
        <div className="perm-body">
          {req.title && <p className="perm-title">{req.title}</p>}
          {req.description && <p className="muted">{req.description}</p>}
          {command && (
            <>
              <div className="field-label">{t('permCommand')}</div>
              <pre className="mono perm-cmd">{command}</pre>
            </>
          )}
          {file && (
            <>
              <div className="field-label">{t('permFile')}</div>
              <pre className="mono perm-cmd">{file}</pre>
            </>
          )}
          <details open={!command && !file}>
            <summary>{t('permInput')}</summary>
            <pre className="mono perm-json scroll">{JSON.stringify(req.input, null, 2)}</pre>
          </details>
        </div>
        <footer className="dialog-foot">
          <button className="btn danger" onClick={() => answer('deny')} disabled={pending}>{t('permDeny')}</button>
          <button ref={allowRef} className="btn primary" onClick={() => answer('allow')} disabled={pending}>{t('permAllow')}</button>
        </footer>
      </div>
    </div>
  );
}
