import { useEffect } from 'react'
import { cn } from 'cn'
import { label } from '../../../../shared/labels'
import { HintText, MetaText, PageColumn, PageHeader, Stack } from '@/components/common'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/stores/app-store'
import { useRoomsStore } from '@/stores/rooms-store'
import { RoomComposer } from './room-composer'
import { RoomCreateDialog } from './room-create-dialog'
import { RoomDetail } from './room-detail'
import type { RoomSnapshot } from '../../../../shared/harness/room'

function ErrorState({
  message,
  actionLabel,
  onAction
}: {
  message: string
  actionLabel: string
  onAction: () => void
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      <div role="alert">
        <HintText tone="danger" className="p-0">
          {message}
        </HintText>
      </div>
      <div>
        <Button variant="outline" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      </div>
    </Stack>
  )
}

function MissingState({ onRefresh }: { onRefresh: () => void }): React.JSX.Element {
  return (
    <Stack gap={2}>
      <HintText>{label('rooms.missing')}</HintText>
      <div>
        <Button variant="outline" size="sm" onClick={onRefresh}>
          {label('rooms.refresh')}
        </Button>
      </div>
    </Stack>
  )
}

function RoomBody({
  selectedRoomId,
  snapshot,
  loading,
  error,
  missing,
  onRefreshRooms,
  onRetrySnapshot
}: {
  selectedRoomId: string | null
  snapshot: RoomSnapshot | null
  loading: boolean
  error: string | null
  missing: boolean
  onRefreshRooms: () => void
  onRetrySnapshot: () => void
}): React.JSX.Element {
  if (selectedRoomId === null) return <HintText>{label('rooms.select')}</HintText>
  if (missing) return <MissingState onRefresh={onRefreshRooms} />
  if (loading && snapshot === null) {
    return (
      <p role="status">
        <MetaText>{label('rooms.detailLoading')}</MetaText>
      </p>
    )
  }
  if (error && snapshot === null) {
    return (
      <ErrorState message={error} actionLabel={label('rooms.retry')} onAction={onRetrySnapshot} />
    )
  }
  if (snapshot) {
    return (
      <Stack gap={4}>
        {error ? (
          <ErrorState
            message={error}
            actionLabel={label('rooms.retry')}
            onAction={onRetrySnapshot}
          />
        ) : null}
        <RoomDetail snapshot={snapshot} />
      </Stack>
    )
  }
  return <MissingState onRefresh={onRefreshRooms} />
}

/** Host the peer rooms page: lifecycle subscription, create dialog and live region. */
export function RoomsManager(): React.JSX.Element {
  const orchestrator = useAppStore((state) => state.harnessOrchestrator)
  const selectedRoomId = useRoomsStore((state) => state.selectedRoomId)
  const snapshot = useRoomsStore((state) => state.snapshot)
  const snapshotLoading = useRoomsStore((state) => state.snapshotLoading)
  const snapshotError = useRoomsStore((state) => state.snapshotError)
  const snapshotMissing = useRoomsStore((state) => state.snapshotMissing)
  const createOpen = useRoomsStore((state) => state.createOpen)
  const liveMessage = useRoomsStore((state) => state.liveMessage)
  const liveRevision = useRoomsStore((state) => state.liveRevision)
  const setCreateOpen = useRoomsStore((state) => state.setCreateOpen)
  const refreshRooms = useRoomsStore((state) => state.refreshRooms)
  const refreshSnapshot = useRoomsStore((state) => state.refreshSnapshot)

  useEffect(() => {
    if (!orchestrator) return
    const store = useRoomsStore.getState()
    store.start()
    return () => store.stop()
  }, [orchestrator])

  const activeSnapshot = snapshot && snapshot.room.id === selectedRoomId ? snapshot : null

  return (
    <PageColumn>
      <PageHeader title={label('rooms.title')} description={label('module.rooms.detail')} />
      <div className={cn('min-h-0 flex-1 overflow-y-auto px-6 py-6')}>
        <div className="mx-auto w-full max-w-3xl">
          <RoomBody
            selectedRoomId={selectedRoomId}
            snapshot={activeSnapshot}
            loading={snapshotLoading}
            error={snapshotError}
            missing={snapshotMissing}
            onRefreshRooms={() => void refreshRooms()}
            onRetrySnapshot={() => void refreshSnapshot()}
          />
        </div>
      </div>
      {selectedRoomId && activeSnapshot ? (
        <RoomComposer roomId={selectedRoomId} participants={activeSnapshot.participants} />
      ) : null}
      <RoomCreateDialog open={createOpen} onOpenChange={setCreateOpen} />
      <p role="status" aria-live="polite" className="sr-only">
        <span key={liveRevision}>{liveMessage ?? ''}</span>
      </p>
    </PageColumn>
  )
}
