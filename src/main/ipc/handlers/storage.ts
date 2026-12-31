import { app, ipcMain } from 'electron'
import {
  storageInspectTargetSchema,
  storageRequestMoveSchema
} from '../../../shared/storage-settings'
import type { Services } from '../../composition'

/** Register storage location reads, move requests and the restart-to-apply action. */
export function registerStorageHandlers(services: Services): void {
  ipcMain.handle('storage:info', () => services.storage.info())
  ipcMain.handle('storage:inspectTarget', (_event, input: unknown) => {
    const parsed = storageInspectTargetSchema.parse(input)
    return services.storage.inspectTarget(parsed.target)
  })
  ipcMain.handle('storage:requestMove', (_event, input: unknown) => {
    const parsed = storageRequestMoveSchema.parse(input)
    return services.storage.requestMove(parsed)
  })
  ipcMain.handle('storage:cancelMove', () => services.storage.cancelMove())
  ipcMain.handle('storage:restart', () => {
    app.relaunch()
    setImmediate(() => app.quit())
  })
}
