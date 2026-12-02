import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { publicScanLocalAgents, toggleAgentIntegration, toggleAllDetectedAgents } from './agents.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export function detectEnvironment(options = {}) {
  const scan = publicScanLocalAgents(options)
  const byId = new Map(scan.agents.map((a) => [a.id, a]))
  return {
    root: scan.root,
    auth: scan.auth,
    summary: scan.summary,
    agents: scan.agents,
    dsh: {
      detected: Boolean(byId.get('dsh')?.installed),
      connected: Boolean(byId.get('dsh')?.connected),
      configPath: byId.get('dsh')?.configPath || '',
    },
    claude: {
      detected: Boolean(byId.get('claude')?.installed),
      connected: Boolean(byId.get('claude')?.connected),
      configPath: byId.get('claude')?.configPath || '',
    },
    codex: {
      detected: Boolean(byId.get('codex')?.installed),
      connected: Boolean(byId.get('codex')?.connected),
      configPath: byId.get('codex')?.configPath || '',
    },
    zcode: {
      detected: Boolean(byId.get('zcode')?.installed),
      connected: Boolean(byId.get('zcode')?.connected),
      configPath: byId.get('zcode')?.configPath || '',
    },
    t3code: {
      detected: Boolean(byId.get('t3code')?.installed),
      connected: Boolean(byId.get('t3code')?.connected),
      statusDetail: byId.get('t3code')?.statusDetail || '',
    },
    cursor: {
      detected: Boolean(byId.get('cursor')?.installed),
      connected: Boolean(byId.get('cursor')?.connected),
      configPath: byId.get('cursor')?.configPath || '',
    },
  }
}

function printUniversalConfig() {
  return {
    target: 'print',
    ok: true,
    stdioMcpJson: {
      mcpServers: {
        'grok-bot': {
          command: 'node',
          args: [join(ROOT, 'lib', 'mcp-server.js')],
        },
      },
    },
    httpMcpCommand: `node "${join(ROOT, 'bin', 'grok-bot.js')}" mcp --http --port 3845`,
    httpMcpUrl: 'http://127.0.0.1:3845/mcp',
    webUiCommand: `node "${join(ROOT, 'bin', 'grok-bot.js')}" ui`,
    manageUiCommand: `node "${join(ROOT, 'bin', 'grok-bot.js')}" manage`,
    tuiCommand: `node "${join(ROOT, 'bin', 'grok-bot.js')}" tui`,
  }
}

function formatToggleResult(res) {
  return {
    target: res.id,
    name: res.agent?.name || res.id,
    ok: res.ok,
    skipped: Boolean(res.skipped),
    reason: res.reason || '',
    dryRun: res.dryRun,
    steps: res.steps || [],
    note: res.restartHint || '',
    manualHint: res.agent?.manualHint || '',
  }
}

export function installTarget(target = 'all', options = {}) {
  const key = String(target || 'all').toLowerCase()
  if (key === 'print') return [printUniversalConfig()]
  if (key === 'all') {
    const batch = toggleAllDetectedAgents(true, options)
    const scan = batch.scan
    const items = batch.results.map((r) => {
      const ag = scan.agents.find((a) => a.id === r.id)
      return {
        target: r.id,
        name: r.name,
        ok: r.ok,
        dryRun: r.dryRun,
        steps: r.steps || [],
        reason: r.error || '',
        note: r.restartHint || '',
        manualHint: ag?.manualHint || '',
      }
    })
    for (const ag of scan.agents) {
      if (ag.installed && ag.supportStatus !== 'auto') {
        items.push({
          target: ag.id,
          name: ag.name,
          ok: true,
          manual: ag.supportStatus === 'manual',
          skipped: ag.supportStatus === 'unsupported',
          reason: ag.statusDetail,
          steps: ag.manualHint ? [ag.manualHint] : [],
        })
      }
    }
    items.push(printUniversalConfig())
    return items
  }
  return [formatToggleResult(toggleAgentIntegration(key, true, options))]
}

export function uninstallTarget(target = 'all', options = {}) {
  const key = String(target || 'all').toLowerCase()
  if (key === 'all') {
    const batch = toggleAllDetectedAgents(false, options)
    return batch.results.map((r) => ({
      target: r.id,
      name: r.name,
      ok: r.ok,
      dryRun: r.dryRun,
      steps: r.steps || [],
      reason: r.error || '',
      note: r.restartHint || '',
    }))
  }
  return [formatToggleResult(toggleAgentIntegration(key, false, options))]
}
