import type { RuntimeAdapter } from '../../shared/harness/runtime'

/**
 * When to use: the harness foundation needs to register and look up runtime
 * adapters by id without importing each adapter directly.
 */
export class RuntimeAdapterRegistry {
  private readonly adapters = new Map<string, RuntimeAdapter>()

  /** Register one adapter; duplicate or blank ids are refused. */
  register(adapter: RuntimeAdapter): void {
    const id = adapter.id.trim()
    if (!id) throw new Error('Runtime adapter id must not be empty')
    if (this.adapters.has(id)) throw new Error(`Runtime adapter already registered: ${id}`)
    this.adapters.set(id, adapter)
  }

  /** Look up an adapter by id, or null when it is not registered. */
  get(id: string): RuntimeAdapter | null {
    return this.adapters.get(id) ?? null
  }

  /** Look up an adapter by id and throw a clear error when it is missing. */
  require(id: string): RuntimeAdapter {
    const adapter = this.get(id)
    if (!adapter) throw new Error(`Runtime adapter not registered: ${id}`)
    return adapter
  }

  /** Every registered adapter, in registration order. */
  list(): RuntimeAdapter[] {
    return [...this.adapters.values()]
  }

  /** Whether an adapter id is registered. */
  has(id: string): boolean {
    return this.adapters.has(id)
  }

  /** Remove an adapter; returns whether it was registered. */
  unregister(id: string): boolean {
    return this.adapters.delete(id)
  }
}
