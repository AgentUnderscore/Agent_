import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { z } from 'zod'
import { expandHomePath } from '../home-path'

/** Bootstrap file kept in OS userData that points at the configurable storage root. */
export const STORAGE_BOOTSTRAP_FILE = 'storage.json'

/** Environment override used by dev, tests and the future headless runner. */
export const STORAGE_ROOT_ENV = 'AGENT_STORAGE_ROOT'

/** How a pending storage move treats the chosen target and current data. */
export type StorageMoveKind = 'move' | 'adopt' | 'fresh'

/** One pending move recorded in `storage.json` for the next launch to apply. */
export interface StoragePendingMove {
  from: string
  to: string
  kind: StorageMoveKind
  archiveTarget: boolean
  requestedAt: number
}

const pendingMoveSchema = z.object({
  from: z.string().trim().min(1),
  to: z.string().trim().min(1),
  kind: z.enum(['move', 'adopt', 'fresh']),
  archiveTarget: z.boolean(),
  requestedAt: z.number()
})

const storageBootstrapSchema = z.object({
  version: z.literal(1),
  storageRoot: z.string().trim().min(1).optional(),
  pendingMove: pendingMoveSchema.optional()
})

/** Persisted bootstrap pointer; only the storage location and pending move live here. */
export interface StorageBootstrap {
  version: 1
  storageRoot?: string
  pendingMove?: StoragePendingMove
}

/** Where the storage root came from, for diagnostics and Settings later. */
export type StorageRootSource = 'env' | 'bootstrap' | 'default'

/** The resolved, validated app-managed storage directory. */
export interface ResolvedStorageRoot {
  /** Absolute directory containing the app DB, registries, tools and config. */
  root: string
  /** Precedence source that chose the root. */
  source: StorageRootSource
  /** Absolute path of the bootstrap pointer file in userData. */
  bootstrapPath: string
}

/** Inputs for resolving the storage root before services open any file. */
export interface ResolveStorageRootInput {
  /** Channel userData folder; default storage root and bootstrap location. */
  userData: string
  /** Environment map, normally `process.env`; injectable for tests. */
  env?: Record<string, string | undefined>
  /** Home directory used to expand a leading `~`; injectable for tests. */
  homeDir?: string
}

/** A storage location or bootstrap failure that must block startup visibly. */
export class StorageLocationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StorageLocationError'
  }
}

/** Absolute path of the bootstrap pointer file inside OS userData. */
export function storageBootstrapPath(userData: string): string {
  return join(userData, STORAGE_BOOTSTRAP_FILE)
}

/**
 * When to use: reading the storage pointer before opening services needs one
 * small, validated bootstrap file. Absent file means the default location.
 */
export function readStorageBootstrap(userData: string): StorageBootstrap | null {
  const path = storageBootstrapPath(userData)
  if (!existsSync(path)) return null
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new StorageLocationError(
      `Cannot read storage location file ${path}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  const parsed = storageBootstrapSchema.safeParse(raw)
  if (!parsed.success) {
    throw new StorageLocationError(
      `Storage location file ${path} is invalid; expected { "version": 1, "storageRoot": "..." }`
    )
  }
  return parsed.data
}

/**
 * When to use: Settings or the move workflow needs to update the bootstrap
 * pointer atomically; this never touches data files.
 */
export function writeStorageBootstrap(userData: string, config: StorageBootstrap): void {
  const parsed = storageBootstrapSchema.safeParse(config)
  if (!parsed.success) throw new StorageLocationError('Invalid storage bootstrap configuration')
  mkdirSync(userData, { recursive: true })
  const path = storageBootstrapPath(userData)
  const temporary = `${path}.tmp`
  writeFileSync(temporary, `${JSON.stringify(parsed.data, null, 2)}\n`, 'utf8')
  renameSync(temporary, path)
}

/**
 * When to use: startup or a pending storage move must confirm a directory
 * exists (or can be created) and is writable before switching the pointer to it.
 */
export function probeStorageDirectory(root: string, label: string): void {
  try {
    if (existsSync(root) && !statSync(root).isDirectory()) {
      throw new StorageLocationError(`Storage location is not a directory: ${root}`)
    }
    mkdirSync(root, { recursive: true })
    accessSync(root, constants.R_OK | constants.W_OK)
    const probe = join(root, `.write-probe-${process.pid}-${Date.now()}`)
    writeFileSync(probe, '', 'utf8')
    unlinkSync(probe)
  } catch (error) {
    if (error instanceof StorageLocationError) throw error
    throw new StorageLocationError(
      `Storage location is not usable (${label}): ${root} - ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

function prepareRoot(candidate: string, label: string, home: string): string {
  const expanded = expandHomePath(candidate.trim(), home)
  if (!expanded || !isAbsolute(expanded)) {
    throw new StorageLocationError(`Storage location (${label}) must be an absolute path: ${candidate}`)
  }
  const root = resolve(expanded)
  probeStorageDirectory(root, label)
  return root
}

/**
 * When to use: main startup before any service opens settings or a database;
 * precedence is `AGENT_STORAGE_ROOT`, then `userData/storage.json`, then the
 * channel userData folder. Fails closed on an invalid or unwritable root.
 */
export function resolveStorageRoot(input: ResolveStorageRootInput): ResolvedStorageRoot {
  const env = input.env ?? process.env
  const home = input.homeDir ?? homedir()
  const bootstrapPath = storageBootstrapPath(input.userData)
  const envRoot = env[STORAGE_ROOT_ENV]?.trim()
  if (envRoot) {
    return {
      root: prepareRoot(envRoot, STORAGE_ROOT_ENV, home),
      source: 'env',
      bootstrapPath
    }
  }
  const bootstrap = readStorageBootstrap(input.userData)
  if (bootstrap?.storageRoot) {
    return {
      root: prepareRoot(bootstrap.storageRoot, STORAGE_BOOTSTRAP_FILE, home),
      source: 'bootstrap',
      bootstrapPath
    }
  }
  return {
    root: prepareRoot(input.userData, 'default userData', home),
    source: 'default',
    bootstrapPath
  }
}
