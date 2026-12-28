import { ipcMain } from 'electron'
import {
  browserBoundsSchema,
  browserCommandSchema,
  browserNavigateSchema,
  browserReplyHumanSchema
} from '../../../shared/browser'
import type { Services } from '../../composition'

/** Register the embedded browser's state reads, navigation, commands, view placement and HIL replies. */
export function registerBrowserHandlers(services: Services): void {
  ipcMain.handle('browser:getState', () => services.browser.state())

  ipcMain.handle('browser:navigate', async (_event, input: unknown) => {
    const parsed = browserNavigateSchema.parse(input)
    return services.browser.navigate(parsed.url)
  })

  ipcMain.handle('browser:command', async (_event, input: unknown) => {
    const parsed = browserCommandSchema.parse(input)
    return services.browser.command(parsed.action)
  })

  ipcMain.handle('browser:setBounds', (_event, input: unknown) => {
    const parsed = browserBoundsSchema.parse(input)
    services.browser.setBounds(parsed.bounds)
  })

  ipcMain.handle('browser:replyHuman', (_event, input: unknown) => {
    const parsed = browserReplyHumanSchema.parse(input)
    return services.browser.human.reply(parsed)
  })
}
