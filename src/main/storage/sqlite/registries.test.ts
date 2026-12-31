import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ChatParticipant } from '../../../shared/chat-types'
import { BotRegistry } from '../../bots/registry'
import { ChatRegistry } from '../../chats/registry'
import { ChatStore } from '../../chats/store'
import { ProjectRegistry } from '../../projects/registry'
import { RoleRegistry } from '../../roles/registry'
import { TeamRegistry } from '../../teams/registry'
import { openAppDatabase, type AppDatabase } from '../database'
import { SqliteBotRepository } from './bots'
import { SqliteChatRepository } from './chats'
import { SqliteProjectRepository } from './projects'
import { SqliteRoleRepository } from './roles'
import { SqliteTeamRepository } from './teams'

const dirs: string[] = []
const databases: AppDatabase[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sqlite-registries-'))
  dirs.push(dir)
  return dir
}

function openDb(file: string): AppDatabase {
  const database = openAppDatabase(file)
  databases.push(database)
  return database
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function participant(id: string, name: string): ChatParticipant {
  return { kind: 'agent', id, name, handle: name.toLowerCase(), description: 'Builds.' }
}

describe('registries backed by SQLite repositories', () => {
  it('persists every domain across reopen without writing legacy JSON files', async () => {
    const root = tempDir()
    const dbFile = join(root, 'app.db')
    const site = join(root, 'site')
    mkdirSync(site)
    const first = openDb(dbFile)

    const bots = new BotRegistry(
      join(root, 'bots'),
      async () => join(root, 'agents'),
      undefined,
      new SqliteBotRepository(first.db)
    )
    const bot = await bots.create('Ada', undefined, { roleID: 'coder', description: 'Builds.' })
    await bots.update(bot.id, { color: '#22d3ee', avatarBackground: null })

    const roles = new RoleRegistry(join(root, 'roles.json'), new SqliteRoleRepository(first.db))
    const seeded = await roles.list()
    expect(seeded.length).toBeGreaterThan(0)
    expect(await new SqliteRoleRepository(first.db).list()).toHaveLength(seeded.length)
    const custom = await roles.create({ name: 'Custom', summary: 'Mine', iconRole: 'coder' })
    await roles.update(custom.id, { summary: 'Updated' })

    const teams = new TeamRegistry(join(root, 'teams.json'), new SqliteTeamRepository(first.db))
    const team = await teams.create({
      name: 'Launch',
      brief: 'Ship it',
      members: [{ kind: 'agent', id: bot.id, name: bot.name }]
    })
    await teams.update(team.id, { brief: 'Ship faster' })

    const projects = new ProjectRegistry(
      join(root, 'projects.json'),
      new SqliteProjectRepository(first.db)
    )
    const project = await projects.create({ name: 'Site', folder: site, agents: [bot.id] })
    const withTeam = await projects.update(project.id, {
      teams: [{ id: team.id, name: team.name }]
    })
    expect(withTeam.teams).toEqual([{ id: team.id, name: team.name }])
    await projects.setRoster(project.id, [participant(bot.id, bot.name)])

    const chats = new ChatRegistry(
      new ChatStore(join(root, 'chats'), new SqliteChatRepository(first.db))
    )
    const chat = await chats.linkToProject({
      sessionID: 'ses_1',
      name: 'Planning',
      botID: bot.id,
      workspace: site,
      projectID: project.id,
      teamID: team.id,
      teamName: team.name,
      participants: [participant(bot.id, bot.name)]
    })
    await chats.attachSession(chat.id, 'ses_2')
    const renamed = await chats.renameBySession('ses_2', 'Renamed')
    expect(renamed?.name).toBe('Renamed')
    await chats.syncProjectRosters(
      project.id,
      new Map([[team.id, [participant(bot.id, 'Ada Lovelace')]]]),
      []
    )

    first.close()
    const second = openDb(dbFile)
    const storedBots = await new SqliteBotRepository(second.db).list()
    expect(storedBots).toHaveLength(1)
    expect(storedBots[0]).toMatchObject({ name: 'Ada', color: '#22d3ee', avatarBackground: null })
    const storedRoles = await new SqliteRoleRepository(second.db).list()
    expect(storedRoles.find((role) => role.id === custom.id)?.summary).toBe('Updated')
    const storedTeams = await new SqliteTeamRepository(second.db).list()
    expect(storedTeams[0]).toMatchObject({ name: 'Launch', brief: 'Ship faster' })
    const storedProjects = await new SqliteProjectRepository(second.db).list()
    expect(storedProjects[0].participants.map((item) => item.handle)).toEqual(['ada'])
    const storedChats = await new SqliteChatRepository(second.db).list()
    expect(storedChats[0]).toMatchObject({
      sessionID: 'ses_2',
      name: 'Renamed',
      projectID: project.id
    })
    expect(storedChats[0].participants[0].name).toBe('Ada Lovelace')

    for (const legacy of [
      'bots/bots.json',
      'roles.json',
      'teams.json',
      'projects.json',
      'chats/chats.json'
    ]) {
      expect(existsSync(join(root, legacy))).toBe(false)
    }
  })
})
