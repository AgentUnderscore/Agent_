import { ipcMain } from 'electron'
import { memoryForgetSchema } from '../../../shared/memory-schemas'
import type { Services } from '../../composition'
import { uiMemoryContext } from '../../memory/context'

/** Register user-only memory actions; agents never get a memory_forget tool. */
export function registerMemoryHandlers(services: Services): void {
  ipcMain.handle('memory:forget', (_event, input: unknown) => {
    const parsed = memoryForgetSchema.parse(input)
    return services.memory.forget(parsed.id, uiMemoryContext())
  })
}
