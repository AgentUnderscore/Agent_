// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/stores/app-store'
import { stopHarnessStore, useHarnessStore } from '@/stores/harness-store'
import { stopUpdateStore, useUpdateStore } from '@/stores/update-store'
import '@/plugins'
import App from '@/App'
import { SidebarNav } from '../shell/sidebar-nav'

vi.mock('@/components/ui/sidebar', () => ({
  SidebarProvider: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SidebarInset: ({ children }: { children: React.ReactNode }) => <main>{children}</main>
}))

vi.mock('@/components/rooms', () => ({
  RoomsManager: () => <div data-testid="rooms-manager" />,
  RoomsView: () => null
}))

vi.mock('@/components/shell', () => ({
  AppSidebar: () => null,
  ChatWorkspace: () => <div data-testid="chat-workspace" />,
  SidebarColumnHandle: () => null,
  SidebarNav: () => <nav data-testid="app-nav" />
}))

vi.mock('@/components/shell/new-session-dialog', () => ({
  NewSessionDialog: () => null
}))

vi.mock('@/components/agents', () => ({ AgentManager: () => null }))
vi.mock('@/components/activity', () => ({ ActivityList: () => null }))
vi.mock('@/components/explorer', () => ({ ExplorerView: () => null }))
vi.mock('@/components/projects', () => ({ ProjectsView: () => null }))
vi.mock('@/components/schedules', () => ({
  SchedulesManager: () => null,
  SchedulesView: () => null
}))
vi.mock('@/components/settings', () => ({ SettingsPane: () => null }))
vi.mock('@/components/toolbox', () => ({
  ToolboxManager: () => null,
  ToolboxView: () => null
}))
vi.mock('@/components/shell/agents-view', () => ({ AgentsView: () => null }))
vi.mock('@/components/shell/sessions-view', () => ({ SessionsView: () => null }))
vi.mock('@/components/tools', () => ({
  BrowserPane: () => null,
  McpPane: () => null,
  TerminalPane: () => null
}))
vi.mock('@/components/harnesses/harness-notice', () => ({ HarnessNotice: () => null }))
vi.mock('@/components/notifications/notification-stack', () => ({
  NotificationStack: ({ children }: { children: React.ReactNode }) => <>{children}</>
}))
vi.mock('@/components/updates', () => ({ UpdateToast: () => null }))

const initialAppState = useAppStore.getState()

function installApi(): void {
  const api = {
    bootstrap: vi.fn(async () => {
      throw new Error('unavailable in test')
    }),
    onBrowserHumanRequested: vi.fn(() => () => {}),
    onUpdateState: vi.fn(() => () => {}),
    getUpdateState: vi.fn(async () => {
      throw new Error('unavailable in test')
    }),
    onHarnessState: vi.fn(() => () => {}),
    getHarnessState: vi.fn(async () => {
      throw new Error('unavailable in test')
    }),
    setClaudePath: vi.fn(async () => {
      throw new Error('unavailable in test')
    }),
    getAcpProfiles: vi.fn(async () => []),
    setAcpProfiles: vi.fn(async () => []),
    respondRoom: vi.fn(async () => null)
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
}

beforeEach(() => {
  stopUpdateStore()
  stopHarnessStore()
  useUpdateStore.setState({
    state: null,
    action: null,
    error: null,
    started: false,
    loading: false
  })
  useHarnessStore.setState({
    snapshot: null,
    loadError: null,
    actions: { opencode: null, codex: null, claude: null },
    errors: { opencode: null, codex: null, claude: null },
    started: false,
    loading: false
  })
  useAppStore.setState(initialAppState, true)
  installApi()
})

afterEach(() => {
  cleanup()
  useAppStore.setState(initialAppState, true)
  stopUpdateStore()
  stopHarnessStore()
  vi.restoreAllMocks()
})

describe('rooms module visibility', () => {
  it('hides the rooms module from navigation while the orchestrator flag is off and shows it when on', () => {
    useAppStore.setState({ harnessOrchestrator: false })
    render(
      <TooltipProvider>
        <SidebarNav />
      </TooltipProvider>
    )

    expect(screen.getByRole('button', { name: label('module.sessions.name') })).toBeTruthy()
    expect(screen.queryByRole('button', { name: label('module.rooms.name') })).toBeNull()

    act(() => useAppStore.setState({ harnessOrchestrator: true }))
    expect(screen.getByRole('button', { name: label('module.rooms.name') })).toBeTruthy()
  })
})

describe('App rooms gate', () => {
  it('does not render RoomsManager when the flag is off even with rooms selected', () => {
    useAppStore.setState({ sidebarView: 'rooms', harnessOrchestrator: false })
    render(<App />)

    expect(screen.queryByTestId('rooms-manager')).toBeNull()
    expect(screen.getByTestId('chat-workspace')).toBeTruthy()
  })

  it('renders RoomsManager when the flag is on and the rooms view is selected', () => {
    useAppStore.setState({ sidebarView: 'rooms', harnessOrchestrator: true })
    render(<App />)

    expect(screen.getByTestId('rooms-manager')).toBeTruthy()
    expect(screen.queryByTestId('chat-workspace')).toBeNull()
  })
})
