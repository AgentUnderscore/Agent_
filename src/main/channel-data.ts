import { cpSync, existsSync, renameSync } from 'node:fs'
import { join } from 'node:path'

/** Legacy data folder name used before the Agent_ rename. */
export const LEGACY_DATA_FOLDER = 'bot-factory'

/**
 * When to use: stable startup before the single-instance lock. Moves the old
 * bot-factory data folder to agent-underscore once, when the new folder is
 * absent, so existing bots, chats, settings and sessions keep loading.
 */
export function migrateLegacyDataFolder(appData: string, target: string): boolean {
  const legacy = join(appData, LEGACY_DATA_FOLDER)
  if (existsSync(target) || !existsSync(legacy)) return false
  try {
    renameSync(legacy, target)
    return true
  } catch {
    try {
      cpSync(legacy, target, { recursive: true })
      return true
    } catch {
      return false
    }
  }
}
