import type { PresetInstallMode } from '../../shared/preset-settings'
import type { Settings } from '../../shared/settings'
import type { SettingsService } from '../settings'

/** Choose whether a shipped team preset installs on first use or at startup. */
export async function setPresetTeamMode(
  settings: SettingsService,
  presetID: string,
  mode: PresetInstallMode
): Promise<Settings> {
  const current = await settings.read()
  return settings.setPreference({
    presetTeamMode: { ...current.presetTeamMode, [presetID]: mode }
  })
}

/** Record that a shipped preset was installed once; repeated calls are no-ops. */
export async function markPresetInstalled(
  settings: SettingsService,
  presetID: string
): Promise<Settings> {
  const current = await settings.read()
  if (current.installedPresets?.includes(presetID)) return current
  return settings.setPreference({
    installedPresets: [...(current.installedPresets ?? []), presetID]
  })
}
