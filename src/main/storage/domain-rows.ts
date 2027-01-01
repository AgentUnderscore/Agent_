import type {
  A2uiActionRecord,
  A2uiActionStatus,
  A2uiSurfaceRecord
} from '../../shared/a2ui-channel'
import type { Chat, ChatParticipant, ChatTeamRef } from '../../shared/chat-types'
import type { SessionFork, SessionForkMode } from '../../shared/fork-types'
import type { Project, ProjectTeamRef } from '../../shared/project-types'
import type { Team, TeamMember } from '../../shared/team-types'
import type {
  AgentIconRef,
  AgentProfile,
  AgentRole,
  Bot,
  ModelRef,
  ToolPermission
} from '../../shared/types'
import type { PermissionRule } from '../../shared/permissions'
import { DEFAULT_ROLE_ID } from '../../shared/roles'
import { parseJsonText } from './json-value'

/** Raw row shape for one bots row with JSON document columns decoded to text. */
export interface BotRow {
  id: string
  name: string
  color: string
  created_at: number
  workspace: string
  role_id: string
  preset_id: string | null
  model_json: string | null
  profile_json: string | null
  appearance_json: string | null
}

/** Optional avatar fields persisted as the bots appearance JSON document. */
export interface BotAppearance {
  avatar?: AgentIconRef
  avatarBackground?: string | null
}

/** Raw row shape for one roles row with JSON document columns decoded to text. */
export interface RoleRow {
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

/** Raw row shape for one teams row with JSON document columns decoded to text. */
export interface TeamRow {
  id: string
  name: string
  brief: string
  preset_id: string | null
  members_json: string | null
  created_at: number
  updated_at: number
}

/** Raw row shape for one projects row with JSON document columns decoded to text. */
export interface ProjectRow {
  id: string
  name: string
  folder: string
  brief: string
  teams_json: string | null
  agents_json: string | null
  participants_json: string | null
  created_at: number
  updated_at: number
}

/** Raw row shape for one chats row with JSON document columns decoded to text. */
export interface ChatRow {
  id: string
  name: string
  workspace: string
  session_id: string
  bot_id: string
  brief: string | null
  teams_json: string | null
  project_id: string | null
  project_team_id: string | null
  project_team_name: string | null
  custom_roster: number | null
  participants_json: string | null
  created_at: number
  updated_at: number
}

/** Raw row shape for one session_forks row. */
export interface ForkRow {
  fork_id: string
  source_id: string
  mode: string
  created_at: number
}

/** Raw row shape for one a2ui_surfaces row with JSON documents decoded to text. */
export interface SurfaceRow {
  id: string
  session_id: string
  title: string | null
  messages_json: string | null
  surface_ids_json: string | null
  component_count: number
  created_at: number
}

/** Raw row shape for one a2ui_actions row with JSON documents decoded to text. */
export interface ActionRow {
  id: string
  session_id: string
  surface_id: string
  action: string
  context_json: string | null
  source_component_id: string | null
  timestamp: string | null
  user_message: string | null
  status: string
  error: string | null
  prompt_text: string
  message_id: string
  created_at: number
  updated_at: number
}

/**
 * When to use: both storage adapters need the same appearance JSON document
 * for a bot, or null when neither avatar field is set.
 */
export function botAppearance(bot: Bot): BotAppearance | null {
  if (bot.avatar === undefined && bot.avatarBackground === undefined) return null
  const appearance: BotAppearance = {}
  if (bot.avatar !== undefined) appearance.avatar = bot.avatar
  if (bot.avatarBackground !== undefined) appearance.avatarBackground = bot.avatarBackground
  return appearance
}

/**
 * When to use: both SQLite and Postgres bot repositories read a row and need
 * the canonical Bot shape with profile role id reattached.
 */
export function toBot(row: BotRow): Bot {
  const extra: Partial<AgentProfile> =
    parseJsonText<Omit<AgentProfile, 'roleID'>>(row.profile_json) ?? {}
  const appearance = parseJsonText<BotAppearance>(row.appearance_json)
  const model = parseJsonText<ModelRef>(row.model_json)
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    createdAt: row.created_at,
    workspace: row.workspace,
    profile: { ...extra, roleID: row.role_id, skillIDs: extra.skillIDs ?? [] },
    ...(model !== undefined ? { model } : {}),
    ...(row.preset_id !== null ? { presetID: row.preset_id } : {}),
    ...(appearance?.avatar !== undefined ? { avatar: appearance.avatar } : {}),
    ...(appearance && appearance.avatarBackground !== undefined
      ? { avatarBackground: appearance.avatarBackground }
      : {})
  }
}

