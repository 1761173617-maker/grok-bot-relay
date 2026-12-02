import { createToolRegistry } from './tools.js'
import { handleAttachmentProxy, handleAttachmentUpload, readJsonBody, renderPanelPage } from './web-server.js'

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(payload))
}

function queryParams(req) {
  const raw = String(req?.url || '')
  const idx = raw.indexOf('?')
  return new URLSearchParams(idx >= 0 ? raw.slice(idx + 1) : '')
}

function attachRoutes(webServer, registry, extraDeps = {}) {
  const disposers = []
  const add = (route) => {
    const dispose = webServer.register(route)
    if (typeof dispose === 'function') disposers.push(dispose)
  }

  add({
    kind: 'exact',
    path: '/grok-bot/ui',
    handler: (_req, res) => {
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.end(renderPanelPage('/grok-bot/api'))
    },
  })

  add({
    kind: 'exact',
    path: '/grok-bot/api/rpc',
    handler: async (req, res) => {
      try {
        const body = await readJsonBody(req)
        const tool = String(body?.tool || '').trim()
        if (!registry.byName.has(tool)) {
          sendJson(res, 404, { ok: false, error: `不允许或不存在的工具：${tool}` })
          return
        }
        const result = await registry.callTool(tool, body?.args || {})
        sendJson(res, 200, { ok: true, result })
      } catch (err) {
        sendJson(res, typeof err.status === 'number' ? err.status : 400, {
          ok: false,
          error: err.message || String(err),
        })
      }
    },
  })

  add({
    kind: 'exact',
    path: '/grok-bot/api/status',
    handler: async (_req, res) => {
      try {
        sendJson(res, 200, await registry.callTool('grok_bot_status', {}))
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message || String(err) })
      }
    },
  })

  add({
    kind: 'exact',
    path: '/grok-bot/api/bots',
    handler: async (_req, res) => {
      try {
        sendJson(res, 200, await registry.callTool('grok_bot_list', {}))
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message || String(err) })
      }
    },
  })

  add({
    kind: 'exact',
    path: '/grok-bot/api/agents',
    handler: async (_req, res) => {
      try {
        sendJson(res, 200, await registry.callTool('grok_bot_agents_scan', {}))
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message || String(err) })
      }
    },
  })

  add({
    kind: 'exact',
    path: '/grok-bot/api/agents/toggle',
    handler: async (req, res) => {
      try {
        const body = await readJsonBody(req)
        const result = await registry.callTool('grok_bot_agent_toggle', {
          agent: body?.agent,
          enabled: body?.enabled,
          dryRun: body?.dryRun,
        })
        sendJson(res, 200, result)
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message || String(err) })
      }
    },
  })

  add({
    kind: 'exact',
    path: '/grok-bot/api/history',
    handler: async (req, res) => {
      try {
        const q = queryParams(req)
        const bot = q.get('bot') || ''
        const limit = Number(q.get('limit') || 50)
        const afterSeq = Number(q.get('afterSeq') || 0)
        const result = await registry.callTool('grok_bot_session_messages', { bot, limit, afterSeq })
        sendJson(res, 200, result)
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message || String(err) })
      }
    },
  })

  add({
    kind: 'exact',
    path: '/grok-bot/api/attachment',
    handler: async (req, res) => {
      try {
        await handleAttachmentProxy(req, res, queryParams(req), extraDeps)
      } catch (err) {
        sendJson(res, typeof err.status === 'number' ? err.status : 400, { ok: false, error: err.message || String(err) })
      }
    },
  })

  add({
    kind: 'exact',
    path: '/grok-bot/api/upload',
    handler: async (req, res) => {
      try {
        await handleAttachmentUpload(req, res, queryParams(req), extraDeps)
      } catch (err) {
        sendJson(res, typeof err.status === 'number' ? err.status : 400, { ok: false, error: err.message || String(err) })
      }
    },
  })

  add({
    kind: 'exact',
    path: '/grok-bot/api/send',
    handler: async (req, res) => {
      try {
        const body = await readJsonBody(req)
        const tool = body?.mode === 'computer' ? 'grok_bot_computer' : 'grok_bot_ask'
        const args = body?.mode === 'computer'
          ? { bot: body?.bot, task: body?.text, attachments: body?.attachments, timeoutSec: body?.timeoutSec }
          : { bot: body?.bot, text: body?.text, attachments: body?.attachments, wait: body?.wait, timeoutSec: body?.timeoutSec }
        const result = await registry.callTool(tool, args)
        sendJson(res, 200, result)
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message || String(err) })
      }
    },
  })

  add({
    kind: 'exact',
    path: '/grok-bot/api/wait',
    handler: async (req, res) => {
      try {
        const q = queryParams(req)
        const waitId = q.get('waitId') || ''
        const result = await registry.callTool('grok_bot_wait', waitId ? { waitId } : {})
        sendJson(res, 200, result)
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message || String(err) })
      }
    },
  })

  return () => {
    while (disposers.length) {
      const dispose = disposers.pop()
      try { dispose() } catch {}
    }
  }
}

export function registerDshWebRoutes(ctx, extraDeps = {}) {
  const registry = createToolRegistry(extraDeps)
  if (typeof ctx?.inject === 'function') {
    ctx.inject(['webServer'], (httpCtx) => {
      const webServer = typeof httpCtx.get === 'function' ? httpCtx.get('webServer') : httpCtx.webServer
      if (!webServer || typeof webServer.register !== 'function') return
      const cleanup = attachRoutes(webServer, registry, extraDeps)
      if (typeof httpCtx.effect === 'function') httpCtx.effect(() => cleanup)
    })
    return
  }
  const direct = ctx?.webServer
  if (direct && typeof direct.register === 'function') {
    const cleanup = attachRoutes(direct, registry, extraDeps)
    if (typeof ctx?.effect === 'function') ctx.effect(() => cleanup)
  }
}
