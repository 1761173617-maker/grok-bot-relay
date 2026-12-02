import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadAuth as defaultLoadAuth, readAttachmentBytes as defaultReadAttachmentBytes, uploadAttachmentBuffer as defaultUploadAttachmentBuffer } from './host.js'
import { createMcpHandler } from './mcp-server.js'
import { createToolRegistry } from './tools.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const MAX_BODY_BYTES = 1024 * 1024
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

const FAVICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#111113"/><circle cx="7.5" cy="12" r="2.2" fill="#fff"/><circle cx="16.5" cy="12" r="2.2" fill="#fff"/><path d="M9.7 12h4.6" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>'

let sharedPromise = null

export function renderPanelPage(apiBase = '/api') {
  const html = readFileSync(join(ROOT, 'ui', 'panel.html'), 'utf8').replaceAll('__PANEL_APP_VERSION__', PKG.version)
  const boot = `window.__GROK_BOT_HTTP_BASE__=${JSON.stringify(apiBase)};window.__GROK_BOT_VERSION__=${JSON.stringify(PKG.version)};`
  return html.replace('/*__GROK_BOT_BOOT__*/', () => boot)
}

export function isAllowedLocalOrigin(originHeader) {
  if (!originHeader) return true
  if (originHeader === 'null') return true
  return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(originHeader)
}

export async function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > maxBytes) {
      const err = new Error('请求体超过 1 MiB 限制')
      err.status = 413
      throw err
    }
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return {}
  return JSON.parse(text)
}

export async function readRawBody(req, maxBytes = MAX_UPLOAD_BYTES) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > maxBytes) {
      const err = new Error(`请求体超过 ${(maxBytes / 1024 / 1024).toFixed(0)} MiB 限制`)
      err.status = 413
      throw err
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload)
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(body)
}

