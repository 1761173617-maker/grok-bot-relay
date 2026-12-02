---
name: grok-ui
description: 打开交互式 Grok Bot 列表与会话面板（支持 MCP Apps 内嵌与本地 Web UI）
argument-hint: "[可选: 默认进入的Bot名称或id]"
---

先加载 `grok-bot` 技能：
1. 调用 `grok_bot_panel`，若用户通过 `$ARGUMENTS` 指定了 Bot 则传入 `bot`。
2. 若当前宿主是纯终端 CLI（不内嵌渲染 `ui://grok-bot/panel.html`），传 `startWeb: true` 启动本地 Web 会话面板，并把返回的 `uiUrl` 发给用户（同时提示也可运行 `grok-bot tui` 在终端里交互）。
