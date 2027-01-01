import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Group, Panel, Separator, useDefaultLayout } from 'react-resizable-panels';
import type { SessionSummary, Settings } from '../../shared/ipc';
import { I18n, makeT } from './i18n';
import { initialState, reducer } from './store';
import { playSound } from './sound';
import { Emblem } from './components/Emblem';
import { Backdrop, Intro } from './components/Intro';
import { UsagePanel } from './components/UsagePanel';
import { Chat } from './components/Chat';
import { CommandLog } from './components/CommandLog';
import { DiffView, FilesPanel } from './components/Files';
import { PermissionDialog } from './components/PermissionDialog';
import { SettingsTab } from './components/SettingsTab';

const PILL = { waiting: 'pillWaiting', thinking: 'pillThinking', writing: 'pillWriting', responding: 'pillResponding' } as const;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function App({ initial }: { initial: Settings }) {
  const [settings, setSettings] = useState(initial);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [tab, setTab] = useState<'main' | 'settings'>('main');
  const [intro, setIntro] = useState(!initial.skipIntro);
  const [s, dispatch] = useReducer(reducer, initialState);
  const [cwd, setCwd] = useState<string | null>(initial.lastProjectDir ?? initial.defaultProjectDir);
  const [diffPath, setDiffPath] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const cwdRef = useRef(cwd);
  cwdRef.current = cwd;
  const logoEmblem = useRef<HTMLSpanElement>(null);
  const logoTitle = useRef<HTMLSpanElement>(null);
  const soundRef = useRef(settings.sound);
  soundRef.current = settings.sound;

  const i18n = useMemo(() => ({ t: makeT(settings.language), lang: settings.language }), [settings.language]);
  const { t } = i18n;

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.lang = settings.language;
  }, [settings.theme, settings.language]);

  const loadSessions = useCallback((dir: string | null) => {
    if (!dir) { setSessions(null); return; }
    window.archangel.listSessions(dir).then(
      (list) => { if (cwdRef.current === dir) setSessions(list); },
      () => setSessions([]),
    );
  }, []);
  useEffect(() => loadSessions(cwd), [cwd, loadSessions]);

  // On launch, reopen the newest session of the last folder so the previous conversation is on screen.
  const booted = useRef(false);
  useEffect(() => {
    const dir = cwdRef.current;
    if (booted.current || !dir) return;
    booted.current = true;
    window.archangel.listSessions(dir)
      .then((list) => window.archangel.openSession({ cwd: dir, resumeId: list[0]?.sessionId ?? null }))
      .catch((e) => dispatch({ type: 'local_error', message: t('openFailed', { msg: msg(e) }) }));
  }, [t]);

  useEffect(
    () =>
      window.archangel.onEvent((e) => {
        dispatch(e);
        if (e.type === 'session') { cwdRef.current = e.cwd; setCwd(e.cwd); loadSessions(e.cwd); }
        if (e.type === 'result') loadSessions(cwdRef.current);
        if (e.type === 'alert' && soundRef.current.enabled) void playSound(soundRef.current);
      }),
    [loadSessions],
  );

  useEffect(() => {
    window.archangel.refreshUsage().catch(() => undefined); // the 'usage' event (or its absence) drives the panel
  }, []);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    if ('defaultProjectDir' in patch && patch.defaultProjectDir) setCwd((c) => c ?? patch.defaultProjectDir!);
    window.archangel.setSettings(patch).then(
      () => setSaveError(null),
      (e) => setSaveError(msg(e)),
    );
  }, []);

  const endIntro = useCallback(() => setIntro(false), []);
  const hasSession = s.session != null || s.items.length > 0;

  const pickFolder = async () => {
    const p = await window.archangel.pickFolder();
    if (!p || p === cwd) return;
    if (hasSession && !window.confirm(t('folderConfirmSwitch'))) return;
    setDiffPath(null);
    setCwd(p);
    await openSession(p, null);
  };

  // Ends the live session (it stays saved and listed) and starts one in dir; resumeId replays history.
  const openSession = async (dir: string, resumeId: string | null) => {
    setDiffPath(null);
    await window.archangel.openSession({ cwd: dir, resumeId }).catch((e) => dispatch({ type: 'local_error', message: t('openFailed', { msg: msg(e) }) }));
  };

  const newChat = async () => {
    if (s.items.length && !window.confirm(t('newChatConfirm'))) return;
    setDiffPath(null);
    await window.archangel.newSession().catch((e) => dispatch({ type: 'local_error', message: msg(e) }));
  };

  const send = async (prompt: string) => {
    if (!cwd) {
      dispatch({ type: 'local_error', message: t('folderRequired') });
      return false;
    }
    try {
      await window.archangel.sendPrompt({ prompt, cwd });
      return true;
    } catch (e) {
      dispatch({ type: 'local_error', message: t('sendFailed', { msg: msg(e) }) });
      return false;
    }
  };

  const changeModel = async (model: string) => {
    try {
      await window.archangel.setModel(model);
      setSettings((prev) => ({ ...prev, model })); // main saved it as settings.model
    } catch (e) {
      dispatch({ type: 'local_error', message: t('modelFailed', { msg: msg(e) }) });
    }
  };

  const answer = async (id: string, d: 'allow' | 'deny') => {
    await window.archangel.respondPermission(id, d);
    dispatch({ type: 'perm_answered', id });
  };

  const h = useDefaultLayout({ id: 'archangel-main-h', storage: localStorage, onlySaveAfterUserInteractions: true });
  const v = useDefaultLayout({ id: 'archangel-center-v', storage: localStorage, onlySaveAfterUserInteractions: true });

  return (
    <I18n.Provider value={i18n}>
      <Backdrop />
      <div className={`app${intro ? ' intro-on' : ''}`}>
        <header className="topbar">
          <nav className="tabs" role="tablist" aria-label="Archangel">
            {(['main', 'settings'] as const).map((k) => (
              <button key={k} role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`pane-${k}`} className="tab" onClick={() => setTab(k)}>
                {t(k === 'main' ? 'tabMain' : 'tabSettings')}
              </button>
            ))}
          </nav>
          <div className="topbar-status">
            <span className={`state-dot ${s.state}`} aria-hidden="true" />
            <span>{t(s.state === 'idle' ? 'stateIdle' : s.activity ? PILL[s.activity.phase] : s.state === 'starting' ? 'stateStarting' : 'stateRunning')}</span>
          </div>
          <div className={"brand" + (s.state !== "idle" ? " active" : "")} aria-label="Archangel">
            <span className="brand-emblem" ref={logoEmblem}><Emblem size={34} /></span>
            <span className="brand-title" ref={logoTitle}>Archangel</span>
          </div>
        </header>

        <div className="tab-stack">
          <main id="pane-main" role="tabpanel" aria-labelledby="tab-main" className={`tab-pane${tab === 'main' ? '' : ' hidden'}`} inert={tab !== 'main'}>
            <Group orientation="horizontal" className="group" defaultLayout={h.defaultLayout} onLayoutChanged={h.onLayoutChanged}>
              <Panel id="left" defaultSize="21" minSize={190} className="panel-wrap">
                <UsagePanel usage={s.usage} session={s.session} state={s.state} onRefresh={() => window.archangel.refreshUsage()} sessions={sessions} onOpenSession={(id) => cwd && void openSession(cwd, id)} />
              </Panel>
              <Separator className="sep v" />
              <Panel id="center" defaultSize="55" minSize={340} className="panel-wrap">
                <Group orientation="vertical" className="group" defaultLayout={v.defaultLayout} onLayoutChanged={v.onLayoutChanged}>
                  <Panel id="chat" defaultSize="64" minSize={180} className="panel-wrap">
                    <Chat activity={s.activity} turnStart={s.turnStart} models={s.models} sessionModel={s.session?.model ?? null} onSetModel={changeModel} context={s.context} slash={s.slash} items={s.items} state={s.state} retry={s.retry} cwd={cwd} onPickFolder={pickFolder} onNewChat={newChat} onSend={send} onStop={() => void window.archangel.stop()} />
                  </Panel>
                  <Separator className="sep h" />
                  <Panel id="log" defaultSize="36" minSize={90} className="panel-wrap">
                    <CommandLog commands={s.commands} />
                  </Panel>
                </Group>
              </Panel>
              <Separator className="sep v" />
              <Panel id="right" defaultSize="24" minSize={190} className="panel-wrap">
                <FilesPanel files={s.files} selected={diffPath} onOpen={setDiffPath} />
              </Panel>
            </Group>
          </main>
          <div id="pane-settings" role="tabpanel" aria-labelledby="tab-settings" className={`tab-pane${tab === 'settings' ? '' : ' hidden'}`} inert={tab !== 'settings'}>
            <SettingsTab settings={settings} update={update} saveError={saveError} models={s.models?.models ?? null} onSetModel={changeModel} busy={s.state !== 'idle'} />
          </div>
        </div>

        {diffPath && <DiffView path={diffPath} file={s.files.find((f) => f.path === diffPath)} onClose={() => setDiffPath(null)} />}
        <PermissionDialog queue={s.permissions} onAnswer={answer} />
      </div>
      {intro && <Intro targetEmblem={logoEmblem} targetTitle={logoTitle} onDone={endIntro} />}
    </I18n.Provider>
  );
}
