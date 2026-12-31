import { useId } from 'react'
import { label, type LabelKey } from '../../../../shared/labels'
import type {
  StorageExistingChoice,
  StorageTargetInspection
} from '../../../../shared/storage-settings'
import { Row, Title } from '@/components/common'
import { Button } from '@/components/ui/button'
import { InfoRow } from './settings-section'
import { StoragePath } from './storage-path'
import { ErrorNote } from './updates-settings-rows'

const CHOICES: ReadonlyArray<{
  value: StorageExistingChoice
  title: LabelKey
  detail: LabelKey
}> = [
  { value: 'use', title: 'settings.storage.choiceUse', detail: 'settings.storage.choiceUseDetail' },
  {
    value: 'start-fresh',
    title: 'settings.storage.choiceFresh',
    detail: 'settings.storage.choiceFreshDetail'
  },
  {
    value: 'move',
    title: 'settings.storage.choiceMove',
    detail: 'settings.storage.choiceMoveDetail'
  }
]

function ChoiceRow({
  baseId,
  name,
  value,
  title,
  detail,
  checked,
  disabled,
  onSelect
}: {
  baseId: string
  name: string
  value: StorageExistingChoice
  title: string
  detail: string
  checked: boolean
  disabled: boolean
  onSelect: (value: StorageExistingChoice) => void
}): React.JSX.Element {
  const inputId = `${baseId}-${value}`
  const detailId = `${inputId}-detail`
  return (
    <label
      htmlFor={inputId}
      className="flex items-start gap-2 border-b border-border/60 py-2 last:border-b-0"
    >
      <input
        id={inputId}
        type="radio"
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        aria-label={title}
        aria-describedby={detailId}
        onChange={() => onSelect(value)}
        className="mt-1 size-4 shrink-0 accent-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
      />
      <span className="min-w-0">
        <span className="block font-medium">{title}</span>
        <span id={detailId} className="block text-muted-foreground">
          {detail}
        </span>
      </span>
    </label>
  )
}

/**
 * When to use: the picked storage folder already holds Agent_ data, so the user
 * picks use, start fresh or move inline before any write.
 */
export function StorageChoice({
  inspection,
  selected,
  stale,
  busy,
  error,
  headingRef,
  onSelect,
  onContinue,
  onCancel
}: {
  inspection: StorageTargetInspection
  selected: StorageExistingChoice | null
  stale: boolean
  busy: boolean
  error: string | null
  headingRef: React.RefObject<HTMLDivElement | null>
  onSelect: (choice: StorageExistingChoice) => void
  onContinue: () => void
  onCancel: () => void
}): React.JSX.Element {
  const baseId = useId()
  const headingId = `${baseId}-title`
  const name = `${baseId}-existing`
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div
        ref={headingRef}
        tabIndex={-1}
        aria-label={label('settings.storage.choiceTitle')}
        className="min-w-0 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Title as="h3" id={headingId}>
          {label('settings.storage.choiceTitle')}
        </Title>
      </div>
      <InfoRow title={label('settings.storage.choiceFolder')} container="storage">
        <StoragePath>{inspection.target}</StoragePath>
      </InfoRow>
      <p className="text-muted-foreground">{label('settings.storage.choicePrompt')}</p>
      <div role="radiogroup" aria-labelledby={headingId} className="flex flex-col">
        {CHOICES.map((choice) => (
          <ChoiceRow
            key={choice.value}
            baseId={baseId}
            name={name}
            value={choice.value}
            title={label(choice.title)}
            detail={label(choice.detail)}
            checked={selected === choice.value}
            disabled={busy}
            onSelect={onSelect}
          />
        ))}
      </div>
      {error !== null ? <ErrorNote text={error} /> : null}
      <Row wrap>
        <Button
          type="button"
          size="sm"
          disabled={busy || selected === null}
          aria-busy={busy || undefined}
          onClick={onContinue}
        >
          {label(stale ? 'settings.storage.checkAgain' : 'settings.storage.continue')}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onCancel}>
          {label('settings.storage.cancelChoice')}
        </Button>
      </Row>
    </div>
  )
}
