import { autoUpdater } from 'electron-updater'
import type { UpdateChannel } from '../../shared/update'
import type { UpdateBackend, UpdateHandlers } from './service'

/**
 * When to use: the Electron update backend wired into UpdateService. Downloads
 * automatically and installs on quit if the user has not restarted first.
 */
export function createElectronUpdateBackend(): UpdateBackend {
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  let channel: UpdateChannel | null = null
  let generation = 0
  let checkGeneration = generation
  let downloadGeneration = generation

  const forward = (generationAtEvent: number, deliver: () => void): void => {
    if (generationAtEvent === generation) deliver()
  }

  return {
    async check(): Promise<void> {
      checkGeneration = generation
      const result = await autoUpdater.checkForUpdates()
      if (!result) {
        throw new Error('Update checks are not available in this build.')
      }
    },
    install(): void {
      autoUpdater.quitAndInstall()
    },
    setChannel(next: UpdateChannel): void {
      if (channel !== null && channel !== next) {
        // Fence events from the previous channel and stop a retired download
        // from installing itself on quit.
        generation += 1
        autoUpdater.autoInstallOnAppQuit = false
      }
      channel = next
      if (next === 'prerelease') {
        // Beta builds publish their metadata as beta.yml / beta-*.yml and tags
        // are named vX.Y.Z-beta.N; never offer older beta builds as a downgrade.
        autoUpdater.channel = 'beta'
        autoUpdater.allowPrerelease = true
        autoUpdater.allowDowngrade = false
      } else {
        // Stable metadata is latest.yml / latest-*.yml. Never silently replace a
        // newer beta install with an older stable release; a newer stable wins.
        autoUpdater.channel = 'latest'
        autoUpdater.allowPrerelease = false
        autoUpdater.allowDowngrade = false
      }
    },
    subscribe(handlers: UpdateHandlers): void {
      autoUpdater.on('checking-for-update', () => {
        forward(checkGeneration, () => handlers.checking())
      })
      autoUpdater.on('update-available', (info) => {
        forward(checkGeneration, () => {
          downloadGeneration = checkGeneration
          handlers.available(String(info.version))
        })
      })
      autoUpdater.on('download-progress', (progress) => {
        forward(downloadGeneration, () => handlers.progress(progress.percent))
      })
      autoUpdater.on('update-downloaded', (info) => {
        forward(downloadGeneration, () => {
          autoUpdater.autoInstallOnAppQuit = true
          handlers.downloaded(String(info.version))
        })
      })
      autoUpdater.on('update-not-available', () => {
        forward(checkGeneration, () => handlers.notAvailable())
      })
      autoUpdater.on('error', (error) => {
        forward(checkGeneration, () => handlers.error(error?.message ?? String(error)))
      })
    }
  }
}
