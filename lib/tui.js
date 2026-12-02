import { execFile } from 'node:child_process'
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'
import { getAuthStatus, listBots, listSessionMessages, loadAuth, resolveBot, waitForJob } from './host.js'
import { createToolRegistry } from './tools.js'
import { ensureWebServer } from './web-server.js'

const useColor = stdout.isTTY && !process.env.NO_COLOR
const c = {
  bold: (s) => (useColor ? `\x1b[1m${s}\x1b[0m` : s),
  dim: (s) => (useColor ? `\x1b[2m${s}\x1b[0m` : s),
  cyan: (s) => (useColor ? `\x1b[36m${s}\x1b[0m` : s),
  blue: (s) => (useColor ? `\x1b[34m${s}\x1b[0m` : s),
  green: (s) => (useColor ? `\x1b[32m${s}\x1b[0m` : s),
  yellow: (s) => (useColor ? `\x1b[33m${s}\x1b[0m` : s),
  red: (s) => (useColor ? `\x1b[31m${s}\x1b[0m` : s),
}

export function openInBrowser(url) {
  try {
    if (process.platform === 'darwin') {
      execFile('open', [url], () => {})
    } else if (process.platform === 'win32') {
      execFile('cmd', ['/c', 'start', '', url], () => {})
    } else {
      execFile('xdg-open', [url], () => {})
    }
  } catch {}
}

function printBots(bots) {
  console.log('')
  console.log(c.bold(`Grok Bot 中继 · Bot 列表（共 ${bots.length} 个）`))
  bots.forEach((bot, idx) => {
    const num = String(idx + 1).padStart(2, ' ')
    const tag = bot.kind === 'team' ? c.cyan('[团队]') : c.blue('[Bot]')
    const desc = bot.description ? c.dim(` — ${bot.description.slice(0, 60).replace(/\s+/g, ' ')}`) : ''
    console.log(`  ${c.bold(num)}. ${tag} ${c.bold(bot.name)}${desc}`)
  })
  console.log('')
}

function printMessages(bot, messages) {
  console.log('')
  console.log(c.bold(`=== ${bot.name} (${bot.kind === 'team' ? '团队房间' : 'Bot'}) ===`))
  if (!messages.length) {
    console.log(c.dim('  暂无历史消息'))
    console.log('')
    return
  }
  for (const msg of messages) {
    const who = msg.role === 'user' ? c.green('我') : c.cyan(bot.name)
    const time = msg.timestampMs ? c.dim(` [${new Date(msg.timestampMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}]`) : ''
    console.log(`${who}${time}:`)
    console.log(msg.text.split('\n').map((line) => `  ${line}`).join('\n'))
    console.log('')
  }
}

function printTuiHelp() {
  console.log(c.dim([
    '可用命令：',
    '  /bots            返回 Bot 列表切换会话',
    '  /history [n]     刷新最近 n 条消息（默认 20）',
    '  /computer <task> 让 Bot 在自己的云端电脑上执行任务',
    '  /memory          导出当前 Bot 的云端记忆',
    '  /recall <query>  按一句话回忆云端记忆',
    '  /ui              启动本地 Web UI 并打印地址',
    '  /help            显示帮助',
    '  /quit            退出终端会话',
  ].join('\n')))
}

