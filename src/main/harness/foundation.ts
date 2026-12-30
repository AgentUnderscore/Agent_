import { DelegationGraph } from './delegation'
import { FakeRuntimeAdapter } from './fake-adapter'
import { RuntimeAdapterRegistry } from './registry'
import { HarnessStore } from './store'

/** The Slice 0 harness services wired behind the experimental opt-in flag. */
export interface HarnessFoundation {
  store: HarnessStore
  registry: RuntimeAdapterRegistry
  fakeAdapter: FakeRuntimeAdapter
  tasks: DelegationGraph
}

/**
 * When to use: app composition when the experimental harness orchestrator is
 * enabled. Builds the new userData store, adapter registry, fake adapter and
 * delegation graph without touching legacy OpenCode paths.
 */
export function createHarnessFoundation(databaseFile: string): HarnessFoundation {
  const store = new HarnessStore(databaseFile)
  const registry = new RuntimeAdapterRegistry()
  const fakeAdapter = new FakeRuntimeAdapter()
  registry.register(fakeAdapter)
  const tasks = new DelegationGraph(store)
  return { store, registry, fakeAdapter, tasks }
}
