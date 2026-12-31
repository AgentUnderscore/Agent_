import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import type { DelegateRequest } from '../../shared/harness/room'
import type { RuntimeSession } from '../../shared/harness/runtime'
import { AcpRuntimeAdapter } from './acp-adapter'
import { discoverAcpProfiles, resolveAcpLaunch } from './acp-profiles'
import { buildDelegateTools, type DelegateSessionPort } from './delegate-tools'
import { HostToolRegistry } from './host-tools'

const TURN_TIMEOUT_MS = 120_000
const TEST_TIMEOUT_MS = TURN_TIMEOUT_MS * 2 + 30_000

async function nextEvent(
  iterator: AsyncIterator<RuntimeEvent>,
  timeoutMs: number
): Promise<RuntimeEvent | null> {
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      reject(new Error(`Timed out waiting for an ACP event after ${timeoutMs}ms`))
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

function textOf(events: RuntimeEvent[]): string {
  return events
    .filter((event) => event.type === 'text.delta')
    .map((event) => (event.type === 'text.delta' ? event.delta : ''))
    .join('')
}

function liveAdapter(): AcpRuntimeAdapter {
  const profiles = discoverAcpProfiles()
  const profile = profiles.find((item) => item.id === 'agy')
  if (!profile) throw new Error('No detected agy ACP profile')
  expect(resolveAcpLaunch(profile).path).toBeTruthy()
  return new AcpRuntimeAdapter({ profile })
}

async function runLiveTurn(
  session: RuntimeSession,
  iterator: AsyncIterator<RuntimeEvent>,
  prompt: string,
  onEvent?: (event: RuntimeEvent) => Promise<void> | void
): Promise<RuntimeEvent[]> {
  const receipt = await session.send({ text: prompt }, 'queue')
  expect(receipt.status).toBe('accepted')
  const events: RuntimeEvent[] = []
  const deadline = Date.now() + TURN_TIMEOUT_MS
  while (true) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new Error('ACP live turn timed out')
    const event = await nextEvent(iterator, remaining)
    if (!event) throw new Error('ACP event stream ended before turn.ended')
    events.push(event)
    await onEvent?.(event)
    if (event.type === 'turn.ended') return events
  }
}

