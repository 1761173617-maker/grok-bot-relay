---
name: grok-bots
description: 列出当前账号下全部云端 Grok Bot 与团队房间，并检查登录状态
---

先加载 `grok-bot` 技能，然后：
1. 调用 `grok_bot_status` 检查本机登录状态与来源。
2. 调用 `grok_bot_list` 列出所有可用的 Grok Bot 与团队房间（区分 `bot` 和 `team`）。
3. 如果用户想在前端图形界面查看列表并进入会话，调用 `grok_bot_panel`（在纯 CLI 环境下传 `startWeb: true` 并提供返回的 `uiUrl`）。
