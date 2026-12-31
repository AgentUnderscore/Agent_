import { ipcMain } from 'electron'
import { harnessActionInputSchema } from '../../../shared/harness'
import type { Services } from '../../composition'

/** Register harness status reads and the explicit refresh/upgrade actions. */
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
}
