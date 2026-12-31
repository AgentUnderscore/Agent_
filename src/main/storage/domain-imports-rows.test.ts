import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openAppDatabase, type AppDatabase } from './database'
import { migrateLegacyDomains } from './domain-storage'
import { A2UI_IMPORT_SOURCE } from './imports/a2ui'
import { BOTS_IMPORT_SOURCE } from './imports/bots'
import { CHATS_IMPORT_SOURCE } from './imports/chats'
import { FORKS_IMPORT_SOURCE } from './imports/forks'
import { PROJECTS_IMPORT_SOURCE } from './imports/projects'
import { ROLES_IMPORT_SOURCE } from './imports/roles'
import { TEAMS_IMPORT_SOURCE } from './imports/teams'
import { hasLegacyImport } from './legacy-imports'

const dirs: string[] = []
const databases: AppDatabase[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'domain-import-rows-'))
  dirs.push(dir)
  return dir
}

function openDb(file: string): AppDatabase {
  const database = openAppDatabase(file)
  databases.push(database)
  return database
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(value), 'utf8')
}

afterEach(() => {
  vi.restoreAllMocks()
  for (const database of databases.splice(0)) database.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('legacy domain import row handling', () => {
  it('preserves rows the old readers tolerated using defaults', async () => {
    const root = tempDir()
    writeJson(join(root, 'bots', 'bots.json'), [
      { id: 'bot-min', name: 'Old', workspace: '/tmp/legacy-bot' }
    ])
    writeJson(join(root, 'roles.json'), [{ id: 'role-min' }])
    writeJson(join(root, 'teams.json'), [{ id: 'team-min' }])
    writeJson(join(root, 'projects.json'), [
      { id: 'proj-min', folder: '/tmp/legacy-project' }
    ])
    writeJson(join(root, 'chats', 'chats.json'), [
      { id: 'chat-min', workspace: '/tmp/legacy-chat' }
    ])
    writeJson(join(root, 'a2ui.json'), { version: 1, surfaces: [], actions: [] })

    const db = openDb(join(root, 'app.db'))
    const domains = migrateLegacyDomains(db.db, root)
    expect(domains.bots).not.toBeNull()
    expect(domains.roles).not.toBeNull()
    expect(domains.teams).not.toBeNull()
    expect(domains.projects).not.toBeNull()
    expect(domains.chats).not.toBeNull()
    expect(domains.a2ui).not.toBeNull()

    expect(await domains.bots!.list()).toEqual([
      {
        id: 'bot-min',
        name: 'Old',
        color: '#f97316',
        createdAt: 0,
        workspace: '/tmp/legacy-bot',
        profile: { roleID: expect.any(String), skillIDs: [] }
      }
    ])
    expect(await domains.roles!.list()).toEqual([
      {
        id: 'role-min',
        name: 'role-min',
        summary: '',
        iconRole: '',
        instructions: '',
        toolPolicy: {},
        skillIDs: [],
        builtin: false
      }
    ])
    expect(await domains.teams!.list()).toEqual([
      { id: 'team-min', name: '', brief: '', members: [], createdAt: 0, updatedAt: 0 }
    ])
    expect(await domains.projects!.list()).toEqual([
      {
        id: 'proj-min',
        name: '',
        folder: '/tmp/legacy-project',
        brief: '',
        participants: [],
        createdAt: 0,
        updatedAt: 0
      }
    ])
    expect(await domains.chats!.list()).toEqual([
      {
        id: 'chat-min',
        name: '',
        workspace: '/tmp/legacy-chat',
        sessionID: '',
        botID: '',
        participants: [],
        createdAt: 0,
        updatedAt: 0
      }
    ])
    expect(hasLegacyImport(db.db, BOTS_IMPORT_SOURCE)).toBe(true)
    expect(hasLegacyImport(db.db, FORKS_IMPORT_SOURCE)).toBe(true)
  })

  it('leaves no marker when a row has no filesystem path', () => {
    const root = tempDir()
    writeJson(join(root, 'bots', 'bots.json'), [{ id: 'bot-no-workspace' }])
    writeJson(join(root, 'projects.json'), [{ id: 'proj-no-folder' }])
    writeJson(join(root, 'chats', 'chats.json'), [
      { id: 'chat-empty-workspace', workspace: '   ' }
    ])
    const db = openDb(join(root, 'app.db'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const domains = migrateLegacyDomains(db.db, root)

    expect(domains.bots).toBeNull()
    expect(domains.projects).toBeNull()
    expect(domains.chats).toBeNull()
    expect(hasLegacyImport(db.db, BOTS_IMPORT_SOURCE)).toBe(false)
    expect(hasLegacyImport(db.db, PROJECTS_IMPORT_SOURCE)).toBe(false)
    expect(hasLegacyImport(db.db, CHATS_IMPORT_SOURCE)).toBe(false)
    expect(warn.mock.calls.some((call) => String(call[0]).includes('workspace'))).toBe(true)
    expect(warn.mock.calls.some((call) => String(call[0]).includes('folder'))).toBe(true)
  })

  it('leaves no marker when a row cannot be imported and retries after repair', async () => {
    const root = tempDir()
    writeJson(join(root, 'bots', 'bots.json'), [{}])
    writeJson(join(root, 'roles.json'), [{}])
    writeJson(
      join(root, 'teams.json'),
      [{ id: 'team-bad', members: [{ kind: 'agent' }] }]
    )
    writeJson(join(root, 'projects.json'), [
      {
        id: 'proj-bad',
        folder: '/tmp/bad-project',
        participants: [{ kind: 'agent', id: 'bot-1', name: 'Bot' }]
      }
    ])
    writeJson(join(root, 'chats', 'chats.json'), [
      {
        id: 'chat-bad',
        workspace: '/tmp/bad-chat',
        participants: [{ kind: 'agent', id: 'bot-1', name: 'Bot' }]
      }
    ])
    writeJson(join(root, 'a2ui.json'), {
      version: 1,
      surfaces: [{ id: 'surface-bad' }],
      actions: []
    })
    const db = openDb(join(root, 'app.db'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const domains = migrateLegacyDomains(db.db, root)

    expect(domains.bots).toBeNull()
    expect(domains.roles).toBeNull()
    expect(domains.teams).toBeNull()
    expect(domains.projects).toBeNull()
    expect(domains.chats).toBeNull()
    expect(domains.a2ui).toBeNull()
    expect(domains.forks).not.toBeNull()
    for (const source of [
      BOTS_IMPORT_SOURCE,
      ROLES_IMPORT_SOURCE,
      TEAMS_IMPORT_SOURCE,
      PROJECTS_IMPORT_SOURCE,
      CHATS_IMPORT_SOURCE,
      A2UI_IMPORT_SOURCE
    ]) {
      expect(hasLegacyImport(db.db, source)).toBe(false)
    }
    expect(hasLegacyImport(db.db, FORKS_IMPORT_SOURCE)).toBe(true)
    expect(warn).toHaveBeenCalled()

    writeJson(join(root, 'bots', 'bots.json'), [
      { id: 'bot-fixed', name: 'Fixed', workspace: '/tmp/fixed-bot' }
    ])
    const retried = migrateLegacyDomains(db.db, root)
    expect(retried.bots).not.toBeNull()
    expect((await retried.bots!.list()).map((bot) => bot.id)).toEqual(['bot-fixed'])
    expect(hasLegacyImport(db.db, BOTS_IMPORT_SOURCE)).toBe(true)
    expect(retried.roles).toBeNull()
    expect(hasLegacyImport(db.db, ROLES_IMPORT_SOURCE)).toBe(false)
  })
})
