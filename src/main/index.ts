import { app, BrowserWindow, dialog, Notification, screen, shell } from 'electron'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import iconBeta from '../../resources/icon-beta.png?asset'
import iconDev from '../../resources/icon-dev.png?asset'
import type { Chat } from '../shared/chat-types'
import {
  channelAppId,
  channelDataFolder,
  channelLabelKey,
  resolveAppChannel
} from '../shared/channel'
import type { AppEvent } from '../shared/events'
import { label } from '../shared/labels'
import type { Project } from '../shared/project-types'
import type { Bot } from '../shared/types'
import { upsertA2uiGuidance } from './a2ui/guidance'
import { BackgroundService } from './background'
import type { StorageRootSource } from '../shared/storage-settings'
import { acquireStorageLock } from './storage/storage-lock'
import { completePendingStorageMove } from './storage/storage-move'
import { resolveStorageRoot, writeStorageBootstrap } from './storage/storage-root'
import { upsertBrowserGuidance } from './browser/guidance'
import { LEGACY_DATA_FOLDER, migrateLegacyDataFolder } from './channel-data'
import { PaidFallback } from './chats/paid-fallback'
import { createServices, type Services } from './composition'
import { installContextMenu } from './context-menu'
import { registerIpc } from './ipc/router'
import { installPreinstalledPresets } from './teams/presets'
import { backfillWorkspaceRepos } from './workspaces/repos'
import { registerWorkspaceProtocol, registerWorkspaceScheme } from './workspace-protocol'

const channel = resolveAppChannel({ packaged: app.isPackaged, version: app.getVersion() })
const badgeKey = channelLabelKey(channel)
const appTitle = badgeKey ? `${label('app.name')} ${label(badgeKey)}` : label('app.name')
const channelIcon = channel === 'dev' ? iconDev : channel === 'beta' ? iconBeta : icon

// Each channel gets its own data folder so all three can run side by side
// without sharing stores or the single-instance lock. Stable moves the old
// bot-factory folder to agent-underscore once so existing data keeps loading.
const appData = app.getPath('appData')
let userData = join(appData, channelDataFolder(channel))
if (channel === 'stable') {
  const migration = migrateLegacyDataFolder(appData, userData)
  if (migration === 'failed') {
    console.warn('[channel] legacy data migration failed; using bot-factory for this launch.')
    userData = join(appData, LEGACY_DATA_FOLDER)
  }
}
mkdirSync(userData, { recursive: true })
app.setName(appTitle)
app.setPath('userData', userData)

// One instance per data folder. A second launch would share userData and let two
// processes race the JSON stores, the fork links and the workspace configs, so it
// exits before any of them is opened. The running instance is focused instead.
if (!app.requestSingleInstanceLock()) {
  app.exit(0)
}

function failStartup(title: string, error: unknown): never {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`[storage] ${title}: ${message}`)
  dialog.showErrorBox(title, message)
  app.exit(1)
  throw new Error(message)
}

/** Put the bootstrap pointer back on the previous root if the app cannot open the new one. */
function restoreStoragePointer(root: string): void {
  try {
    writeStorageBootstrap(
      userData,
      resolve(root) === resolve(userData) ? { version: 1 } : { version: 1, storageRoot: root }
    )
  } catch (error) {
    console.error('[storage] could not restore previous storage pointer', error)
  }
}

function openStartupStorage(): { root: string; source: StorageRootSource; release: () => void } {
  const resolved = resolveStorageRoot({ userData })
  const release = acquireStorageLock(resolved.root)
  return { root: resolved.root, source: resolved.source, release }
}

registerWorkspaceScheme()

const storageMove = completePendingStorageMove({ userData })
if (storageMove.status === 'failed') {
  console.error(`[storage] pending move failed: ${storageMove.error}`)
  dialog.showErrorBox('Storage move failed', storageMove.error)
} else if (storageMove.status !== 'none') {
  console.info(`[storage] storage move ${storageMove.status}: ${storageMove.to}`)
}

let startupStorage: ReturnType<typeof openStartupStorage>
try {
  startupStorage = openStartupStorage()
} catch (error) {
  if (storageMove.status !== 'none' && storageMove.status !== 'failed') {
    restoreStoragePointer(storageMove.from)
  }
  failStartup('Storage location unavailable', error)
}
let services: Services
try {
  services = createServices(channel, startupStorage.root, userData)
} catch (error) {
  startupStorage.release()
  if (storageMove.status !== 'none' && storageMove.status !== 'failed') {
    restoreStoragePointer(storageMove.from)
  }
  failStartup('Storage could not be opened', error)
}
let mainWindow: BrowserWindow | null = null
let background: BackgroundService | null = null

