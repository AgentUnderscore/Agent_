import { TaskState as SdkTaskState, Role as SdkRole } from '@a2a-js/sdk'
import type {
  Artifact as SdkArtifact,
  Message as SdkMessage,
  Part as SdkPart,
  TaskArtifactUpdateEvent as SdkTaskArtifactUpdateEvent
} from '@a2a-js/sdk'
import { describe, expect, it } from 'vitest'
import {
  applyArtifactUpdate,
  artifactText,
  artifactsText,
  isSdkTask,
  isTerminalA2aState,
  mapA2aState,
  pendingPromptFromStatus,
  sdkMessageText
} from './remote-a2a-messages'

function textPart(value: string): SdkPart {
  return {
    content: { $case: 'text' as const, value },
    metadata: undefined,
    filename: '',
    mediaType: 'text/plain'
  }
}

function artifact(artifactId: string, parts: string[]): SdkArtifact {
  return {
    artifactId,
    name: artifactId,
    description: '',
    parts: parts.map(textPart),
    metadata: undefined,
    extensions: []
  }
}

function message(text: string): SdkMessage {
  return {
    messageId: 'm-1',
    contextId: 'ctx',
    taskId: 'task-1',
    role: SdkRole.ROLE_AGENT,
    parts: [textPart(text)],
    metadata: undefined,
    extensions: [],
    referenceTaskIds: []
  }
}

describe('remote A2A message mapping', () => {
  it('maps SDK task state enums and terminal states', () => {
    expect(mapA2aState(SdkTaskState.TASK_STATE_SUBMITTED)).toBe('submitted')
    expect(mapA2aState(SdkTaskState.TASK_STATE_WORKING)).toBe('working')
    expect(mapA2aState(SdkTaskState.TASK_STATE_INPUT_REQUIRED)).toBe('input-required')
    expect(mapA2aState(SdkTaskState.TASK_STATE_AUTH_REQUIRED)).toBe('auth-required')
    expect(mapA2aState(SdkTaskState.TASK_STATE_COMPLETED)).toBe('completed')
    expect(mapA2aState(SdkTaskState.TASK_STATE_FAILED)).toBe('failed')
    expect(mapA2aState(SdkTaskState.TASK_STATE_CANCELED)).toBe('canceled')
    expect(mapA2aState(SdkTaskState.TASK_STATE_REJECTED)).toBe('rejected')
    expect(mapA2aState(SdkTaskState.TASK_STATE_UNSPECIFIED)).toBe('working')
    expect(mapA2aState(undefined)).toBe('working')
    expect(isTerminalA2aState('completed')).toBe(true)
    expect(isTerminalA2aState('rejected')).toBe(true)
    expect(isTerminalA2aState('input-required')).toBe(false)
  })

  it('converts text, file and data parts into display text', () => {
    expect(sdkMessageText(message('hello'))).toBe('hello')
    expect(
      sdkMessageText({
        ...message(''),
        parts: [
          textPart('line one'),
          {
            content: { $case: 'url', value: 'file:///tmp/a.txt' },
            metadata: undefined,
            filename: 'a.txt',
            mediaType: 'text/plain'
          },
          {
            content: { $case: 'data', value: { ok: true } },
            metadata: undefined,
            filename: '',
            mediaType: 'application/json'
          },
          {
            content: { $case: 'raw', value: Buffer.alloc(0) },
            metadata: undefined,
            filename: 'raw.bin',
            mediaType: 'application/octet-stream'
          }
        ]
      })
    ).toBe('line one\n[file] file:///tmp/a.txt\n[data] {"ok":true}\n[file] raw.bin')
    expect(artifactText(artifact('a', ['x', 'y']))).toBe('x\ny')
    expect(
      artifactsText([artifact('a', ['first']), artifact('b', ['second']), artifact('c', [])])
    ).toBe('first\n\nsecond')
    expect(sdkMessageText(undefined)).toBe('')
  })

  it('applies artifact update replace and append semantics and replaces artifacts', () => {
    const artifacts = new Map<string, SdkArtifact>()
    const event = (value: SdkArtifact, append: boolean): SdkTaskArtifactUpdateEvent => ({
      taskId: 'task-1',
      contextId: 'ctx',
      artifact: value,
      append,
      lastChunk: !append,
      metadata: undefined
    })
    applyArtifactUpdate(artifacts, event(artifact('a', ['first']), false))
    applyArtifactUpdate(artifacts, event(artifact('a', ['second']), true))
    applyArtifactUpdate(artifacts, event(artifact('b', ['other']), false))
    expect(artifactText(artifacts.get('a')!)).toBe('firstsecond')
    expect(artifactText(artifacts.get('b')!)).toBe('other')
    applyArtifactUpdate(artifacts, event(artifact('a', ['replaced']), false))
    expect(artifactText(artifacts.get('a')!)).toBe('replaced')
    applyArtifactUpdate(artifacts, event(artifact('c', ['appended-new']), true))
    expect(artifactText(artifacts.get('c')!)).toBe('appended-new')
    applyArtifactUpdate(artifacts, { ...event(artifact('a', []), true), artifact: undefined })
    expect(artifactText(artifacts.get('a')!)).toBe('replaced')
  })

  it('recognizes task snapshots against direct messages', () => {
    expect(isSdkTask({ status: undefined, artifacts: [], id: 't', contextId: 'c' })).toBe(true)
    expect(isSdkTask(message('hi'))).toBe(false)
    expect(isSdkTask(null)).toBe(false)
  })

  it('builds approval/question prompts from pending metadata with generic fallback', () => {
    expect(
      pendingPromptFromStatus(
        {
          a2aPending: {
            kind: 'approval',
            id: 'approve-1',
            title: 'Publish?',
            detail: 'External action'
          }
        },
        'Publish?\nExternal action',
        'fallback'
      )
    ).toEqual({
      kind: 'approval',
      id: 'approve-1',
      title: 'Publish?',
      detail: 'External action'
    })
    expect(
      pendingPromptFromStatus(
        {
          a2aPending: { kind: 'question', id: 'q-1', prompt: 'Colour?', options: ['red', 'blue'] }
        },
        'Colour?\nOptions: red, blue',
        'fallback'
      )
    ).toEqual({
      kind: 'question',
      id: 'q-1',
      prompt: 'Colour?',
      options: ['red', 'blue']
    })
    expect(
      pendingPromptFromStatus(
        { a2aPending: { kind: 'approval', id: 'approve-2', title: 'Run it?' } },
        'Run it?\nDeletes files',
        'fallback'
      )
    ).toEqual({
      kind: 'approval',
      id: 'approve-2',
      title: 'Run it?',
      detail: 'Deletes files'
    })
    expect(pendingPromptFromStatus(undefined, 'Which file?', 'task-1:input:1')).toEqual({
      kind: 'question',
      id: 'task-1:input:1',
      prompt: 'Which file?'
    })
    expect(pendingPromptFromStatus({ a2aPending: null }, '', 'task-1:input:2')).toEqual({
      kind: 'question',
      id: 'task-1:input:2',
      prompt: 'The remote agent requires additional input.'
    })
  })
})
