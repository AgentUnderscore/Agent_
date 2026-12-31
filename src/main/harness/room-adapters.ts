import type { RoomAdapterInfo } from '../../shared/harness/room'
import type { RuntimeAdapterRegistry } from './registry'

/**
 * When to use: the flag-gated rooms UI needs the registered adapters, their
 * runtime capabilities and optional model catalogs to show only supported
 * fields while creating or viewing room participants.
 */
export async function listRoomAdapterInfo(
  registry: RuntimeAdapterRegistry
): Promise<RoomAdapterInfo[]> {
  const rows = await Promise.all(
    registry.list().map(async (adapter): Promise<RoomAdapterInfo | null> => {
      let capabilities
      try {
        capabilities = await adapter.capabilities()
      } catch {
        return null
      }
      let models
      if (adapter.listModels) {
        try {
          models = await adapter.listModels()
        } catch {
          models = undefined
        }
      }
      return {
        id: adapter.id,
        ...(adapter.name ? { name: adapter.name } : {}),
        capabilities,
        ...(models && models.length > 0 ? { models } : {})
      }
    })
  )
  return rows.filter((row): row is RoomAdapterInfo => row !== null)
}
