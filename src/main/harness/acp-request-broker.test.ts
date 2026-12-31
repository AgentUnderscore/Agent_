import type { RequestPermissionRequest } from '@agentclientprotocol/sdk'
import { describe, expect, it, vi, type Mock } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import { AcpRequestBroker, type AcpRequestBrokerOptions } from './acp-request-broker'

const NOW = 1_700_000_000_000

const ALLOW_ONCE = { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' as const }
const ALLOW_ALWAYS = { optionId: 'allow-always', name: 'Always', kind: 'allow_always' as const }
const REJECT_ONCE = { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' as const }
const REJECT_ALWAYS = { optionId: 'reject-always', name: 'Never', kind: 'reject_always' as const }

function setup(overrides: Partial<AcpRequestBrokerOptions> = {}): {
  broker: AcpRequestBroker
  emit: Mock<(event: RuntimeEvent) => void>
} {
  const emit = vi.fn<(event: RuntimeEvent) => void>()
  let nextId = 0
  const broker = new AcpRequestBroker({
    sessionId: 'sess-1',
    now: () => NOW,
    idFactory: () => `gen-${++nextId}`,
    emit,
    turnId: () => 'turn-1',
    ...overrides
  })
  return { broker, emit }
}

function request(
  toolCall: Record<string, unknown>,
  options: unknown[] = [ALLOW_ONCE, REJECT_ONCE]
): RequestPermissionRequest {
  return {
    sessionId: 'sess-1',
    toolCall: { toolCallId: 'tc-1', ...toolCall },
    options
  } as unknown as RequestPermissionRequest
}

describe('AcpRequestBroker permission requests', () => {
  it('emits approval.requested with title, detail and turn correlation', async () => {
    const { broker, emit } = setup()
    const pending = broker.handlePermission(
      request(
        {
          title: 'Run command',
          rawInput: { command: 'ls -la' },
          content: [{ type: 'content', content: { type: 'text', text: 'output' } }],
          locations: [{ path: '/a' }, { path: '/b' }, { bad: true }],
          kind: 'execute'
        },
        [ALLOW_ONCE, REJECT_ONCE]
      )
    )

    expect(emit).toHaveBeenCalledWith({
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'approval.requested',
      approvalId: 'tc-1',
      title: 'Run command',
      detail: 'ls -la — output — path: /a, /b — execute'
    })
    expect(broker.pending()).toBe(1)

    expect(
      broker.respond({ kind: 'approval', approvalId: 'tc-1', decision: 'approved' })
    ).toEqual({ accepted: true, turnId: 'turn-1' })
    await expect(pending).resolves.toEqual({
      outcome: { outcome: 'selected', optionId: 'allow-once' }
    })
    expect(emit).toHaveBeenLastCalledWith({
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'approval.answered',
      approvalId: 'tc-1',
      decision: 'approved'
    })
  })

  it('derives title and detail fallbacks from name, raw input, content, locations and kind', () => {
    const cases: Array<{ toolCall: Record<string, unknown>; title: string; detail?: string }> = [
      { toolCall: {}, title: 'Allow tool action' },
      { toolCall: { title: '', name: 'bash' }, title: 'bash' },
      { toolCall: { rawInput: { command: 'echo hi' } }, title: 'Allow tool action', detail: 'echo hi' },
      { toolCall: { rawInput: { cwd: '/repo' } }, title: 'Allow tool action', detail: '{"cwd":"/repo"}' },
      { toolCall: { rawInput: {} }, title: 'Allow tool action' },
      {
        toolCall: { content: [{ type: 'content', content: { type: 'text', text: 'snippet' } }] },
        title: 'Allow tool action',
        detail: 'snippet'
      },
      {
        toolCall: { locations: [{ path: '/one' }] },
        title: 'Allow tool action',
        detail: 'path: /one'
      },
      { toolCall: { kind: 'edit' }, title: 'Allow tool action', detail: 'edit' }
    ]

    for (const { toolCall, title, detail } of cases) {
      const { broker, emit } = setup()
      const pending = broker.handlePermission(request(toolCall))
      const requested = emit.mock.calls[0]?.[0]
      expect(requested).toMatchObject({ type: 'approval.requested', title })
      if (detail === undefined) expect(requested).not.toHaveProperty('detail')
      else expect(requested).toMatchObject({ detail })
      broker.cancelPending()
      void pending
    }
  })

  it('keeps the request-time turn id and falls back when turnId is absent', async () => {
    let turn: string | undefined = 'turn-1'
    const { broker, emit } = setup({ turnId: () => turn })
    const first = broker.handlePermission(request({ toolCallId: 'first' }))
    turn = 'turn-2'
    expect(
      broker.respond({ kind: 'approval', approvalId: 'first', decision: 'approved' })
    ).toEqual({ accepted: true, turnId: 'turn-1' })
    await expect(first).resolves.toMatchObject({ outcome: { outcome: 'selected' } })
    expect(emit.mock.calls.at(-1)?.[0]).toMatchObject({ type: 'approval.answered', turnId: 'turn-1' })

    turn = undefined
    const second = broker.handlePermission(request({ toolCallId: 'second' }))
    const requested = emit.mock.calls.at(-1)?.[0]
    expect(requested).not.toHaveProperty('turnId')
    expect(
      broker.respond({ kind: 'approval', approvalId: 'second', decision: 'denied' })
    ).toEqual({ accepted: true })
    const answered = emit.mock.calls.at(-1)?.[0]
    expect(answered).toMatchObject({ type: 'approval.answered', decision: 'denied' })
    expect(answered).not.toHaveProperty('turnId')
    await expect(second).resolves.toMatchObject({ outcome: { outcome: 'selected' } })
  })
})

describe('AcpRequestBroker decisions and option mapping', () => {
  it.each([
    {
      name: 'approve prefers allow_once over allow_always',
      options: [ALLOW_ALWAYS, ALLOW_ONCE],
      decision: 'approved' as const,
      optionId: 'allow-once'
    },
    {
      name: 'approve falls back to allow_always',
      options: [ALLOW_ALWAYS, REJECT_ONCE],
      decision: 'approved' as const,
      optionId: 'allow-always'
    },
    {
      name: 'deny prefers reject_once over reject_always',
      options: [REJECT_ALWAYS, REJECT_ONCE],
      decision: 'denied' as const,
      optionId: 'reject-once'
    },
    {
      name: 'deny falls back to reject_always',
      options: [ALLOW_ONCE, REJECT_ALWAYS],
      decision: 'denied' as const,
      optionId: 'reject-always'
    }
  ])('$name', async ({ options, decision, optionId }) => {
    const { broker, emit } = setup()
    const pending = broker.handlePermission(request({ toolCallId: 'tc-map' }, options))
    expect(
      broker.respond({ kind: 'approval', approvalId: 'tc-map', decision, reason: 'policy' })
    ).toEqual({ accepted: true, turnId: 'turn-1' })
    await expect(pending).resolves.toEqual({
      outcome: { outcome: 'selected', optionId }
    })
    expect(emit.mock.calls.at(-1)?.[0]).toMatchObject({
      type: 'approval.answered',
      approvalId: 'tc-map',
      decision,
      reason: 'policy'
    })
  })

  it.each(['approved', 'denied'] as const)(
    'resolves %s as cancelled when no allow/reject option is available',
    async (decision) => {
      const { broker } = setup()
      const pending = broker.handlePermission(request({ toolCallId: 'no-options' }, []))
      expect(
        broker.respond({ kind: 'approval', approvalId: 'no-options', decision })
      ).toEqual({ accepted: true, turnId: 'turn-1' })
      await expect(pending).resolves.toEqual({ outcome: { outcome: 'cancelled' } })
      expect(broker.pending()).toBe(0)
    }
  )

  it('treats malformed option lists as missing options', async () => {
    const { broker } = setup()
    const pending = broker.handlePermission(request({ toolCallId: 'bad-options' }, 'bad' as never))
    broker.respond({ kind: 'approval', approvalId: 'bad-options', decision: 'approved' })
    await expect(pending).resolves.toEqual({ outcome: { outcome: 'cancelled' } })
  })
})

describe('AcpRequestBroker ids, stale responses and cancellation', () => {
  it('generates an approval id when toolCallId is absent and avoids duplicate ids', () => {
    const { broker, emit } = setup()
    void broker.handlePermission(request({ toolCallId: undefined }))
    void broker.handlePermission(request({ toolCallId: 'tc-1' }))
    void broker.handlePermission(request({ toolCallId: 'tc-1' }))

    expect(emit.mock.calls.map(([event]) => (event as { approvalId?: string }).approvalId)).toEqual([
      'gen-1',
      'tc-1',
      'gen-2'
    ])
    expect(broker.pending()).toBe(3)
    broker.cancelPending()
  })

  it('rejects stale approval answers and question responses without emitting events', async () => {
    const { broker, emit } = setup()
    expect(
      broker.respond({ kind: 'approval', approvalId: 'missing', decision: 'approved' })
    ).toEqual({ accepted: false, reason: 'No pending approval' })
    expect(emit).not.toHaveBeenCalled()

    const pending = broker.handlePermission(request({ toolCallId: 'tc-1' }))
    expect(
      broker.respond({ kind: 'question', questionId: 'q1', answer: 'yes' })
    ).toEqual({ accepted: false, reason: 'ACP does not support clarifying questions' })
    expect(broker.pending()).toBe(1)
    expect(emit).toHaveBeenCalledTimes(1)

    expect(
      broker.respond({ kind: 'approval', approvalId: 'tc-1', decision: 'approved' })
    ).toEqual({ accepted: true, turnId: 'turn-1' })
    expect(
      broker.respond({ kind: 'approval', approvalId: 'tc-1', decision: 'denied' })
    ).toEqual({ accepted: false, reason: 'No pending approval' })
    await expect(pending).resolves.toMatchObject({ outcome: { outcome: 'selected' } })
    expect(emit).toHaveBeenCalledTimes(2)
  })

  it('cancelPending resolves every pending request as cancelled and emits answered events', async () => {
    let turn: string | undefined = 'turn-1'
    const { broker, emit } = setup({ turnId: () => turn })
    const withTurn = broker.handlePermission(request({ toolCallId: 'a' }))
    turn = undefined
    const withoutTurn = broker.handlePermission(request({ toolCallId: 'b' }))

    broker.cancelPending('stop now')

    await expect(withTurn).resolves.toEqual({ outcome: { outcome: 'cancelled' } })
    await expect(withoutTurn).resolves.toEqual({ outcome: { outcome: 'cancelled' } })
    expect(broker.pending()).toBe(0)
    expect(emit.mock.calls.slice(2).map(([event]) => event)).toEqual([
      {
        sessionId: 'sess-1',
        at: NOW,
        turnId: 'turn-1',
        type: 'approval.answered',
        approvalId: 'a',
        decision: 'denied',
        reason: 'stop now'
      },
      {
        sessionId: 'sess-1',
        at: NOW,
        type: 'approval.answered',
        approvalId: 'b',
        decision: 'denied',
        reason: 'stop now'
      }
    ])
    expect(
      broker.respond({ kind: 'approval', approvalId: 'a', decision: 'approved' })
    ).toEqual({ accepted: false, reason: 'No pending approval' })
    broker.cancelPending()
    expect(emit).toHaveBeenCalledTimes(4)
  })

  it('uses the default cancellation reason and is a no-op with nothing pending', async () => {
    const { broker, emit } = setup()
    broker.cancelPending()
    expect(emit).not.toHaveBeenCalled()

    const pending = broker.handlePermission(request({ toolCallId: 'c' }))
    broker.cancelPending()
    await expect(pending).resolves.toEqual({ outcome: { outcome: 'cancelled' } })
    expect(emit.mock.calls.at(-1)?.[0]).toMatchObject({
      type: 'approval.answered',
      approvalId: 'c',
      decision: 'denied',
      reason: 'The request was cancelled.'
    })
  })
})
