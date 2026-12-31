import { label } from '../../../../shared/labels'
import type { StorageMoveKind, StoragePendingMoveInfo } from '../../../../shared/storage-settings'
import type { StorageOperation } from '@/stores/app-state'
import { Row, Title } from '@/components/common'
import { Button } from '@/components/ui/button'
import { InfoRow } from './settings-section'
import { StoragePath } from './storage-path'
import { ErrorNote } from './updates-settings-rows'

function outcomeLabel(kind: StorageMoveKind): string {
  if (kind === 'adopt') return label('settings.storage.pendingAdopt')
  if (kind === 'fresh') return label('settings.storage.pendingFresh')
  return label('settings.storage.pendingMove')
}

/**
 * When to use: a storage move is recorded for the next launch and the page
 * shows its from/to paths, outcome and restart or cancel actions.
 */
export function StoragePendingMove({
  pending,
  envOverride,
  busy,
  operation,
  error,
  headingRef,
  onRestart,
  onCancel
}: {
  pending: StoragePendingMoveInfo
  envOverride: boolean
  busy: boolean
  operation: StorageOperation | null
  error: string | null
  headingRef: React.RefObject<HTMLDivElement | null>
  onRestart: () => void
  onCancel: () => void
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div
        ref={headingRef}
        tabIndex={-1}
        aria-label={label('settings.storage.pendingTitle')}
        className="min-w-0 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Title as="h3">{label('settings.storage.pendingTitle')}</Title>
      </div>
      <InfoRow title={label('settings.storage.pendingFrom')} container="storage">
        <StoragePath>{pending.from}</StoragePath>
      </InfoRow>
      <InfoRow title={label('settings.storage.pendingTo')} container="storage">
        <StoragePath>{pending.to}</StoragePath>
      </InfoRow>
      <p>{outcomeLabel(pending.kind)}</p>
      <p>
        {pending.archiveTarget
          ? label('settings.storage.pendingArchive')
          : label('settings.storage.pendingNoArchive')}
      </p>
      <p className="text-muted-foreground">{label('settings.storage.pendingSafety')}</p>
      {error !== null ? <ErrorNote text={error} /> : null}
      <Row wrap>
        {!envOverride ? (
          <Button
            type="button"
            size="sm"
            disabled={busy}
            aria-busy={operation === 'restart' || undefined}
            onClick={onRestart}
          >
            {label(
              operation === 'restart' ? 'settings.storage.restarting' : 'settings.storage.restart'
            )}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          aria-busy={operation === 'cancel' || undefined}
          onClick={onCancel}
        >
          {label(
            operation === 'cancel' ? 'settings.storage.cancelling' : 'settings.storage.cancelMove'
          )}
        </Button>
      </Row>
    </div>
  )
}
