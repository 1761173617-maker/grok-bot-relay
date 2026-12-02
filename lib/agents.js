import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getAuthStatus } from './host.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DSH_PLUGIN_NAME = 'dsh-tool-grok-bot'

function defaultCommandExists(cmd) {
  try {
    const finder = process.platform === 'win32' ? 'where' : 'which'
    execFileSync(finder, [cmd], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function defaultExecCli(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { stdio: 'pipe', encoding: 'utf8', ...opts })
}

function defaultAppExists(names, { homeDir, platform }) {
  if (platform !== 'darwin') return false
  for (const name of names) {
    if (existsSync(join('/Applications', name)) || existsSync(join(homeDir, 'Applications', name))) {
      return true
    }
  }
  return false
}

function createEnv(options = {}) {
  const homeDir = options.homeDir || homedir()
  const rootDir = options.rootDir || ROOT
  const platform = options.platform || process.platform
  const dshHome = options.dshHome || process.env.DSH_HOME || join(homeDir, '.dsh')
  const appData = options.appData !== undefined ? options.appData : (process.env.APPDATA || '')
  const commandExists = options.commandExists || defaultCommandExists
  const execCli = options.execCli || defaultExecCli
  const appExists = options.appExists || ((names) => defaultAppExists(names, { homeDir, platform }))
  return {
    homeDir,
    rootDir,
    platform,
    dshHome,
    appData,
    commandExists,
    execCli,
    appExists,
    mcpEntry: join(rootDir, 'lib', 'mcp-server.js'),
    skillSrc: join(rootDir, 'skills', 'grok-bot', 'SKILL.md'),
    onlyProfile: options.profile || '',
  }
}

function backupTimestamp() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function readJsonSafe(filePath) {
  if (!existsSync(filePath)) return { exists: false, valid: true, doc: null }
  try {
    return { exists: true, valid: true, doc: JSON.parse(readFileSync(filePath, 'utf8')) }
  } catch (err) {
    return { exists: true, valid: false, error: err.message, doc: null }
  }
}

function backupFile(filePath, dryRun) {
  if (!existsSync(filePath)) return ''
  const bak = `${filePath}.bak-${backupTimestamp()}`
  if (!dryRun) copyFileSync(filePath, bak)
  return bak
}

function backupAndWriteJson(filePath, mutate, { dryRun = false } = {}) {
  let doc = {}
  if (existsSync(filePath)) {
    const raw = readFileSync(filePath, 'utf8').trim()
    if (raw) {
      doc = JSON.parse(raw)
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
        throw new Error(`配置文件不是 JSON 对象：${filePath}`)
      }
    }
    backupFile(filePath, dryRun)
  }
  const next = mutate(doc) || doc
  if (!dryRun) {
    mkdirSync(dirname(filePath), { recursive: true })
    writeFileSync(filePath, `${JSON.stringify(next, null, 2)}\n`)
  }
  return next
}

function syncSkill(skillSrc, destFile, { dryRun = false } = {}) {
  if (!existsSync(skillSrc)) return
  if (!dryRun) {
    mkdirSync(dirname(destFile), { recursive: true })
    copyFileSync(skillSrc, destFile)
  }
}

function removeDir(dirPath, { dryRun = false } = {}) {
  if (!existsSync(dirPath)) return
  if (!dryRun) rmSync(dirPath, { recursive: true, force: true })
}

function listDshProfiles(dshHome, onlyProfile = '') {
  const profilesDir = join(dshHome, 'profiles')
  if (!existsSync(profilesDir)) return []
  if (onlyProfile) {
    const dir = join(profilesDir, onlyProfile)
    return existsSync(join(dir, 'package.json')) ? [dir] : []
  }
  return readdirSync(profilesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(profilesDir, entry.name, 'package.json')))
    .map((entry) => join(profilesDir, entry.name))
}

// ---- Codex TOML 精确读写辅助 ----
function findTomlSectionBounds(lines, headerPattern) {
  const start = lines.findIndex((line) => headerPattern.test(line.trim()))
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\[[^\]]+\]\s*$/.test(lines[i].trim())) {
      end = i
      break
    }
  }
  return { start, end }
}

function inspectCodexToml(filePath) {
  if (!existsSync(filePath)) {
    return { mcpConnected: false, pluginExists: false, pluginEnabled: false, pluginSectionName: '' }
  }
  const text = readFileSync(filePath, 'utf8')
  const lines = text.split(/\r?\n/)
  const mcpConnected = Boolean(findTomlSectionBounds(lines, /^\[mcp_servers\.(?:grok-bot|"grok-bot"|'grok-bot')\]$/))
  const pluginBounds = findTomlSectionBounds(lines, /^\[plugins\."grok-bot(?:@[^"]+)?"\]$/)
  let pluginEnabled = false
  let pluginSectionName = ''
  if (pluginBounds) {
    pluginSectionName = lines[pluginBounds.start].trim()
    const body = lines.slice(pluginBounds.start + 1, pluginBounds.end).join('\n')
    const enabledMatch = body.match(/^\s*enabled\s*=\s*(true|false)\b/m)
    pluginEnabled = enabledMatch ? enabledMatch[1] === 'true' : true
  }
  return {
    mcpConnected,
    pluginExists: Boolean(pluginBounds),
    pluginEnabled,
    pluginSectionName,
  }
}

function updateCodexPluginEnabled(lines, enabled) {
  const bounds = findTomlSectionBounds(lines, /^\[plugins\."grok-bot(?:@[^"]+)?"\]$/)
  if (!bounds) return false
  let changed = false
  for (let i = bounds.start + 1; i < bounds.end; i++) {
    if (/^\s*enabled\s*=\s*(true|false)/.test(lines[i])) {
      const targetLine = `enabled = ${enabled ? 'true' : 'false'}`
      if (lines[i].trim() !== targetLine) {
        lines[i] = targetLine
        changed = true
      }
      return changed
    }
  }
  lines.splice(bounds.start + 1, 0, `enabled = ${enabled ? 'true' : 'false'}`)
  return true
}

