import { cn } from 'cn'
import { label } from '../../../../shared/labels'
import type { Chat } from '../../../../shared/chat-types'
import { TEAM_PRESETS, type TeamPreset } from '../../../../shared/team-presets'
import type { Team } from '../../../../shared/team-types'
import { MetaText, Row } from '@/components/common'
import { Button } from '@/components/ui/button'
import { SelectField, type SelectOption } from '@/components/common/select-field'
import { presetDisplayName } from '@/components/teams/team-preset-helpers'
import { useActiveRun, useActiveSession } from '@/hooks/use-active-session'
import { useAppStore } from '@/stores/app-store'
import { useChatStore } from '@/stores/chat-store'
import { useProjectStore } from '@/stores/project-store'
import { useTeamStore } from '@/stores/team-store'
import { chatTeamState, teamSwitchOptions } from './team-commands'
import { applyTeamChoice, sessionTeamOptions } from './team-switch'

type PendingKind = 'installing' | 'switching'

interface PickerError {
  message: string
  detail?: string
  unavailable?: boolean
}

/** Per-session state for the team command picker, held above the panel mount. */
export interface PickerState {
  pending?: PendingKind
  error?: PickerError
  notice?: string
}

/** Applies a partial state change for one session's team picker. */
export type PatchPickerState = (id: string, next: Partial<PickerState>) => void

const FEEDBACK_ID = 'session-team-feedback'

/** The current team text shown in the closed select, from helper state. */
function currentTeamText(chat: Chat | undefined): string {
  const state = chatTeamState(chat)
  if (state.kind === 'team') return state.name
  if (state.kind === 'custom') return label('chat.team.custom')
  return label('chat.team.none')
}

/** Build the command options for the native select, in helper order. */
function commandOptions(input: {
  teams: Team[]
  presets: TeamPreset[]
  unattachedIDs: string[]
  project: boolean
}): SelectOption[] {
  return [
    ...input.teams.map((team) => ({
      value: `team:${team.id}`,
      label: input.unattachedIDs.includes(team.id)
        ? label('chat.team.attachOption', { name: team.name })
        : team.name
    })),
    ...input.presets.map((preset) => ({
      value: `preset:${preset.id}`,
      label: label(input.project ? 'chat.team.projectPresetOption' : 'chat.team.presetOption', {
        name: presetDisplayName(preset)
      })
    }))
  ]
}

/** The compact progress text shown beside the select while a switch is pending. */
function pendingText(pending: PendingKind | undefined): string | null {
  if (pending === 'installing') return label('teams.preset.installing')
  if (pending === 'switching') return label('chat.team.switching')
  return null
}

/** The single feedback line: local error, then running, missing state, empty, or hint. */
function feedbackText(input: {
  error?: PickerError
  running: boolean
  projectMissing: boolean
  empty: boolean
  project: boolean
}): string {
  if (input.error) {
    return input.error.detail ? `${input.error.message} ${input.error.detail}` : input.error.message
  }
  if (input.running) return label('chat.team.busy')
  if (input.projectMissing) return label('chat.team.projectMissing')
  if (input.empty) return label('chat.team.empty')
  return label(input.project ? 'chat.team.projectHint' : 'chat.team.switchHint')
}

/** Revalidate a chosen command against latest stores, then switch the session. */
async function runTeamSwitch(input: {
  sessionID: string
  value: string
  patch: PatchPickerState
}): Promise<void> {
  const { sessionID, value, patch } = input
  const app = useAppStore.getState()
  const sessionNow = app.sessions.find((item) => item.id === sessionID)
  if (!sessionNow || app.run[sessionID] === 'running') return
  const optionsNow = sessionTeamOptions(sessionID)
  const team = value.startsWith('team:')
    ? optionsNow.teams.find((item) => item.id === value.slice('team:'.length))
    : undefined
  const preset = value.startsWith('preset:')
    ? optionsNow.presets.find((item) => item.id === value.slice('preset:'.length))
    : undefined
  if (!team && !preset) {
    patch(sessionID, {
      error: { message: label('chat.team.unavailable'), unavailable: true },
      notice: undefined
    })
    return
  }
  patch(sessionID, {
    pending: preset ? 'installing' : 'switching',
    error: undefined,
    notice: undefined
  })
  try {
    const updated = await applyTeamChoice({
      sessionID,
      botID: sessionNow.botID,
      title: sessionNow.title,
      team,
      preset
    })
    if (!updated) {
      const detail = useChatStore.getState().error ?? useTeamStore.getState().error ?? undefined
      useChatStore.getState().clearError()
      useTeamStore.getState().clearError()
      patch(sessionID, {
        error: { message: label('chat.team.switchFailed'), detail: detail ?? undefined },
        notice: undefined
      })
      return
    }
    const updatedState = chatTeamState(updated)
    const name =
      updatedState.kind === 'team'
        ? updatedState.name
        : (team?.name ?? (preset ? presetDisplayName(preset) : ''))
    patch(sessionID, { notice: label('chat.team.switched', { name }) })
  } finally {
    patch(sessionID, { pending: undefined })
  }
}

