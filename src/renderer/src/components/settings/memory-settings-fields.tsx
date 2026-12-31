import { useId } from 'react'
import { label } from '../../../../shared/labels'
import type { EmbeddingKeySource } from '../../../../shared/memory-settings'
import { LabeledField, MetaText, Stack, Title, ToggleSwitch } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { MemoryDraftErrors, MemoryField, MemorySettingsDraft } from './memory-settings-model'
import { InfoRow } from './settings-section'
import { SettingsRow } from './settings-row'
import { ErrorNote } from './updates-settings-rows'

function MemoryTextField({
  field,
  labelText,
  type = 'text',
  inputMode,
  value,
  error,
  disabled,
  onChange
}: {
  field: MemoryField
  labelText: string
  type?: 'text' | 'url' | 'password'
  inputMode?: 'text' | 'numeric' | 'url'
  value: string
  error?: string
  disabled: boolean
  onChange: (field: MemoryField, value: string) => void
}): React.JSX.Element {
  const id = useId()
  const errorId = `${id}-error`
  return (
    <div className="flex min-w-0 max-w-xl flex-col gap-1">
      <LabeledField as="label" label={labelText}>
        <Input
          id={id}
          type={type}
          inputMode={inputMode}
          value={value}
          disabled={disabled}
          aria-label={labelText}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          autoComplete={field === 'apiKey' ? 'new-password' : 'off'}
          spellCheck={false}
          onChange={(event) => onChange(field, event.target.value)}
        />
      </LabeledField>
      {error ? <ErrorNote id={errorId} text={error} /> : null}
    </div>
  )
}

function ApiKeyField({
  value,
  error,
  disabled,
  onChange
}: {
  value: string
  error?: string
  disabled: boolean
  onChange: (value: string) => void
}): React.JSX.Element {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hintId, error ? errorId : null].filter(Boolean).join(' ')
  return (
    <div className="flex min-w-0 max-w-xl flex-col gap-1">
      <LabeledField as="label" label={label('settings.memory.apiKey')}>
        <Input
          id={id}
          type="password"
          value={value}
          disabled={disabled}
          aria-label={label('settings.memory.apiKey')}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          autoComplete="new-password"
          spellCheck={false}
          onChange={(event) => onChange(event.target.value)}
        />
      </LabeledField>
      <MetaText as="p" id={hintId} wrap>
        {label('settings.memory.apiKeyDetail')}
      </MetaText>
      {error ? <ErrorNote id={errorId} text={error} /> : null}
    </div>
  )
}

/** Semantic recall on/off switch with its stored-vector and queue behavior description. */
export function MemorySemanticRecall({
  enabled,
  disabled,
  onChange
}: {
  enabled: boolean
  disabled: boolean
  onChange: () => void
}): React.JSX.Element {
  const id = useId()
  const descriptionId = `${id}-description`
  return (
    <div id={descriptionId}>
      <SettingsRow
        title={label('settings.memory.semanticRecall')}
        detail={label('settings.memory.semanticRecallDetail')}
      >
        <ToggleSwitch
          checked={enabled}
          disabled={disabled}
          labelText={label('settings.memory.semanticRecall')}
          describedBy={descriptionId}
          onChange={onChange}
        />
      </SettingsRow>
    </div>
  )
}

/** Editable embedding provider fields, write-only key controls and credential status. */
export function MemoryProviderFields({
  draft,
  errors,
  disabled,
  apiKeyConfigured,
  keySource,
  onChange,
  onToggleClearKey
}: {
  draft: MemorySettingsDraft
  errors: MemoryDraftErrors
  disabled: boolean
  apiKeyConfigured: boolean
  keySource: EmbeddingKeySource
  onChange: (field: MemoryField, value: string) => void
  onToggleClearKey: () => void
}): React.JSX.Element {
  return (
    <Stack gap={3}>
      <Title as="h3">{label('settings.memory.provider')}</Title>
      <MemoryTextField
        field="endpoint"
        labelText={label('settings.memory.endpoint')}
        type="url"
        inputMode="url"
        value={draft.endpoint}
        error={errors.endpoint}
        disabled={disabled}
        onChange={onChange}
      />
      <MemoryTextField
        field="model"
        labelText={label('settings.memory.model')}
        value={draft.model}
        error={errors.model}
        disabled={disabled}
        onChange={onChange}
      />
      <div className="grid max-w-xl gap-3 @[480px]/memory:grid-cols-2">
        <MemoryTextField
          field="dimensions"
          labelText={label('settings.memory.dimensions')}
          inputMode="numeric"
          value={draft.dimensions}
          error={errors.dimensions}
          disabled={disabled}
          onChange={onChange}
        />
        <MemoryTextField
          field="batchSize"
          labelText={label('settings.memory.batchSize')}
          inputMode="numeric"
          value={draft.batchSize}
          error={errors.batchSize}
          disabled={disabled}
          onChange={onChange}
        />
      </div>
      <ApiKeyField
        value={draft.apiKey}
        error={errors.apiKey}
        disabled={disabled}
        onChange={(value) => onChange('apiKey', value)}
      />
      {keySource === 'stored' ? (
        <div className="flex min-w-0 max-w-xl flex-col items-start gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={onToggleClearKey}
          >
            {label(draft.clearApiKey ? 'settings.memory.keepKey' : 'settings.memory.clearKey')}
          </Button>
          {draft.clearApiKey ? (
            <MetaText as="p" wrap>
              {label('settings.memory.clearKeyArmed')}
            </MetaText>
          ) : null}
        </div>
      ) : null}
      <InfoRow title={label('settings.memory.credentialStatus')} container="memory">
        {label(
          apiKeyConfigured ? 'settings.memory.keyConfigured' : 'settings.memory.keyNotConfigured'
        )}
      </InfoRow>
    </Stack>
  )
}
