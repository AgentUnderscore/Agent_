import { randomUUID } from 'node:crypto'
import type { Task } from '../../shared/harness/domain'
import type {
  CreateRoomInput,
  DelegateRequest,
  DelegateResult,
  PostRoomMessageInput,
  PostRoomMessageResult,
  Room,
  RoomParticipantView,
  RoomSnapshot
} from '../../shared/harness/room'
import type { Receipt, RuntimeResponse } from '../../shared/harness/runtime'
import type { DelegationGraph } from './delegation'
import type { RuntimeAdapterRegistry } from './registry'
import { RoomParticipantIndex } from './room-participants'
import type { RoomRegistry } from './room-registry'
import type { RoomStore } from './room-store'
import type { DelegateOrigin, RoomTaskService } from './room-tasks'
import { RoomTaskService as TaskService } from './room-tasks'
import { RuntimePool } from './runtime-pool'
import type { HarnessStore } from './store'

/** Dependencies for the peer-room orchestrator facade. */
export interface RoomOrchestratorDeps {
  rooms: RoomRegistry
  roomStore: RoomStore
  sessions: HarnessStore
  graph: DelegationGraph
  registry: RuntimeAdapterRegistry
  now?: () => number
  idFactory?: () => string
}

/**
 * When to use: the experimental peer-room feature needs one facade for room
 * creation, routing human messages, delegating tasks from runtime sessions or
 * the host tool, cancelling cascades, and reading the room snapshot.
 */
export class PeerRoomOrchestrator {
  /** Native runtime session id -> room participant lookup for host tools. */
  readonly participants: RoomParticipantIndex
  private readonly pool: RuntimePool
  private readonly tasks: RoomTaskService
  private readonly now: () => number

  constructor(private readonly deps: RoomOrchestratorDeps) {
    this.now = deps.now ?? Date.now
    const idFactory = deps.idFactory ?? randomUUID
    let taskService: RoomTaskService | null = null
    const pool = new RuntimePool({
      registry: deps.registry,
      sessions: deps.sessions,
      rooms: deps.rooms,
      now: this.now,
      idFactory,
      onEvent: async (context, event) => {
        if (taskService) await taskService.handleEvent(context, event)
      },
      onError: async (context, error) => {
        if (taskService) await taskService.handleError(context, error)
      }
    })
    taskService = new TaskService({
      rooms: deps.rooms,
      roomStore: deps.roomStore,
      sessions: deps.sessions,
      graph: deps.graph,
      registry: deps.registry,
      runtime: pool,
      now: this.now,
      idFactory
    })
    this.pool = pool
    this.tasks = taskService
    this.participants = new RoomParticipantIndex(pool, deps.rooms)
  }

  /** Create a peer room with a snapshotted profile/policy and minimal workspace binding. */
  createRoom(input: CreateRoomInput): Promise<Room> {
    return this.deps.rooms.create(input)
  }

  /** List every peer room oldest first. */
  listRooms(): Room[] {
    return this.deps.rooms.list()
  }

  /** Read the full room view: participants with live status, messages, tasks, events. */
  snapshot(roomId: string): RoomSnapshot | null {
    const room = this.deps.rooms.get(roomId)
    if (!room) return null
    const participants: RoomParticipantView[] = room.participants.map((participant) => {
      const busy = this.pool.participantState(room.id, participant.handle).busy
      return {
        ...participant,
        busy,
        status: busy ? 'working' : this.tasks.participantStatus(room.id, participant.handle)
      }
    })
    return {
      room,
      participants,
      messages: this.deps.roomStore.listMessages(roomId),
      tasks: this.deps.graph.listTasks(roomId),
      events: this.deps.roomStore.listEvents(roomId)
    }
  }

  /** Post a human message; `@handle` mentions or an explicit target create root tasks. */
  async postMessage(input: PostRoomMessageInput): Promise<PostRoomMessageResult> {
    await this.tasks.ready()
    return this.tasks.message(input)
  }

  /** Delegate work inside a room from one participant or the human owner. */
  async delegate(origin: DelegateOrigin, request: DelegateRequest): Promise<DelegateResult> {
    await this.tasks.ready()
    return this.tasks.delegate(origin, request)
  }

  /** Route a delegate tool call from its native runtime session id to its room participant. */
  async delegateFromSession(
    nativeSessionId: string | undefined,
    request: DelegateRequest
  ): Promise<DelegateResult> {
    await this.tasks.ready()
    const context = this.pool.resolve(nativeSessionId)
    if (!context) throw new Error('This session is not a participant in a peer room')
    return this.tasks.delegate({ roomId: context.roomId, from: context.handle }, request)
  }

  /** Cancel a task and all its non-terminal descendants. */
  async cancelTask(roomId: string, taskId: string): Promise<Task[]> {
    await this.tasks.ready()
    return this.tasks.cancelTask(roomId, taskId)
  }

  /**
   * When to use: route an approval or question answer to a participant runtime;
   * it first reopens the stored runtime after restart unless `resume: false`
   * and fails with a clear runtime-cannot-resume error when no pending request
   * matches.
   */
  async respond(
    roomId: string,
    handle: string,
    response: RuntimeResponse,
    options: { resume?: boolean } = {}
  ): Promise<Receipt | null> {
    await this.tasks.ready()
    let resumed = false
    if (options.resume !== false) {
      resumed = await this.pool.resume(roomId, handle)
      if (resumed) this.tasks.restoreActive(roomId, handle)
    }
    const receipt = await this.pool.respond(roomId, handle, response)
    if (resumed && (!receipt || receipt.status !== 'accepted')) {
      const reason = receipt?.reason
      throw new Error(
        `Runtime cannot resume: stored runtime has no matching pending request${reason ? ` (${reason})` : ''}`
      )
    }
    return receipt
  }

  /** Close live participant runtime sessions; persisted room state remains. */
  async close(): Promise<void> {
    await this.pool.close()
  }
}
