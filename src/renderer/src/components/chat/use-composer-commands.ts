import { label } from '../../../../shared/labels'
import type { AgentOption } from '../../../../shared/types'
import { useAppStore } from '@/stores/app-store'
import { useLinkStore } from '@/stores/link-store'
import { useProjectStore } from '@/stores/project-store'
import type { RelayOrigin } from '@/stores/session-relay'
import {
  isAgentSwitchCommand,
  resolveAgentCommand,
  type AgentSwitchCommand
} from './agent-commands'
import type { ComposerCommand } from './commands'
import { runComposerCommand } from './composer-commands'
import { reserveSwitch, serialise, sessionQueues, sessionSwitches } from './send-queue'
import type { SessionCandidate, Submission } from './session-candidates'
import { handoffFromComposer } from './session-handoff'
import { resolveTeamCommand, type TeamSwitchOptions } from './team-commands'
import { applyTeamChoice, sessionTeamOptions } from './team-switch'

/** What the composer can ask of its slash commands: validate first, then run. */
export interface ComposerCommands {
  run(name: ComposerCommand, args: string): void
  /** A notice that keeps the draft when a submission cannot run, or null when it can. */
  validate(submission: Submission): string | null
}

/** Why an agent-switching command cannot run right now, or null when it can. */
function agentProblem(name: AgentSwitchCommand, args: string): string | null {
  const state = useAppStore.getState()
  const sessionID = state.activeSessionID
  if (!sessionID) return null
  if (state.run[sessionID] === 'running' || sessionSwitches.has(sessionID)) {
    return label('chat.agent.busy')
  }
  const resolution = resolveAgentCommand(name, args, state.sessionAgents[sessionID] ?? [])
  if (resolution.ok) return null
  return resolution.reason === 'missing'
    ? label('chat.agent.missingName')
    : label('chat.agent.unknown', { name: resolution.name })
}

/** Queue work that changes the session's agent, refusing while busy or queued. */
function queueAgentSwitch(
  sessionID: string,
  busy: string,
  work: () => Promise<void>
): void {
  if (!reserveSwitch(sessionID)) {
    useAppStore.getState().fail(busy)
    return
  }
  void serialise(sessionQueues, sessionID, async () => {
    try {
      // A run may have started while this switch waited behind another send.
      const current = useAppStore.getState()
      if (current.run[sessionID] === 'running') {
        current.fail(busy)
        return
      }
      await work()
    } finally {
      sessionSwitches.delete(sessionID)
    }
  })
}

/** Switch the session's agent, then send the trailing message through it. */
function runAgentSwitch(sessionID: string, target: AgentOption, text: string): void {
  queueAgentSwitch(sessionID, label('chat.agent.busy'), async () => {
    const current = useAppStore.getState()
    if (!(await current.switchAgent(sessionID, target.id))) return
    if (text) await useAppStore.getState().sendInSession(sessionID, text)
  })
}

/** Switch the active session's agent, then send the trailing message through it. */
function runAgentCommand(name: AgentSwitchCommand, args: string): void {
  const state = useAppStore.getState()
  const sessionID = state.activeSessionID
  if (!sessionID) return
  const resolution = resolveAgentCommand(name, args, state.sessionAgents[sessionID] ?? [])
  if (!resolution.ok) return
  runAgentSwitch(sessionID, resolution.target, resolution.text)
}

/** The teams and presets the active session may switch to. */
function activeTeamOptions(): { sessionID?: string; options: TeamSwitchOptions } {
  const sessionID = useAppStore.getState().activeSessionID ?? undefined
  return { sessionID, options: sessionTeamOptions(sessionID) }
}

/** Why a `/team` command cannot run right now, or null when it can. */
function teamProblem(args: string): string | null {
  const { sessionID, options } = activeTeamOptions()
  if (!sessionID) return null
  if (useAppStore.getState().run[sessionID] === 'running' || sessionSwitches.has(sessionID)) {
    return label('chat.team.busy')
  }
  const resolution = resolveTeamCommand(args, options)
  if (resolution.ok) return null
  return resolution.reason === 'missing'
    ? label('chat.team.missingName')
    : label('chat.team.unknown', { name: resolution.name })
}

/** Switch the active session to a team, installing a preset first when needed. */
function runTeamCommand(args: string): void {
  const { sessionID, options } = activeTeamOptions()
  if (!sessionID) return
  const resolution = resolveTeamCommand(args, options)
  if (!resolution.ok) return
  queueAgentSwitch(sessionID, label('chat.team.busy'), async () => {
    const current = useAppStore.getState()
    const session = current.sessions.find((item) => item.id === sessionID)
    await applyTeamChoice({
      sessionID,
      botID: session?.botID,
      title: session?.title,
      team: resolution.team,
      preset: resolution.preset
    })
  })
}

/** Wire the composer's slash commands to the app stores. */
export function useComposerCommands(
  targets: SessionCandidate[],
  origin?: RelayOrigin
): ComposerCommands {
  const activeSessionID = useAppStore((state) => state.activeSessionID)
  const bots = useAppStore((state) => state.bots)
  const activeBotID = useAppStore((state) => state.activeBotID)
  const interrupt = useAppStore((state) => state.interrupt)
  const send = useAppStore((state) => state.send)
  const renameSession = useAppStore((state) => state.renameSession)
  const setNewSessionOpen = useAppStore((state) => state.setNewSessionOpen)
  const fail = useAppStore((state) => state.fail)
  const projects = useProjectStore((state) => state.projects)
  const links = useLinkStore((state) => state.links)
  const link = useLinkStore((state) => state.link)
  const fork = useLinkStore((state) => state.fork)

  const run = (name: ComposerCommand, args: string): void => {
    if (isAgentSwitchCommand(name)) {
      runAgentCommand(name, args)
      return
    }
    if (name === 'team') {
      runTeamCommand(args)
      return
    }
    if (name === 'handoff') {
      void handoffFromComposer({
        args,
        projects,
        bots,
        activeBotID,
        links,
        ownerID: activeSessionID,
        origin,
        link,
        fail
      })
      return
    }
    runComposerCommand(name, args, {
      activeSessionID,
      targets,
      interrupt: () => void interrupt(),
      openNewSession: () => setNewSessionOpen(true),
      rename: (sessionID, title) => void renameSession(sessionID, title),
      send: (text) => void send(text),
      link,
      forkLinked: () =>
        void fork(activeSessionID ?? '').then(() => useAppStore.getState().refreshSessions()),
      agentCommand: runAgentCommand,
      teamCommand: runTeamCommand
    })
  }

  const validate = (submission: Submission): string | null => {
    if (submission.kind !== 'command') return null
    if (submission.name === 'team') return teamProblem(submission.args)
    if (!isAgentSwitchCommand(submission.name)) return null
    return agentProblem(submission.name, submission.args)
  }

  return { run, validate }
}
