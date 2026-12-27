import { PlusIcon } from 'lucide-react'
import { cn } from 'cn'

/** Responsive grid for settings cards. */
export function CardGrid({
  children,
  className
}: {
  children: React.ReactNode
  className?: string
}): React.JSX.Element {
  return (
    <div className={cn('grid gap-3 @lg:grid-cols-2 @2xl:grid-cols-3', className)}>{children}</div>
  )
}

const CARD_CHROME =
  'flex min-h-24 w-full min-w-0 rounded-xl border border-border bg-card p-4 text-left'
const CARD_BUTTON =
  'group items-start gap-3 transition-colors outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50'

type SettingsCardProps = {
  id?: string
  className?: string
  busy?: boolean
  children: React.ReactNode
} & (
  | {
      variant?: 'button'
      onClick: () => void
      disabled?: boolean
      pressed?: boolean
      ariaLabel?: string
      ariaDescribedBy?: string
    }
  | { variant: 'static' }
)

/**
 * A settings card: a button that opens an item's detail panel, or a static
 * container for cards that hold their own controls.
 */
export function SettingsCard(props: SettingsCardProps): React.JSX.Element {
  const { id, className, busy, children } = props

  if (props.variant === 'static') {
    return (
      <div
        id={id}
        aria-busy={busy || undefined}
        className={cn(CARD_CHROME, 'flex-col gap-3', className)}
      >
        {children}
      </div>
    )
  }

  return (
    <button
      id={id}
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      aria-pressed={props.pressed}
      aria-label={props.ariaLabel}
      aria-describedby={props.ariaDescribedBy}
      aria-busy={busy || undefined}
      className={cn(CARD_CHROME, CARD_BUTTON, className)}
    >
      {children}
    </button>
  )
}

/** Dashed grid card that creates a new item. */
export function AddCard({
  id,
  label,
  onClick
}: {
  id?: string
  label: string
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      id={id}
      type="button"
      onClick={onClick}
      className="flex min-h-24 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border text-sm text-muted-foreground transition-colors outline-none hover:bg-muted/40 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <PlusIcon className="size-5" />
      {label}
    </button>
  )
}
