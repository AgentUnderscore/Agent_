import type { AcpProfile } from '../../shared/harness/acp'
import { AcpRuntimeAdapter, type AcpRuntimeAdapterOptions } from './acp-adapter'
import { ProfileAdapterSync } from './profile-adapters'
import type { RuntimeAdapterRegistry } from './registry'

/** Shared overrides applied to every ACP profile adapter. */
export type AcpProfileAdapterOptions = Omit<AcpRuntimeAdapterOptions, 'profile'>

/**
 * When to use: app composition or tests need room adapter entries for the
 * user's ACP profiles. Keeps the registry's `acp:<profileId>` adapters in sync
 * with the profile list, replacing them only when the list actually changes.
 */
export class AcpProfileAdapters {
  private readonly controller: ProfileAdapterSync<AcpProfile>

  constructor(
    registry: RuntimeAdapterRegistry,
    readProfiles: () => AcpProfile[] | Promise<AcpProfile[]>,
    options: AcpProfileAdapterOptions = {}
  ) {
    this.controller = new ProfileAdapterSync(
      registry,
      readProfiles,
      (profile) => new AcpRuntimeAdapter({ ...options, profile })
    )
  }

  /** Replace the registry's ACP adapters with the given profile list. */
  sync(profiles: AcpProfile[]): void {
    this.controller.sync(profiles)
  }

  /**
   * Queue a replacement behind any in-flight refresh so a slow settings read
   * cannot overwrite a newer saved profile list after it resolves.
   */
  apply(profiles: AcpProfile[]): Promise<void> {
    return this.controller.apply(profiles)
  }

  /** Read the current profile source and sync the registry, preserving call order. */
  refresh(): Promise<void> {
    return this.controller.refresh()
  }
}