function extractAgentIdFromPath(path) {
  const m = String(path || '').match(/\/agents\/([^/]+)\//)
  return m ? m[1] : ''
}

function isDangerousMime(mime) {
  const base = String(mime || '').split(';')[0].trim().toLowerCase()
  return (
    base === 'text/html'
    || base === 'image/svg+xml'
    || base === 'application/xml'
    || base === 'text/xml'
    || base === 'text/javascript'
    || base === 'application/javascript'
  )
}

function formatDisposition(disposition, rawName) {
  const clean = String(rawName || 'attachment').replace(/[\r\n"/\\]/g, '_')
  const ascii = clean.replace(/[^\x20-\x7E]/g, '_') || 'attachment'
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`
}

export async function handleAttachmentProxy(_req, res, params, deps = {}) {
  const path = params.get('path') || ''
  const agentId = (params.get('bot') || '').trim() || extractAgentIdFromPath(path)
  if (!path) {
    sendJson(res, 400, { ok: false, error: '缺少 path 参数' })
    return
  }
  const loadAuthFn = deps.loadAuth || defaultLoadAuth
  const readFn = deps.readAttachmentBytes || defaultReadAttachmentBytes
  const auth = loadAuthFn()
  const result = await readFn(auth, { agentId, path })
  const fileName = params.get('name') || basename(result.path) || 'attachment'
  const forceDownload = params.get('download') === '1'
  const dangerous = isDangerousMime(result.mime)
  const canInline = !forceDownload && !dangerous && /^(image|video|audio)\//i.test(result.mime)

  res.statusCode = 200
  res.setHeader('Content-Type', result.mime || 'application/octet-stream')
  res.setHeader('Content-Length', String(result.buffer.length))
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'private, max-age=300')
  res.setHeader('Content-Disposition', formatDisposition(canInline ? 'inline' : 'attachment', fileName))
  if (dangerous) {
    res.setHeader('Content-Security-Policy', 'sandbox')
  }
  res.end(result.buffer)
}

export async function handleAttachmentUpload(req, res, params, deps = {}) {
  if (!isAllowedLocalOrigin(req.headers?.origin)) {
    sendJson(res, 403, { ok: false, error: '拒绝跨源请求' })
    return
  }
  const loadAuthFn = deps.loadAuth || defaultLoadAuth
  const uploadFn = deps.uploadAttachmentBuffer || defaultUploadAttachmentBuffer
  const contentType = String(req.headers?.['content-type'] || '').toLowerCase()
  let agentId = (params.get('bot') || '').trim()
  let fileName = (params.get('name') || '').trim()
  let buffer

  if (contentType.includes('application/json')) {
    const raw = await readRawBody(req, Math.ceil(MAX_UPLOAD_BYTES * 1.45))
    const body = raw.length ? JSON.parse(raw.toString('utf8')) : {}
    agentId = String(body?.bot || agentId).trim()
    fileName = String(body?.fileName || body?.name || fileName || 'upload.bin').trim()
    const b64 = String(body?.dataBase64 || '').replace(/^data:[^;]+;base64,/, '').trim()
    buffer = Buffer.from(b64, 'base64')
  } else {
    buffer = await readRawBody(req, MAX_UPLOAD_BYTES)
    if (!fileName) fileName = 'upload.bin'
  }

  if (!agentId) {
    sendJson(res, 400, { ok: false, error: '缺少 bot 参数' })
    return
  }
  if (!buffer.length) {
    sendJson(res, 400, { ok: false, error: '上传文件不能为空' })
    return
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    sendJson(res, 413, { ok: false, error: '单文件上限为 25 MiB' })
    return
  }
  const attachment = await uploadFn(loadAuthFn(), { agentId, fileName, buffer })
  sendJson(res, 200, { ok: true, attachment })
}

export async function startWebServer({ port = 0, host = '127.0.0.1', strictPort = false, extraDeps } = {}) {
  const registry = createToolRegistry({
    ensureWebUi: async () => activeHandle,
    ...(extraDeps || {}),
  })
  const handleMcp = createMcpHandler({
    ensureWebUi: async () => activeHandle,
    extraDeps,
  })

  const server = createServer(async (req, res) => {
    try {
      const method = (req.method || 'GET').toUpperCase()
      const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`)
      const pathname = parsedUrl.pathname

      if (method === 'POST' && !isAllowedLocalOrigin(req.headers.origin)) {
        sendJson(res, 403, { ok: false, error: '拒绝跨源请求' })
        return
      }

      if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        res.statusCode = 200
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(renderPanelPage('/api'))
        return
      }

      if ((method === 'GET' || method === 'HEAD') && pathname === '/favicon.ico') {
        res.statusCode = 200
        res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8')
        res.setHeader('Cache-Control', 'public, max-age=86400')
        res.end(method === 'HEAD' ? undefined : FAVICON_SVG)
        return
      }

      if (method === 'POST' && pathname === '/api/rpc') {
        const body = await readJsonBody(req)
        const tool = String(body?.tool || '').trim()
        if (!registry.byName.has(tool)) {
          sendJson(res, 404, { ok: false, error: `不允许或不存在的工具：${tool}` })
          return
        }
        try {
          const result = await registry.callTool(tool, body?.args || {})
          sendJson(res, 200, { ok: true, result })
        } catch (err) {
          sendJson(res, 400, { ok: false, error: err.message || String(err) })
        }
        return
      }

      if (method === 'GET' && pathname === '/api/status') {
        const result = await registry.callTool('grok_bot_status', {})
        sendJson(res, 200, result)
        return
      }

      if (method === 'GET' && pathname === '/api/bots') {
        const result = await registry.callTool('grok_bot_list', {})
        sendJson(res, 200, result)
        return
      }

      if (method === 'GET' && pathname === '/api/agents') {
        const result = await registry.callTool('grok_bot_agents_scan', {})
        sendJson(res, 200, result)
        return
      }

      if (method === 'POST' && pathname === '/api/agents/toggle') {
        const body = await readJsonBody(req)
        const result = await registry.callTool('grok_bot_agent_toggle', {
          agent: body?.agent,
          enabled: body?.enabled,
          dryRun: body?.dryRun,
        })
        sendJson(res, 200, result)
        return
      }

      if (method === 'GET' && pathname === '/api/attachment') {
        await handleAttachmentProxy(req, res, parsedUrl.searchParams, extraDeps)
        return
      }

      if (method === 'POST' && pathname === '/api/upload') {
        await handleAttachmentUpload(req, res, parsedUrl.searchParams, extraDeps)
        return
      }

      const historyMatch = method === 'GET' ? pathname.match(/^\/api\/bots\/([^/]+)\/history$/) : null
      if (historyMatch) {
        const bot = decodeURIComponent(historyMatch[1])
        const limit = Number(parsedUrl.searchParams.get('limit') || 50)
        const afterSeq = Number(parsedUrl.searchParams.get('afterSeq') || 0)
        const result = await registry.callTool('grok_bot_session_messages', { bot, limit, afterSeq })
        sendJson(res, 200, result)
        return
      }

      const sendMatch = method === 'POST' ? pathname.match(/^\/api\/bots\/([^/]+)\/send$/) : null
      if (sendMatch) {
        const bot = decodeURIComponent(sendMatch[1])
        const body = await readJsonBody(req)
        const tool = body?.mode === 'computer' ? 'grok_bot_computer' : 'grok_bot_ask'
        const args = body?.mode === 'computer'
          ? { bot, task: body?.text, attachments: body?.attachments, timeoutSec: body?.timeoutSec }
          : { bot, text: body?.text, attachments: body?.attachments, wait: body?.wait, timeoutSec: body?.timeoutSec }
        const result = await registry.callTool(tool, args)
        sendJson(res, 200, result)
        return
      }

      if (method === 'GET' && pathname === '/api/waits') {
        const result = await registry.callTool('grok_bot_wait', {})
        sendJson(res, 200, result)
        return
      }

      const waitMatch = method === 'GET' ? pathname.match(/^\/api\/waits\/([^/]+)$/) : null
      if (waitMatch) {
        const result = await registry.callTool('grok_bot_wait', { waitId: decodeURIComponent(waitMatch[1]) })
        sendJson(res, 200, result)
        return
      }

      if (method === 'POST' && pathname === '/mcp') {
        const body = await readJsonBody(req)
        if (Array.isArray(body)) {
          const replies = (await Promise.all(body.map((msg) => handleMcp(msg)))).filter(Boolean)
          if (!replies.length) {
            res.statusCode = 202
            res.end()
            return
          }
          sendJson(res, 200, replies)
          return
        }
        const reply = await handleMcp(body)
        if (!reply) {
          res.statusCode = 202
          res.end()
          return
        }
        sendJson(res, 200, reply)
        return
      }

      sendJson(res, 404, { ok: false, error: '未找到接口' })
    } catch (err) {
      const status = typeof err.status === 'number' ? err.status : 400
      sendJson(res, status, { ok: false, error: err.message || String(err) })
    }
  })

  await new Promise((resolveListen, rejectListen) => {
    const onError = (err) => {
      if (err.code === 'EADDRINUSE' && !strictPort && port !== 0) {
        server.listen(0, host)
        return
      }
      server.off('error', onError)
      rejectListen(err)
    }
    server.on('error', onError)
    server.once('listening', () => {
      server.off('error', onError)
      resolveListen()
    })
    server.listen(port, host)
  })

  const addr = server.address()
  const actualPort = typeof addr === 'object' && addr ? addr.port : port
  const activeHandle = {
    server,
    host,
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    close() {
      if (sharedPromise) sharedPromise = null
      return new Promise((resolveClose) => server.close(() => resolveClose()))
    },
  }
  return activeHandle
}

export async function ensureWebServer({ port = 0 } = {}) {
  if (!sharedPromise) {
    sharedPromise = startWebServer({ port, host: '127.0.0.1', strictPort: false }).catch((err) => {
      sharedPromise = null
      throw err
    })
  }
  return sharedPromise
}
