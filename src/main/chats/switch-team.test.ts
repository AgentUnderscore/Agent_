import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Project } from '../../shared/project-types'
import type { Team } from '../../shared/team-types'
import type { Bot, ModelRef } from '../../shared/types'
import type { BotRegistry } from '../bots/registry'
import type { OpenCodePort } from '../opencode/port'
import type { ProjectRegistry } from '../projects/registry'
import type { RoleRegistry } from '../roles/registry'
import type { SettingsService } from '../settings'
import type { TeamRegistry } from '../teams/registry'
import { resolveParticipants } from './participants'
import { ChatRegistry } from './registry'
import { ChatStore } from './store'
import { switchTeam, type SwitchTeamDeps } from './switch-team'

const settings = {
  version: 1,
  modules: {},
  showOpenCodeAgents: true,
  disabledAvatarPacks: [],
  defaultAvatarBackground: null,
  defaultSpendMode: 'free' as const
}

const role = {
  id: 'coder',
  name: 'Coder',
  summary: '',
  iconRole: 'coder',
  instructions: 'Write code that reads well.',
  toolPolicy: { read: 'allow' as const },
  skillIDs: [],
  builtin: true
}

const ada: Bot = {
  id: 'bot-1',
  name: 'Ada Lovelace',
  color: '#818cf8',
  createdAt: 0,
  workspace: '/tmp/ada',
  profile: { roleID: 'coder', skillIDs: [] }
}

const grace: Bot = {
  ...ada,
  id: 'bot-2',
  name: 'Grace Hopper',
  workspace: '/tmp/grace'
}

const alan: Bot = {
  ...ada,
  id: 'bot-3',
  name: 'Alan Turing',
  workspace: '/tmp/alan'
}

const BOTS = [ada, grace, alan]

let root: string
let chats: ChatRegistry

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'bot-factory-switch-'))
  chats = new ChatRegistry(new ChatStore(root))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const roles = { get: async () => role } as unknown as RoleRegistry

function fakeBots(list: Bot[] = BOTS): Pick<BotRegistry, 'list'> {
  return { list: async () => list }
}

function fakeSettings(): Pick<SettingsService, 'read'> {
  return { read: async () => settings as unknown as Awaited<ReturnType<SettingsService['read']>> }
}

function fakeTeams(teams: Team[]): TeamRegistry {
  return {
    list: async () => teams,
    get: async (id: string) => teams.find((team) => team.id === id)
  } as unknown as TeamRegistry
}

function fakeProjects(initial: Project): ProjectRegistry {
  let project = initial
  return {
    get: async (id: string) => (id === project.id ? project : undefined),
    list: async () => [project],
    update: async (id: string, patch: Partial<Project>) => {
      if (id !== project.id) throw new Error('Project not found')
      project = {
        ...project,
        ...(patch.teams !== undefined
          ? { teams: patch.teams.length ? patch.teams : undefined }
          : {}),
        updatedAt: Date.now()
      }
      return project
    },
    setRoster: async (id: string, participants: Project['participants']) => {
      if (id !== project.id) throw new Error('Project not found')
      project = { ...project, participants, updatedAt: Date.now() }
      return project
    }
  } as unknown as ProjectRegistry
}

function recordingPort(): {
  port: OpenCodePort
  agents: string[]
  instructions: string[]
  moves: string[]
  failNextMove: (error: Error) => void
} {
  const agents: string[] = []
  const instructions: string[] = []
  const moves: string[] = []
  let failMove: Error | undefined
  const port = {
    moveSession: async (sessionID: string, directory: string) => {
      if (failMove) throw failMove
      moves.push(`${sessionID}:${directory}`)
    },
    setAgent: async (sessionID: string, agent: string) => {
      agents.push(`${sessionID}:${agent}`)
    },
    setInstruction: async (_sessionID: string, key: string, value: string) => {
      instructions.push(`${key}:${value}`)
    }
  } as unknown as OpenCodePort
  return {
    port,
    agents,
    instructions,
    moves,
    failNextMove: (error: Error) => {
      failMove = error
    }
  }
}

async function startChat(input: {
  bot?: Bot
  entries: Parameters<typeof resolveParticipants>[0]
  brief?: string
  teams?: Array<{ id: string; name: string }>
  project?: { id: string; workspace: string; teamID?: string; teamName?: string; teamRefs?: Array<{ id: string; name: string }> }
}): Promise<Awaited<ReturnType<ChatRegistry['create']>>> {
  const resolved = await resolveParticipants(input.entries, settings as never, BOTS, roles)
  const created = await chats.create(
    'Old chat',
    input.bot?.id ?? ada.id,
    resolved,
    input.brief ?? 'Old brief',
    input.teams,
    root,
    input.project
      ? {
          id: input.project.id,
          workspace: input.project.workspace,
          teamID: input.project.teamID,
          teamName: input.project.teamName
        }
      : undefined
  )
  return chats.attachSession(created.id, 'ses_chat')
}

