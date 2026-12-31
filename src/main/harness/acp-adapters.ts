import type { AcpProfile } from '../../shared/harness/acp'
import { AcpRuntimeAdapter, type AcpRuntimeAdapterOptions } from './acp-adapter'
import type { RuntimeAdapterRegistry } from './registry'

/** Shared overrides applied to every ACP profile adapter. */
export type AcpProfileAdapterOptions = Omit<AcpRuntimeAdapterOptions, 'profile'>

/**
 * When to use: app composition or tests need room adapter entries for the
 * user's ACP profiles. Keeps the registry's `acp:<profileId>` adapters in sync
 * with the profile list, replacing them only when the list actually changes.
 */
export class AcpProfileAdapters {
  private readonly registered = new Set<string>()
  private signature = ''
  private generation = 0
  private pending: Promise<void> = Promise.resolve()

  constructor(
    private readonly registry: RuntimeAdapterRegistry,
    private readonly readProfiles: () => AcpProfile[] | Promise<AcpProfile[]>,
    private readonly options: AcpProfileAdapterOptions = {}
  ) {}

  private replace(profiles: AcpProfile[]): void {
    const signature = JSON.stringify(profiles)
    if (signature === this.signature) return
    for (const id of this.registered) this.registry.unregister(id)
    this.registered.clear()
    for (const profile of profiles) {
      const adapter = new AcpRuntimeAdapter({ ...this.options, profile })
      if (this.registry.has(adapter.id)) continue
      this.registry.register(adapter)
      this.registered.add(adapter.id)
    }
    this.signature = signature
  }

  /** Replace the registry's ACP adapters with the given profile list. */
  sync(profiles: AcpProfile[]): void {
    this.generation += 1
    this.replace(profiles)
  }

  /**
   * Queue a replacement behind any in-flight refresh so a slow settings read
   * cannot overwrite a newer saved profile list after it resolves.
   */
  apply(profiles: AcpProfile[]): Promise<void> {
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
}
