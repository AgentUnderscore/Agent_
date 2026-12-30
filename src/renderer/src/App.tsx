import { useEffect, useRef } from 'react'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AgentManager } from '@/components/agents'
import { RoomsManager } from '@/components/rooms'
import { SchedulesManager } from '@/components/schedules'
import { SettingsPane } from '@/components/settings'
import { ToolboxManager } from '@/components/toolbox'
import { HarnessNotice } from '@/components/harnesses/harness-notice'
import { NotificationStack } from '@/components/notifications/notification-stack'
import { AppSidebar, ChatWorkspace, SidebarColumnHandle, SidebarNav } from '@/components/shell'
import { NewSessionDialog } from '@/components/shell/new-session-dialog'
import { UpdateToast } from '@/components/updates'
import { useAppStore } from '@/stores/app-store'
import { useHarnessStore } from '@/stores/harness-store'
import { useLayoutStore } from '@/stores/layout-store'
import { useUpdateStore } from '@/stores/update-store'
import { DEFAULT_BROWSER_SESSION } from '../../shared/browser'
import { channelLabelKey } from '../../shared/channel'
import { label } from '../../shared/labels'

/** Collapse the view sidebar while Settings is open and restore it on close. */
function useSettingsSidebar(
  settingsOpen: boolean,
  sidebarOpen: boolean,
  setSidebarOpen: (open: boolean) => void
): void {
  const sidebarBeforeSettings = useRef(true)
  const wasSettingsOpen = useRef(settingsOpen)
  useEffect(() => {
    if (settingsOpen && !wasSettingsOpen.current) {
      sidebarBeforeSettings.current = sidebarOpen
      setSidebarOpen(false)
    } else if (!settingsOpen && wasSettingsOpen.current && sidebarBeforeSettings.current) {
      // Only restore an open column; never override one opened while Settings closes.
      setSidebarOpen(true)
    }
    wasSettingsOpen.current = settingsOpen
  }, [settingsOpen, sidebarOpen, setSidebarOpen])
}

/** Load update and harness state once for the app lifetime and mount app notices. */
function AppNotifications(): React.JSX.Element {
  const requested = useRef(false)
  useEffect(() => {
    if (requested.current) return
    requested.current = true
    void useUpdateStore.getState().load()
    void useHarnessStore.getState().load()
  }, [])
  return (
    <NotificationStack>
      <UpdateToast />
      <HarnessNotice />
    </NotificationStack>
  )
}

/** Reveal the Browser panel and its requesting session when the agent asks for help. */
function useBrowserHumanReveal(): void {
  useEffect(() => {
    return window.api.onBrowserHumanRequested(({ sessionID }) => {
      const store = useAppStore.getState()
      if (sessionID !== DEFAULT_BROWSER_SESSION && store.activeSessionID !== sessionID) {
        void store.selectSession(sessionID)
      }
      useAppStore.getState().setSidebarView('sessions')
      useAppStore.getState().setToolPanelTab('browser')
      useLayoutStore.getState().setToolOpen(true)
    })
  }, [])
}

/** Keep the document title on the current build channel. */
function useAppTitle(): void {
  const appChannel = useAppStore((state) => state.appChannel)
  const badgeKey = channelLabelKey(appChannel)
  const appTitle = badgeKey ? `${label('app.name')} ${label(badgeKey)}` : label('app.name')
  useEffect(() => {
    document.title = appTitle
  }, [appTitle])
}

/** Pick the main column surface for Settings and the active sidebar view. */
function AppMain(): React.JSX.Element {
  const settingsOpen = useAppStore((state) => state.settingsOpen)
  const sidebarView = useAppStore((state) => state.sidebarView)
  const harnessOrchestrator = useAppStore((state) => state.harnessOrchestrator)
  if (settingsOpen) return <SettingsPane />
  if (sidebarView === 'agents') return <AgentManager />
  if (sidebarView === 'schedules') return <SchedulesManager />
  if (sidebarView === 'rooms' && harnessOrchestrator) return <RoomsManager />
  if (sidebarView === 'toolbox') return <ToolboxManager />
  return <ChatWorkspace />
}

/** Render the application shell. */
export default function App(): React.JSX.Element {
  const init = useAppStore((state) => state.init)
  const settingsOpen = useAppStore((state) => state.settingsOpen)
  const sidebarView = useAppStore((state) => state.sidebarView)
  const setSidebarView = useAppStore((state) => state.setSidebarView)
  const toolboxShortcut = useAppStore((state) => state.toolboxShortcut)
  const thinkingTextSize = useAppStore((state) => state.thinkingTextSize)
  const toolTextSize = useAppStore((state) => state.toolTextSize)
  const replyHighlight = useAppStore((state) => state.replyHighlight)
  const sidebarWidth = useLayoutStore((state) => state.sidebarWidth)
  const sidebarOpen = useLayoutStore((state) => state.sidebarOpen)
  const setSidebarOpen = useLayoutStore((state) => state.setSidebarOpen)
  const columnResizing = useLayoutStore((state) => state.columnResizing)
  useAppTitle()
  useEffect(() => {
    void init()
  }, [init])

  useBrowserHumanReveal()

  // Turning the shortcut off hides the Toolbox view, so a page left on it has
  // to move somewhere visible instead of rendering a hidden view. Settings is
  // spared: it is a pane over the page, and the switch that changes this lives
  // inside it, so the move waits until Settings closes (setSidebarView also
  // closes Settings, which would otherwise yank the pane away mid-toggle).
  useEffect(() => {
    if (sidebarView === 'toolbox' && !toolboxShortcut && !settingsOpen) {
      setSidebarView('sessions')
    }
  }, [sidebarView, toolboxShortcut, settingsOpen, setSidebarView])

  // Settings takes over the main column; collapse the view sidebar so it does
  // not reserve space, then restore the previous state when Settings closes.
  useSettingsSidebar(settingsOpen, sidebarOpen, setSidebarOpen)

  return (
    <TooltipProvider>
      <div
        id="app-shell"
        tabIndex={-1}
        className={`flex h-svh w-full overflow-hidden outline-none${columnResizing ? ' column-resizing' : ''}`}
        data-thinking-size={thinkingTextSize}
        data-tool-size={toolTextSize}
        data-reply-highlight={replyHighlight}
        style={
          {
            '--nav-width': '56px',
            '--top-bar-height': '48px'
          } as React.CSSProperties
        }
      >
        <SidebarNav />
        <SidebarProvider
          open={sidebarOpen}
          onOpenChange={setSidebarOpen}
          className="h-svh w-auto min-w-0 flex-1"
          style={{ '--sidebar-width': `${sidebarWidth}px` } as React.CSSProperties}
        >
          <AppSidebar />
          <SidebarInset className="h-svh overflow-hidden">
            <AppMain />
          </SidebarInset>
        </SidebarProvider>
        {settingsOpen ? null : <SidebarColumnHandle />}
      </div>
      <NewSessionDialog />
      <AppNotifications />
    </TooltipProvider>
  )
}
