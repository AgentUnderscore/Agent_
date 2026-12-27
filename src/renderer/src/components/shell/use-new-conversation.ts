import { useRef, useState } from 'react'
import { label } from '../../../../shared/labels'
import type { SpendMode } from '../../../../shared/spend'
import { TEAM_PRESETS, type TeamPreset } from '../../../../shared/team-presets'
import type { Team } from '../../../../shared/team-types'
import type { Project } from '../../../../shared/project-types'
import type { ChatCandidate } from './chat-candidates'
import { installTeamPreset } from '@/components/chat/team-switch'
import {
  presetDisplayName,
  presetTeam,
  teamLead,
  teamLeadKey
} from '@/components/teams/team-preset-helpers'
import { useAgentRoster } from '@/hooks/use-agent-roster'
import { useAppStore } from '@/stores/app-store'
import { useChatStore } from '@/stores/chat-store'
import { useProjectStore } from '@/stores/project-store'
import { useTeamStore } from '@/stores/team-store'
import {
  deriveConversation,
  participantEntries,
  type ConversationDerived,
  type DraftFields,
  type NewConversation,
  type PresetErrorState,
  type PresetPendingState,
  type SelectionActions
} from './conversation-draft'

export type { NewConversation, PresetErrorState, PresetPendingState } from './conversation-draft'

function useDraftFields(): DraftFields {
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [paid, setPaid] = useState<Set<string>>(new Set())
  const [pickedHost, setPickedHost] = useState<string | null>(null)
  const [teamIDs, setTeamIDs] = useState<string[]>([])
  const [projectID, setProjectID] = useState<string | null>(null)
  const [projectTeamID, setProjectTeamID] = useState<string | null>(null)
  const [workspaceParent, setWorkspaceParent] = useState<string | null>(null)
  return {
    picked,
    setPicked,
    paid,
    setPaid,
    pickedHost,
    setPickedHost,
    teamIDs,
    setTeamIDs,
    projectID,
    setProjectID,
    projectTeamID,
    setProjectTeamID,
    workspaceParent,
    setWorkspaceParent
  }
}

