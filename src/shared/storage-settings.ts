import { z } from 'zod'

/** How a pending storage move treats the chosen target and current data. */
export type StorageMoveKind = 'move' | 'adopt' | 'fresh'

/** Explicit choice when the picked target folder already contains Agent_ data. */
export type StorageExistingChoice = 'use' | 'start-fresh' | 'move'

/** Where the effective storage root came from. */
export type StorageRootSource = 'env' | 'bootstrap' | 'default'

/** One pending move recorded in `storage.json` for the next launch to apply. */
export interface StoragePendingMoveInfo {
  from: string
  to: string
  kind: StorageMoveKind
  archiveTarget: boolean
  requestedAt: number
}

/** Effective storage location and any pending move waiting for a restart. */
export interface StorageInfo {
  current: string
  defaultRoot: string
  source: StorageRootSource
  pendingMove: StoragePendingMoveInfo | null
}

/** What a candidate storage folder contains before requesting a move. */
export interface StorageTargetInspection {
  target: string
  exists: boolean
  hasAppData: boolean
  entries: string[]
}

/** IPC input for inspecting a candidate storage folder. */
export const storageInspectTargetSchema = z.object({
  target: z.string().trim().min(1)
})

/** IPC input for recording a pending storage move. */
export const storageRequestMoveSchema = z.object({
  target: z.string().trim().min(1),
  existingChoice: z.enum(['use', 'start-fresh', 'move']).optional()
})