if (is.dev) {
  // Overridable because a stale socket can hold the default port on Windows, and
  // then devtools never binds again until a reboot. AGENT_DEBUG_PORT moves it.
  app.commandLine.appendSwitch('remote-debugging-port', process.env.AGENT_DEBUG_PORT ?? '9222')
}

function broadcast(event: AppEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:event', event)
  }
}

function createWindow(): void {
  // Fit the first window to the display: on a 1280x720 desktop an 820px-tall
  // window opens taller than the screen, and Windows then restores it into a
  // cramped strip when it is maximised or un-minimised.
  const { workAreaSize } = screen.getPrimaryDisplay()
  mainWindow = new BrowserWindow({
    width: Math.min(1280, workAreaSize.width),
    height: Math.min(820, workAreaSize.height),
    minWidth: 960,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0f1b20',
    icon: channelIcon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  installContextMenu(mainWindow)

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.on('close', (event) => {
    if (!background?.shouldHideOnClose()) return
    event.preventDefault()
    mainWindow?.hide()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/** Bring the main window forward, creating it if the tray outlived it. */
function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

/** Every bot, chat and project the app knows about. */
async function workspaceRecords(
  services: Services
): Promise<{ bots: Bot[]; chats: Chat[]; projects: Project[] }> {
  const [bots, chats, projects] = await Promise.all([
    services.registry.list(),
    services.chats.list(),
    services.projects.list()
  ])
  return { bots, chats, projects }
}

/** Legacy workspaces predate the git requirement; give them a repo at startup. */
async function backfillWorkspaces(services: Services): Promise<void> {
  await backfillWorkspaceRepos(await workspaceRecords(services))
}

/** Keep the browser and A2UI guidance blocks current in every existing workspace. */
async function refreshWorkspaceGuidance(services: Services): Promise<void> {
  const { bots, chats, projects } = await workspaceRecords(services)
  const files = new Set<string>()
  for (const bot of bots) files.add(join(bot.workspace, 'AGENTS.md'))
  for (const chat of chats) files.add(join(chat.workspace, 'AGENTS.md'))
  for (const project of projects) files.add(join(project.folder, 'AGENTS.md'))
  await Promise.all(
    [...files].map(async (file) => {
      try {
        await upsertBrowserGuidance(file)
        await upsertA2uiGuidance(file)
      } catch (error) {
        console.warn(`[guidance] could not update guidance in ${file}`, error)
      }
    })
  )
}

/** Push update-state changes to the renderer toast and settings page. */
function installUpdateAlerts(services: Services): void {
  services.updates.onState((state) => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.webContents.send('updates:stateChanged', state)
  })
}

/** Push harness status changes and re-probe when a connected service reports a new version. */
function installHarnessAlerts(services: Services): void {
  let serverVersion: string | undefined
  services.harnesses.onState((snapshot) => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.webContents.send('harness:stateChanged', snapshot)
  })
  services.supervisor.onStatus((status) => {
    if (!status.version || status.version === serverVersion) return
    serverVersion = status.version
    void services.harnesses.refresh()
  })
}

/** Push room changes to the renderer so the room view refreshes live. */
function installRoomAlerts(services: Services): void {
  services.harnessOrchestrator?.roomStore.setListener((roomId) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('rooms:changed', { roomId })
    }
  })
}

/** Route browser state to the renderer and alert the desktop for human requests. */
function installBrowserHumanAlerts(services: Services): void {
  const pendingHumans = new Map<string, string>()
  services.browser.configure({
    onState: (sessionID, state) => {
      const request = state.human
      const previous = pendingHumans.get(sessionID)
      if (request) pendingHumans.set(sessionID, request.id)
      else pendingHumans.delete(sessionID)
      if (!mainWindow || mainWindow.isDestroyed()) return
      mainWindow.webContents.send('browser:stateChanged', { sessionID, state })
      if (request && request.id !== previous) {
        mainWindow.webContents.send('browser:humanRequested', { sessionID, request })
      }
    },
    humanAlert: {
      ask: (request, bringToFront) => {
        if (Notification.isSupported()) {
          const note = new Notification({
            title: label('browser.human.title'),
            body: request.reason,
            urgency: 'critical'
          })
          note.on('click', () => showWindow())
          note.show()
        }
        if (bringToFront) {
          showWindow()
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.flashFrame(true)
        }
      },
      clear: () => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.flashFrame(false)
      }
    }
  })
}

async function settleStartupSecrets(): Promise<void> {
  try {
    await services.ready
  } catch (error) {
    console.error('[storage] startup secret migration failed', error)
  }
}

