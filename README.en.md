<p align="center">
  <img src="docs/logo.png" width="168" alt="Grok Bot Relay">
</p>

<h1 align="center">Grok Bot Relay</h1>

<p align="center">
  <sub>Formerly <code>dsh-tool-grok-bot</code> / Connect Grok Bot</sub><br>
  Connect <strong>DeepSeek Harness, Claude Code, Codex, ZCode, T3 Code, Cursor, OpenCode, Antigravity, Gemini CLI, Windsurf, Kiro, Claude Desktop</strong>, and any MCP or CLI agent directly to your Grok Bots.<br>
  Features a refined monochrome workbench (light/dark themes, Bot list & sessions, cloud memory) and a built-in <strong>Local Agent Integration Manager</strong> (auto-detect installed agents, grouped status view, one-click toggle with automatic backups).
</p>

<p align="center">
  <a href="README.md">中文</a>
  ·
  <a href="skills/grok-bot/SKILL.md">Agent Skill</a>
  ·
  <a href="docs/model-selection.md">Model Selection Notes</a>
  ·
  <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness 0.2.1</a>
  ·
  <a href="https://x.com/Lniosytest">Author on X</a>
</p>

<p align="center">
  <img src="docs/preview-chat.png" width="100%" alt="Grok Bot Relay Session Workbench (official SVG avatars, team collage, image & file attachments)">
</p>

<table align="center">
  <tr>
    <td align="center" width="50%">
      <img src="docs/preview-agents.png" width="100%" alt="Local Agent Integration Manager"><br>
      <sub><b>Local Agent Integration Manager</b> (auto-detection, grouped switches & config backups)</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/preview-dark.png" width="100%" alt="Dark Mode Session Workbench"><br>
      <sub><b>Adaptive Dark Theme</b> (dark-mode gradient avatars & high-contrast monochrome layout)</sub>
    </td>
  </tr>
</table>

## Supported Agents (14)

| Host / Agent | Integration | Frontend Bot List & Session UI | Toggle Mode |
|---|---|---|---|
| **DeepSeek Harness (DSH)** | Native plugin (`install.sh` / `dsh plugin` / `grok-bot enable dsh`) | Left sidebar "Grok Bot Relay" workbench (unified embedded UI) + `/grok-bot/ui` + Settings | Auto toggle |
| **Claude Code** | Native plugin (`.claude-plugin/`) or `grok-bot enable claude` | Embedded MCP Apps in Desktop/VS Code; Web UI / TUI in CLI | Auto toggle |
| **Codex** | Native plugin (`.codex-plugin/`) or `grok-bot enable codex` | MCP Apps / Web UI / TUI | Auto toggle |
| **ZCode** | Native marketplace (`.zcode-plugin/plugin.json`) + `grok-bot enable zcode` | Native "Grok Bot Relay" side panel (`ui://grok-bot/panel.html`, with Agent Manager) | Auto toggle |
| **T3 Code** | Aggregates installed providers (Claude / Codex / Cursor / OpenCode / Antigravity) | Native MCP Apps + right-pane Preview workbench | Auto toggle |
| **Cursor** | Native plugin (`.cursor-plugin/plugin.json`) or `grok-bot enable cursor` | MCP tools + Web UI / TUI | Auto toggle |
| **OpenCode** | `~/.config/opencode/opencode.json` (`grok-bot enable opencode`) | MCP tools + Web UI / TUI | Auto toggle |
| **Antigravity** | `~/.gemini/antigravity` & `~/.t3/userdata/providers/antigravity` | MCP tools + T3 Code / Web UI | Auto toggle |
| **Gemini CLI** | `~/.gemini/settings.json` (`grok-bot enable gemini`) | MCP tools + Web UI / TUI | Auto toggle |
| **Windsurf** | `~/.codeium/windsurf/mcp_config.json` | MCP tools + Web UI / TUI | Auto toggle |
| **Kiro** | `~/.kiro/settings/mcp.json` | MCP tools + Web UI / TUI | Auto toggle |
| **Claude Desktop** | `claude_desktop_config.json` | Native MCP Apps embedded UI | Auto toggle |
| **Zed** | `~/.config/zed/settings.json` (JSONC comments preserved; manual snippet) | MCP Context Server + Web UI / TUI | Manual |
| **Aider** | CLI coding agent without MCP | Pair with `grok-bot ask` / `grok-bot ui` | Unsupported |

