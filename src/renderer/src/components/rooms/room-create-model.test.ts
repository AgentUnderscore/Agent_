import { describe, expect, it } from 'vitest'
import { label } from '../../../../shared/labels'
import { CODE_ROOM_PROFILE, CONTENT_ROOM_PROFILE } from '../../../../shared/harness/profiles'
import { folderValidation, profileRequiresFolder } from './room-create-validation'

describe('folder requirement', () => {
  it('derives the requirement from the profile workspace provider', () => {
    expect(profileRequiresFolder(CODE_ROOM_PROFILE)).toBe(true)
    expect(profileRequiresFolder(CONTENT_ROOM_PROFILE)).toBe(false)
    expect(profileRequiresFolder(undefined)).toBe(false)
  })

  it('returns the required error only after interaction and keeps the length error', () => {
    expect(folderValidation('', true, false, false)).toEqual({ error: null, missing: true })
    expect(folderValidation('', true, true, false)).toEqual({
      error: label('rooms.create.folderRequired'),
      missing: true
    })
    expect(folderValidation('f'.repeat(1001), false, false, false).error).toBe(
      label('rooms.create.folderTooLong')
    )
  })
})
