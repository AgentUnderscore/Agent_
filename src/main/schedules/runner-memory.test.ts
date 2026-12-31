import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Chat, ChatParticipant } from '../../shared/chat-types'
import type { Project } from '../../shared/project-types'
import type { ScheduleRecord } from '../../shared/schedule-types'
import type { Bot } from '../../shared/types'
import type { BotRegistry } from '../bots/registry'
import type { ChatRegistry } from '../chats/registry'
import { MemoryContextResolver } from '../memory/context'
import { MemorySessionLinks } from '../memory/session-links'
import type { OpenCodePort } from '../opencode/port'
import type { ProjectRegistry } from '../projects/registry'
import type { RoleRegistry } from '../roles/registry'
import type { SettingsService } from '../settings'
import type { TeamRegistry } from '../teams/registry'
import { ScheduleRunner } from './runner'
import { RunWatcher } from './watcher'

const bot: Bot = {
  id: 'bot-1',
  name: 'Builder',
  color: '#000000',
  createdAt: 1,
  workspace: '/ws/bot-1',
  profile: { roleID: 'builder', skillIDs: [] }
}

function schedule(patch: Partial<ScheduleRecord> = {}): ScheduleRecord {
  return {
    id: 'sch-1',
    name: 'Daily check',
    botID: bot.id,
    runKind: 'agent',
    toolID: null,
    toolVersion: null,
    toolInput: null,
    projectID: null,
    reportSessionID: null,
    reportMode: 'none',
    lastReportStatus: null,
    lastReportError: null,
    notifications: [],
    sessionRotationDays: null,
    sessionStartedAt: null,
    retiredSessionIDs: [],
    sessionRetention: 3,
    prompt: 'Check the repo',
    cron: '0 9 * * *',
    enabled: true,
    createdAt: 1,
    createdBy: null,
    updatedAt: 1,
    lastRunAt: null,
    lastStatus: null,
    lastError: null,
    lastSessionID: null,
    ...patch
  }
}

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

interface RunnerHarness {
  runner: ScheduleRunner
  links: MemorySessionLinks
  prompts: Array<{ sessionID: string; link: ReturnType<MemorySessionLinks['get']> }>
  port: {
    setInstruction: ReturnType<typeof vi.fn>
    createSession: ReturnType<typeof vi.fn>
    prompt: ReturnType<typeof vi.fn>
    removeSession: ReturnType<typeof vi.fn>
    messages: ReturnType<typeof vi.fn>
  }
  chats: {
    linkToProject: ReturnType<typeof vi.fn>
    removeBySession: ReturnType<typeof vi.fn>
  }
  setProject: (project: Project | undefined) => void
}

function setup(links = new MemorySessionLinks()): RunnerHarness {
  const prompts: Array<{ sessionID: string; link: ReturnType<MemorySessionLinks['get']> }> = []
  let sequence = 0
  const port = {
    setInstruction: vi.fn(async () => undefined),
    createSession: vi.fn(async () => ({
      id: `s-new-${++sequence}`,
      botID: bot.id,
      title: 't',
      createdAt: 1,
      updatedAt: 1
    })),
    prompt: vi.fn(async (sessionID: string) => {
      prompts.push({ sessionID, link: links.get(sessionID) })
    }),
    removeSession: vi.fn(async () => undefined),
    messages: vi.fn(async () => [])
  }
  const chats = {
    linkToProject: vi.fn(async (input: { sessionID: string; projectID: string }) => input as unknown as Chat),
    removeBySession: vi.fn(async () => [])
  }
  const projects = {
    get: vi.fn(async (id: string) => (id === 'p1' ? currentProject : undefined)),
    setRoster: vi.fn(async (id: string, participants: ChatParticipant[]) => ({
      ...(currentProject as Project),
      id,
      participants
    }))
  }
  let currentProject: Project | undefined
  const bots = { list: vi.fn(async () => [bot]) }
  const settings = {
    read: vi.fn(async () => ({
      defaultSpendMode: 'free'
    }))
  }
  const roles = { get: vi.fn(async () => undefined), list: vi.fn(async () => []) }
  const teams = { list: vi.fn(async () => []) }
  const runner = new ScheduleRunner(
    bots as unknown as BotRegistry,
    settings as unknown as SettingsService,
    port as unknown as OpenCodePort,
    chats as unknown as ChatRegistry,
    projects as unknown as ProjectRegistry,
    roles as unknown as RoleRegistry,
    teams as unknown as TeamRegistry,
    new RunWatcher(),
    undefined,
    links
  )
  return {
    runner,
    links,
    prompts,
    port,
    chats,
    setProject: (project: Project | undefined) => {
      currentProject = project
    }
  }
}

