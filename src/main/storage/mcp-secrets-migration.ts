import type { DatabaseSync } from 'node:sqlite'
import { mcpEnvSecretKey, mcpHeaderSecretKey } from '../mcp/secrets'
import { loadLegacySettingsForMigration, recordLegacyImport } from './legacy-imports'
import type { SecretStore } from './secrets'
import { writeSettingsFile } from './settings-file'

/** Marker stored in `legacy_imports` after the one-time MCP secret migration. */
export const MCP_SECRETS_MIGRATION_SOURCE = 'settings:mcpServers.secrets'

/** Inputs for moving legacy plaintext MCP environment/headers out of settings.json. */
export interface MigrateMcpSecretsDeps {
  settingsFile: string
  secrets: Pick<SecretStore, 'set'>
  db: Pick<DatabaseSync, 'prepare'>
  now?: () => number
}

type SecretWriter = MigrateMcpSecretsDeps['secrets']

type FieldMigrator = (serverName: string, name: string) => string

const SECRET_FIELDS: Array<['environment' | 'headers', FieldMigrator]> = [
  ['environment', mcpEnvSecretKey],
  ['headers', mcpHeaderSecretKey]
]

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Move one server's plaintext maps into SecretStore and leave names in settings. */
async function migrateServerSecrets(
  server: Record<string, unknown>,
  secrets: SecretWriter
): Promise<{ changed: boolean; migrated: boolean }> {
  if (typeof server.name !== 'string' || server.name.length === 0) {
    // A nameless entry cannot map secrets to a server; strip plaintext anyway.
    let changed = false
    for (const [field] of SECRET_FIELDS) {
      if (field in server && !Array.isArray(server[field])) {
        delete server[field]
        changed = true
      }
    }
    return { changed, migrated: false }
  }
  let changed = false
  let migrated = false
  for (const [field, keyFor] of SECRET_FIELDS) {
    if (!(field in server)) continue
    const raw = server[field]
    if (Array.isArray(raw)) continue
    if (!isObject(raw)) {
      delete server[field]
      changed = true
      continue
    }
    const names: string[] = []
    for (const [name, value] of Object.entries(raw)) {
      if (name.length === 0 || typeof value !== 'string') continue
      names.push(name)
      await secrets.set(keyFor(server.name, name), value)
      migrated = true
    }
    if (names.length > 0) server[field] = names
    else delete server[field]
    changed = true
  }
  return { changed, migrated }
}

/**
 * When to use: app startup after opening the app database and SecretStore.
 * Moves legacy plaintext `mcpServers[].environment` and `.headers` values into
 * encrypted secret storage (or memory when no keychain exists), replaces them
 * with name lists in settings.json, and records a marker so it runs once.
 * Returns whether any plaintext secret was migrated.
 */
export async function migrateLegacyMcpSecrets(deps: MigrateMcpSecretsDeps): Promise<boolean> {
  const raw = await loadLegacySettingsForMigration({
    settingsFile: deps.settingsFile,
    db: deps.db,
    source: MCP_SECRETS_MIGRATION_SOURCE,
    unreadableLabel: 'legacy MCP secret migration',
    ...(deps.now ? { now: deps.now } : {})
  })
  if (!raw) return false
  const servers = raw.mcpServers
  if (!Array.isArray(servers)) {
    recordLegacyImport(deps.db, MCP_SECRETS_MIGRATION_SOURCE, (deps.now ?? Date.now)())
    return false
  }
  let changed = false
  let migrated = false
  for (const item of servers) {
    if (!isObject(item)) continue
    const result = await migrateServerSecrets(item, deps.secrets)
    if (result.changed) changed = true
    if (result.migrated) migrated = true
  }
  if (changed) await writeSettingsFile(deps.settingsFile, raw)
  recordLegacyImport(deps.db, MCP_SECRETS_MIGRATION_SOURCE, (deps.now ?? Date.now)())
  return migrated
}
