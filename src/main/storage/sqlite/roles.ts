import type { DatabaseSync } from 'node:sqlite'
import type { AgentRole } from '../../../shared/types'
import { toRole } from '../domain-rows'
import type { RoleRepository } from '../domain-ports'
import { roleWriteValues } from '../domain-write-values'
import { nextPosition } from './sql'

const ROLE_COLUMNS = `
  id, name, summary, icon_role, instructions, builtin,
  json(tool_policy_json) AS tool_policy_json,
  json(permission_rules_json) AS permission_rules_json,
  json(skill_ids_json) AS skill_ids_json
`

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
      .all() as unknown as Parameters<typeof toRole>[0][]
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
      .run(...roleWriteValues(role, position, role.builtin ? 1 : 0))
  }
}
