import { describe, expect, it } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import type { RuntimeCapabilities } from '../../shared/harness/runtime'
import { FakeRuntimeAdapter, FakeRuntimeSession } from './fake-adapter'
import type { FakeTurnScript } from './fake-script'

const NOW = 1_700_000_000_000

function makeAdapter(
  scripts: FakeTurnScript[] = [],
  capabilities?: Partial<RuntimeCapabilities>
): FakeRuntimeAdapter {
  let sequence = 0
  return new FakeRuntimeAdapter({
    scripts,
    capabilities,
    clock: () => NOW,
    idFactory: () => `id-${++sequence}`
  })
}

async function nextEvent(iterator: AsyncIterator<RuntimeEvent>): Promise<RuntimeEvent> {
  const result = await iterator.next()
  if (result.done) throw new Error('Expected another runtime event')
  return result.value
}

async function collectUntil(
  iterator: AsyncIterator<RuntimeEvent>,
  predicate: (event: RuntimeEvent) => boolean
): Promise<RuntimeEvent[]> {
  const collected: RuntimeEvent[] = []
  while (true) {
    const event = await nextEvent(iterator)
    collected.push(event)
    if (predicate(event)) return collected
  }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

const APPROVAL_TURN: FakeTurnScript = {
  steps: [
    { kind: 'approval', approvalId: 'approval-1', title: 'Run tool', detail: 'Write file' },
    { kind: 'event', event: { type: 'text.delta', delta: 'after approval' } }
  ]
}

describe('FakeRuntimeAdapter', () => {
  it('runs a scripted turn and emits normalized events', async () => {
    const adapter = makeAdapter([
      {
        steps: [
          { kind: 'event', event: { type: 'text.delta', delta: 'hello' } },
          {
            kind: 'event',
            event: { type: 'tool.call', callId: 'call-1', name: 'read_file', input: { path: 'a' } }
          },
          {
            kind: 'event',
            event: { type: 'tool.result', callId: 'call-1', name: 'read_file', output: 'ok' }
          },
          { kind: 'event', event: { type: 'usage', inputTokens: 3, outputTokens: 2 } }
        ]
      }
    ])
    const session = await adapter.openSession({ sessionId: 'session-1' })
    const events = session.events()[Symbol.asyncIterator]()

    const receipt = await session.send({ text: 'hello' }, 'steer')
    expect(receipt).toMatchObject({ status: 'accepted', mode: 'steer' })

    const collected = await collectUntil(events, (event) => event.type === 'turn.ended')
    expect(collected.map((event) => event.type)).toEqual([
      'turn.started',
      'text.delta',
      'tool.call',
      'tool.result',
      'usage',
      'turn.ended'
    ])
    expect(collected.every((event) => event.sessionId === 'session-1')).toBe(true)
    expect(collected[0]).toMatchObject({ type: 'turn.started', input: 'hello', at: NOW })
    expect(collected[collected.length - 1]).toMatchObject({
      type: 'turn.ended',
      outcome: 'completed'
    })
    await session.close()
  })

  it('steers busy input and queues the rest until the turn ends', async () => {
    const adapter = makeAdapter([
      APPROVAL_TURN,
      { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'second turn' } }] }
    ])
    const session = await adapter.openSession({ sessionId: 'session-1' })
    const events = session.events()[Symbol.asyncIterator]()

    await session.send({ text: 'start' }, 'steer')
    const beforeApproval = await collectUntil(
      events,
      (event) => event.type === 'approval.requested'
    )
    const steerReceipt = await session.send({ text: 'steer me' }, 'steer')
    const queueReceipt = await session.send({ text: 'queue me' }, 'queue')

    expect(steerReceipt).toMatchObject({ status: 'accepted', mode: 'steer' })
    expect(queueReceipt).toMatchObject({ status: 'queued', mode: 'queue' })

    await session.respond({
      kind: 'approval',
      approvalId: 'approval-1',
      decision: 'approved'
    })
    const rest = await collectUntil(events, (event) => {
      if (event.type !== 'turn.ended') return false
      return event.turnId !== beforeApproval[0]!.turnId
    })
    const started = [...beforeApproval, ...rest].filter(
      (event): event is Extract<RuntimeEvent, { type: 'turn.started' }> =>
        event.type === 'turn.started'
    )
    expect(started.map((event) => event.input)).toEqual(['start', 'queue me'])
    expect(
      rest.some(
        (event) =>
          event.type === 'diagnostics' &&
          event.code === 'input.steered' &&
          event.message === 'steer me'
      )
    ).toBe(true)
    await session.close()
  })

  it('queues steer input when the runtime does not support steering', async () => {
    const adapter = makeAdapter(
      [
        APPROVAL_TURN,
        { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'queued turn' } }] }
      ],
      { steer: false }
    )
    const session = await adapter.openSession({ sessionId: 'session-1' })
    const events = session.events()[Symbol.asyncIterator]()

    await session.send({ text: 'start' }, 'steer')
    const beforeApproval = await collectUntil(
      events,
      (event) => event.type === 'approval.requested'
    )
    const receipt = await session.send({ text: 'fallback' }, 'steer')
    expect(receipt).toMatchObject({ status: 'queued', mode: 'queue' })

    await session.respond({
      kind: 'approval',
      approvalId: 'approval-1',
      decision: 'approved'
    })
    const rest = await collectUntil(events, (event) => {
      if (event.type !== 'turn.ended') return false
      return event.turnId !== beforeApproval[0]!.turnId
    })
    const started = [...beforeApproval, ...rest].filter(
      (event): event is Extract<RuntimeEvent, { type: 'turn.started' }> =>
        event.type === 'turn.started'
    )
    expect(started.map((event) => event.input)).toEqual(['start', 'fallback'])
    await session.close()
  })

  it('round-trips an approval and rejects a stale answer', async () => {
    const adapter = makeAdapter([APPROVAL_TURN])
    const session = await adapter.openSession({ sessionId: 'session-1' })
    const events = session.events()[Symbol.asyncIterator]()

    await session.send({ text: 'start' }, 'steer')
    const requested = await collectUntil(events, (event) => event.type === 'approval.requested')
    expect(requested[requested.length - 1]).toMatchObject({
      approvalId: 'approval-1',
      title: 'Run tool',
      detail: 'Write file'
    })

    const stale = await session.respond({
      kind: 'approval',
      approvalId: 'other-approval',
      decision: 'approved'
    })
    expect(stale.status).toBe('rejected')

    const accepted = await session.respond({
      kind: 'approval',
      approvalId: 'approval-1',
      decision: 'approved',
      reason: 'looks safe'
    })
    expect(accepted).toMatchObject({ status: 'accepted', mode: 'respond' })

    const rest = await collectUntil(events, (event) => event.type === 'turn.ended')
    expect(rest.map((event) => event.type)).toEqual([
      'approval.answered',
      'text.delta',
      'turn.ended'
    ])
    expect(rest[0]).toMatchObject({
      approvalId: 'approval-1',
      decision: 'approved',
      reason: 'looks safe'
    })
    await session.close()
  })

  it('answers a scripted question', async () => {
    const adapter = makeAdapter([
      {
        steps: [
          {
            kind: 'question',
            questionId: 'question-1',
            prompt: 'Which branch?',
            options: ['main', 'dev']
          }
        ]
      }
    ])
    const session = await adapter.openSession({ sessionId: 'session-1' })
    const events = session.events()[Symbol.asyncIterator]()

    await session.send({ text: 'start' }, 'steer')
    const requested = await collectUntil(events, (event) => event.type === 'question.requested')
    expect(requested[requested.length - 1]).toMatchObject({
      questionId: 'question-1',
      prompt: 'Which branch?',
      options: ['main', 'dev']
    })

    const answer = await session.respond({
      kind: 'question',
      questionId: 'question-1',
      answer: 'main'
    })
    expect(answer).toMatchObject({ status: 'accepted', mode: 'respond' })
    const rest = await collectUntil(events, (event) => event.type === 'turn.ended')
    expect(rest[0]).toMatchObject({
      type: 'question.answered',
      questionId: 'question-1',
      answer: 'main'
    })
    await session.close()
  })

  it('resumes a closed session with the same identity and history', async () => {
    const adapter = makeAdapter([
      { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'first' } }] },
      { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'second' } }] }
    ])
    const session = await adapter.openSession({ sessionId: 'session-resume' })
    const events = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'first turn' }, 'steer')
    await collectUntil(events, (event) => event.type === 'turn.ended')
    await session.close()

    if (!session.resume) throw new Error('Fake session must support resume')
    const nativeRef = session.nativeRef
    if (!nativeRef) throw new Error('Fake session must expose a native ref')
    const resumed = await session.resume(nativeRef)
    expect(resumed.id).toBe(session.id)
    expect(resumed.nativeRef).toBe(session.nativeRef)
    expect(resumed).toBeInstanceOf(FakeRuntimeSession)
    expect((resumed as FakeRuntimeSession).history.map((event) => event.type)).toContain(
      'text.delta'
    )

    const resumedEvents = resumed.events()[Symbol.asyncIterator]()
    await resumed.send({ text: 'second turn' }, 'steer')
    const rest = await collectUntil(resumedEvents, (event) => event.type === 'turn.ended')
    expect(rest.some((event) => event.type === 'text.delta' && event.delta === 'second')).toBe(true)
    await resumed.close()
  })

  it('cancels the active turn and drops queued input', async () => {
    const adapter = makeAdapter([APPROVAL_TURN])
    const session = await adapter.openSession({ sessionId: 'session-1' })
    const events = session.events()[Symbol.asyncIterator]()

    await session.send({ text: 'start' }, 'steer')
    await collectUntil(events, (event) => event.type === 'approval.requested')
    const queued = await session.send({ text: 'later' }, 'queue')
    expect(queued).toMatchObject({ status: 'queued', mode: 'queue' })
    const receipt = await session.cancel()
    expect(receipt).toMatchObject({ status: 'accepted', mode: 'cancel' })
    const rest = await collectUntil(events, (event) => event.type === 'turn.ended')
    expect(rest[rest.length - 1]).toMatchObject({
      type: 'turn.ended',
      outcome: 'canceled'
    })

    await flushMicrotasks()
    const fresh = await session.send({ text: 'fresh' }, 'steer')
    expect(fresh).toMatchObject({ status: 'accepted', mode: 'steer' })
    const freshEvents = await collectUntil(events, (event) => event.type === 'turn.ended')
    const started = freshEvents.filter(
      (event): event is Extract<RuntimeEvent, { type: 'turn.started' }> =>
        event.type === 'turn.started'
    )
    expect(started.map((event) => event.input)).toEqual(['fresh'])
    await flushMicrotasks()
    const startedInputs = session.history
      .filter(
        (event): event is Extract<RuntimeEvent, { type: 'turn.started' }> =>
          event.type === 'turn.started'
      )
      .map((event) => event.input)
    expect(startedInputs).toEqual(['start', 'fresh'])
    await session.close()
  })

  it('interrupts the active turn with the interrupted outcome', async () => {
    const adapter = makeAdapter([APPROVAL_TURN])
    const session = await adapter.openSession({ sessionId: 'session-1' })
    const events = session.events()[Symbol.asyncIterator]()

    await session.send({ text: 'start' }, 'steer')
    await collectUntil(events, (event) => event.type === 'approval.requested')
    const receipt = await session.interrupt()
    expect(receipt).toMatchObject({ status: 'accepted', mode: 'interrupt' })
    const rest = await collectUntil(events, (event) => event.type === 'turn.ended')
    expect(rest[rest.length - 1]).toMatchObject({
      type: 'turn.ended',
      outcome: 'interrupted'
    })
    await session.close()
  })

  it('reports probe and capabilities and rejects an unknown resume ref', async () => {
    const adapter = makeAdapter()
    await expect(adapter.probe()).resolves.toEqual({
      available: true,
      version: 'fake-1.0.0'
    })
    await expect(adapter.capabilities()).resolves.toMatchObject({
      steer: true,
      queue: true,
      approvals: true,
      questions: true,
      resume: true,
      streaming: 'token',
      sandbox: 'host'
    })
    await expect(adapter.resumeSession('missing')).rejects.toThrow(/not found/)
  })

  it('rejects commands without an active turn and after close', async () => {
    const adapter = makeAdapter()
    const session = await adapter.openSession({ sessionId: 'session-1' })
    await expect(session.interrupt()).resolves.toMatchObject({
      status: 'rejected',
      mode: 'interrupt'
    })
    await expect(session.cancel()).resolves.toMatchObject({
      status: 'rejected',
      mode: 'cancel'
    })
    await expect(
      session.respond({ kind: 'approval', approvalId: 'missing', decision: 'approved' })
    ).resolves.toMatchObject({ status: 'rejected', mode: 'respond' })

    await session.close()
    await expect(session.send({ text: 'late' }, 'steer')).resolves.toMatchObject({
      status: 'rejected',
      reason: 'Session is closed'
    })
  })

  it('closes an active approval turn as canceled and ends the event stream', async () => {
    const adapter = makeAdapter([APPROVAL_TURN])
    const session = await adapter.openSession({ sessionId: 'session-1' })
    const events = session.events()[Symbol.asyncIterator]()

    await session.send({ text: 'start' }, 'steer')
    await collectUntil(events, (event) => event.type === 'approval.requested')
    const closing = session.close()
    const rest = await collectUntil(events, (event) => event.type === 'turn.ended')
    expect(rest[rest.length - 1]).toMatchObject({
      type: 'turn.ended',
      outcome: 'canceled'
    })
    await expect(events.next()).resolves.toMatchObject({ done: true })
    await closing
  })
})
