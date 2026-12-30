import { ipcMain } from 'electron'
import type { Services } from '../../composition'

/** Register update state reads and the restart/dismiss/check actions. */
export function registerUpdateHandlers(services: Services): void {
  ipcMain.handle('updates:getState', () => services.updates.state())
  ipcMain.handle('updates:check', () => services.updates.check())
  ipcMain.handle('updates:install', () => {
    services.updates.install()
  })
  ipcMain.handle('updates:dismiss', () => services.updates.dismiss())
}
