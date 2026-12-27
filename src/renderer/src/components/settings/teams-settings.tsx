import { useRef, useState } from 'react'
import { label } from '../../../../shared/labels'
import type { PresetInstallMode } from '../../../../shared/preset-settings'
import type { TeamPreset } from '../../../../shared/team-presets'
import type { Team } from '../../../../shared/team-types'
import { HintText } from '@/components/common'
import { installTeamPreset } from '@/components/chat/team-switch'
import { type PresetCardError } from '@/components/teams/team-preset-card'
import {
  presetDisplayName,
  presetTeam,
  type PresetPendingAction
} from '@/components/teams/team-preset-helpers'
import { useAppStore } from '@/stores/app-store'
import { useTeamStore } from '@/stores/team-store'
import { SettingsDetailSection } from './detail-section'
import { PanelFlow } from './panel-flow'
import { TeamBrowser } from './team-browser'
import { TeamCreateDialog } from '../teams/team-create-dialog'
import { TeamEditor, type TeamPatch } from './team-editor'
import { usePanelFlow } from './use-panel-flow'

interface PresetSettingsState {
  modes: Record<string, PresetInstallMode>
  pending: Record<string, PresetPendingAction | undefined>
  errors: Record<string, PresetCardError | undefined>
  announcement: string
  installPreset: (preset: TeamPreset) => Promise<void>
  changeMode: (preset: TeamPreset, mode: PresetInstallMode) => Promise<void>
}

/** Shipped-preset install and mode state, per preset id, with a polite announcement. */
function usePresetSettings(): PresetSettingsState {
  const modes = useAppStore((state) => state.presetTeamMode)
  const setPresetTeamMode = useAppStore((state) => state.setPresetTeamMode)
  const [pending, setPending] = useState<Record<string, PresetPendingAction | undefined>>({})
  const [errors, setErrors] = useState<Record<string, PresetCardError | undefined>>({})
  const [announcement, setAnnouncement] = useState('')
  const busyPresets = useRef<Set<string>>(new Set())

  const markPending = (id: string, action: PresetPendingAction | null): void => {
    setPending((current) => ({ ...current, [id]: action ?? undefined }))
  }

  const setCardError = (id: string, next: PresetCardError | null): void => {
    setErrors((current) => ({ ...current, [id]: next ?? undefined }))
  }

  const installPreset = async (preset: TeamPreset): Promise<void> => {
    const name = presetDisplayName(preset)
    if (busyPresets.current.has(preset.id)) return
    const installed = Boolean(presetTeam(useTeamStore.getState().teams, preset.id))
    busyPresets.current.add(preset.id)
    markPending(preset.id, installed ? 'reinstall' : 'install')
    setCardError(preset.id, null)
    try {
      const team = await installTeamPreset(preset.id)
      if (!team) {
        const detail = useTeamStore.getState().error ?? undefined
        useTeamStore.getState().clearError()
        setCardError(preset.id, {
          message: label('teams.preset.installFailed', { name }),
          detail
        })
        return
      }
      setAnnouncement(label('teams.preset.ready', { name }))
    } finally {
      busyPresets.current.delete(preset.id)
      markPending(preset.id, null)
    }
  }

  const changeMode = async (preset: TeamPreset, mode: PresetInstallMode): Promise<void> => {
    if (busyPresets.current.has(preset.id)) return
    busyPresets.current.add(preset.id)
    markPending(preset.id, 'mode')
    setCardError(preset.id, null)
    try {
      await setPresetTeamMode(preset.id, mode)
      const after = useAppStore.getState()
      const persisted = after.presetTeamMode[preset.id] ?? 'on-demand'
      if (persisted !== mode) {
        const detail = after.error ?? undefined
        useAppStore.getState().clearError()
        setCardError(preset.id, { message: label('teams.preset.modeFailed'), detail })
        return
      }
      setAnnouncement(label('teams.preset.modeSaved'))
    } finally {
      busyPresets.current.delete(preset.id)
      markPending(preset.id, null)
    }
  }

  return { modes, pending, errors, announcement, installPreset, changeMode }
}

function TeamDetailSection({
  team,
  onSave,
  onDelete,
  onBack
}: {
  team: Team
  onSave: (patch: TeamPatch) => void
  onDelete: () => Promise<void>
  onBack: () => void
}): React.JSX.Element {
  return (
    <SettingsDetailSection
      backLabel={label('teams.back')}
      discard={{
        title: label('teams.discard.title'),
        description: label('teams.discard.description'),
        label: label('teams.discard'),
        keepLabel: label('teams.keepEditing')
      }}
      remove={{
        title: label('teams.delete'),
        description: label('teams.deleteConfirm'),
        label: label('teams.delete')
      }}
      onBack={onBack}
      onDelete={onDelete}
    >
      {({ onDirtyChange, requestDelete }) => (
        <TeamEditor
          team={team}
          onDirtyChange={onDirtyChange}
          onSave={onSave}
          onDelete={requestDelete}
        />
      )}
    </SettingsDetailSection>
  )
}

/** Team presets: browse the cards, then edit one team at a time. */
export function TeamsSettings(): React.JSX.Element {
  const teams = useTeamStore((state) => state.teams)
  const error = useTeamStore((state) => state.error)
  const updateTeam = useTeamStore((state) => state.update)
  const removeTeam = useTeamStore((state) => state.remove)
  const flow = usePanelFlow(teams, (team) => team.id)
  const presets = usePresetSettings()
  const [creating, setCreating] = useState(false)
  const openerRef = useRef<string | null>(null)

  const openTeam = (team: Team, openerID?: string): void => {
    const opener = openerID ?? `team-card-${team.id}`
    openerRef.current = opener
    flow.open(team, opener)
  }

  const backToList = (): void => {
    if (flow.selected) flow.back(openerRef.current ?? `team-card-${flow.selected.id}`)
    else flow.back()
  }

  const save = async (patch: TeamPatch): Promise<void> => {
    if (!flow.selected) return
    await updateTeam({ teamID: flow.selected.id, ...patch })
  }

  const remove = async (): Promise<void> => {
    if (!flow.selected) return
    await removeTeam(flow.selected.id)
    flow.back('team-add-card')
  }

  return (
    <>
      {error ? (
        <div role="alert">
          <HintText tone="danger">{error}</HintText>
        </div>
      ) : null}

      <div role="status" aria-live="polite" className="sr-only">
        {presets.announcement}
      </div>

      <PanelFlow
        list={
          <TeamBrowser
            teams={teams}
            onOpen={openTeam}
            onNew={() => setCreating(true)}
            modes={presets.modes}
            pending={presets.pending}
            errors={presets.errors}
            onInstall={(preset) => void presets.installPreset(preset)}
            onReinstall={(preset) => void presets.installPreset(preset)}
            onChangeMode={(preset, mode) => void presets.changeMode(preset, mode)}
          />
        }
        detail={
          flow.selected ? (
            <TeamDetailSection
              key={flow.selected.id}
              team={flow.selected}
              onSave={(patch) => void save(patch)}
              onDelete={remove}
              onBack={backToList}
            />
          ) : null
        }
      />

      <TeamCreateDialog open={creating} onOpenChange={setCreating} onCreated={openTeam} />
    </>
  )
}
