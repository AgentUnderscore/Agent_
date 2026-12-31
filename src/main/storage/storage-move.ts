import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path'
import { expandHomePath } from '../home-path'
import { acquireStorageLock } from './storage-lock'
import {
  archiveStorageTarget,
  checkpointStorageDatabases,
  cleanupStorageCopy,
  copyStorageTree,
  restoreArchivedTarget,
  verifyStorageAppDatabase,
  verifyStorageCopy,
  type StorageCopyResult
} from './storage-move-fs'
import {
  probeStorageDirectory,
  readStorageBootstrap,
  resolveStorageRoot,
  STORAGE_ROOT_ENV,
  writeStorageBootstrap,
  type StorageBootstrap,
  type StorageMoveKind,
  type StoragePendingMove
} from './storage-root'

/** Explicit choice when the picked target folder already contains Agent_ data. */
export type StorageExistingChoice = 'use' | 'start-fresh' | 'move'

/** What a folder contains before a storage move is requested. */
export interface StorageTargetInspection {
  target: string
  exists: boolean
  hasAppData: boolean
  entries: string[]
}

/** Result of applying a pending move at the next launch. */
export type StorageMoveOutcome =
  | { status: 'none' }
  | { status: 'adopted'; from: string; to: string }
  | { status: 'fresh'; from: string; to: string; archivedTarget?: string }
  | { status: 'moved'; from: string; to: string; copied: number; archivedTarget?: string }
  | { status: 'failed'; error: string }

/** Storage move validation or execution failure shown to the user. */
export class StorageMoveError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StorageMoveError'
  }
}

const APP_DATA_NAMES = new Set(
  'harness-orchestrator.db harness-orchestrator.db-wal harness-orchestrator.db-shm tools.db tools.db-wal tools.db-shm schedules.db schedules.db-wal schedules.db-shm settings.json credentials.json mcp-refresh.json mcp-proxy-key schedules.json roles.json teams.json projects.json session-forks.json a2ui.json bots chats tools backups harness-workspaces harness-acp'.split(
    ' '
  )
)

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function expandPath(target: string, home: string): string {
  const trimmed = target.trim()
  const expanded = expandHomePath(trimmed, home)
  if (!expanded || !isAbsolute(expanded)) {
    throw new StorageMoveError(`Storage target must be an absolute path: ${target}`)
  }
  return resolve(expanded)
}

/**
 * Resolve symlinks/junctions in a path, including the nearest existing
 * ancestor of a path that does not exist yet, so containment checks compare
 * one canonical form on both sides.
 */
function canonicalPath(value: string): string {
  const resolved = resolve(value)
  let current = resolved
  const tail: string[] = []
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) return resolved
    tail.unshift(basename(current))
    current = parent
  }
  try {
    const real = realpathSync(current)
    return tail.length === 0 ? real : resolve(real, ...tail)
  } catch {
    return resolved
  }
}

function resolveTargetPath(target: string, home: string): string {
  return canonicalPath(expandPath(target, home))
}

