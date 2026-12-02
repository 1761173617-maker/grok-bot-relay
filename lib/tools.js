import { publicScanLocalAgents, toggleAgentIntegration, toggleAllDetectedAgents } from './agents.js'
import { registerAskTools } from './ask.js'
import {
  enqueue,
  entryText,
  getAuthStatus,
  listBots,
  listSessionMessages,
  listTranscript,
  loadAuth,
  readAttachmentBytes,
  resolveBot,
  rpc,
  uploadAttachmentBuffer,
  uploadLocalFile,
  waitForJob,
} from './host.js'
import { registerJailbreakTools } from './jailbreak.js'
import { registerMemoryTools } from './memory.js'
import { registerMoreTools } from './more.js'

export const UI_PANEL_URI = 'ui://grok-bot/panel.html'
export const UI_PANEL_MIME = 'text/html;profile=mcp-app'
export const UI_PANEL_META = {
  ui: { resourceUri: UI_PANEL_URI },
  'ui/resourceUri': UI_PANEL_URI,
  'openai/outputTemplate': UI_PANEL_URI,
}
export const APP_ONLY_META = {
  ui: { visibility: ['app'] },
}

export function renderJson(_args, value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

export function registerAllTools(ctx, extraDeps = {}) {
  const deps = {
    loadAuth,
    getAuthStatus,
    listBots,
    resolveBot,
    enqueue,
    waitForJob,
    rpc,
    listTranscript,
    listSessionMessages,
    entryText,
    readAttachmentBytes,
    uploadAttachmentBuffer,
    uploadLocalFile,
    defineTool: (tool) => tool,
    renderJson,
    uiPanelMeta: UI_PANEL_META,
    appOnlyMeta: APP_ONLY_META,
    scanLocalAgents: publicScanLocalAgents,
    toggleAgentIntegration,
    toggleAllDetectedAgents,
    ...extraDeps,
  }
  registerMemoryTools(ctx, deps)
  registerMoreTools(ctx, deps)
  registerAskTools(ctx, deps)
  registerJailbreakTools(ctx, deps)
}

export function createToolRegistry(extraDeps = {}) {
  const tools = []
  const ctx = {
    tools: {
      register(tool) {
        tools.push(tool)
        return () => {}
      },
    },
  }
  registerAllTools(ctx, extraDeps)
  const byName = new Map(tools.map((tool) => [tool.name, tool]))
  return {
    tools,
    byName,
    async callTool(name, args) {
      const tool = byName.get(name)
      if (!tool) throw new Error(`没有这个工具：${name}`)
      return await tool.execute(args || {})
    },
  }
}
