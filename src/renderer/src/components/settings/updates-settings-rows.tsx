import { useId, useRef, useState } from 'react'
import { label } from '../../../../shared/labels'
import {
  MAX_UPDATE_INTERVAL_MINUTES,
  MIN_UPDATE_INTERVAL_MINUTES,
  type UpdateChannel,
  type UpdatePreferenceField,
  type UpdateSettingsPatch
} from '../../../../shared/update'
import { HintText, MetaText, SelectField, ToggleSwitch, WrapText } from '@/components/common'
import type { SelectOption } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { UpdateProgress } from '@/components/updates/update-progress'
import { SettingsRow } from './settings-row'

/** Visible update status text, live announcement and supplemental detail. */
export interface StatusView {
  text: string
  announce: string
  error: boolean
  downloading: boolean
  percent: number | null
  version: string | null
  message: string | null
}

const CHANNEL_OPTIONS: SelectOption[] = [
  { value: 'stable', label: label('settings.updates.channelStable') },
  { value: 'prerelease', label: label('settings.updates.channelPrerelease') }
]

function parseInterval(raw: string): number | null {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_UPDATE_INTERVAL_MINUTES ||
    parsed > MAX_UPDATE_INTERVAL_MINUTES
  ) {
    return null
  }
  return parsed
}

function RowShell({ id, children }: { id?: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div id={id} className="[&>div]:flex-col @[480px]/updates:[&>div]:flex-row">
      {children}
    </div>
  )
}

/** Read-only label-and-value row that stacks below 480px. */
export function ValueRow({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <RowShell>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 font-medium">{title}</div>
        <div className="min-w-0">{children}</div>
      </div>
    </RowShell>
  )
}

/** Inline danger alert with a localized primary message and optional technical detail. */
export function ErrorNote({
  id,
  text,
  detail
}: {
  id?: string
  text: string
  detail?: string | null
}): React.JSX.Element {
  const trimmed = detail?.trim() ?? ''
  return (
    <WrapText as="div" id={id} role="alert">
      <span className="text-destructive">{text}</span>
      {trimmed ? (
        <HintText tone="danger" className="p-0">
          {trimmed}
        </HintText>
      ) : null}
    </WrapText>
  )
}

function SaveError({ id, visible }: { id?: string; visible: boolean }): React.JSX.Element | null {
  return visible ? <ErrorNote id={id} text={label('settings.updates.saveError')} /> : null
}

interface PreferenceRowBase {
  field: UpdatePreferenceField
  loaded: boolean
  pending: UpdatePreferenceField | null
  error: UpdatePreferenceField | null
}

function PreferenceRow({
  field,
  error,
  title,
  detail,
  children
}: {
  field: UpdatePreferenceField
  error: UpdatePreferenceField | null
  title: string
  detail: string
  children: (descriptionId: string) => React.ReactNode
}): React.JSX.Element {
  const id = useId()
  const descriptionId = `${id}-description`
  return (
    <>
      <RowShell id={descriptionId}>
        <SettingsRow title={title} detail={detail}>
          {children(descriptionId)}
        </SettingsRow>
      </RowShell>
      <SaveError visible={error === field} />
    </>
  )
}

/** Update status row with mapped text, progress, target version and error detail. */
export function StatusRow({
  view,
  onRetry,
  retryDisabled = false,
  statusRef,
  retryRef
}: {
  view: StatusView
  onRetry?: () => void
  retryDisabled?: boolean
  statusRef?: React.RefObject<HTMLDivElement | null>
  retryRef?: React.RefObject<HTMLButtonElement | null>
}): React.JSX.Element {
  return (
    <ValueRow title={label('settings.updates.status')}>
      <div
        ref={statusRef}
        tabIndex={-1}
        aria-label={label('settings.updates.status')}
        className="flex min-w-0 flex-col gap-1 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {view.error ? (
          <ErrorNote text={view.text} detail={view.message} />
        ) : (
          <span>{view.text}</span>
        )}
        <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {view.announce}
        </span>
        {onRetry ? (
          <Button
            ref={retryRef}
            variant="outline"
            size="sm"
            disabled={retryDisabled}
            onClick={onRetry}
          >
            {label('settings.updates.retry')}
          </Button>
        ) : null}
        {view.downloading ? <UpdateProgress percent={view.percent} /> : null}
        {view.version ? (
          <MetaText as="p" wrap>
            {label('settings.updates.targetVersion', { version: view.version })}
          </MetaText>
        ) : null}
      </div>
    </ValueRow>
  )
}

