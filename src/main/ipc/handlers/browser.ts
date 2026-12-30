import { ipcMain } from 'electron'
import {
  browserBoundsSchema,
  browserCommandSchema,
  browserNavigateSchema,
  browserSessionReplyHumanSchema,
  browserSetControlSchema,
  browserStateSchema
} from '../../../shared/browser-contracts'
import type { Services } from '../../composition'

/** Register the embedded browser's per-session state reads, navigation, commands, bounds, takeover and HIL replies. */
export function registerBrowserHandlers(services: Services): void {
  ipcMain.handle('browser:getState', (_event, input: unknown) => {
    const { sessionID } = browserStateSchema.parse(input)
    return services.browser.session(sessionID).state()
  })

  ipcMain.handle('browser:navigate', async (_event, input: unknown) => {
    const parsed = browserNavigateSchema.parse(input)
    return services.browser.session(parsed.sessionID).navigate(parsed.url)
  })

  ipcMain.handle('browser:command', async (_event, input: unknown) => {
    const parsed = browserCommandSchema.parse(input)
    return services.browser.session(parsed.sessionID).command(parsed.action)
  })

  ipcMain.handle('browser:setBounds', (_event, input: unknown) => {
    const parsed = browserBoundsSchema.parse(input)
    services.browser.setBounds(parsed.sessionID, parsed.bounds)
  })

  ipcMain.handle('browser:setControl', (_event, input: unknown) => {
    const parsed = browserSetControlSchema.parse(input)
    return services.browser.session(parsed.sessionID).setControl(parsed.control)
  })

  ipcMain.handle('browser:replyHuman', (_event, input: unknown) => {
    const { sessionID, ...reply } = browserSessionReplyHumanSchema.parse(input)
    return services.browser.session(sessionID).human.reply(reply)
  })
}
