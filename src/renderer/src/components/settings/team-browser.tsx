import { label } from '../../../../shared/labels'
import type { PresetInstallMode } from '../../../../shared/preset-settings'
import { TEAM_PRESETS, type TeamPreset } from '../../../../shared/team-presets'
import type { Team } from '../../../../shared/team-types'
import { HintText, Stack, Title } from '@/components/common'
import { TeamPresetCard, type PresetCardError } from '@/components/teams/team-preset-card'
import {
  presetMode,
  presetTeam,
  type PresetPendingAction
} from '@/components/teams/team-preset-helpers'
import { AddCard, CardGrid, SettingsCard } from './settings-cards'

function TeamCard({ team, onOpen }: { team: Team; onOpen: () => void }): React.JSX.Element {
  return (
    <SettingsCard id={`team-card-${team.id}`} onClick={onOpen} className="flex-col">
      <span className="flex w-full items-center gap-2">
        <Title truncate className="min-w-0">
          {team.name}
        </Title>
        <span className="ms-auto text-xs text-muted-foreground">
          {label(team.members.length === 1 ? 'teams.memberOne' : 'teams.memberCount', {
            count: team.members.length
          })}
        </span>
      </span>
      <span className="line-clamp-2 text-xs leading-5 text-muted-foreground">
        {team.brief || label('teams.noBrief')}
      </span>
    </SettingsCard>
  )
}

/** Shipped preset cards with their install state and mode controls. */
function ShippedTeams({
  teams,
  modes,
  pending,
  errors,
  onOpen,
  onInstall,
  onReinstall,
  onChangeMode
}: {
  teams: Team[]
  modes: Record<string, PresetInstallMode>
  pending: Record<string, PresetPendingAction | undefined>
  errors: Record<string, PresetCardError | undefined>
  onOpen: (team: Team, openerID?: string) => void
  onInstall: (preset: TeamPreset) => void
  onReinstall: (preset: TeamPreset) => void
  onChangeMode: (preset: TeamPreset, mode: PresetInstallMode) => void
}): React.JSX.Element | null {
  if (TEAM_PRESETS.length === 0) return null

  return (
    <Stack as="section" gap={2} className="min-w-0">
      <Title as="h3">{label('teams.presets')}</Title>
      <HintText className="p-0">{label('teams.presetsHint')}</HintText>
      <CardGrid>
        {TEAM_PRESETS.map((preset) => {
          const installed = presetTeam(teams, preset.id)
          return (
            <TeamPresetCard
              key={preset.id}
              variant="settings"
              preset={preset}
              installed={Boolean(installed)}
              mode={presetMode(modes, preset.id)}
              pending={pending[preset.id] ?? null}
              error={errors[preset.id] ?? null}
              onInstall={() => onInstall(preset)}
              onReinstall={() => onReinstall(preset)}
              onEdit={installed ? () => onOpen(installed, `preset-edit-${preset.id}`) : undefined}
              onChangeMode={(mode) => onChangeMode(preset, mode)}
            />
          )
        })}
      </CardGrid>
    </Stack>
  )
}

/** Shipped team presets, then your team cards with a New team card first. */
export function TeamBrowser({
  teams,
  onOpen,
  onNew,
  modes,
  pending,
  errors,
  onInstall,
  onReinstall,
  onChangeMode
}: {
  teams: Team[]
  onOpen: (team: Team, openerID?: string) => void
  onNew: () => void
  modes: Record<string, PresetInstallMode>
  pending: Record<string, PresetPendingAction | undefined>
  errors: Record<string, PresetCardError | undefined>
  onInstall: (preset: TeamPreset) => void
  onReinstall: (preset: TeamPreset) => void
  onChangeMode: (preset: TeamPreset, mode: PresetInstallMode) => void
}): React.JSX.Element {
  return (
    <Stack>
      <ShippedTeams
        teams={teams}
        modes={modes}
        pending={pending}
        errors={errors}
        onOpen={onOpen}
        onInstall={onInstall}
        onReinstall={onReinstall}
        onChangeMode={onChangeMode}
      />
      <Stack as="section" gap={2} className="min-w-0">
        <Title as="h3">{label('teams.yours')}</Title>
        <CardGrid>
          <AddCard id="team-add-card" label={label('teams.new')} onClick={onNew} />
          {teams.map((team) => (
            <TeamCard key={team.id} team={team} onOpen={() => onOpen(team)} />
          ))}
        </CardGrid>
      </Stack>
    </Stack>
  )
}
