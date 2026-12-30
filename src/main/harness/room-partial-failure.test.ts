import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RuntimeAdapter, RuntimeCapabilities } from '../../shared/harness/runtime'
import { FakeRuntimeAdapter } from './fake-adapter'
import { createHarnessFoundation, type HarnessFoundation } from './foundation'

const foundations: HarnessFoundation[] = []
const dirs: string[] = []

afterEach(async () => {
  for (const foundation of foundations.splice(0)) {
    await foundation.orchestrator.close()
    foundation.store.close()
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const CAPS: RuntimeCapabilities = {
  steer: false,
  queue: true,
  approvals: false,
  questions: false,
  resume: false,
  modelSelection: false,
  reasoningEffort: false,
  fastMode: false,
  modes: [],
  configOptions: {},
  compact: false,
  fork: false,
  diff: false,
  streaming: 'coarse',
  sandbox: 'host'
}

const brokenAdapter: RuntimeAdapter = {
  id: 'broken',
  probe: async () => ({ available: false, reason: 'offline' }),
  capabilities: async () => CAPS,
  openSession: async () => {
    throw new Error('Runtime offline')
  }
}

describe('partial room message delivery', () => {
  it('returns accepted and failed targets and lets a retry target only the failed handle', async () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'harness-partial-'))
    dirs.push(workspaceRoot)
    const good = new FakeRuntimeAdapter({
      id: 'good',
      scripts: [
        {
          steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'Good result' } }]
        }
      ]
    })
    const foundation = createHarnessFoundation(':memory:', {
      workspaceRoot,
      adapters: [good, brokenAdapter]
    })
    foundations.push(foundation)
    const room = await foundation.orchestrator.createRoom({
      name: 'Partial room',
      profileId: 'content',
      participants: [
        { name: 'Good', handle: 'good', adapterId: 'good' },
        { name: 'Broken', handle: 'broken', adapterId: 'broken' }
      ]
    })

    const first = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@good @broken split work'
    })
    expect(first.taskIds).toHaveLength(1)
    expect(first.messages).toHaveLength(1)
    expect(first.failures).toEqual([{ handle: 'broken', error: 'Runtime offline' }])

    const retry = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@good @broken split work',
      targets: ['broken']
    })
    expect(retry.taskIds).toEqual([])
    expect(retry.failures).toEqual([{ handle: 'broken', error: 'Runtime offline' }])
    const snapshot = foundation.orchestrator.snapshot(room.id)!
    expect(snapshot.tasks.filter((task) => task.to === 'good')).toHaveLength(1)
    expect(snapshot.tasks.filter((task) => task.to === 'broken')).toHaveLength(2)
    expect(
      snapshot.tasks.filter((task) => task.to === 'broken').every((task) => task.status.state === 'failed')
    ).toBe(true)
    expect(foundation.store.inbox.list('broken', { unreadOnly: true })).toEqual([])
  })
})
