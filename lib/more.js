import { randomUUID } from 'node:crypto'
import { listJobsForBot, showJob } from './inbox.js'

const objectSchema = { type: 'object', additionalProperties: true }

export function registerMoreTools(ctx, {
  loadAuth,
  getAuthStatus,
  listBots,
  resolveBot,
  enqueue,
  listSessionMessages,
  defineTool,
  renderJson,
  uiPanelMeta,
  appOnlyMeta,
  ensureWebUi,
  scanLocalAgents,
  toggleAgentIntegration,
  toggleAllDetectedAgents,
}) {
  ctx.tools.register(defineTool({
    name: 'grok_bot_status',
    description: '先加载技能 grok-bot。检查本机 Grok Bot 登录能不能用、登录来源，并数一下 Bot。动手前先调这个。',
    parameters: {},
    annotations: { title: '检查 Grok Bot 登录状态', readOnlyHint: true },
    output: { schema: objectSchema, render: renderJson },
    async execute() {
      const authStatus = typeof getAuthStatus === 'function' ? getAuthStatus() : { ok: true, source: 'unknown', clientVersion: '' }
      try {
        const bots = await listBots(loadAuth())
        return {
          ok: true,
          authSource: authStatus.source,
          clientVersion: authStatus.clientVersion,
          bots: bots.length,
          teams: bots.filter((bot) => bot.kind === 'team').length,
        }
      } catch (err) {
        return {
          ok: false,
          authSource: authStatus.source,
          clientVersion: authStatus.clientVersion,
          reason: err.message,
        }
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'grok_bot_history',
    description: '先加载技能 grok-bot。读一个 Bot 或团队房间最近的对话，不新发消息。接着往下问之前先看这里。',
    parameters: {
      bot: { type: 'string', required: true, description: 'Bot 或团队房间的名字或 id' },
      limit: { type: 'number', description: '最多取多少条，默认 12，最多 100' },
      afterSeq: { type: 'number', description: '只返回 seq 大于该值的新消息' },
      full: { type: 'boolean', description: '设为 true 返回完整原文不截断；默认 false 截断到 1500 字' },
    },
    annotations: { title: '读取 Grok Bot 会话历史', readOnlyHint: true },
    ...(uiPanelMeta ? { meta: uiPanelMeta } : {}),
    output: { schema: objectSchema, render: renderJson },
    async execute(args) {
      const session = loadAuth()
      const bot = resolveBot(await listBots(session), args.bot)
      const limit = Math.min(Math.max(Number(args.limit) || 12, 1), 100)
      const maxChars = args.full === true ? 0 : 1500
      const messages = await listSessionMessages(session, bot.id, {
        limit,
        afterSeq: Number(args.afterSeq) || 0,
        maxChars,
      })
      return {
        id: bot.id,
        shortId: bot.shortId || '',
        name: bot.name,
        kind: bot.kind,
        description: bot.description || '',
        avatarColor: bot.avatarColor || '',
        messages,
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'grok_bot_computer',
    description: '先加载技能 grok-bot。请一个 Bot 在它自己的云端电脑上做事，马上返回 waitId。回复在后台收，不卡住当前进度。用 grok_bot_wait 看。replies 是这一轮全部回复，reply 是带本次标记的那一条。文件仍留在那台电脑上，不会出现在本机。',
    parameters: {
      bot: { type: 'string', required: true, description: 'Bot 或团队房间的名字或 id' },
      task: { type: 'string', required: true, description: '要它在自己电脑上做的事' },
      timeoutSec: { type: 'number', description: '等待秒数，默认 180，最多 180' },
    },
    annotations: { title: '在 Grok Bot 云端电脑执行任务', readOnlyHint: false },
    timeoutMs: 30000,
    output: { schema: objectSchema, render: renderJson },
    async execute(args) {
      const task = String(args.task || '').trim()
      if (!task) throw new Error('要写清让 Bot 在它自己的电脑上做什么。')
      const session = loadAuth()
      const bot = resolveBot(await listBots(session), args.bot)
      const id = randomUUID().replace(/-/g, '').slice(0, 8)
      const prompt = `[电脑任务 ${id}]
请只在你自己的云端电脑上做下面这件事。
用户这边的电脑上没有这些文件，不要假设能读到本机路径。
做完后把结果的文字贴进回复。文件留在你自己的电脑上。
如果云端电脑连不上、没有状态，或还在等登录，直接说明。
只回复 JSON：{"id":"${id}","ok":true,"text":"结果文字"}
做不到就回复 {"id":"${id}","ok":false,"reason":"原因"}。
任务：
<<<
${task}
>>>`
      return await enqueue(session, bot, prompt, args.timeoutSec || 180, (text) => text.includes(id))
    },
  }))

  ctx.tools.register(defineTool({
    name: 'grok_bot_panel',
    description: '先加载技能 grok-bot。打开或刷新交互式 Grok Bot 列表与会话面板（支持 MCP Apps 宿主内嵌渲染，或传 startWeb=true 启动本地 Web UI）。',
    parameters: {
      bot: { type: 'string', description: '可选。默认选中并进入的 Bot 名字或 id' },
      startWeb: { type: 'boolean', description: '设为 true 时同时启动或复用本机 Web UI，并返回可访问的 uiUrl' },
      port: { type: 'number', description: '与 startWeb=true 配合，指定本地 Web UI 端口' },
      limit: { type: 'number', description: '默认拉取的会话消息条数，默认 40，最多 100' },
    },
    annotations: { title: '打开 Grok Bot 会话面板', readOnlyHint: true },
    ...(uiPanelMeta ? { meta: uiPanelMeta } : {}),
    output: { schema: objectSchema, render: renderJson },
    async execute(args) {
      const authStatus = typeof getAuthStatus === 'function' ? getAuthStatus() : { ok: true, source: 'unknown', clientVersion: '' }
      let uiUrl = ''
      if (args.startWeb === true && typeof ensureWebUi === 'function') {
        const info = await ensureWebUi({ port: args.port })
        uiUrl = info?.url || ''
      }
      try {
        const session = loadAuth()
        const bots = await listBots(session)
        const selectedBot = args.bot ? resolveBot(bots, args.bot) : (bots[0] || null)
        const limit = Math.min(Math.max(Number(args.limit) || 40, 1), 100)
        const messages = selectedBot
          ? await listSessionMessages(session, selectedBot.id, { limit, maxChars: 0 })
          : []
        const activeWaits = selectedBot ? listJobsForBot(selectedBot.id).map(showJob) : []
        const finalUrl = uiUrl && selectedBot && args.bot
          ? `${uiUrl}/?bot=${encodeURIComponent(selectedBot.id)}`
          : uiUrl
        return {
          ok: true,
          authSource: authStatus.source,
          bots,
          selectedBot,
          explicitSelection: Boolean(args.bot),
          messages,
          activeWaits,
          ...(finalUrl ? { uiUrl: finalUrl } : {}),
        }
      } catch (err) {
        return {
          ok: false,
          authSource: authStatus.source,
          reason: err.message,
          bots: [],
          selectedBot: null,
          messages: [],
          activeWaits: [],
          ...(uiUrl ? { uiUrl } : {}),
        }
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'grok_bot_session_messages',
    description: '供前端会话面板读取指定 Grok Bot 的完整消息记录与进行中的等待任务。',
    parameters: {
      bot: { type: 'string', required: true, description: 'Bot 或团队房间的名字或 id' },
      limit: { type: 'number', description: '最多取多少条，默认 50，最多 100' },
      afterSeq: { type: 'number', description: '只返回 seq 大于该值的新消息' },
    },
    annotations: { title: '读取完整会话消息（面板专用）', readOnlyHint: true },
    ...(appOnlyMeta ? { meta: appOnlyMeta } : {}),
    output: { schema: objectSchema, render: renderJson },
    async execute(args) {
      const session = loadAuth()
      const bot = resolveBot(await listBots(session), args.bot)
      const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 100)
      const messages = await listSessionMessages(session, bot.id, {
        limit,
        afterSeq: Number(args.afterSeq) || 0,
        maxChars: 0,
      })
      return {
        id: bot.id,
        shortId: bot.shortId || '',
        name: bot.name,
        kind: bot.kind,
        description: bot.description || '',
        avatarColor: bot.avatarColor || '',
        messages,
        activeWaits: listJobsForBot(bot.id).map(showJob),
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'grok_bot_agents_scan',
    description: '先加载技能 grok-bot。扫描本机已安装的各类 Agent 工具（Claude Code、DSH、Codex、ZCode、T3 Code、Cursor、OpenCode、Antigravity 等），返回它们是否支持接入 Grok Bot、当前接入状态与前端能力。',
    parameters: {},
    annotations: { title: '扫描本机 Agent 工具', readOnlyHint: true },
    ...(uiPanelMeta ? { meta: uiPanelMeta } : {}),
    output: { schema: objectSchema, render: renderJson },
    async execute() {
      if (typeof scanLocalAgents !== 'function') throw new Error('未提供 Agent 扫描器。')
      return scanLocalAgents()
    },
  }))

  ctx.tools.register(defineTool({
    name: 'grok_bot_agent_toggle',
    description: '供前端管理面板一键开关指定本机 Agent 工具（或 all）对 Grok Bot 的接入。',
    parameters: {
      agent: { type: 'string', required: true, description: 'Agent id（如 claude、codex、zcode、dsh、t3code、cursor、opencode、antigravity 等）或 all' },
      enabled: { type: 'boolean', required: true, description: 'true 为接入，false 为断开' },
      dryRun: { type: 'boolean', description: '设为 true 仅预览变更步骤，不实际写配置' },
    },
    annotations: { title: '开关本机 Agent 接入（面板专用）', readOnlyHint: false },
    ...(appOnlyMeta ? { meta: appOnlyMeta } : {}),
    output: { schema: objectSchema, render: renderJson },
    async execute(args) {
      const target = String(args.agent || '').trim()
      if (!target) throw new Error('必须指定 agent id 或 all。')
      if (typeof args.enabled !== 'boolean') throw new Error('enabled 必须为布尔值。')
      const dryRun = args.dryRun === true
      if (target.toLowerCase() === 'all') {
        if (typeof toggleAllDetectedAgents !== 'function') throw new Error('未提供批量接入切换器。')
        return toggleAllDetectedAgents(args.enabled, { dryRun })
      }
      if (typeof toggleAgentIntegration !== 'function') throw new Error('未提供接入切换器。')
      return toggleAgentIntegration(target, args.enabled, { dryRun })
    },
  }))
}
