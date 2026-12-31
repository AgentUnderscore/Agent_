import { XIcon } from 'lucide-react'
import { label } from '../../../../shared/labels'
import type { RoomAdapterInfo } from '../../../../shared/harness/room'
import { Grow, HintText, LabeledField, SelectField, Stack, ToggleSwitch } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { participantHandleError, participantNameError } from './room-create-model'
import {
  adapterForRow,
  adapterSelectionMissing,
  catalogReady,
  fastModeState,
  modeFieldVisible,
  modeLabel,
  modelSelectable,
  reasoningEffortsFor,
  resolvedAdapterId,
  roomAdapterLabel,
  rowFastModeStale,
  rowModeUnavailable,
  rowModelUnavailable,
  rowReasoningUnavailable,
  selectableModes,
  type ParticipantDraft,
  type ParticipantPatch,
  type RoomAdapterCatalog
} from './room-participant-options'

const DEFAULT_OPTION = '__default__'

/** Inline field-level error linked to its control by id. */
export function FieldError({
  id,
  message
}: {
  id: string
  message: string | null
}): React.JSX.Element | null {
  if (!message) return null
  return (
    <div role="alert">
      <HintText tone="danger" id={id} className="p-0">
        {message}
      </HintText>
    </div>
  )
}

function adapterPlaceholder(catalog: RoomAdapterCatalog): string {
  if (catalog.loading || (catalog.adapters === null && catalog.error === null)) {
    return label('rooms.create.adaptersLoading')
  }
  if (catalog.error !== null) return label('rooms.create.adaptersError')
  if (catalog.adapters !== null && catalog.adapters.length === 0) {
    return label('rooms.create.adaptersEmpty')
  }
  return label('rooms.create.adapterMissing')
}

function AdapterField({
  row,
  number,
  pending,
  catalog,
  onChange
}: {
  row: ParticipantDraft
  number: number
  pending: boolean
  catalog: RoomAdapterCatalog
  onChange: (key: number, patch: ParticipantPatch) => void
}): React.JSX.Element {
  const adapterLabel = label('rooms.create.adapter', { number })
  const missing = adapterSelectionMissing(row, catalog)
  const errorId = `room-create-participant-${row.key}-adapter-error`
  const resolved = resolvedAdapterId(row, catalog)
  const value = row.adapterId !== '' ? row.adapterId : (resolved ?? '')
  const catalogOptions = (catalogReady(catalog) ? (catalog.adapters ?? []) : []).map((adapter) => {
    const name = adapter.name?.trim()
    return {
      value: adapter.id,
      label: name ? name : roomAdapterLabel(adapter.id)
    }
  })
  const options = missing
    ? [{ value: row.adapterId, label: label('rooms.create.adapterMissing') }, ...catalogOptions]
    : catalogOptions
  const disabled = pending || !catalogReady(catalog) || catalogOptions.length === 0
  return (
    <>
      <LabeledField label={adapterLabel}>
        <SelectField
          value={value}
          ariaLabel={adapterLabel}
          options={options}
          disabled={disabled}
          invalid={missing}
          describedBy={missing ? errorId : undefined}
          placeholder={adapterPlaceholder(catalog)}
          className="w-full"
          onChange={(next) => onChange(row.key, { adapterId: next })}
        />
      </LabeledField>
      {missing ? <FieldError id={errorId} message={label('rooms.create.adapterMissing')} /> : null}
    </>
  )
}

interface RuntimeFieldProps {
  row: ParticipantDraft
  number: number
  pending: boolean
  adapter: RoomAdapterInfo | undefined
  onChange: (key: number, patch: ParticipantPatch) => void
}

function RuntimeSelectField({
  labelText,
  value,
  options,
  disabled,
  invalid,
  describedBy,
  onChange
}: {
  labelText: string
  value: string
  options: Array<{ value: string; label: string }>
  disabled: boolean
  invalid: boolean
  describedBy?: string
  onChange: (value: string) => void
}): React.JSX.Element {
  return (
    <LabeledField label={labelText}>
      <SelectField
        value={value}
        ariaLabel={labelText}
        options={options}
        disabled={disabled}
        invalid={invalid}
        describedBy={describedBy}
        placeholder={label('rooms.create.default')}
        className="w-full"
        onChange={onChange}
      />
    </LabeledField>
  )
}

