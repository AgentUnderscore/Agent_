import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import type { DelegateRequest } from '../../shared/harness/room'
import type { RuntimeSession } from '../../shared/harness/runtime'
import { ClaudeRuntimeAdapter } from './claude-adapter'
import { buildDelegateTools, type DelegateSessionPort } from './delegate-tools'
import { HostToolRegistry } from './host-tools'

const INTEGRATION_TIMEOUT_MS = 120_000
const TEST_TIMEOUT_MS = INTEGRATION_TIMEOUT_MS * 2 + 30_000
const TEST_MODEL = 'haiku'

function nextEvent(
  iterator: AsyncIterator<RuntimeEvent>,
  timeoutMs: number
): Promise<RuntimeEvent | null> {
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      reject(new Error(`Timed out waiting for a Claude event after ${timeoutMs}ms`))
    }, timeoutMs)
    iterator.next().then(
      (result) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(result.done ? null : (result.value ?? null))
      },
      (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

async function withTempWorkspace(
  prefix: string,
  run: (workspace: string) => Promise<void>
): Promise<void> {
  const workspace = mkdtempSync(join(tmpdir(), prefix))
  writeFileSync(join(workspace, 'hello.txt'), 'HELLO_CLAUDE\n')
  try {
    await run(workspace)
  } finally {
    rmSync(workspace, { recursive: true, force: true })
  }
}

async function openClaude(
  adapter: ClaudeRuntimeAdapter,
  workspace: string,
  metadata?: Record<string, unknown>
): Promise<RuntimeSession> {
  return adapter.openSession({
    sessionId: randomUUID(),
    workspace: { path: workspace },
    model: TEST_MODEL,
    ...(metadata ? { metadata } : {})
  })
}

async function runTurn(
  session: RuntimeSession,
  iterator: AsyncIterator<RuntimeEvent>,
  prompt: string,
  onEvent?: (event: RuntimeEvent) => Promise<void> | void
): Promise<RuntimeEvent[]> {
  const receipt = await session.send({ text: prompt }, 'queue')
  expect(receipt.status).toBe('accepted')
  const events: RuntimeEvent[] = []
  const deadline = Date.now() + INTEGRATION_TIMEOUT_MS
  while (true) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new Error('Claude integration turn timed out')
    const event = await nextEvent(iterator, remaining)
    if (!event) throw new Error('Claude event stream ended before turn.ended')
    events.push(event)
    if (onEvent) await onEvent(event)
    if (event.type === 'turn.ended') return events
  }
}

function textOf(events: RuntimeEvent[]): string {
  return events
    .filter((event) => event.type === 'text.delta')
    .map((event) => event.delta)
    .join('')
}

