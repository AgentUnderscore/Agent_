import type { A2uiActionRecord, A2uiSurfaceRecord } from '../../shared/a2ui-channel'
import type { Chat } from '../../shared/chat-types'
import type { Project } from '../../shared/project-types'
import type { Team } from '../../shared/team-types'
import type { AgentRole, Bot } from '../../shared/types'
import { botAppearance, botProfileForWrite } from './domain-rows'
import { jsonbText } from './json-value'

type SqlScalar = string | number | null

/** When to use: both bot adapters bind the same ordered insert/update values. */
export function botWriteValues(bot: Bot, position: number): SqlScalar[] {
  const profile = botProfileForWrite(bot.profile)
  const appearance = botAppearance(bot)
  return [
    bot.id,
    bot.name,
    bot.color,
    bot.createdAt,
    bot.workspace,
    profile.roleID,
    bot.presetID ?? null,
    bot.model !== undefined ? jsonbText(bot.model) : null,
    jsonbText(profile.extra),
    appearance === null ? null : jsonbText(appearance),
    position
  ]
}

/**
 * When to use: both role adapters bind the same ordered values; the caller
 * passes the dialect's builtin representation (0/1 or boolean).
 */
export function roleWriteValues<T extends string | number | boolean | null>(
  role: AgentRole,
  position: number,
  builtin: T
): Array<string | number | T | null> {
  return [
    role.id,
    role.name,
    role.summary,
    role.iconRole,
    role.instructions,
    jsonbText(role.toolPolicy ?? {}),
    role.permissionRules !== undefined ? jsonbText(role.permissionRules) : null,
    jsonbText(role.skillIDs ?? []),
    builtin,
    position
  ]
}

/** When to use: both team adapters bind the same ordered insert/update values. */
export function teamWriteValues(team: Team, position: number): SqlScalar[] {
  return [
    team.id,
    team.name,
    team.brief,
    team.presetID ?? null,
    jsonbText(team.members ?? []),
    team.createdAt,
    team.updatedAt,
    position
  ]
}

/** When to use: both project adapters bind the same ordered insert/update values. */
export function projectWriteValues(project: Project, position: number): SqlScalar[] {
  return [
    project.id,
    project.name,
    project.folder,
    project.brief,
    project.teams !== undefined ? jsonbText(project.teams) : null,
    project.agents !== undefined ? jsonbText(project.agents) : null,
    jsonbText(project.participants ?? []),
    project.createdAt,
    project.updatedAt,
    position
  ]
}

/**
 * When to use: both chat adapters bind the same ordered values; the caller
 * passes the dialect's custom roster representation (0/1 or boolean).
 */
export function chatWriteValues<T extends string | number | boolean | null>(
  chat: Chat,
  position: number,
  customRoster: T
): Array<string | number | T | null> {
  return [
    chat.id,
    chat.name,
    chat.workspace,
    chat.sessionID,
    chat.botID,
    chat.brief ?? null,
    chat.teams !== undefined ? jsonbText(chat.teams) : null,
    chat.projectID ?? null,
    chat.projectTeamID ?? null,
    chat.projectTeamName ?? null,
    customRoster,
    jsonbText(chat.participants ?? []),
    chat.createdAt,
    chat.updatedAt,
    position
  ]
}

/** When to use: both A2UI adapters bind the same ordered surface insert values. */
export function a2uiSurfaceValues(record: A2uiSurfaceRecord): SqlScalar[] {
  return [
    record.id,
    record.sessionID,
    record.title ?? null,
    jsonbText(record.messages ?? []),
    jsonbText(record.surfaceIds ?? []),
    record.componentCount,
    record.createdAt
  ]
}

/** When to use: both A2UI adapters bind the same ordered action insert values. */
export function a2uiActionValues(record: A2uiActionRecord): SqlScalar[] {
  return [
    record.id,
    record.sessionID,
    record.surfaceId,
    record.action,
    jsonbText(record.context ?? {}),
    record.sourceComponentId ?? null,
    record.timestamp ?? null,
    record.userMessage ?? null,
    record.status,
    record.error ?? null,
    record.promptText,
    record.messageID,
    record.createdAt,
    record.updatedAt
  ]
}
