import { ipcMain } from 'electron'
import {
  createTeamSchema,
  installTeamPresetSchema,
  teamIDSchema,
  updateTeamSchema
} from '../../../shared/team-contracts'
import type { Services } from '../../composition'
import { ensurePresetTeam, type PresetTeamDeps } from '../../teams/presets'

/** Register team list, create, update, and delete handlers. */
export function registerTeamHandlers(services: Services): void {
  const presetDeps = (): PresetTeamDeps => ({
    bots: services.registry,
    teams: services.teams,
    roles: services.roles,
    settings: services.settings
  })
  ipcMain.handle('team:list', () => services.teams.list())
  ipcMain.handle('team:installPreset', async (_event, input: unknown) => {
    const { presetID } = installTeamPresetSchema.parse(input)
    return ensurePresetTeam(presetDeps(), presetID)
  })
  ipcMain.handle('team:create', async (_event, input: unknown) => {
    const parsed = createTeamSchema.parse(input)
    return services.teams.create(parsed)
  })
  ipcMain.handle('team:update', async (_event, input: unknown) => {
    const { teamID, ...patch } = updateTeamSchema.parse(input)
    return services.teams.update(teamID, patch)
  })
  ipcMain.handle('team:remove', async (_event, input: unknown) => {
    const { id } = teamIDSchema.parse(input)
    return services.teams.remove(id)
  })
}