function isSameOrInside(parent: string, child: string): boolean {
  const rel = relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function overlaps(left: string, right: string): boolean {
  return isSameOrInside(left, right) || isSameOrInside(right, left)
}

/**
 * When to use: Settings or the move workflow inspects a picked folder to know
 * whether it is missing, empty, or already contains Agent_ app data needing an
 * explicit existing-folder choice.
 */
export function inspectStorageTarget(
  target: string,
  homeDir: string = homedir()
): StorageTargetInspection {
  const resolved = resolveTargetPath(target, homeDir)
  if (!existsSync(resolved)) {
    return { target: resolved, exists: false, hasAppData: false, entries: [] }
  }
  if (!statSync(resolved).isDirectory()) {
    throw new StorageMoveError(`Storage target is not a directory: ${resolved}`)
  }
  const entries = readdirSync(resolved)
    .filter((name) => APP_DATA_NAMES.has(name))
    .sort()
  return { target: resolved, exists: true, hasAppData: entries.length > 0, entries }
}

function pendingMoveKind(choice: StorageExistingChoice | undefined): StorageMoveKind {
  if (choice === 'use') return 'adopt'
  if (choice === 'start-fresh') return 'fresh'
  return 'move'
}

/**
 * When to use: the user chose a new storage folder; validates the target and
 * records a pending move in `storage.json` for the next launch to apply. The
 * current data and pointer stay untouched until that launch succeeds.
 */
export function requestStorageMove(input: {
  userData: string
  target: string
  existingChoice?: StorageExistingChoice
  env?: Record<string, string | undefined>
  homeDir?: string
  now?: () => number
}): StorageBootstrap {
  const home = input.homeDir ?? homedir()
  const now = input.now ?? Date.now
  const env = input.env ?? process.env
  if (env[STORAGE_ROOT_ENV]?.trim()) {
    throw new StorageMoveError(`Storage location is managed by ${STORAGE_ROOT_ENV}`)
  }
  const current = resolveStorageRoot({ userData: input.userData, env, homeDir: home })
  const source = canonicalPath(current.root)
  const target = resolveTargetPath(input.target, home)
  if (overlaps(source, target)) {
    throw new StorageMoveError('Storage target must not overlap the current storage location')
  }
  const existing = readStorageBootstrap(input.userData)
  if (existing?.pendingMove) {
    throw new StorageMoveError('A storage move is already pending; finish or cancel it first')
  }
  const inspection = inspectStorageTarget(target, home)
  if (inspection.hasAppData && !input.existingChoice) {
    throw new StorageMoveError(
      'Target already contains Agent_ data; choose use, start-fresh, or move'
    )
  }
  if (input.existingChoice === 'use' && !inspection.hasAppData) {
    throw new StorageMoveError('Target does not contain Agent_ data to use')
  }
  const kind = pendingMoveKind(input.existingChoice)
  const archiveTarget = inspection.hasAppData && kind !== 'adopt'
  const next: StorageBootstrap = {
    version: 1,
    ...(existing?.storageRoot ? { storageRoot: existing.storageRoot } : {}),
    pendingMove: {
      from: source,
      to: target,
      kind,
      archiveTarget,
      requestedAt: now()
    }
  }
  writeStorageBootstrap(input.userData, next)
  return next
}

/** Clear a pending move without touching the current root or pointer. */
export function cancelPendingStorageMove(userData: string): StorageBootstrap {
  const existing = readStorageBootstrap(userData)
  if (!existing?.pendingMove) return existing ?? { version: 1 }
  const next: StorageBootstrap = {
    version: 1,
    ...(existing.storageRoot ? { storageRoot: existing.storageRoot } : {})
  }
  writeStorageBootstrap(userData, next)
  return next
}

function finishMove(userData: string, target: string): void {
  writeStorageBootstrap(userData, { version: 1, storageRoot: target })
}

function applyAdopt(pending: StoragePendingMove, userData: string, home: string): StorageMoveOutcome {
  const inspection = inspectStorageTarget(pending.to, home)
  if (!inspection.hasAppData) throw new StorageMoveError('Target no longer contains Agent_ data')
  probeStorageDirectory(pending.to, 'storage move target')
  verifyStorageAppDatabase(pending.to)
  finishMove(userData, pending.to)
  return { status: 'adopted', from: pending.from, to: pending.to }
}

function archiveTargetIfNeeded(
  pending: StoragePendingMove,
  home: string,
  stamp: string
): string | undefined {
  const inspection = inspectStorageTarget(pending.to, home)
  if (inspection.hasAppData && !pending.archiveTarget) {
    throw new StorageMoveError('Target now contains Agent_ data; refusing to overwrite it')
  }
  return pending.archiveTarget ? archiveStorageTarget(pending.to, stamp) ?? undefined : undefined
}

function applyFresh(
  pending: StoragePendingMove,
  userData: string,
  home: string,
  stamp: string
): StorageMoveOutcome {
  const archived = archiveTargetIfNeeded(pending, home, stamp)
  try {
    probeStorageDirectory(pending.to, 'storage move target')
    finishMove(userData, pending.to)
  } catch (error) {
    if (archived) {
      try {
        restoreArchivedTarget(archived, pending.to)
      } catch {
        // Keep the original failure; the archived copy still exists on disk.
      }
    }
    throw error
  }
  return {
    status: 'fresh',
    from: pending.from,
    to: pending.to,
    ...(archived ? { archivedTarget: archived } : {})
  }
}

function applyMove(
  pending: StoragePendingMove,
  userData: string,
  home: string,
  stamp: string
): StorageMoveOutcome {
  const archived = archiveTargetIfNeeded(pending, home, stamp)
  let copy: StorageCopyResult | null = null
  try {
    checkpointStorageDatabases(pending.from)
    copy = copyStorageTree(pending.from, pending.to)
    verifyStorageCopy(pending.from, pending.to)
    finishMove(userData, pending.to)
    return {
      status: 'moved',
      from: pending.from,
      to: pending.to,
      copied: copy.files,
      ...(archived ? { archivedTarget: archived } : {})
    }
  } catch (error) {
    if (copy) cleanupStorageCopy(pending.to, copy)
    if (archived) {
      try {
        restoreArchivedTarget(archived, pending.to)
      } catch {
        // Keep the original failure; the archived copy still exists on disk.
      }
    }
    throw error
  }
}

function configuredRoot(bootstrap: StorageBootstrap | null, userData: string, home: string): string {
  if (bootstrap?.storageRoot) return canonicalPath(expandPath(bootstrap.storageRoot, home))
  return canonicalPath(resolve(userData))
}

/**
 * When to use: main startup before services open, or tests; applies a pending
 * move from `storage.json` (move copies current data, adopt switches to
 * existing target data, fresh starts an empty target), verifies copies and
 * atomically switches `storageRoot`. Any failure leaves the pointer/source
 * intact and returns a failed outcome with the error message.
 */
export function completePendingStorageMove(input: {
  userData: string
  env?: Record<string, string | undefined>
  homeDir?: string
  now?: () => number
}): StorageMoveOutcome {
  let bootstrap: StorageBootstrap | null
  try {
    bootstrap = readStorageBootstrap(input.userData)
  } catch (error) {
    return { status: 'failed', error: messageOf(error) }
  }
  const pending = bootstrap?.pendingMove
  if (!pending) return { status: 'none' }
  const env = input.env ?? process.env
  if (env[STORAGE_ROOT_ENV]?.trim()) {
    return {
      status: 'failed',
      error: `Pending storage move cannot run while ${STORAGE_ROOT_ENV} is set`
    }
  }
  let release: (() => void) | undefined
  try {
    const home = input.homeDir ?? homedir()
    const from = canonicalPath(resolve(pending.from))
    const to = resolveTargetPath(pending.to, home)
    if (configuredRoot(bootstrap, input.userData, home) !== from) {
      throw new StorageMoveError('Pending storage move source does not match the current location')
    }
    if (overlaps(from, to)) {
      throw new StorageMoveError('Pending storage target overlaps the source location')
    }
    const moving = pending.kind === 'move'
    if (moving && (!existsSync(from) || !statSync(from).isDirectory())) {
      throw new StorageMoveError(`Storage source location does not exist: ${from}`)
    }
    const resolved: StoragePendingMove = { ...pending, from, to }
    const stamp = new Date((input.now ?? Date.now)()).toISOString().replace(/[:.]/g, '-')
    // Adopt/fresh never read the source, so a missing old drive must not block them.
    if (moving || existsSync(from)) release = acquireStorageLock(from)
    if (pending.kind === 'adopt') return applyAdopt(resolved, input.userData, home)
    if (pending.kind === 'fresh') return applyFresh(resolved, input.userData, home, stamp)
    return applyMove(resolved, input.userData, home, stamp)
  } catch (error) {
    return { status: 'failed', error: messageOf(error) }
  } finally {
    release?.()
  }
}
