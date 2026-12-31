import { describe, expect, it, vi, type Mock } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import { JsonRpcRequestError } from './codex-app-server'
import { CodexRequestBroker, type CodexRequestBrokerOptions } from './codex-request-broker'
import type { DelegateSessionPort } from './delegate-tools'

const NOW = 1_700_000_000_000

interface SetupResult {
  broker: CodexRequestBroker
  emit: Mock<(event: RuntimeEvent) => void>
}

function setup(overrides: Partial<CodexRequestBrokerOptions> = {}): SetupResult {
  const emit = vi.fn<(event: RuntimeEvent) => void>()
  let nextId = 0
  const broker = new CodexRequestBroker({
    sessionId: 'sess-1',
    threadId: () => 'thr-default',
    now: () => NOW,
    idFactory: () => `gen-${++nextId}`,
    emit,
    ...overrides
  })
  return { broker, emit }
}

describe('CodexRequestBroker approvals', () => {
  it('emits approval.requested for a command and resolves approved commands as accept', async () => {
    const { broker, emit } = setup()
    const pending = broker.handle('item/commandExecution/requestApproval', {
      itemId: 'cmd-1',
      turnId: 'turn-1',
      command: 'ls -la',
      cwd: '/repo',
      reason: 'needs list',
      grantRoot: '/repo'
    }) as Promise<unknown>

    expect(emit).toHaveBeenCalledWith({
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'approval.requested',
      approvalId: 'command:cmd-1',
      title: 'Run command',
      detail: 'ls -la — cwd: /repo — needs list — root: /repo'
    })

    expect(
      broker.respond({
        kind: 'approval',
        approvalId: 'command:cmd-1',
        decision: 'approved'
      })
    ).toEqual({ accepted: true, turnId: 'turn-1' })
    await expect(pending).resolves.toEqual({ decision: 'accept' })
    expect(emit).toHaveBeenLastCalledWith({
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'approval.answered',
      approvalId: 'command:cmd-1',
      decision: 'approved'
    })
  })

  it('uses the provided approvalId, omits missing turnId/detail and denies with a reason', async () => {
    const { broker, emit } = setup()
    const pending = broker.handle('item/commandExecution/requestApproval', {
      itemId: 'cmd-2',
      approvalId: 'custom-1'
    }) as Promise<unknown>

    const requested = emit.mock.calls[0]?.[0]
    expect(requested).toMatchObject({
      type: 'approval.requested',
      approvalId: 'custom-1',
      title: 'Run command'
    })
    expect(requested).not.toHaveProperty('turnId')
    expect(requested).not.toHaveProperty('detail')

    expect(
      broker.respond({
        kind: 'approval',
        approvalId: 'custom-1',
        decision: 'denied',
        reason: 'unsafe'
      })
    ).toEqual({ accepted: true })
    await expect(pending).resolves.toEqual({ decision: 'decline' })

    const answered = emit.mock.calls[1]?.[0]
    expect(answered).toMatchObject({
      type: 'approval.answered',
      approvalId: 'custom-1',
      decision: 'denied',
      reason: 'unsafe'
    })
    expect(answered).not.toHaveProperty('turnId')
  })

  it('maps fileChange and permissions approvals to their decision shapes', async () => {
    const { broker, emit } = setup()
    const filePending = broker.handle('item/fileChange/requestApproval', {
      itemId: 'file-1',
      turnId: 'turn-1'
    }) as Promise<unknown>

    expect(emit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'approval.requested',
        approvalId: 'file:file-1',
        title: 'Apply file changes'
      })
    )
    broker.respond({
      kind: 'approval',
      approvalId: 'file:file-1',
      decision: 'approved'
    })
    await expect(filePending).resolves.toEqual({ decision: 'accept' })

    const permissions = { network: true }
    const permPending = broker.handle('item/permissions/requestApproval', {
      itemId: 'perm-1',
      turnId: 'turn-1',
      permissions
    }) as Promise<unknown>

    const requestEvent = emit.mock.calls.at(-1)?.[0]
    expect(requestEvent).toMatchObject({
      type: 'approval.requested',
      approvalId: 'permissions:perm-1',
      title: 'Grant additional permissions',
      detail: JSON.stringify(permissions)
    })
    broker.respond({
      kind: 'approval',
      approvalId: 'permissions:perm-1',
      decision: 'approved'
    })
    await expect(permPending).resolves.toEqual({ permissions, scope: 'turn' })
  })

  it('denies permissions approvals with an empty permission set', async () => {
    const { broker } = setup()
    const pending = broker.handle('item/permissions/requestApproval', {
      itemId: 'perm-2',
      permissions: { fs: true }
    }) as Promise<unknown>

    broker.respond({
      kind: 'approval',
      approvalId: 'permissions:perm-2',
      decision: 'denied'
    })
    await expect(pending).resolves.toEqual({ permissions: {}, scope: 'turn' })
  })

  it('generates an approval id from idFactory when itemId is absent', () => {
    const { broker, emit } = setup()
    void broker.handle('item/commandExecution/requestApproval', {})

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'approval.requested',
        approvalId: 'command:gen-1',
        title: 'Run command'
      })
    )
    broker.cancelPending()
  })

  it('rejects stale approval responses without emitting answered events', async () => {
    const { broker, emit } = setup()
    expect(
      broker.respond({ kind: 'approval', approvalId: 'missing', decision: 'approved' })
    ).toEqual({ accepted: false, reason: 'No pending approval' })
    expect(emit).not.toHaveBeenCalled()

    const pending = broker.handle('item/commandExecution/requestApproval', {
      itemId: 'cmd-1'
    }) as Promise<unknown>
    expect(
      broker.respond({
        kind: 'approval',
        approvalId: 'command:cmd-1',
        decision: 'approved'
      })
    ).toEqual({ accepted: true })
    expect(
      broker.respond({
        kind: 'approval',
        approvalId: 'command:cmd-1',
        decision: 'denied'
      })
    ).toEqual({ accepted: false, reason: 'No pending approval' })
    await expect(pending).resolves.toEqual({ decision: 'accept' })
    expect(emit).toHaveBeenCalledTimes(2)
  })

  it('resolves pending approvals with cancel results on cancelPending', async () => {
    const { broker } = setup()
    const command = broker.handle('item/commandExecution/requestApproval', {
      itemId: 'cmd-1',
      turnId: 'turn-1'
    }) as Promise<unknown>
    const file = broker.handle('item/fileChange/requestApproval', {
      itemId: 'file-1'
    }) as Promise<unknown>
    const permissions = broker.handle('item/permissions/requestApproval', {
      itemId: 'perm-1',
      permissions: { fs: true }
    }) as Promise<unknown>

    broker.cancelPending()

    await expect(command).resolves.toEqual({ decision: 'cancel' })
    await expect(file).resolves.toEqual({ decision: 'cancel' })
    await expect(permissions).resolves.toEqual({ permissions: {}, scope: 'turn' })
    expect(
      broker.respond({
        kind: 'approval',
        approvalId: 'command:cmd-1',
        decision: 'approved'
      })
    ).toEqual({ accepted: false, reason: 'No pending approval' })
  })
})

