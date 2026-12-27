import { isModuleEnabled, moduleRegistry } from '@/plugins/registry'
import { useAppStore } from '@/stores/app-store'

/**
 * When to use: decide whether transcript tool calls should render as live A2UI
 * surfaces. The `a2ui` module toggle is the feature flag; when it is off the
 * existing generic tool trace is shown unchanged.
 */
export function useA2uiEnabled(): boolean {
  const overrides = useAppStore((state) => state.moduleOverrides)
  const module = moduleRegistry.find('a2ui')
  return module ? isModuleEnabled(module, overrides) : false
}