describe.runIf(process.env.AGENT_ACP_INTEGRATION === '1')('ACP live agent integration', () => {
  it(
    'probes agy, lists models, streams a turn and closes cleanly',
    async () => {
      const adapter = liveAdapter()
      const probe = await adapter.probe()
      expect(probe.available).toBe(true)
      expect(probe.version).toMatch(/^\d+\.\d+\.\d+/)
      const capabilities = await adapter.capabilities()
      expect(capabilities).toMatchObject({
        steer: false,
        queue: true,
        approvals: true,
        questions: false,
        resume: true,
        streaming: 'token'
      })
      expect(capabilities.modes.length).toBeGreaterThan(0)
      const models = await adapter.listModels()
      expect(models.length).toBeGreaterThan(0)
      expect(models.some((model) => (model.reasoningEfforts?.length ?? 0) > 0)).toBe(true)

      const workspace = mkdtempSync(join(tmpdir(), 'acp-live-'))
      writeFileSync(join(workspace, 'hello.txt'), 'HELLO_ACP_LIVE\n')
      let session: RuntimeSession | undefined
      try {
        session = await adapter.openSession({
          sessionId: 'acp-live-1',
          workspace: { path: workspace }
        })
        expect(session.nativeRef).toBeTruthy()
        const iterator = session.events()[Symbol.asyncIterator]()
        const events = await runLiveTurn(
          session,
          iterator,
          'Reply with exactly ACP_LIVE_OK and nothing else.'
        )
        expect(events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
        expect(textOf(events)).toContain('ACP_LIVE_OK')
      } finally {
        await session?.close().catch(() => undefined)
        rmSync(workspace, { recursive: true, force: true })
      }
    },
    TEST_TIMEOUT_MS
  )

  it(
    'surfaces a live permission request and continues after approval',
    async () => {
      const adapter = liveAdapter()
      const workspace = mkdtempSync(join(tmpdir(), 'acp-live-perm-'))
      let session: RuntimeSession | undefined
      try {
        session = await adapter.openSession({
          sessionId: 'acp-live-perm-1',
          workspace: { path: workspace }
        })
        const iterator = session.events()[Symbol.asyncIterator]()
        let approvals = 0
        const events = await runLiveTurn(
          session,
          iterator,
          'Run the shell command exactly: node -e "console.log(\'ACP_LIVE_TOOL\')". Then reply with its output only.',
          async (event) => {
            if (event.type !== 'approval.requested') return
            approvals += 1
            const receipt = await session!.respond({
              kind: 'approval',
              approvalId: event.approvalId,
              decision: 'approved'
            })
            expect(receipt.status).toBe('accepted')
          }
        )
        expect(approvals).toBeGreaterThan(0)
        expect(events.some((event) => event.type === 'approval.answered')).toBe(true)
        expect(events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
        expect(textOf(events)).toContain('ACP_LIVE_TOOL')
      } finally {
        await session?.close().catch(() => undefined)
        rmSync(workspace, { recursive: true, force: true })
      }
    },
    TEST_TIMEOUT_MS
  )

  it(
    'resumes a saved ACP session by native ref',
    async () => {
      const adapter = liveAdapter()
      const workspace = mkdtempSync(join(tmpdir(), 'acp-live-resume-'))
      let first: RuntimeSession | undefined
      let resumed: RuntimeSession | undefined
      try {
        first = await adapter.openSession({
          sessionId: 'acp-live-resume-1',
          workspace: { path: workspace }
        })
        const nativeRef = first.nativeRef
        if (!nativeRef) throw new Error('ACP session has no native ref')
        const firstIterator = first.events()[Symbol.asyncIterator]()
        const noted = await runLiveTurn(
          first,
          firstIterator,
          'Remember the codeword MANGO-42. Reply with exactly NOTED.'
        )
        expect(noted.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
        await first.close()
        first = undefined

        resumed = await adapter.openSession({
          sessionId: 'acp-live-resume-2',
          workspace: { path: workspace },
          metadata: { nativeRef }
        })
        expect(resumed.nativeRef).toBe(nativeRef)
        const resumedIterator = resumed.events()[Symbol.asyncIterator]()
        const recalled = await runLiveTurn(
          resumed,
          resumedIterator,
          'What codeword did I ask you to remember? Reply with just the codeword.'
        )
        expect(recalled.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
        expect(textOf(recalled)).toContain('MANGO-42')
      } finally {
        await resumed?.close().catch(() => undefined)
        await first?.close().catch(() => undefined)
        rmSync(workspace, { recursive: true, force: true })
      }
    },
    TEST_TIMEOUT_MS * 2
  )

  it(
    'round-trips the host delegate tool over the stdio MCP bridge',
    async () => {
      const calls: Array<{ id: string | undefined; request: DelegateRequest }> = []
      const delegate: DelegateSessionPort = {
        delegateFromSession: async (id, request) => {
          calls.push({ id, request })
          return { taskId: 'task-live-1', status: 'completed', summary: 'delegate-ok' }
        }
      }
      const hostTools = new HostToolRegistry()
      hostTools.register('room', () => buildDelegateTools(delegate))
      const profiles = discoverAcpProfiles()
      const profile = profiles.find((item) => item.id === 'agy')
      if (!profile) throw new Error('No detected agy ACP profile')
      const workspace = mkdtempSync(join(tmpdir(), 'acp-live-delegate-'))
      const bridgeDir = mkdtempSync(join(tmpdir(), 'acp-live-bridge-'))
      const adapter = new AcpRuntimeAdapter({ profile, hostTools, bridgeDir })
      let session: RuntimeSession | undefined
      try {
        session = await adapter.openSession({
          sessionId: 'acp-live-delegate-1',
          workspace: { path: workspace }
        })
        const iterator = session.events()[Symbol.asyncIterator]()
        const events = await runLiveTurn(
          session,
          iterator,
          'Use the delegate tool with to "helper" and instruction "Say hi", then reply with the summary from the tool result.',
          async (event) => {
            if (event.type !== 'approval.requested') return
            const receipt = await session!.respond({
              kind: 'approval',
              approvalId: event.approvalId,
              decision: 'approved'
            })
            expect(receipt.status).toBe('accepted')
          }
        )
        expect(calls).toHaveLength(1)
        expect(calls[0]?.id).toBe('acp-live-delegate-1')
        expect(calls[0]?.request).toMatchObject({ to: 'helper', instruction: 'Say hi' })
        expect(events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
        expect(textOf(events)).toContain('delegate-ok')
      } finally {
        await session?.close().catch(() => undefined)
        rmSync(workspace, { recursive: true, force: true })
        rmSync(bridgeDir, { recursive: true, force: true })
      }
    },
    TEST_TIMEOUT_MS
  )
})
