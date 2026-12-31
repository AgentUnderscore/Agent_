import { randomUUID } from 'node:crypto'
import type { CreateRoleInput } from '../../shared/role-contracts'
import { buildDefaultRoles, DEFAULT_ROLE_TOOLS } from '../../shared/roles'
import type { AgentRole, ToolPermission } from '../../shared/types'
import type { RoleRepository } from '../storage/domain-ports'
import { JsonRoleRepository } from '../storage/json-domain-adapters'

/** A partial update to a role. */
export interface RolePatch {
  name?: string
  summary?: string
  iconRole?: string
  instructions?: string
  toolPolicy?: Record<string, ToolPermission>
}

/** Store the role library, seeding the shipped roles on first read. */
export class RoleRegistry {
  private readonly repository: RoleRepository

  constructor(file: string, repository?: RoleRepository) {
    this.repository = repository ?? new JsonRoleRepository(file)
  }

  async list(): Promise<AgentRole[]> {
    const roles = await this.repository.list()
    const defaults = buildDefaultRoles()
    const known = new Set(roles.map((role) => role.id))
    const missing = defaults.filter((role) => !known.has(role.id))
    if (missing.length === 0) return roles
    // A newly shipped builtin must reach existing installs without touching
    // roles the user already has or has edited.
    for (const role of missing) await this.repository.save(role)
    return [...roles, ...missing]
  }

  /** One role by id, or undefined when it no longer exists. */
  async get(id: string): Promise<AgentRole | undefined> {
    return (await this.list()).find((role) => role.id === id)
  }

  async create(input: CreateRoleInput): Promise<AgentRole> {
    await this.list()
    const role: AgentRole = {
      id: randomUUID(),
      name: input.name.trim(),
      summary: input.summary?.trim() ?? '',
      iconRole: input.iconRole,
      instructions: input.instructions ?? '',
      toolPolicy: { ...DEFAULT_ROLE_TOOLS, ...input.toolPolicy },
      skillIDs: [],
      builtin: false
    }
    await this.repository.save(role)
    return role
  }

  async update(id: string, patch: RolePatch): Promise<AgentRole> {
    const roles = await this.list()
    const index = roles.findIndex((role) => role.id === id)
    if (index === -1) throw new Error('Role not found')

    const current = roles[index]
    const next: AgentRole = {
      ...current,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.summary !== undefined ? { summary: patch.summary } : {}),
      ...(patch.iconRole !== undefined ? { iconRole: patch.iconRole } : {}),
      ...(patch.instructions !== undefined ? { instructions: patch.instructions } : {}),
      ...(patch.toolPolicy ? { toolPolicy: { ...current.toolPolicy, ...patch.toolPolicy } } : {})
    }

    await this.repository.save(next)
    return next
  }

  async remove(id: string): Promise<AgentRole[]> {
    const roles = await this.list()
    const role = roles.find((item) => item.id === id)
    if (!role) throw new Error('Role not found')
    if (role.builtin) throw new Error('Built-in roles cannot be deleted')
    await this.repository.remove(id)
    return roles.filter((item) => item.id !== id)
  }
}
