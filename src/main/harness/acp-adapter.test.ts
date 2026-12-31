import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import type { AcpProfile } from '../../shared/harness/acp'
import type { RuntimeSession } from '../../shared/harness/runtime'
import { AcpRuntimeAdapter } from './acp-adapter'

const FIXTURE = fileURLToPath(new URL('./acp-fixture-server.mjs', import.meta.url))
const dirs: string[] = []
const sessions: Array<{ close(): Promise<void> }> = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

function fixtureProfile(overrides: Partial<AcpProfile> = {}): AcpProfile {
  return {
    id: 'fixture',
    name: 'Fixture ACP',
    command: process.execPath,
    args: [FIXTURE],
    env: {},
    ...overrides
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

async function runTurn(session: RuntimeSession, prompt: string): Promise<RuntimeEvent[]> {
  const iterator = session.events()[Symbol.asyncIterator]()
  const receipt = await session.send({ text: prompt }, 'queue')
  expect(receipt.status).toBe('accepted')
  const events: RuntimeEvent[] = []
  while (true) {
    const event = await nextEvent(iterator)
    events.push(event)
    if (event.type === 'turn.ended') return events
  }
}

afterEach(async () => {
  for (const session of sessions.splice(0)) await session.close().catch(() => undefined)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('AcpRuntimeAdapter fixture integration', () => {
  it('probes, lists models, applies tuning and streams a prompt', async () => {
    const workspace = tempDir('acp-ws-')
    writeFileSync(join(workspace, 'hello.txt'), 'HELLO_ACP\n')
    const state = join(tempDir('acp-state-'), 'state.json')
    const adapter = new AcpRuntimeAdapter({ profile: fixtureProfile({ env: { ACP_FIXTURE_STATE: state } }) })
    expect(adapter.id).toBe('acp:fixture')
    expect(adapter.name).toBe('Fixture ACP')
    await expect(adapter.probe()).resolves.toEqual({ available: true, version: '1.2.3' })
    const capabilities = await adapter.capabilities()
    expect(capabilities).toMatchObject({
      steer: false,
      queue: true,
      approvals: true,
      questions: false,
      resume: true,
      modelSelection: true,
      reasoningEffort: true,
      modes: ['default', 'plan']
    })
    expect(capabilities).toMatchObject({
      configOptions: {
        resume: true,
        modes: true,
        model: true,
        reasoningEffort: true,
        approvals: true,
        queue: true
      }
    })
    const models = await adapter.listModels()
    expect(models.map((model) => model.id)).toEqual(['model-a', 'model-b'])
    expect(models[0]).toMatchObject({
      reasoningEfforts: ['low', 'medium', 'high'],
      isDefault: true
    })

    const session = await adapter.openSession({
      sessionId: 'runtime-1',
      workspace: { path: workspace },
      model: 'model-b',
      reasoningEffort: 'high',
      mode: 'plan'
    })
    sessions.push(session)
    expect(session.id).toBe('runtime-1')
    expect(session.nativeRef).toBeTruthy()
    const persisted = JSON.parse(readFileSync(state, 'utf8')) as {
      sessions: Record<string, { model: string; thought: string; mode: string }>
    }
    expect(Object.values(persisted.sessions)).toContainEqual(
      expect.objectContaining({ model: 'model-b', thought: 'high', mode: 'plan' })
    )

    const events = await runTurn(session, 'hello')
    expect(events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
    expect(textOf(events)).toContain('ECHO:hello')
    expect(events.some((event) => event.type === 'reasoning.delta')).toBe(true)
    expect(events.some((event) => event.type === 'plan.updated')).toBe(true)
    expect(events.some((event) => event.type === 'tool.call')).toBe(true)
    expect(events.some((event) => event.type === 'tool.result')).toBe(true)
    expect(events.some((event) => event.type === 'usage' && event.contextUsed === 120)).toBe(true)
    expect(events.some((event) => event.type === 'diagnostics' && event.code === 'acp.notice')).toBe(true)
  }, 20000)

  it('falls back to conservative capabilities and no models when the command is missing', async () => {
    const missing = join(tempDir('acp-missing-'), 'missing-acp.exe')
    const adapter = new AcpRuntimeAdapter({
      profile: { id: 'missing', name: 'Missing ACP', command: missing, args: [], env: {} }
    })

    await expect(adapter.probe()).resolves.toEqual({
      available: false,
      reason: `ACP profile "Missing ACP" command not found: ${missing}`
    })
    await expect(adapter.capabilities()).resolves.toEqual({
      steer: false,
      queue: true,
      approvals: true,
      questions: false,
      resume: false,
      modelSelection: false,
      reasoningEffort: false,
      fastMode: false,
      modes: [],
      configOptions: {
        modes: false,
        model: false,
        reasoningEffort: false,
        approvals: true,
        queue: true
      },
      compact: false,
      fork: false,
      diff: false,
      streaming: 'token',
      sandbox: 'host'
    })
    await expect(adapter.listModels()).resolves.toEqual([])
  })

  it('rejects openSession without a workspace before launching', async () => {
    const adapter = new AcpRuntimeAdapter({ profile: fixtureProfile() })
    await expect(adapter.openSession({})).rejects.toThrow('ACP session requires a workspace directory')
    await expect(adapter.openSession({ workspace: { path: '   ' } })).rejects.toThrow(
      'ACP session requires a workspace directory'
    )
  })
})
