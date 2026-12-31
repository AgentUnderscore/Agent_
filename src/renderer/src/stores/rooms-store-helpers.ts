import { label } from '../../../shared/labels'
import type { PostRoomMessageResult, Room } from '../../../shared/harness/room'

/** Remove one room's composer draft without mutating the input map. */
export function withoutDraft(
  drafts: Record<string, string>,
  roomId: string
): Record<string, string> {
  if (!(roomId in drafts)) return drafts
  const next = { ...drafts }
  delete next[roomId]
  return next
}

/** Insert or replace one room in the loaded room list. */
export function upsertRoom(list: Room[] | null, room: Room): Room[] {
  if (!list) return [room]
  return list.some((item) => item.id === room.id)
    ? list.map((item) => (item.id === room.id ? room : item))
    : [...list, room]
}

/** Unique failed participant handles from a post result. */
export function uniqueFailureHandles(
  failures: NonNullable<PostRoomMessageResult['failures']>
): string[] {
  return [...new Set(failures.map((failure) => failure.handle))]
}

/** Localized post failure copy for partial and total failures. */
export function failureMessage(
  result: PostRoomMessageResult,
  failures: NonNullable<PostRoomMessageResult['failures']>
): string {
  const handles = uniqueFailureHandles(failures).join(', ')
  const errors = [...new Set(failures.map((failure) => failure.error))].join('; ')
  const accepted = result.taskIds.length > 0 || result.messages.length > 0
  return label(accepted ? 'rooms.composer.partialError' : 'rooms.composer.allFailed', {
    handles,
    error: errors
  })
}
