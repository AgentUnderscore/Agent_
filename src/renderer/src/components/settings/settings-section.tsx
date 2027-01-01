import { label } from '../../../../shared/labels'
import { Row, Stack, Title, WrapText } from '@/components/common'
import { Button } from '@/components/ui/button'
import { ErrorNote } from './updates-settings-rows'

const FOCUS_BODY_CLASS =
  'min-w-0 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
const FOCUS_STACK_CLASS =
  'flex min-w-0 flex-col gap-2 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50'

/**
 * When to use: class a settings row action button so a long unbroken profile
 * name wraps inside the row instead of widening it.
 */
export const SETTINGS_ROW_ACTION_CLASS =
  'h-auto min-w-0 max-w-full shrink justify-start whitespace-normal wrap-anywhere text-start'

/**
 * When to use: class the inline profile editor form a settings section opens
 * under its divider-separated list.
 */
export const SETTINGS_INLINE_EDITOR_CLASS = 'flex flex-col gap-2 border-t border-border/60 pt-3'

const INFO_ROW_CLASS = {
  harness:
    'grid gap-1 @[480px]/harness:grid-cols-[10rem_1fr] @[480px]/harness:items-baseline @[480px]/harness:gap-3',
  a2a: 'grid gap-1 @[480px]/a2a:grid-cols-[10rem_1fr] @[480px]/a2a:items-baseline @[480px]/a2a:gap-3',
  storage:
    'grid gap-1 @[480px]/storage:grid-cols-[10rem_1fr] @[480px]/storage:items-baseline @[480px]/storage:gap-3',
  memory:
    'grid gap-1 @[480px]/memory:grid-cols-[10rem_1fr] @[480px]/memory:items-baseline @[480px]/memory:gap-3'
} as const

/**
 * Bordered section card shared by the settings pages: a title above a short
 * vertical stack of rows.
 * @primitive Settings section card.
 */
export function SettingsSection({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section aria-label={title} className="rounded-lg border border-border p-4">
      <Title as="h2" className="mb-3">
        {title}
      </Title>
      <div className="flex flex-col gap-2 text-sm">{children}</div>
    </section>
  )
}

/**
 * When to use: framing a settings section that owns a container query and a focusable status region.
 * @primitive Focusable settings section wrapper.
 */
export function SettingsFocusSection({
  title,
  containerClass,
  focusRef,
  stacked = false,
  announcement,
  children
}: {
  title: string
  containerClass: string
  focusRef: React.RefObject<HTMLDivElement | null>
  stacked?: boolean
  announcement?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className={containerClass}>
      <SettingsSection title={title}>
        <div
          ref={focusRef}
          tabIndex={-1}
          aria-label={title}
          className={stacked ? FOCUS_STACK_CLASS : FOCUS_BODY_CLASS}
        >
          {children}
        </div>
        {announcement !== undefined ? (
          <div aria-live="polite" aria-atomic="true" className="sr-only">
            {announcement}
          </div>
        ) : null}
      </SettingsSection>
    </div>
  )
}

/**
 * When to use: rendering the save and secondary (discard or cancel) buttons of an editable settings section.
 * @primitive Settings save and secondary action buttons.
 */
export function SettingsSaveActions({
  saving,
  saveDisabled,
  secondaryDisabled,
  secondaryBusy = false,
  saveLabel,
  savingLabel,
  secondaryLabel,
  saveRef,
  onSave,
  onSecondary
}: {
  saving: boolean
  saveDisabled: boolean
  secondaryDisabled: boolean
  secondaryBusy?: boolean
  saveLabel: string
  savingLabel: string
  secondaryLabel: string
  /** Lets a caller return focus to Save after a confirmation closes. */
  saveRef?: React.Ref<HTMLButtonElement>
  onSave: () => Promise<void> | void
  onSecondary: () => Promise<void> | void
}): React.JSX.Element {
  return (
    <>
      <Button
        ref={saveRef}
        type="button"
        size="sm"
        disabled={saveDisabled}
        aria-busy={saving || undefined}
        onClick={() => void onSave()}
      >
        {saving ? savingLabel : saveLabel}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={secondaryDisabled}
        aria-busy={secondaryBusy || undefined}
        onClick={() => void onSecondary()}
      >
        {secondaryLabel}
      </Button>
    </>
  )
}

/**
 * When to use: showing a settings section's load failure with its detail and
 * the Retry button that keeps focus handoff while the section reloads.
 * @primitive Settings load failure with Retry.
 */
export function SettingsLoadFailure({
  text,
  detail,
  retryRef,
  onRetry
}: {
  text: string
  detail: string | null
  retryRef: React.RefObject<HTMLButtonElement | null>
  onRetry: () => void
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      <ErrorNote text={text} detail={detail} />
      <Row wrap>
        <Button ref={retryRef} type="button" variant="outline" size="sm" onClick={onRetry}>
          {label('settings.updates.retry')}
        </Button>
      </Row>
    </Stack>
  )
}

/**
 * When to use: rendering one profile row's Edit and Remove actions so a long
 * unbroken name wraps inside the row instead of widening it.
 * @primitive Settings row edit and remove actions.
 */
export function SettingsRowActions({
  editLabel,
  removeLabel,
  disabled,
  editRef,
  onEdit,
  onRemove
}: {
  editLabel: string
  removeLabel: string
  disabled: boolean
  editRef: React.Ref<HTMLButtonElement>
  onEdit: () => void
  onRemove: () => void
}): React.JSX.Element {
  return (
    <Row wrap className="min-w-0">
      <Button
        ref={editRef}
        type="button"
        variant="outline"
        size="sm"
        className={SETTINGS_ROW_ACTION_CLASS}
        disabled={disabled}
        onClick={onEdit}
      >
        <span className="min-w-0">{editLabel}</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={SETTINGS_ROW_ACTION_CLASS}
        disabled={disabled}
        onClick={onRemove}
      >
        <span className="min-w-0">{removeLabel}</span>
      </Button>
    </Row>
  )
}

/**
 * When to use: showing one labelled value row inside a settings section.
 * @primitive Labelled settings info row.
 */
export function InfoRow({
  title,
  container = 'harness',
  children
}: {
  title: string
  container?: keyof typeof INFO_ROW_CLASS
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className={INFO_ROW_CLASS[container]}>
      <span className="text-muted-foreground">{title}</span>
      <WrapText as="span">{children}</WrapText>
    </div>
  )
}
