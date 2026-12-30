import { PlusIcon } from 'lucide-react'
import { cn } from 'cn'
import { label } from '../../../../shared/labels'
import type { Room } from '../../../../shared/harness/room'
import { HintText, MetaText, Stack } from '@/components/common'
import { Button } from '@/components/ui/button'
import { SidebarGroup } from '@/components/ui/sidebar'
import { SidebarActionGroup } from '@/components/shell/sidebar-action-group'
import { useRoomsStore } from '@/stores/rooms-store'

function RoomRows({
  rooms,
  selectedRoomId,
  onSelect
}: {
  rooms: Room[]
  selectedRoomId: string | null
  onSelect: (roomId: string) => void
}): React.JSX.Element {
  return (
    <Stack as="ul" gap={1}>
      {rooms.map((room) => {
        const selected = room.id === selectedRoomId
        const skin = selected ? 'border-border bg-muted' : 'border-transparent'
        return (
          <li key={room.id}>
            <button
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(room.id)}
              className={`flex w-full min-w-0 items-center rounded-lg border px-3 py-2 text-start outline-none transition-colors hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 ${skin}`}
            >
              <span className="truncate text-sm">{room.name}</span>
            </button>
          </li>
        )
      })}
    </Stack>
  )
}

function RoomsListBody({
  rooms,
  loading,
  error,
  selectedRoomId,
  onSelect,
  onRetry
}: {
  rooms: Room[] | null
  loading: boolean
  error: string | null
  selectedRoomId: string | null
  onSelect: (roomId: string) => void
  onRetry: () => void
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      {error ? (
        <>
          <div role="alert">
            <HintText tone="danger" className="p-0">
              {error}
            </HintText>
          </div>
          <div>
            <Button variant="outline" size="sm" onClick={onRetry}>
              {label('rooms.retry')}
            </Button>
          </div>
        </>
      ) : null}
      {loading && rooms === null ? (
        <p role="status">
          <MetaText>{label('rooms.loading')}</MetaText>
        </p>
      ) : null}
      {rooms !== null && rooms.length === 0 && !error ? (
        <MetaText>{label('rooms.empty')}</MetaText>
      ) : null}
      {rooms !== null && rooms.length > 0 ? (
        <RoomRows rooms={rooms} selectedRoomId={selectedRoomId} onSelect={onSelect} />
      ) : null}
    </Stack>
  )
}

/**
 * Sidebar list of peer rooms and the New room action.
 * @surface view.rooms - Browse and select peer rooms.
 */
export function RoomsView(): React.JSX.Element {
  const rooms = useRoomsStore((state) => state.rooms)
  const loading = useRoomsStore((state) => state.roomsLoading)
  const error = useRoomsStore((state) => state.roomsError)
  const selectedRoomId = useRoomsStore((state) => state.selectedRoomId)
  const setCreateOpen = useRoomsStore((state) => state.setCreateOpen)
  const selectRoom = useRoomsStore((state) => state.selectRoom)
  const refreshRooms = useRoomsStore((state) => state.refreshRooms)

  return (
    <Stack gap={0} className={cn('min-h-0 flex-1')}>
      <SidebarActionGroup
        groupLabel={label('module.rooms.name')}
        actionLabel={label('rooms.new')}
        icon={<PlusIcon />}
        onClick={() => setCreateOpen(true)}
      />
      <SidebarGroup className={cn('min-h-0 flex-1 overflow-y-auto')}>
        <RoomsListBody
          rooms={rooms}
          loading={loading}
          error={error}
          selectedRoomId={selectedRoomId}
          onSelect={selectRoom}
          onRetry={() => void refreshRooms()}
        />
      </SidebarGroup>
    </Stack>
  )
}
