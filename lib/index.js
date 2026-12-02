import { defineTool } from '@deepseek-ai/dsh-tools'
import { registerDshWebRoutes } from './dsh-web.js'
import { SKILL_BODY, SKILL_DESCRIPTION, SKILL_NAME, SKILL_WHEN } from './guide.js'
import { registerAllTools, renderJson } from './tools.js'
import { ensureWebServer } from './web-server.js'

export { collectReplies, turnResult } from './host.js'

export const name = 'grok-bot'
export const inject = ['tools', 'skills']

export function apply(ctx) {
  ctx.skills.register({
    name: SKILL_NAME,
    description: SKILL_DESCRIPTION,
    whenToUse: SKILL_WHEN,
    content: SKILL_BODY,
    source: 'runtime',
    invocation: { modelInvocable: true, userInvocable: true },
  })

  const ensureWebUi = () => ensureWebServer()
  registerAllTools(ctx, { defineTool, renderJson, ensureWebUi })
  registerDshWebRoutes(ctx, { ensureWebUi })
}
