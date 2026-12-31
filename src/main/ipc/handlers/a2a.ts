import { clipboard, ipcMain } from 'electron'
import {
  defaultA2aServerSettings,
  setA2aServerSchema,
  type A2aServerSettings,
  type A2aState
} from '../../../shared/a2a-server'
import type { Services } from '../../composition'
import { setA2aServer } from '../../settings'
import { A2A_TOKEN_SECRET_KEY } from '../../storage/secrets'

const DISABLED_ERROR = 'The experimental harness orchestrator is disabled'

async function secretState(services: Services): Promise<{
  tokenConfigured: boolean
  tokenPersisted: boolean
  secureStorageAvailable: boolean
}> {
  if (!services.secrets) {
    return { tokenConfigured: false, tokenPersisted: false, secureStorageAvailable: true }
  }
  const [token, persisted, secure] = await Promise.all([
    services.secrets.get(A2A_TOKEN_SECRET_KEY),
    services.secrets.isPersisted(A2A_TOKEN_SECRET_KEY),
    services.secrets.available()
  ])
  const configured = typeof token === 'string' && token.trim().length > 0
  return {
    tokenConfigured: configured,
    tokenPersisted: configured && persisted,
    secureStorageAvailable: secure
  }
}

async function disabledState(services: Services): Promise<A2aState> {
  const stored = await services.settings.read()
  const settings: A2aServerSettings = stored.a2aServer ?? defaultA2aServerSettings()
  return {
    settings,
    status: {
      available: false,
      running: false,
      mode: settings.mode,
      exposures: [],
      error: DISABLED_ERROR
    },
    ...(await secretState(services))
  }
}

/** Register the A2A server state/settings/token IPC boundary for the harness feature. */
export function registerA2aHandlers(services: Services): void {
  ipcMain.handle('a2a:getState', async () => {
    if (!services.a2a) return disabledState(services)
    return services.a2a.getState()
  })
  ipcMain.handle('a2a:setSettings', async (_event, input: unknown) => {
    const parsed = setA2aServerSchema.parse(input)
    if (!services.a2a) throw new Error(DISABLED_ERROR)
    const saved = await setA2aServer(services.settings, parsed.settings)
    if (parsed.clearToken) {
      await services.secrets?.delete(A2A_TOKEN_SECRET_KEY)
    } else if (parsed.token) {
      await services.secrets?.set(A2A_TOKEN_SECRET_KEY, parsed.token)
    }
    await services.a2a.apply(saved.a2aServer ?? parsed.settings)
    return services.a2a.getState()
  })
  ipcMain.handle('a2a:copyToken', async () => {
    const token = services.secrets ? await services.secrets.get(A2A_TOKEN_SECRET_KEY) : null
    if (!token) throw new Error('No A2A bearer token is configured')
    clipboard.writeText(token)
  })
}
