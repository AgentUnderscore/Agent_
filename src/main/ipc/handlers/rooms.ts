import { ipcMain } from 'electron'
import {
  cancelRoomTaskSchema,
  createRoomSchema,
  postRoomMessageSchema,
  roomIdSchema,
  roomResponseSchema
} from '../../../shared/harness/room-contracts'
import type { Services } from '../../composition'
import type { HarnessFoundation } from '../../harness/foundation'
import type { PeerRoomOrchestrator } from '../../harness/room-orchestrator'
import { listRoomAdapterInfo } from '../../harness/room-adapters'

function requireOrchestrator(services: Services): PeerRoomOrchestrator {
  if (!services.harnessOrchestrator) {
    throw new Error('The experimental harness orchestrator is disabled')
  }
  return services.harnessOrchestrator.orchestrator
}

function requireFoundation(services: Services): HarnessFoundation {
  if (!services.harnessOrchestrator) {
    throw new Error('The experimental harness orchestrator is disabled')
  }
  return services.harnessOrchestrator
}

/** Register experimental peer-room IPC handlers; all refuse when the feature flag is off. */
export function registerRoomHandlers(services: Services): void {
  ipcMain.handle('rooms:list', () => requireOrchestrator(services).listRooms())
  ipcMain.handle('rooms:snapshot', (_event, input: unknown) => {
    const { roomId } = roomIdSchema.parse(input)
    return requireOrchestrator(services).snapshot(roomId)
  })
  ipcMain.handle('rooms:adapters', async () => {
    await services.acpAdapters?.refresh().catch(() => undefined)
    await services.remoteAdapters?.refresh().catch(() => undefined)
    return listRoomAdapterInfo(requireFoundation(services).registry)
  })
  ipcMain.handle('rooms:create', async (_event, input: unknown) => {
    const parsed = createRoomSchema.parse(input)
    return requireOrchestrator(services).createRoom(parsed)
  })
  ipcMain.handle('rooms:postMessage', async (_event, input: unknown) => {
    const parsed = postRoomMessageSchema.parse(input)
    return requireOrchestrator(services).postMessage(parsed)
  })
  ipcMain.handle('rooms:cancelTask', async (_event, input: unknown) => {
    const parsed = cancelRoomTaskSchema.parse(input)
    return requireOrchestrator(services).cancelTask(parsed.roomId, parsed.taskId)
  })
  ipcMain.handle('rooms:respond', async (_event, input: unknown) => {
    const parsed = roomResponseSchema.parse(input)
    return requireOrchestrator(services).respond(parsed.roomId, parsed.handle, parsed.response)
  })
}
