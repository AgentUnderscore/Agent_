import { Badge } from '@/components/ui/badge'
import { useAppStore } from '@/stores/app-store'
import { cn } from 'cn'

/** Show whether the OpenCode service is connected. */
export function ConnectionBadge(): React.JSX.Element {
  const status = useAppStore((state) => state.status)

  return (
    <Badge variant="outline" aria-label={status.status} className="gap-1.5 font-normal">
      <span
        aria-hidden
        className={cn(
          'size-1.5 rounded-full',
          status.status === 'connected'
            ? 'bg-primary'
            : status.status === 'starting'
              ? 'bg-warning'
              : 'bg-destructive'
        )}
      />
      <span className="@max-[400px]/chat-header:hidden">{status.status}</span>
    </Badge>
  )
}
