import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Chat } from '../../../shared/chat-types'
import type { Project } from '../../../shared/project-types'
import type { Team } from '../../../shared/team-types'
import type { AgentRole, Bot } from '../../../shared/types'
import { openAppDatabase, type AppDatabase } from '../database'
import { SqliteBotRepository } from './bots'
import { SqliteChatRepository } from './chats'
import { SqliteProjectRepository } from './projects'
import { SqliteRoleRepository } from './roles'
import { SqliteTeamRepository } from './teams'

const dirs: string[] = []
const databases: AppDatabase[] = []

function openDb(): AppDatabase {
  const dir = mkdtempSync(join(tmpdir(), 'domain-repos-'))
  dirs.push(dir)
  const database = openAppDatabase(join(dir, 'app.db'))
  databases.push(database)
  return database
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function bot(id: string, name: string): Bot {
  return {
    id,
    name,
    color: '#f97316',
    createdAt: 100,
    workspace: `/tmp/${id}`,
    model: { providerID: 'open', id: 'small' },
    profile: {
      roleID: 'coder',
      skillIDs: ['web-research'],
      freeModel: { providerID: 'open', id: 'free' },
      description: 'Builds things.',
      persona: 'Direct.',
      steps: 8
    },
    avatar: { kind: 'icon', pack: 'bundle', role: 'coder' },
    avatarBackground: null,
    presetID: 'dev-builder'
  }
}

function role(id: string, builtin: boolean): AgentRole {
  return {
    id,
    name: id,
    summary: 'Summary',
    iconRole: 'coder',
    instructions: 'Instructions',
    toolPolicy: { read: 'allow', edit: 'ask', shell: 'deny' },
    permissionRules: [{ action: 'edit', resource: 'src/**', effect: 'allow' }],
    skillIDs: ['a', 'b'],
    builtin
  }
}

describe('SQLite bot repository', () => {
  it('round-trips bots with canonical JSONB columns and keeps order on update', async () => {
    const database = openDb()
    const repository = new SqliteBotRepository(database.db)
    await repository.save(bot('b1', 'Ada'))
    await repository.save(bot('b2', 'Grace'))

    expect(await repository.list()).toEqual([bot('b1', 'Ada'), bot('b2', 'Grace')])

    const updated: Bot = { ...bot('b1', 'Ada Lovelace'), color: '#22d3ee' }
    await repository.save(updated)
    expect((await repository.list()).map((item) => item.name)).toEqual([
      'Ada Lovelace',
      'Grace'
    ])

    const row = database.db
      .prepare(
        `SELECT typeof(model_json) AS model_kind,
                typeof(profile_json) AS profile_kind,
                typeof(appearance_json) AS appearance_kind,
                json(profile_json) AS profile_json,
                json(appearance_json) AS appearance_json,
                role_id, preset_id
         FROM bots WHERE id = 'b1'`
      )
      .get() as Record<string, unknown>
    expect(row.model_kind).toBe('blob')
    expect(row.profile_kind).toBe('blob')
    expect(row.appearance_kind).toBe('blob')
    expect(row.role_id).toBe('coder')
    expect(row.preset_id).toBe('dev-builder')
    const profile = JSON.parse(row.profile_json as string) as Record<string, unknown>
    expect(profile).not.toHaveProperty('roleID')
    expect(profile.skillIDs).toEqual(['web-research'])
    const appearance = JSON.parse(row.appearance_json as string) as Record<string, unknown>
    expect(appearance.avatarBackground).toBeNull()
  })
})

describe('SQLite role repository', () => {
  it('stores scalar fields as columns and policy/rules/skills as JSONB', async () => {
    const database = openDb()
    const repository = new SqliteRoleRepository(database.db)
    await repository.save(role('r1', true))
    await repository.save(role('r2', false))

    expect(await repository.list()).toEqual([role('r1', true), role('r2', false)])
    await repository.save({ ...role('r1', true), summary: 'Edited' })
    expect((await repository.list()).map((item) => item.summary)).toEqual(['Edited', 'Summary'])
    await repository.remove('r2')
    expect(await repository.list()).toEqual([{ ...role('r1', true), summary: 'Edited' }])

    const row = database.db
      .prepare(
        `SELECT builtin, typeof(tool_policy_json) AS policy_kind,
                typeof(permission_rules_json) AS rules_kind,
                typeof(skill_ids_json) AS skills_kind
         FROM roles WHERE id = 'r1'`
      )
      .get() as Record<string, unknown>
    expect(row.builtin).toBe(1)
    expect(row.policy_kind).toBe('blob')
    expect(row.rules_kind).toBe('blob')
    expect(row.skills_kind).toBe('blob')
  })
})

describe('SQLite team repository', () => {
  it('round-trips teams and keeps member rosters in JSONB', async () => {
    const database = openDb()
    const repository = new SqliteTeamRepository(database.db)
    const team: Team = {
      id: 't1',
      name: 'Launch',
      brief: 'Ship it',
      members: [{ kind: 'agent', id: 'b1', name: 'Ada' }],
      presetID: 'dev',
      createdAt: 1,
      updatedAt: 2
    }
    await repository.save(team)
    await repository.save({ ...team, id: 't2', name: 'Review', members: [] })
    await repository.save({ ...team, brief: 'Ship faster', updatedAt: 3 })

    expect(await repository.list()).toEqual([
      { ...team, brief: 'Ship faster', updatedAt: 3 },
      { ...team, id: 't2', name: 'Review', members: [] }
    ])
    await repository.remove('t1')
    expect((await repository.list()).map((item) => item.id)).toEqual(['t2'])
    const row = database.db
      .prepare("SELECT typeof(members_json) AS kind, json(members_json) AS text FROM teams WHERE id = 't2'")
      .get() as { kind: string; text: string }
    expect(row.kind).toBe('blob')
    expect(JSON.parse(row.text)).toEqual([])
  })
})

describe('SQLite project repository', () => {
  it('round-trips projects with team/agent/participant JSONB documents', async () => {
    const database = openDb()
    const repository = new SqliteProjectRepository(database.db)
    const project: Project = {
      id: 'p1',
      name: 'Site',
      folder: '/tmp/site',
      brief: 'Build the site',
      teams: [{ id: 't1', name: 'Launch' }],
      agents: ['b1'],
      participants: [
        {
          kind: 'agent',
          id: 'b1',
          name: 'Ada',
          handle: 'ada',
          description: 'Builds.',
          spendMode: 'free'
        }
      ],
      createdAt: 10,
      updatedAt: 20
    }
    await repository.save(project)
    const withoutTeams: Project = { ...project, teams: undefined, agents: undefined }
    await repository.save({ ...project, id: 'p2', name: 'Empty', teams: undefined, agents: undefined, participants: [] })
    await repository.save({ ...project, brief: 'Updated', updatedAt: 30 })

    const list = await repository.list()
    expect(list[0]).toEqual({ ...project, brief: 'Updated', updatedAt: 30 })
    expect(list[1]).toMatchObject({ id: 'p2', name: 'Empty' })
    expect(list[1]).not.toHaveProperty('teams')
    expect(list[1]).not.toHaveProperty('agents')
    expect(withoutTeams.folder).toBe('/tmp/site')
    await repository.remove('p1')
    expect((await repository.list()).map((item) => item.id)).toEqual(['p2'])
    const row = database.db
      .prepare(
        `SELECT typeof(teams_json) AS teams_kind, typeof(agents_json) AS agents_kind,
                typeof(participants_json) AS people_kind, folder
         FROM projects WHERE id = 'p2'`
      )
      .get() as Record<string, unknown>
    expect(row.teams_kind).toBe('null')
    expect(row.agents_kind).toBe('null')
    expect(row.people_kind).toBe('blob')
    expect(row.folder).toBe('/tmp/site')
  })
})

describe('SQLite chat repository', () => {
  it('keeps session/bot/project links relational and participants/teams in JSONB', async () => {
    const database = openDb()
    const repository = new SqliteChatRepository(database.db)
    const chat: Chat = {
      id: 'c1',
      name: 'Planning',
      workspace: '/tmp/chat',
      sessionID: 'ses_1',
      botID: 'b1',
      brief: 'Plan the launch',
      teams: [{ id: 't1', name: 'Launch' }],
      projectID: 'p1',
      projectTeamID: 't1',
      projectTeamName: 'Launch',
      customRoster: false,
      participants: [
        { kind: 'agent', id: 'b1', name: 'Ada', handle: 'ada', description: 'Builds.' }
      ],
      createdAt: 1,
      updatedAt: 2
    }
    await repository.save(chat)
    await repository.save({
      ...chat,
      id: 'c2',
      name: 'Plain',
      sessionID: '',
      brief: undefined,
      teams: undefined,
      projectID: undefined,
      projectTeamID: undefined,
      projectTeamName: undefined,
      customRoster: undefined,
      participants: []
    })
    await repository.save({ ...chat, sessionID: 'ses_2', updatedAt: 5 })

    const list = await repository.list()
    expect(list[0]).toEqual({ ...chat, sessionID: 'ses_2', updatedAt: 5 })
    expect(list[1]).toEqual({
      id: 'c2',
      name: 'Plain',
      workspace: '/tmp/chat',
      sessionID: '',
      botID: 'b1',
      participants: [],
      createdAt: 1,
      updatedAt: 2
    })
    await repository.remove('c1')
    expect((await repository.list()).map((item) => item.id)).toEqual(['c2'])
    const row = database.db
      .prepare(
        `SELECT session_id, bot_id, project_id, typeof(participants_json) AS people_kind,
                typeof(teams_json) AS teams_kind
         FROM chats WHERE id = 'c2'`
      )
      .get() as Record<string, unknown>
    expect(row.session_id).toBe('')
    expect(row.bot_id).toBe('b1')
    expect(row.project_id).toBeNull()
    expect(row.people_kind).toBe('blob')
    expect(row.teams_kind).toBe('null')
  })
})