function removeCodexMcpSections(lines) {
  let changed = false
  for (;;) {
    const bounds = findTomlSectionBounds(lines, /^\[mcp_servers\.(?:grok-bot|"grok-bot"|'grok-bot')(?:\.[^\]]+)?\]$/)
    if (!bounds) break
    let removeEnd = bounds.end
    while (removeEnd < lines.length && lines[removeEnd].trim() === '') removeEnd++
    lines.splice(bounds.start, removeEnd - bounds.start)
    changed = true
  }
  return changed
}

function upsertCodexMcpSection(lines, mcpEntry) {
  removeCodexMcpSections(lines)
  if (lines.length && lines[lines.length - 1].trim() !== '') lines.push('')
  lines.push('[mcp_servers.grok-bot]')
  lines.push('command = "node"')
  lines.push(`args = [${JSON.stringify(mcpEntry)}]`)
  lines.push('')
}

// ---- 各 Agent 探测与切换定义 ----
function buildDefinitions(env) {
  const desktopClaudeDir = env.platform === 'darwin'
    ? join(env.homeDir, 'Library', 'Application Support', 'Claude')
    : env.platform === 'win32'
      ? join(env.appData || join(env.homeDir, 'AppData', 'Roaming'), 'Claude')
      : join(env.homeDir, '.config', 'Claude')

  return [
    {
      id: 'dsh',
      name: 'DeepSeek Harness (DSH)',
      category: 'desktop',
      supportStatus: 'auto',
      frontendCapability: '左侧栏原生工作台 + 设置页',
      restartHint: '完全退出 DeepSeek Harness 再打开（Web 版刷新页面）',
      detect() {
        const profiles = listDshProfiles(env.dshHome, env.onlyProfile)
        const installed = existsSync(env.dshHome) || env.appExists(['DeepSeek Harness.app']) || env.commandExists('dsh')
        let connectedCount = 0
        for (const dir of profiles) {
          const parsed = readJsonSafe(join(dir, 'package.json'))
          const pkg = parsed.doc
          if (!pkg) continue
          const hasDep = Boolean(pkg.dependencies?.[DSH_PLUGIN_NAME])
          const hasBundle = Array.isArray(pkg.dsh?.profile?.bundles) && pkg.dsh.profile.bundles.includes(DSH_PLUGIN_NAME)
          if (hasDep && hasBundle) connectedCount++
        }
        const connected = connectedCount > 0
        const canToggle = profiles.length > 0
        return {
          installed,
          connected,
          connectionState: !installed ? 'not_installed' : connected ? (connectedCount === profiles.length ? 'connected' : 'partial') : 'disconnected',
          canToggle,
          configPath: profiles[0] ? join(profiles[0], 'package.json') : join(env.dshHome, 'profiles'),
          statusDetail: !installed
            ? '未检测到 DSH 数据目录'
            : !profiles.length
              ? '已检测到目录，但尚未生成 profile（请先启动一次 DSH）'
              : connected
                ? `已接入 ${connectedCount}/${profiles.length} 个 profile`
                : `未接入（${profiles.length} 个 profile 可用）`,
          manualHint: `命令行安装：./install.sh 或 dsh plugin --profile web add github:Lniosy/grok-bot-relay`,
        }
      },
      toggle(enabled, { dryRun }) {
        const profiles = listDshProfiles(env.dshHome, env.onlyProfile)
        if (!profiles.length) throw new Error('未找到有效的 DSH profile，请先启动一次 DeepSeek Harness。')
        const destDir = join(env.dshHome, 'plugins', DSH_PLUGIN_NAME)
        const steps = []
        if (enabled) {
          steps.push(`复制插件到 ${destDir}`)
          if (!dryRun) {
            mkdirSync(join(env.dshHome, 'plugins'), { recursive: true })
            if (resolve(env.rootDir) !== resolve(destDir)) {
              rmSync(destDir, { recursive: true, force: true })
              cpSync(env.rootDir, destDir, {
                recursive: true,
                filter(src) {
                  const rel = src.slice(env.rootDir.length).replace(/^[/\\]/, '')
                  if (!rel) return true
                  return !/^(\.git|node_modules|install\.(sh|ps1)|uninstall\.(sh|ps1))($|[/\\])/.test(rel)
                },
              })
            }
          }
          for (const profileDir of profiles) {
            const pkgPath = join(profileDir, 'package.json')
            steps.push(`写入 ${pkgPath} 并执行 pnpm install`)
            if (!dryRun) {
              backupAndWriteJson(pkgPath, (pkg) => {
                pkg.dependencies = pkg.dependencies || {}
                pkg.dependencies[DSH_PLUGIN_NAME] = `file:../../plugins/${DSH_PLUGIN_NAME}`
                pkg.dsh = pkg.dsh || {}
                pkg.dsh.profile = pkg.dsh.profile || {}
                const bundles = Array.isArray(pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles : []
                if (!bundles.includes(DSH_PLUGIN_NAME)) bundles.push(DSH_PLUGIN_NAME)
                pkg.dsh.profile.bundles = bundles
                return pkg
              })
              rmSync(join(profileDir, 'node_modules', DSH_PLUGIN_NAME), { recursive: true, force: true })
              if (!env.commandExists('pnpm')) throw new Error('未检测到 pnpm，无法完成 DSH 依赖安装')
              env.execCli('pnpm', ['install'], { cwd: profileDir })
            }
          }
        } else {
          for (const profileDir of profiles) {
            const pkgPath = join(profileDir, 'package.json')
            steps.push(`从 ${pkgPath} 移除 ${DSH_PLUGIN_NAME}`)
            if (!dryRun) {
              backupAndWriteJson(pkgPath, (pkg) => {
                if (pkg.dependencies) delete pkg.dependencies[DSH_PLUGIN_NAME]
                if (Array.isArray(pkg.dsh?.profile?.bundles)) {
                  pkg.dsh.profile.bundles = pkg.dsh.profile.bundles.filter((b) => b !== DSH_PLUGIN_NAME)
                }
                return pkg
              })
              if (env.commandExists('pnpm')) env.execCli('pnpm', ['install'], { cwd: profileDir })
            }
          }
          const stillUsed = listDshProfiles(env.dshHome).some((dir) => {
            const pkg = readJsonSafe(join(dir, 'package.json')).doc
            return Boolean(pkg?.dependencies?.[DSH_PLUGIN_NAME])
          })
          if (existsSync(destDir) && (!stillUsed || dryRun)) {
            steps.push(`清理插件目录 ${destDir}`)
            if (!dryRun && !stillUsed) rmSync(destDir, { recursive: true, force: true })
          }
        }
        return steps
      },
    },

    {
      id: 'claude',
      name: 'Claude Code',
      category: 'cli',
      supportStatus: 'auto',
      frontendCapability: 'MCP Apps（VS Code/Desktop）· CLI 下 Web UI / TUI',
      restartHint: '重启或新建 Claude Code 会话生效',
      detect() {
        const claudeJsonPath = join(env.homeDir, '.claude.json')
        const claudeDir = join(env.homeDir, '.claude')
        const hasCli = env.commandExists('claude')
        const installed = hasCli || existsSync(claudeDir) || existsSync(claudeJsonPath)
        const jsonState = readJsonSafe(claudeJsonPath)
        const hasMcp = Boolean(jsonState.doc?.mcpServers?.['grok-bot'])
        const installedPlugins = readJsonSafe(join(claudeDir, 'plugins', 'installed_plugins.json')).doc
        const hasPlugin = Object.keys(installedPlugins?.plugins || {}).some((k) => /^grok-bot(@|$)/.test(k))
        const connected = hasMcp || hasPlugin
        const detail = !installed
          ? '未检测到 Claude Code'
          : hasMcp && hasPlugin
            ? 'MCP 与插件均已接入'
            : hasMcp
              ? '用户级 MCP 已接入'
              : hasPlugin
                ? 'Claude 插件已安装'
                : '未接入'
        return {
          installed,
          connected,
          connectionState: !installed ? 'not_installed' : connected ? 'connected' : 'disconnected',
          canToggle: true,
          configPath: claudeJsonPath,
          statusDetail: detail,
          manualHint: `可选完整插件安装：claude plugin marketplace add "${env.rootDir}" && claude plugin install grok-bot@lniosy-grok-bot`,
        }
      },
      toggle(enabled, { dryRun }) {
        const claudeJsonPath = join(env.homeDir, '.claude.json')
        const skillDest = join(env.homeDir, '.claude', 'skills', 'grok-bot', 'SKILL.md')
        const hasCli = env.commandExists('claude')
        const steps = []
        if (enabled) {
          if (hasCli) {
            steps.push(`执行 claude mcp add --scope user grok-bot -- node ${env.mcpEntry}`)
            if (!dryRun) {
              try { env.execCli('claude', ['mcp', 'remove', '--scope', 'user', 'grok-bot']) } catch {}
              env.execCli('claude', ['mcp', 'add', '--scope', 'user', 'grok-bot', '--', 'node', env.mcpEntry])
            }
          } else {
            steps.push(`备份并写入 ${claudeJsonPath} (mcpServers.grok-bot)`)
            backupAndWriteJson(claudeJsonPath, (doc) => {
              doc.mcpServers = doc.mcpServers || {}
              doc.mcpServers['grok-bot'] = { command: 'node', args: [env.mcpEntry] }
              return doc
            }, { dryRun })
          }
          steps.push(`同步技能到 ${skillDest}`)
          syncSkill(env.skillSrc, skillDest, { dryRun })
        } else {
          if (hasCli) {
            steps.push('执行 claude mcp remove --scope user grok-bot')
            if (!dryRun) {
              try { env.execCli('claude', ['mcp', 'remove', '--scope', 'user', 'grok-bot']) } catch {}
            }
          }
          const cur = readJsonSafe(claudeJsonPath)
          if (cur.doc?.mcpServers?.['grok-bot']) {
            steps.push(`从 ${claudeJsonPath} 移除 mcpServers.grok-bot`)
            backupAndWriteJson(claudeJsonPath, (doc) => {
              if (doc.mcpServers) delete doc.mcpServers['grok-bot']
              return doc
            }, { dryRun })
          }
          steps.push(`移除技能目录 ${dirname(skillDest)}`)
          removeDir(dirname(skillDest), { dryRun })
        }
        return steps
      },
    },

    {
      id: 'codex',
      name: 'Codex',
      category: 'cli',
      supportStatus: 'auto',
      frontendCapability: 'MCP Apps（Desktop）· CLI 下 Web UI / TUI',
      restartHint: '重启或新建 Codex 会话生效',
      detect() {
        const codexDir = join(env.homeDir, '.codex')
        const tomlPath = join(codexDir, 'config.toml')
        const hasCli = env.commandExists('codex')
        const installed = hasCli || existsSync(codexDir) || env.appExists(['Codex.app'])
        const toml = inspectCodexToml(tomlPath)
        const connected = toml.mcpConnected || (toml.pluginExists && toml.pluginEnabled)
        const detail = !installed
          ? '未检测到 Codex'
          : toml.mcpConnected && toml.pluginEnabled
            ? 'MCP 与 Codex 插件均已启用'
            : toml.mcpConnected
              ? 'MCP 已接入'
              : toml.pluginEnabled
                ? 'Codex 插件已启用'
                : toml.pluginExists
                  ? '插件已存在但处于关闭状态'
                  : '未接入'
        return {
          installed,
          connected,
          connectionState: !installed ? 'not_installed' : connected ? 'connected' : 'disconnected',
          canToggle: true,
          configPath: tomlPath,
          statusDetail: detail,
          manualHint: `Codex 插件市场目录：${join(env.rootDir, '.agents', 'plugins', 'marketplace.json')}`,
        }
      },
      toggle(enabled, { dryRun }) {
        const tomlPath = join(env.homeDir, '.codex', 'config.toml')
        const skillDest = join(env.homeDir, '.agents', 'skills', 'grok-bot', 'SKILL.md')
        const hasCli = env.commandExists('codex')
        const steps = []
        if (enabled) {
          if (hasCli) {
            steps.push(`执行 codex mcp add grok-bot -- node ${env.mcpEntry}`)
            if (!dryRun) {
              try { env.execCli('codex', ['mcp', 'remove', 'grok-bot']) } catch {}
              env.execCli('codex', ['mcp', 'add', 'grok-bot', '--', 'node', env.mcpEntry])
            }
          } else {
            steps.push(`备份并写入 ${tomlPath} ([mcp_servers.grok-bot])`)
            if (!dryRun) {
              mkdirSync(dirname(tomlPath), { recursive: true })
              const existing = existsSync(tomlPath) ? readFileSync(tomlPath, 'utf8') : ''
              if (existsSync(tomlPath)) backupFile(tomlPath, false)
              const lines = existing ? existing.split(/\r?\n/) : []
              upsertCodexMcpSection(lines, env.mcpEntry)
              writeFileSync(tomlPath, lines.join('\n').replace(/\n*$/, '\n'))
            }
          }
          if (existsSync(tomlPath)) {
            const info = inspectCodexToml(tomlPath)
            if (info.pluginExists && !info.pluginEnabled) {
              steps.push(`在 ${tomlPath} 重新启用 ${info.pluginSectionName}`)
              if (!dryRun) {
                backupFile(tomlPath, false)
                const lines = readFileSync(tomlPath, 'utf8').split(/\r?\n/)
                if (updateCodexPluginEnabled(lines, true)) {
                  writeFileSync(tomlPath, lines.join('\n').replace(/\n*$/, '\n'))
                }
              }
            }
          }
          if (existsSync(join(env.homeDir, '.agents')) || !dryRun) {
            steps.push(`同步技能到 ${skillDest}`)
            syncSkill(env.skillSrc, skillDest, { dryRun })
          }
        } else {
          if (hasCli) {
            steps.push('执行 codex mcp remove grok-bot')
            if (!dryRun) {
              try { env.execCli('codex', ['mcp', 'remove', 'grok-bot']) } catch {}
            }
          }
          if (existsSync(tomlPath)) {
            const info = inspectCodexToml(tomlPath)
            if (info.mcpConnected || info.pluginEnabled) {
              steps.push(`更新 ${tomlPath}（移除 MCP 节 / 禁用插件）`)
              if (!dryRun) {
                backupFile(tomlPath, false)
                const lines = readFileSync(tomlPath, 'utf8').split(/\r?\n/)
                removeCodexMcpSections(lines)
                updateCodexPluginEnabled(lines, false)
                writeFileSync(tomlPath, lines.join('\n').replace(/\n*$/, '\n'))
              }
            }
          }
          steps.push(`移除技能目录 ${dirname(skillDest)}`)
          removeDir(dirname(skillDest), { dryRun })
        }
        return steps
      },
    },

    {
      id: 'zcode',
      name: 'ZCode',
      category: 'ide',
      supportStatus: 'auto',
      frontendCapability: '右侧栏原生面板（插件市场）+ MCP 工具',
      restartHint: '在 ZCode 新建任务后生效',
      detect() {
        const zcodeDir = join(env.homeDir, '.zcode')
        const cfgPath = join(zcodeDir, 'cli', 'config.json')
        const installed = existsSync(zcodeDir) || env.appExists(['ZCode.app'])
        const cfg = readJsonSafe(cfgPath).doc
        const hasMcp = Boolean(cfg?.mcp?.servers?.['grok-bot'])
        const hasPlugin = Object.entries(cfg?.plugins?.enabledPlugins || {}).some(([k, v]) => /^grok-bot(@|$)/.test(k) && v === true)
        const connected = hasMcp || hasPlugin
        const detail = !installed
          ? '未检测到 ZCode'
          : hasMcp && hasPlugin
            ? 'MCP 与侧栏插件均已启用'
            : hasMcp
              ? 'MCP 已接入（可再从插件市场启用侧栏面板）'
              : hasPlugin
                ? 'ZCode 侧栏插件已启用'
                : '未接入'
        return {
          installed,
          connected,
          connectionState: !installed ? 'not_installed' : connected ? 'connected' : 'disconnected',
          canToggle: true,
          configPath: cfgPath,
          statusDetail: detail,
          manualHint: `如需右侧栏原生「Grok Bot」UI 面板，可在 ZCode 打开「插件市场 → 添加 → 添加插件市场」，粘贴目录：${env.rootDir}`,
        }
      },
      toggle(enabled, { dryRun }) {
        const cfgPath = join(env.homeDir, '.zcode', 'cli', 'config.json')
        const steps = []
        if (enabled) {
          steps.push(`备份并写入 ${cfgPath} (mcp.servers.grok-bot)`)
          backupAndWriteJson(cfgPath, (doc) => {
            doc.mcp = doc.mcp || {}
            doc.mcp.servers = doc.mcp.servers || {}
            doc.mcp.servers['grok-bot'] = {
              type: 'stdio',
              command: 'node',
              args: [env.mcpEntry],
            }
            return doc
          }, { dryRun })
        } else {
          if (existsSync(cfgPath)) {
            steps.push(`从 ${cfgPath} 移除 grok-bot 配置`)
            backupAndWriteJson(cfgPath, (doc) => {
              if (doc.mcp?.servers) delete doc.mcp.servers['grok-bot']
              if (doc.plugins?.enabledPlugins) {
                for (const k of Object.keys(doc.plugins.enabledPlugins)) {
                  if (/^grok-bot(@|$)/.test(k)) doc.plugins.enabledPlugins[k] = false
                }
              }
              return doc
            }, { dryRun })
          }
        }
        return steps
      },
    },

    {
      id: 't3code',
      name: 'T3 Code',
      category: 'ide',
      supportStatus: 'auto',
      linkedIds: ['claude', 'codex', 'cursor', 'opencode', 'antigravity'],
      frontendCapability: '内置 MCP Apps 渲染 + 右侧 Preview 面板',
      restartHint: '在 T3 Code 新建对应 Provider 线程后生效',
      detect(resolvedMap) {
        const t3Dir = join(env.homeDir, '.t3')
        const settingsPath = join(t3Dir, 'userdata', 'settings.json')
        const installed = existsSync(t3Dir) || env.appExists(['T3 Code (Beta).app', 'T3 Code.app'])
        const linked = ['claude', 'codex', 'cursor', 'opencode', 'antigravity']
          .map((id) => resolvedMap.get(id))
          .filter(Boolean)
        const installedLinked = linked.filter((a) => a.installed)
        const connectedLinked = installedLinked.filter((a) => a.connected)
        const connected = connectedLinked.length > 0
        const connectionState = !installed
          ? 'not_installed'
          : connectedLinked.length === 0
            ? 'disconnected'
            : connectedLinked.length === installedLinked.length
              ? 'connected'
              : 'partial'
        const previewCmd = `node "${join(env.rootDir, 'bin', 'grok-bot.js')}" ui --port 3845 --no-open`
        return {
          installed,
          connected,
          connectionState,
          canToggle: installedLinked.length > 0,
          configPath: settingsPath,
          linkedProviders: installedLinked.map((a) => ({ id: a.id, name: a.name, connected: a.connected })),
          statusDetail: !installed
            ? '未检测到 T3 Code'
            : !installedLinked.length
              ? '未检测到已安装的底层 Provider'
              : `已接入 ${connectedLinked.length}/${installedLinked.length} 个底层 Provider（${installedLinked.map((a) => `${a.name}:${a.connected ? '✓' : '✗'}`).join('、')}）`,
          manualHint: `T3 Code 右侧 Preview 面板启动命令：${previewCmd}（previewUrl: http://127.0.0.1:3845/）`,
        }
      },
      toggle(enabled, ctx) {
        const linkedIds = ['claude', 'codex', 'cursor', 'opencode', 'antigravity']
        const steps = []
        for (const id of linkedIds) {
          const def = ctx.defsMap.get(id)
          const status = def.detect(ctx.resolvedMap)
          if (!status.installed) continue
          const subSteps = def.toggle(enabled, ctx)
          steps.push(`[${def.name}] ${subSteps.join('；')}`)
        }
        if (!steps.length) {
          throw new Error('未检测到 T3 Code 可用的底层 Provider（Claude/Codex/Cursor/OpenCode/Antigravity）')
        }
        return steps
      },
    },

    {
      id: 'cursor',
      name: 'Cursor',
      category: 'ide',
      supportStatus: 'auto',
      frontendCapability: 'MCP 工具 + Web UI / TUI',
      restartHint: '在 Cursor 设置 → MCP 刷新或重启 Cursor 生效',
      detect() {
        const cursorDir = join(env.homeDir, '.cursor')
        const mcpPath = join(cursorDir, 'mcp.json')
        const installed = existsSync(cursorDir) || env.appExists(['Cursor.app'])
        const doc = readJsonSafe(mcpPath).doc
        const connected = Boolean(doc?.mcpServers?.['grok-bot'])
        return {
          installed,
          connected,
          connectionState: !installed ? 'not_installed' : connected ? 'connected' : 'disconnected',
          canToggle: true,
          configPath: mcpPath,
          statusDetail: !installed ? '未检测到 Cursor' : connected ? 'MCP 已接入' : '未接入',
          manualHint: '',
        }
      },
      toggle(enabled, { dryRun }) {
        const mcpPath = join(env.homeDir, '.cursor', 'mcp.json')
        if (enabled) {
          backupAndWriteJson(mcpPath, (doc) => {
            doc.mcpServers = doc.mcpServers || {}
            doc.mcpServers['grok-bot'] = { command: 'node', args: [env.mcpEntry] }
            return doc
          }, { dryRun })
          return [`备份并写入 ${mcpPath} (mcpServers.grok-bot)`]
        }
        if (existsSync(mcpPath)) {
          backupAndWriteJson(mcpPath, (doc) => {
            if (doc.mcpServers) delete doc.mcpServers['grok-bot']
            return doc
          }, { dryRun })
          return [`从 ${mcpPath} 移除 mcpServers.grok-bot`]
        }
        return ['Cursor mcp.json 不存在，无需更改']
      },
    },

    {
      id: 'opencode',
      name: 'OpenCode',
      category: 'cli',
      supportStatus: 'auto',
      frontendCapability: 'MCP 工具 + Web UI / TUI',
      restartHint: '重启 OpenCode 会话（或运行 opencode service restart）生效',
      detect() {
        const dir = join(env.homeDir, '.config', 'opencode')
        const cfgPath = join(dir, 'opencode.json')
        const installed = env.commandExists('opencode') || existsSync(dir)
        const doc = readJsonSafe(cfgPath).doc
        const entry = doc?.mcp?.['grok-bot']
        const connected = Boolean(entry && entry.enabled !== false)
        return {
          installed,
          connected,
          connectionState: !installed ? 'not_installed' : connected ? 'connected' : 'disconnected',
          canToggle: true,
          configPath: cfgPath,
          statusDetail: !installed ? '未检测到 OpenCode' : connected ? 'MCP 已接入' : '未接入',
          manualHint: '',
        }
      },
      toggle(enabled, { dryRun }) {
        const cfgPath = join(env.homeDir, '.config', 'opencode', 'opencode.json')
        if (enabled) {
          backupAndWriteJson(cfgPath, (doc) => {
            doc.mcp = doc.mcp || {}
            doc.mcp['grok-bot'] = {
              type: 'local',
              command: ['node', env.mcpEntry],
              enabled: true,
            }
            return doc
          }, { dryRun })
          return [`备份并写入 ${cfgPath} (mcp.grok-bot)`]
        }
        if (existsSync(cfgPath)) {
          backupAndWriteJson(cfgPath, (doc) => {
            if (doc.mcp) delete doc.mcp['grok-bot']
            return doc
          }, { dryRun })
          return [`从 ${cfgPath} 移除 mcp.grok-bot`]
        }
        return ['OpenCode 配置文件不存在，无需更改']
      },
    },

    {
      id: 'antigravity',
      name: 'Antigravity',
      category: 'desktop',
      supportStatus: 'auto',
      frontendCapability: 'MCP 工具 + T3 Code 内置调用 / Web UI',
      restartHint: '重开 Antigravity 会话生效',
      detect() {
        const targets = []
        const mainAgDir = join(env.homeDir, '.gemini', 'antigravity')
        if (existsSync(mainAgDir)) targets.push(join(mainAgDir, 'mcp_config.json'))
        const t3AgBase = join(env.homeDir, '.t3', 'userdata', 'providers', 'antigravity')
        if (existsSync(t3AgBase)) {
          for (const entry of readdirSync(t3AgBase, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue
            const cfgDir = join(t3AgBase, entry.name, 'config')
            if (existsSync(cfgDir) || existsSync(join(t3AgBase, entry.name, 'antigravity-acp'))) {
              targets.push(join(cfgDir, 'mcp_config.json'))
            }
          }
        }
        const installed = targets.length > 0
        const connectedCount = targets.filter((p) => Boolean(readJsonSafe(p).doc?.mcpServers?.['grok-bot'])).length
        const connected = connectedCount > 0
        const connectionState = !installed
          ? 'not_installed'
          : connectedCount === 0
            ? 'disconnected'
            : connectedCount === targets.length
              ? 'connected'
              : 'partial'
        return {
          installed,
          connected,
          connectionState,
          canToggle: installed,
          configPath: targets[0] || join(mainAgDir, 'mcp_config.json'),
          configPaths: targets,
          statusDetail: !installed
            ? '未检测到 Antigravity 配置目录'
            : connected
              ? `已接入 ${connectedCount}/${targets.length} 个配置`
              : `未接入（${targets.length} 个配置位置）`,
          manualHint: '',
        }
      },
      toggle(enabled, { dryRun }) {
        const status = this.detect()
        const targets = status.configPaths || []
        if (!targets.length) throw new Error('未检测到 Antigravity 配置目录')
        const steps = []
        for (const file of targets) {
          if (enabled) {
            backupAndWriteJson(file, (doc) => {
              doc.mcpServers = doc.mcpServers || {}
              doc.mcpServers['grok-bot'] = { command: 'node', args: [env.mcpEntry] }
              return doc
            }, { dryRun })
            steps.push(`写入 ${file}`)
          } else if (existsSync(file)) {
            backupAndWriteJson(file, (doc) => {
              if (doc.mcpServers) delete doc.mcpServers['grok-bot']
              return doc
            }, { dryRun })
            steps.push(`移除 ${file} 中的 grok-bot`)
          }
        }
        return steps.length ? steps : ['Antigravity 配置无需修改']
      },
    },

    {
      id: 'gemini',
      name: 'Gemini CLI',
      category: 'cli',
      supportStatus: 'auto',
      frontendCapability: 'MCP 工具 + Web UI / TUI',
      restartHint: '重开 Gemini CLI 会话生效',
      detect() {
        const cfgPath = join(env.homeDir, '.gemini', 'settings.json')
        const installed = env.commandExists('gemini') || existsSync(cfgPath)
        const doc = readJsonSafe(cfgPath).doc
        const connected = Boolean(doc?.mcpServers?.['grok-bot'])
        return {
          installed,
          connected,
          connectionState: !installed ? 'not_installed' : connected ? 'connected' : 'disconnected',
          canToggle: true,
          configPath: cfgPath,
          statusDetail: !installed ? '未检测到 Gemini CLI' : connected ? 'MCP 已接入' : '未接入',
          manualHint: '',
        }
      },
      toggle(enabled, { dryRun }) {
        const cfgPath = join(env.homeDir, '.gemini', 'settings.json')
        if (enabled) {
          backupAndWriteJson(cfgPath, (doc) => {
            doc.mcpServers = doc.mcpServers || {}
            doc.mcpServers['grok-bot'] = { command: 'node', args: [env.mcpEntry], timeout: 60000 }
            return doc
          }, { dryRun })
          return [`备份并写入 ${cfgPath} (mcpServers.grok-bot)`]
        }
        if (existsSync(cfgPath)) {
          backupAndWriteJson(cfgPath, (doc) => {
            if (doc.mcpServers) delete doc.mcpServers['grok-bot']
            return doc
          }, { dryRun })
          return [`从 ${cfgPath} 移除 mcpServers.grok-bot`]
        }
        return ['Gemini CLI settings.json 不存在，无需更改']
      },
    },

    {
      id: 'windsurf',
      name: 'Windsurf',
      category: 'ide',
      supportStatus: 'auto',
      frontendCapability: 'MCP 工具 + Web UI / TUI',
      restartHint: '在 Windsurf Cascade 刷新 MCP 或重启生效',
      detect() {
        const dir = join(env.homeDir, '.codeium', 'windsurf')
        const mcpPath = join(dir, 'mcp_config.json')
        const installed = existsSync(dir) || env.appExists(['Windsurf.app'])
        const doc = readJsonSafe(mcpPath).doc
        const connected = Boolean(doc?.mcpServers?.['grok-bot'])
        return {
          installed,
          connected,
          connectionState: !installed ? 'not_installed' : connected ? 'connected' : 'disconnected',
          canToggle: true,
          configPath: mcpPath,
          statusDetail: !installed ? '未检测到 Windsurf' : connected ? 'MCP 已接入' : '未接入',
          manualHint: '',
        }
      },
      toggle(enabled, { dryRun }) {
        const mcpPath = join(env.homeDir, '.codeium', 'windsurf', 'mcp_config.json')
        if (enabled) {
          backupAndWriteJson(mcpPath, (doc) => {
            doc.mcpServers = doc.mcpServers || {}
            doc.mcpServers['grok-bot'] = { command: 'node', args: [env.mcpEntry] }
            return doc
          }, { dryRun })
          return [`备份并写入 ${mcpPath} (mcpServers.grok-bot)`]
        }
        if (existsSync(mcpPath)) {
          backupAndWriteJson(mcpPath, (doc) => {
            if (doc.mcpServers) delete doc.mcpServers['grok-bot']
            return doc
          }, { dryRun })
          return [`从 ${mcpPath} 移除 mcpServers.grok-bot`]
        }
        return ['Windsurf mcp_config.json 不存在，无需更改']
      },
    },

    {
      id: 'kiro',
      name: 'Kiro',
      category: 'ide',
      supportStatus: 'auto',
      frontendCapability: 'MCP 工具 + Web UI / TUI',
      restartHint: '重开 Kiro MCP 连接或重启 Kiro 生效',
      detect() {
        const dir = join(env.homeDir, '.kiro')
        const mcpPath = join(dir, 'settings', 'mcp.json')
        const installed = existsSync(dir) || env.appExists(['Kiro.app'])
        const doc = readJsonSafe(mcpPath).doc
        const connected = Boolean(doc?.mcpServers?.['grok-bot'])
        return {
          installed,
          connected,
          connectionState: !installed ? 'not_installed' : connected ? 'connected' : 'disconnected',
          canToggle: true,
          configPath: mcpPath,
          statusDetail: !installed ? '未检测到 Kiro' : connected ? 'MCP 已接入' : '未接入',
          manualHint: '',
        }
      },
      toggle(enabled, { dryRun }) {
        const mcpPath = join(env.homeDir, '.kiro', 'settings', 'mcp.json')
        if (enabled) {
          backupAndWriteJson(mcpPath, (doc) => {
            doc.mcpServers = doc.mcpServers || {}
            doc.mcpServers['grok-bot'] = { command: 'node', args: [env.mcpEntry] }
            return doc
          }, { dryRun })
          return [`备份并写入 ${mcpPath} (mcpServers.grok-bot)`]
        }
        if (existsSync(mcpPath)) {
          backupAndWriteJson(mcpPath, (doc) => {
            if (doc.mcpServers) delete doc.mcpServers['grok-bot']
            return doc
          }, { dryRun })
          return [`从 ${mcpPath} 移除 mcpServers.grok-bot`]
        }
        return ['Kiro mcp.json 不存在，无需更改']
      },
    },

    {
      id: 'claude-desktop',
      name: 'Claude Desktop',
      category: 'desktop',
      supportStatus: 'auto',
      frontendCapability: '原生 MCP Apps 内嵌面板',
      restartHint: '完全退出 Claude Desktop（⌘Q）并重新打开生效',
      detect() {
        const cfgPath = join(desktopClaudeDir, 'claude_desktop_config.json')
        const installed = existsSync(desktopClaudeDir) || env.appExists(['Claude.app'])
        const doc = readJsonSafe(cfgPath).doc
        const connected = Boolean(doc?.mcpServers?.['grok-bot'])
        return {
          installed,
          connected,
          connectionState: !installed ? 'not_installed' : connected ? 'connected' : 'disconnected',
          canToggle: true,
          configPath: cfgPath,
          statusDetail: !installed ? '未检测到 Claude Desktop' : connected ? 'MCP 已接入' : '未接入',
          manualHint: '',
        }
      },
      toggle(enabled, { dryRun }) {
        const cfgPath = join(desktopClaudeDir, 'claude_desktop_config.json')
        if (enabled) {
          backupAndWriteJson(cfgPath, (doc) => {
            doc.mcpServers = doc.mcpServers || {}
            doc.mcpServers['grok-bot'] = { command: 'node', args: [env.mcpEntry] }
            return doc
          }, { dryRun })
          return [`备份并写入 ${cfgPath} (mcpServers.grok-bot)`]
        }
        if (existsSync(cfgPath)) {
          backupAndWriteJson(cfgPath, (doc) => {
            if (doc.mcpServers) delete doc.mcpServers['grok-bot']
            return doc
          }, { dryRun })
          return [`从 ${cfgPath} 移除 mcpServers.grok-bot`]
        }
        return ['Claude Desktop 配置不存在，无需更改']
      },
    },

    {
      id: 'zed',
      name: 'Zed',
      category: 'ide',
      supportStatus: 'manual',
      frontendCapability: 'MCP Context Server + Web UI / TUI',
      restartHint: '保存 settings.json 后自动热重载',
      detect() {
        const cfgPath = join(env.homeDir, '.config', 'zed', 'settings.json')
        const installed = existsSync(cfgPath) || env.appExists(['Zed.app']) || env.commandExists('zed')
        let connected = false
        if (existsSync(cfgPath)) {
          const text = readFileSync(cfgPath, 'utf8')
          connected = /"context_servers"\s*:[\s\S]*"grok-bot"\s*:/m.test(text)
        }
        const snippet = JSON.stringify({
          context_servers: {
            'grok-bot': {
              command: 'node',
              args: [env.mcpEntry],
            },
          },
        }, null, 2)
        return {
          installed,
          connected,
          connectionState: !installed ? 'not_installed' : connected ? 'connected' : 'disconnected',
          canToggle: false,
          configPath: cfgPath,
          statusDetail: !installed ? '未检测到 Zed' : connected ? '已在 context_servers 接入' : '含 JSONC 注释，请按下方片段手动添加',
          manualHint: snippet,
        }
      },
      toggle() {
        throw new Error('Zed settings.json 包含 JSONC 注释，为避免破坏注释请手动将 context_servers 片段加入 ~/.config/zed/settings.json。')
      },
    },

    {
      id: 'aider',
      name: 'Aider',
      category: 'cli',
      supportStatus: 'unsupported',
      frontendCapability: '仅 CLI 配合（grok-bot ask / ui）',
      restartHint: '',
      detect() {
        const installed = env.commandExists('aider')
        return {
          installed,
          connected: false,
          connectionState: !installed ? 'not_installed' : 'unsupported',
          canToggle: false,
          configPath: '',
          statusDetail: !installed ? '未检测到 Aider' : '纯 CLI 编码工具暂不支持 MCP 自动接入',
          manualHint: `可在终端配合运行：node "${join(env.rootDir, 'bin', 'grok-bot.js')}" list 或 grok-bot ui`,
        }
      },
      toggle() {
        throw new Error('Aider 暂不支持 MCP 自动接入，请直接配合 grok-bot CLI 或 Web UI 使用。')
      },
    },
  ]
}

export function scanLocalAgents(options = {}) {
  const env = createEnv(options)
  const defs = buildDefinitions(env)
  const defsMap = new Map(defs.map((d) => [d.id, d]))
  const resolvedMap = new Map()
  const agents = []

  for (const def of defs) {
    if (def.linkedIds) continue
    const result = {
      id: def.id,
      name: def.name,
      category: def.category,
      supportStatus: def.supportStatus,
      frontendCapability: def.frontendCapability,
      restartHint: def.restartHint,
      ...def.detect(resolvedMap),
    }
    resolvedMap.set(def.id, result)
    agents.push(result)
  }

  for (const def of defs) {
    if (!def.linkedIds) continue
    const result = {
      id: def.id,
      name: def.name,
      category: def.category,
      supportStatus: def.supportStatus,
      linkedIds: def.linkedIds,
      frontendCapability: def.frontendCapability,
      restartHint: def.restartHint,
      ...def.detect(resolvedMap),
    }
    resolvedMap.set(def.id, result)
    agents.push(result)
  }

  const order = new Map(defs.map((d, i) => [d.id, i]))
  agents.sort((a, b) => order.get(a.id) - order.get(b.id))

  const installedList = agents.filter((a) => a.installed)
  const summary = {
    total: agents.length,
    installed: installedList.length,
    autoSupported: installedList.filter((a) => a.supportStatus === 'auto').length,
    manualSupported: installedList.filter((a) => a.supportStatus === 'manual').length,
    connected: installedList.filter((a) => a.connected).length,
  }

  return {
    scannedAt: Date.now(),
    root: env.rootDir,
    auth: options.auth || getAuthStatus(),
    summary,
    agents,
    _defsMap: defsMap,
    _resolvedMap: resolvedMap,
  }
}

function stripInternal(scan) {
  const { _defsMap, _resolvedMap, ...pub } = scan
  return pub
}

export function toggleAgentIntegration(id, enabled, options = {}) {
  const targetId = String(id || '').trim().toLowerCase()
  const dryRun = Boolean(options.dryRun)
  const env = createEnv(options)
  const preScan = scanLocalAgents(options)
  const def = preScan._defsMap.get(targetId)
  if (!def) {
    throw new Error(`未知 Agent 工具：${id}`)
  }
  const current = preScan._resolvedMap.get(targetId)
  if (!current.installed && !options.force) {
    return {
      ok: false,
      id: targetId,
      enabled: Boolean(enabled),
      dryRun,
      skipped: true,
      reason: `本机未检测到 ${def.name}`,
      steps: [],
      restartHint: def.restartHint,
      agent: current,
      scan: stripInternal(preScan),
    }
  }
  if (!current.canToggle) {
    if (def.supportStatus !== 'auto') {
      def.toggle(Boolean(enabled), {
        dryRun,
        defsMap: preScan._defsMap,
        resolvedMap: preScan._resolvedMap,
      })
    }
    throw new Error(current.statusDetail || `${def.name} 当前不可自动切换`)
  }
  const steps = def.toggle(Boolean(enabled), {
    dryRun,
    defsMap: preScan._defsMap,
    resolvedMap: preScan._resolvedMap,
  })
  const postScan = scanLocalAgents(options)
  return {
    ok: true,
    id: targetId,
    enabled: Boolean(enabled),
    dryRun,
    steps,
    restartHint: def.restartHint,
    agent: postScan._resolvedMap.get(targetId),
    scan: stripInternal(postScan),
  }
}

export function toggleAllDetectedAgents(enabled, options = {}) {
  const dryRun = Boolean(options.dryRun)
  const preScan = scanLocalAgents(options)
  const results = []
  for (const agent of preScan.agents) {
    if (!agent.installed || !agent.canToggle || agent.linkedIds) continue
    try {
      const res = toggleAgentIntegration(agent.id, enabled, options)
      results.push({
        id: res.id,
        name: agent.name,
        ok: res.ok,
        enabled: res.enabled,
        dryRun: res.dryRun,
        steps: res.steps,
        restartHint: res.restartHint,
      })
    } catch (err) {
      results.push({
        id: agent.id,
        name: agent.name,
        ok: false,
        enabled: Boolean(enabled),
        dryRun,
        error: err.message || String(err),
      })
    }
  }
  const postScan = scanLocalAgents(options)
  return {
    ok: results.every((r) => r.ok),
    enabled: Boolean(enabled),
    dryRun,
    results,
    scan: stripInternal(postScan),
  }
}

export function publicScanLocalAgents(options = {}) {
  return stripInternal(scanLocalAgents(options))
}
