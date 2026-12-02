import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { getAuthStatus, listBots, loadAuth } from './host.js'
import { createToolRegistry, UI_PANEL_MIME, UI_PANEL_URI } from './tools.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

const PANEL_RESOURCE_META = {
  ui: {
    prefersBorder: false,
    permissions: { clipboardWrite: {} },
  },
}

function readPanelHtml() {
  return readFileSync(join(ROOT, 'ui', 'panel.html'), 'utf8').replaceAll('__PANEL_APP_VERSION__', PKG.version)
}

function toJsonSchemaNode(spec) {
  const node = { type: spec.type }
  if (spec.description) node.description = spec.description
  if (spec.type === 'array' && spec.items) {
    node.items = toJsonSchemaNode(spec.items)
  }
  if (spec.type === 'object') {
    if (spec.properties && typeof spec.properties === 'object') {
      const properties = {}
      const required = []
      for (const [key, childSpec] of Object.entries(spec.properties)) {
        properties[key] = toJsonSchemaNode(childSpec)
        if (childSpec?.required === true) required.push(key)
      }
      node.properties = properties
      if (required.length) node.required = required
    }
    if (typeof spec.additionalProperties === 'boolean') {
      node.additionalProperties = spec.additionalProperties
    }
  }
  return node
}

export function jsonSchema(parameters) {
  const properties = {}
  const required = []
  for (const [key, spec] of Object.entries(parameters || {})) {
    properties[key] = toJsonSchemaNode(spec)
    if (spec.required) required.push(key)
  }
  return { type: 'object', properties, required, additionalProperties: false }
}

function toolResult(value, isError) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  return {
    content: [{ type: 'text', text }],
    ...(value && typeof value === 'object' && !Array.isArray(value) ? { structuredContent: value } : {}),
    ...(isError ? { isError: true } : {}),
  }
}

const PROMPTS = [
  {
    name: 'grok-bots',
    description: '列出当前账号可用的 Grok Bot 与团队房间，并检查登录状态',
    arguments: [],
  },
  {
    name: 'grok-chat',
    description: '读取指定 Grok Bot 的最近会话并准备发送消息',
    arguments: [
      { name: 'bot', description: 'Bot 名字或 id', required: true },
      { name: 'message', description: '要发送的消息内容（可选）', required: false },
    ],
  },
  {
    name: 'grok-ui',
    description: '打开交互式 Grok Bot 列表与会话面板',
    arguments: [
      { name: 'bot', description: '默认进入的 Bot 名字或 id（可选）', required: false },
    ],
  },
]

function buildPromptMessages(name, args = {}) {
  if (name === 'grok-bots') {
    return {
      description: '检查 Grok Bot 登录并列出全部 Bot',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: '请先调用 grok_bot_status 检查登录状态，再调用 grok_bot_list 列出所有 Grok Bot 与团队房间。',
          },
        },
      ],
    }
  }
  if (name === 'grok-chat') {
    const bot = String(args.bot || '').trim() || '目标 Bot'
    const msg = String(args.message || '').trim()
    const askLine = msg ? `然后调用 grok_bot_ask 向它发送：「${msg}」。` : '总结最近对话进度并询问我接下来要发什么消息。'
    return {
      description: `查看并与 ${bot} 对话`,
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `请先调用 grok_bot_history 查看「${bot}」最近的对话记录，${askLine}`,
          },
        },
      ],
    }
  }
  if (name === 'grok-ui') {
    const bot = String(args.bot || '').trim()
    return {
      description: '打开 Grok Bot 交互式列表与会话面板',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: bot
              ? `请调用 grok_bot_panel（参数 bot="${bot}"），打开交互式面板；如果当前宿主不内嵌渲染 MCP App，则传 startWeb=true 并把返回的 uiUrl 发给我。`
              : '请调用 grok_bot_panel 打开 Grok Bot 列表与会话面板；如果当前宿主不内嵌渲染 MCP App，则传 startWeb=true 并把返回的 uiUrl 发给我。',
          },
        },
      ],
    }
  }
  const err = new Error(`未知 prompt：${name}`)
  err.code = -32602
  throw err
}