const entry = (bot: Bot): { kind: 'agent'; id: string; name: string } => ({
  kind: 'agent',
  id: bot.id,
  name: bot.name
})

function deps(overrides: Partial<SwitchTeamDeps> & { port: OpenCodePort }): SwitchTeamDeps {
  return {
    bots: fakeBots(),
    chats,
    roles,
    settings: fakeSettings(),
    teams: fakeTeams([]),
    chatParent: async () => root,
    ...overrides
  }
}

describe('switchTeam on a chat', () => {
  it('replaces the roster and brief, keeps the host’s peers and resets the chair', async () => {
    const chosenModel: ModelRef = { providerID: 'openai', id: 'small', variant: 'high' }
    const created = await startChat({
      entries: [
        { ...entry(ada), model: chosenModel },
        { ...entry(alan) }
      ],
      teams: [{ id: 'old-team', name: 'Old crew' }]
    })
    const { port, agents } = recordingPort()
    const dev: Team = {
      id: 'team-dev',
      name: 'Development team',
      brief: 'Builder leads and delegates.',
      members: [
        { kind: 'agent', id: grace.id, name: grace.name },
        { kind: 'agent', id: ada.id, name: ada.name }
      ],
      createdAt: 0,
      updatedAt: 0
    }

    const next = await switchTeam(
      deps({ port, teams: fakeTeams([dev]) }),
      { sessionID: theSession(created), teamID: dev.id }
    )

    expect(next.botID).toBe(grace.id)
    expect(next.brief).toBe('Builder leads and delegates.')
    expect(next.teams).toEqual([{ id: 'team-dev', name: 'Development team' }])
    expect(next.customRoster).toBeFalsy()
    expect(next.participants.map((item) => item.id)).toEqual([grace.id, ada.id])
    expect(next.participants.map((item) => item.handle)).toEqual(['grace-hopper', 'ada-lovelace'])
    expect(next.participants[1].model).toEqual(chosenModel)
    expect(agents).toEqual(['ses_chat:build'])

    const document = await readFile(join(next.workspace, 'AGENTS.md'), 'utf8')
    expect(document).toContain('## Brief\n\nBuilder leads and delegates.')
    expect(document).toContain('@grace-hopper')
    expect(document).not.toContain('@alan-turing')
    expect(existsSync(join(next.workspace, '.opencode', 'agents', 'grace-hopper.md'))).toBe(true)
    expect(existsSync(join(next.workspace, '.opencode', 'agents', 'alan-turing.md'))).toBe(false)
  })

  it('keeps the host and marks the roster custom when the team has no app agent', async () => {
    const created = await startChat({ entries: [entry(ada)] })
    const { port, agents, instructions, moves } = recordingPort()
    const opencode: Team = {
      id: 'team-plan',
      name: 'Plan only',
      brief: 'Plans without an app agent.',
      members: [{ kind: 'opencode', id: 'plan', name: 'Plan' }],
      createdAt: 0,
      updatedAt: 0
    }

    const next = await switchTeam(
      deps({ port, teams: fakeTeams([opencode]) }),
      { sessionID: theSession(created), teamID: opencode.id }
    )

    expect(next.botID).toBe(ada.id)
    expect(next.customRoster).toBe(true)
    expect(next.participants.map((item) => item.handle)).toEqual(['plan', 'ada-lovelace'])
    expect(next.brief).toBe('Plans without an app agent.')
    expect(agents).toEqual(['ses_chat:build'])
    expect(instructions).toEqual([])
    expect(moves).toEqual([])
  })

  it('rejects an unknown team', async () => {
    const created = await startChat({ entries: [entry(ada)] })
    const { port } = recordingPort()
    await expect(
      switchTeam(deps({ port }), { sessionID: theSession(created), teamID: 'missing' })
    ).rejects.toThrow('Team not found')
  })
})

