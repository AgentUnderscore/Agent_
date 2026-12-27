import { cn } from 'cn'
import { label, type LabelKey } from '../../../../shared/labels'
import type { PresetInstallMode } from '../../../../shared/preset-settings'
import type { TeamPreset } from '../../../../shared/team-presets'
import { SelectField, HintText, MetaText, Row, Title } from '@/components/common'
import { Button } from '@/components/ui/button'
import { SettingsCard } from '@/components/settings/settings-cards'
import {
  conversationPresetAction,
  presetDisplayName,
  presetMembersHint,
  presetSummary,
  settingsPresetPendingText,
  type ConversationPresetState,
  type PresetPendingAction
} from './team-preset-helpers'

/** A card-local preset error: labelled fallback plus optional store detail. */
export interface PresetCardError {
  message: string
  detail?: string
}

interface SettingsPresetCardProps {
  preset: TeamPreset
  installed: boolean
  mode: PresetInstallMode
  pending?: PresetPendingAction | null
  error?: PresetCardError | null
  onInstall: () => void
  onReinstall: () => void
  onEdit?: () => void
  onChangeMode: (mode: PresetInstallMode) => void
}

interface ConversationPresetCardProps {
  preset: TeamPreset
  state: ConversationPresetState
  disabled?: boolean
  onSelect: () => void
}

/** The accessible action name for a preset card button: "{action}: {name}". */
function actionName(actionKey: LabelKey, name: string): string {
  return label('teams.preset.actionLabel', { action: label(actionKey), name })
}

/** One wrapping row inside a preset card. */
function CardRow({
  as = 'div',
  children
}: {
  as?: 'div' | 'span'
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Row as={as} wrap className="w-full min-w-0">
      {children}
    </Row>
  )
}

/** Preset name with its Installed / Not installed state at the trailing edge. */
function PresetHeading({
  name,
  installed
}: {
  name: string
  installed: boolean
}): React.JSX.Element {
  return (
    <CardRow>
      <Title className="min-w-0">{name}</Title>
      <MetaText className="ms-auto shrink-0">
        {label(installed ? 'teams.preset.installed' : 'teams.preset.notInstalled')}
      </MetaText>
    </CardRow>
  )
}

/** The install mode label, compact select, and the hint for the persisted mode. */
function PresetModeRow({
  preset,
  name,
  mode,
  disabled,
  onChange
}: {
  preset: TeamPreset
  name: string
  mode: PresetInstallMode
  disabled: boolean
  onChange: (mode: PresetInstallMode) => void
}): React.JSX.Element {
  const hintId = `preset-mode-hint-${preset.id}`
  const modeHint = label(
    mode === 'pre-installed' ? 'teams.preset.preinstalledHint' : 'teams.preset.onDemandHint'
  )
  return (
    <>
      <CardRow>
        <MetaText>{label('teams.preset.mode')}</MetaText>
        <SelectField
          id={`preset-mode-${preset.id}`}
          value={mode}
          options={[
            { value: 'on-demand', label: label('teams.preset.onDemand') },
            { value: 'pre-installed', label: label('teams.preset.preinstalled') }
          ]}
          ariaLabel={label('teams.preset.modeLabel', { name })}
          describedBy={hintId}
          disabled={disabled}
          onChange={(next) => onChange(next)}
          size="sm"
        />
      </CardRow>
      <MetaText as="p" id={hintId}>
        {modeHint}
      </MetaText>
    </>
  )
}

/** Install now, or Reinstall beside Edit team when the preset is installed. */
function PresetActions({
  presetID,
  name,
  installed,
  disabled,
  onInstall,
  onReinstall,
  onEdit
}: {
  presetID: string
  name: string
  installed: boolean
  disabled: boolean
  onInstall: () => void
  onReinstall: () => void
  onEdit?: () => void
}): React.JSX.Element {
  return (
    <CardRow>
      {installed ? (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            aria-label={actionName('teams.preset.reinstall', name)}
            onClick={onReinstall}
          >
            {label('teams.preset.reinstall')}
          </Button>
          {onEdit ? (
            <Button
              id={`preset-edit-${presetID}`}
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              aria-label={actionName('teams.preset.edit', name)}
              onClick={onEdit}
            >
              {label('teams.preset.edit')}
            </Button>
          ) : null}
        </>
      ) : (
        <Button
          type="button"
          size="sm"
          disabled={disabled}
          aria-label={actionName('teams.preset.install', name)}
          onClick={onInstall}
        >
          {label('teams.preset.install')}
        </Button>
      )}
    </CardRow>
  )
}

