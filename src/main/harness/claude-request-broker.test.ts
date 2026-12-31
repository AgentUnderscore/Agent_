import { describe, expect, it, vi, type Mock } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import {
  ClaudeRequestBroker,
  type ClaudeRequestBrokerOptions
} from './claude-request-broker'

const NOW = 1_700_000_000_000

interface SetupResult {
  broker: ClaudeRequestBroker
  emit: Mock<(event: RuntimeEvent) => void>
  setTurn: (turnId: string | undefined) => void
}

function setup(overrides: Partial<ClaudeRequestBrokerOptions> = {}): SetupResult {
  const emit = vi.fn<(event: RuntimeEvent) => void>()
  let nextId = 0
  let turn: string | undefined = 'turn-1'
  const broker = new ClaudeRequestBroker({
    sessionId: 'sess-1',
    now: () => NOW,
    idFactory: () => `gen-${++nextId}`,
    emit,
    turnId: () => turn,
    ...overrides
  })
  return {
    broker,
    emit,
    setTurn: (turnId) => {
      turn = turnId
    }
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 6; index += 1) await Promise.resolve()
}

describe('ClaudeRequestBroker approvals', () => {
  it('emits approval.requested and resolves an approved call with allow and updatedInput', async () => {
    const { broker, emit } = setup()
    const input = { command: 'ls -la' }
    const pending = broker.canUseTool('Bash', input, { toolUseID: 'appr-1' })

    expect(emit).toHaveBeenCalledWith({
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'approval.requested',
      approvalId: 'appr-1',
      title: 'Allow Bash',
      detail: 'ls -la'
    })
    expect(broker.pending()).toEqual({ approvals: 1, questions: 0 })

    expect(
      broker.respond({ kind: 'approval', approvalId: 'appr-1', decision: 'approved' })
    ).toEqual({ accepted: true, turnId: 'turn-1' })
    await expect(pending).resolves.toEqual({ behavior: 'allow', updatedInput: input })
    expect(emit).toHaveBeenLastCalledWith({
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'approval.answered',
      approvalId: 'appr-1',
      decision: 'approved'
    })
    expect(broker.pending()).toEqual({ approvals: 0, questions: 0 })
  })

  it('uses a custom title, serializes non-command input and appends context paths and reasons', async () => {
    const { broker, emit } = setup()
    const pending = broker.canUseTool(
      'Write',
      { file_path: 'notes.txt' },
      {
        title: '  Write a file  ',
        toolUseID: 'appr-2',
        blockedPath: '/etc/passwd',
        decisionReason: 'outside the workspace'
      }
    )

    expect(emit).toHaveBeenCalledWith({
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'approval.requested',
      approvalId: 'appr-2',
      title: 'Write a file',
      detail: '{"file_path":"notes.txt"} — path: /etc/passwd — outside the workspace'
    })

    expect(
      broker.respond({
        kind: 'approval',
        approvalId: 'appr-2',
        decision: 'denied',
        reason: 'unsafe'
      })
    ).toEqual({ accepted: true, turnId: 'turn-1' })
    await expect(pending).resolves.toEqual({ behavior: 'deny', message: 'unsafe' })
    expect(emit).toHaveBeenLastCalledWith({
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'approval.answered',
      approvalId: 'appr-2',
      decision: 'denied',
      reason: 'unsafe'
    })
  })

  it('uses the display name in the default title and a default denial message', async () => {
    const { broker, emit } = setup()
    const pending = broker.canUseTool('Read', {}, { displayName: 'Read', toolUseID: 'appr-3' })

    const requested = emit.mock.calls[0]?.[0]
    expect(requested).toEqual({
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'approval.requested',
      approvalId: 'appr-3',
      title: 'Allow Read'
    })

    expect(
      broker.respond({ kind: 'approval', approvalId: 'appr-3', decision: 'denied' })
    ).toEqual({ accepted: true, turnId: 'turn-1' })
    await expect(pending).resolves.toEqual({
      behavior: 'deny',
      message: 'The user denied this action.'
    })
    const answered = emit.mock.calls[1]?.[0]
    expect(answered).toEqual({
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'approval.answered',
      approvalId: 'appr-3',
      decision: 'denied'
    })
    expect(answered).not.toHaveProperty('reason')
  })

  it('generates approval ids when toolUseID is missing or already pending', async () => {
    const { broker, emit } = setup()
    const first = broker.canUseTool('Bash', { command: 'a' }, { toolUseID: 'dup' })
    const second = broker.canUseTool('Bash', { command: 'b' }, { toolUseID: 'dup' })
    const third = broker.canUseTool('Bash', { command: 'c' })

    expect(emit.mock.calls.map((call) => (call[0] as { approvalId: string }).approvalId)).toEqual(
      ['dup', 'gen-1', 'gen-2']
    )
    expect(broker.pending()).toEqual({ approvals: 3, questions: 0 })

    broker.cancelPending()
    await Promise.all([first, second, third])
  })

  it('auto-allows SDK-hosted MCP tools without emitting a prompt', async () => {
    const { broker, emit } = setup()
    const input = { to: 'bob', instruction: 'write tests' }
    const result = await broker.canUseTool('mcp__room__delegate', input, {
      mcpServer: { name: 'room', source: 'sdk' },
      toolUseID: 'mcp-1'
    })

    expect(result).toEqual({ behavior: 'allow', updatedInput: input })
    expect(emit).not.toHaveBeenCalled()
    expect(broker.pending()).toEqual({ approvals: 0, questions: 0 })
  })

  it('does not auto-allow MCP tools that are not hosted by the SDK', async () => {
    const { broker, emit } = setup()
    const pending = broker.canUseTool(
      'mcp__docs__search',
      { query: 'x' },
      { mcpServer: { name: 'docs', source: 'user' }, toolUseID: 'mcp-2' }
    )
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'approval.requested', approvalId: 'mcp-2' })
    )
    broker.cancelPending()
    await expect(pending).resolves.toEqual({
      behavior: 'deny',
      message: 'The request was cancelled.'
    })
  })

  it('denies immediately when the signal is already aborted', async () => {
    const { broker, emit } = setup()
    const controller = new AbortController()
    controller.abort()

    await expect(
      broker.canUseTool('Bash', { command: 'ls' }, { signal: controller.signal })
    ).resolves.toEqual({ behavior: 'deny', message: 'The request was cancelled.' })
    expect(emit).not.toHaveBeenCalled()
    expect(broker.pending()).toEqual({ approvals: 0, questions: 0 })
  })

  it('denies a pending approval and removes it when its signal aborts', async () => {
    const { broker, emit } = setup()
    const controller = new AbortController()
    const pending = broker.canUseTool(
      'Bash',
      { command: 'ls' },
      { signal: controller.signal, toolUseID: 'appr-abort' }
    )
    expect(emit).toHaveBeenCalledTimes(1)

    controller.abort()

    await expect(pending).resolves.toEqual({
      behavior: 'deny',
      message: 'The request was cancelled.'
    })
    expect(broker.pending()).toEqual({ approvals: 0, questions: 0 })
    expect(emit).toHaveBeenCalledTimes(1)
    expect(
      broker.respond({ kind: 'approval', approvalId: 'appr-abort', decision: 'approved' })
    ).toEqual({ accepted: false, reason: 'No pending approval' })
  })

  it('does not keep an abort listener after an approval is answered', async () => {
    const { broker } = setup()
    const controller = new AbortController()
    const pending = broker.canUseTool(
      'Bash',
      { command: 'ls' },
      { signal: controller.signal, toolUseID: 'appr-done' }
    )
    broker.respond({ kind: 'approval', approvalId: 'appr-done', decision: 'approved' })
    await expect(pending).resolves.toEqual({
      behavior: 'allow',
      updatedInput: { command: 'ls' }
    })

    expect(() => controller.abort()).not.toThrow()
    expect(broker.pending()).toEqual({ approvals: 0, questions: 0 })
  })

  it('rejects stale approval responses without emitting answered events', async () => {
    const { broker, emit } = setup()
    expect(
      broker.respond({ kind: 'approval', approvalId: 'missing', decision: 'approved' })
    ).toEqual({ accepted: false, reason: 'No pending approval' })
    expect(emit).not.toHaveBeenCalled()

    const pending = broker.canUseTool('Bash', { command: 'ls' }, { toolUseID: 'appr-4' })
    expect(
      broker.respond({ kind: 'approval', approvalId: 'appr-4', decision: 'approved' })
    ).toEqual({ accepted: true, turnId: 'turn-1' })
    expect(
      broker.respond({ kind: 'approval', approvalId: 'appr-4', decision: 'denied' })
    ).toEqual({ accepted: false, reason: 'No pending approval' })
    await expect(pending).resolves.toEqual({
      behavior: 'allow',
      updatedInput: { command: 'ls' }
    })
    expect(emit).toHaveBeenCalledTimes(2)
  })

  it('resolves pending approvals as denied on cancelPending with default and custom reasons', async () => {
    const { broker } = setup()
    const first = broker.canUseTool('Bash', { command: 'a' }, { toolUseID: 'a1' })
    const second = broker.canUseTool('Bash', { command: 'b' }, { toolUseID: 'a2' })

    broker.cancelPending('Stopping now.')
    await expect(first).resolves.toEqual({ behavior: 'deny', message: 'Stopping now.' })
    await expect(second).resolves.toEqual({ behavior: 'deny', message: 'Stopping now.' })
    expect(broker.pending()).toEqual({ approvals: 0, questions: 0 })
    expect(
      broker.respond({ kind: 'approval', approvalId: 'a1', decision: 'approved' })
    ).toEqual({ accepted: false, reason: 'No pending approval' })

    const third = broker.canUseTool('Bash', { command: 'c' }, { toolUseID: 'a3' })
    broker.cancelPending()
    await expect(third).resolves.toEqual({
      behavior: 'deny',
      message: 'The request was cancelled.'
    })
  })

  it('omits turnId from events and respond results when no turn is active', async () => {
    const { broker, emit, setTurn } = setup()
    setTurn(undefined)
    const pending = broker.canUseTool('Bash', { command: 'ls' }, { toolUseID: 'a5' })

    const requested = emit.mock.calls[0]?.[0]
    expect(requested).toMatchObject({ type: 'approval.requested', approvalId: 'a5' })
    expect(requested).not.toHaveProperty('turnId')

    expect(
      broker.respond({ kind: 'approval', approvalId: 'a5', decision: 'approved' })
    ).toEqual({ accepted: true })
    await expect(pending).resolves.toEqual({
      behavior: 'allow',
      updatedInput: { command: 'ls' }
    })
    const answered = emit.mock.calls[1]?.[0]
    expect(answered).toMatchObject({ type: 'approval.answered', approvalId: 'a5' })
    expect(answered).not.toHaveProperty('turnId')
  })
})

