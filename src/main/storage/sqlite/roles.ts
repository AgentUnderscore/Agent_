import type { DatabaseSync } from 'node:sqlite'
import type { PermissionRule } from '../../../shared/permissions'
import type { AgentRole, ToolPermission } from '../../../shared/types'
import type { RoleRepository } from '../domain-ports'
import { jsonbText, parseJsonText } from './jsonb'
import { nextPosition } from './sql'

interface RoleRow {
  id: string
  name: string
  summary: string
  icon_role: string
  instructions: string
  tool_policy_json: string | null
  permission_rules_json: string | null
  skill_ids_json: string | null
  builtin: number
}

const ROLE_COLUMNS = `
  id, name, summary, icon_role, instructions, builtin,
  json(tool_policy_json) AS tool_policy_json,
  json(permission_rules_json) AS permission_rules_json,
  json(skill_ids_json) AS skill_ids_json
`

function toRole(row: RoleRow): AgentRole {
  const toolPolicy = parseJsonText<Record<string, ToolPermission>>(row.tool_policy_json) ?? {}
  const permissionRules = parseJsonText<PermissionRule[]>(row.permission_rules_json)
  const skillIDs = parseJsonText<string[]>(row.skill_ids_json) ?? []
  return {
    id: row.id,
    name: row.name,
    summary: row.summary,
    iconRole: row.icon_role,
    instructions: row.instructions,
    toolPolicy,
    ...(permissionRules !== undefined ? { permissionRules } : {}),
    skillIDs,
    builtin: row.builtin !== 0
  }
}

/**
 * When to use: SQLite-backed role library storage; scalar role text and the
 * builtin flag are columns, while tool policy, permission rules and skill ids
 * are JSONB documents.
 */
export class SqliteRoleRepository implements RoleRepository {
  constructor(private readonly db: DatabaseSync) {}

  async list(): Promise<AgentRole[]> {
    const rows = this.db
      .prepare(`SELECT ${ROLE_COLUMNS} FROM roles ORDER BY position ASC`)
      .all() as unknown as RoleRow[]
    return rows.map(toRole)
  }

  async save(role: AgentRole): Promise<void> {
    this.write(role)
  }

  async remove(id: string): Promise<void> {
    this.db.prepare('DELETE FROM roles WHERE id = ?').run(id)
  }

  /** Insert imported rows in order inside the caller's import transaction. */
  importRows(roles: AgentRole[]): void {
    for (const role of roles) this.write(role)
  }

  private write(role: AgentRole): void {
    const position = nextPosition(this.db, 'roles')
    this.db
      .prepare(
        `INSERT INTO roles
           (id, name, summary, icon_role, instructions, tool_policy_json,
            permission_rules_json, skill_ids_json, builtin, position)
         VALUES (?, ?, ?, ?, ?, jsonb(?), jsonb(?), jsonb(?), ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           summary = excluded.summary,
           icon_role = excluded.icon_role,
           instructions = excluded.instructions,
           tool_policy_json = excluded.tool_policy_json,
           permission_rules_json = excluded.permission_rules_json,
           skill_ids_json = excluded.skill_ids_json,
           builtin = excluded.builtin`
      )
      .run(
        role.id,
        role.name,
        role.summary,
        role.iconRole,
        role.instructions,
        jsonbText(role.toolPolicy ?? {}),
        role.permissionRules !== undefined ? jsonbText(role.permissionRules) : null,
        jsonbText(role.skillIDs ?? []),
        role.builtin ? 1 : 0,
        position
      )
  }
}