describe('switchTeam on a plain session', () => {
  it('converts the session into a chat running the team', async () => {
    const { port, agents, moves } = recordingPort()
    const team: Team = {
      id: 'team-dev',
      name: 'Development team',
      brief: 'Builder leads.',
      members: [
        { kind: 'agent', id: grace.id, name: grace.name },
        { kind: 'opencode', id: 'plan', name: 'Plan' }
      ],
      createdAt: 0,
      updatedAt: 0
    }

    const chat = await switchTeam(
      deps({ port, teams: fakeTeams([team]) }),
      { sessionID: 'ses_plain', teamID: team.id, botID: ada.id, title: 'Launch' }
    )

    expect(chat.sessionID).toBe('ses_plain')
    expect(chat.name).toBe('Launch')
    expect(chat.botID).toBe(grace.id)
    expect(chat.brief).toBe('Builder leads.')
    expect(chat.teams).toEqual([{ id: 'team-dev', name: 'Development team' }])
    expect(chat.participants.map((item) => item.handle)).toEqual(['grace-hopper', 'plan'])
    expect(moves).toEqual([`ses_plain:${chat.workspace}`])
    expect(agents).toEqual(['ses_plain:build'])
    expect(await chats.list()).toHaveLength(1)
    const document = await readFile(join(chat.workspace, 'AGENTS.md'), 'utf8')
    expect(document).toContain('@grace-hopper')
    expect(document).toContain('@plan')
  })

  it('falls back to the given host when the team has no app agent', async () => {
    const { port } = recordingPort()
    const team: Team = {
      id: 'team-plan',
      name: 'Plan only',
      brief: '',
      members: [{ kind: 'opencode', id: 'plan', name: 'Plan' }],
      createdAt: 0,
      updatedAt: 0
    }

    const chat = await switchTeam(
      deps({ port, teams: fakeTeams([team]) }),
      { sessionID: 'ses_plain', teamID: team.id, botID: ada.id }
    )

    expect(chat.botID).toBe(ada.id)
    expect(chat.participants.map((item) => item.handle)).toEqual(['plan', 'ada-lovelace'])
    expect(await chats.list()).toHaveLength(1)
  })

  it('needs a host when the team has no app agent and the session has no bot', async () => {
    const { port } = recordingPort()
    const team: Team = {
      id: 'team-plan',
      name: 'Plan only',
      brief: '',
      members: [{ kind: 'opencode', id: 'plan', name: 'Plan' }],
      createdAt: 0,
      updatedAt: 0
    }

    await expect(
      switchTeam(deps({ port, teams: fakeTeams([team]) }), {
        sessionID: 'ses_plain',
        teamID: team.id
      })
    ).rejects.toThrow('needed to host')
    expect(await chats.list()).toEqual([])
  })

  it('drops the new chat when the session cannot move', async () => {
    const recording = recordingPort()
    recording.failNextMove(new Error('Session is running'))
    const team: Team = {
      id: 'team-dev',
      name: 'Development team',
      brief: 'Builder leads.',
      members: [{ kind: 'agent', id: grace.id, name: grace.name }],
      createdAt: 0,
      updatedAt: 0
    }

    await expect(
      switchTeam(deps({ port: recording.port, teams: fakeTeams([team]) }), {
        sessionID: 'ses_plain',
        teamID: team.id
      })
    ).rejects.toThrow('Session is running')
    expect(await chats.list()).toEqual([])
  })
})

