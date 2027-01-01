import { useEffect, useRef, useState } from 'react';
import type { ChangedFile, FileDiff } from '../../../shared/ipc';
import { useT, type Key } from '../i18n';
import { WingSilhouette } from './Emblem';

const KIND: Record<ChangedFile['kind'], Key> = { created: 'kindCreated', modified: 'kindModified', deleted: 'kindDeleted' };

export function FilesPanel({ files, selected, onOpen }: { files: ChangedFile[]; selected: string | null; onOpen: (path: string) => void }) {
  const { t } = useT();
  const sorted = [...files].sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <section className="panel files" aria-labelledby="files-h">
      <WingSilhouette className="panel-wing right" mirrored />
      <header className="panel-head">
        <h2 id="files-h">{t('filesTitle')}</h2>
        <span className="count">{files.length || ''}</span>
      </header>
      <div className="panel-body scroll">
        {files.length === 0 ? (
          <p className="empty">{t('filesEmpty')}</p>
        ) : (
          <ul className="file-list">
            {sorted.map((f) => {
              const slash = Math.max(f.relPath.lastIndexOf('/'), f.relPath.lastIndexOf('\\'));
              return (
                <li key={f.path}>
                  <button className={`file${selected === f.path ? ' selected' : ''}`} onClick={() => onOpen(f.path)} title={f.path}>
                    <span className="file-name">
                      <span className="base">{f.relPath.slice(slash + 1)}</span>
                      {slash > 0 && <span className="dir">{f.relPath.slice(0, slash)}</span>}
                    </span>
                    <span className="file-meta">
                      <span className={`kind ${f.kind}`}>{t(KIND[f.kind])}</span>
                      <span className="add" aria-label={t('additions', { n: f.additions })}>+{f.additions}</span>
                      <span className="del" aria-label={t('deletions', { n: f.deletions })}>−{f.deletions}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="muted small note">{t('filesNote')}</p>
      </div>
    </section>
  );
}

type Row = { cls: string; a: number | null; b: number | null; text: string };

/** Unified diff text → rows with old/new line numbers. Skips the file header lines. */
export function parseUnified(unified: string): Row[] {
  const rows: Row[] = [];
  let a = 0, b = 0, inHunk = false;
  for (const line of unified.replace(/\r\n/g, '\n').split('\n')) {
    const h = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (h) {
      a = +h[1]; b = +h[2]; inHunk = true;
      rows.push({ cls: 'hunk', a: null, b: null, text: line });
    } else if (!inHunk) {
      continue; // Index:, ====, ---, +++ headers
    } else if (line.startsWith('+')) rows.push({ cls: 'add', a: null, b: b++, text: line.slice(1) });
    else if (line.startsWith('-')) rows.push({ cls: 'del', a: a++, b: null, text: line.slice(1) });
    else if (line.startsWith('\\')) rows.push({ cls: 'note', a: null, b: null, text: line });
    else if (line.startsWith(' ')) rows.push({ cls: 'ctx', a: a++, b: b++, text: line.slice(1) });
  }
  return rows;
}

export function DiffView({ path, file, onClose }: { path: string; file: ChangedFile | undefined; onClose: () => void }) {
  const { t } = useT();
  const [diff, setDiff] = useState<FileDiff | null | 'loading'>('loading');
  const closeRef = useRef<HTMLButtonElement>(null);
  const updatedAt = file?.updatedAt;
  useEffect(() => {
    let live = true;
    setDiff((d) => (d === 'loading' || !d || d.path !== path ? 'loading' : d));
    window.archangel.getFileDiff(path).then((d) => live && setDiff(d), () => live && setDiff(null));
    return () => { live = false; };
  }, [path, updatedAt]);
  useEffect(() => {
    closeRef.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const rows = diff && diff !== 'loading' ? parseUnified(diff.unified) : [];
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog diff-dialog" role="dialog" aria-modal="true" aria-labelledby="diff-h">
        <header className="dialog-head">
          <div>
            <h2 id="diff-h">{t('diffTitle')}: <span className="mono">{file?.relPath ?? path}</span></h2>
            {file && (
              <div className="file-meta">
                <span className={`kind ${file.kind}`}>{t(KIND[file.kind])}</span>
                <span className="add">+{file.additions}</span>
                <span className="del">−{file.deletions}</span>
              </div>
            )}
          </div>
          <button ref={closeRef} className="btn ghost" onClick={onClose}>{t('diffClose')}</button>
        </header>
        <div className="diff-body scroll mono">
          {diff === 'loading' ? <p className="empty">{t('diffLoading')}</p>
            : !diff ? <p className="empty">{t('diffMissing')}</p>
            : rows.length === 0 ? <p className="empty">{t('diffNoChanges')}</p>
            : (
              <table className="diff">
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className={r.cls}>
                      {r.cls === 'hunk' || r.cls === 'note' ? (
                        <td colSpan={4} className="hunk-text">{r.text}</td>
                      ) : (
                        <>
                          <td className="ln">{r.a ?? ''}</td>
                          <td className="ln">{r.b ?? ''}</td>
                          <td className="sign" aria-hidden="true">{r.cls === 'add' ? '+' : r.cls === 'del' ? '−' : ''}</td>
                          <td className="code">{r.text || ' '}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
        </div>
      </div>
    </div>
  );
}
