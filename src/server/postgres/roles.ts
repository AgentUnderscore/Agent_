import type { AgentRole } from '../../shared/types'
import { toRole, type RoleRow } from '../../main/storage/domain-rows'
import type { RoleRepository } from '../../main/storage/domain-ports'
import { roleWriteValues } from '../../main/storage/domain-write-values'
import type { PostgresDatabase } from './database'
import { nextPosition } from './sql'

const ROLE_COLUMNS = `
  id, name, summary, icon_role, instructions, builtin::int AS builtin,
  tool_policy_json::text AS tool_policy_json,
  permission_rules_json::text AS permission_rules_json,
  skill_ids_json::text AS skill_ids_json
`

/**
 * When to use: the headless server needs role library storage on Postgres
 * with the same ordered rows and JSONB documents as the desktop SQLite store.
 */
export class PgRoleRepository implements RoleRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async list(): Promise<AgentRole[]> {
    const { rows } = await this.db.query<RoleRow>(
      `SELECT ${ROLE_COLUMNS} FROM roles ORDER BY position ASC`
    )
    return rows.map(toRole)
  }

  async save(role: AgentRole): Promise<void> {
    await this.db.transaction(async (tx) => {
      const position = await nextPosition(tx, 'roles')
      await tx.query(
        `INSERT INTO roles
           (id, name, summary, icon_role, instructions, tool_policy_json,
            permission_rules_json, skill_ids_json, builtin, position)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9, $10)
         ON CONFLICT (id) DO UPDATE SET
           name = excluded.name,
           summary = excluded.summary,
           icon_role = excluded.icon_role,
           instructions = excluded.instructions,
           tool_policy_json = excluded.tool_policy_json,
           permission_rules_json = excluded.permission_rules_json,
           skill_ids_json = excluded.skill_ids_json,
           builtin = excluded.builtin`,
        roleWriteValues(role, position, role.builtin)
      )
    })
  }

  async remove(id: string): Promise<void> {
    await this.db.query('DELETE FROM roles WHERE id = $1', [id])
  }
}