function ModeField({
  row,
  number,
  pending,
  adapter,
  onChange
}: RuntimeFieldProps): React.JSX.Element | null {
  if (!adapter || !modeFieldVisible(row, adapter)) return null
  const modeFieldLabel = label('rooms.create.mode', { number })
  const errorId = `room-create-participant-${row.key}-mode-error`
  const unavailable = rowModeUnavailable(row, adapter)
  const modes = selectableModes(adapter)
  const staleMode =
    row.mode !== '' && row.mode !== 'default' && !modes.includes(row.mode)
      ? [{ value: row.mode, label: modeLabel(row.mode) }]
      : []
  const options = [
    { value: DEFAULT_OPTION, label: label('rooms.mode.default') },
    ...modes.map((mode) => ({ value: mode, label: modeLabel(mode) })),
    ...staleMode
  ]
  const value = row.mode === '' || row.mode === 'default' ? DEFAULT_OPTION : row.mode
  return (
    <RuntimeSelectField
      labelText={modeFieldLabel}
      value={value}
      options={options}
      disabled={pending}
      invalid={unavailable}
      describedBy={unavailable ? errorId : undefined}
      onChange={(next) => onChange(row.key, { mode: next === DEFAULT_OPTION ? '' : next })}
    />
  )
}

function ModelField({ row, number, pending, adapter, onChange }: RuntimeFieldProps): React.JSX.Element | null {
  if (!adapter || !modelSelectable(adapter)) return null
  const modelLabel = label('rooms.create.model', { number })
  const errorId = `room-create-participant-${row.key}-model-error`
  const unavailable = rowModelUnavailable(row, adapter)
  const models = adapter.models ?? []
  const staleModel =
    row.model !== '' && !models.some((model) => model.id === row.model)
      ? [{ value: row.model, label: row.model }]
      : []
  const options = [
    { value: DEFAULT_OPTION, label: label('rooms.create.default') },
    ...models.map((model) => ({ value: model.id, label: model.name })),
    ...staleModel
  ]
  const value = row.model === '' ? DEFAULT_OPTION : row.model
  return (
    <RuntimeSelectField
      labelText={modelLabel}
      value={value}
      options={options}
      disabled={pending}
      invalid={unavailable}
      describedBy={unavailable ? errorId : undefined}
      onChange={(next) => onChange(row.key, { model: next === DEFAULT_OPTION ? '' : next })}
    />
  )
}

function ReasoningField({ row, number, pending, adapter, onChange }: RuntimeFieldProps): React.JSX.Element | null {
  const efforts = reasoningEffortsFor(row, adapter)
  if (efforts.length === 0) return null
  const reasoningLabel = label('rooms.create.reasoning', { number })
  const errorId = `room-create-participant-${row.key}-reasoning-error`
  const unavailable = rowReasoningUnavailable(row, adapter)
  const staleEffort =
    row.reasoningEffort !== '' && !efforts.includes(row.reasoningEffort)
      ? [{ value: row.reasoningEffort, label: row.reasoningEffort }]
      : []
  const options = [
    { value: DEFAULT_OPTION, label: label('rooms.create.default') },
    ...efforts.map((effort) => ({ value: effort, label: effort })),
    ...staleEffort
  ]
  const value = row.reasoningEffort === '' ? DEFAULT_OPTION : row.reasoningEffort
  return (
    <RuntimeSelectField
      labelText={reasoningLabel}
      value={value}
      options={options}
      disabled={pending}
      invalid={unavailable}
      describedBy={unavailable ? errorId : undefined}
      onChange={(next) =>
        onChange(row.key, {
          reasoningEffort: next === DEFAULT_OPTION ? '' : next
        })
      }
    />
  )
}

function FastModeField({ row, number, pending, adapter, onChange }: RuntimeFieldProps): React.JSX.Element | null {
  const fast = fastModeState(row, adapter)
  if (!fast.included) return null
  const fastLabel = label('rooms.create.fastMode', { number })
  const hintId = `room-create-participant-${row.key}-fast-unavailable`
  const errorId = `room-create-participant-${row.key}-fast-error`
  const unavailable = !fast.enabled
  const stale = rowFastModeStale(row, adapter)
  const describedBy = [unavailable ? hintId : null, stale ? errorId : null]
    .filter(Boolean)
    .join(' ')
  return (
    <Stack gap={1}>
      <LabeledField label={fastLabel}>
        <div>
          <ToggleSwitch
            checked={row.fastMode}
            disabled={pending || unavailable}
            labelText={fastLabel}
            describedBy={describedBy || undefined}
            onChange={() => onChange(row.key, { fastMode: !row.fastMode })}
          />
        </div>
      </LabeledField>
      {unavailable ? (
        <HintText id={hintId} className="p-0">
          {label('rooms.create.fastUnavailable')}
        </HintText>
      ) : null}
    </Stack>
  )
}

