---
name: grok-chat
description: 读取指定 Grok Bot 最近会话并向该 Bot 发送消息
argument-hint: "<bot名称或id> [要发送的消息]"
---

先加载 `grok-bot` 技能，针对用户输入 `$ARGUMENTS`：
1. 若参数中包含 Bot 名称/id，先调用 `grok_bot_history` 读取该 Bot 最近消息，确认上下文。
2. 若同时包含要发送的消息，调用 `grok_bot_ask` 发送（默认返回 `waitId` 并在需要结果时用 `grok_bot_wait` 获取，或对单轮简单请求传 `wait: true`）。
3. 若参数为空，先调用 `grok_bot_list` 列出 Bot 列表让用户选择。
