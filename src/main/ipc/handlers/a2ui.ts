import { ipcMain } from 'electron'
import { sessionIDSchema } from '../../../shared/contracts'
import { a2uiActionRetrySchema, a2uiActionSubmissionSchema } from '../../../shared/a2ui-channel'
import type { Services } from '../../composition'

/** A2UI surface feed reads plus the structured action channel. */
export function registerA2uiHandlers(services: Services): void {
  ipcMain.handle('a2ui:surfaces', async (_event, input: unknown) => {
    const { sessionID } = sessionIDSchema.parse(input)
    return services.a2ui.listSurfaces(sessionID)
  })

  ipcMain.handle('a2ui:actions', async (_event, input: unknown) => {
    const { sessionID } = sessionIDSchema.parse(input)
    return services.a2ui.listActions(sessionID)
  })

  ipcMain.handle('a2ui:submitAction', async (_event, input: unknown) => {
    const parsed = a2uiActionSubmissionSchema.parse(input)
    return services.a2ui.submitAction(parsed)
  })

  ipcMain.handle('a2ui:retryAction', async (_event, input: unknown) => {
    const parsed = a2uiActionRetrySchema.parse(input)
    return services.a2ui.retryAction(parsed.sessionID, parsed.actionID)
  })
}
