import { corePlugin } from './builtin'
import { moduleRegistry } from './registry'

moduleRegistry.register(corePlugin)

/** When to use: register or resolve app plugin modules at startup. */
export { moduleRegistry } from './registry'
export type { ModuleDefinition, PluginDefinition } from './types'
