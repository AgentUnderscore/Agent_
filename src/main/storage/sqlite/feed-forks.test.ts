import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { A2UI_CATALOG_ID } from '../../../shared/a2ui'
import type { A2uiActionRecord, A2uiSurfaceRecord } from '../../../shared/a2ui-channel'
import type { SessionFork } from '../../../shared/fork-types'
import { A2uiService } from '../../a2ui/service'
import { SessionForkStore } from '../../sessions/forks'
import { openAppDatabase, type AppDatabase } from '../database'
import type { A2uiFeedRepository } from '../domain-ports'
import { SqliteA2uiFeedRepository } from './a2ui'
import { SqliteForkRepository } from './forks'

const dirs: string[] = []
const databases: AppDatabase[] = []

function openDb(): AppDatabase {
  const dir = mkdtempSync(join(tmpdir(), 'feed-forks-'))
  dirs.push(dir)
  const database = openAppDatabase(join(dir, 'app.db'))
  databases.push(database)
  return database
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function link(patch: Partial<SessionFork> = {}): SessionFork {
  return {
    forkID: 'ses_fork_1',
    sourceID: 'ses_source_1',
    mode: 'history',
    createdAt: 1_700_000_000_000,
    ...patch
  }
}

function renderInput(): { title: string; messages: Record<string, unknown>[] } {
  return {
    title: 'Demo',
    messages: [
      { version: '1.0', createSurface: { surfaceId: 'demo', catalogId: A2UI_CATALOG_ID } },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'demo',
          components: [{ id: 'root', component: 'Text', text: 'Hello' }]
        }
      }
    ]
  }
}

describe('SQLite fork repository', () => {
  it('records, replaces and forgets links in order through relational columns', async () => {
    const database = openDb()
    const repository = new SqliteForkRepository(database.db)
    const store = new SessionForkStore('unused.json', repository)

    await store.record(link())
    await store.record(link({ forkID: 'ses_fork_2', sourceID: 'ses_source_2', mode: 'briefing' }))
    await store.record(link({ mode: 'briefing', createdAt: 5 }))

    expect(await store.list()).toEqual([
      link({ forkID: 'ses_fork_2', sourceID: 'ses_source_2', mode: 'briefing' }),
      link({ mode: 'briefing', createdAt: 5 })
    ])
    expect(await store.forSource('ses_source_2')).toEqual([
      link({ forkID: 'ses_fork_2', sourceID: 'ses_source_2', mode: 'briefing' })
    ])
    expect(await store.sourceOf('ses_fork_1')).toBe('ses_source_1')
    expect(await store.sourceOf('missing')).toBeNull()

    await store.forget('ses_fork_1')
    expect(await store.list()).toEqual([
      link({ forkID: 'ses_fork_2', sourceID: 'ses_source_2', mode: 'briefing' })
    ])
    expect(
      database.db.prepare('SELECT fork_id, source_id, mode, created_at FROM session_forks').get()
    ).toEqual({
      fork_id: 'ses_fork_2',
      source_id: 'ses_source_2',
      mode: 'briefing',
      created_at: 1_700_000_000_000
    })
  })

  it('preserves duplicate legacy fork rows in recorded order on import', async () => {
    const database = openDb()
    const repository = new SqliteForkRepository(database.db)
    const duplicates = [link(), link({ mode: 'briefing', createdAt: 5 })]
    repository.importRows(duplicates)
    expect(await repository.list()).toEqual(duplicates)
  })
})

