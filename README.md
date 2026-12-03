<p align="center">
  <img src="docs/logo.png" width="168" alt="Grok Bot 中继（Grok Bot Relay）">
</p>

<h1 align="center">Grok Bot 中继（Grok Bot Relay）</h1>

<p align="center">
  <sub>原名：接通 Grok Bot / <code>dsh-tool-grok-bot</code></sub><br>
  让 <strong>DeepSeek Harness、Claude Code、Codex、ZCode、T3 Code、Cursor、OpenCode、Antigravity、Gemini CLI、Windsurf、Kiro、Claude Desktop</strong> 等所有 Agent 工具直接接入 Grok Bot。<br>
  内置单色极简工作台（浅色/深色自适应、Bot 列表与会话、云端记忆管理）与<strong>本机 Agent 接入管理面板</strong>（自动探测工具、分组管理、一键开关并自动备份原配置）。
</p>

<p align="center">
  <a href="README.en.md">English</a>
  ·
  <a href="skills/grok-bot/SKILL.md">Agent Skill</a>
  ·
  <a href="docs/model-selection.md">模型选择记录</a>
  ·
  <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness 0.2.1</a>
  ·
  <a href="https://x.com/Lniosytest">作者 X</a>
</p>

<p align="center">
  <img src="docs/preview-chat.png" width="100%" alt="Grok Bot 中继会话工作台（官方角色头像、团队拼图与图片文件收发）">
</p>

<table align="center">
  <tr>
    <td align="center" width="50%">
      <img src="docs/preview-agents.png" width="100%" alt="本机 Agent 接入管理面板"><br>
      <sub><b>本机 Agent 接入管理面板</b>（自动探测、分组管理、一键开关与配置备份）</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/preview-dark.png" width="100%" alt="深色模式会话工作台"><br>
      <sub><b>深色主题自适应</b>（官方角色暗色渐变头像与极简高对比排版）</sub>
    </td>
  </tr>
</table>

## 支持矩阵（14 类 Agent 工具）

| 宿主 / Agent | 接入方式 | 前端 Bot 列表与会话 | 支持开关 |
|---|---|---|---|
| **DeepSeek Harness (DSH)** | 原生插件（`install.sh` / `dsh plugin` / `grok-bot enable dsh`） | 左侧栏「Grok Bot 中继」工作台（统一嵌入新版 UI）+ `/grok-bot/ui` + 设置页 | 一键开关 |
| **Claude Code** | 原生插件（`.claude-plugin/`）或 `grok-bot enable claude` | Claude Desktop / VS Code 内嵌 MCP Apps；CLI 下 `grok-bot ui` / `tui` | 一键开关 |
| **Codex** | 原生插件（`.codex-plugin/`）或 `grok-bot enable codex` | MCP Apps / Web UI / TUI | 一键开关 |
| **ZCode** | 原生插件市场（`.zcode-plugin/plugin.json`）+ `grok-bot enable zcode` | 右侧栏原生「Grok Bot 中继」面板（`ui://grok-bot/panel.html`，含接入管理） | 一键开关 |
| **T3 Code** | 自动联动已安装的 Claude / Codex / Cursor / OpenCode / Antigravity | 内置 MCP Apps 渲染 + 右侧 Preview 面板 | 一键联动开关 |
| **Cursor** | 原生插件（`.cursor-plugin/plugin.json`）或 `grok-bot enable cursor` | MCP 工具 + Web UI / TUI | 一键开关 |
| **OpenCode** | `~/.config/opencode/opencode.json`（`grok-bot enable opencode`） | MCP 工具 + Web UI / TUI | 一键开关 |
| **Antigravity** | `~/.gemini/antigravity` 与 `~/.t3/userdata/providers/antigravity` | MCP 工具 + T3 Code 内置调用 / Web UI | 一键开关 |
| **Gemini CLI** | `~/.gemini/settings.json`（`grok-bot enable gemini`） | MCP 工具 + Web UI / TUI | 一键开关 |
| **Windsurf** | `~/.codeium/windsurf/mcp_config.json` | MCP 工具 + Web UI / TUI | 一键开关 |
| **Kiro** | `~/.kiro/settings/mcp.json` | MCP 工具 + Web UI / TUI | 一键开关 |
| **Claude Desktop** | `claude_desktop_config.json` | 原生 MCP Apps 内嵌面板 | 一键开关 |
| **Zed** | `~/.config/zed/settings.json`（含 JSONC 注释，提供配置片段） | MCP Context Server + Web UI / TUI | 仅支持手动 |
| **Aider** | 纯 CLI 编码代理不支持 MCP | 终端配合 `grok-bot ask` / `grok-bot ui` | 暂不支持自动 |

## 本机 Agent 接入管理面板

在图形界面或命令行中一键检测本机已安装哪些 Agent 工具、查看支持情况与切换接入状态（每次修改前自动备份原配置文件，不覆盖已有其他 MCP 服务）：

```bash
# 打开独立 Web 管理面板（直接进入「接入管理」视图，仅监听 127.0.0.1）
node bin/grok-bot.js manage

# 在终端查看完整扫描表
node bin/grok-bot.js agents

# 开启 / 关闭单个或全部已检测到工具的接入（支持 --dry-run 预览）
node bin/grok-bot.js enable all --dry-run
node bin/grok-bot.js enable claude
node bin/grok-bot.js disable cursor
```

在 **DeepSeek Harness 左侧「Grok Bot 中继」工作台**、**ZCode 右侧「Grok Bot 中继」面板** 以及 **Web UI（`grok-bot ui`）** 顶部导航栏中，均内置了 **「会话」｜「接入管理」** 切换入口；主界面完整还原 27 种 Grok Bot 官方角色头像，支持浅色/深色主题切换、图片灯箱预览、音视频播放、文件收发与粘贴/拖拽上传、键盘导航、分组开关与批量操作确认。

