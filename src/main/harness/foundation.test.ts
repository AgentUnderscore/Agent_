import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { OpenCodePort } from '../opencode/port'
import { openAppDatabase } from '../storage/database'
import { createHarnessFoundation } from './foundation'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('createHarnessFoundation', () => {
  it('wires the store, fake adapter registry and delegation graph', () => {
    const foundation = createHarnessFoundation(':memory:')

    expect(foundation.registry.has('fake')).toBe(true)
    expect(foundation.registry.has('codex')).toBe(true)
    expect(foundation.registry.list().map((adapter) => adapter.id)).toEqual([
      'fake',
      'codex',
      'claude'
    ])
    expect(foundation.store.listSessions()).toEqual([])
    expect(foundation.tasks.listTasks()).toEqual([])
    expect(foundation.orchestrator.listRooms()).toEqual([])
    expect(foundation.orchestrator.snapshot('missing')).toBeNull()

    const task = foundation.tasks.createTask({
      contextId: 'room-1',
      from: 'user',
      to: 'fake',
      instruction: 'smoke'
    })
    expect(foundation.tasks.getTask(task.id)?.status.state).toBe('submitted')
    foundation.close()
  })

  it('wires rooms and the OpenCode adapter when a port is supplied', async () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'harness-foundation-'))
    dirs.push(workspaceRoot)
    const foundation = createHarnessFoundation(':memory:', {
      workspaceRoot,
      port: {} as OpenCodePort
    })
    expect(foundation.registry.has('opencode')).toBe(true)
    const room = await foundation.orchestrator.createRoom({
      name: 'Foundation room',
      profileId: 'content',
      participants: [{ name: 'Builder', adapterId: 'opencode' }]
    })
    expect(room.policy.profileId).toBe('content')
    expect(foundation.orchestrator.snapshot(room.id)?.participants[0]?.handle).toBe('builder')
    await foundation.orchestrator.close()
    foundation.close()
  })

  it('does not close a shared app database when the foundation closes', () => {
    const database = openAppDatabase(':memory:')
    const foundation = createHarnessFoundation(':memory:', { database })
    expect(foundation.store.listSessions()).toEqual([])
    foundation.close()
    expect(database.db.prepare('SELECT 1 AS ok').get()).toEqual({ ok: 1 })
    database.close()
  })
})