describe('CodexRequestBroker questions', () => {
  it('emits one question.requested per question and resolves once all are answered', async () => {
    const { broker, emit } = setup()
    const pending = broker.handle('item/tool/requestUserInput', {
      itemId: 'item-9',
      turnId: 'turn-9',
      questions: [
        {
          id: 'q1',
          header: 'Mode',
          question: 'Which mode?',
          options: [{ label: 'Fast' }, { label: 'Safe' }, { label: '' }]
        },
        { id: 'q2', header: 'Notes' }
      ]
    }) as Promise<unknown>

    expect(emit).toHaveBeenNthCalledWith(1, {
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-9',
      type: 'question.requested',
      questionId: 'q1',
      prompt: 'Which mode?',
      options: ['Fast', 'Safe']
    })
    expect(emit).toHaveBeenNthCalledWith(2, {
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-9',
      type: 'question.requested',
      questionId: 'q2',
      prompt: 'Notes'
    })
    expect(emit.mock.calls[1]?.[0]).not.toHaveProperty('options')

    let settled = false
    void pending.then(() => {
      settled = true
    })

    expect(broker.respond({ kind: 'question', questionId: 'q1', answer: 'Fast' })).toEqual({
      accepted: true,
      turnId: 'turn-9'
    })
    expect(emit).toHaveBeenLastCalledWith({
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-9',
      type: 'question.answered',
      questionId: 'q1',
      answer: 'Fast'
    })
    await Promise.resolve()
    expect(settled).toBe(false)

    expect(broker.respond({ kind: 'question', questionId: 'q2', answer: 'Ship it' })).toEqual({
      accepted: true,
      turnId: 'turn-9'
    })
    await expect(pending).resolves.toEqual({
      answers: {
        q1: { answers: ['Fast'] },
        q2: { answers: ['Ship it'] }
      }
    })
    expect(broker.respond({ kind: 'question', questionId: 'q2', answer: 'again' })).toEqual({
      accepted: false,
      reason: 'No pending question'
    })
  })

  it('prefixes colliding raw question ids with the item id and falls back prompts', async () => {
    const { broker, emit } = setup()
    const first = broker.handle('item/tool/requestUserInput', {
      itemId: 'item-a',
      questions: [{ id: 'q1', question: 'First?' }]
    }) as Promise<unknown>
    const second = broker.handle('item/tool/requestUserInput', {
      itemId: 'item-b',
      questions: [{ id: 'q1' }]
    }) as Promise<unknown>

    expect(emit.mock.calls[0]?.[0]).toMatchObject({
      type: 'question.requested',
      questionId: 'q1',
      prompt: 'First?'
    })
    const secondRequest = emit.mock.calls[1]?.[0]
    expect(secondRequest).toMatchObject({
      type: 'question.requested',
      questionId: 'item-b:q1',
      prompt: 'Codex needs input'
    })
    expect(secondRequest).not.toHaveProperty('turnId')
    expect(secondRequest).not.toHaveProperty('options')

    expect(broker.respond({ kind: 'question', questionId: 'item-b:q1', answer: 'B' })).toEqual({
      accepted: true
    })
    await expect(second).resolves.toEqual({ answers: { q1: { answers: ['B'] } } })
    expect(broker.respond({ kind: 'question', questionId: 'q1', answer: 'A' })).toEqual({
      accepted: true
    })
    await expect(first).resolves.toEqual({ answers: { q1: { answers: ['A'] } } })
  })

  it('falls back to index question ids when questions omit ids', async () => {
    const { broker, emit } = setup()
    const pending = broker.handle('item/tool/requestUserInput', {
      itemId: 'item-x',
      questions: [{}, { question: 'Second?' }]
    }) as Promise<unknown>

    expect(emit.mock.calls[0]?.[0]).toMatchObject({
      questionId: 'q-0',
      prompt: 'Codex needs input'
    })
    expect(emit.mock.calls[1]?.[0]).toMatchObject({
      questionId: 'q-1',
      prompt: 'Second?'
    })

    broker.respond({ kind: 'question', questionId: 'q-0', answer: 'zero' })
    broker.respond({ kind: 'question', questionId: 'q-1', answer: 'one' })
    await expect(pending).resolves.toEqual({
      answers: {
        'q-0': { answers: ['zero'] },
        'q-1': { answers: ['one'] }
      }
    })
  })

  it('resolves immediately with no answers when questions are empty or malformed', async () => {
    const { broker, emit } = setup()
    await expect(
      broker.handle('item/tool/requestUserInput', { itemId: 'i', questions: [] })
    ).resolves.toEqual({ answers: {} })
    await expect(
      broker.handle('item/tool/requestUserInput', { itemId: 'i', questions: 'bad' })
    ).resolves.toEqual({ answers: {} })
    expect(emit).not.toHaveBeenCalled()
  })

  it('rejects stale question answers and resolves pending questions on cancelPending', async () => {
    const { broker, emit } = setup()
    expect(broker.respond({ kind: 'question', questionId: 'missing', answer: 'x' })).toEqual({
      accepted: false,
      reason: 'No pending question'
    })
    expect(emit).not.toHaveBeenCalled()

    const pending = broker.handle('item/tool/requestUserInput', {
      itemId: 'item-1',
      turnId: 'turn-1',
      questions: [
        { id: 'q1', question: 'A?' },
        { id: 'q2', question: 'B?' }
      ]
    }) as Promise<unknown>

    broker.cancelPending()

    await expect(pending).resolves.toEqual({ answers: {} })
    expect(broker.respond({ kind: 'question', questionId: 'q1', answer: 'x' })).toEqual({
      accepted: false,
      reason: 'No pending question'
    })
  })
})

