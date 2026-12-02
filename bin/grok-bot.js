#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { publicScanLocalAgents, toggleAgentIntegration, toggleAllDetectedAgents } from '../lib/agents.js'
import { waitForJob } from '../lib/host.js'
import { installTarget, uninstallTarget } from '../lib/installer.js'
import { startStdioServer } from '../lib/mcp-server.js'
import { createToolRegistry } from '../lib/tools.js'
import { openInBrowser, startTui } from '../lib/tui.js'
import { ensureWebServer, startWebServer } from '../lib/web-server.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

function parseArgs(argv) {
  const positional = []
  const flags = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') {
      positional.push(...argv.slice(i + 1))
      break
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=')
      if (eq >= 0) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1)
      } else {
        const key = arg.slice(2)
        const next = argv[i + 1]
        if (['port', 'limit', 'timeout', 'profile', 'mode'].includes(key) && next !== undefined && !next.startsWith('-')) {
          flags[key] = next
          i++
        } else {
          flags[key] = true
        }
      }
    } else if (arg === '-h') {
      flags.help = true
    } else if (arg === '-v') {
      flags.version = true
    } else {
      positional.push(arg)
    }
  }
  return { positional, flags }
}

function printHelp() {
  console.log(`grok-bot v${PKG.version} — Grok Bot 中继 (Grok Bot Relay)：全 Agent 通用接入与管理面板

用法:
  grok-bot mcp [--http] [--port <port>]       启动 MCP Server（默认 stdio，--http 启动 Streamable HTTP）
  grok-bot ui [bot] [--port <port>] [--no-open]   启动本地 Web 会话与接入管理工作台（127.0.0.1）
  grok-bot manage [--port <port>] [--no-open]     直接打开「本机 Agent 接入管理面板」
  grok-bot tui [bot]                          启动交互式终端 Bot 列表与聊天界面
  grok-bot chat [bot]                         tui 的别名
  grok-bot agents [--all] [--json]            扫描本机所有 Agent 工具、支持度与接入开关状态
  grok-bot enable <agent|all> [--dry-run] [--json]   开启指定或全部已检测 Agent 的接入
  grok-bot disable <agent|all> [--dry-run] [--json]  关闭指定或全部已检测 Agent 的接入
  grok-bot doctor [--json]                    检测本机登录及各 Agent 工具接入状态
  grok-bot status [--json]                    检查本机 Grok Bot 登录状态与 Bot 数量
  grok-bot list [--json]                      列出所有云端 Grok Bot 与团队房间
  grok-bot history <bot> [--limit N] [--full] [--json]   查看指定 Bot 的最近对话
  grok-bot ask <bot> <text> [--wait] [--mode computer] [--timeout N] [--json]   向 Bot 发消息
  grok-bot wait [waitId] [--json]             查看或列出后台回复等待
  grok-bot install [target] [--dry-run] [--profile P]    一键安装或输出指引（all|dsh|claude|codex|zcode|t3code|cursor|opencode|antigravity|gemini|windsurf|kiro|claude-desktop|print）
  grok-bot uninstall [target] [--dry-run] [--profile P]  卸载已安装的接入配置
`)
}

function printJson(value) {
  console.log(JSON.stringify(value, null, 2))
}

function supportLabel(status) {
  if (status === 'auto') return '支持一键接入'
  if (status === 'manual') return '仅支持手动'
  return '暂不支持自动'
}

function stateLabel(agent) {
  if (!agent.installed) return '未安装'
  if (agent.connectionState === 'connected') return '已接入'
  if (agent.connectionState === 'partial') return '部分接入'
  if (agent.connectionState === 'unsupported') return '仅CLI配合'
  return '未接入'
}

