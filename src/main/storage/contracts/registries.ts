import { expect } from 'vitest'
import type { A2uiActionRecord, A2uiSurfaceRecord } from '../../../shared/a2ui-channel'
import type { Chat } from '../../../shared/chat-types'
import type { SessionFork } from '../../../shared/fork-types'
import type { Project } from '../../../shared/project-types'
import type { Team } from '../../../shared/team-types'
import type { AgentRole, Bot } from '../../../shared/types'
import type { StorageContractCase } from './context'

function sampleBot(id: string, name: string, rich = false): Bot {
  return {
    id,
    name,
    color: rich ? '#0ea5e9' : '#f97316',
    createdAt: rich ? 20 : 10,
    workspace: `/contract/${id}`,
    ...(rich
      ? {
          model: { providerID: 'contract', id: 'mini' },
          presetID: 'contract-preset',
          avatar: { kind: 'icon' as const, pack: 'bundle', role: 'coder' },
          avatarBackground: '#111111'
        }
      : {}),
    profile: {
      roleID: 'coder',
      skillIDs: rich ? ['contract-skill'] : [],
      ...(rich ? { description: 'Contract agent', steps: 4 } : {})
    }
  }
}

function sampleRole(id: string, builtin: boolean): AgentRole {
  return {
    id,
    name: `Role ${id}`,
    summary: 'Contract summary',
    iconRole: 'coder',
    instructions: 'Contract instructions',
    toolPolicy: { read: 'allow', shell: 'ask' },
    ...(builtin
      ? {}
      : { permissionRules: [{ action: 'edit', resource: 'src/**', effect: 'allow' }] }),
    skillIDs: ['one', 'two'],
    builtin
  }
}

function sampleTeam(id: string, name: string): Team {
  return {
    id,
    name,
    brief: 'Contract team',
    members: [{ kind: 'agent', id: 'b1', name: 'Ada' }],
    presetID: 'contract-team',
    createdAt: 100,
    updatedAt: 200
  }
}

function sampleProject(id: string): Project {
  return {
    id,
    name: `Project ${id}`,
    folder: `/contract/${id}`,
    brief: 'Contract project',
    teams: [{ id: 't1', name: 'Team one' }],
    agents: ['b1'],
    participants: [
      {
        kind: 'agent',
        id: 'b1',
        name: 'Ada',
        handle: 'ada',
        description: 'Contract participant',
        spendMode: 'free'
      }
    ],
    createdAt: 300,
    updatedAt: 400
  }
}

function sampleChat(id: string, sessionID: string): Chat {
  return {
    id,
    name: `Chat ${id}`,
    workspace: `/contract/${id}`,
    sessionID,
    botID: 'b1',
    brief: 'Contract chat',
    teams: [{ id: 't1', name: 'Team one' }],
    projectID: 'p1',
    projectTeamID: 't1',
    projectTeamName: 'Team one',
    customRoster: false,
    participants: [{ kind: 'agent', id: 'b1', name: 'Ada', handle: 'ada', description: 'Builds.' }],
    createdAt: 500,
    updatedAt: 600
  }
}

function sampleFork(patch: Partial<SessionFork> = {}): SessionFork {
  return {
    forkID: 'fork-one',
    sourceID: 'source-one',
    mode: 'history',
    createdAt: 700,
    ...patch
  }
}

function sampleFeed(): { surfaces: A2uiSurfaceRecord[]; actions: A2uiActionRecord[] } {
  return {
    surfaces: [
      {
        id: 'surface-one',
        sessionID: 'ses-one',
        title: 'Contract surface',
        messages: [{ version: '1.0', note: 'surface' }],
        surfaceIds: ['root'],
        componentCount: 3,
        createdAt: 800
      },
      {
        id: 'surface-two',
        sessionID: 'ses-two',
        messages: [],
        surfaceIds: [],
        componentCount: 0,
        createdAt: 810
      }
    ],
    actions: [
      {
        id: 'action-one',
        sessionID: 'ses-one',
        surfaceId: 'root',
        action: 'choose',
        context: { option: 'alpha' },
        sourceComponentId: 'picker',
        timestamp: '2026-01-01T00:00:00.000Z',
        userMessage: 'Alpha',
        status: 'sent',
        promptText: 'Choose alpha',
        messageID: 'message-one',
        createdAt: 820,
        updatedAt: 830
      }
    ]
  }
}

/**
 * When to use: every storage adapter that implements the domain registry ports
 * runs the same ordered save/update/remove and JSON document round-trip checks.
 */
