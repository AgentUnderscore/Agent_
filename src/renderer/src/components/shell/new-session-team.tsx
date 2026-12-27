import { label } from '../../../../shared/labels'
import type { Team } from '../../../../shared/team-types'
import type { TeamPreset } from '../../../../shared/team-presets'
import { HintText, Row, Stack, Title } from '@/components/common'
import { Button } from '@/components/ui/button'
import { TeamPresetCard } from '@/components/teams/team-preset-card'
import {
  conversationPresetState,
  presetApplied,
  presetDisplayName,
  presetTeam
} from '@/components/teams/team-preset-helpers'
import { RosterMultiSelect } from './roster-multi-select'
import type { PresetErrorState, PresetPendingState } from './use-new-conversation'

interface PresetSectionProps {
  presets: TeamPreset[]
  teams: Team[]
  applied: Team[]
  presetPending: PresetPendingState | null
  presetError: PresetErrorState | null
  disabled: boolean
  onPreset?: (preset: TeamPreset) => void
  onRefresh?: () => void
}

interface AppliedTeamSectionProps {
  teams: Team[]
  applied: Team[]
  brief: string
  missingMembers: number
  disabled: boolean
  onAdd: (id: string) => void
  onRemove: (id: string) => void
  onClear: () => void
}

/** When to use: pick applied teams and install shipped team presets in the new-conversation composer. */
export interface NewSessionTeamProps {
  teams: Team[]
  applied: Team[]
  brief: string
  missingMembers: number
  /** Shipped presets offered in the new-conversation composer; omitted by project editors. */
  presets?: TeamPreset[]
  presetPending?: PresetPendingState | null
  presetError?: PresetErrorState | null
  presetNotice?: string | null
  disabled?: boolean
  onPreset?: (preset: TeamPreset) => void
  onRefresh?: () => void
  onAdd: (id: string) => void
  onRemove: (id: string) => void
  onClear: () => void
}

/** Failure feedback below the shipped preset cards, with Refresh when unavailable. */
function PresetAlert({
  presets,
  error,
  disabled,
  onRefresh
}: {
  presets: TeamPreset[]
  error: PresetErrorState
  disabled: boolean
  onRefresh: () => void
}): React.JSX.Element {
  if (error.kind === 'unavailable') {
    return (
      <div role="alert">
        <Row wrap>
          <HintText tone="danger" className="p-0">
            {label('sessions.new.preset.unavailable')}
          </HintText>
          <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onRefresh}>
            {label('teams.refresh')}
          </Button>
        </Row>
      </div>
    )
  }
  const failed = presets.find((preset) => preset.id === error.presetID)
  const name = failed ? presetDisplayName(failed) : error.presetID
  return (
    <div role="alert">
      <HintText tone="danger" className="p-0">
        {label('sessions.new.preset.failed', { name })}
        {error.detail ? ` ${error.detail}` : null}
      </HintText>
    </div>
  )
}

/** The mounted polite status text: pending preset progress, or the last completion notice. */
function statusTextFor(
  presets: TeamPreset[],
  presetPending: PresetPendingState | null,
  presetNotice: string | null
): string {
  if (presetPending) {
    const preset = presets.find((item) => item.id === presetPending.presetID)
    if (preset) {
      const action = label(
        presetPending.phase === 'installing'
          ? 'teams.preset.installing'
          : 'sessions.new.preset.adding'
      )
      return label('teams.preset.actionLabel', { action, name: presetDisplayName(preset) })
    }
  }
  return presetNotice ?? ''
}

/** Shipped team preset cards, one per preset, stacked in a single column. */
function PresetSection({
  presets,
  teams,
  applied,
  presetPending,
  presetError,
  disabled,
  onPreset,
  onRefresh
}: PresetSectionProps): React.JSX.Element {
  return (
    <Stack as="section" gap={2} className="min-w-0">
      <Title as="h3">{label('teams.presets')}</Title>
      <Stack gap={2} className="min-w-0">
        {presets.map((preset) => {
          const state = conversationPresetState({
            installed: Boolean(presetTeam(teams, preset.id)),
            applied: presetApplied(applied, preset.id),
            pending: presetPending?.presetID === preset.id ? presetPending.phase : null
          })
          return (
            <TeamPresetCard
              key={preset.id}
              variant="conversation"
              preset={preset}
              state={state}
              disabled={disabled}
              onSelect={() => onPreset?.(preset)}
            />
          )
        })}
      </Stack>
      {presetError ? (
        <PresetAlert
          presets={presets}
          error={presetError}
          disabled={disabled}
          onRefresh={() => onRefresh?.()}
        />
      ) : null}
    </Stack>
  )
}

/** Installed teams composer with applied rows, combined brief, and missing warning. */
function AppliedTeamSection({
  teams,
  applied,
  brief,
  missingMembers,
  disabled,
  onAdd,
  onRemove,
  onClear
}: AppliedTeamSectionProps): React.JSX.Element {
  return (
    <RosterMultiSelect
      label={label('sessions.new.team')}
      addLabel={label('sessions.new.teamAdd')}
      clearLabel={label('sessions.new.teamClear')}
      emptyHint={label('sessions.new.teamHint')}
      options={teams}
      applied={applied}
      disabled={disabled}
      onAdd={onAdd}
      onRemove={onRemove}
      onClear={onClear}
    >
      <HintText className="line-clamp-3 whitespace-pre-line p-0">
        {brief || label('sessions.new.teamNoBrief')}
      </HintText>
      {missingMembers > 0 ? (
        <HintText className="p-0" tone="danger">
          {label('sessions.new.teamMissing')}
        </HintText>
      ) : null}
    </RosterMultiSelect>
  )
}

/** Shipped preset cards, then applied teams with a way to add more or clear. */
export function NewSessionTeam(props: NewSessionTeamProps): React.JSX.Element | null {
  const {
    teams,
    applied,
    brief,
    missingMembers,
    presets = [],
    presetPending = null,
    presetError = null,
    presetNotice = null,
    disabled = false
  } = props
  if (presets.length === 0 && teams.length === 0) return null

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p role="status" className="sr-only">
        {statusTextFor(presets, presetPending, presetNotice)}
      </p>
      {presets.length > 0 ? (
        <PresetSection
          presets={presets}
          teams={teams}
          applied={applied}
          presetPending={presetPending}
          presetError={presetError}
          disabled={disabled}
          onPreset={props.onPreset}
          onRefresh={props.onRefresh}
        />
      ) : null}
      {teams.length > 0 ? (
        <AppliedTeamSection
          teams={teams}
          applied={applied}
          brief={brief}
          missingMembers={missingMembers}
          disabled={disabled}
          onAdd={props.onAdd}
          onRemove={props.onRemove}
          onClear={props.onClear}
        />
      ) : null}
    </div>
  )
}
