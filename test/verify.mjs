import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { publicScanLocalAgents, toggleAgentIntegration, toggleAllDetectedAgents } from '../lib/agents.js'
import { registerDshWebRoutes } from '../lib/dsh-web.js'
import { listBots, listSessionMessages, normalizeAttachmentPath, resolveBot } from '../lib/host.js'
import { listJobsForBot, openJob, showJob } from '../lib/inbox.js'
import { createToolRegistry, UI_PANEL_MIME, UI_PANEL_URI } from '../lib/tools.js'
import { startWebServer } from '../lib/web-server.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

function encodeEntry(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64')
}

test('manifest JSON files are valid', () => {
  const files = [
    'package.json',
    '.mcp.json',
    '.claude-plugin/plugin.json',
    '.claude-plugin/marketplace.json',
    '.zcode-plugin/plugin.json',
    '.codex-plugin/plugin.json',
    '.codex-plugin/mcp.json',
    '.cursor-plugin/plugin.json',
    '.agents/plugins/marketplace.json',
    'marketplace.json',
    'locale/zh.json',
    'locale/en.json',
  ]
  for (const rel of files) {
    const raw = readFileSync(join(ROOT, rel), 'utf8')
    const parsed = JSON.parse(raw)
    assert.ok(parsed && typeof parsed === 'object', `${rel} should parse as JSON object`)
  }
})

test('listBots, resolveBot, listSessionMessages and inbox job filtering', async () => {
  const origFetch = globalThis.fetch
  const auth = { accessToken: 'tok', machineId: 'mach', clientVersion: '0.78.1' }
  const sampleBots = [
    {
      id: 'b_old',
      agentId: 'uuid-old',
      name: 'AlphaBot',
      kind: 'GROK_BOT_AGENT_KIND_USER',
      description: 'First bot',
      avatarShape: 'wedge',
      avatarColor: '#111111',
      updatedAtMs: '1000',
      createdAtMs: '500',
    },
    {
      id: 'b_team',
      agentId: 'uuid-team',
      name: 'SecTeam',
      kind: 'GROK_BOT_AGENT_KIND_ROOM',
      description: 'Team room',
      memberAgentIds: ['uuid-old'],
      updatedAtMs: '2000',
      createdAtMs: '600',
    },
  ]
  const sampleEntries = [
    { seq: '1', body: encodeEntry({ kind: 'message', role: 'user', content: 'hi', timestampMs: 100 }) },
    { seq: '2', body: encodeEntry({ kind: 'send-message', message: { content: '正在处理' }, timestampMs: 200 }) },
    { seq: '3', body: encodeEntry({ kind: 'send-message', message: { type: 'text', content: 'A'.repeat(2000), images: [{ url: 'file:///home/box/agent-data/agents/uuid-old/assets/pic.png', alt: '截图' }] }, timestampMs: 300 }) },
    { seq: '4', body: encodeEntry({ kind: 'send-message', message: { type: 'attachment', url: 'file:///home/box/agent-data/agents/uuid-old/assets/report.html', file_name: 'report.html' }, timestampMs: 400 }) },
    { seq: '5', body: encodeEntry({ kind: 'user-attachment', file_path: '/home/box/agent-data/agents/uuid-old/uploads/in.jpg', file_name: 'in.jpg', timestampMs: 500 }) },
  ]

  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/ListGrokBotAgents')) {
      return new Response(JSON.stringify({ agents: sampleBots }), { status: 200 })
    }
    if (String(url).endsWith('/ListGrokBotTranscriptEntries')) {
      return new Response(JSON.stringify({ entries: sampleEntries }), { status: 200 })
    }
    throw new Error(`Unexpected fetch: ${url}`)
  }

  try {
    const bots = await listBots(auth)
    assert.equal(bots.length, 2)
    assert.equal(bots[0].id, 'uuid-team')
    assert.equal(bots[0].kind, 'team')
    assert.deepEqual(bots[0].memberAgentIds, ['uuid-old'])
    assert.equal(bots[1].id, 'uuid-old')
    assert.equal(bots[1].shortId, 'b_old')
    assert.equal(bots[1].avatarShape, 'wedge')
    assert.equal(bots[1].description, 'First bot')

    assert.equal(resolveBot(bots, 'b_old').id, 'uuid-old')
    assert.equal(resolveBot(bots, 'alphabot').id, 'uuid-old')
    assert.throws(() => resolveBot(bots, 'missing'), /没有找到/)

    assert.equal(normalizeAttachmentPath('file:///home/box/agent-data/agents/a/x.png'), '/home/box/agent-data/agents/a/x.png')
    assert.throws(() => normalizeAttachmentPath('/etc/passwd'), /不支持的附件路径/)
    assert.throws(() => normalizeAttachmentPath('/home/box/agent-data/../secret'), /不支持的附件路径/)

    const fullMsgs = await listSessionMessages(auth, 'uuid-old', { limit: 10 })
    assert.equal(fullMsgs.length, 5)
    assert.equal(fullMsgs[1].isProgress, true)
    assert.equal(fullMsgs[2].text.length, 2000)
    assert.equal(fullMsgs[2].images[0].isImage, true)
    assert.equal(fullMsgs[2].images[0].path, '/home/box/agent-data/agents/uuid-old/assets/pic.png')
    assert.equal(fullMsgs[3].role, 'bot')
    assert.equal(fullMsgs[3].attachments[0].fileName, 'report.html')
    assert.equal(fullMsgs[4].role, 'user')
    assert.equal(fullMsgs[4].attachments[0].isImage, true)

    const deltaMsgs = await listSessionMessages(auth, 'uuid-old', { afterSeq: 2, maxChars: 100 })
    assert.equal(deltaMsgs.length, 3)
    assert.equal(deltaMsgs[0].seq, 3)
    assert.equal(deltaMsgs[0].text.length, 101)

    const job = openJob(bots[1])
    assert.equal(listJobsForBot('uuid-old').some((j) => j.waitId === job.waitId), true)
    assert.equal(showJob(job).id, 'uuid-old')
  } finally {
    globalThis.fetch = origFetch
  }
})