describe('ScheduleRunner memory session links', () => {
  it('records a standalone schedule link before prompting and prunes it on cleanup', async () => {
    const harness = setup()
    const result = await harness.runner.run(schedule())
    expect(harness.prompts).toEqual([
      { sessionID: result.sessionID, link: { botID: 'bot-1' } }
    ])
    const context = await new MemoryContextResolver({ links: harness.links }).resolveSession(
      result.sessionID
    )
    expect(context).toMatchObject({ origin: 'schedule', agentId: 'bot-1' })
    expect(context.projectId).toBeUndefined()
    await harness.runner.prune([result.sessionID])
    expect(harness.links.get(result.sessionID)).toBeUndefined()
  })

  it('refreshes a reused session link before prompting', async () => {
    const harness = setup()
    harness.links.set('existing', { botID: 'old-bot' })
    const result = await harness.runner.run(
      schedule({ lastSessionID: 'existing', sessionStartedAt: 1 })
    )
    expect(result).toMatchObject({ sessionID: 'existing', fresh: false })
    expect(harness.prompts[0]).toEqual({ sessionID: 'existing', link: { botID: 'bot-1' } })
    expect(harness.port.createSession).not.toHaveBeenCalled()
  })

  it('drops the retired session link when rotation creates a fresh session', async () => {
    const harness = setup()
    harness.links.set('old-session', { botID: 'old-bot' })
    const result = await harness.runner.run(
      schedule({ lastSessionID: 'old-session', sessionRotationDays: 0 })
    )
    expect(result).toMatchObject({ sessionID: 's-new-1', fresh: true })
    expect(harness.links.get('old-session')).toBeUndefined()
    expect(harness.links.get('s-new-1')).toEqual({ botID: 'bot-1' })
    expect(harness.prompts[0]?.link).toEqual({ botID: 'bot-1' })
  })

  it('records the project scope for project schedule runs', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'schedule-memory-'))
    dirs.push(folder)
    const project: Project = {
      id: 'p1',
      name: 'Project',
      folder,
      brief: '',
      participants: [],
      createdAt: 1,
      updatedAt: 1
    }
    const harness = setup()
    harness.setProject(project)
    const result = await harness.runner.run(schedule({ projectID: 'p1' }))
    expect(harness.prompts).toEqual([
      { sessionID: result.sessionID, link: { botID: 'bot-1', projectID: 'p1' } }
    ])
    expect(harness.chats.linkToProject).toHaveBeenCalledWith(
      expect.objectContaining({ sessionID: result.sessionID, projectID: 'p1', botID: 'bot-1' })
    )
    await expect(
      new MemoryContextResolver({ links: harness.links }).resolveSession(result.sessionID)
    ).resolves.toMatchObject({ origin: 'schedule', projectId: 'p1', agentId: 'bot-1' })
  })

  it('removes the fresh session link and session when a project prompt fails', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'schedule-memory-fail-'))
    dirs.push(folder)
    const harness = setup()
    harness.setProject({
      id: 'p1',
      name: 'Project',
      folder,
      brief: '',
      participants: [],
      createdAt: 1,
      updatedAt: 1
    })
    harness.port.prompt.mockRejectedValueOnce(new Error('prompt failed'))
    await expect(harness.runner.run(schedule({ projectID: 'p1' }))).rejects.toThrow('prompt failed')
    expect(harness.links.get('s-new-1')).toBeUndefined()
    expect(harness.port.removeSession).toHaveBeenCalledWith('s-new-1')
  })
})