describe('SQLite A2UI feed repository', () => {
  it('round-trips surfaces and actions with optional fields and JSONB payloads', async () => {
    const database = openDb()
    const repository = new SqliteA2uiFeedRepository(database.db)
    const surfaces: A2uiSurfaceRecord[] = [
      {
        id: 'a2s_1',
        sessionID: 'ses_1',
        title: 'Demo',
        messages: [{ version: '1.0' }],
        surfaceIds: ['demo'],
        componentCount: 2,
        createdAt: 10
      },
      {
        id: 'a2s_2',
        sessionID: 'ses_2',
        messages: [],
        surfaceIds: [],
        componentCount: 0,
        createdAt: 11
      }
    ]
    const actions: A2uiActionRecord[] = [
      {
        id: 'a2a_1',
        sessionID: 'ses_1',
        surfaceId: 'demo',
        action: 'answer',
        context: { choice: 'focused' },
        sourceComponentId: 'choice',
        timestamp: '2026-01-01T00:00:00Z',
        userMessage: 'Pick focused',
        status: 'failed',
        error: 'offline',
        promptText: 'prompt',
        messageID: 'msg_1',
        createdAt: 12,
        updatedAt: 13
      }
    ]
    await repository.save({ surfaces, actions })
    expect(await repository.load()).toEqual({ surfaces, actions })

    const withoutError = { ...actions[0] }
    delete withoutError.error
    const inserted: A2uiActionRecord = { ...withoutError, id: 'a2a_2', status: 'sent' }
    await repository.save({ surfaces: [surfaces[0]], actions: [actions[0], inserted] })
    expect(await repository.load()).toEqual({
      surfaces: [surfaces[0]],
      actions: [actions[0], inserted]
    })
    const row = database.db
      .prepare(
        `SELECT session_id, status, error, typeof(messages_json) AS messages_kind,
                typeof(surface_ids_json) AS ids_kind
         FROM a2ui_surfaces JOIN a2ui_actions USING (session_id)
         WHERE a2ui_surfaces.id = 'a2s_1' AND a2ui_actions.id = 'a2a_2'`
      )
      .get() as Record<string, unknown>
    expect(row.session_id).toBe('ses_1')
    expect(row.status).toBe('sent')
    expect(row.error).toBeNull()
    expect(row.messages_kind).toBe('blob')
    expect(row.ids_kind).toBe('blob')
    const contextRow = database.db
      .prepare(
        `SELECT typeof(context_json) AS kind, json(context_json) AS text
         FROM a2ui_actions WHERE id = 'a2a_1'`
      )
      .get() as { kind: string; text: string }
    expect(contextRow.kind).toBe('blob')
    expect(JSON.parse(contextRow.text)).toEqual({ choice: 'focused' })
  })

  it('persists surfaces and actions through A2uiService and reloads them', async () => {
    const database = openDb()
    const repository = new SqliteA2uiFeedRepository(database.db)
    const service = new A2uiService(
      'unused.json',
      async () => {},
      () => 1000,
      () => 'fixed',
      repository
    )
    const surface = await service.recordSurface('ses_1', renderInput())
    const action = await service.submitAction({
      id: 'a2a_fixed',
      sessionID: 'ses_1',
      surfaceId: 'demo',
      action: 'answer',
      context: { choice: 'focused' }
    })
    expect(action.status).toBe('sent')

    const reloaded = new A2uiService('unused.json', async () => {}, undefined, undefined, repository)
    expect(await reloaded.listSurfaces('ses_1')).toEqual([surface])
    expect(await reloaded.listActions('ses_1')).toEqual([action])
    await reloaded.forgetSession('ses_1')
    expect(await repository.load()).toEqual({ surfaces: [], actions: [] })
  })

  it('retries loading after a repository load failure', async () => {
    const database = openDb()
    const healthy = new SqliteA2uiFeedRepository(database.db)
    let attempts = 0
    const flaky: A2uiFeedRepository = {
      async load() {
        attempts += 1
        if (attempts === 1) throw new Error('db busy')
        return healthy.load()
      },
      save: (feed) => healthy.save(feed)
    }
    const service = new A2uiService('unused.json', async () => {}, undefined, undefined, flaky)
    await expect(service.listSurfaces('ses_1')).rejects.toThrow('db busy')
    expect(await service.listSurfaces('ses_1')).toEqual([])
    expect(attempts).toBe(2)
  })
})