test('agent scanner and toggle engine work safely in isolated temp sandbox', () => {
  const sandboxHome = mkdtempSync(join(tmpdir(), 'grok-bot-agents-'))
  try {
    // 准备模拟的本机各工具配置（带原有 MCP server 与注释）
    writeFileSync(join(sandboxHome, '.claude.json'), JSON.stringify({
      mcpServers: { playwright: { command: 'npx', args: ['playwright'] } },
    }, null, 2))
    mkdirSync(join(sandboxHome, '.claude'), { recursive: true })

    mkdirSync(join(sandboxHome, '.codex'), { recursive: true })
    writeFileSync(
      join(sandboxHome, '.codex', 'config.toml'),
      '[mcp_servers.other]\ncommand = "echo"\n\n[plugins."grok-bot@lniosy-grok-bot"]\nenabled = true\n',
    )

    mkdirSync(join(sandboxHome, '.zcode', 'cli'), { recursive: true })
    writeFileSync(join(sandboxHome, '.zcode', 'cli', 'config.json'), JSON.stringify({
      plugins: { enabledPlugins: { 'pdf@zcode-plugins-official': true } },
      mcp: { servers: { existing: { type: 'stdio', command: 'echo', args: [] } } },
    }, null, 2))

    mkdirSync(join(sandboxHome, '.cursor'), { recursive: true })
    writeFileSync(join(sandboxHome, '.cursor', 'mcp.json'), JSON.stringify({
      mcpServers: { mysql: { command: 'mysql-mcp' } },
    }, null, 2))

    mkdirSync(join(sandboxHome, '.config', 'opencode'), { recursive: true })
    writeFileSync(join(sandboxHome, '.config', 'opencode', 'opencode.json'), JSON.stringify({
      mcp: { pencil: { type: 'local', command: ['pencil'], enabled: true } },
    }, null, 2))

    mkdirSync(join(sandboxHome, '.gemini', 'antigravity'), { recursive: true })
    writeFileSync(join(sandboxHome, '.gemini', 'antigravity', 'mcp_config.json'), JSON.stringify({
      mcpServers: {},
    }, null, 2))
    mkdirSync(join(sandboxHome, '.t3', 'userdata', 'providers', 'antigravity', 'acct1', 'config'), { recursive: true })
    writeFileSync(
      join(sandboxHome, '.t3', 'userdata', 'providers', 'antigravity', 'acct1', 'config', 'mcp_config.json'),
      JSON.stringify({ mcpServers: {} }, null, 2),
    )

    writeFileSync(join(sandboxHome, '.gemini', 'settings.json'), JSON.stringify({
      mcpServers: { pencil: { command: 'pencil', args: [] } },
    }, null, 2))

    mkdirSync(join(sandboxHome, '.codeium', 'windsurf'), { recursive: true })
    writeFileSync(join(sandboxHome, '.codeium', 'windsurf', 'mcp_config.json'), JSON.stringify({
      mcpServers: { ws_other: { command: 'x' } },
    }, null, 2))

    mkdirSync(join(sandboxHome, '.kiro', 'settings'), { recursive: true })
    writeFileSync(join(sandboxHome, '.kiro', 'settings', 'mcp.json'), JSON.stringify({
      mcpServers: { k_other: { command: 'y' } },
    }, null, 2))

    mkdirSync(join(sandboxHome, 'Library', 'Application Support', 'Claude'), { recursive: true })
    writeFileSync(
      join(sandboxHome, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'),
      JSON.stringify({ mcpServers: {} }, null, 2),
    )

    mkdirSync(join(sandboxHome, '.config', 'zed'), { recursive: true })
    const zedOriginal = '// Zed settings comment\n{\n  "theme": "One Dark"\n}\n'
    writeFileSync(join(sandboxHome, '.config', 'zed', 'settings.json'), zedOriginal)

    mkdirSync(join(sandboxHome, '.dsh', 'profiles', 'desktop'), { recursive: true })
    writeFileSync(join(sandboxHome, '.dsh', 'profiles', 'desktop', 'package.json'), JSON.stringify({
      name: 'dsh-profile-desktop',
      dependencies: {},
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }, null, 2))

    const opts = {
      homeDir: sandboxHome,
      rootDir: ROOT,
      dshHome: join(sandboxHome, '.dsh'),
      platform: 'darwin',
      appData: '',
      commandExists: (cmd) => cmd === 'aider',
      appExists: () => false,
      auth: { ok: true, source: 'test', clientVersion: '1.3.0' },
    }

    const initial = publicScanLocalAgents(opts)
    assert.equal(initial.summary.total, 14)
    assert.equal(initial.summary.installed, 14)
    const byId = new Map(initial.agents.map((a) => [a.id, a]))
    assert.equal(byId.get('codex').connected, true)
    assert.equal(byId.get('t3code').connectionState, 'partial')
    assert.equal(byId.get('zed').supportStatus, 'manual')
    assert.equal(byId.get('zed').canToggle, false)
    assert.equal(byId.get('aider').supportStatus, 'unsupported')
    assert.equal(byId.get('aider').canToggle, false)

    // Zed 和 Aider 不允许自动修改
    assert.throws(() => toggleAgentIntegration('zed', true, opts), /手动/)
    assert.throws(() => toggleAgentIntegration('aider', true, opts), /不支持/)
    assert.equal(readFileSync(join(sandboxHome, '.config', 'zed', 'settings.json'), 'utf8'), zedOriginal)

    // DSH dryRun 预览
    const dshDry = toggleAgentIntegration('dsh', true, { ...opts, dryRun: true })
    assert.equal(dshDry.ok, true)
    assert.equal(dshDry.steps.length > 0, true)

    // 开关 Claude / Codex / ZCode / Cursor / OpenCode / Antigravity / Gemini / Windsurf / Kiro / Claude Desktop
    for (const id of ['claude', 'zcode', 'cursor', 'opencode', 'antigravity', 'gemini', 'windsurf', 'kiro', 'claude-desktop']) {
      const onRes = toggleAgentIntegration(id, true, opts)
      assert.equal(onRes.ok, true, `${id} enable should succeed`)
      assert.equal(onRes.agent.connected, true, `${id} should report connected after enable`)
    }

    // 确认保留已有配置并创建备份
    const claudeDoc = JSON.parse(readFileSync(join(sandboxHome, '.claude.json'), 'utf8'))
    assert.ok(claudeDoc.mcpServers.playwright, 'existing claude MCP must stay intact')
    assert.ok(claudeDoc.mcpServers['grok-bot'], 'grok-bot MCP should be added')
    assert.equal(existsSync(join(sandboxHome, '.claude', 'skills', 'grok-bot', 'SKILL.md')), true)

    const ocDoc = JSON.parse(readFileSync(join(sandboxHome, '.config', 'opencode', 'opencode.json'), 'utf8'))
    assert.equal(ocDoc.mcp['grok-bot'].type, 'local')
    assert.equal(Array.isArray(ocDoc.mcp['grok-bot'].command), true)
    assert.ok(ocDoc.mcp.pencil)

    // Antigravity 两处配置均应写入
    const agT3Doc = JSON.parse(readFileSync(join(sandboxHome, '.t3', 'userdata', 'providers', 'antigravity', 'acct1', 'config', 'mcp_config.json'), 'utf8'))
    assert.ok(agT3Doc.mcpServers['grok-bot'])

    // 备份文件检查
    assert.equal(readdirSync(join(sandboxHome, '.cursor')).some((f) => f.startsWith('mcp.json.bak-')), true)

    // T3 Code 此时关联的 5 个 Provider 全部已接入
    const midScan = publicScanLocalAgents(opts)
    assert.equal(midScan.agents.find((a) => a.id === 't3code').connectionState, 'connected')

    // 关闭 Codex（应移除 mcp 节并将插件节设为 enabled = false，同时保留 mcp_servers.other）
    const codexOff = toggleAgentIntegration('codex', false, opts)
    assert.equal(codexOff.agent.connected, false)
    const codexTomlAfterOff = readFileSync(join(sandboxHome, '.codex', 'config.toml'), 'utf8')
    assert.equal(codexTomlAfterOff.includes('[mcp_servers.other]'), true)
    assert.equal(codexTomlAfterOff.includes('enabled = false'), true)

    // 重新开启 Codex
    const codexOn = toggleAgentIntegration('codex', true, opts)
    assert.equal(codexOn.agent.connected, true)
    const codexTomlAfterOn = readFileSync(join(sandboxHome, '.codex', 'config.toml'), 'utf8')
    assert.equal(codexTomlAfterOn.includes('[mcp_servers.grok-bot]'), true)
    assert.equal(codexTomlAfterOn.includes('enabled = true'), true)

    // 通过 T3 Code 开关全部关闭其关联 Provider
    const t3Off = toggleAgentIntegration('t3code', false, opts)
    assert.equal(t3Off.agent.connectionState, 'disconnected')

    // 批量开关（排除 dsh 因为 sandbox 里跳过 pnpm）
    const batchOff = toggleAllDetectedAgents(false, { ...opts, dryRun: true })
    assert.equal(batchOff.ok, true)
  } finally {
    rmSync(sandboxHome, { recursive: true, force: true })
  }
})

test('mcp-server supports NDJSON, 16 tools, MCP Apps UI resource and prompts', async () => {
  const child = spawn(process.execPath, [join(ROOT, 'lib', 'mcp-server.js')], {
    cwd: ROOT,
    stdio: ['pipe', 'pipe', 'pipe'],
  })

  const responses = []
  let buf = ''
  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8')
    for (;;) {
      const idx = buf.indexOf('\n')
      if (idx < 0) break
      const line = buf.slice(0, idx).trim()
      buf = buf.slice(idx + 1)
      if (line) responses.push(JSON.parse(line))
    }
  })

  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2026-01-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'resources/list' },
    { jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: UI_PANEL_URI } },
    { jsonrpc: '2.0', id: 5, method: 'prompts/list' },
    { jsonrpc: '2.0', id: 6, method: 'prompts/get', params: { name: 'grok-bots' } },
  ]
  for (const req of requests) {
    child.stdin.write(`${JSON.stringify(req)}\n`)
  }
  child.stdin.end()

  await new Promise((resolveExit, rejectExit) => {
    child.once('error', rejectExit)
    child.once('close', (code) => (code === 0 ? resolveExit() : rejectExit(new Error(`exit ${code}`))))
  })

  const byId = new Map(responses.map((r) => [r.id, r]))
  assert.equal(byId.get(1).result.protocolVersion, '2026-01-26')

  const tools = byId.get(2).result.tools
  assert.equal(tools.length, 18)
  const panelTool = tools.find((t) => t.name === 'grok_bot_panel')
  assert.equal(panelTool._meta.ui.resourceUri, UI_PANEL_URI)
  const scanTool = tools.find((t) => t.name === 'grok_bot_agents_scan')
  assert.equal(scanTool._meta.ui.resourceUri, UI_PANEL_URI)
  const appTool = tools.find((t) => t.name === 'grok_bot_session_messages')
  assert.deepEqual(appTool._meta.ui.visibility, ['app'])
  const toggleTool = tools.find((t) => t.name === 'grok_bot_agent_toggle')
  assert.deepEqual(toggleTool._meta.ui.visibility, ['app'])

  for (const toolName of ['grok_bot_ask', 'grok_bot_computer']) {
    const tool = tools.find((t) => t.name === toolName)
    assert.ok(tool, `${toolName} should be listed in MCP tools`)
    const items = tool.inputSchema?.properties?.attachments?.items
    assert.equal(items?.type, 'object')
    assert.equal(items?.additionalProperties, true)
    assert.equal(items?.properties?.path?.type, 'string')
    assert.equal(items?.properties?.name?.type, 'string')
    assert.deepEqual(items?.required, ['path'])
    assert.equal(Object.hasOwn(items?.properties?.path || {}, 'required'), false)
  }

  const resources = byId.get(3).result.resources
  assert.equal(resources.some((r) => r.uri === UI_PANEL_URI && r.mimeType === UI_PANEL_MIME), true)

  const panelContent = byId.get(4).result.contents[0]
  assert.equal(panelContent.mimeType, UI_PANEL_MIME)
  assert.equal(/<[^>]*\son[a-z]+\s*=/i.test(panelContent.text), false, 'panel.html must not contain inline event handlers')
  assert.equal(/<script[^>]*\ssrc=/i.test(panelContent.text), false, 'panel.html must not load external scripts')
  assert.equal(/<link[^>]*\shref=/i.test(panelContent.text), false, 'panel.html must not load external stylesheets')
  assert.match(panelContent.text, /\[hidden\]\s*\{\s*display\s*:\s*none\s*!important\s*;?\s*\}/i)
  assert.equal(/<[^>]*\bhidden\b[^>]*style="[^"]*display\s*:/i.test(panelContent.text), false, 'hidden element must not have inline display style')
  assert.equal(/<[^>]*style="[^"]*display\s*:[^"]*"[^>]*\bhidden\b/i.test(panelContent.text), false, 'inline display style must not coexist with hidden')
  assert.equal(panelContent.text.includes('botsWorkspace.style.display'), false)
  assert.equal(panelContent.text.includes('chatPane.style.display'), false)
  assert.equal(panelContent.text.includes('__PANEL_APP_VERSION__'), false, 'panel.html version placeholder must be replaced')
  assert.equal(panelContent.text.includes(PKG.version), true)

  assert.equal(byId.get(5).result.prompts.length, 3)
  assert.equal(byId.get(6).result.messages.length, 1)
})

