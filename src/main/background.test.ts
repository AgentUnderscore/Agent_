import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackgroundHooks } from './background'

type MockTray = {
  image: unknown
  setToolTip: ReturnType<typeof vi.fn>
  setContextMenu: ReturnType<typeof vi.fn>
  on: ReturnType<typeof vi.fn>
  destroy: ReturnType<typeof vi.fn>
}

const electron = vi.hoisted(() => {
  const trayInstances: MockTray[] = []
  const resizedImages: unknown[] = []
  const resize = vi.fn((size: { width: number; height: number }) => {
    const image = { resized: size }
    resizedImages.push(image)
    return image
  })
  const source = { resize }
  const createFromPath = vi.fn((path: string) => {
    void path
    return source
  })
  return {
    trayInstances,
    resizedImages,
    resize,
    source,
    createFromPath,
    quit: vi.fn(),
    getAllWindows: vi.fn((): unknown[] => []),
    buildFromTemplate: vi.fn((template: unknown) => ({ template }))
  }
})

vi.mock('electron', () => {
  class Tray {
    readonly image: unknown
    readonly setToolTip = vi.fn()
    readonly setContextMenu = vi.fn()
    readonly on = vi.fn()
    readonly destroy = vi.fn()

    constructor(image: unknown) {
      this.image = image
      electron.trayInstances.push(this as unknown as MockTray)
    }
  }
  return {
    app: { quit: electron.quit },
    BrowserWindow: { getAllWindows: electron.getAllWindows },
    Menu: { buildFromTemplate: electron.buildFromTemplate },
    Tray,
    nativeImage: { createFromPath: electron.createFromPath }
  }
})

const { BackgroundService } = await import('./background')

beforeEach(() => {
  electron.trayInstances.length = 0
  electron.resizedImages.length = 0
  electron.resize.mockClear()
  electron.createFromPath.mockClear()
  electron.quit.mockClear()
  electron.getAllWindows.mockClear()
  electron.buildFromTemplate.mockClear()
})

function setupTray(
  channel: BackgroundHooks['channel'],
  title: string
): { service: InstanceType<typeof BackgroundService>; showWindow: ReturnType<typeof vi.fn> } {
  const read = vi.fn(async () => ({ keepRunningInTray: true }))
  const showWindow = vi.fn()
  const service = new BackgroundService({
    icon: '/icons/app.png',
    title,
    channel,
    settings: { read } as unknown as BackgroundHooks['settings'],
    showWindow
  })
  return { service, showWindow }
}

describe('BackgroundService tray', () => {
  it.each([
    ['stable', 'Agent_', 16],
    ['dev', 'Agent_ DEV', 32],
    ['beta', 'Agent_ BETA', 32]
  ] as const)(
    'creates the %s tray with the %s title and %ipx icon',
    async (channel, title, size) => {
      const { service } = setupTray(channel, title)

      await service.init()

      expect(electron.createFromPath).toHaveBeenCalledWith('/icons/app.png')
      expect(electron.resize).toHaveBeenCalledWith({ width: size, height: size })
      expect(electron.trayInstances).toHaveLength(1)
      const tray = electron.trayInstances[0]!
      expect(tray.image).toBe(electron.resizedImages[0])
      expect(tray.setToolTip).toHaveBeenCalledWith(`${title} — schedules are running`)
      expect(electron.buildFromTemplate).toHaveBeenCalledTimes(1)
      const template = electron.buildFromTemplate.mock.calls[0]![0] as Array<{
        label?: string
        type?: string
      }>
      expect(template.map((item) => item.label ?? item.type)).toEqual([
        `Open ${title}`,
        'separator',
        `Quit ${title}`
      ])
      expect(tray.setContextMenu).toHaveBeenCalledWith(
        electron.buildFromTemplate.mock.results[0]!.value
      )
      expect(tray.on).toHaveBeenCalledWith('click', expect.any(Function))
      expect(tray.on).toHaveBeenCalledWith('double-click', expect.any(Function))
    }
  )

  it('wires tray clicks and menu actions to show the window and quit', async () => {
    const { service, showWindow } = setupTray('stable', 'Agent_')

    await service.init()
    const tray = electron.trayInstances[0]!
    const click = tray.on.mock.calls.find(([event]) => event === 'click')?.[1] as () => void
    const doubleClick = tray.on.mock.calls.find(([event]) => event === 'double-click')?.[1] as
      (() => void) | undefined
    click()
    doubleClick?.()
    expect(showWindow).toHaveBeenCalledTimes(2)

    const template = electron.buildFromTemplate.mock.calls[0]![0] as Array<{
      label?: string
      click?: () => void
    }>
    template[0]!.click!()
    expect(showWindow).toHaveBeenCalledTimes(3)
    template[2]!.click!()
    expect(electron.quit).toHaveBeenCalledTimes(1)
  })
})
