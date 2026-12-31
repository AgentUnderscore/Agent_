import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AcpProfile } from '../../shared/harness/acp'
import type { RuntimeEvent } from '../../shared/harness/events'
import type { DelegateRequest } from '../../shared/harness/room'
import type { RuntimeInput, RuntimeSession } from '../../shared/harness/runtime'
import { AcpRuntimeAdapter } from './acp-adapter'
import { buildDelegateTools, type DelegateSessionPort } from './delegate-tools'
import { HostToolRegistry } from './host-tools'

const FIXTURE = fileURLToPath(new URL('./acp-fixture-server.mjs', import.meta.url))
const dirs: string[] = []
const sessions: Array<{ close(): Promise<void> }> = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

function fixtureProfile(stateFile?: string, env: Record<string, string> = {}): AcpProfile {
  return {
    id: 'fixture',
    name: 'Fixture ACP',
    command: process.execPath,
    args: [FIXTURE],
    env: { ...(stateFile ? { ACP_FIXTURE_STATE: stateFile } : {}), ...env }
  }
}

function textOf(events: RuntimeEvent[]): string {
  return events
    .filter((event) => event.type === 'text.delta')
    .map((event) => (event.type === 'text.delta' ? event.delta : ''))
    .join('')
}

async function nextEvent(iterator: AsyncIterator<RuntimeEvent>): Promise<RuntimeEvent> {
  const result = await iterator.next()
  if (result.done || !result.value) throw new Error('event stream ended')
  return result.value
}

async function runTurn(
  session: RuntimeSession,
  input: string | RuntimeInput,
  onEvent?: (event: RuntimeEvent) => Promise<void> | void
): Promise<RuntimeEvent[]> {
  const iterator = session.events()[Symbol.asyncIterator]()
  const receipt = await session.send(typeof input === 'string' ? { text: input } : input, 'queue')
  expect(receipt.status).toBe('accepted')
  const events: RuntimeEvent[] = []
  while (true) {
    const event = await nextEvent(iterator)
    events.push(event)
    await onEvent?.(event)
    if (event.type === 'turn.ended') return events
  }
}

