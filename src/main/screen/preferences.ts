/**
 * Persistence helper for screen settings.
 *
 * Keeps screen-specific patch merging out of the general settings service so
 * the service's public method list stays small; the screen service still reads
 * the saved Settings on every call.
 */

import type { Settings } from '../../shared/settings'
import { applyScreenSettingsPatch, type ScreenSettingsPatch } from '../../shared/screen-settings'
import type { SettingsService } from '../settings'

/**
 * When to use: merging a validated screen settings patch into persisted
 * Settings and returning the saved result for IPC callers.
 */
export async function saveScreenSettings(
  settings: Pick<SettingsService, 'read' | 'setPreference'>,
  patch: ScreenSettingsPatch
): Promise<Settings> {
  const current = await settings.read()
  return settings.setPreference({ screen: applyScreenSettingsPatch(current.screen, patch) })
}
