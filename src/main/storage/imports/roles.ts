import type { PermissionRule } from '../../../shared/permissions'
import type { AgentRole, ToolPermission } from '../../../shared/types'
import { SqliteRoleRepository } from '../sqlite/roles'
import { isRecord, requireRowId } from './rows'
import {
  runLegacyJsonImport,
  type LegacyFileImportDeps,
  type LegacyImportResult
} from './legacy-file'

/** Marker stored in `legacy_imports` after the one-time roles JSON import. */
export const ROLES_IMPORT_SOURCE = 'json:roles'

function normalizePermissionRules(value: unknown): PermissionRule[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) throw new Error('Expected a role permission rule list')
  return value.map((item) => {
    if (!isRecord(item)) throw new Error('Invalid role permission rule row')
    return item as unknown as PermissionRule
  })
}

function normalizeRole(value: unknown): AgentRole {
  const row = requireRowId(value, 'Role')
  const toolPolicy: Record<string, ToolPermission> = {}
  if (isRecord(row.toolPolicy)) {
    for (const [key, permission] of Object.entries(row.toolPolicy)) {
      if (permission === 'allow' || permission === 'ask' || permission === 'deny') {
        toolPolicy[key] = permission
      }
    }
  }
  const permissionRules = normalizePermissionRules(row.permissionRules)
  const id = row.id as string
  return {
    id,
    name: typeof row.name === 'string' ? row.name : id,
    summary: typeof row.summary === 'string' ? row.summary : '',
    iconRole: typeof row.iconRole === 'string' ? row.iconRole : '',
    instructions: typeof row.instructions === 'string' ? row.instructions : '',
    toolPolicy,
    ...(permissionRules !== undefined ? { permissionRules } : {}),
    skillIDs: Array.isArray(row.skillIDs)
      ? row.skillIDs.filter((item): item is string => typeof item === 'string')
      : [],
    builtin: row.builtin === true
  }
}

function parseRoles(value: unknown): AgentRole[] | null {
  if (!Array.isArray(value)) return null
  return value.map(normalizeRole)
}

/**
 * When to use: startup after opening the app database; imports `roles.json`
 * once and records the marker (absent/malformed files mark imported with zero
 * rows so the registry seeds defaults; malformed warns; invalid rows or I/O
 * errors leave no marker for legacy fallback and retry).
 */
export function importLegacyRoles(deps: LegacyFileImportDeps): LegacyImportResult {
  const repository = new SqliteRoleRepository(deps.db)
  return runLegacyJsonImport({
    db: deps.db,
    source: ROLES_IMPORT_SOURCE,
    file: deps.file,
    label: 'roles import',
    parse: parseRoles,
    write: (rows) => repository.importRows(rows),
    ...(deps.now ? { now: deps.now } : {})
  })
}