/** Store reads, derived feedback, and handlers for one session's team command picker. */
function useTeamCommand(input: {
  disabled: boolean
  states: Record<string, PickerState | undefined>
  patch: PatchPickerState
}): {
  currentText: string
  title: string
  feedback: string
  pendingText: string | null
  selectDisabled: boolean
  showRefresh: boolean
  alert: boolean
  notice: string
  options: SelectOption[]
  select: (value: string) => void
  refresh: () => Promise<void>
} {
  const session = useActiveSession()
  const sessionID = useAppStore((state) => state.activeSessionID)
  const running = useActiveRun()
  const chat = useChatStore((state) => state.chats.find((item) => item.sessionID === sessionID))
  const teams = useTeamStore((state) => state.teams)
  const projects = useProjectStore((state) => state.projects)
  const current = sessionID ? input.states[sessionID] : undefined
  const pending = current?.pending
  const error = current?.error
  const project = chat?.projectID ? projects.find((item) => item.id === chat.projectID) : undefined
  const options = teamSwitchOptions({ teams, chat, project, presets: TEAM_PRESETS })
  const projectMissing = Boolean(chat?.projectID) && !project
  const empty = options.teams.length === 0 && options.presets.length === 0
  const text = currentTeamText(chat)

  const select = (value: string): void => {
    if (!sessionID || input.disabled || input.states[sessionID]?.pending) return
    void runTeamSwitch({ sessionID, value, patch: input.patch })
  }

  const refresh = async (): Promise<void> => {
    if (!sessionID) return
    const capturedID = sessionID
    await useAppStore.getState().refresh()
    input.patch(capturedID, { error: undefined })
  }

  return {
    currentText: text,
    title: running ? label('chat.team.busy') : text,
    feedback: feedbackText({ error, running, projectMissing, empty, project: options.project }),
    pendingText: pendingText(pending),
    selectDisabled:
      input.disabled || !session || !sessionID || running || empty || Boolean(pending),
    showRefresh: !pending && (projectMissing || Boolean(error?.unavailable)),
    alert: Boolean(error),
    notice: current?.notice ?? '',
    options: commandOptions({
      teams: options.teams,
      presets: options.presets,
      unattachedIDs: options.unattachedIDs,
      project: options.project
    }),
    select,
    refresh
  }
}

/** The Team label, command select, and pending progress text. */
function TeamPickerRow({
  currentText,
  title,
  options,
  disabled,
  pendingText: progress,
  onChange
}: {
  currentText: string
  title: string
  options: SelectOption[]
  disabled: boolean
  pendingText: string | null
  onChange: (value: string) => void
}): React.JSX.Element {
  return (
    <Row wrap className="min-w-0">
      <MetaText>{label('chat.team.picker')}</MetaText>
      <SelectField
        ariaLabel={label('chat.team.choose')}
        value=""
        placeholder={currentText}
        title={title}
        describedBy={FEEDBACK_ID}
        disabled={disabled}
        className="min-w-0 flex-1 max-w-80"
        options={options}
        onChange={onChange}
      />
      {progress ? (
        <MetaText role="status" className="shrink-0">
          {progress}
        </MetaText>
      ) : null}
    </Row>
  )
}

/** The single truncated feedback line with its Refresh action when needed. */
function TeamFeedback({
  text,
  alert,
  showRefresh,
  onRefresh
}: {
  text: string
  alert: boolean
  showRefresh: boolean
  onRefresh: () => void
}): React.JSX.Element {
  return (
    <Row className="min-w-0">
      <p
        id={FEEDBACK_ID}
        role={alert ? 'alert' : undefined}
        title={text}
        className={cn(
          'min-w-0 flex-1 truncate text-xs',
          alert ? 'text-destructive' : 'text-muted-foreground'
        )}
      >
        {text}
      </p>
      {showRefresh ? (
        <Button type="button" variant="ghost" size="xs" className="shrink-0" onClick={onRefresh}>
          {label('teams.refresh')}
        </Button>
      ) : null}
    </Row>
  )
}

/**
 * Pick a team for the active session: switch to an installed team or install
 * and switch to a shipped preset. State lives in the panel, keyed by session id,
 * so it survives the panel collapsing and reopening.
 * @primitive Team-selection control inside the session configuration panel.
 */
export function SessionTeamPicker({
  disabled = false,
  states,
  patch
}: {
  /** Disables the picker while another panel action, such as converting, is pending. */
  disabled?: boolean
  /** Per-session picker state owned by the panel. */
  states: Record<string, PickerState | undefined>
  /** Applies a partial state change for one session. */
  patch: PatchPickerState
}): React.JSX.Element {
  const view = useTeamCommand({ disabled, states, patch })

  return (
    <div className="flex min-w-0 shrink-0 flex-col gap-1">
      <TeamPickerRow
        currentText={view.currentText}
        title={view.title}
        options={view.options}
        disabled={view.selectDisabled}
        pendingText={view.pendingText}
        onChange={(value) => view.select(value)}
      />
      <TeamFeedback
        text={view.feedback}
        alert={view.alert}
        showRefresh={view.showRefresh}
        onRefresh={() => void view.refresh()}
      />
      <p role="status" className="sr-only">
        {view.notice}
      </p>
    </div>
  )
}
