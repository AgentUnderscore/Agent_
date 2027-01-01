import type { RuntimeAdapter } from '../../shared/harness/runtime'
import type { RuntimeAdapterRegistry } from './registry'

/**
 * When to use: a settings-backed list of runtime profiles needs its dynamic
 * registry entries kept in sync without race-prone overlapping refreshes.
 * Creates one adapter per profile, replaces them only when the list changes,
 * serializes refresh/apply calls and leaves unrelated adapters untouched.
 */
export class ProfileAdapterSync<T> {
  private readonly registered = new Set<string>()
  private signature = ''
  private generation = 0
  private pending: Promise<void> = Promise.resolve()

  constructor(
    private readonly registry: RuntimeAdapterRegistry,
    private readonly readProfiles: () => T[] | Promise<T[]>,
    private readonly createAdapter: (profile: T) => RuntimeAdapter
  ) {}

  private replace(profiles: T[], force = false): void {
    const signature = JSON.stringify(profiles)
    if (!force && signature === this.signature) return
    for (const id of this.registered) this.registry.unregister(id)
    this.registered.clear()
    for (const profile of profiles) {
      const adapter = this.createAdapter(profile)
      if (this.registry.has(adapter.id)) continue
      this.registry.register(adapter)
      this.registered.add(adapter.id)
    }
    this.signature = signature
  }

  /** Replace the registry's profile adapters with the given list. */
  sync(profiles: T[]): void {
    this.generation += 1
    this.replace(profiles)
  }

  /**
   * Queue a replacement behind any in-flight refresh so a slow settings read
   * cannot overwrite a newer saved profile list after it resolves.
   */
  apply(profiles: T[]): Promise<void> {
    const run = this.pending.then(() => {
      this.sync(profiles)
    })
    this.pending = run.catch(() => undefined)
    return run
  }

  /** Read the current profile source and sync the registry, preserving call order. */
  refresh(): Promise<void> {
    const run = this.pending.then(async () => {
      const generation = this.generation
      const profiles = await this.readProfiles()
      if (this.generation !== generation) return
      this.replace(profiles)
    })
    this.pending = run.catch(() => undefined)
    return run
  }

  /**
   * When to use: a stored credential changed while the profile list did not;
   * rebuild the profile adapters so cached remote connections read it again.
   */
  recreate(): Promise<void> {
    this.generation += 1
    const run = this.pending.then(async () => {
      const generation = this.generation
      const profiles = await this.readProfiles()
      if (this.generation !== generation) return
      this.replace(profiles, true)
    })
    this.pending = run.catch(() => undefined)
    return run
  }
}
