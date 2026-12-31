import { resolve } from 'node:path'
import { DEFAULT_GLOBAL_SCOPE_ID, type MemoryContext } from '../../shared/memory'
import type { MemorySessionLinks } from './session-links'

/** The local user principal id used by UI-initiated memory actions. */
export const LOCAL_USER_MEMORY_ID = 'local'

/** Room participant identity resolved from a native runtime session id. */
export interface ResolvedRoomParticipant {
  roomId: string
  handle: string
  projectFolder?: string
}

/** Inputs the resolver needs to map a real invocation to a memory context. */
export interface MemoryContextResolverDeps {
  /** Late-bound room participant lookup; absent means rooms are unavailable. */
  resolveParticipant?: (sessionID: string) => ResolvedRoomParticipant | null
  /** Session links recorded by the scheduler before a prompt. */
  links?: MemorySessionLinks
  /** Durable chat record linked to a session, when one exists. */
  chatForSession?: (
    sessionID: string
  ) => Promise<{ botID: string; projectID?: string } | null>
  /** Resolve a room's project folder to a project id. */
  projectForFolder?: (folder: string) => Promise<string | null>
  /** Fallback agent lookup for sessions created outside the chat flow. */
  agentForSession?: (sessionID: string) => Promise<string | null>
}

/** Build the local user context for UI and user-only memory actions. */
export function uiMemoryContext(): MemoryContext {
  return {
    principal: { kind: 'user', id: LOCAL_USER_MEMORY_ID },
    globalScopeId: DEFAULT_GLOBAL_SCOPE_ID,
    origin: 'ui'
  }
}

/** Compare two project folder paths using the platform's path rules. */
function sameFolder(left: string, right: string): boolean {
  const a = resolve(left)
  const b = resolve(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

/** Build a folder -> project id lookup for resolving room project scope. */
export function folderProjectMatcher(
  projects: Pick<{ list(): Promise<Array<{ id: string; folder: string }>> }, 'list'>
): (folder: string) => Promise<string | null> {
  return async (folder) => {
    const match = (await projects.list()).find((project) => sameFolder(project.folder, folder))
    return match?.id ?? null
  }
}

/**
 * When to use: memory host tools need a MemoryContext resolved in main from the
 * real session invocation, never from model text. Rooms win, then scheduler
 * links, then chat links, then a plain-session agent fallback.
 */
export class MemoryContextResolver {
  constructor(private readonly deps: MemoryContextResolverDeps) {}

  /** Resolve one calling session into its memory context. */
  async resolveSession(sessionID: string): Promise<MemoryContext> {
    const participant = this.deps.resolveParticipant?.(sessionID)
    if (participant) {
      const projectId = participant.projectFolder
        ? await this.deps.projectForFolder?.(participant.projectFolder).catch(() => null)
        : null
      return {
        principal: { kind: 'agent', id: participant.handle },
        sessionId: sessionID,
        roomId: participant.roomId,
        agentId: `room:${participant.roomId}:${participant.handle}`,
        ...(projectId ? { projectId } : {}),
        origin: 'room'
      }
    }
    const link = this.deps.links?.get(sessionID)
    if (link) {
      return {
        principal: { kind: 'agent', id: link.botID },
        sessionId: sessionID,
        agentId: link.botID,
        ...(link.projectID ? { projectId: link.projectID } : {}),
        origin: 'schedule'
      }
    }
    const chat = await this.deps.chatForSession?.(sessionID).catch(() => null)
    if (chat) {
      return {
        principal: { kind: 'agent', id: chat.botID },
        sessionId: sessionID,
        agentId: chat.botID,
        ...(chat.projectID ? { projectId: chat.projectID } : {}),
        origin: 'chat'
      }
    }
    const botID = await this.deps.agentForSession?.(sessionID).catch(() => null)
    return {
      principal: { kind: 'agent', id: botID ?? sessionID },
      sessionId: sessionID,
      ...(botID ? { agentId: botID } : {}),
      origin: 'chat'
    }
  }
}
