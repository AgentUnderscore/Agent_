import type { RoomProfile, RoomProfileSnapshot } from './room'

type ProfileSeed = Pick<
  RoomProfile,
  'id' | 'name' | 'description' | 'instructions' | 'artifactKinds'
> & {
  workspace: Omit<RoomProfile['workspace'], 'location'>
  tools: NonNullable<RoomProfile['tools']>
}

function defineProfile(seed: ProfileSeed): RoomProfile {
  return {
    ...seed,
    workspace: { location: 'app-managed', ...seed.workspace },
    tools: [...seed.tools, { id: 'delegate', scopes: ['room.delegate'], maxRisk: 'draft' }],
    approvals: { requireFor: ['destructive', 'spend'], autoApprove: ['read', 'draft'] },
    budgets: { maxDurationMs: 30 * 60_000 }
  }
}

/**
 * Built-in code-room preset. It is declarative data, not a core room type:
 * per-participant worktree intent with host tools and destructive/spend approvals.
 */
export const CODE_ROOM_PROFILE: RoomProfile = defineProfile({
  id: 'code',
  name: 'Code room',
  description: 'Software work in a project repository with isolated participant workspaces.',
  instructions:
    'Coordinate the room, delegate bounded work, and return concrete artifacts or diffs.',
  workspace: { provider: 'worktree', perParticipant: true, seed: 'repo' },
  tools: [
    { id: 'filesystem', scopes: ['fs.read', 'fs.write'], maxRisk: 'mutate' },
    { id: 'terminal', scopes: ['process.exec'], maxRisk: 'destructive' }
  ],
  artifactKinds: ['text', 'file', 'data', 'diff']
})

/**
 * Built-in content-room preset. It shares one room workspace for drafts and
 * research, keeping durable project files as the canonical library.
 */
export const CONTENT_ROOM_PROFILE: RoomProfile = defineProfile({
  id: 'content',
  name: 'Content room',
  description: 'Shared content, research, and campaign drafting work with artifact handoff.',
  instructions:
    'Keep drafts in the shared room workspace and hand back approved outputs as artifacts.',
  workspace: { provider: 'shared', perParticipant: false, seed: 'template' },
  tools: [{ id: 'browser', scopes: ['external.read', 'external.draft'], maxRisk: 'mutate' }],
  artifactKinds: ['text', 'file', 'data']
})

/** Built-in room profile presets shipped with this build, in display order. */
export const BUILTIN_ROOM_PROFILES: readonly RoomProfile[] = [CODE_ROOM_PROFILE, CONTENT_ROOM_PROFILE]

/** Find one built-in profile preset by id, or null when it is unknown. */
export function findRoomProfile(id: string): RoomProfile | null {
  return BUILTIN_ROOM_PROFILES.find((profile) => profile.id === id) ?? null
}

/** List the built-in profile presets as copies safe for callers to edit. */
export function listRoomProfiles(): RoomProfile[] {
  return BUILTIN_ROOM_PROFILES.map((profile) => structuredClone(profile))
}

/** Deep-clone a profile into the immutable policy snapshot stored on a room. */
export function snapshotRoomProfile(profile: RoomProfile): RoomProfileSnapshot {
  const copy = structuredClone(profile)
  return {
    profileId: copy.id,
    profileName: copy.name,
    ...(copy.instructions ? { instructions: copy.instructions } : {}),
    workspace: copy.workspace,
    tools: copy.tools ?? [],
    approvals: copy.approvals ?? { requireFor: [] },
    budgets: copy.budgets ?? {},
    ...(copy.artifactKinds ? { artifactKinds: copy.artifactKinds } : {})
  }
}
