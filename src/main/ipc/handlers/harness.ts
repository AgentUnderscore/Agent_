import { ipcMain } from 'electron'
import { harnessActionInputSchema, setClaudePathInputSchema } from '../../../shared/harness'
import type { Services } from '../../composition'
import { setClaudePath } from '../../settings'

/** Register harness status reads, manual Claude path and explicit refresh/upgrade actions. */
export function registerHarnessHandlers(services: Services): void {
  ipcMain.handle('harness:getState', () => services.harnesses.snapshot())
  ipcMain.handle('harness:refresh', (_event, input: unknown) => {
    const harness = harnessActionInputSchema.parse(input)
    return services.harnesses.refresh(true, harness)
  })
  ipcMain.handle('harness:upgrade', (_event, input: unknown) => {
    const harness = harnessActionInputSchema.parse(input) ?? 'opencode'
    return services.harnesses.upgrade(harness)
  })
  ipcMain.handle('harness:setClaudePath', async (_event, input: unknown) => {
    const parsed = setClaudePathInputSchema.parse(input)
    await setClaudePath(services.settings, parsed.path)
    return services.harnesses.refresh(true, 'claude')
  })
}
