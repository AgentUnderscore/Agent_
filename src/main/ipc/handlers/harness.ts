import { ipcMain } from 'electron'
import { harnessActionInputSchema, setClaudePathInputSchema } from '../../../shared/harness'
import { setAcpProfilesInputSchema } from '../../../shared/harness/acp'
import {
  setRemoteProfileCredentialInputSchema,
  setRemoteProfilesInputSchema,
  type RemoteProfile,
  type RemoteProfileCredentialState,
  type RemoteProfilesState
} from '../../../shared/harness/remote'
import { remoteProfileSecretKey } from '../../../shared/harness/remote'
import type { Services } from '../../composition'
import { effectiveAcpProfiles } from '../../harness/acp-profiles'
import { setAcpProfiles, setClaudePath, setRemoteProfiles } from '../../settings'

function sameRemoteEndpoint(left: RemoteProfile, right: RemoteProfile): boolean {
  if (left.kind !== right.kind || left.baseUrl !== right.baseUrl) return false
  return left.kind === 'a2a' && right.kind === 'a2a' ? left.cardPath === right.cardPath : true
}

async function remoteProfilesState(
  services: Services,
  profiles: RemoteProfile[]
): Promise<RemoteProfilesState> {
  const entries = await Promise.all(
    profiles.map(async (profile): Promise<[string, RemoteProfileCredentialState]> => {
      const key = remoteProfileSecretKey(profile)
      return [
        profile.id,
        {
          configured: await services.secrets.has(key),
          persisted: await services.secrets.isPersisted(key)
        }
      ]
    })
  )
  return { profiles, credentials: Object.fromEntries(entries) }
}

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
  ipcMain.handle('harness:getAcpProfiles', async () => {
    const settings = await services.settings.read()
    await services.acpAdapters?.refresh().catch(() => undefined)
    return effectiveAcpProfiles(settings.acpProfiles)
  })
  ipcMain.handle('harness:setAcpProfiles', async (_event, input: unknown) => {
    const parsed = setAcpProfilesInputSchema.parse(input)
    await setAcpProfiles(services.settings, parsed.profiles)
    await services.acpAdapters?.apply(parsed.profiles)
    return parsed.profiles
  })
  ipcMain.handle('harness:getRemoteProfiles', async (): Promise<RemoteProfilesState> => {
    const settings = await services.settings.read()
    await services.remoteAdapters?.refresh().catch(() => undefined)
    return remoteProfilesState(services, settings.remoteProfiles ?? [])
  })
  ipcMain.handle('harness:setRemoteProfiles', async (_event, input: unknown) => {
    const parsed = setRemoteProfilesInputSchema.parse(input)
    const previous = (await services.settings.read()).remoteProfiles ?? []
    await setRemoteProfiles(services.settings, parsed.profiles)
    const nextByKey = new Map(
      parsed.profiles.map((profile) => [remoteProfileSecretKey(profile), profile])
    )
    for (const profile of previous) {
      const key = remoteProfileSecretKey(profile)
      const next = nextByKey.get(key)
      if (!next || !sameRemoteEndpoint(profile, next)) await services.secrets.delete(key)
    }
    await services.remoteAdapters?.apply(parsed.profiles)
    return parsed.profiles
  })
  ipcMain.handle('harness:setRemoteProfileCredential', async (_event, input: unknown) => {
    const parsed = setRemoteProfileCredentialInputSchema.parse(input)
    const profiles = (await services.settings.read()).remoteProfiles ?? []
    const profile = profiles.find((item) => item.id === parsed.profileId)
    if (!profile) throw new Error(`Remote profile not found: ${parsed.profileId}`)
    const key = remoteProfileSecretKey(profile)
    if (parsed.value === null) await services.secrets.delete(key)
    else await services.secrets.set(key, parsed.value)
    await services.remoteAdapters?.recreate().catch(() => undefined)
    return {
      configured: await services.secrets.has(key),
      persisted: await services.secrets.isPersisted(key)
    } satisfies RemoteProfileCredentialState
  })
}