export const REGISTRY_CONTRACT_CASES: StorageContractCase[] = [
  {
    name: 'bots keep insertion order on update and round-trip optional JSON fields',
    async run({ bots }) {
      await bots.save(sampleBot('bot-one', 'Ada'))
      await bots.save(sampleBot('bot-two', 'Grace', true))
      expect(await bots.list()).toEqual([
        sampleBot('bot-one', 'Ada'),
        sampleBot('bot-two', 'Grace', true)
      ])
      await bots.save({ ...sampleBot('bot-one', 'Ada Lovelace'), color: '#22c55e' })
      expect(await bots.list()).toEqual([
        { ...sampleBot('bot-one', 'Ada Lovelace'), color: '#22c55e' },
        sampleBot('bot-two', 'Grace', true)
      ])
    }
  },
  {
    name: 'roles store policies and rules, update in place and remove by id',
    async run({ roles }) {
      await roles.save(sampleRole('role-one', true))
      await roles.save(sampleRole('role-two', false))
      expect(await roles.list()).toEqual([
        sampleRole('role-one', true),
        sampleRole('role-two', false)
      ])
      await roles.save({ ...sampleRole('role-one', true), summary: 'Edited' })
      expect((await roles.list()).map((item) => item.summary)).toEqual([
        'Edited',
        'Contract summary'
      ])
      await roles.remove('role-two')
      await roles.remove('missing-role')
      expect(await roles.list()).toEqual([{ ...sampleRole('role-one', true), summary: 'Edited' }])
    }
  },
  {
    name: 'teams keep member rosters and update order without moving rows',
    async run({ teams }) {
      await teams.save(sampleTeam('team-one', 'Launch'))
      await teams.save({ ...sampleTeam('team-two', 'Review'), members: [] })
      await teams.save({ ...sampleTeam('team-one', 'Launch'), brief: 'Edited', updatedAt: 900 })
      expect(await teams.list()).toEqual([
        { ...sampleTeam('team-one', 'Launch'), brief: 'Edited', updatedAt: 900 },
        { ...sampleTeam('team-two', 'Review'), members: [] }
      ])
      await teams.remove('team-one')
      expect((await teams.list()).map((item) => item.id)).toEqual(['team-two'])
    }
  },
  {
    name: 'projects preserve omitted optional documents and participant rosters',
    async run({ projects }) {
      await projects.save(sampleProject('project-one'))
      await projects.save({
        ...sampleProject('project-two'),
        teams: undefined,
        agents: undefined,
        participants: []
      })
      const listed = await projects.list()
      expect(listed[0]).toEqual(sampleProject('project-one'))
      expect(listed[1]).toMatchObject({ id: 'project-two', participants: [] })
      expect(listed[1]).not.toHaveProperty('teams')
      expect(listed[1]).not.toHaveProperty('agents')
      await projects.remove('project-one')
      expect((await projects.list()).map((item) => item.id)).toEqual(['project-two'])
    }
  },
  {
    name: 'chats keep relational links and JSON team/participant documents',
    async run({ chats }) {
      await chats.save(sampleChat('chat-one', 'session-one'))
      await chats.save({
        ...sampleChat('chat-two', ''),
        brief: undefined,
        teams: undefined,
        projectID: undefined,
        projectTeamID: undefined,
        projectTeamName: undefined,
        customRoster: undefined,
        participants: []
      })
      await chats.save({
        ...sampleChat('chat-one', 'session-one'),
        sessionID: 'session-two',
        updatedAt: 650
      })
      const listed = await chats.list()
      expect(listed[0]).toEqual({
        ...sampleChat('chat-one', 'session-one'),
        sessionID: 'session-two',
        updatedAt: 650
      })
      expect(listed[1]).toEqual({
        id: 'chat-two',
        name: 'Chat chat-two',
        workspace: '/contract/chat-two',
        sessionID: '',
        botID: 'b1',
        participants: [],
        createdAt: 500,
        updatedAt: 600
      })
      await chats.remove('chat-one')
      expect((await chats.list()).map((item) => item.id)).toEqual(['chat-two'])
    }
  },
  {
    name: 'session forks replace by fork id at the end and forget links',
    async run({ forks }) {
      await forks.record(sampleFork())
      await forks.record(
        sampleFork({ forkID: 'fork-two', sourceID: 'source-two', mode: 'briefing' })
      )
      await forks.record(sampleFork({ mode: 'briefing', createdAt: 710 }))
      expect(await forks.list()).toEqual([
        sampleFork({ forkID: 'fork-two', sourceID: 'source-two', mode: 'briefing' }),
        sampleFork({ mode: 'briefing', createdAt: 710 })
      ])
      await forks.forget('fork-one')
      expect(await forks.list()).toEqual([
        sampleFork({ forkID: 'fork-two', sourceID: 'source-two', mode: 'briefing' })
      ])
    }
  },
  {
    name: 'A2UI feed replaces atomically and round-trips optional action fields',
    async run({ a2ui }) {
      const feed = sampleFeed()
      await a2ui.save(feed)
      expect(await a2ui.load()).toEqual(feed)
      const withoutError = { ...feed.actions[0] }
      delete withoutError.error
      const inserted: A2uiActionRecord = {
        ...withoutError,
        id: 'action-two',
        status: 'pending',
        sourceComponentId: undefined,
        timestamp: undefined,
        userMessage: undefined
      }
      const replacement = { surfaces: [feed.surfaces[0]], actions: [feed.actions[0], inserted] }
      await a2ui.save(replacement)
      expect(await a2ui.load()).toEqual(replacement)
    }
  }
]