describe.runIf(process.env.AGENT_CLAUDE_INTEGRATION === '1')('Claude Code integration', () => {
  it(
    'probes, lists models and streams a tool-using turn with usage',
    async () => {
      await withTempWorkspace('claude-integration-', async (workspace) => {
        let session: RuntimeSession | undefined
        try {
          const adapter = new ClaudeRuntimeAdapter()
          const probe = await adapter.probe()
          expect(probe.available).toBe(true)
          expect(probe.version).toMatch(/^\d+\.\d+\.\d+/)
          const capabilities = await adapter.capabilities()
          expect(capabilities).toMatchObject({
            approvals: true,
            questions: true,
            resume: true,
            fork: true,
            streaming: 'token'
          })
          const models = await adapter.listModels()
          expect(models.some((model) => model.id === TEST_MODEL)).toBe(true)
          expect(models.some((model) => model.supportsFastMode === true)).toBe(true)
          expect(
            models.find((model) => model.id === 'default')?.reasoningEfforts ?? []
          ).toContain('low')

          session = await openClaude(adapter, workspace)
          expect(session.nativeRef).toMatch(/^[0-9a-f-]{36}$/i)
          const iterator = session.events()[Symbol.asyncIterator]()
          const events = await runTurn(
            session,
            iterator,
            'Read hello.txt and reply with its exact content only.'
          )
          expect(events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
          expect(
            events.some(
              (event) => event.type === 'tool.call' && event.name === 'Read'
            )
          ).toBe(true)
          expect(events.some((event) => event.type === 'tool.result')).toBe(true)
          expect(events.some((event) => event.type === 'usage')).toBe(true)
          expect(textOf(events)).toContain('HELLO_CLAUDE')
        } finally {
          await session?.close().catch(() => undefined)
        }
      })
    },
    TEST_TIMEOUT_MS
  )

  it(
    'routes an approval and an AskUserQuestion through respond',
    async () => {
      await withTempWorkspace('claude-integration-control-', async (workspace) => {
        let session: RuntimeSession | undefined
        try {
          const adapter = new ClaudeRuntimeAdapter()
          session = await openClaude(adapter, workspace)
          const iterator = session.events()[Symbol.asyncIterator]()
          const approvalEvents = await runTurn(
            session,
            iterator,
            'Run the command exactly: node -e "console.log(\'APPROVED_OK\')". Then reply with the command output only.',
            async (event) => {
              if (event.type !== 'approval.requested') return
              expect(event.title.length).toBeGreaterThan(0)
              const receipt = await session!.respond({
                kind: 'approval',
                approvalId: event.approvalId,
                decision: 'approved'
              })
              expect(receipt.status).toBe('accepted')
            }
          )
          expect(approvalEvents.some((event) => event.type === 'approval.requested')).toBe(true)
          expect(approvalEvents.some((event) => event.type === 'approval.answered')).toBe(true)
          expect(approvalEvents.at(-1)).toMatchObject({
            type: 'turn.ended',
            outcome: 'completed'
          })
          expect(textOf(approvalEvents)).toContain('APPROVED_OK')

          const questionEvents = await runTurn(
            session,
            iterator,
            'Use the AskUserQuestion tool to ask the user one question: "Which color do you prefer?" Header "Color", options "red" and "blue". After you get the answer, reply with the chosen color only.',
            async (event) => {
              if (event.type !== 'question.requested') return
              expect(event.prompt).toContain('Which color')
              expect(event.options).toEqual(expect.arrayContaining(['red', 'blue']))
              const receipt = await session!.respond({
                kind: 'question',
                questionId: event.questionId,
                answer: 'blue'
              })
              expect(receipt.status).toBe('accepted')
            }
          )
          expect(questionEvents.some((event) => event.type === 'question.requested')).toBe(true)
          expect(questionEvents.some((event) => event.type === 'question.answered')).toBe(true)
          expect(questionEvents.at(-1)).toMatchObject({
            type: 'turn.ended',
            outcome: 'completed'
          })
          expect(textOf(questionEvents)).toContain('blue')
        } finally {
          await session?.close().catch(() => undefined)
        }
      })
    },
    TEST_TIMEOUT_MS
  )

  it(
    'round-trips the host delegate tool, resumes, forks and interrupts',
    async () => {
      await withTempWorkspace('claude-integration-flow-', async (workspace) => {
        const calls: Array<{ id: string | undefined; request: DelegateRequest }> = []
        const delegate: DelegateSessionPort = {
          delegateFromSession: async (id, request) => {
            calls.push({ id, request })
            return { taskId: 'task-live-1', status: 'completed', summary: 'delegate-ok' }
          }
        }
        const hostTools = new HostToolRegistry()
        hostTools.register('room', () => buildDelegateTools(delegate))
        const spawned: ChildProcess[] = []
        const trackingSpawn = ((...args: Parameters<typeof spawn>) => {
          const child = spawn(...args)
          spawned.push(child)
          return child
        }) as typeof spawn
        const adapter = new ClaudeRuntimeAdapter({ hostTools, spawn: trackingSpawn })
        let session: RuntimeSession | undefined
        let resumed: RuntimeSession | undefined
        let forked: RuntimeSession | undefined
        try {
          session = await openClaude(adapter, workspace)
          const threadId = session.nativeRef
          if (!threadId) throw new Error('Claude session has no native session id')
          const iterator = session.events()[Symbol.asyncIterator]()
          const delegateEvents = await runTurn(
            session,
            iterator,
            'Call the delegate tool with to "helper" and instruction "Say hi", then reply with the summary from the tool result.'
          )
          expect(delegateEvents.at(-1)).toMatchObject({
            type: 'turn.ended',
            outcome: 'completed'
          })
          expect(calls).toHaveLength(1)
          expect(calls[0]?.request).toMatchObject({ to: 'helper', instruction: 'Say hi' })
          expect(
            delegateEvents.some(
              (event) => event.type === 'tool.call' && event.name.includes('delegate')
            )
          ).toBe(true)
          expect(textOf(delegateEvents)).toContain('delegate-ok')

          await runTurn(session, iterator, 'Remember the codeword MANGO-42. Reply with exactly: NOTED')
          await session.close()
          session = undefined

          resumed = await openClaude(adapter, workspace, { nativeRef: threadId })
          expect(resumed.nativeRef).toBe(threadId)
          const resumedIterator = resumed.events()[Symbol.asyncIterator]()
          const resumedEvents = await runTurn(
            resumed,
            resumedIterator,
            'What codeword did I ask you to remember? Reply with just the codeword.'
          )
          expect(textOf(resumedEvents)).toContain('MANGO-42')

          if (!resumed.fork) throw new Error('Claude session does not expose fork()')
          forked = await resumed.fork()
          expect(forked.nativeRef).not.toBe(threadId)
          const forkIterator = forked.events()[Symbol.asyncIterator]()
          const forkEvents = await runTurn(
            forked,
            forkIterator,
            'Reply with the codeword you remember.'
          )
          expect(textOf(forkEvents)).toContain('MANGO-42')

          let interruptedReceipt: unknown
          let approvalId: string | undefined
          const interruptedEvents = await runTurn(
            forked,
            forkIterator,
            'Run the command exactly: node -e "console.log(\'PENDING\')"',
            async (event) => {
              if (event.type !== 'approval.requested') return
              approvalId = event.approvalId
              interruptedReceipt = await forked!.interrupt()
            }
          )
          expect(interruptedReceipt).toMatchObject({ status: 'accepted', mode: 'interrupt' })
          expect(interruptedEvents.at(-1)).toMatchObject({
            type: 'turn.ended',
            outcome: 'interrupted'
          })
          if (!approvalId) throw new Error('Interrupted turn never requested approval')
          const stale = await forked.respond({
            kind: 'approval',
            approvalId,
            decision: 'approved'
          })
          expect(stale.status).toBe('rejected')

          const afterEvents = await runTurn(
            forked,
            forkIterator,
            'Reply with exactly: AFTER_INTERRUPT'
          )
          expect(afterEvents.at(-1)).toMatchObject({
            type: 'turn.ended',
            outcome: 'completed'
          })
          expect(textOf(afterEvents)).toContain('AFTER_INTERRUPT')
        } finally {
          await forked?.close().catch(() => undefined)
          await resumed?.close().catch(() => undefined)
          await session?.close().catch(() => undefined)
        }
        expect(spawned.length).toBeGreaterThan(0)
        for (let attempt = 0; attempt < 30; attempt += 1) {
          if (spawned.every((child) => child.exitCode !== null || child.signalCode !== null)) break
          await new Promise((resolve) => setTimeout(resolve, 100))
        }
        for (const child of spawned) {
          expect(child.exitCode !== null || child.signalCode !== null).toBe(true)
        }
      })
    },
    TEST_TIMEOUT_MS * 2
  )
})