export async function startTui({ initialBot = '' } = {}) {
  const authStatus = getAuthStatus()
  if (!authStatus.ok) {
    console.error(c.red(authStatus.reason || '未检测到 Grok Bot 登录'))
    process.exitCode = 1
    return
  }

  const registry = createToolRegistry({ ensureWebUi: () => ensureWebServer() })
  const auth = loadAuth()
  let bots = await listBots(auth)
  if (!bots.length) {
    console.log(c.yellow('当前账号下没有可用 Grok Bot。'))
    return
  }

  const rl = createInterface({ input: stdin, output: stdout })
  let webHandle = null

  async function pickBot() {
    for (;;) {
      printBots(bots)
      const answer = (await rl.question('输入序号或 Bot 名称进入会话（/r 刷新，/ui 打开网页，/q 退出）> ')).trim()
      if (!answer) continue
      if (answer === '/q' || answer === '/quit' || answer === '/exit') return null
      if (answer === '/r' || answer === '/refresh') {
        bots = await listBots(loadAuth())
        continue
      }
      if (answer === '/ui') {
        webHandle = await ensureWebServer()
        console.log(c.green(`Web UI 已启动：${webHandle.url}`))
        openInBrowser(webHandle.url)
        continue
      }
      const num = Number(answer)
      if (Number.isInteger(num) && num >= 1 && num <= bots.length) {
        return bots[num - 1]
      }
      try {
        return resolveBot(bots, answer)
      } catch {
        const lower = answer.toLowerCase()
        const matches = bots.filter((b) => b.name.toLowerCase().includes(lower))
        if (matches.length === 1) return matches[0]
        if (matches.length > 1) {
          console.log(c.yellow(`匹配到多个：${matches.map((m) => m.name).join('、')}`))
        } else {
          console.log(c.red(`没有找到「${answer}」`))
        }
      }
    }
  }

  try {
    let activeBot = initialBot ? resolveBot(bots, initialBot) : await pickBot()
    while (activeBot) {
      const history = await listSessionMessages(loadAuth(), activeBot.id, { limit: 20 })
      printMessages(activeBot, history)
      printTuiHelp()

      for (;;) {
        const line = await rl.question(`${c.bold(activeBot.name)} > `)
        const text = line.trim()
        if (!text) continue
        if (text === '/q' || text === '/quit' || text === '/exit') {
          activeBot = null
          break
        }
        if (text === '/bots') {
          activeBot = await pickBot()
          break
        }
        if (text === '/help') {
          printTuiHelp()
          continue
        }
        if (text === '/ui') {
          webHandle = await ensureWebServer()
          const targetUrl = `${webHandle.url}/?bot=${encodeURIComponent(activeBot.id)}`
          console.log(c.green(`Web UI 已启动：${targetUrl}`))
          openInBrowser(targetUrl)
          continue
        }
        if (text === '/history' || text.startsWith('/history ')) {
          const n = Number(text.slice(8).trim()) || 20
          const refreshed = await listSessionMessages(loadAuth(), activeBot.id, { limit: n })
          printMessages(activeBot, refreshed)
          continue
        }
        if (text === '/memory') {
          console.log(c.dim('正在查询记忆…'))
          const res = await registry.callTool('grok_bot_memory_list', { bot: activeBot.id })
          const out = res.waitId ? await waitForJob(res.waitId, 180) : res
          const list = out.memories || []
          if (!list.length) console.log(c.dim('  暂无记忆'))
          else list.forEach((m, i) => console.log(`  ${i + 1}. [${m.scopeLabel || m.scope}] ${m.text}`))
          continue
        }
        if (text.startsWith('/recall ')) {
          const query = text.slice(8).trim()
          if (!query) continue
          console.log(c.dim('正在回忆…'))
          const res = await registry.callTool('grok_bot_memory_recall', { bot: activeBot.id, query })
          const out = res.waitId ? await waitForJob(res.waitId, 120) : res
          const list = out.memories || []
          if (!list.length) console.log(c.dim('  没有相关记忆'))
          else list.forEach((m, i) => console.log(`  ${i + 1}. [${m.scopeLabel || m.scope}] ${m.text}`))
          continue
        }
        if (text.startsWith('/computer ')) {
          const task = text.slice(10).trim()
          if (!task) continue
          console.log(c.dim('已发送到云端电脑，等待回复…'))
          const job = await registry.callTool('grok_bot_computer', { bot: activeBot.id, task })
          const done = await waitForJob(job.waitId, 180)
          console.log('')
          console.log(c.cyan(`${activeBot.name}:`))
          console.log(done.error ? c.red(done.error) : (done.reply || '(无回复)'))
          console.log('')
          continue
        }

        console.log(c.dim('发送中，等待回复…'))
        const job = await registry.callTool('grok_bot_ask', { bot: activeBot.id, text })
        const done = await waitForJob(job.waitId, 120)
        console.log('')
        console.log(c.cyan(`${activeBot.name}:`))
        console.log(done.error ? c.red(done.error) : (done.reply || '(无回复)'))
        console.log('')
      }
    }
  } finally {
    rl.close()
    if (webHandle?.close) await webHandle.close()
  }
}