/** The shipped preset's card in settings: summary, mode, and install actions. */
function SettingsPresetCard({
  preset,
  installed,
  mode,
  pending,
  error,
  onInstall,
  onReinstall,
  onEdit,
  onChangeMode
}: SettingsPresetCardProps): React.JSX.Element {
  const name = presetDisplayName(preset)
  const pendingKey = settingsPresetPendingText(pending)
  const pendingText = pendingKey ? label(pendingKey) : null
  const disabled = Boolean(pending)

  return (
    <SettingsCard variant="static" busy={disabled} className="min-w-0">
      <PresetHeading name={name} installed={installed} />
      <MetaText as="p">{presetSummary(preset)}</MetaText>
      <MetaText as="p" wrap>
        {presetMembersHint(preset)}
      </MetaText>
      <PresetModeRow
        preset={preset}
        name={name}
        mode={mode}
        disabled={disabled}
        onChange={onChangeMode}
      />
      <PresetActions
        presetID={preset.id}
        name={name}
        installed={installed}
        disabled={disabled}
        onInstall={onInstall}
        onReinstall={onReinstall}
        onEdit={onEdit}
      />
      {pendingText ? (
        <div role="status">
          <MetaText as="p">{pendingText}</MetaText>
        </div>
      ) : null}
      {error ? (
        <div role="alert">
          <HintText tone="danger" className="p-0">
            {error.message}
            {error.detail ? ` ${error.detail}` : null}
          </HintText>
        </div>
      ) : null}
    </SettingsCard>
  )
}

/** The shipped preset's selectable card in the new-conversation roster. */
function ConversationPresetCard({
  preset,
  state,
  disabled = false,
  onSelect
}: ConversationPresetCardProps): React.JSX.Element {
  const name = presetDisplayName(preset)
  const actionText = label(conversationPresetAction(state))
  const pending = state === 'installing' || state === 'adding'
  const applied = state === 'added'
  const summaryId = `preset-card-summary-${preset.id}`
  const membersId = `preset-card-members-${preset.id}`

  return (
    <SettingsCard
      variant="button"
      pressed={applied}
      disabled={disabled || pending || applied}
      busy={pending}
      ariaLabel={label('teams.preset.actionLabel', { action: actionText, name })}
      ariaDescribedBy={`${summaryId} ${membersId}`}
      onClick={onSelect}
      className={cn('min-w-0 flex-col', applied && 'border-border bg-muted')}
    >
      <CardRow as="span">
        <Title className="min-w-0">{name}</Title>
        <MetaText className="ms-auto shrink-0">{actionText}</MetaText>
      </CardRow>
      <MetaText id={summaryId}>{presetSummary(preset)}</MetaText>
      <MetaText id={membersId} wrap>
        {presetMembersHint(preset)}
      </MetaText>
    </SettingsCard>
  )
}

/**
 * When to use: show a shipped team preset as a card, either with its settings
 * controls or as a selectable card in the new-conversation roster.
 * @primitive Shared preset summary and card presentation between settings and new-conversation preset selection.
 */
export function TeamPresetCard(
  props:
    | ({ variant: 'settings' } & SettingsPresetCardProps)
    | ({ variant: 'conversation' } & ConversationPresetCardProps)
): React.JSX.Element {
  if (props.variant === 'conversation') {
    return (
      <ConversationPresetCard
        preset={props.preset}
        state={props.state}
        disabled={props.disabled}
        onSelect={props.onSelect}
      />
    )
  }
  return (
    <SettingsPresetCard
      preset={props.preset}
      installed={props.installed}
      mode={props.mode}
      pending={props.pending}
      error={props.error}
      onInstall={props.onInstall}
      onReinstall={props.onReinstall}
      onEdit={props.onEdit}
      onChangeMode={props.onChangeMode}
    />
  )
}