/** When to use: both role repositories read a row and need the AgentRole shape. */
export function toRole(row: RoleRow): AgentRole {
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

/** When to use: both team repositories read a row and need the Team shape. */
export function toTeam(row: TeamRow): Team {
  return {
    id: row.id,
    name: row.name,
    brief: row.brief,
    members: parseJsonText<TeamMember[]>(row.members_json) ?? [],
    ...(row.preset_id !== null ? { presetID: row.preset_id } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/** When to use: both project repositories read a row and need the Project shape. */
export function toProject(row: ProjectRow): Project {
  const teams = parseJsonText<ProjectTeamRef[]>(row.teams_json)
  const agents = parseJsonText<string[]>(row.agents_json)
  return {
    id: row.id,
    name: row.name,
    folder: row.folder,
    brief: row.brief,
    ...(teams !== undefined ? { teams } : {}),
    ...(agents !== undefined ? { agents } : {}),
    participants: parseJsonText<ChatParticipant[]>(row.participants_json) ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/** When to use: both chat repositories read a row and need the Chat shape. */
export function toChat(row: ChatRow): Chat {
  const teams = parseJsonText<ChatTeamRef[]>(row.teams_json)
  return {
    id: row.id,
    name: row.name,
    workspace: row.workspace,
    sessionID: row.session_id,
    botID: row.bot_id,
    ...(row.brief !== null ? { brief: row.brief } : {}),
    ...(teams !== undefined ? { teams } : {}),
    ...(row.project_id !== null ? { projectID: row.project_id } : {}),
    ...(row.project_team_id !== null ? { projectTeamID: row.project_team_id } : {}),
    ...(row.project_team_name !== null ? { projectTeamName: row.project_team_name } : {}),
    ...(row.custom_roster !== null ? { customRoster: row.custom_roster !== 0 } : {}),
    participants: parseJsonText<ChatParticipant[]>(row.participants_json) ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/** When to use: both fork repositories read a row and need the SessionFork shape. */
export function toFork(row: ForkRow): SessionFork {
  return {
    forkID: row.fork_id,
    sourceID: row.source_id,
    mode: row.mode as SessionForkMode,
    createdAt: row.created_at
  }
}

/** When to use: both A2UI repositories read a surface row and need the record shape. */
export function toSurface(row: SurfaceRow): A2uiSurfaceRecord {
  return {
    id: row.id,
    sessionID: row.session_id,
    ...(row.title !== null ? { title: row.title } : {}),
    messages: parseJsonText<Record<string, unknown>[]>(row.messages_json) ?? [],
    surfaceIds: parseJsonText<string[]>(row.surface_ids_json) ?? [],
    componentCount: row.component_count,
    createdAt: row.created_at
  }
}

/** When to use: both A2UI repositories read an action row and need the record shape. */
export function toAction(row: ActionRow): A2uiActionRecord {
  return {
    id: row.id,
    sessionID: row.session_id,
    surfaceId: row.surface_id,
    action: row.action,
    context: parseJsonText<Record<string, unknown>>(row.context_json) ?? {},
    ...(row.source_component_id !== null ? { sourceComponentId: row.source_component_id } : {}),
    ...(row.timestamp !== null ? { timestamp: row.timestamp } : {}),
    ...(row.user_message !== null ? { userMessage: row.user_message } : {}),
    status: row.status as A2uiActionStatus,
    ...(row.error !== null ? { error: row.error } : {}),
    promptText: row.prompt_text,
    messageID: row.message_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/** When to use: both bot repositories save a bot by reattaching the profile role id. */
export function botProfileForWrite(profile: AgentProfile | undefined): {
  roleID: string
  extra: Omit<AgentProfile, 'roleID'>
} {
  const { roleID, ...extra } = profile ?? { roleID: DEFAULT_ROLE_ID, skillIDs: [] }
  return { roleID: roleID ?? DEFAULT_ROLE_ID, extra }
}
