import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { A2UI_CATALOG_ID } from '../../shared/a2ui'
import type { A2uiActionRecord, A2uiSurfaceRecord } from '../../shared/a2ui-channel'
import type { Chat } from '../../shared/chat-types'
import type { SessionFork } from '../../shared/fork-types'
import type { Project } from '../../shared/project-types'
import type { Team } from '../../shared/team-types'
import type { AgentRole, Bot } from '../../shared/types'
import { BotRegistry } from '../bots/registry'
import { RoleRegistry } from '../roles/registry'
import { openAppDatabase, type AppDatabase } from './database'
import { migrateLegacyDomains } from './domain-storage'
import { A2UI_IMPORT_SOURCE } from './imports/a2ui'
import { BOTS_IMPORT_SOURCE } from './imports/bots'
import { CHATS_IMPORT_SOURCE } from './imports/chats'
import { FORKS_IMPORT_SOURCE } from './imports/forks'
import { runLegacyJsonImport } from './imports/legacy-file'
import { PROJECTS_IMPORT_SOURCE } from './imports/projects'
import { ROLES_IMPORT_SOURCE } from './imports/roles'
import { TEAMS_IMPORT_SOURCE } from './imports/teams'
import { hasLegacyImport } from './legacy-imports'

const dirs: string[] = []
const databases: AppDatabase[] = []
const SOURCES = [
  BOTS_IMPORT_SOURCE,
  ROLES_IMPORT_SOURCE,
  TEAMS_IMPORT_SOURCE,
  PROJECTS_IMPORT_SOURCE,
  CHATS_IMPORT_SOURCE,
  FORKS_IMPORT_SOURCE,
  A2UI_IMPORT_SOURCE
]

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'domain-imports-'))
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

function fixtures(): {
  bot: Bot
  role: AgentRole
  team: Team
  project: Project
  chat: Chat
  fork: SessionFork
  surface: A2uiSurfaceRecord
  action: A2uiActionRecord
} {
  const bot: Bot = {
    id: 'bot-1',
    name: 'Ada',
    color: '#f97316',
    createdAt: 100,
    workspace: '/tmp/ada',
    model: { providerID: 'open', id: 'small' },
    profile: {
      roleID: 'coder',
      skillIDs: ['web-research'],
      freeModel: { providerID: 'open', id: 'free' },
      description: 'Builds.',
      steps: 4
    },
    avatar: { kind: 'icon', pack: 'bundle', role: 'coder' },
    avatarBackground: null,
    presetID: 'dev-builder'
  }
  const role: AgentRole = {
    id: 'reviewer',
    name: 'Reviewer',
    summary: 'Reviews changes.',
    iconRole: 'detective',
    instructions: 'Review carefully.',
    toolPolicy: { read: 'allow', edit: 'ask' },
    permissionRules: [{ action: 'edit', resource: '**', effect: 'deny' }],
    skillIDs: [],
    builtin: true
  }
  const team: Team = {
    id: 'team-1',
    name: 'Launch',
    brief: 'Ship it',
    members: [{ kind: 'agent', id: bot.id, name: bot.name }],
    createdAt: 10,
    updatedAt: 11
  }
  const project: Project = {
    id: 'project-1',
    name: 'Site',
    folder: '/tmp/site',
    brief: 'Build the site',
    teams: [{ id: team.id, name: team.name }],
    agents: [bot.id],
    participants: [
      { kind: 'agent', id: bot.id, name: bot.name, handle: 'ada', description: 'Builds.' }
    ],
    createdAt: 20,
    updatedAt: 21
  }
  const chat: Chat = {
    id: 'chat-1',
    name: 'Planning',
    workspace: '/tmp/chat',
    sessionID: 'ses_1',
    botID: bot.id,
    brief: 'Plan',
    teams: [{ id: team.id, name: team.name }],
    projectID: project.id,
    customRoster: false,
    participants: project.participants,
    createdAt: 30,
    updatedAt: 31
  }
  const fork: SessionFork = {
    forkID: 'ses_fork_1',
    sourceID: 'ses_source_1',
    mode: 'briefing',
    createdAt: 40
  }
  const surface: A2uiSurfaceRecord = {
    id: 'a2s_1',
    sessionID: 'ses_1',
    title: 'Demo',
    messages: [{ version: '1.0', createSurface: { surfaceId: 'demo', catalogId: A2UI_CATALOG_ID } }],
    surfaceIds: ['demo'],
    componentCount: 1,
    createdAt: 50
  }
  const action: A2uiActionRecord = {
    id: 'a2a_1',
    sessionID: 'ses_1',
    surfaceId: 'demo',
    action: 'answer',
    context: { choice: 'focused' },
    status: 'pending',
    promptText: 'prompt',
    messageID: 'msg_1',
    createdAt: 51,
    updatedAt: 52
  }
  return { bot, role, team, project, chat, fork, surface, action }
}