describe('CodexRequestBroker dynamic delegate tool', () => {
  it('delegates from the request thread id and returns an inputText success', async () => {
    const delegateFromSession = vi.fn<DelegateSessionPort['delegateFromSession']>(async () => ({
      taskId: 'task-7',
      status: 'submitted' as const
    }))
    const { broker } = setup({ delegate: { delegateFromSession } })

    const result = await broker.handle('item/tool/call', {
      tool: 'delegate',
      threadId: 'thr-9',
      arguments: {
        to: '@Bob',
        instruction: '  write tests  ',
        wait: true,
        timeoutMs: 5000
      }
    })

    expect(delegateFromSession).toHaveBeenCalledWith('thr-9', {
      to: 'bob',
      instruction: 'write tests',
      wait: true,
      timeoutMs: 5000
    })
    expect(result).toEqual({
      contentItems: [
        {
          type: 'inputText',
          text: JSON.stringify({ taskId: 'task-7', status: 'submitted' })
        }
      ],
      success: true
    })
  })

  it('falls back to the broker thread id when the request omits threadId', async () => {
    const delegateFromSession = vi.fn<DelegateSessionPort['delegateFromSession']>(async () => ({
      taskId: 'task-1',
      status: 'submitted' as const
    }))
    const { broker } = setup({
      delegate: { delegateFromSession },
      threadId: () => 'thr-fallback'
    })

    await broker.handle('item/tool/call', {
      tool: 'delegate',
      arguments: { to: 'bob', instruction: 'go' }
    })

    expect(delegateFromSession).toHaveBeenCalledWith('thr-fallback', {
      to: 'bob',
      instruction: 'go'
    })
  })

  it('reports unsupported tools, missing port, invalid arguments and failures as success false', async () => {
    const { broker: noDelegate } = setup()
    await expect(
      noDelegate.handle('item/tool/call', {
        tool: 'delegate',
        arguments: { to: 'bob', instruction: 'go' }
      })
    ).resolves.toEqual({
      contentItems: [
        { type: 'inputText', text: 'The delegate tool is not available in this session' }
      ],
      success: false
    })

    const delegateFromSession = vi.fn<DelegateSessionPort['delegateFromSession']>(async () => ({
      taskId: 'task-1',
      status: 'submitted' as const
    }))
    const { broker } = setup({ delegate: { delegateFromSession } })

    await expect(broker.handle('item/tool/call', { tool: 'bash', arguments: {} })).resolves.toEqual(
      {
        contentItems: [{ type: 'inputText', text: 'Unsupported tool: bash' }],
        success: false
      }
    )
    await expect(broker.handle('item/tool/call', {})).resolves.toEqual({
      contentItems: [{ type: 'inputText', text: 'Unsupported tool: unknown' }],
      success: false
    })

    await expect(
      broker.handle('item/tool/call', { tool: 'delegate', arguments: { to: 'bob' } })
    ).resolves.toEqual({
      contentItems: [{ type: 'inputText', text: 'invalid_input: "instruction" must be a string.' }],
      success: false
    })

    delegateFromSession.mockRejectedValueOnce(new Error('room unavailable'))
    await expect(
      broker.handle('item/tool/call', {
        tool: 'delegate',
        arguments: { to: 'bob', instruction: 'go' }
      })
    ).resolves.toEqual({
      contentItems: [{ type: 'inputText', text: 'room unavailable' }],
      success: false
    })
  })

  it('throws JsonRpcRequestError -32601 for unsupported server request methods', () => {
    const { broker } = setup()
    let caught: unknown
    try {
      broker.handle('item/unknown/request', {})
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(JsonRpcRequestError)
    expect(caught).toMatchObject({
      code: -32601,
      message: 'Unsupported server request: item/unknown/request'
    })
  })
})
