import { ipcMain } from 'electron'
import {
  memoryCandidateListSchema,
  memoryForgetSchema,
  memoryReviewSchema
} from '../../../shared/memory-schemas'
import { memorySettingsSaveSchema } from '../../../shared/memory-settings'
import type { Services } from '../../composition'
import { uiMemoryContext } from '../../memory/context'

/** Register user-only memory review/forget actions and memory embedding settings IPC. */
export function registerMemoryHandlers(services: Services): void {
  ipcMain.handle('memory:forget', (_event, input: unknown) => {
    const parsed = memoryForgetSchema.parse(input)
    return services.memory.forget(parsed.id, uiMemoryContext())
  })
  ipcMain.handle('memory:listCandidates', (_event, input: unknown) => {
    const parsed = memoryCandidateListSchema.parse(input ?? {})
    return services.memoryLearning.listCandidates(uiMemoryContext(), parsed)
  })
  ipcMain.handle('memory:promote', (_event, input: unknown) => {
    const parsed = memoryReviewSchema.parse(input)
    return services.memoryLearning.promoteCandidate(parsed.id, uiMemoryContext())
  })
  ipcMain.handle('memory:archive', (_event, input: unknown) => {
    const parsed = memoryReviewSchema.parse(input)
    return services.memoryLearning.archiveCandidate(parsed.id, uiMemoryContext())
  })
  ipcMain.handle('memory:getSettings', () => services.memorySettings.getSettings())
  ipcMain.handle('memory:saveSettings', (_event, input: unknown) => {
    const parsed = memorySettingsSaveSchema.parse(input)
    return services.memorySettings.saveSettings(parsed)
  })
}