test('codex-mcp keeps Content-Length framing compatibility', async () => {
  const child = spawn(process.execPath, [join(ROOT, 'lib', 'codex-mcp.js')], {
    cwd: ROOT,
    stdio: ['pipe', 'pipe', 'pipe'],
  })

  let out = Buffer.alloc(0)
  child.stdout.on('data', (chunk) => {
    out = Buffer.concat([out, chunk])
  })

  const req = JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'ping' })
  child.stdin.write(`Content-Length: ${Buffer.byteLength(req)}\r\n\r\n${req}`)
  child.stdin.end()

  await new Promise((resolveExit, rejectExit) => {
    child.once('error', rejectExit)
    child.once('close', (code) => (code === 0 ? resolveExit() : rejectExit(new Error(`exit ${code}`))))
  })

  const text = out.toString('utf8')
  assert.match(text, /^Content-Length: \d+\r\n\r\n/)
  const payload = JSON.parse(text.split('\r\n\r\n')[1])
  assert.equal(payload.id, 9)
  assert.deepEqual(payload.result, {})
})

test('web-server serves panel HTML, Streamable HTTP MCP, agent endpoints and Origin checks', async () => {
  let mockConnected = false
  const buildMockScan = () => ({
    scannedAt: 1,
    root: ROOT,
    auth: { ok: true, source: 'test', clientVersion: '1.3.0' },
    summary: { total: 1, installed: 1, autoSupported: 1, manualSupported: 0, connected: mockConnected ? 1 : 0 },
    agents: [{ id: 'cursor', name: 'Cursor', installed: true, supportStatus: 'auto', canToggle: true, connected: mockConnected, connectionState: mockConnected ? 'connected' : 'disconnected', statusDetail: 'mock', frontendCapability: 'mock' }],
  })
  const handle = await startWebServer({
    port: 0,
    extraDeps: {
      loadAuth: () => ({ accessToken: 't', machineId: 'm', clientVersion: '0.78.1' }),
      listBots: async () => [{ id: 'bot-1', shortId: 'b1', name: 'DemoBot', kind: 'bot', description: 'demo' }],
      listSessionMessages: async () => [],
      readAttachmentBytes: async (_auth, { path }) => ({
        path,
        buffer: Buffer.from(path.endsWith('.html') ? '<h1>hi</h1>' : 'PNGDATA'),
        mime: path.endsWith('.html') ? 'text/html; charset=utf-8' : 'image/png',
        totalSize: 7,
      }),
      uploadAttachmentBuffer: async (_auth, { fileName, buffer }) => ({
        path: `/home/box/agent-data/agents/bot-1/uploads/${fileName}`,
        name: fileName,
        size: buffer.length,
        mime: 'image/png',
      }),
      scanLocalAgents: buildMockScan,
      toggleAgentIntegration: (id, enabled) => {
        mockConnected = Boolean(enabled)
        return { ok: true, id, enabled: mockConnected, steps: ['mock'], restartHint: 'restart', scan: buildMockScan() }
      },
    },
  })
  try {
    const htmlRes = await fetch(`${handle.url}/`)
    assert.equal(htmlRes.status, 200)
    const html = await htmlRes.text()
    assert.equal(html.includes('window.__GROK_BOT_HTTP_BASE__="/api";'), true)
    assert.equal(html.includes(`window.__GROK_BOT_VERSION__=${JSON.stringify(PKG.version)};`), true)
    assert.equal(html.includes('__PANEL_APP_VERSION__'), false)

    const favRes = await fetch(`${handle.url}/favicon.ico`)
    assert.equal(favRes.status, 200)
    const favText = await favRes.text()
    assert.equal(favText.includes('<svg'), true)

    const mcpRes = await fetch(`${handle.url}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    assert.equal(mcpRes.status, 200)
    const mcpDoc = await mcpRes.json()
    assert.equal(mcpDoc.result.tools.length, 18)

    const pngRes = await fetch(`${handle.url}/api/attachment?bot=bot-1&path=${encodeURIComponent('/home/box/agent-data/agents/bot-1/assets/a.png')}&name=a.png`)
    assert.equal(pngRes.status, 200)
    assert.equal(pngRes.headers.get('content-type'), 'image/png')
    assert.match(pngRes.headers.get('content-disposition'), /^inline;/)
    assert.equal(pngRes.headers.get('x-content-type-options'), 'nosniff')

    const htmlAttRes = await fetch(`${handle.url}/api/attachment?bot=bot-1&path=${encodeURIComponent('/home/box/agent-data/agents/bot-1/assets/a.html')}&name=a.html`)
    assert.equal(htmlAttRes.status, 200)
    assert.match(htmlAttRes.headers.get('content-disposition'), /^attachment;/)
    assert.equal(htmlAttRes.headers.get('content-security-policy'), 'sandbox')

    const upRes = await fetch(`${handle.url}/api/upload?bot=bot-1&name=pic.png`, {
      method: 'POST',
      headers: { 'content-type': 'image/png' },
      body: Buffer.from('hello-png'),
    })
    assert.equal(upRes.status, 200)
    const upDoc = await upRes.json()
    assert.equal(upDoc.attachment.path, '/home/box/agent-data/agents/bot-1/uploads/pic.png')

    const evilUp = await fetch(`${handle.url}/api/upload?bot=bot-1&name=pic.png`, {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
      body: Buffer.from('x'),
    })
    assert.equal(evilUp.status, 403)

    const agentsRes = await fetch(`${handle.url}/api/agents`)
    assert.equal(agentsRes.status, 200)
    const agentsDoc = await agentsRes.json()
    assert.equal(agentsDoc.agents[0].connected, false)

    const toggleRes = await fetch(`${handle.url}/api/agents/toggle`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agent: 'cursor', enabled: true }),
    })
    assert.equal(toggleRes.status, 200)
    const toggleDoc = await toggleRes.json()
    assert.equal(toggleDoc.scan.summary.connected, 1)

    const evilToggle = await fetch(`${handle.url}/api/agents/toggle`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: JSON.stringify({ agent: 'cursor', enabled: false }),
    })
    assert.equal(evilToggle.status, 403)

    const okRpc = await fetch(`${handle.url}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tool: 'grok_bot_list', args: {} }),
    })
    assert.equal(okRpc.status, 200)
    const okData = await okRpc.json()
    assert.equal(okData.result.bots[0].name, 'DemoBot')

    const panelDefaultRpc = await fetch(`${handle.url}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tool: 'grok_bot_panel', args: {} }),
    })
    assert.equal(panelDefaultRpc.status, 200)
    const panelDefaultData = await panelDefaultRpc.json()
    assert.equal(panelDefaultData.result.explicitSelection, false)
    assert.equal(panelDefaultData.result.selectedBot.name, 'DemoBot')

    const panelExplicitRpc = await fetch(`${handle.url}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tool: 'grok_bot_panel', args: { bot: 'DemoBot' } }),
    })
    assert.equal(panelExplicitRpc.status, 200)
    const panelExplicitData = await panelExplicitRpc.json()
    assert.equal(panelExplicitData.result.explicitSelection, true)
    assert.equal(panelExplicitData.result.selectedBot.id, 'bot-1')

    const badTool = await fetch(`${handle.url}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tool: 'not_a_real_tool', args: {} }),
    })
    assert.equal(badTool.status, 404)

    const evilOrigin = await fetch(`${handle.url}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: JSON.stringify({ tool: 'grok_bot_list', args: {} }),
    })
    assert.equal(evilOrigin.status, 403)
  } finally {
    await handle.close()
  }
})

