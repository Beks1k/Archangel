import { useState, type ReactNode } from 'react';
import type { AlertKind, BuiltinSound, ModelOption, PermissionMode, Settings } from '../../../shared/ipc';
import { useT, type Key } from '../i18n';
import { playSound } from '../sound';

const NOTIF: [AlertKind, Key][] = [['taskFinished', 'notifTaskFinished'], ['permissionNeeded', 'notifPermission'], ['error', 'notifError']];
const SOUNDS: [BuiltinSound | 'custom', Key][] = [['chime', 'soundChime'], ['harp', 'soundHarp'], ['bell', 'soundBell'], ['custom', 'soundCustom']];
const MODES: [PermissionMode, Key, Key][] = [
  ['default', 'pmDefault', 'pmDefaultHelp'],
  ['acceptEdits', 'pmAcceptEdits', 'pmAcceptEditsHelp'],
  ['plan', 'pmPlan', 'pmPlanHelp'],
  ['bypassPermissions', 'pmBypass', 'pmBypassHelp'],
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="set-section">
      <h2>{title}</h2>
      <div className="set-body">{children}</div>
    </section>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="toggle">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" aria-hidden="true"><span className="knob" /></span>
      <span>{label}</span>
    </label>
  );
}

function Segmented<V extends string>({ name, value, options, onChange, label }: { name: string; value: V; options: [V, string][]; onChange: (v: V) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <label key={v} className={value === v ? 'on' : undefined}>
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />
          <span>{l}</span>
        </label>
      ))}
    </div>
  );
}

export function SettingsTab({
  settings, update, saveError, models, onSetModel, busy,
}: {
  settings: Settings; update: (patch: Partial<Settings>) => void; saveError: string | null;
  /** Reported by the live session; null → free-text field. */
  models: ModelOption[] | null;
  onSetModel: (v: string) => void;
  busy: boolean;
}) {
  const { t } = useT();
  const [soundError, setSoundError] = useState(false);
  const s = settings;
  const setSound = (p: Partial<Settings['sound']>) => update({ sound: { ...s.sound, ...p } });
  const pickSound = async () => {
    const p = await window.archangel.pickSoundFile();
    if (p) { setSoundError(false); setSound({ choice: 'custom', customPath: p }); }
  };
  const preview = async () => setSoundError(!(await playSound(s.sound)));
  const fileName = s.sound.customPath?.split(/[\\/]/).pop();

  return (
    <div className="settings scroll">
      <div className="settings-inner">
        <h1 className="settings-title">{t('settingsTitle')}</h1>
        <p className="muted">{t('settingsSaved')}</p>
        {saveError && <p className="error-text" role="alert">{t('saveFailed', { msg: saveError })}</p>}

        <Section title={t('secLanguage')}>
          <div className="row">
            <span className="row-label">{t('language')}</span>
            <Segmented name="lang" label={t('language')} value={s.language} onChange={(language) => update({ language })} options={[['en', 'English'], ['ru', 'Русский']]} />
          </div>
        </Section>

        <Section title={t('secAppearance')}>
          <div className="row">
            <span className="row-label">{t('theme')}</span>
            <Segmented name="theme" label={t('theme')} value={s.theme} onChange={(theme) => update({ theme })} options={[['dark', t('themeDark')], ['light', t('themeLight')]]} />
          </div>
          <Toggle checked={s.skipIntro} onChange={(skipIntro) => update({ skipIntro })} label={t('skipIntro')} />
        </Section>

        <Section title={t('secNotifications')}>
          {NOTIF.map(([k, l]) => (
            <Toggle key={k} checked={s.notifications[k]} onChange={(v) => update({ notifications: { ...s.notifications, [k]: v } })} label={t(l)} />
          ))}
          <p className="muted small">{t('notifHint')}</p>
        </Section>

        <Section title={t('secSound')}>
          <Toggle checked={s.sound.enabled} onChange={(enabled) => setSound({ enabled })} label={t('soundEnabled')} />
          <div className="row">
            <span className="row-label">{t('soundChoice')}</span>
            <Segmented
              name="sound"
              label={t('soundChoice')}
              value={s.sound.choice}
              onChange={(choice) => (choice === 'custom' && !s.sound.customPath ? void pickSound() : setSound({ choice }))}
              options={SOUNDS.map(([v, l]) => [v, t(l)])}
            />
          </div>
          {s.sound.choice === 'custom' || s.sound.customPath ? (
            <div className="row">
              <span className="row-label">{t('soundCustom')}</span>
              <span className={`${fileName ? 'mono ' : 'muted '}small path`} title={s.sound.customPath ?? undefined}>{fileName ?? t('soundNoFile')}</span>
              <button className="btn ghost" onClick={pickSound}>{t('soundPick')}</button>
            </div>
          ) : null}
          <div className="row">
            <label className="row-label" htmlFor="vol">{t('volume')}</label>
            <input id="vol" type="range" min={0} max={1} step={0.05} value={s.sound.volume} onChange={(e) => setSound({ volume: +e.target.value })} />
            <span className="mono small vol-val">{Math.round(s.sound.volume * 100)}%</span>
            <button className="btn" onClick={preview}>{t('preview')}</button>
          </div>
          {soundError && <p className="error-text" role="alert">{t('soundUnreadable')}</p>}
        </Section>

        <Section title={t('secClaude')}>
          <div className="row">
            <span className="row-label">{t('defaultFolder')}</span>
            <span className={`${s.defaultProjectDir ? 'mono ' : 'muted '}small path`} title={s.defaultProjectDir ?? undefined}>{s.defaultProjectDir ?? t('folderNone')}</span>
            <button className="btn ghost" onClick={async () => { const p = await window.archangel.pickFolder(); if (p) update({ defaultProjectDir: p }); }}>{t('folderChoose')}</button>
            {s.defaultProjectDir && <button className="btn ghost" onClick={() => update({ defaultProjectDir: null })}>{t('clear')}</button>}
          </div>
          <div className="row">
            <label className="row-label" htmlFor="model">{t('model')}</label>
            {models && models.length ? (
              <select id="model" className="text-input" value={s.model} disabled={busy} title={busy ? t('modelBusy') : undefined} onChange={(e) => onSetModel(e.target.value)}>
                {!models.some((m) => m.value === '') && <option value="">{t('modelDefault')}</option>}
                {models.map((m) => <option key={m.value || 'default'} value={m.value}>{m.displayName}{m.description ? ` — ${m.description}` : ''}</option>)}
                {s.model && !models.some((m) => m.value === s.model) && <option value={s.model}>{t('modelCustom', { id: s.model })}</option>}
              </select>
            ) : (
              <>
                <input id="model" className="text-input" list="model-list" value={s.model} placeholder={t('modelDefault')} onChange={(e) => update({ model: e.target.value.trim() })} spellCheck={false} />
                <datalist id="model-list">
                  <option value="opus" />
                  <option value="sonnet" />
                  <option value="haiku" />
                </datalist>
              </>
            )}
          </div>
          <p className="muted small">{t('modelHint')}</p>
          <fieldset className="modes">
            <legend className="row-label">{t('permissionMode')}</legend>
            {MODES.map(([m, l, h]) => (
              <label key={m} className={`mode${s.permissionMode === m ? ' on' : ''}${m === 'bypassPermissions' ? ' warn' : ''}`}>
                <input type="radio" name="pm" checked={s.permissionMode === m} onChange={() => update({ permissionMode: m })} />
                <span className="mode-name">{t(l)}</span>
                <span className="mode-help">{t(h)}</span>
              </label>
            ))}
          </fieldset>
        </Section>
      </div>
    </div>
  );
}