describe('legacy domain JSON imports', () => {
  it('imports every domain from its documented path and leaves source files on disk', async () => {
    const root = tempDir()
    const data = fixtures()
    const files = {
      bots: join(root, 'bots', 'bots.json'),
      roles: join(root, 'roles.json'),
      teams: join(root, 'teams.json'),
      projects: join(root, 'projects.json'),
      chats: join(root, 'chats', 'chats.json'),
      forks: join(root, 'session-forks.json'),
      a2ui: join(root, 'a2ui.json')
    }
    writeJson(files.bots, [data.bot])
    writeJson(files.roles, [data.role])
    writeJson(files.teams, [data.team])
    writeJson(files.projects, [data.project])
    writeJson(files.chats, [data.chat])
    writeJson(files.forks, {
      version: 1,
      forks: [data.fork, { forkID: 'broken', sourceID: 'x', mode: 'nope', createdAt: 1 }]
    })
    writeJson(files.a2ui, { version: 1, surfaces: [data.surface], actions: [data.action] })

    const db = openDb(join(root, 'app.db'))
    const domains = migrateLegacyDomains(db.db, root, () => 777)

    expect(domains.bots).not.toBeNull()
    expect(domains.roles).not.toBeNull()
    expect(domains.teams).not.toBeNull()
    expect(domains.projects).not.toBeNull()
    expect(domains.chats).not.toBeNull()
    expect(domains.forks).not.toBeNull()
    expect(domains.a2ui).not.toBeNull()
    expect(await domains.bots!.list()).toEqual([data.bot])
    expect(await domains.roles!.list()).toEqual([data.role])
    expect(await domains.teams!.list()).toEqual([data.team])
    expect(await domains.projects!.list()).toEqual([data.project])
    expect(await domains.chats!.list()).toEqual([data.chat])
    expect(await domains.forks!.list()).toEqual([data.fork])
    expect(await domains.a2ui!.load()).toEqual({
      surfaces: [data.surface],
      actions: [data.action]
    })

    const markers = db.db
      .prepare('SELECT source, imported_at FROM legacy_imports ORDER BY source')
      .all() as unknown as Array<{ source: string; imported_at: number }>
    expect(markers.map((marker) => marker.source).sort()).toEqual([...SOURCES].sort())
    expect(markers.every((marker) => marker.imported_at === 777)).toBe(true)
    for (const file of Object.values(files)) expect(existsSync(file)).toBe(true)
  })

  it('is idempotent across restart and ignores later edits to legacy files', async () => {
    const root = tempDir()
    const data = fixtures()
    const dbFile = join(root, 'app.db')
    const botsFile = join(root, 'bots', 'bots.json')
    const forksFile = join(root, 'session-forks.json')
    writeJson(botsFile, [data.bot])
    writeJson(forksFile, { version: 1, forks: [data.fork] })

    const first = openDb(dbFile)
    const domains = migrateLegacyDomains(first.db, root, () => 111)
    expect(await domains.bots!.list()).toHaveLength(1)
    const storedForks = await domains.forks!.list()
    first.close()

    writeJson(botsFile, [{ ...data.bot, id: 'bot-2', name: 'Grace' }])
    writeJson(forksFile, {
      version: 1,
      forks: [...storedForks, { ...data.fork, forkID: 'ses_fork_2' }]
    })
    const second = openDb(dbFile)
    const again = migrateLegacyDomains(second.db, root, () => 999)
    expect(await again.bots!.list()).toEqual([data.bot])
    expect(await again.forks!.list()).toEqual([data.fork])
    expect(
      (
        second.db
          .prepare('SELECT imported_at FROM legacy_imports WHERE source = ?')
          .get(BOTS_IMPORT_SOURCE) as { imported_at: number }
      ).imported_at
    ).toBe(111)
  })

  it('marks absent files imported with zero rows and the role registry seeds defaults', async () => {
    const root = tempDir()
    const db = openDb(join(root, 'app.db'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const domains = migrateLegacyDomains(db.db, root)

    for (const key of ['bots', 'roles', 'teams', 'projects', 'chats', 'forks'] as const) {
      expect(domains[key]).not.toBeNull()
      expect(await domains[key]!.list()).toEqual([])
    }
    expect(await domains.a2ui!.load()).toEqual({ surfaces: [], actions: [] })
    for (const source of SOURCES) expect(hasLegacyImport(db.db, source)).toBe(true)
    expect(warn).not.toHaveBeenCalled()

    const roles = new RoleRegistry(join(root, 'roles.json'), domains.roles!)
    const listed = await roles.list()
    expect(listed.length).toBeGreaterThan(0)
    expect(await domains.roles!.list()).toHaveLength(listed.length)
  })

  it('marks malformed files imported with zero rows and logs a warning', async () => {
    const root = tempDir()
    const paths = [
      join(root, 'bots', 'bots.json'),
      join(root, 'roles.json'),
      join(root, 'teams.json'),
      join(root, 'projects.json'),
      join(root, 'chats', 'chats.json'),
      join(root, 'session-forks.json'),
      join(root, 'a2ui.json')
    ]
    for (const file of paths) {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, '{broken', 'utf8')
    }
    const db = openDb(join(root, 'app.db'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const domains = migrateLegacyDomains(db.db, root)

    for (const key of ['bots', 'roles', 'teams', 'projects', 'chats', 'forks'] as const) {
      expect(await domains[key]!.list()).toEqual([])
    }
    expect(await domains.a2ui!.load()).toEqual({ surfaces: [], actions: [] })
    for (const source of SOURCES) expect(hasLegacyImport(db.db, source)).toBe(true)
    expect(warn.mock.calls.some((call) => String(call[0]).includes('bots import'))).toBe(true)
    expect(warn.mock.calls.length).toBe(7)
  })

  it('treats a wrong top-level shape as malformed and marks zero rows', async () => {
    const root = tempDir()
    writeJson(join(root, 'bots', 'bots.json'), { not: 'an array' })
    writeJson(join(root, 'session-forks.json'), [])
    writeJson(join(root, 'a2ui.json'), { surfaces: 'bad', actions: [] })
    const db = openDb(join(root, 'app.db'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const domains = migrateLegacyDomains(db.db, root)

    expect(await domains.bots!.list()).toEqual([])
    expect(await domains.forks!.list()).toEqual([])
    expect(await domains.a2ui!.load()).toEqual({ surfaces: [], actions: [] })
    expect(hasLegacyImport(db.db, BOTS_IMPORT_SOURCE)).toBe(true)
    expect(hasLegacyImport(db.db, FORKS_IMPORT_SOURCE)).toBe(true)
    expect(hasLegacyImport(db.db, A2UI_IMPORT_SOURCE)).toBe(true)
    expect(warn.mock.calls.length).toBeGreaterThanOrEqual(3)
  })

  it('retries non-parse I/O errors without a marker and keeps legacy JSON authoritative', async () => {
    const root = tempDir()
    const botsFile = join(root, 'bots', 'bots.json')
    mkdirSync(botsFile, { recursive: true })
    const dbFile = join(root, 'app.db')
    const db = openDb(dbFile)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const domains = migrateLegacyDomains(db.db, root)

    expect(domains.bots).toBeNull()
    expect(hasLegacyImport(db.db, BOTS_IMPORT_SOURCE)).toBe(false)
    expect(hasLegacyImport(db.db, ROLES_IMPORT_SOURCE)).toBe(true)
    expect(warn.mock.calls.some((call) => String(call[0]).includes('bots import'))).toBe(true)

    rmSync(botsFile, { recursive: true, force: true })
    const legacy = new BotRegistry(join(root, 'bots'), async () => join(root, 'agents'))
    const legacyBot = await legacy.create('Legacy', undefined, { roleID: 'coder' })
    expect(existsSync(botsFile)).toBe(true)

    const retried = migrateLegacyDomains(db.db, root)
    expect(retried.bots).not.toBeNull()
    expect(hasLegacyImport(db.db, BOTS_IMPORT_SOURCE)).toBe(true)
    const imported = await retried.bots!.list()
    expect(imported).toHaveLength(1)
    expect(imported[0]).toMatchObject({ id: legacyBot.id, name: 'Legacy' })
  })

  it('reads only the documented paths and ignores data placed elsewhere', async () => {
    const root = tempDir()
    const data = fixtures()
    writeJson(join(root, 'bots.json'), [data.bot])
    writeJson(join(root, 'teams', 'teams.json'), [data.team])
    const db = openDb(join(root, 'app.db'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const domains = migrateLegacyDomains(db.db, root)

    expect(await domains.bots!.list()).toEqual([])
    expect(await domains.teams!.list()).toEqual([])
    expect(hasLegacyImport(db.db, BOTS_IMPORT_SOURCE)).toBe(true)
    expect(hasLegacyImport(db.db, TEAMS_IMPORT_SOURCE)).toBe(true)
  })

  it('leaves no marker and retries after a write error', () => {
    const root = tempDir()
    const file = join(root, 'data.json')
    writeJson(file, [])
    const db = openDb(join(root, 'app.db'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const failing = runLegacyJsonImport({
      db: db.db,
      source: 'json:test',
      file,
      label: 'test import',
      parse: () => [1, 2],
      write: () => {
        throw new Error('disk full')
      }
    })
    expect(failing).toEqual({ authoritative: false, outcome: 'write-error', rows: 0 })
    expect(hasLegacyImport(db.db, 'json:test')).toBe(false)
    expect(warn).toHaveBeenCalled()

    const rows: number[] = []
    const retried = runLegacyJsonImport({
      db: db.db,
      source: 'json:test',
      file,
      label: 'test import',
      parse: () => [1, 2],
      write: (value) => {
        rows.push(...value)
      }
    })
    expect(retried).toEqual({ authoritative: true, outcome: 'imported', rows: 2 })
    expect(rows).toEqual([1, 2])
    expect(hasLegacyImport(db.db, 'json:test')).toBe(true)
  })
})
