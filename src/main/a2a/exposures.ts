import { createHash } from 'node:crypto'
import type { BotRegistry } from '../bots/registry'
import type { TeamRegistry } from '../teams/registry'
import type { RoomParticipantInput } from '../../shared/harness/room'
import type { A2aExposure } from '../../shared/a2a-server'
import type { Bot } from '../../shared/types'

/** Registry reads needed to resolve exposed agents and teams. */
export interface ExposureDirectories {
  bots: Pick<BotRegistry, 'list' | 'get'>
  teams: Pick<TeamRegistry, 'list' | 'get'>
}

/** An exposure resolved to its display identity and ordered room participants. */
export interface ResolvedExposure {
  exposure: A2aExposure
  id: string
  kind: A2aExposure['kind']
  targetId: string
  name: string
  description: string
  participants: RoomParticipantInput[]
}

function modelRef(bot: Bot): string | undefined {
  return bot.model ? `${bot.model.providerID}/${bot.model.id}` : undefined
}

function agentMetadata(bot: Bot, title: string | undefined): Record<string, unknown> {
  const model = modelRef(bot)
  return {
    botID: bot.id,
    ...(title ? { title } : {}),
    ...(model ? { model } : {})
  }
}

function agentExposure(bot: Bot, exposure: A2aExposure): ResolvedExposure {
  const model = modelRef(bot)
  const description = bot.profile.description?.trim() || bot.name
  return {
    exposure,
    id: exposure.id,
    kind: exposure.kind,
    targetId: exposure.targetId,
    name: bot.name,
    description,
    participants: [
      {
        name: bot.name,
        adapterId: 'opencode',
        ...(model ? { model } : {}),
        metadata: agentMetadata(bot, bot.name)
      }
    ]
  }
}

async function teamParticipant(
  directories: ExposureDirectories,
  member: { kind: 'agent' | 'opencode'; id: string; name: string }
): Promise<RoomParticipantInput> {
  if (member.kind === 'opencode') {
    return {
      name: member.name.trim() || member.id,
      adapterId: 'opencode',
      metadata: { agent: member.id }
    }
  }
  const bot = await directories.bots.get(member.id)
  if (!bot) throw new Error(`Agent not found: ${member.id}`)
  const model = modelRef(bot)
  return {
    name: bot.name.trim() || member.name.trim() || member.id,
    adapterId: 'opencode',
    ...(model ? { model } : {}),
    metadata: agentMetadata(bot, undefined)
  }
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue)
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, stableValue(record[key])])
    )
  }
  return value
}

/**
 * When to use: a persisted room or cached A2A runtime must be invalidated when
 * the exposed target, its display identity or its ordered participants change.
 */
export function exposureFingerprint(resolved: ResolvedExposure): string {
  const payload = {
    id: resolved.id,
    kind: resolved.kind,
    targetId: resolved.targetId,
    name: resolved.name,
    description: resolved.description,
    participants: resolved.participants.map((participant) => ({
      name: participant.name,
      adapterId: participant.adapterId,
      ...(participant.handle ? { handle: participant.handle } : {}),
      ...(participant.description ? { description: participant.description } : {}),
      ...(participant.model ? { model: participant.model } : {}),
      ...(participant.metadata ? { metadata: stableValue(participant.metadata) } : {})
    }))
  }
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}

/**
 * When to use: an A2A exposure must resolve its agent or team target into a
 * display card identity and ordered room participants before binding a room.
 */
export async function resolveExposure(
  directories: ExposureDirectories,
  exposure: A2aExposure
): Promise<ResolvedExposure> {
  if (exposure.kind === 'agent') {
    const bot = await directories.bots.get(exposure.targetId)
    if (!bot) throw new Error(`Agent not found: ${exposure.targetId}`)
    return agentExposure(bot, exposure)
  }
  const team = await directories.teams.get(exposure.targetId)
  if (!team) throw new Error(`Team not found: ${exposure.targetId}`)
  if (team.members.length === 0) throw new Error(`Team has no members: ${team.name}`)
  const participants: RoomParticipantInput[] = []
  for (const member of team.members) {
    participants.push(await teamParticipant(directories, member))
  }
  return {
    exposure,
    id: exposure.id,
    kind: exposure.kind,
    targetId: exposure.targetId,
    name: team.name,
    description: team.brief.trim() || team.name,
    participants
  }
}
