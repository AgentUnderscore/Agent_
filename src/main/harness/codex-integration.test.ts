import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import type { DelegateRequest } from '../../shared/harness/room'
import type { RuntimeSession } from '../../shared/harness/runtime'
import { CodexRuntimeAdapter } from './codex-adapter'
import { probeCodexVersion } from './codex-probe'
import type { DelegateSessionPort } from './delegate-tools'

const INTEGRATION_TIMEOUT_MS = 120_000
const TEST_TIMEOUT_MS = INTEGRATION_TIMEOUT_MS + 30_000

function nextEvent(
  iterator: AsyncIterator<RuntimeEvent>,
  timeoutMs: number
): Promise<RuntimeEvent | null> {
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      reject(new Error(`Timed out waiting for a Codex event after ${timeoutMs}ms`))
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

async function requireCodex(): Promise<void> {
  const probe = await probeCodexVersion()
  if (probe.status !== 'found') {
    throw new Error(
      `Codex CLI is not available for the integration smoke: ${
        probe.status === 'error' ? probe.message : probe.status
      }`
    )
  }
}

async function withTempWorkspace(
  prefix: string,
  run: (workspace: string) => Promise<void>
): Promise<void> {
  const workspace = mkdtempSync(join(tmpdir(), prefix))
  try {
    await run(workspace)
  } finally {
    rmSync(workspace, { recursive: true, force: true })
  }
}

function readOnlyAdapter(delegate?: DelegateSessionPort): CodexRuntimeAdapter {
  return new CodexRuntimeAdapter({
    sandbox: 'read-only',
    approvalPolicy: 'never',
    ...(delegate ? { delegate } : {})
  })
}

async function closeSession(session: RuntimeSession | undefined): Promise<void> {
  await session?.close().catch(() => undefined)
}

async function runTurn(session: RuntimeSession, prompt: string): Promise<RuntimeEvent[]> {
  const iterator = session.events()[Symbol.asyncIterator]()
  const receipt = await session.send({ text: prompt }, 'queue')
  expect(receipt.status).toBe('accepted')

  const events: RuntimeEvent[] = []
  const deadline = Date.now() + INTEGRATION_TIMEOUT_MS
  while (true) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new Error('Codex integration turn timed out')
    const event = await nextEvent(iterator, remaining)
    if (!event) throw new Error('Codex event stream ended before turn.ended')
    events.push(event)
    if (event.type === 'turn.ended') return events
  }
}

describe.runIf(process.env.AGENT_CODEX_INTEGRATION === '1')('Codex CLI integration', () => {
  it(
    'streams a real Codex turn in a read-only workspace until turn.ended',
    async () => {
      await requireCodex()
      await withTempWorkspace('codex-integration-', async (workspace) => {
        let session: RuntimeSession | undefined
        try {
          const adapter = readOnlyAdapter()
          session = await adapter.openSession({
            sessionId: 'codex-integration',
            workspace: { path: workspace }
          })
          const events = await runTurn(session, 'Reply with exactly: OK')
          expect(events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
          expect(events.some((event) => event.type === 'text.delta')).toBe(true)
        } finally {
          await closeSession(session)
        }
      })
    },
    TEST_TIMEOUT_MS
  )

  it(
    'resumes a persisted thread id across app-server sessions',
    async () => {
      await requireCodex()
      await withTempWorkspace('codex-integration-resume-', async (workspace) => {
        let first: RuntimeSession | undefined
        let resumed: RuntimeSession | undefined
        let threadId: string
        try {
          const adapter = readOnlyAdapter()
          first = await adapter.openSession({
            sessionId: 'codex-integration-first',
            workspace: { path: workspace }
          })
          if (!first.nativeRef) throw new Error('First Codex session has no native thread id')
          threadId = first.nativeRef
          const firstEvents = await runTurn(first, 'Reply with exactly: FIRST')
          expect(firstEvents.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
        } finally {
          await closeSession(first)
        }

        try {
          const adapter = readOnlyAdapter()
          resumed = await adapter.openSession({
            sessionId: 'codex-integration-resume',
            workspace: { path: workspace },
            metadata: { nativeRef: threadId }
          })
          expect(resumed.nativeRef).toBe(threadId)
          const events = await runTurn(resumed, 'Reply with exactly: RESUMED')
          expect(events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
          expect(events.some((event) => event.type === 'text.delta')).toBe(true)
        } finally {
          await closeSession(resumed)
        }
      })
    },
    INTEGRATION_TIMEOUT_MS * 2 + 30_000
  )

  it(
    'routes a live delegate dynamic tool call to the delegate port',
    async () => {
      await requireCodex()
      await withTempWorkspace('codex-integration-delegate-', async (workspace) => {
        const calls: Array<{ id: string | undefined; request: DelegateRequest }> = []
        const delegateFromSession = vi.fn(
          async (id: string | undefined, request: DelegateRequest) => {
            calls.push({ id, request })
            return { taskId: 'task-live-1', status: 'completed' as const, summary: 'delegate-ok' }
          }
        )
        const delegate: DelegateSessionPort = { delegateFromSession }
        let session: RuntimeSession | undefined
        try {
          const adapter = readOnlyAdapter(delegate)
          session = await adapter.openSession({
            sessionId: 'codex-integration-delegate',
            workspace: { path: workspace }
          })
          const events = await runTurn(
            session,
            'Call the delegate tool with to "helper" and instruction "Say hi", then reply with the task id from the tool result.'
          )
          expect(events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
          expect(events.some((event) => event.type === 'error')).toBe(false)
          expect(delegateFromSession).toHaveBeenCalledTimes(1)
          expect(calls).toHaveLength(1)
          expect(session.nativeRef).toEqual(expect.any(String))
          expect(calls[0]?.id).toBe(session.nativeRef)
          expect(calls[0]?.request).toMatchObject({ to: 'helper', instruction: 'Say hi' })
          expect(
            events.some((event) => event.type === 'tool.call' && event.name === 'delegate')
          ).toBe(true)
        } finally {
          await closeSession(session)
        }
      })
    },
    TEST_TIMEOUT_MS
  )
})