export function createMcpHandler({ ensureWebUi, extraDeps } = {}) {
  const registry = createToolRegistry({ ensureWebUi, ...(extraDeps || {}) })

  async function dispatch(method, params) {
    if (method === 'initialize') {
      const protocolVersion = typeof params?.protocolVersion === 'string' && params.protocolVersion
        ? params.protocolVersion
        : '2025-06-18'
      return {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
          prompts: { listChanged: false },
          experimental: { 'io.modelcontextprotocol/ui': {} },
        },
        serverInfo: { name: 'grok-bot', version: PKG.version },
      }
    }
    if (method === 'ping') return {}
    if (method === 'tools/list') {
      return {
        tools: registry.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: jsonSchema(tool.parameters),
          ...(tool.annotations ? { annotations: tool.annotations } : {}),
          ...(tool.meta ? { _meta: tool.meta } : {}),
        })),
      }
    }
    if (method === 'tools/call') {
      try {
        const value = await registry.callTool(params?.name, params?.arguments)
        return toolResult(value, false)
      } catch (err) {
        return toolResult(err.message || String(err), true)
      }
    }
    if (method === 'resources/list') {
      return {
        resources: [
          {
            uri: UI_PANEL_URI,
            name: 'Grok Bot 会话面板',
            description: '交互式 Grok Bot 列表与会话工作台（MCP Apps UI）。',
            mimeType: UI_PANEL_MIME,
            _meta: PANEL_RESOURCE_META,
          },
          {
            uri: 'grok-bot://status',
            name: 'Grok Bot 登录状态',
            description: '本机 Grok Bot 登录态与来源（不含密钥）。',
            mimeType: 'application/json',
          },
          {
            uri: 'grok-bot://bots',
            name: 'Grok Bot 列表',
            description: '当前账号云端 Bot 与团队房间列表。',
            mimeType: 'application/json',
          },
        ],
      }
    }
    if (method === 'resources/read') {
      const uri = String(params?.uri || '')
      if (uri === UI_PANEL_URI) {
        return {
          contents: [
            {
              uri,
              mimeType: UI_PANEL_MIME,
              text: readPanelHtml(),
              _meta: PANEL_RESOURCE_META,
            },
          ],
        }
      }
      if (uri === 'grok-bot://status') {
        return {
          contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(getAuthStatus(), null, 2) }],
        }
      }
      if (uri === 'grok-bot://bots') {
        const bots = await listBots(loadAuth())
        return {
          contents: [{ uri, mimeType: 'application/json', text: JSON.stringify({ bots }, null, 2) }],
        }
      }
      const err = new Error(`未知资源：${uri}`)
      err.code = -32602
      throw err
    }
    if (method === 'prompts/list') {
      return { prompts: PROMPTS }
    }
    if (method === 'prompts/get') {
      return buildPromptMessages(params?.name, params?.arguments)
    }
    const err = new Error(`不支持的方法：${method}`)
    err.code = -32601
    throw err
  }

  return async function handleMessage(message) {
    if (!message || typeof message !== 'object') {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: '无效请求' } }
    }
    const { id, method, params } = message
    if (!method || String(method).startsWith('notifications/')) return null
    const hasId = id !== undefined && id !== null
    try {
      const result = await dispatch(method, params)
      return hasId ? { jsonrpc: '2.0', id, result } : null
    } catch (err) {
      if (!hasId) return null
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: typeof err.code === 'number' ? err.code : -32603,
          message: err.message || String(err),
        },
      }
    }
  }
}

export function startStdioServer() {
  let detectedFraming = 'ndjson'
  let webServerHandle = null

  const ensureWebUi = async ({ port } = {}) => {
    const { ensureWebServer } = await import('./web-server.js')
    webServerHandle = await ensureWebServer({ port })
    return webServerHandle
  }

  const handleMessage = createMcpHandler({ ensureWebUi })

  function writeResponse(res, framing) {
    if (!res) return
    const body = JSON.stringify(res)
    if (framing === 'lsp') {
      process.stdout.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`)
    } else {
      process.stdout.write(`${body}\n`)
    }
  }

  async function processPayload(raw, framing) {
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch {
      writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON 解析失败' } }, framing)
      return
    }
    if (Array.isArray(parsed)) {
      const results = (await Promise.all(parsed.map((item) => handleMessage(item)))).filter(Boolean)
      if (results.length) writeResponse(results, framing)
      return
    }
    const res = await handleMessage(parsed)
    writeResponse(res, framing)
  }

  let buffer = Buffer.alloc(0)
  function trimLeadingWhitespace(buf) {
    let i = 0
    while (i < buf.length && (buf[i] === 0x20 || buf[i] === 0x09 || buf[i] === 0x0d || buf[i] === 0x0a)) {
      i++
    }
    return i > 0 ? buf.subarray(i) : buf
  }

  function drainBuffer() {
    for (;;) {
      buffer = trimLeadingWhitespace(buffer)
      if (!buffer.length) return
      if (buffer[0] === 0x7b || buffer[0] === 0x5b) {
        const end = buffer.indexOf(0x0a)
        if (end < 0) return
        const line = buffer.subarray(0, end).toString('utf8').trim()
        buffer = buffer.subarray(end + 1)
        if (!line) continue
        detectedFraming = 'ndjson'
        void processPayload(line, 'ndjson')
        continue
      }
      let sep = buffer.indexOf('\r\n\r\n')
      let sepLen = 4
      if (sep < 0) {
        sep = buffer.indexOf('\n\n')
        sepLen = 2
      }
      if (sep < 0) return
      const header = buffer.subarray(0, sep).toString('utf8')
      const match = header.match(/Content-Length:\s*(\d+)/i)
      if (!match) {
        buffer = buffer.subarray(sep + sepLen)
        continue
      }
      const length = Number(match[1])
      const start = sep + sepLen
      if (buffer.length < start + length) return
      const body = buffer.subarray(start, start + length).toString('utf8')
      buffer = buffer.subarray(start + length)
      detectedFraming = 'lsp'
      void processPayload(body, 'lsp')
    }
  }

  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk])
    drainBuffer()
  })

  const shutdown = () => {
    if (webServerHandle?.close) {
      webServerHandle.close()
      webServerHandle = null
    }
  }

  process.stdin.on('end', () => {
    const tail = trimLeadingWhitespace(buffer).toString('utf8').trim()
    buffer = Buffer.alloc(0)
    if (tail && (tail.startsWith('{') || tail.startsWith('['))) {
      void processPayload(tail, detectedFraming).finally(shutdown)
    } else {
      shutdown()
    }
  })

  process.once('SIGINT', () => { shutdown(); process.exit(0) })
  process.once('SIGTERM', () => { shutdown(); process.exit(0) })
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  startStdioServer()
}
