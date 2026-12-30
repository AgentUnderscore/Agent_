import { describe, expect, it } from 'vitest'
import {
  CODE_ROOM_PROFILE,
  CONTENT_ROOM_PROFILE,
  findRoomProfile,
  listRoomProfiles,
  snapshotRoomProfile
} from './profiles'
import type { RoomProfile } from './room'

describe('room profile presets', () => {
  it('ships code and content presets as declarative data', () => {
    expect(CODE_ROOM_PROFILE.workspace).toMatchObject({
      provider: 'worktree',
      perParticipant: true
    })
    expect(CONTENT_ROOM_PROFILE.workspace).toMatchObject({
      provider: 'shared',
      perParticipant: false
    })
    expect(findRoomProfile('code')).toEqual(CODE_ROOM_PROFILE)
    expect(findRoomProfile('content')).toEqual(CONTENT_ROOM_PROFILE)
    expect(findRoomProfile('missing')).toBeNull()
  })

  it('returns editable copies from listRoomProfiles', () => {
    const profiles = listRoomProfiles()
    profiles[0]!.name = 'Changed'
    expect(CODE_ROOM_PROFILE.name).not.toBe('Changed')
    expect(listRoomProfiles()).toHaveLength(2)
  })

  it('snapshots a profile with defaults and deep-cloned policy', () => {
    const profile: RoomProfile = {
      id: 'custom',
      name: 'Custom room',
      workspace: { provider: 'shared' },
      tools: [{ id: 'files', scopes: ['fs.read'] }]
    }
    const snapshot = snapshotRoomProfile(profile)
    profile.tools![0]!.scopes.push('fs.write')
    profile.workspace.provider = 'none'

    expect(snapshot).toEqual({
      profileId: 'custom',
      profileName: 'Custom room',
      workspace: { provider: 'shared' },
      tools: [{ id: 'files', scopes: ['fs.read'] }],
      approvals: { requireFor: [] },
      budgets: {}
    })
  })
})
