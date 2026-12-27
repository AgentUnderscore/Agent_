import { label, type LabelKey } from '../../../../shared/labels'
import type { TeamPreset } from '../../../../shared/team-presets'
import type { Team, TeamMember } from '../../../../shared/team-types'
import type { PresetInstallMode } from '../../../../shared/preset-settings'

const PRESET_NAME_KEYS: Record<string, LabelKey> = {
  development: 'teams.preset.development.name'
}

const PRESET_SUMMARY_KEYS: Record<string, LabelKey> = {
  development: 'teams.preset.development.hint'
}

const PRESET_MEMBER_KEYS: Record<string, Record<string, LabelKey>> = {
  development: {
    builder: 'teams.preset.development.member.builder',
    architect: 'teams.preset.development.member.architect',
    researcher: 'teams.preset.development.member.researcher',
    'ui-designer': 'teams.preset.development.member.ui-designer',
    'ui-builder': 'teams.preset.development.member.ui-builder',
    'ui-critic': 'teams.preset.development.member.ui-critic',
    reviewer: 'teams.preset.development.member.reviewer',
    tester: 'teams.preset.development.member.tester',
    documentation: 'teams.preset.development.member.documentation'
  }
}

/** The localized display name of a shipped preset. */
export function presetDisplayName(preset: TeamPreset): string {
  const key = PRESET_NAME_KEYS[preset.id]
  return key ? label(key) : preset.name
}

/** One short summary line for a shipped preset, never its full brief. */
export function presetSummary(preset: TeamPreset): string {
  const key = PRESET_SUMMARY_KEYS[preset.id]
  if (key) return label(key)
  return (
    preset.brief
      .split(/\n|(?<=\.)\s/)
      .find((part) => part.trim() !== '')
      ?.trim() ?? ''
  )
}

/** One preset member's localized display name. */
export function presetMemberName(preset: TeamPreset, key: string, fallback: string): string {
  const labelKey = PRESET_MEMBER_KEYS[preset.id]?.[key]
  return labelKey ? label(labelKey) : fallback
}

/** The `teams.preset.membersHint` line listing every member in preset order. */
export function presetMembersHint(preset: TeamPreset): string {
  const names = preset.members.map((member) => presetMemberName(preset, member.key, member.name))
  return label('teams.preset.membersHint', { names: names.join(', ') })
}

/** The installed team created from a preset, matched by its preset tag only. */
export function presetTeam(teams: Team[], presetID: string): Team | undefined {
  return teams.find((team) => team.presetID === presetID)
}

/** True when a team installed from the preset is among the applied teams. */
export function presetApplied(applied: Team[], presetID: string): boolean {
  return applied.some((team) => team.presetID === presetID)
}

/** The first app-agent member of a team, which leads and hosts it. */
export function teamLead(team: Team): TeamMember | undefined {
  return team.members.find((member) => member.kind === 'agent')
}

/** The roster key of a team's lead agent, or null when it has no app agent. */
export function teamLeadKey(team: Team): string | null {
  const lead = teamLead(team)
  return lead ? `agent:${lead.id}` : null
}

/** What a conversation preset card currently offers. */
export type ConversationPresetState = 'install' | 'add' | 'added' | 'installing' | 'adding'

/** The conversation preset card's state, derived from stores and pending work. */
export function conversationPresetState(input: {
  installed: boolean
  applied: boolean
  pending?: 'installing' | 'adding' | null
}): ConversationPresetState {
  if (input.pending === 'installing') return 'installing'
  if (input.pending === 'adding') return 'adding'
  if (input.applied) return 'added'
  if (input.installed) return 'add'
  return 'install'
}

/** The visible action or progress text key for a conversation preset state. */
export function conversationPresetAction(state: ConversationPresetState): LabelKey {
  switch (state) {
    case 'installing':
      return 'teams.preset.installing'
    case 'adding':
      return 'sessions.new.preset.adding'
    case 'added':
      return 'sessions.new.preset.added'
    case 'add':
      return 'sessions.new.preset.add'
    default:
      return 'sessions.new.preset.installAdd'
  }
}

/** The mode an unset preset defaults to. */
export function presetMode(
  modes: Record<string, PresetInstallMode>,
  presetID: string
): PresetInstallMode {
  return modes[presetID] ?? 'on-demand'
}

/** A settings preset action that is currently pending. */
export type PresetPendingAction = 'mode' | 'install' | 'reinstall'

/** The progress text key for a pending settings preset action, if any. */
export function settingsPresetPendingText(
  pending: PresetPendingAction | null | undefined
): LabelKey | null {
  if (pending === 'mode') return 'teams.preset.saving'
  if (pending === 'install') return 'teams.preset.installing'
  if (pending === 'reinstall') return 'teams.preset.reinstalling'
  return null
}
