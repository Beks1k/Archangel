<p align="center">
  <img src="showcase/assets/icon.png" width="112" alt="Archangel emblem">
</p>

<h1 align="center">Archangel</h1>

<p align="center">A Windows desktop app for the Claude Code you already have installed.<br>
See what Claude is doing, what it changed, and how much of your limit is left.</p>

<p align="center">
  <a href="https://github.com/Beks1k/Archangel/releases/latest"><b>Download the latest installer</b></a>
  ·
  <a href="https://beks1k.github.io/Archangel/">Showcase site</a>
</p>

![Archangel main window: usage limits, chat, command log and changed files](showcase/assets/main-night.png)

Archangel drives the real Claude Code on your machine through the
[Claude Agent SDK](https://docs.claude.com/en/api/agent-sdk/overview). It doesn't reimplement
Claude Code, and it uses your existing login, settings, hooks, skills and plugins.

## What you get

- **Chat with streaming replies.** Pick a project folder, type a prompt, watch the answer arrive. Stop any turn.
- **Live status.** While Claude works, a line above the input says what it is doing and for how long:
  waiting, thinking, writing a file (with its growing size) or responding.
- **Allow or deny.** When Claude wants to run a command or edit a file, a dialog shows exactly what it will do.
- **Command log.** Every shell command (Bash or PowerShell) with its input, output, errors and exit code.
- **Changed files.** Files Claude edited this session, with `+/-` counts. Click one to see its diff.
- **Usage limits.** 5-hour and weekly usage with reset times, exactly as Claude Code reports them.
  If Claude Code reports nothing (for example with an API key), it says "unavailable". It never estimates.
- **Context meter.** How full the context window is, with a breakdown by category.
- **Sessions per folder.** Reopen any past conversation, including ones started in the terminal.
  On launch, Archangel reopens your last conversation with its full history, even across compactions.
- **Models.** Switch models mid-conversation from the list your Claude Code offers.
- **Slash commands.** Type `/` for every command your Claude Code accepts, including skills and plugin commands.
- **Notifications and sounds.** Separate toggles for task finished, permission needed and error.
  Three built-in sounds or your own mp3/wav, with volume and preview.
- **English and Russian.** The whole interface switches instantly.
- **Night and Dawn themes.** Resizable panels. Every setting persists across restarts.

| | |
|---|---|
| ![Diff view](showcase/assets/diff.png) | ![Permission dialog](showcase/assets/perm.png) |
| ![Slash commands](showcase/assets/slash.png) | ![Dawn theme](showcase/assets/main-dawn.png) |

## Requirements

- Windows 10 or 11.
- [Claude Code](https://docs.claude.com/en/docs/claude-code/overview) installed and signed in.
  Check that `claude -p "say hi"` works in a terminal first.

Archangel finds `claude` on your `PATH`, or at `%USERPROFILE%\.local\bin\claude.exe`.

## Install

Download `Archangel-Setup-<version>.exe` from the
[latest release](https://github.com/Beks1k/Archangel/releases/latest) and run it.
The installer isn't code-signed, so Windows SmartScreen may warn you: choose **More info → Run anyway**.

## Build from source

```powershell
npm ci
npm run dev        # run with hot reload
npm run typecheck
npm run dist       # build the installer into release\
```

## Known limits

- Files changed by shell commands are not listed under changed files; only edits made with Claude's file tools are.
- Interactive Claude Code commands such as `/plugin` aren't available through the SDK.
  Manage plugins with `claude` in a terminal; their commands then appear in the `/` list.
- The context meter's total can be off before the first reply, until Claude Code fixes the model.

## Releases

Every push to `main` runs [`.github/workflows/release.yml`](.github/workflows/release.yml):
it type-checks, builds the NSIS installer on a Windows runner and publishes it as a new GitHub release
tagged `v<version>-build.<run number>`.

## Project layout

| Path | What it is |
|---|---|
| `src/shared/ipc.ts` | The typed contract between the Electron main process and the UI |
| `src/main/` | Electron main: Claude Code session, command and file tracking, usage, settings, notifications |
| `src/preload/` | Exposes the contract to the UI as `window.archangel` |
| `src/renderer/` | React UI: intro, chat, panels, settings, EN/RU strings |
| `showcase/` | The showcase website, published to GitHub Pages by `.github/workflows/pages.yml` |

## Disclaimer

Archangel is an independent open-source project. It isn't made or endorsed by Anthropic.
Claude and Claude Code are products of Anthropic.
