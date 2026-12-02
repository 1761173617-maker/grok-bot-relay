import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMcpHandler } from './mcp-server.js'
import { createToolRegistry } from './tools.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const MAX_BODY_BYTES = 1024 * 1024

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

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload)
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(body)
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
          ? { bot, task: body?.text, timeoutSec: body?.timeoutSec }
          : { bot, text: body?.text, wait: body?.wait, timeoutSec: body?.timeoutSec }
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