describe('switchTeam on a project chat', () => {
  async function projectAt(folder: string, teams: Project['teams']): Promise<Project> {
    await mkdir(folder, { recursive: true })
    return {
      id: 'project-1',
      name: 'Site',
      folder,
      brief: 'Ship the site.',
      participants: [],
      teams,
      createdAt: 0,
      updatedAt: 0
    }
  }

  it('switches to an attached team, scopes the roster and updates the instruction', async () => {
    const folder = join(root, 'site')
    const project = await projectAt(folder, [
      { id: 'team-a', name: 'Launch crew' },
      { id: 'team-b', name: 'Review crew' }
    ])
    const created = await startChat({
      bot: grace,
      entries: [entry(grace), entry(ada)],
      project: { id: project.id, workspace: folder, teamID: 'team-b', teamName: 'Review crew' }
    })
    const { port, agents, instructions, moves } = recordingPort()
    const teamA: Team = {
      id: 'team-a',
      name: 'Launch crew',
      brief: 'Ship the page.',
      members: [
        { kind: 'agent', id: ada.id, name: ada.name },
        { kind: 'opencode', id: 'plan', name: 'Plan' }
      ],
      createdAt: 0,
      updatedAt: 0
    }
    const teamB: Team = {
      id: 'team-b',
      name: 'Review crew',
      brief: 'Check accessibility.',
      members: [{ kind: 'agent', id: grace.id, name: grace.name }],
      createdAt: 0,
      updatedAt: 0
    }

    const next = await switchTeam(
      deps({
        port,
        teams: fakeTeams([teamA, teamB]),
        projects: fakeProjects(project)
      }),
      { sessionID: theSession(created), teamID: teamA.id }
    )

    expect(next.projectTeamID).toBe('team-a')
    expect(next.projectTeamName).toBe('Launch crew')
    expect(next.botID).toBe(ada.id)
    expect(next.customRoster).toBeFalsy()
    expect(next.participants.map((item) => item.handle)).toEqual(['ada-lovelace', 'plan'])
    expect(next.brief).toBe('Old brief')
    expect(agents).toEqual(['ses_chat:build'])
    expect(moves).toEqual([])
    expect(instructions).toHaveLength(1)
    expect(instructions[0]).toContain('Active team: Launch crew')
    expect(instructions[0]).toContain('@ada-lovelace')
    expect(instructions[0]).not.toContain('@grace-hopper')
    expect(existsSync(join(folder, '.opencode', 'agents', 'ada-lovelace.md'))).toBe(true)
    expect(existsSync(join(folder, '.opencode', 'agents', 'grace-hopper.md'))).toBe(true)
    const document = await readFile(join(folder, 'AGENTS.md'), 'utf8')
    expect(document).toContain('### Launch crew')
    expect(document).toContain('### Review crew')
  })

  it('attaches an unattached team to the project and switches to it', async () => {
    const folder = join(root, 'unattached')
    const project = await projectAt(folder, [{ id: 'team-a', name: 'Launch crew' }])
    const created = await startChat({
      entries: [entry(ada)],
      project: { id: project.id, workspace: folder, teamID: 'team-a', teamName: 'Launch crew' }
    })
    const { port, instructions } = recordingPort()
    const intruder: Team = {
      id: 'team-x',
      name: 'Elsewhere',
      brief: 'Ship elsewhere.',
      members: [{ kind: 'agent', id: grace.id, name: grace.name }],
      createdAt: 0,
      updatedAt: 0
    }
    const projects = fakeProjects(project)

    const next = await switchTeam(
      deps({ port, teams: fakeTeams([intruder]), projects }),
      { sessionID: theSession(created), teamID: intruder.id }
    )

    expect(next.projectTeamID).toBe('team-x')
    expect(next.projectTeamName).toBe('Elsewhere')
    expect(next.participants.map((item) => item.name)).toEqual(['Grace Hopper'])
    expect(instructions[0]).toContain('Active team: Elsewhere')
    const stored = await projects.get(project.id)
    expect(stored?.teams).toEqual([
      { id: 'team-a', name: 'Launch crew' },
      { id: 'team-x', name: 'Elsewhere' }
    ])
    expect(stored?.participants.map((item) => item.id)).toEqual([grace.id])
    const document = await readFile(join(folder, 'AGENTS.md'), 'utf8')
    expect(document).toContain('### Elsewhere')
    expect(document).toContain('@grace-hopper')
  })

  it('keeps an app agent host and marks custom when the project team has none', async () => {
    const folder = join(root, 'fallback')
    const project: Project = {
      ...(await projectAt(folder, [
        { id: 'team-a', name: 'Launch crew' },
        { id: 'team-b', name: 'Review crew' }
      ])),
      agents: [ada.id],
      participants: [
        {
          kind: 'agent',
          id: ada.id,
          name: ada.name,
          handle: 'ada-lovelace',
          description: 'Writes code.',
          spendMode: 'free'
        }
      ]
    }
    const created = await startChat({
      bot: grace,
      entries: [entry(grace)],
      project: { id: project.id, workspace: folder, teamID: 'team-b', teamName: 'Review crew' }
    })
    const { port, instructions } = recordingPort()
    const teamA: Team = {
      id: 'team-a',
      name: 'Launch crew',
      brief: 'Plan the launch.',
      members: [{ kind: 'opencode', id: 'plan', name: 'Plan' }],
      createdAt: 0,
      updatedAt: 0
    }
    const teamB: Team = {
      id: 'team-b',
      name: 'Review crew',
      brief: 'Check accessibility.',
      members: [{ kind: 'agent', id: grace.id, name: grace.name }],
      createdAt: 0,
      updatedAt: 0
    }

    const next = await switchTeam(
      deps({ port, teams: fakeTeams([teamA, teamB]), projects: fakeProjects(project) }),
      { sessionID: theSession(created), teamID: teamA.id }
    )

    expect(next.customRoster).toBe(true)
    expect(next.botID).toBe(ada.id)
    // The project's own agent hosts the session; the team's OpenCode member stays.
    expect(next.participants.map((item) => item.handle)).toEqual([
      'plan',
      'ada-lovelace',
      'grace-hopper'
    ])
    expect(next.projectTeamName).toBe('Launch crew')
    expect(instructions[0]).toContain('@ada-lovelace')
  })
})

function theSession(chat: { sessionID: string }): string {
  return chat.sessionID
}
