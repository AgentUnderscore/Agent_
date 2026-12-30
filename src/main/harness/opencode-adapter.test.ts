import { describe, expect, it, vi } from 'vitest'
import type { AppEvent } from '../../shared/events'
import type { RuntimeEvent } from '../../shared/harness/events'
import type { OpenCodePort } from '../opencode/port'
import { OpenCodeRuntimeAdapter } from './opencode-adapter'

function portWith(overrides: Partial<OpenCodePort>): OpenCodePort {
  return overrides as unknown as OpenCodePort
}

async function waitFor(predicate: () => boolean, timeoutMs = 1_000): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for condition')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('OpenCodeRuntimeAdapter', () => {
  it('probes server status and advertises capabilities', async () => {
    const connected = new OpenCodeRuntimeAdapter({
      port: portWith({
        status: async () => ({ status: 'connected', version: '2.5.1' })
      })
    })
    expect(await connected.probe()).toEqual({ available: true, version: '2.5.1' })
    expect(await connected.capabilities()).toMatchObject({
      steer: true,
      queue: true,
      approvals: true,
      questions: false,
      streaming: 'token'
    })

    const disconnected = new OpenCodeRuntimeAdapter({
      port: portWith({ status: async () => ({ status: 'disconnected', error: 'offline' }) })
    })
    expect(await disconnected.probe()).toMatchObject({ available: false, reason: 'offline' })
  })

  it('creates or reattaches a session and sends prompts with delivery and files', async () => {
    const createSession = vi.fn(async (input) => ({
      id: 'oc-1',
      botID: input.botID,
      title: input.title ?? 'Untitled',
      createdAt: 1,
      updatedAt: 1
    }))
    const prompt = vi.fn(async () => {})
    const adapter = new OpenCodeRuntimeAdapter({
      port: portWith({
        createSession: createSession as unknown as OpenCodePort['createSession'],
        prompt: prompt as unknown as OpenCodePort['prompt']
      }),
      idFactory: () => 'generated-1'
    })

    const session = await adapter.openSession({
      sessionId: 'harness-1',
      workspace: { path: '/workspace/a', kind: 'shared' },
      model: 'provider/model-1',
      metadata: { botID: 'bot-1', agent: 'build', title: 'Peer room · A' }
    })
    expect(session.id).toBe('harness-1')
    expect(session.nativeRef).toBe('oc-1')
    expect(createSession).toHaveBeenCalledWith({
      botID: 'bot-1',
      directory: '/workspace/a',
      title: 'Peer room · A',
      agent: 'build',
      model: { providerID: 'provider', id: 'model-1' }
    })

    const steer = await session.send(
      {
        text: 'work',
        parts: [{ kind: 'file', uri: 'file:///workspace/a/spec.md', name: 'spec.md' }]
      },
      'steer'
    )
    expect(steer).toMatchObject({ status: 'accepted', mode: 'steer' })
    expect(prompt).toHaveBeenCalledWith('oc-1', 'work', {
      id: steer.commandId,
      delivery: 'steer',
      files: [{ uri: 'file:///workspace/a/spec.md', name: 'spec.md' }]
    })

    const reattached = await adapter.openSession({
      metadata: { nativeRef: 'oc-1' }
    })
    expect(reattached.nativeRef).toBe('oc-1')
    expect(createSession).toHaveBeenCalledTimes(1)
    await expect(adapter.openSession({})).rejects.toThrow(/workspace directory/)
  })

  it('streams normalized events, busy delivery receipts, approvals and cancel', async () => {
    let releaseGate!: () => void
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve
    })
    async function* rawStream(): AsyncIterable<AppEvent> {
      yield { type: 'run.status', sessionID: 'oc-1', status: 'running' }
      yield {
        type: 'text.delta',
        sessionID: 'oc-1',
        messageID: 'm-1',
        ordinal: 0,
        delta: 'Hello'
      }
      yield {
        type: 'tool.update',
        sessionID: 'oc-1',
        messageID: 'm-1',
        part: { id: 't-1', name: 'read_file', status: 'running', input: { path: 'a' } }
      }
      yield {
        type: 'tool.update',
        sessionID: 'oc-1',
        messageID: 'm-1',
        part: { id: 't-1', status: 'completed', output: 'ok' }
      }
      yield {
        type: 'approval.requested',
        approval: {
          type: 'approval',
          id: 'ap-1',
          sessionID: 'oc-1',
          action: 'run command',
          resources: ['shell']
        }
      }
      yield {
        type: 'usage.updated',
        sessionID: 'oc-1',
        cost: 0.02,
        tokens: { input: 2, output: 3, reasoning: 0, cacheRead: 1, cacheWrite: 0 }
      }
      yield {
        type: 'text.delta',
        sessionID: 'other',
        messageID: 'm-2',
        ordinal: 0,
        delta: 'ignored'
      }
      await gate
      yield { type: 'run.status', sessionID: 'oc-1', status: 'succeeded' }
    }
    const prompt = vi.fn(async () => {})
    const interrupt = vi.fn(async () => {})
    const clearInbox = vi.fn(async () => 0)
    const replyPermission = vi.fn(async () => {})
    const adapter = new OpenCodeRuntimeAdapter({
      port: portWith({
        createSession: async (input) => ({
          id: 'oc-1',
          botID: input.botID,
          title: 'T',
          createdAt: 1,
          updatedAt: 1
        }),
        prompt: prompt as unknown as OpenCodePort['prompt'],
        interrupt: interrupt as unknown as OpenCodePort['interrupt'],
        clearInbox: clearInbox as unknown as OpenCodePort['clearInbox'],
        replyPermission: replyPermission as unknown as OpenCodePort['replyPermission'],
        events: () => rawStream()
      })
    })
    const session = await adapter.openSession({
      workspace: { path: '/ws' },
      sessionId: 'harness-1'
    })
    const seen: RuntimeEvent[] = []
    const consuming = (async () => {
      for await (const event of session.events()) seen.push(event)
    })()
    await waitFor(() => seen.some((event) => event.type === 'approval.requested'))

    expect(seen.map((event) => event.type)).toEqual([
      'turn.started',
      'text.delta',
      'tool.call',
      'tool.result',
      'approval.requested',
      'usage'
    ])
    expect(seen[0]).toMatchObject({ sessionId: 'harness-1', type: 'turn.started' })
    expect(seen[1]).toMatchObject({ delta: 'Hello' })
    expect(seen[2]).toMatchObject({ callId: 't-1', name: 'read_file' })
    expect(seen[3]).toMatchObject({ callId: 't-1', name: 'read_file', output: 'ok' })
    expect(seen[4]).toMatchObject({
      approvalId: 'ap-1',
      title: 'run command',
      detail: 'shell'
    })
    expect(seen[5]).toMatchObject({ cost: 0.02, inputTokens: 2, outputTokens: 3 })

    const queued = await session.send({ text: 'later' }, 'queue')
    expect(queued).toMatchObject({ status: 'queued', mode: 'queue' })
    const steered = await session.send({ text: 'now' }, 'steer')
    expect(steered).toMatchObject({ status: 'accepted', mode: 'steer' })

    const approved = await session.respond({
      kind: 'approval',
      approvalId: 'ap-1',
      decision: 'approved'
    })
    expect(approved).toMatchObject({ status: 'accepted', mode: 'respond' })
    expect(replyPermission).toHaveBeenCalledWith('oc-1', 'ap-1', 'once')
    const question = await session.respond({
      kind: 'question',
      questionId: 'q-1',
      answer: 'yes'
    })
    expect(question.status).toBe('rejected')

    expect((await session.cancel()).status).toBe('accepted')
    expect(interrupt).toHaveBeenCalledWith('oc-1')
    expect(clearInbox).toHaveBeenCalledWith('oc-1')

    releaseGate()
    await consuming
    expect(seen[seen.length - 1]).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
    expect(seen.some((event) => event.type === 'text.delta' && event.delta === 'ignored')).toBe(
      false
    )

    await session.close()
    expect((await session.send({ text: 'after' }, 'queue')).status).toBe('rejected')
  })
})