/** Update-channel select row; saves immediately on change. */
export function ChannelRow({
  field,
  value,
  loaded,
  pending,
  error,
  locked,
  onChange
}: PreferenceRowBase & {
  value: UpdateChannel
  locked: boolean
  onChange: (channel: UpdateChannel) => void
}): React.JSX.Element {
  return (
    <PreferenceRow
      field={field}
      error={error}
      title={label('settings.updates.channel')}
      detail={
        locked ? label('settings.updates.channelBusy') : label('settings.updates.channelDetail')
      }
    >
      {(descriptionId) => (
        <SelectField
          size="sm"
          value={loaded ? value : ''}
          disabled={!loaded || pending !== null || locked}
          ariaLabel={label('settings.updates.channel')}
          describedBy={descriptionId}
          className="w-48 max-w-full"
          options={CHANNEL_OPTIONS}
          onChange={(next) => {
            if (next === 'stable' || next === 'prerelease') onChange(next)
          }}
        />
      )}
    </PreferenceRow>
  )
}

/** Automatic update check switch row. */
export function AutoCheckRow({
  field,
  checked,
  loaded,
  pending,
  error,
  onChange
}: PreferenceRowBase & {
  checked: boolean
  onChange: () => void
}): React.JSX.Element {
  return (
    <PreferenceRow
      field={field}
      error={error}
      title={label('settings.updates.autoCheck')}
      detail={label('settings.updates.autoCheckDetail')}
    >
      {(descriptionId) => (
        <ToggleSwitch
          checked={loaded && checked}
          disabled={!loaded || pending !== null}
          labelText={label('settings.updates.autoCheck')}
          describedBy={descriptionId}
          onChange={onChange}
        />
      )}
    </PreferenceRow>
  )
}

/** Check-interval input row with a validated string draft. */
export function IntervalRow({
  field,
  minutes,
  autoCheck,
  loaded,
  pending,
  error,
  save
}: {
  field: UpdatePreferenceField
  minutes: number
  autoCheck: boolean
  loaded: boolean
  pending: UpdatePreferenceField | null
  error: UpdatePreferenceField | null
  save: (field: UpdatePreferenceField, patch: UpdateSettingsPatch) => Promise<boolean>
}): React.JSX.Element {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const inFlight = useRef(false)
  const descriptionId = `${id}-description`
  const errorId = `${id}-interval-error`
  const saveErrorId = `${id}-save-error`
  const saveError = error === field
  const inputDisabled = !loaded || !autoCheck || pending !== null
  const value = loaded ? (draft ?? String(minutes)) : ''

  const commit = (): void => {
    if (inputDisabled || inFlight.current) return
    const parsed = parseInterval(draft ?? String(minutes))
    if (parsed === null) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    if (parsed === minutes) {
      setDraft(null)
      return
    }
    inFlight.current = true
    void (async () => {
      await save(field, { intervalMinutes: parsed })
      inFlight.current = false
      setDraft(null)
    })()
  }

  const describedBy = [descriptionId, invalid ? errorId : null, saveError ? saveErrorId : null]
    .filter(Boolean)
    .join(' ')

  return (
    <>
      <RowShell id={descriptionId}>
        <SettingsRow
          title={label('settings.updates.interval')}
          detail={label('settings.updates.intervalDetail')}
        >
          <Input
            type="number"
            inputMode="numeric"
            min={MIN_UPDATE_INTERVAL_MINUTES}
            max={MAX_UPDATE_INTERVAL_MINUTES}
            step={1}
            value={value}
            disabled={inputDisabled}
            aria-label={label('settings.updates.interval')}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            className="w-28 max-w-full shrink-0"
            onChange={(event) => {
              setDraft(event.target.value)
              setInvalid(false)
            }}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              commit()
            }}
          />
        </SettingsRow>
      </RowShell>
      {invalid ? <ErrorNote id={errorId} text={label('settings.updates.intervalInvalid')} /> : null}
      <SaveError id={saveErrorId} visible={saveError} />
    </>
  )
}