/** Prune expired memory, reconcile the vector index, then start embedding jobs. */
async function settleMemory(): Promise<void> {
  try {
    const pruned = await services.memory.pruneExpired()
    if (pruned.expired > 0 || pruned.tombstones > 0) {
      console.info(
        `[memory] pruned ${pruned.expired} expired records and ${pruned.tombstones} tombstones`
      )
    }
  } catch (error) {
    console.error('[memory] startup pruning failed', error)
  }
  try {
    await services.memorySettings.reconcile()
  } catch (error) {
    console.error('[memory] vector index reconcile failed', error)
  }
  services.memoryWorker.start()
}

function installRuntimeAlerts(): void {
  services.a2ui.setNotifier(broadcast)
  installUpdateAlerts(services)
  installHarnessAlerts(services)
  installBrowserHumanAlerts(services)
}

app.whenReady().then(async () => {
  await settleStartupSecrets()
  await settleMemory()
  electronApp.setAppUserModelId(channelAppId(channel))

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  installRuntimeAlerts()
  services.supervisor.onEvent((event) => services.a2ui.observe(event))
  services.supervisor.onEvent(broadcast)
  services.supervisor.onEvent((event) => services.scheduler.ticker.observe(event))
  const fallback = new PaidFallback({
    bots: services.registry,
    chats: services.chats,
    projects: services.projects,
    settings: services.settings,
    port: services.port,
    updateParticipants: (input) => services.chatRunner.updateParticipants(input),
    notify: (message) => broadcast({ type: 'notice', message }),
    changed: () => broadcast({ type: 'sessions.changed' })
  })
  services.supervisor.onEvent((event) => fallback.observe(event))
  services.supervisor.onStatus((status) => broadcast({ type: 'server.status', status }))

  // A run started in the background still needs the session list to refresh,
  // so schedule changes broadcast both the schedule event and the session one.
  services.scheduler.ticker.onChanged = () => {
    broadcast({ type: 'sessions.changed' })
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('schedules:changed')
    }
  }

  background = new BackgroundService({
    icon: channelIcon,
    title: appTitle,
    channel,
    settings: services.settings,
    showWindow
  })
  services.settings.onKeepRunningInTray = (enabled) => void background?.setKeepRunning(enabled)
  void background.init()

  registerIpc(services)
  registerWorkspaceProtocol(services)
  installRoomAlerts(services)
  createWindow()
  void services.updates.start()
  void services.harnesses.start()
  void services.a2a?.start().catch((error: unknown) => {
    console.error('[a2a] server failed to start', error)
  })

  // A second launch decided the folder was taken and exited; bring this window
  // forward so the click that started it does something visible.
  app.on('second-instance', () => showWindow())

  const presetDeps = {
    bots: services.registry,
    teams: services.teams,
    roles: services.roles,
    settings: services.settings
  }
  void services.locations
    .ensureImages()
    .then(() => services.registry.ensureDefault())
    .then(() => installPreinstalledPresets(presetDeps))
    .then(() => backfillWorkspaces(services))
    .then(() => refreshWorkspaceGuidance(services))
    .then(() => services.supervisor.start())
    .then(() => services.scheduler.ticker.start())
    .catch((error: unknown) => {
      broadcast({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    })

  app.on('activate', showWindow)
})

let shutdownComplete = false

/** Stop the A2A server and harness runtimes, then close the shared database once. */
function shutdownServices(): Promise<void> {
  return (async () => {
    try {
      await services.a2a?.stop().catch((error: unknown) => {
        console.error('[a2a] server failed to stop', error)
      })
      if (services.harnessOrchestrator) {
        await services.harnessOrchestrator.orchestrator.close().catch((error: unknown) => {
          console.error('[harness] orchestrator close failed', error)
        })
      }
    } finally {
      await services.memoryWorker.stop()
      try {
        services.database.close()
      } catch (error) {
        console.error('[storage] database close failed', error)
      }
      try {
        startupStorage.release()
      } catch (error) {
        console.error('[storage] lock release failed', error)
      }
      shutdownComplete = true
    }
  })()
}

app.on('before-quit', (event) => {
  const closing = shutdownComplete ? null : shutdownServices()
  if (closing) {
    event.preventDefault()
    void closing
      .catch((error: unknown) => console.error('[storage] shutdown failed', error))
      .finally(() => app.quit())
  }
  background?.markQuitting()
  services.scheduler.ticker.stop()
  services.terminal.tabs.disposeAll()
  services.browser.destroy()
  services.updates.stop()
  void services.toolboxBridge.close()
  void services.scheduleBridge.close()
  void services.mcpBridge.close()
  void services.a2uiBridge.close()
  void services.browserBridge.close()
  void services.memoryBridge?.close()
  void services.delegateBridge?.close()
  void services.supervisor.stop()
})

app.on('window-all-closed', () => {
  // With the tray preference on, the window closes into the tray so due
  // schedules keep running; Quit from the tray menu is the real exit.
  if (background?.keepRunning) return
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
