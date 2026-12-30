import { ipcMain } from 'electron'
import type { Services } from '../../composition'

/** Register harness status reads and the explicit refresh/upgrade actions. */
export function registerHarnessHandlers(services: Services): void {
  ipcMain.handle('harness:getState', () => services.harnesses.snapshot())
  ipcMain.handle('harness:refresh', () => services.harnesses.refresh(true))
  ipcMain.handle('harness:upgrade', () => services.harnesses.upgrade())
}