test('DSH web routes (including /grok-bot/api/agents) and client slots register cleanly', async () => {
  const routes = new Map()
  const mockCtx = {
    inject(deps, cb) {
      assert.deepEqual(deps, ['webServer'])
      cb({
        get: (name) => name === 'webServer' ? {
          register(route) {
            routes.set(route.path, route)
            return () => routes.delete(route.path)
          },
        } : null,
        effect() {},
      })
    },
  }
  registerDshWebRoutes(mockCtx, {
    loadAuth: () => ({ accessToken: 't', machineId: 'm', clientVersion: '0.78.1' }),
    listBots: async () => [{ id: 'b1', name: 'Bot1', kind: 'bot' }],
    scanLocalAgents: () => ({ summary: { total: 1, installed: 1, autoSupported: 1, manualSupported: 0, connected: 1 }, agents: [] }),
  })
  assert.equal(routes.has('/grok-bot/ui'), true)
  assert.equal(routes.has('/grok-bot/api/rpc'), true)
  assert.equal(routes.has('/grok-bot/api/status'), true)
  assert.equal(routes.has('/grok-bot/api/agents'), true)
  assert.equal(routes.has('/grok-bot/api/agents/toggle'), true)
  assert.equal(routes.has('/grok-bot/api/attachment'), true)
  assert.equal(routes.has('/grok-bot/api/upload'), true)

  let uiHtml = ''
  routes.get('/grok-bot/ui').handler({}, {
    statusCode: 0,
    setHeader() {},
    end(body) { uiHtml = body },
  })
  assert.equal(uiHtml.includes('window.__GROK_BOT_HTTP_BASE__="/grok-bot/api";'), true)

  let agentsJson = ''
  await routes.get('/grok-bot/api/agents').handler({}, {
    statusCode: 0,
    setHeader() {},
    end(body) { agentsJson = body },
  })
  assert.equal(JSON.parse(agentsJson).summary.connected, 1)

  const clientCode = readFileSync(join(ROOT, 'lib', 'dsh-client.js'), 'utf8')
  const registeredSlots = []
  let loadedModule = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(entry) { loadedModule = entry },
      },
    },
    document: {
      getElementById: () => null,
      head: { appendChild: () => {} },
      documentElement: { appendChild: () => {} },
      createElement: () => ({}),
    },
  }
  vm.runInNewContext(clientCode, sandbox)
  assert.equal(loadedModule.id, 'dsh-tool-grok-bot')

  const mockReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    Fragment: 'Fragment',
    useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useRef: (v) => ({ current: v }),
  }
  const modExports = loadedModule.factory((id) => {
    assert.equal(id, 'react')
    return mockReact
  })
  assert.equal(modExports.name, 'dsh-tool-grok-bot')
  modExports.apply({
    effect: (fn) => fn(),
    slots: {
      inject: (_slot, fn) => fn(),
      register: (meta, comp) => { registeredSlots.push({ meta, comp }); return () => {} },
    },
  })

  assert.equal(registeredSlots.some((s) => s.meta.name === 'sidebar.panellist' && s.meta.id === 'grok-bot'), true)
  assert.equal(registeredSlots.some((s) => s.meta.name === 'main' && s.meta.key === 'grok-bot'), true)
  assert.equal(registeredSlots.some((s) => s.meta.name === 'settings.section' && s.meta.id === 'grok-bot'), true)
  const iconSlot = registeredSlots.find((s) => s.meta.name === 'sidebar.panellist')
  const iconVnode = iconSlot.comp({ size: 16 })
  assert.equal(iconVnode.type, 'svg')
  const mainSlot = registeredSlots.find((s) => s.meta.name === 'main')
  const mainVnode = mainSlot.comp({})
  const iframeVnode = mainVnode.children.find((c) => c && c.type === 'iframe')
  assert.ok(iframeVnode, 'DSH main workbench should render embedded iframe')
  assert.equal(iframeVnode.props.src, '/grok-bot/ui?embed=dsh')
})