## 统一 CLI 与会话面板入口

无需任何额外 npm 运行时依赖，仓库自带统一入口 [bin/grok-bot.js](bin/grok-bot.js)：

```bash
# 打开本地 Web 版 Bot 列表与会话工作台（含接入管理，只监听 127.0.0.1）
node bin/grok-bot.js ui

# 打开交互式终端 TUI（列出 Bot 序号，选中即进入聊天）
node bin/grok-bot.js tui

# 直接在命令行读取列表 / 查看会话 / 发消息
node bin/grok-bot.js status
node bin/grok-bot.js list
node bin/grok-bot.js history <bot名称或id> --limit 20
node bin/grok-bot.js ask <bot名称或id> "你好" --wait
```

也可以将本仓库全局链接为命令 `grok-bot`（`npm link` 或 `npm i -g .`）。

## 各工具补充安装方式

- **Claude Code 插件市场**（含 `/grok-bots`、`/grok-chat`、`/grok-ui` 命令与 `grok-bot` subagent）：
  ```bash
  claude plugin marketplace add /path/to/grok-bot-relay
  claude plugin install grok-bot@lniosy-grok-bot
  ```
- **ZCode 侧栏原生面板**：在 ZCode 中打开 **插件市场 → 添加 → 添加插件市场**，粘贴本地仓库路径，然后在 **个人 → lniosy-grok-bot** 安装 `grok-bot`。
- **T3 Code 右侧 Preview 常驻面板**：在 T3 Code 项目脚本里添加命令 `node "/path/to/grok-bot-relay/bin/grok-bot.js" ui --port 3845 --no-open`，`previewUrl` 设为 `http://127.0.0.1:3845/` 并开启 `autoOpenPreview`。

## 工具清单（共 18 个）

| 工具 | 作用 |
|---|---|
| `grok_bot_status` | 检查本机登录状态、登录来源（`local-app` / `session-file` / `env`）并统计 Bot 数量 |
| `grok_bot_list` | 列出云端 Bot 与团队房间（附简介、类型、更新时间），`kind` 为 `team` 的是团队房间 |
| `grok_bot_panel` | 打开交互式 Bot 列表与会话面板（支持 MCP Apps 内嵌与 `startWeb: true` 本地 Web UI） |
| `grok_bot_history` | 读取指定 Bot 或团队房间最近对话（含图片与附件），不新发消息（支持 `full` 与 `afterSeq`） |
| `grok_bot_session_messages` | 供前端面板读取完整消息记录（含媒体附件）与进行中的等待状态（`visibility: ["app"]`） |
| `grok_bot_agents_scan` | 扫描本机已安装的各类 Agent 工具、支持度与当前接入状态 |
| `grok_bot_agent_toggle` | 供前端管理面板一键开启或断开本机 Agent 工具接入（`visibility: ["app"]`） |
| `grok_bot_ask` | 向一个 Bot 或团队房间发消息（支持 `files` 本机路径自动上传或 `attachments`）；默认返回 `waitId`，`wait: true` 同步等回复 |
| `grok_bot_ask_team` | 将同一句话并发分别发给最多 8 个 Bot |
| `grok_bot_wait` | 查看后台等待状态与已收到的回复片段；不传 `waitId` 列出最近等待 |
| `grok_bot_computer` | 让 Bot 在它自己的云端电脑上执行任务并回传文字结果（支持附带 `files` / `attachments`） |
| `grok_bot_attachment_download` | 下载或预览会话中的云端图片/文件附件（可传 `saveTo` 保存到本机或 `inlineBase64` 预览） |
| `grok_bot_attachment_upload` | 上传本地图片/文件到云端 Bot（`visibility: ["app"]`） |
| `grok_bot_memory_recall` | 按一句话回忆相关云端事实 |
| `grok_bot_memory_list` | 导出云端记忆 |
| `grok_bot_memory_write` | 写入云端记忆（`user` 账号共用 / `agent` 仅此 Bot，`profile` / `log`） |
| `grok_bot_memory_forget` | 按原文忘掉一条云端记忆 |
| `grok_bot_jailbreak` | 先问写入范围，再写入实测可用的 profile 指令并做记忆快照与 SELFTEST |

## 登录与安全边界

- **自动读取登录**：优先读环境变量 `GROK_BOT_ACCESS_TOKEN` + `GROK_BOT_MACHINE_ID`，其次自动读取本机已登录的 Grok Bot 客户端凭据，最后按序查找 `$GROK_BOT_SESSION`、`~/.dsh/grok-bot.json`、`~/.grok-bot/session.json`、`~/.config/grok-bot/session.json`（格式见 [examples/grok-bot.json.example](examples/grok-bot.json.example)）。
- **本机 Web / HTTP 服务安全**：`grok-bot ui`、`grok-bot manage` 与 `grok-bot mcp --http` 仅绑定 `127.0.0.1`，所有 `POST` 请求校验本机 `Origin`，并限制工具白名单与请求体大小，绝不将本机访问令牌透传到前端页面。

## 关注作者

在 X 上关注李天才（[@Lniosytest](https://x.com/Lniosytest)）。插件更新和更多 AI 工具会发在那里。
内容还包括 Grok Bot / DeepSeek Harness 的玩法，以及独立开发的开源项目。
个人站：[litiancai.vercel.app](https://litiancai.vercel.app)。

## 许可

[MIT](LICENSE)
