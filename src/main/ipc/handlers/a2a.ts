import { ipcMain } from 'electron'
import {
  defaultA2aServerSettings,
  setA2aServerSchema,
  type A2aState
} from '../../../shared/a2a-server'
import type { Services } from '../../composition'
import { setA2aServer } from '../../settings'

const DISABLED_ERROR = 'The experimental harness orchestrator is disabled'

async function disabledState(services: Services): Promise<A2aState> {
  const stored = await services.settings.read()
  const settings = stored.a2aServer ?? defaultA2aServerSettings()
  return {
    settings,
    status: {
      available: false,
      running: false,
      mode: settings.mode,
      exposures: [],
      error: DISABLED_ERROR
    }
  }
}

/** Register the A2A server state/settings IPC boundary for the harness feature. */
export function registerA2aHandlers(services: Services): void {
  ipcMain.handle('a2a:getState', async () => {
    if (!services.a2a) return disabledState(services)
    return services.a2a.getState()
  })
  ipcMain.handle('a2a:setSettings', async (_event, input: unknown) => {
    const parsed = setA2aServerSchema.parse(input)
    if (!services.a2a) throw new Error(DISABLED_ERROR)
    const saved = await setA2aServer(services.settings, parsed.settings)
    await services.a2a.apply(saved.a2aServer ?? parsed.settings)
    return services.a2a.getState()
  })
}
