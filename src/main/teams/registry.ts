import { randomUUID } from 'node:crypto'
import type { CreateTeamInput } from '../../shared/team-contracts'
import type { Team, TeamMember } from '../../shared/team-types'
import type { TeamRepository } from '../storage/domain-ports'
import { JsonTeamRepository } from '../storage/json-domain-adapters'

/** A partial update to a team. */
export interface TeamPatch {
  name?: string
  brief?: string
  members?: TeamMember[]
}

/** Store reusable teams: a named roster plus the brief it works from. */
export class TeamRegistry {
  private readonly repository: TeamRepository

  constructor(file: string, repository?: TeamRepository) {
    this.repository = repository ?? new JsonTeamRepository(file)
  }

  async list(): Promise<Team[]> {
    return this.repository.list()
  }

  async get(id: string): Promise<Team | undefined> {
    return (await this.list()).find((team) => team.id === id)
  }

  async create(input: CreateTeamInput & { presetID?: string }): Promise<Team> {
    const now = Date.now()
    const team: Team = {
      id: randomUUID(),
      name: input.name.trim(),
      brief: input.brief?.trim() ?? '',
      members: input.members ?? [],
      ...(input.presetID ? { presetID: input.presetID } : {}),
      createdAt: now,
      updatedAt: now
    }
    await this.repository.save(team)
    return team
  }

  async update(id: string, patch: TeamPatch): Promise<Team> {
    const teams = await this.list()
    const index = teams.findIndex((team) => team.id === id)
    if (index === -1) throw new Error('Team not found')

    const next: Team = { ...teams[index], updatedAt: Date.now() }
    if (patch.name !== undefined) next.name = patch.name.trim()
    if (patch.brief !== undefined) next.brief = patch.brief.trim()
    if (patch.members !== undefined) next.members = patch.members

    await this.repository.save(next)
    return next
  }

  async remove(id: string): Promise<Team[]> {
    const teams = await this.list()
    const next = teams.filter((team) => team.id !== id)
    await this.repository.remove(id)
    return next
  }
}