function printAgentsReport(scan, showAll = false) {
  console.log(`仓库目录: ${scan.root}`)
  console.log(`Grok Bot 登录: ${scan.auth.ok ? `已就绪 (${scan.auth.source}, v${scan.auth.clientVersion})` : `未就绪 (${scan.auth.reason})`}`)
  console.log(`本机扫描: 已检测到 ${scan.summary.installed}/${scan.summary.total} 个工具 · 支持一键接入 ${scan.summary.autoSupported} · 当前已接入 ${scan.summary.connected}`)
  console.log('')
  const rows = showAll ? scan.agents : scan.agents.filter((a) => a.installed)
  for (const a of rows) {
    const installedMark = a.installed ? '✓ 已检测' : '· 未检测'
    console.log(`[${a.id}] ${a.name}  |  ${installedMark}  |  ${supportLabel(a.supportStatus)}  |  ${stateLabel(a)}`)
    console.log(`    状态: ${a.statusDetail} · 前端: ${a.frontendCapability}`)
    if (a.configPath) console.log(`    配置: ${a.configPath}`)
  }
  if (!showAll && scan.summary.installed < scan.summary.total) {
    console.log(`\n（仅显示本机已安装工具；加 --all 查看全部 ${scan.summary.total} 个支持的 Agent）`)
  }
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2))
  if (flags.version) {
    console.log(PKG.version)
    return
  }
  const cmd = positional[0]
  if (!cmd || flags.help || cmd === 'help') {
    printHelp()
    return
  }

  const registry = createToolRegistry({ ensureWebUi: () => ensureWebServer() })

  if (cmd === 'mcp') {
    if (flags.http) {
      const port = Number(flags.port) || 0
      const handle = await startWebServer({ port, host: '127.0.0.1', strictPort: Boolean(port) })
      console.log(`Grok Bot 中继 HTTP MCP & Web UI 已启动：${handle.url}/mcp （网页面板：${handle.url}/）`)
      const stop = async () => { await handle.close(); process.exit(0) }
      process.once('SIGINT', stop)
      process.once('SIGTERM', stop)
      return
    }
    startStdioServer()
    return
  }

  if (cmd === 'ui' || cmd === 'manage') {
    const port = Number(flags.port) || 0
    const handle = await startWebServer({ port, host: '127.0.0.1', strictPort: Boolean(port) })
    const query = cmd === 'manage'
      ? '/?tab=agents'
      : (positional[1] ? `/?bot=${encodeURIComponent(positional[1])}` : '/')
    const url = `${handle.url}${query}`
    console.log(`${cmd === 'manage' ? 'Grok Bot 中继 · Agent 接入管理面板' : 'Grok Bot 中继 · Web 会话面板'}已启动：${url}`)
    if (!flags['no-open']) openInBrowser(url)
    const stop = async () => { await handle.close(); process.exit(0) }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    return
  }

  if (cmd === 'tui' || cmd === 'chat') {
    await startTui({ initialBot: positional[1] || '' })
    return
  }

  if (cmd === 'agents' || cmd === 'doctor') {
    const scan = publicScanLocalAgents({
      profile: typeof flags.profile === 'string' ? flags.profile : '',
    })
    if (flags.json) return printJson(scan)
    printAgentsReport(scan, Boolean(flags.all || cmd === 'agents'))
    return
  }

  if (cmd === 'enable' || cmd === 'disable') {
    const target = positional[1]
    if (!target) throw new Error(`用法：grok-bot ${cmd} <agent|all> [--dry-run] [--json]`)
    const enabled = cmd === 'enable'
    const opts = {
      dryRun: Boolean(flags['dry-run']),
      profile: typeof flags.profile === 'string' ? flags.profile : '',
    }
    const res = target.toLowerCase() === 'all'
      ? toggleAllDetectedAgents(enabled, opts)
      : toggleAgentIntegration(target, enabled, opts)
    if (flags.json) return printJson(res)
    if (target.toLowerCase() === 'all') {
      for (const item of res.results) {
        console.log(`\n[${item.id}] ${item.ok ? (item.dryRun ? '预览' : (enabled ? '已接入' : '已断开')) : `失败: ${item.error}`}`)
        ;(item.steps || []).forEach((s) => console.log(`  - ${s}`))
      }
    } else {
      console.log(`[${res.id}] ${res.ok ? (res.dryRun ? '预览' : (enabled ? '已接入' : '已断开')) : `跳过: ${res.reason}`}`)
      ;(res.steps || []).forEach((s) => console.log(`  - ${s}`))
      if (res.restartHint) console.log(`  提示：${res.restartHint}`)
    }
    return
  }

  if (cmd === 'status') {
    const res = await registry.callTool('grok_bot_status', {})
    if (flags.json) return printJson(res)
    if (res.ok) {
      console.log(`已登录（来源：${res.authSource}，版本：${res.clientVersion}），共 ${res.bots} 个会话（含 ${res.teams} 个团队房间）。`)
    } else {
      console.error(`未连通（来源：${res.authSource}）：${res.reason}`)
      process.exitCode = 1
    }
    return
  }

  if (cmd === 'list') {
    const res = await registry.callTool('grok_bot_list', {})
    if (flags.json) return printJson(res)
    for (const bot of res.bots) {
      const desc = bot.description ? ` — ${bot.description.slice(0, 60).replace(/\s+/g, ' ')}` : ''
      console.log(`[${bot.kind === 'team' ? 'team' : 'bot '}] ${bot.name} (${bot.id})${desc}`)
    }
    return
  }

  if (cmd === 'history') {
    const bot = positional[1]
    if (!bot) throw new Error('用法：grok-bot history <bot> [--limit N] [--full] [--json]')
    const res = await registry.callTool('grok_bot_history', {
      bot,
      limit: Number(flags.limit) || 12,
      full: Boolean(flags.full),
    })
    if (flags.json) return printJson(res)
    console.log(`=== ${res.name} (${res.kind}) ===`)
    for (const m of res.messages) {
      console.log(`\n[${m.role}] ${m.text}`)
    }
    return
  }

  if (cmd === 'ask') {
    const bot = positional[1]
    const text = positional.slice(2).join(' ').trim()
    if (!bot || !text) throw new Error('用法：grok-bot ask <bot> <text> [--wait] [--mode computer] [--timeout N]')
    const timeoutSec = flags.timeout ? Number(flags.timeout) : undefined
    let res
    if (flags.mode === 'computer') {
      res = await registry.callTool('grok_bot_computer', { bot, task: text, timeoutSec })
      if (flags.wait && res.waitId) res = await waitForJob(res.waitId, timeoutSec || 180)
    } else {
      res = await registry.callTool('grok_bot_ask', {
        bot,
        text,
        wait: Boolean(flags.wait),
        timeoutSec,
      })
    }
    if (flags.json) return printJson(res)
    if (res.status === 'pending') {
      console.log(`已发送（waitId: ${res.waitId}）。稍后运行：grok-bot wait ${res.waitId}`)
    } else if (res.error) {
      console.error(`失败：${res.error}`)
      process.exitCode = 1
    } else {
      console.log(res.reply || '')
    }
    return
  }

  if (cmd === 'wait') {
    const waitId = positional[1] || ''
    const res = await registry.callTool('grok_bot_wait', waitId ? { waitId } : {})
    if (flags.json) return printJson(res)
    printJson(res)
    return
  }

  if (cmd === 'install') {
    const results = installTarget(positional[1] || 'all', {
      dryRun: Boolean(flags['dry-run']),
      profile: typeof flags.profile === 'string' ? flags.profile : '',
    })
    if (flags.json) return printJson(results)
    for (const r of results) {
      if (r.stdioMcpJson) {
        console.log('\n[print] 通用 MCP 配置')
        console.log('  通用 MCP JSON:')
        console.log(JSON.stringify(r.stdioMcpJson, null, 2).split('\n').map((l) => `    ${l}`).join('\n'))
        console.log(`  HTTP MCP:  ${r.httpMcpCommand}`)
        console.log(`  Web UI:    ${r.webUiCommand}`)
        console.log(`  管理面板:  ${r.manageUiCommand}`)
        console.log(`  TUI:       ${r.tuiCommand}`)
        continue
      }
      console.log(`\n[${r.target}] ${r.ok ? (r.dryRun ? '预览(dry-run)' : r.manual ? '需手动配置' : '已配置') : `跳过: ${r.reason}`}`)
      if (Array.isArray(r.steps)) r.steps.forEach((s) => console.log(`  - ${s}`))
      if (r.manualHint) console.log(`  附加说明：${r.manualHint}`)
      if (r.note) console.log(`  提示：${r.note}`)
    }
    return
  }

  if (cmd === 'uninstall') {
    const results = uninstallTarget(positional[1] || 'all', {
      dryRun: Boolean(flags['dry-run']),
      profile: typeof flags.profile === 'string' ? flags.profile : '',
    })
    if (flags.json) return printJson(results)
    for (const r of results) {
      console.log(`\n[${r.target}] ${r.dryRun ? '预览(dry-run)' : r.ok ? '已清理' : `跳过: ${r.reason}`}`)
      if (Array.isArray(r.steps)) r.steps.forEach((s) => console.log(`  - ${s}`))
    }
    return
  }

  throw new Error(`未知命令：${cmd}。运行 grok-bot --help 查看用法。`)
}

main().catch((err) => {
  console.error(err.message || String(err))
  process.exit(1)
})