function StaleRuntimeSettings({
  row,
  pending,
  adapter,
  onChange
}: {
  row: ParticipantDraft
  pending: boolean
  adapter: RoomAdapterInfo | undefined
  onChange: (key: number, patch: ParticipantPatch) => void
}): React.JSX.Element | null {
  const modeUnavailable = rowModeUnavailable(row, adapter)
  const modelUnavailable = rowModelUnavailable(row, adapter)
  const reasoningUnavailable = !modelUnavailable && rowReasoningUnavailable(row, adapter)
  const fastStale = rowFastModeStale(row, adapter)
  if (!adapter || (!modeUnavailable && !modelUnavailable && !reasoningUnavailable && !fastStale)) {
    return null
  }
  const reset: ParticipantPatch = {}
  const errors: Array<{ id: string; message: string }> = []
  if (modeUnavailable) {
    reset.mode = ''
    errors.push({
      id: `room-create-participant-${row.key}-mode-error`,
      message: label('rooms.create.modeUnavailable')
    })
  }
  if (modelUnavailable) {
    reset.model = ''
    errors.push({
      id: `room-create-participant-${row.key}-model-error`,
      message: label('rooms.create.modelUnavailable')
    })
  }
  if (reasoningUnavailable) {
    reset.reasoningEffort = ''
    errors.push({
      id: `room-create-participant-${row.key}-reasoning-error`,
      message: label('rooms.create.reasoningUnavailable')
    })
  }
  if (fastStale) {
    reset.fastMode = false
    errors.push({
      id: `room-create-participant-${row.key}-fast-error`,
      message: label('rooms.create.fastReset')
    })
  }
  return (
    <Stack gap={1}>
      {errors.map((error) => (
        <FieldError key={error.id} id={error.id} message={error.message} />
      ))}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() => onChange(row.key, reset)}
        >
          {label('rooms.create.resetUnavailable')}
        </Button>
      </div>
    </Stack>
  )
}

function IdentityFields({
  row,
  number,
  pending,
  attempted,
  onChange,
  onBlurRow,
  onRemove
}: {
  row: ParticipantDraft
  number: number
  pending: boolean
  attempted: boolean
  onChange: (key: number, patch: ParticipantPatch) => void
  onBlurRow: (key: number) => void
  onRemove: (key: number) => void
}): React.JSX.Element {
  const nameError = participantNameError(row, number, attempted)
  const handleError = participantHandleError(row, number)
  const nameErrorId = `room-create-participant-${row.key}-name-error`
  const handleErrorId = `room-create-participant-${row.key}-handle-error`
  return (
    <>
      <div className="flex items-end gap-2">
        <Grow>
          <LabeledField as="label" label={label('rooms.create.participantName', { number })}>
            <Input
              value={row.name}
              disabled={pending}
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? nameErrorId : undefined}
              onBlur={() => onBlurRow(row.key)}
              onChange={(event) => onChange(row.key, { name: event.target.value })}
            />
          </LabeledField>
        </Grow>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="shrink-0"
          aria-label={label('rooms.create.removeParticipant', { number })}
          disabled={pending}
          onClick={() => onRemove(row.key)}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
      <FieldError id={nameErrorId} message={nameError} />
      <LabeledField as="label" label={label('rooms.create.handle', { number })}>
        <Input
          value={row.handle}
          disabled={pending}
          aria-invalid={handleError ? true : undefined}
          aria-describedby={handleError ? handleErrorId : undefined}
          onBlur={() => onBlurRow(row.key)}
          onChange={(event) => onChange(row.key, { handle: event.target.value })}
        />
      </LabeledField>
      <FieldError id={handleErrorId} message={handleError} />
    </>
  )
}

/** One editable participant row: identity, harness, and supported runtime options. */
export function ParticipantRow({
  row,
  number,
  pending,
  attempted,
  catalog,
  onChange,
  onBlurRow,
  onRemove
}: {
  row: ParticipantDraft
  number: number
  pending: boolean
  attempted: boolean
  catalog: RoomAdapterCatalog
  onChange: (key: number, patch: ParticipantPatch) => void
  onBlurRow: (key: number) => void
  onRemove: (key: number) => void
}): React.JSX.Element {
  const adapter = adapterForRow(row, catalog)
  return (
    <div className="border-b border-border/60 py-3 last:border-b-0">
      <Stack gap={2}>
        <IdentityFields
          row={row}
          number={number}
          pending={pending}
          attempted={attempted}
          onChange={onChange}
          onBlurRow={onBlurRow}
          onRemove={onRemove}
        />
        <AdapterField
          row={row}
          number={number}
          pending={pending}
          catalog={catalog}
          onChange={onChange}
        />
        <ModeField
          row={row}
          number={number}
          pending={pending}
          adapter={adapter}
          onChange={onChange}
        />
        <ModelField
          row={row}
          number={number}
          pending={pending}
          adapter={adapter}
          onChange={onChange}
        />
        <ReasoningField
          row={row}
          number={number}
          pending={pending}
          adapter={adapter}
          onChange={onChange}
        />
        <FastModeField
          row={row}
          number={number}
          pending={pending}
          adapter={adapter}
          onChange={onChange}
        />
        <StaleRuntimeSettings row={row} pending={pending} adapter={adapter} onChange={onChange} />
      </Stack>
    </div>
  )
}
