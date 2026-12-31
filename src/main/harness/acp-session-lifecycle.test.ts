import type { RequestPermissionRequest } from '@agentclientprotocol/sdk'
import { describe, expect, it, vi } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import { AcpRequestBroker } from './acp-request-broker'
import type { AcpSessionState } from './acp-session-state'
import { sendInput } from './acp-session-lifecycle'
import { respondToSession } from './runtime-commands'

const NOW = 1_700_000_000_000

function permissionRequest(toolCallId: string): RequestPermissionRequest {
  return {
    sessionId: 'runtime-lifecycle',
    toolCall: { toolCallId, title: 'Run command', kind: 'execute' },
    options: [
      { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' }
    ]
  } as unknown as RequestPermissionRequest
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 10; index += 1) await Promise.resolve()
}

describe('ACP session turn completion', () => {
  it('cancels a pending approval when the prompt completes and rejects a stale answer', async () => {
    const events: RuntimeEvent[] = []
    let sequence = 0
    let pendingApproval: Promise<{ outcome: { outcome: string } }> | undefined
    const request = vi.fn(async () => ({ stopReason: 'end_turn' }))
    const state = {
      id: 'runtime-lifecycle',
      nativeRef: 'native-1',
      closed: false,
      idFactory: () => `id-${++sequence}`,
      now: () => NOW,
      queue: {
        push: (event: RuntimeEvent) => events.push(event),
        end: () => undefined
      },
      mapper: { beginTurn: () => undefined, endTurn: () => undefined },
      turnId: null,
      interruptMode: null,
      queued: [],
      transport: { connection: { agent: { request } } },
      sdk: { methods: { agent: { session: { prompt: 'session/prompt' } } } }
    } as unknown as AcpSessionState
    const broker = new AcpRequestBroker({
      sessionId: state.id,
      now: () => NOW,
      idFactory: state.idFactory,
      emit: (event) => state.queue.push(event),
      turnId: () => state.turnId ?? undefined
    })
    state.broker = broker
    request.mockImplementation(async () => {
      pendingApproval = broker.handlePermission(permissionRequest('tc-pending'))
      return { stopReason: 'end_turn' }
    })

    const receipt = await sendInput(state, { text: 'finish' }, 'queue')
    expect(receipt.status).toBe('accepted')
    await flushMicrotasks()

    expect(pendingApproval).toBeDefined()
    await expect(pendingApproval).resolves.toEqual({ outcome: { outcome: 'cancelled' } })
    expect(events.map((event) => event.type)).toEqual([
      'turn.started',
      'approval.requested',
      'approval.answered',
      'turn.ended'
    ])
    const requested = events[1]!
    const approvalId = requested.type === 'approval.requested' ? requested.approvalId : ''
    expect(events[2]).toMatchObject({
      type: 'approval.answered',
      approvalId,
      decision: 'denied',
      reason: 'The request was cancelled.'
    })
    expect(events[3]).toMatchObject({ type: 'turn.ended', outcome: 'completed' })

    await expect(
      respondToSession(state, state.turnId, {
        kind: 'approval',
        approvalId,
        decision: 'approved'
      })
    ).resolves.toMatchObject({
      status: 'rejected',
      mode: 'respond',
      reason: 'No pending approval'
    })
    expect(broker.pending()).toBe(0)
    expect(events.filter((event) => event.type === 'approval.answered')).toHaveLength(1)
  })
})
