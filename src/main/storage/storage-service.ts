import { homedir } from 'node:os'
import type {
  StorageExistingChoice,
  StorageInfo,
  StorageTargetInspection
} from '../../shared/storage-settings'
import { cancelPendingStorageMove, inspectStorageTarget, requestStorageMove } from './storage-move'
import { readStorageBootstrap, STORAGE_ROOT_ENV } from './storage-root'

/** Inputs for the main-process storage settings service. */
export interface StorageServiceDeps {
  /** The storage root this process opened. */
  storageRoot: string
  /** Channel userData folder that owns `storage.json`. */
  userData: string
  /** Environment map, normally `process.env`; injectable for tests. */
  env?: Record<string, string | undefined>
  /** Home directory used to expand a leading `~`; injectable for tests. */
  homeDir?: string
  /** Clock for pending-move request timestamps; injectable for tests. */
  now?: () => number
}

/**
 * When to use: Settings IPC needs the effective storage location and the
 * pending move workflow without touching Electron globals, so the path logic
 * stays testable with temp directories.
 */
export class StorageService {
  constructor(private readonly deps: StorageServiceDeps) {}

  private get env(): Record<string, string | undefined> {
    return this.deps.env ?? process.env
  }

  private get home(): string {
    return this.deps.homeDir ?? homedir()
  }

  /** Current location, its precedence source and any pending move for next launch. */
  info(): StorageInfo {
    const bootstrap = readStorageBootstrap(this.deps.userData)
    const source = this.env[STORAGE_ROOT_ENV]?.trim()
      ? 'env'
      : bootstrap?.storageRoot
        ? 'bootstrap'
        : 'default'
    return {
      current: this.deps.storageRoot,
      defaultRoot: this.deps.userData,
      source,
      pendingMove: bootstrap?.pendingMove ?? null
    }
  }

  /** Inspect a candidate folder for existing Agent_ data before moving there. */
  inspectTarget(target: string): StorageTargetInspection {
    return inspectStorageTarget(target, this.home)
  }

  /** Record a pending move for the next launch; the current data stays untouched. */
  requestMove(input: { target: string; existingChoice?: StorageExistingChoice }): StorageInfo {
    requestStorageMove({
      userData: this.deps.userData,
      target: input.target,
      ...(input.existingChoice ? { existingChoice: input.existingChoice } : {}),
      env: this.env,
      homeDir: this.home,
      ...(this.deps.now ? { now: this.deps.now } : {})
    })
    return this.info()
  }

  /** Clear a pending move without touching the current location. */
  cancelMove(): StorageInfo {
    cancelPendingStorageMove(this.deps.userData)
    return this.info()
  }
}