describe('ClaudeRequestBroker AskUserQuestion', () => {
  it('groups multiple questions under one permission promise and resolves all answers together', async () => {
    const { broker, emit } = setup()
    const questions = [
      {
        question: 'Which mode?',
        options: [{ label: 'Fast' }, { label: 'Safe' }, { label: '' }]
      },
      { header: 'Notes' },
      {}
    ]
    const input = { questions, extra: 'kept' }
    const pending = broker.canUseTool('AskUserQuestion', input, { toolUseID: 'ask-1' })

    expect(emit).toHaveBeenNthCalledWith(1, {
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'question.requested',
      questionId: 'ask-1:0',
      prompt: 'Which mode?',
      options: ['Fast', 'Safe']
    })
    expect(emit).toHaveBeenNthCalledWith(2, {
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'question.requested',
      questionId: 'ask-1:1',
      prompt: 'Notes'
    })
    expect(emit).toHaveBeenNthCalledWith(3, {
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'question.requested',
      questionId: 'ask-1:2',
      prompt: 'Question 3'
    })
    expect(emit.mock.calls[1]?.[0]).not.toHaveProperty('options')
    expect(emit.mock.calls[2]?.[0]).not.toHaveProperty('options')
    expect(broker.pending()).toEqual({ approvals: 0, questions: 3 })

    let settled = false
    void pending.then(() => {
      settled = true
    })

    expect(
      broker.respond({ kind: 'question', questionId: 'ask-1:0', answer: 'Fast' })
    ).toEqual({ accepted: true, turnId: 'turn-1' })
    expect(emit).toHaveBeenLastCalledWith({
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'question.answered',
      questionId: 'ask-1:0',
      answer: 'Fast'
    })
    await flushMicrotasks()
    expect(settled).toBe(false)
    expect(broker.pending()).toEqual({ approvals: 0, questions: 2 })

    expect(broker.respond({ kind: 'question', questionId: 'ask-1:1', answer: '   ' })).toEqual(
      { accepted: true, turnId: 'turn-1' }
    )
    expect(emit).toHaveBeenLastCalledWith({
      sessionId: 'sess-1',
      at: NOW,
      turnId: 'turn-1',
      type: 'question.answered',
      questionId: 'ask-1:1',
      answer: 'The user skipped this question'
    })
    await flushMicrotasks()
    expect(settled).toBe(false)

    expect(
      broker.respond({ kind: 'question', questionId: 'ask-1:2', answer: '  done  ' })
    ).toEqual({ accepted: true, turnId: 'turn-1' })
    await expect(pending).resolves.toEqual({
      behavior: 'allow',
      updatedInput: {
        questions,
        extra: 'kept',
        answers: {
          'Which mode?': 'Fast',
          Notes: 'The user skipped this question',
          'Question 3': 'done'
        }
      }
    })
    expect(broker.pending()).toEqual({ approvals: 0, questions: 0 })
    expect(emit).toHaveBeenCalledTimes(6)
    expect(broker.respond({ kind: 'question', questionId: 'ask-1:0', answer: 'again' })).toEqual(
      { accepted: false, reason: 'No pending question' }
    )
  })

  it('uses generated question ids when toolUseID is missing', async () => {
    const { broker, emit } = setup()
    const pending = broker.canUseTool('AskUserQuestion', {
      questions: [{ question: 'Continue?' }]
    })

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'question.requested',
        questionId: 'gen-1:0',
        prompt: 'Continue?'
      })
    )
    expect(broker.respond({ kind: 'question', questionId: 'gen-1:0', answer: 'yes' })).toEqual({
      accepted: true,
      turnId: 'turn-1'
    })
    await expect(pending).resolves.toEqual({
      behavior: 'allow',
      updatedInput: {
        questions: [{ question: 'Continue?' }],
        answers: { 'Continue?': 'yes' }
      }
    })
  })

  it('resolves immediately with empty answers when questions are missing or malformed', async () => {
    const { broker, emit } = setup()

    await expect(
      broker.canUseTool('AskUserQuestion', { questions: [] }, { toolUseID: 'empty' })
    ).resolves.toEqual({
      behavior: 'allow',
      updatedInput: { questions: [], answers: {} }
    })
    await expect(
      broker.canUseTool('AskUserQuestion', { questions: 'bad' }, { toolUseID: 'bad' })
    ).resolves.toEqual({
      behavior: 'allow',
      updatedInput: { questions: 'bad', answers: {} }
    })
    await expect(
      broker.canUseTool('AskUserQuestion', {}, { toolUseID: 'missing' })
    ).resolves.toEqual({
      behavior: 'allow',
      updatedInput: { answers: {} }
    })
    expect(emit).not.toHaveBeenCalled()
    expect(broker.pending()).toEqual({ approvals: 0, questions: 0 })
  })

  it('resolves a group even when two questions share identical prompt text', async () => {
    const { broker, emit } = setup()
    const pending = broker.canUseTool(
      'AskUserQuestion',
      {
        questions: [
          {
            question: 'Which color?',
            header: 'One',
            options: [{ label: 'red' }, { label: 'blue' }]
          },
          {
            question: 'Which color?',
            header: 'Two',
            options: [{ label: 'red' }, { label: 'green' }]
          }
        ]
      },
      { toolUseID: 'dup-1' }
    )
    const ids = emit.mock.calls.flatMap(([event]) =>
      event.type === 'question.requested' ? [event.questionId] : []
    )
    expect(ids).toEqual(['dup-1:0', 'dup-1:1'])
    expect(broker.pending()).toEqual({ approvals: 0, questions: 2 })
    expect(broker.respond({ kind: 'question', questionId: 'dup-1:0', answer: 'red' }).accepted).toBe(
      true
    )
    expect(broker.pending()).toEqual({ approvals: 0, questions: 1 })
    expect(
      broker.respond({ kind: 'question', questionId: 'dup-1:1', answer: 'green' }).accepted
    ).toBe(true)
    await expect(pending).resolves.toEqual({
      behavior: 'allow',
      updatedInput: expect.objectContaining({ answers: { 'Which color?': 'green' } })
    })
    expect(broker.pending()).toEqual({ approvals: 0, questions: 0 })
  })

  it('rejects stale question answers and notifies pending questions when another is answered', async () => {
    const { broker, emit } = setup()
    expect(broker.respond({ kind: 'question', questionId: 'missing', answer: 'x' })).toEqual({
      accepted: false,
      reason: 'No pending question'
    })
    expect(emit).not.toHaveBeenCalled()

    const pending = broker.canUseTool(
      'AskUserQuestion',
      { questions: [{ question: 'A?' }, { question: 'B?' }] },
      { toolUseID: 'ask-2' }
    )
    broker.respond({ kind: 'question', questionId: 'ask-2:0', answer: 'a' })
    expect(broker.respond({ kind: 'question', questionId: 'ask-2:0', answer: 'again' })).toEqual({
      accepted: false,
      reason: 'No pending question'
    })
    broker.respond({ kind: 'question', questionId: 'ask-2:1', answer: 'b' })
    await expect(pending).resolves.toMatchObject({ behavior: 'allow' })
  })

  it('cancels a pending question group with cancelPending and clears its questions', async () => {
    const { broker, emit } = setup()
    const pending = broker.canUseTool(
      'AskUserQuestion',
      { questions: [{ question: 'A?' }, { question: 'B?' }] },
      { toolUseID: 'ask-3' }
    )
    expect(emit).toHaveBeenCalledTimes(2)
    expect(broker.pending()).toEqual({ approvals: 0, questions: 2 })

    broker.cancelPending('Turn interrupted.')
    await expect(pending).resolves.toEqual({
      behavior: 'deny',
      message: 'Turn interrupted.'
    })
    expect(broker.pending()).toEqual({ approvals: 0, questions: 0 })
    expect(broker.respond({ kind: 'question', questionId: 'ask-3:0', answer: 'x' })).toEqual({
      accepted: false,
      reason: 'No pending question'
    })
    expect(emit).toHaveBeenCalledTimes(2)
  })

  it('denies a pending question group when its signal aborts', async () => {
    const { broker, emit } = setup()
    const controller = new AbortController()
    const pending = broker.canUseTool(
      'AskUserQuestion',
      { questions: [{ question: 'A?' }, { question: 'B?' }] },
      { toolUseID: 'ask-4', signal: controller.signal }
    )
    expect(emit).toHaveBeenCalledTimes(2)

    controller.abort()
    await expect(pending).resolves.toEqual({
      behavior: 'deny',
      message: 'The request was cancelled.'
    })
    expect(broker.pending()).toEqual({ approvals: 0, questions: 0 })
    expect(
      broker.respond({ kind: 'question', questionId: 'ask-4:0', answer: 'x' })
    ).toEqual({ accepted: false, reason: 'No pending question' })
  })

  it('omits turnId from question events and respond results when no turn is active', async () => {
    const { broker, emit, setTurn } = setup()
    setTurn(undefined)
    const pending = broker.canUseTool(
      'AskUserQuestion',
      { questions: [{ question: 'Continue?' }] },
      { toolUseID: 'ask-5' }
    )
    const requested = emit.mock.calls[0]?.[0]
    expect(requested).toMatchObject({ type: 'question.requested', questionId: 'ask-5:0' })
    expect(requested).not.toHaveProperty('turnId')

    expect(broker.respond({ kind: 'question', questionId: 'ask-5:0', answer: 'yes' })).toEqual({
      accepted: true
    })
    await expect(pending).resolves.toMatchObject({ behavior: 'allow' })
    const answered = emit.mock.calls[1]?.[0]
    expect(answered).toMatchObject({ type: 'question.answered', questionId: 'ask-5:0' })
    expect(answered).not.toHaveProperty('turnId')
  })
})