## Local Agent Integration Manager

Detect installed agents on your machine, check Grok Bot support & frontend capabilities, and toggle connections on or off (always creating timestamped backups and preserving existing MCP servers):

```bash
# Open the Agent Integration Manager directly in the 127.0.0.1 Web UI
node bin/grok-bot.js manage

# Scan all local agent tools in the terminal
node bin/grok-bot.js agents

# Enable or disable one or all detected agents (supports --dry-run)
node bin/grok-bot.js enable all --dry-run
node bin/grok-bot.js enable claude
node bin/grok-bot.js disable cursor
```

Inside **DeepSeek Harness**, **ZCode**, and the **Web UI (`grok-bot ui`)**, the top navigation bar switches between **Sessions** and **Agent Manager**, featuring official 27-shape Grok Bot character avatars, system/light/dark theme switching, image lightbox & media playback, drag/paste file uploads, keyboard navigation, grouped agent status, and confirmation dialogs for batch operations.

## Quick Start (CLI & Session UI)

Zero runtime npm dependencies:

```bash
# Launch the local 127.0.0.1 Web Workbench (Bot Sessions + Agent Manager)
node bin/grok-bot.js ui

# Launch the interactive Terminal UI
node bin/grok-bot.js tui

# Direct CLI commands
node bin/grok-bot.js status
node bin/grok-bot.js list
node bin/grok-bot.js history <bot-name-or-id> --limit 20
node bin/grok-bot.js ask <bot-name-or-id> "Hello" --wait
```

## Tools (18)

- `grok_bot_status` — Verify local Grok Bot auth, auth source, and bot/team counts.
- `grok_bot_list` — List cloud bots and team rooms with description and timestamps.
- `grok_bot_panel` — Open or refresh the interactive Bot List & Session UI (`startWeb: true` starts a local `127.0.0.1` web UI for CLI hosts).
- `grok_bot_history` — Read recent messages (including images and file attachments) from a bot or team room without sending a new message.
- `grok_bot_session_messages` — App-only helper for full session transcripts, media, and active waits.
- `grok_bot_agents_scan` — Scan local agent tools, support levels, and current connection states.
- `grok_bot_agent_toggle` — App-only toggle to enable or disable Grok Bot integration for an agent (or `all`).
- `grok_bot_ask` — Send a message and/or local `files` / `attachments` to a bot or team room (`waitId` by default, or `wait: true` to block until settled).
- `grok_bot_ask_team` — Send one prompt to up to 8 bots concurrently.
- `grok_bot_wait` — Poll background waits or list recent waits.
- `grok_bot_computer` — Ask a bot to run a task on its own cloud computer (optionally with `files` / `attachments`).
- `grok_bot_attachment_download` — Download or preview cloud images/files from a bot conversation (`saveTo` local path or `inlineBase64`).
- `grok_bot_attachment_upload` — App-only helper to upload local files/images to a bot.
- `grok_bot_memory_recall` / `grok_bot_memory_list` / `grok_bot_memory_write` / `grok_bot_memory_forget` — Manage cloud memory.
- `grok_bot_jailbreak` — Guided profile-instruction setup and SELFTEST after asking scope.

## Authentication & Security

- Auth resolves from `GROK_BOT_ACCESS_TOKEN` + `GROK_BOT_MACHINE_ID`, the local Grok Bot desktop app session, or session files (`$GROK_BOT_SESSION`, `~/.dsh/grok-bot.json`, `~/.grok-bot/session.json`, `~/.config/grok-bot/session.json`). See [examples/grok-bot.json.example](examples/grok-bot.json.example).
- Local Web UI and HTTP MCP bind strictly to `127.0.0.1`, enforce local `Origin` checks on `POST`, restrict `/api/rpc` to the registered tool whitelist, and never expose raw tokens to frontend views.

## Follow

Follow Tiancai Li ([@Lniosytest](https://x.com/Lniosytest)) on X for plugin updates, AI tools, Grok Bot and agent workflows, and open-source projects.
Site: [litiancai.vercel.app](https://litiancai.vercel.app).

## License

[MIT](LICENSE)