/** Roster, spend, host, project, and project-team draft edits. */
function useSelectionActions(input: {
  fields: DraftFields
  derived: ConversationDerived
  busy: boolean
}): SelectionActions {
  const { fields, derived, busy } = input
  const { project, selected } = derived

  const toggle = (key: string): void => {
    if (project || busy) return
    fields.setPicked((current) => {
      const next = new Set(current ?? selected)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const togglePaid = (key: string): void => {
    if (project || busy) return
    fields.setPaid((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const setHost = (key: string): void => {
    if (project || busy) return
    fields.setPickedHost(key)
  }

  const setProject = (id: string | null): void => {
    if (busy) return
    fields.setProjectID(id)
    fields.setProjectTeamID(null)
    fields.setPicked(null)
    fields.setPickedHost(null)
    fields.setTeamIDs([])
  }

  const setTeam = (id: string | null): void => {
    if (busy) return
    fields.setProjectTeamID(id)
  }

  return { toggle, togglePaid, setHost, setProject, setTeam }
}

/** Applying and removing whole teams on the draft roster. */
function useTeamActions(input: { fields: DraftFields; busy: boolean }): {
  applyTeamNow: (team: Team) => void
  applyTeam: (id: string) => void
  removeTeam: (id: string) => void
  clearTeams: () => void
} {
  const { fields, busy } = input

  const applyTeamNow = (team: Team): void => {
    const first = fields.teamIDs.length === 0
    fields.setProjectID(null)
    fields.setProjectTeamID(null)
    fields.setTeamIDs((current) => (current.includes(team.id) ? current : [...current, team.id]))
    fields.setPicked(null)
    if (first) fields.setPickedHost(teamLeadKey(team))
  }

  const applyTeam = (id: string): void => {
    if (busy) return
    const team = useTeamStore.getState().teams.find((item) => item.id === id)
    if (team) applyTeamNow(team)
  }

  const removeTeam = (id: string): void => {
    if (busy) return
    fields.setTeamIDs((current) => current.filter((item) => item !== id))
    fields.setPicked(null)
  }

  const clearTeams = (): void => {
    if (busy) return
    fields.setTeamIDs([])
    fields.setPicked(null)
    fields.setPickedHost(null)
  }

  return { applyTeamNow, applyTeam, removeTeam, clearTeams }
}

/** The freshly installed preset team when its lead agent exists in the workspace. */
function installedPresetTeam(preset: TeamPreset, teamID: string): Team | undefined {
  const teamsNow = useTeamStore.getState().teams
  const team = teamsNow.find((item) => item.id === teamID) ?? presetTeam(teamsNow, preset.id)
  const lead = team ? teamLead(team) : undefined
  const bots = useAppStore.getState().bots
  if (!team || !lead || !bots.some((bot) => bot.id === lead.id)) return undefined
  return team
}

/** Shipped-preset preparation: installing, applying, errors, and refresh. */
function usePresetActions(input: {
  busy: boolean
  lock: { current: boolean }
  setPending: (next: PresetPendingState | null) => void
  setError: (next: PresetErrorState | null) => void
  setNotice: (next: string | null) => void
  applyTeamNow: (team: Team) => void
}): {
  applyPreset: (preset: TeamPreset) => Promise<void>
  refresh: () => Promise<void>
} {
  const { busy, lock, setPending, setError, setNotice, applyTeamNow } = input

  const applyPreset = async (preset: TeamPreset): Promise<void> => {
    if (busy || lock.current) return
    lock.current = true
    setError(null)
    setNotice(null)
    try {
      let team = presetTeam(useTeamStore.getState().teams, preset.id)
      if (!team) {
        setPending({ presetID: preset.id, phase: 'installing' })
        team = await installTeamPreset(preset.id)
        if (!team) {
          const detail = useTeamStore.getState().error ?? undefined
          useTeamStore.getState().clearError()
          setError({ presetID: preset.id, kind: 'failed', detail })
          return
        }
      }
      setPending({ presetID: preset.id, phase: 'adding' })
      const resolved = installedPresetTeam(preset, team.id)
      if (!resolved) {
        setError({ presetID: preset.id, kind: 'unavailable' })
        return
      }
      applyTeamNow(resolved)
      setNotice(label('sessions.new.preset.applied', { name: presetDisplayName(preset) }))
    } finally {
      lock.current = false
      setPending(null)
    }
  }

  const refresh = async (): Promise<void> => {
    await useAppStore.getState().refresh()
    setError(null)
  }

  return { applyPreset, refresh }
}

/** Workspace folder choosing for a chat draft, blocked while a preset prepares. */
function useWorkspaceActions(input: {
  fields: DraftFields
  busy: boolean
  lock: { current: boolean }
  submitting: boolean
}): {
  chooseWorkspaceParent: () => Promise<void>
  clearWorkspaceParent: () => void
} {
  const { fields, busy, lock, submitting } = input

  const clearWorkspaceParent = (): void => {
    if (busy) return
    fields.setWorkspaceParent(null)
  }

  const chooseWorkspaceParent = async (): Promise<void> => {
    if (busy) return
    const folder = await window.api.chooseWorkspaceFolder()
    if (folder && !lock.current && !submitting) fields.setWorkspaceParent(folder)
  }

  return { chooseWorkspaceParent, clearWorkspaceParent }
}

/** Reset every draft field plus the preset outcome for a fresh dialog. */
function useDraftReset(input: {
  fields: DraftFields
  setPresetError: (next: PresetErrorState | null) => void
  setPresetNotice: (next: string | null) => void
}): () => void {
  const { fields, setPresetError, setPresetNotice } = input
  return () => {
    fields.setPicked(null)
    fields.setPaid(new Set())
    fields.setPickedHost(null)
    fields.setTeamIDs([])
    fields.setProjectID(null)
    fields.setProjectTeamID(null)
    fields.setWorkspaceParent(null)
    setPresetError(null)
    setPresetNotice(null)
  }
}

/** Start the session or chat the draft describes. */
async function submitConversation(input: {
  derived: ConversationDerived
  fields: DraftFields
  host: ChatCandidate
  setSubmitting: (submitting: boolean) => void
  createSession: ReturnType<typeof useAppStore.getState>['createSession']
  createChat: ReturnType<typeof useChatStore.getState>['create']
  openSession: ReturnType<typeof useAppStore.getState>['openSession']
  reset: () => void
}): Promise<void> {
  const { derived, fields, host, setSubmitting, createSession, createChat, openSession, reset } =
    input
  const { project, projectTeam, chosen, applied, brief, isChat } = derived
  setSubmitting(true)
  try {
    const modeOf = (candidate: ChatCandidate): SpendMode =>
      fields.paid.has(candidate.key) ? 'paid' : 'free'

    if (project) {
      const created = await createChat({
        projectID: project.id,
        teamID: projectTeam?.id,
        participants: project.participants.map((member) => ({
          kind: member.kind,
          id: member.id,
          name: member.name,
          spendMode: member.spendMode
        }))
      })
      if (!created) return
      reset()
      void openSession(created.session)
      return
    }

    if (chosen.length === 1 && applied.length === 0) {
      await createSession(host.id, undefined, { spendMode: modeOf(host) })
      reset()
      return
    }

    const created = await createChat({
      brief: brief.trim() || undefined,
      teams: applied.length ? applied.map((team) => ({ id: team.id, name: team.name })) : undefined,
      workspaceParent: isChat ? (fields.workspaceParent ?? undefined) : undefined,
      participants: participantEntries(host, chosen, modeOf)
    })
    if (!created) return
    reset()
    void openSession(created.session)
  } finally {
    setSubmitting(false)
  }
}

/** Assemble the hook result from the derived draft and the action groups. */
function conversationView(input: {
  derived: ConversationDerived
  fields: DraftFields
  teams: Team[]
  projects: Project[]
  busy: boolean
  presetPending: PresetPendingState | null
  presetError: PresetErrorState | null
  presetNotice: string | null
  selection: ReturnType<typeof useSelectionActions>
  team: ReturnType<typeof useTeamActions>
  preset: ReturnType<typeof usePresetActions>
  workspace: ReturnType<typeof useWorkspaceActions>
  reset: () => void
  submit: () => Promise<void>
}): NewConversation {
  const { derived, fields, busy } = input
  return {
    candidates: derived.candidates,
    selected: derived.selected,
    paid: derived.spend,
    hostKey: derived.host?.key ?? null,
    teams: input.teams,
    presets: TEAM_PRESETS,
    projects: input.projects,
    project: derived.project,
    projectID: fields.projectID,
    projectTeams: derived.projectTeams,
    projectTeam: derived.projectTeam,
    teamID: derived.projectTeam?.id ?? null,
    applied: derived.applied,
    brief: derived.brief,
    missingMembers: derived.missingMembers,
    isChat: derived.isChat,
    workspaceParent: fields.workspaceParent,
    canStart: Boolean(derived.host) && !busy,
    busy,
    presetPending: input.presetPending,
    presetError: input.presetError,
    presetNotice: input.presetNotice,
    toggle: input.selection.toggle,
    togglePaid: input.selection.togglePaid,
    setHost: input.selection.setHost,
    setProject: input.selection.setProject,
    setTeam: input.selection.setTeam,
    applyTeam: input.team.applyTeam,
    applyPreset: input.preset.applyPreset,
    refresh: input.preset.refresh,
    removeTeam: input.team.removeTeam,
    clearTeams: input.team.clearTeams,
    chooseWorkspaceParent: input.workspace.chooseWorkspaceParent,
    clearWorkspaceParent: input.workspace.clearWorkspaceParent,
    reset: input.reset,
    submit: input.submit
  }
}

/** The conversation roster: pick one or many, and one of your agents hosts it. */
export function useNewConversation(): NewConversation {
  const roster = useAgentRoster()
  const activeBotID = useAppStore((state) => state.activeBotID)
  const createSession = useAppStore((state) => state.createSession)
  const createChat = useChatStore((state) => state.create)
  const openSession = useAppStore((state) => state.openSession)
  const teams = useTeamStore((state) => state.teams)
  const projects = useProjectStore((state) => state.projects)
  const fields = useDraftFields()
  const [submitting, setSubmitting] = useState(false)
  const [presetPending, setPresetPending] = useState<PresetPendingState | null>(null)
  const [presetError, setPresetError] = useState<PresetErrorState | null>(null)
  const [presetNotice, setPresetNotice] = useState<string | null>(null)
  const presetLock = useRef(false)
  const busy = submitting || presetPending !== null
  const derived = deriveConversation({ roster, activeBotID, teams, projects, fields })
  const selection = useSelectionActions({ fields, derived, busy })
  const team = useTeamActions({ fields, busy })
  const preset = usePresetActions({
    busy,
    lock: presetLock,
    setPending: setPresetPending,
    setError: setPresetError,
    setNotice: setPresetNotice,
    applyTeamNow: team.applyTeamNow
  })
  const workspace = useWorkspaceActions({ fields, busy, lock: presetLock, submitting })
  const reset = useDraftReset({ fields, setPresetError, setPresetNotice })
  const submit = async (): Promise<void> => {
    if (!derived.host || busy) return
    await submitConversation({
      derived,
      fields,
      host: derived.host,
      setSubmitting,
      createSession,
      createChat,
      openSession,
      reset
    })
  }
  return conversationView({
    derived,
    fields,
    teams,
    projects,
    busy,
    presetPending,
    presetError,
    presetNotice,
    selection,
    team,
    preset,
    workspace,
    reset,
    submit
  })
}