test('attachment tools (download, upload, ask with files) work cleanly with mocks', async () => {
  const sentCalls = []
  const tempFile = join(tmpdir(), `grok-bot-test-${Date.now()}.png`)
  writeFileSync(tempFile, Buffer.from('FAKEPNG'))
  try {
    const reg = createToolRegistry({
      loadAuth: () => ({ accessToken: 't', machineId: 'm', clientVersion: '0.78.1' }),
      listBots: async () => [{ id: 'bot-1', name: 'DemoBot', kind: 'bot' }],
      readAttachmentBytes: async (_auth, { path }) => ({
        path,
        buffer: Buffer.from('IMG'),
        mime: 'image/png',
        totalSize: 3,
      }),
      uploadAttachmentBuffer: async (_auth, { fileName, buffer }) => ({
        path: `/home/box/agent-data/agents/bot-1/uploads/${fileName}`,
        name: fileName,
        size: buffer.length,
        mime: 'image/png',
      }),
      uploadLocalFile: async (_auth, { filePath }) => ({
        path: `/home/box/agent-data/agents/bot-1/uploads/${filePath.split('/').pop()}`,
        name: filePath.split('/').pop(),
        size: 7,
        mime: 'image/png',
      }),
      enqueue: async (_auth, bot, text, _timeout, _ready, _settle, _finish, options) => {
        sentCalls.push({ bot: bot.id, text, attachments: options?.attachments || [] })
        return { status: 'pending', waitId: 'w-att-1' }
      },
    })

    const dlInline = await reg.callTool('grok_bot_attachment_download', {
      bot: 'DemoBot',
      path: '/home/box/agent-data/agents/bot-1/assets/demo.png',
      inlineBase64: true,
    })
    assert.equal(dlInline.dataUrl, 'data:image/png;base64,SU1H')

    const up = await reg.callTool('grok_bot_attachment_upload', {
      bot: 'DemoBot',
      fileName: 'shot.png',
      dataBase64: Buffer.from('SHOT').toString('base64'),
    })
    assert.equal(up.path, '/home/box/agent-data/agents/bot-1/uploads/shot.png')

    const askRes = await reg.callTool('grok_bot_ask', {
      bot: 'DemoBot',
      text: '',
      files: [tempFile],
    })
    assert.equal(askRes.waitId, 'w-att-1')
    assert.equal(sentCalls[0].attachments.length, 1)
  } finally {
    rmSync(tempFile, { force: true })
  }
})

