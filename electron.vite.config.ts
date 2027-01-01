import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // The SDK is ESM-only; bundle it into the CJS main build instead of require()-ing it.
  main: { build: { externalizeDeps: { exclude: ['@anthropic-ai/claude-agent-sdk', 'diff'] } } },
  preload: {},
  renderer: { plugins: [react()] },
});
