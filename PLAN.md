# Archangel — plan

Windows Electron client that drives the Claude Code installed on this machine through the
Claude Agent SDK (`@anthropic-ai/claude-agent-sdk` 0.3.358, checked against its `sdk.d.ts`).

## Layout and ownership

| Path | Owner |
|---|---|
| `src/shared/ipc.ts` | **lead only** — the typed contract |
| `src/main/**`, `src/preload/**` | backend agent |
| `src/renderer/**` | frontend agent |
| root configs (`package.json`, `electron.vite.config.ts`, `tsconfig*.json`, `electron-builder.yml`) | lead |

Build: electron-vite (main/preload/renderer), electron-builder → NSIS installer in `release/`.

## Key decisions (verified in SDK types)

- **Which Claude Code**: `pathToClaudeCodeExecutable` = `claude` found on PATH (`where claude`), fallback
  `%USERPROFILE%\.local\bin\claude.exe`. The user's own `~/.claude/settings.json` (login, env, hooks) applies.
- **Session**: one long-lived `query()` per chat in streaming-input mode (prompt = async queue), so follow-up
  prompts, `interrupt()` (Stop), `setPermissionMode()`, `setModel()` and the usage call all work on it.
  `includePartialMessages: true` for token streaming. "New chat" closes it.
- **Permissions**: `canUseTool` → `permission_request` event → renderer Allow/Deny → `respondPermission`.
- **Command log**: `Bash` tool uses. Input from `tool_use`; stdout/stderr from the `PostToolUse` hook's
  `tool_response` (`BashOutput {stdout, stderr, interrupted}`); failures from `PostToolUseFailure`.
  BashOutput has no exit code: success → `0`, failure → parsed `Exit code N` from the error text, else `null`.
- **Changed files**: `PreToolUse` hook on `Edit|Write|MultiEdit|NotebookEdit` snapshots the file's content the
  first time it is touched this session; `PostToolUse` re-reads it. Diff = first snapshot vs now (`diff` package).
  Files changed by Bash commands are not tracked (noted limit).
- **Usage**: only SDK-reported data. Primary `query.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({skipBehaviors:true})`
  → `rate_limits.five_hour / seven_day {utilization 0-100, resets_at ISO}`; plus `rate_limit_event`
  messages (`rateLimitType`, `utilization`, `resetsAt` unix s). Missing → `available:false` → UI shows "unavailable".
- **Settings**: JSON file in `app.getPath('userData')/settings.json`, owned by main.
- **Notifications**: main shows Electron `Notification` per enabled category and sends an `alert` event;
  renderer plays the chosen sound (3 built-in sounds synthesized with WebAudio, or a custom mp3/wav read via IPC).

## Verification

Run the app, send a real prompt that runs a command and edits a file, check log + diff, switch language,
change every setting, restart, check persistence, build installer, launch installed app.
