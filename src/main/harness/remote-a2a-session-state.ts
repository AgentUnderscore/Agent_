import type { Artifact as SdkArtifact } from '@a2a-js/sdk'
import type { RuntimeInput } from '../../shared/harness/runtime'
import type { RemoteA2aClient } from './remote-a2a-client'
import type { A2aPendingPrompt, A2aTaskState } from './remote-a2a-messages'
import type { RuntimeEventQueue } from './runtime-event-queue'

/** A prompt the turn is waiting for the user to answer. */
export interface A2aPendingWait {
  prompt: A2aPendingPrompt
  resolve: (answer: string | null) => void
}

/** The input-required status captured from the remote task. */
export interface A2aInterrupted {
  text: string
  metadata?: Record<string, unknown>
}

/** Mutable state for one in-flight remote A2A turn. */
export interface A2aTurnState {
  turnId: string
  abort: AbortController
  interruptMode: 'interrupt' | 'cancel' | null
  finished: boolean
  taskId: string | null
  lastState: A2aTaskState | null
  lastStatusText: string
  interrupted: A2aInterrupted | null
  artifacts: Map<string, SdkArtifact>
  pending: A2aPendingWait | null
  promptRound: number
  directMessageText: string
  /** Resolves when an in-flight CancelTask attempt has settled. */
  interruptGate: Promise<void> | null
  releaseInterrupt: (() => void) | null
}

/** Everything one remote A2A session owns across turns. */
export interface A2aSessionState {
  id: string
  /** A2A context id reused across turns so the remote agent groups the room. */
  contextId: string
  client: RemoteA2aClient
  now: () => number
  idFactory: () => string
  queue: RuntimeEventQueue
  turn: A2aTurnState | null
  queued: RuntimeInput[]
  closed: boolean
  closePromise: Promise<void> | null
  pollIntervalMs: number
  cancelTimeoutMs: number
}

/** Create fresh turn state with an independent abort controller. */
export function newA2aTurn(turnId: string): A2aTurnState {
  return {
    turnId,
    abort: new AbortController(),
    interruptMode: null,
    finished: false,
    taskId: null,
    lastState: null,
    lastStatusText: '',
    interrupted: null,
    artifacts: new Map(),
    pending: null,
    promptRound: 0,
    directMessageText: '',
    interruptGate: null,
    releaseInterrupt: null
  }
}