afterEach(async () => {
  for (const session of sessions.splice(0)) await session.close().catch(() => undefined)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('ACP runtime session fixture integration', () => {
  it('routes permission approvals and denials through respond', async () => {
    const workspace = tempDir('acp-perm-')
    const adapter = new AcpRuntimeAdapter({ profile: fixtureProfile() })
    const session = await adapter.openSession({
      sessionId: 'runtime-perm',
      workspace: { path: workspace }
    })
    sessions.push(session)
    const approved = await runTurn(session, 'ask-permission', async (event) => {
      if (event.type !== 'approval.requested') return
      expect(event.title).toBe('Run command')
      const receipt = await session.respond({
        kind: 'approval',
        approvalId: event.approvalId,
        decision: 'approved'
      })
      expect(receipt.status).toBe('accepted')
    })
    expect(textOf(approved)).toContain('APPROVED')
    expect(approved.some((event) => event.type === 'approval.answered')).toBe(true)
    expect(approved.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })

    const denied = await runTurn(session, 'ask-permission', async (event) => {
      if (event.type !== 'approval.requested') return
      const receipt = await session.respond({
        kind: 'approval',
        approvalId: event.approvalId,
        decision: 'denied'
      })
      expect(receipt.status).toBe('accepted')
    })
    expect(textOf(denied)).toContain('DENIED')
    expect(denied.some((event) => event.type === 'tool.result' && event.isError)).toBe(true)
  }, 20000)

  it('handles workspace-scoped file reads and writes', async () => {
    const workspace = tempDir('acp-fs-')
    writeFileSync(join(workspace, 'hello.txt'), 'HELLO_ACP\n')
    const adapter = new AcpRuntimeAdapter({ profile: fixtureProfile() })
    const session = await adapter.openSession({
      sessionId: 'runtime-fs',
      workspace: { path: workspace }
    })
    sessions.push(session)
    const read = await runTurn(session, 'read-file')
    expect(textOf(read)).toContain('READ:HELLO_ACP')
    const write = await runTurn(session, 'write-file')
    expect(textOf(write)).toContain('WROTE')
    expect(readFileSync(join(workspace, 'fixture-write.txt'), 'utf8')).toBe('WRITTEN_BY_ACP')
  }, 20000)

  it('routes host delegate calls through the stdio MCP bridge', async () => {
    const workspace = tempDir('acp-delegate-')
    const calls: Array<{ id: string | undefined; request: DelegateRequest }> = []
    const delegate: DelegateSessionPort = {
      delegateFromSession: async (id, request) => {
        calls.push({ id, request })
        return { taskId: 'task-1', status: 'completed', summary: 'delegate-ok' }
      }
    }
    const hostTools = new HostToolRegistry()
    hostTools.register('room', () => buildDelegateTools(delegate))
    const adapter = new AcpRuntimeAdapter({
      profile: fixtureProfile(),
      hostTools,
      bridgeDir: tempDir('acp-bridge-')
    })
    const session = await adapter.openSession({
      sessionId: 'runtime-delegate',
      workspace: { path: workspace }
    })
    sessions.push(session)
    const events = await runTurn(session, 'delegate')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.id).toBe('runtime-delegate')
    expect(calls[0]?.request).toMatchObject({ to: 'helper', instruction: 'Say hi' })
    expect(textOf(events)).toContain('delegate-ok')
  }, 20000)

  it('reports host tool errors back to the agent without failing the turn', async () => {
    const workspace = tempDir('acp-delegate-err-')
    const delegate: DelegateSessionPort = {
      delegateFromSession: async () => {
        throw new Error('helper offline')
      }
    }
    const hostTools = new HostToolRegistry()
    hostTools.register('room', () => buildDelegateTools(delegate))
    const adapter = new AcpRuntimeAdapter({
      profile: fixtureProfile(),
      hostTools,
      bridgeDir: tempDir('acp-bridge-err-')
    })
    const session = await adapter.openSession({
      sessionId: 'runtime-delegate-err',
      workspace: { path: workspace }
    })
    sessions.push(session)
    const events = await runTurn(session, 'delegate')
    expect(textOf(events)).toContain('DELEGATE:failed: helper offline')
    expect(events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
  }, 20000)

  it('sends text, file and data prompt parts through the prompt blocks', async () => {
    const workspace = tempDir('acp-parts-')
    const adapter = new AcpRuntimeAdapter({ profile: fixtureProfile() })
    const session = await adapter.openSession({
      sessionId: 'runtime-parts',
      workspace: { path: workspace }
    })
    sessions.push(session)
    const events = await runTurn(session, {
      text: '',
      parts: [
        { kind: 'text', text: 'part-text' },
        { kind: 'file', uri: join(workspace, 'note.txt'), name: 'note.txt', mimeType: 'text/plain' },
        { kind: 'data', data: { answer: 42 } }
      ]
    })
    expect(textOf(events)).toContain('part-text')
    expect(textOf(events)).toContain('{"answer":42}')
    expect(events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
  }, 20000)

  it('resumes via a metadata alias, interrupts and keeps queued input', async () => {
    const workspace = tempDir('acp-resume-')
    const state = join(tempDir('acp-state-'), 'state.json')
    const adapter = new AcpRuntimeAdapter({ profile: fixtureProfile(state) })
    const first = await adapter.openSession({
      sessionId: 'runtime-resume-1',
      workspace: { path: workspace }
    })
    sessions.push(first)
    const nativeRef = first.nativeRef
    await runTurn(first, 'remember:MANGO-42')
    await first.close()

    const resumed = await adapter.openSession({
      sessionId: 'runtime-resume-2',
      workspace: { path: workspace },
      metadata: { acpSessionId: nativeRef }
    })
    sessions.push(resumed)
    expect(resumed.nativeRef).toBe(nativeRef)
    const recalled = await runTurn(resumed, 'recall')
    expect(textOf(recalled)).toContain('MANGO-42')

    const iterator = resumed.events()[Symbol.asyncIterator]()
    const firstReceipt = await resumed.send({ text: 'cancel-wait' }, 'queue')
    expect(firstReceipt.status).toBe('accepted')
    const queuedReceipt = await resumed.send({ text: 'echo second' }, 'queue')
    expect(queuedReceipt.status).toBe('queued')
    const steer = await resumed.send({ text: 'steer' }, 'steer')
    expect(steer.status).toBe('rejected')
    const started = await nextEvent(iterator)
    expect(started.type).toBe('turn.started')
    const thought = await nextEvent(iterator)
    expect(thought.type).toBe('reasoning.delta')
    const interrupted = await resumed.interrupt()
    expect(interrupted.status).toBe('accepted')
    const events: RuntimeEvent[] = [started, thought]
    while (true) {
      const event = await nextEvent(iterator)
      events.push(event)
      if (
        event.type === 'turn.ended' &&
        events.filter((item) => item.type === 'turn.ended').length === 2
      ) {
        break
      }
    }
    const ended = events.filter((event) => event.type === 'turn.ended')
    expect(ended[0]).toMatchObject({ outcome: 'interrupted' })
    expect(ended[1]).toMatchObject({ outcome: 'completed' })
    expect(textOf(events)).toContain('second')
  }, 25000)

  it('falls back to session/load when resume fails and keeps the native session state', async () => {
    const workspace = tempDir('acp-load-fallback-')
    const state = join(tempDir('acp-state-'), 'state.json')
    const first = await new AcpRuntimeAdapter({ profile: fixtureProfile(state) }).openSession({
      sessionId: 'runtime-load-1',
      workspace: { path: workspace }
    })
    sessions.push(first)
    const nativeRef = first.nativeRef
    await runTurn(first, 'remember:MANGO-LOAD')
    await first.close()

    const adapter = new AcpRuntimeAdapter({
      profile: fixtureProfile(state, { ACP_FIXTURE_RESUME_FAILS: '1' })
    })
    const loaded = await adapter.openSession({
      sessionId: 'runtime-load-2',
      workspace: { path: workspace },
      metadata: { acpSessionId: nativeRef }
    })
    sessions.push(loaded)
    expect(loaded.nativeRef).toBe(nativeRef)
    const persisted = JSON.parse(readFileSync(state, 'utf8')) as {
      sessions: Record<string, unknown>
    }
    expect(Object.keys(persisted.sessions)).toEqual([nativeRef])
    const recalled = await runTurn(loaded, 'recall')
    expect(textOf(recalled)).toContain('MANGO-LOAD')
  }, 20000)

  it('uses session/load for a load-only agent without resume capability', async () => {
    const workspace = tempDir('acp-load-only-')
    const state = join(tempDir('acp-state-'), 'state.json')
    const first = await new AcpRuntimeAdapter({ profile: fixtureProfile(state) }).openSession({
      sessionId: 'runtime-load-only-1',
      workspace: { path: workspace }
    })
    sessions.push(first)
    const nativeRef = first.nativeRef
    await runTurn(first, 'remember:MANGO-ONLY')
    await first.close()

    const adapter = new AcpRuntimeAdapter({
      profile: fixtureProfile(state, { ACP_FIXTURE_LOAD_ONLY: '1' })
    })
    const loaded = await adapter.openSession({
      sessionId: 'runtime-load-only-2',
      workspace: { path: workspace },
      metadata: { acpSessionId: nativeRef }
    })
    sessions.push(loaded)
    expect(loaded.nativeRef).toBe(nativeRef)
    const persisted = JSON.parse(readFileSync(state, 'utf8')) as {
      sessions: Record<string, unknown>
    }
    expect(Object.keys(persisted.sessions)).toEqual([nativeRef])
    const recalled = await runTurn(loaded, 'recall')
    expect(textOf(recalled)).toContain('MANGO-ONLY')
  }, 20000)

  it('falls back to a fresh session when both resume and load fail', async () => {
    const workspace = tempDir('acp-resume-both-fail-')
    const state = join(tempDir('acp-state-'), 'state.json')
    const adapter = new AcpRuntimeAdapter({
      profile: fixtureProfile(state, { ACP_FIXTURE_RESUME_FAILS: '1' })
    })
    const session = await adapter.openSession({
      sessionId: 'runtime-both-fail',
      workspace: { path: workspace },
      metadata: { nativeRef: 'missing-native-session' }
    })
    sessions.push(session)
    expect(session.nativeRef).toBeTruthy()
    expect(session.nativeRef).not.toBe('missing-native-session')
    const events = await runTurn(session, 'echo fresh')
    expect(textOf(events)).toContain('fresh')
    expect(events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
  }, 20000)

  it('falls back to a fresh session when the native session is missing', async () => {
    const workspace = tempDir('acp-resume-missing-')
    const state = join(tempDir('acp-state-'), 'state.json')
    const adapter = new AcpRuntimeAdapter({ profile: fixtureProfile(state) })
    const session = await adapter.openSession({
      sessionId: 'runtime-fresh',
      workspace: { path: workspace },
      metadata: { nativeRef: 'missing-native-session' }
    })
    sessions.push(session)
    expect(session.nativeRef).toBeTruthy()
    expect(session.nativeRef).not.toBe('missing-native-session')
    const events = await runTurn(session, 'echo fresh')
    expect(textOf(events)).toContain('fresh')
    expect(events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
  }, 20000)

  it('cancel drops queued input while ending the active turn as canceled', async () => {
    const workspace = tempDir('acp-cancel-drop-')
    const adapter = new AcpRuntimeAdapter({ profile: fixtureProfile() })
    const session = await adapter.openSession({
      sessionId: 'runtime-cancel-drop',
      workspace: { path: workspace }
    })
    sessions.push(session)
    const iterator = session.events()[Symbol.asyncIterator]()
    expect((await session.send({ text: 'cancel-wait' }, 'queue')).status).toBe('accepted')
    const queued = await session.send({ text: 'echo queued-should-drop' }, 'queue')
    expect(queued).toMatchObject({ status: 'queued', mode: 'queue' })
    expect((await session.send({ text: 'steer' }, 'steer')).status).toBe('rejected')
    expect((await session.cancel()).status).toBe('accepted')

    const events: RuntimeEvent[] = []
    while (true) {
      const event = await nextEvent(iterator)
      events.push(event)
      if (event.type === 'turn.ended') break
    }
    expect(events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'canceled' })

    await session.close()
    for await (const event of session.events()) events.push(event)
    expect(events.filter((event) => event.type === 'turn.started')).toHaveLength(1)
    expect(events.some((event) => event.type === 'turn.started' && event.input === 'queued-should-drop')).toBe(false)
    expect(textOf(events)).not.toContain('queued-should-drop')
  }, 20000)

  it('close ends the event stream and rejects later commands', async () => {
    const workspace = tempDir('acp-close-')
    const adapter = new AcpRuntimeAdapter({ profile: fixtureProfile() })
    const session = await adapter.openSession({
      sessionId: 'runtime-close',
      workspace: { path: workspace }
    })
    sessions.push(session)
    const iterator = session.events()[Symbol.asyncIterator]()

    await session.close()
    expect((await iterator.next()).done).toBe(true)
    await expect(session.send({ text: 'after close' }, 'queue')).resolves.toMatchObject({
      status: 'rejected',
      mode: 'queue',
      reason: 'Session is closed'
    })
    await expect(session.interrupt()).resolves.toMatchObject({
      status: 'rejected',
      mode: 'interrupt',
      reason: 'Session is closed'
    })
    await expect(session.cancel()).resolves.toMatchObject({
      status: 'rejected',
      mode: 'cancel',
      reason: 'Session is closed'
    })
    await expect(
      session.respond({ kind: 'approval', approvalId: 'x', decision: 'approved' })
    ).resolves.toMatchObject({
      status: 'rejected',
      mode: 'respond',
      reason: 'Session is closed'
    })
    await expect(session.close()).resolves.toBeUndefined()
  }, 20000)

  it('cleans up when the agent child exits mid-turn', async () => {
    const workspace = tempDir('acp-exit-')
    const spawned: ChildProcess[] = []
    const spawnSpy = vi.fn((...args: Parameters<typeof spawn>) => {
      const child = spawn(...args)
      spawned.push(child)
      return child
    })
    const adapter = new AcpRuntimeAdapter({
      profile: fixtureProfile(),
      spawn: spawnSpy as unknown as typeof spawn
    })
    const session = await adapter.openSession({
      sessionId: 'runtime-exit',
      workspace: { path: workspace }
    })
    sessions.push(session)
    const iterator = session.events()[Symbol.asyncIterator]()
    expect((await session.send({ text: 'cancel-wait' }, 'queue')).status).toBe('accepted')
    const started = await nextEvent(iterator)
    expect(started.type).toBe('turn.started')

    const child = spawned[0]
    expect(child).toBeTruthy()
    child!.kill()

    const events: RuntimeEvent[] = [started]
    while (true) {
      const result = await iterator.next()
      if (result.done) break
      events.push(result.value)
    }
    expect(events.some((event) => event.type === 'error' && event.code === 'process.exit')).toBe(true)
    expect(events.some((event) => event.type === 'turn.ended' && event.outcome === 'failed')).toBe(true)
    await expect(session.send({ text: 'after exit' }, 'queue')).resolves.toMatchObject({
      status: 'rejected',
      reason: 'Session is closed'
    })
    await expect(session.close()).resolves.toBeUndefined()
  }, 20000)
})
