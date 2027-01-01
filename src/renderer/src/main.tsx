import { createRoot } from 'react-dom/client';
import { DEFAULT_SETTINGS } from '../../shared/ipc';
import { App } from './App';
import './styles.css';

async function boot() {
  // Plain-browser dev preview only; inside Electron the preload provides window.archangel.
  if (import.meta.env.DEV && !window.archangel) await import('./devMock');
  const root = createRoot(document.getElementById('root')!);
  if (!window.archangel) {
    root.render(<p style={{ padding: 24 }}>Archangel backend is not available (preload failed to load).</p>);
    return;
  }
  const settings = await window.archangel.getSettings().catch(() => DEFAULT_SETTINGS);
  document.documentElement.dataset.theme = settings.theme;
  document.documentElement.lang = settings.language;
  root.render(<App initial={settings} />);
}

void boot();
