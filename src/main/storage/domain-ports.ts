import type { A2uiActionRecord, A2uiSurfaceRecord } from '../../shared/a2ui-channel'
import type { Chat } from '../../shared/chat-types'
import type { SessionFork } from '../../shared/fork-types'
import type { Project } from '../../shared/project-types'
import type { Team } from '../../shared/team-types'
import type { AgentRole, Bot } from '../../shared/types'

/** Async persistence port for stored bots. */
export interface BotRepository {
  /** Bots in creation order. */
  list(): Promise<Bot[]>
  /** Insert a new bot at the end or update the existing row without moving it. */
  save(bot: Bot): Promise<void>
}

/** Async persistence port for the role library. */
export interface RoleRepository {
  /** Roles in stored order. */
  list(): Promise<AgentRole[]>
  /** Insert a new role at the end or update the existing row without moving it. */
  save(role: AgentRole): Promise<void>
  /** Remove one role by id; missing ids are ignored. */
  remove(id: string): Promise<void>
}

/** Async persistence port for reusable teams. */
export interface TeamRepository {
  /** Teams in creation order. */
  list(): Promise<Team[]>
  /** Insert a new team at the end or update the existing row without moving it. */
  save(team: Team): Promise<void>
  /** Remove one team by id; missing ids are ignored. */
  remove(id: string): Promise<void>
}

/** Async persistence port for user projects. */
export interface ProjectRepository {
  /** Projects in creation order. */
  list(): Promise<Project[]>
  /** Insert a new project at the end or update the existing row without moving it. */
  save(project: Project): Promise<void>
  /** Remove one project by id; missing ids are ignored. */
  remove(id: string): Promise<void>
}

/** Async persistence port for chats, their participants and workspace paths. */
export interface ChatRepository {
  /** Chats in creation order. */
  list(): Promise<Chat[]>
  /** Insert a new chat at the end or update the existing row without moving it. */
  save(chat: Chat): Promise<void>
  /** Remove one chat by id; missing ids are ignored. */
  remove(id: string): Promise<void>
}

/** Async persistence port for app-owned session fork links. */
export interface SessionForkRepository {
  /** Fork links in recorded order. */
  list(): Promise<SessionFork[]>
  /** Record a fork, replacing any earlier link with the same fork id at the end. */
  record(fork: SessionFork): Promise<void>
  /** Remove one fork link by its fork id. */
  forget(forkID: string): Promise<void>
}

/** One complete A2UI feed snapshot, surfaces and actions in feed order. */
export interface A2uiFeedSnapshot {
  surfaces: A2uiSurfaceRecord[]
  actions: A2uiActionRecord[]
}

/** Async persistence port for the bounded A2UI surface/action feed. */
export interface A2uiFeedRepository {
  /** Load every kept surface and action in feed order. */
  load(): Promise<A2uiFeedSnapshot>
  /** Replace the stored feed with one pruned snapshot atomically. */
  save(feed: A2uiFeedSnapshot): Promise<void>
}
