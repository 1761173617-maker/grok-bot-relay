import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { collectSendAttachments } from './ask.js'
import { listJobsForBot, showJob } from './inbox.js'

const objectSchema = { type: 'object', additionalProperties: true }
const MAX_INLINE_PREVIEW_BYTES = 4 * 1024 * 1024
const MAX_MCP_UPLOAD_BYTES = 10 * 1024 * 1024

export function registerMoreTools(ctx, {
  loadAuth,
  getAuthStatus,
  listBots,
  resolveBot,
  enqueue,
  listSessionMessages,
  readAttachmentBytes,
  uploadAttachmentBuffer,
  uploadLocalFile,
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
        avatarShape: bot.avatarShape || '',
        avatarColor: bot.avatarColor || '',
        memberAgentIds: bot.memberAgentIds || [],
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
      files: { type: 'array', items: { type: 'string' }, description: '可选。附带的本机图片或文件路径列表' },
      attachments: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            path: { type: 'string', required: true, description: '云端附件路径' },
            name: { type: 'string', description: '附件文件名' },
          },
          additionalProperties: true,
        },
        description: '可选。已上传到云端的附件列表',
      },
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
      const attachments = await collectSendAttachments(session, bot, args, uploadLocalFile)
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
      return await enqueue(session, bot, prompt, args.timeoutSec || 180, (text) => text.includes(id), undefined, undefined, { attachments })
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
        avatarShape: bot.avatarShape || '',
        avatarColor: bot.avatarColor || '',
        memberAgentIds: bot.memberAgentIds || [],
        messages,
        activeWaits: listJobsForBot(bot.id).map(showJob),
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'grok_bot_attachment_download',
    description: '先加载技能 grok-bot。下载或预览 Bot 会话中的云端图片或文件附件。可指定 saveTo 保存到本机路径，或传 inlineBase64=true 在面板内预览。',
    parameters: {
      bot: { type: 'string', required: true, description: 'Bot 或团队房间的名字或 id' },
      path: { type: 'string', required: true, description: '消息中返回的云端附件路径（/home/box/agent-data/...）' },
      saveTo: { type: 'string', description: '可选。保存到的本机文件或目录路径' },
      inlineBase64: { type: 'boolean', description: '设为 true 返回 dataUrl 预览（上限 4 MiB），不落盘' },
    },
    annotations: { title: '下载或预览 Grok Bot 附件', readOnlyHint: true },
    timeoutMs: 60000,
    output: { schema: objectSchema, render: renderJson },
    async execute(args) {
      if (typeof readAttachmentBytes !== 'function') throw new Error('未提供附件读取器。')
      const session = loadAuth()
      const bot = resolveBot(await listBots(session), args.bot)
      const res = await readAttachmentBytes(session, { agentId: bot.id, path: args.path })
      const fileName = basename(res.path) || 'attachment'
      if (args.inlineBase64 === true) {
        if (res.buffer.length > MAX_INLINE_PREVIEW_BYTES) {
          throw new Error(`文件过大（${(res.buffer.length / 1024 / 1024).toFixed(1)} MiB），请通过 saveTo 保存或 Web UI 下载。`)
        }
        return {
          path: res.path,
          fileName,
          mime: res.mime,
          size: res.buffer.length,
          dataUrl: `data:${res.mime};base64,${res.buffer.toString('base64')}`,
        }
      }
      let target = String(args.saveTo || '').trim()
      if (!target) {
        const dir = join(tmpdir(), 'grok-bot-downloads')
        mkdirSync(dir, { recursive: true })
        target = join(dir, fileName)
      } else if (existsSync(target) && statSync(target).isDirectory()) {
        target = join(target, fileName)
      } else {
        mkdirSync(dirname(target), { recursive: true })
      }
      writeFileSync(target, res.buffer)
      return {
        path: res.path,
        fileName,
        mime: res.mime,
        size: res.buffer.length,
        savedPath: target,
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'grok_bot_attachment_upload',
    description: '供前端面板或配合 grok_bot_ask 上传本地文件或图片到云端 Bot，返回可用于 attachments 的路径。',
    parameters: {
      bot: { type: 'string', required: true, description: 'Bot 或团队房间的名字或 id' },
      fileName: { type: 'string', required: true, description: '文件名（含扩展名）' },
      dataBase64: { type: 'string', description: '文件内容 base64（上限 10 MiB）' },
      filePath: { type: 'string', description: '本机文件路径（与 dataBase64 二选一）' },
    },
    annotations: { title: '上传附件到 Grok Bot', readOnlyHint: false },
    ...(appOnlyMeta ? { meta: appOnlyMeta } : {}),
    timeoutMs: 120000,
    output: { schema: objectSchema, render: renderJson },
    async execute(args) {
      const session = loadAuth()
      const bot = resolveBot(await listBots(session), args.bot)
      if (args.filePath && typeof uploadLocalFile === 'function') {
        return await uploadLocalFile(session, { agentId: bot.id, filePath: String(args.filePath) })
      }
      if (typeof uploadAttachmentBuffer !== 'function') throw new Error('未提供附件上传器。')
      const rawB64 = String(args.dataBase64 || '').replace(/^data:[^;]+;base64,/, '').trim()
      if (!rawB64) throw new Error('必须提供 dataBase64 或 filePath。')
      const buffer = Buffer.from(rawB64, 'base64')
      if (buffer.length > MAX_MCP_UPLOAD_BYTES) {
        throw new Error('MCP 面板直传上限为 10 MiB，大文件请使用 Web UI 上传。')
      }
      return await uploadAttachmentBuffer(session, {
        agentId: bot.id,
        fileName: String(args.fileName || 'upload.bin'),
        buffer,
      })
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
