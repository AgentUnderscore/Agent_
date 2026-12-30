import { cn } from 'cn'
import { label } from '../../../../shared/labels'

/** Labelled automatic-update download progress track; indeterminate when percent is null. */
export function UpdateProgress({
  percent,
  className
}: {
  percent: number | null
  className?: string
}): React.JSX.Element {
  return (
    <div
      role="progressbar"
      aria-label={label('updates.toast.progress')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      className={cn('h-2 w-full overflow-hidden rounded-full bg-muted', className)}
    >
      <div
        className={cn(
          'h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none',
          percent === null && 'w-1/3 animate-pulse motion-reduce:animate-none'
        )}
        style={percent === null ? undefined : { width: `${percent}%` }}
      />
    </div>
  )
}