test('all registered tool schemas satisfy DSH strict ParameterSchemaSpec rules', () => {
  const reg = createToolRegistry()
  assert.equal(reg.tools.length, 18)

  function assertDshSchemaNode(node, path, { parameterProperty }) {
    assert.ok(node && typeof node === 'object' && !Array.isArray(node), `${path} must be an object schema`)
    if (parameterProperty) {
      if (Object.hasOwn(node, 'required')) {
        assert.equal(node.required, true, `${path}.required must be true when present`)
      }
    } else {
      assert.equal(Object.hasOwn(node, 'required'), false, `${path} must not declare required on non-property schema`)
    }

    if (node.type === 'object') {
      assert.equal(
        typeof node.additionalProperties,
        'boolean',
        `${path}.additionalProperties must be explicitly true or false`
      )
      if (Object.hasOwn(node, 'properties')) {
        assert.ok(node.properties && typeof node.properties === 'object' && !Array.isArray(node.properties), `${path}.properties must be a plain object`)
        for (const [key, child] of Object.entries(node.properties)) {
          assertDshSchemaNode(child, `${path}.properties.${key}`, { parameterProperty: true })
        }
      }
    } else if (node.type === 'array' && Object.hasOwn(node, 'items')) {
      assertDshSchemaNode(node.items, `${path}.items`, { parameterProperty: false })
    }
  }

  for (const tool of reg.tools) {
    assert.ok(tool.parameters && typeof tool.parameters === 'object' && !Array.isArray(tool.parameters), `${tool.name}.parameters must be an object`)
    for (const [key, spec] of Object.entries(tool.parameters)) {
      assertDshSchemaNode(spec, `${tool.name}.parameters.${key}`, { parameterProperty: true })
    }
    if (tool.output?.schema && tool.output.schema.type === 'object') {
      assert.equal(
        typeof tool.output.schema.additionalProperties,
        'boolean',
        `${tool.name}.output.schema.additionalProperties must be boolean`
      )
    }
  }
})
