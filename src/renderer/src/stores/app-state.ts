import type { AppChannel } from '../../../shared/channel'
import type { ContextLoad, LiveCompaction } from '../../../shared/context-types'
import type { AppEvent } from '../../../shared/events'
import type { A2uiActionRecord, A2uiSurfaceRecord } from '../../../shared/a2ui-channel'
import type { MessageDelivery, PendingMessage, PromptFile } from '../../../shared/prompt-types'
import type {
  AgentIconRef,
  AgentOption,
  ApprovalPart,
  Bot,
  ChatTurn,
  ModelOption,
  ModelRef,
  ServerStatus,
  SessionSummary
} from '../../../shared/types'
import type { WorkspaceInfo } from '../../../shared/workspace'
import type { ReplyHighlight, ReplyTextSize } from '../../../shared/reply-text-settings'
import type { PresetInstallMode } from '../../../shared/preset-settings'
import type { TerminalPalette } from '../../../shared/settings'
import type {
  UpdateChannel,
  UpdatePreferenceField,
  UpdateSettingsPatch
} from '../../../shared/update'
import type { A2uiChooserThreshold } from '../../../shared/a2ui-settings'
import type {
  ScreenCheckInfo,
  ScreenSettings,
  ScreenSettingsPatch
} from '../../../shared/screen-settings'
import type { McpServerConfig, McpTransport } from '../../../shared/mcp'
import type { StorageExistingChoice, StorageInfo } from '../../../shared/storage-settings'
import type {
  MemorySettingsSaveInput,
  MemorySettingsSaveResult,
  MemorySettingsState
} from '../../../shared/memory-settings'
import type { RunState } from './event-reducer'

/** The single storage settings mutation in flight, if any. */
export type StorageOperation = 'request' | 'cancel' | 'restart'

/** Outcome of one storage settings store action. */
export type StorageActionResult = { ok: true } | { ok: false; error: string | null }

/** Outcome of one memory settings save action; a consent prompt counts as ok. */
export type MemorySettingsActionResult =
  { ok: true; result: MemorySettingsSaveResult } | { ok: false; error: string | null }

/** The reply the composer is quoting: which session, who said it, and the text. */
export interface QuotedReply {
  sessionID: string
  turnID: string
  name: string
  text: string
  /** A whole reply, or a selected passage from the transcript or a viewer. */
  source?: 'reply' | 'selection'
}

/** A partial update to an agent profile. */
export interface BotProfilePatch {
  roleID?: string
  freeModel?: ModelRef | null
  paidModel?: ModelRef | null
  skillIDs?: string[]
  description?: string
  persona?: string
  method?: string
  output?: string
  steps?: number | null
}

/** A partial update to an agent. */
export interface BotUpdate {
  color?: string
  avatar?: AgentIconRef | null
  avatarBackground?: string | null
  profile?: BotProfilePatch
}

/** Every page reachable from the settings rail. */
export type SettingsTab =
  | 'general'
  | 'storage'
  | 'updates'
  | 'memory'
  | 'appearance'
  | 'toolbox'
  | 'a2ui'
  | 'screen'
  | 'opencode'
  | 'roles'
  | 'avatars'
  | 'teams'
  | 'projects'
  | 'modules'
  | 'mcp'

/** The order sessions can be sorted in the Sessions view. */
export type SessionSort = 'recent' | 'project' | 'alphabetical' | 'reverse'

/** The status facet applied on top of search, projects, and agents. */
export type SessionStatusFilter = 'all' | 'running' | 'attention' | 'unread'

/** The active facets for the Sessions list. */
export interface SessionFacets {
  agents: string[]
  projects: string[]
  status: SessionStatusFilter
}

/** An empty facet set: every session is shown. */
export const EMPTY_SESSION_FACETS: SessionFacets = {
  agents: [],
  projects: [],
  status: 'all'
}

/** The renderer app state contract. */
export interface AppState {
  status: ServerStatus
  bots: Bot[]
  models: ModelOption[]
  agents: AgentOption[]
  /** OpenCode agents in each session's own workspace, keyed by session id. */
  sessionAgents: Record<string, AgentOption[]>
  /** Last agent chosen for each session, remembered across reloads. */
  agentChoice: Record<string, string>
  activeBotID: string | null
  selectedAgentID: string | null
  sessions: SessionSummary[]
  activeSessionID: string | null
  turns: Record<string, ChatTurn[]>
  run: Record<string, RunState>
  approvals: Record<string, ApprovalPart>
  /** Undelivered follow-up messages per session, oldest first. */
  inbox: Record<string, PendingMessage[]>
  /** Surfaces the main-process A2UI bridge recorded for each session. */
  a2uiSurfaces: Record<string, A2uiSurfaceRecord[]>
  /** Structured A2UI actions submitted for each session, oldest first. */
  a2uiActions: Record<string, A2uiActionRecord[]>
  /** Latest context-window read per session: loading, ready, unavailable or error. */
  contextUsage: Record<string, ContextLoad | undefined>
  /** Live compaction state per session, from SSE until the transcript catches up. */
  compaction: Record<string, LiveCompaction>
  sidebarView: string
  toolPanelTab: string
  selectedFile: string | null
  /** The message each session's composer is quoting, keyed by session id. */
  quotes: Record<string, QuotedReply>
  moduleOverrides: Record<string, boolean>
  settingsOpen: boolean
  settingsSection: SettingsTab
  newSessionOpen: boolean
  showOpenCodeAgents: boolean
  /** Switch free agents using an exhausted model to paid and retry once. */
  autoPaidFallback: boolean
  /** Terminal ANSI palette, persisted with settings. */
  terminalPalette: TerminalPalette
  /** Text size for Thinking headers and notes in agent replies. */
  thinkingTextSize: ReplyTextSize
  /** Text size for tool rows, drawers and output in agent replies. */
  toolTextSize: ReplyTextSize
  /** Highlight colour for headings, labels, emphasis and list markers in replies. */
  replyHighlight: ReplyHighlight
  /** Keep the app and scheduler alive in the tray when the window closes. */
  keepRunningInTray: boolean
  /** Whether Agent_ checks for updates automatically. */
  autoUpdateCheck: boolean
  /** Minutes between automatic update checks. */
  updateCheckMinutes: number
  /** Stable or opt-in beta release channel. */
  updateChannel: UpdateChannel
  /** Update preference currently being saved, kept in the store so tab switches do not unlock writes. */
  updatePreferencePending: UpdatePreferenceField | null
  /** Last update preference whose save failed, for field-adjacent error text. */
  updatePreferenceError: UpdatePreferenceField | null
  /** Show the Toolbox shortcut in the far-left nav; the Toolbox stays in Settings. */
  toolboxShortcut: boolean
  /** Let Jev suggest whether and which A2UI widget fits a reply. */
  a2uiChooser: boolean
  /** Minimum Jev confidence for accepting its A2UI widget suggestion. */
  a2uiChooserThreshold: A2uiChooserThreshold
  /** True once saved settings (including screen settings) have loaded. */
  screenLoaded: boolean
  /** Prompt-injection screening switches, disabled checks and thresholds. */
  screen: ScreenSettings
  /** Deterministic checks the screening settings UI can toggle, from the main library. */
  screenChecks: ScreenCheckInfo[]
  /** True once the check catalog loaded; an empty list before that is not an empty catalog. */
  screenChecksLoaded: boolean
  /** Last failure loading the deterministic check catalog, if any. */
  screenChecksError: string | null
  /** Field id of the screen preference currently saving, kept in the store so tab switches do not lose it. */
  screenSavePending: string | null
  /** Field id whose last screen preference save failed, kept in the store across remounts. */
  screenSaveError: string | null
  /** Every app-owned MCP server, enabled or not, persisted with settings. */
  mcpServers: McpServerConfig[]
  /** How each shipped team preset installs; absent from the map means first use. */
  presetTeamMode: Record<string, PresetInstallMode>
  workspaceInfo: WorkspaceInfo | null
  /** Effective storage location and any pending move for the next launch. */
  storageInfo: StorageInfo | null
  /** True while storage info is being read. */
  storageLoading: boolean
  /** Last storage info load failure; shown with Retry in Storage settings. */
  storageLoadError: string | null
  /** In-flight storage mutation lock, owned by the store across remounts. */
  storageOperation: StorageOperation | null
  /** Memory embedding settings, credential source and vector index status. */
  memorySettings: MemorySettingsState | null
  /** True while memory settings/status is being read. */
  memorySettingsLoading: boolean
  /** Last memory settings load failure; shown with Retry. */
  memorySettingsLoadError: string | null
  /** True while a memory settings save is in flight, owned across remounts. */
  memorySettingsSaving: boolean
  /** Last memory settings save failure, kept across remounts. */
  memorySettingsSaveError: string | null
  /** Increments on every saved memory state so a remounted page adopts it as baseline. */
  memorySettingsRevision: number
  sessionQuery: string
  sessionFacets: SessionFacets
  sessionSort: SessionSort
  appVersion: string
  /** Build channel reported by main: dev, beta, or stable. */
  appChannel: AppChannel
  /** Whether the experimental peer-room orchestrator is enabled on this launch. */
  harnessOrchestrator: boolean
  error: string | null
  /** One transient line the whole app shares; it clears itself or by the user. */
  notice: string | null
  initialised: boolean

  init(): Promise<void>
  refresh(): Promise<void>
  /** Reload only the model and agent catalogue, leaving panels and sessions alone. */
  refreshCatalog(): Promise<void>
  refreshSessions(): Promise<void>
  selectBot(botID: string): Promise<void>
  setSelectedAgentID(botID: string | null): void
  createBot(name: string, instructions?: string): Promise<void>
  updateBot(botID: string, patch: BotUpdate): Promise<void>
  selectSession(sessionID: string): Promise<void>
  openSession(session: SessionSummary): Promise<void>
  createSession(
    botID?: string,
    agent?: string,
    options?: { spendMode?: 'free' | 'paid' }
  ): Promise<void>
  removeSession(sessionID: string): Promise<void>
  /** Send a message to the active session, as a queued follow-up while it runs. */
  send(text: string, files?: PromptFile[]): Promise<void>
  /** Send a message to one session as its own turn, not a relay from another. */
  sendInSession(sessionID: string, text: string, files?: PromptFile[]): Promise<void>
  /** Send a message to another session, keeping that session's context. */
  sendToSession(sessionID: string, text: string, delivery?: MessageDelivery): Promise<void>
  /** Read the session's undelivered follow-up messages from the server. */
  loadInbox(sessionID: string): Promise<void>
  /** Read the persisted A2UI surfaces and structured actions for a session. */
  loadA2ui(sessionID: string): Promise<void>
  /** Read one session's context-window usage and record loading/ready/unavailable/error. */
  loadContextUsage(sessionID: string): Promise<void>
  /** Queue a manual compaction for one session; rejects when OpenCode refuses. */
  compactSession(sessionID: string): Promise<{ id: string }>
  /** Retry one failed structured A2UI action through the main channel. */
  retryA2uiAction(sessionID: string, actionID: string): Promise<void>
  /** Change a pending follow-up's delivery mode, restoring it if the call fails. */
  setInboxDelivery(sessionID: string, inboxID: string, delivery: MessageDelivery): Promise<void>
  interrupt(): Promise<void>
  setModel(model: ModelRef): Promise<void>
  setAgent(agent: string): Promise<void>
  /** Switch a specific session's OpenCode agent and remember the choice. */
  switchAgent(sessionID: string, agent: string): Promise<boolean>
  /** Record an agent the main process already switched to, without calling again. */
  recordAgent(sessionID: string, agent: string): void
  /** Read the agents available in a session's workspace; defaults to the active one. */
  loadSessionAgents(sessionID?: string | null): Promise<void>
  renameSession(sessionID: string, title: string): Promise<void>
  loadApprovals(): Promise<void>
  reloadTurns(sessionID: string): Promise<void>
  resolveApproval(id: string, decision: 'once' | 'always' | 'reject'): Promise<void>
  setSidebarView(view: string): void
  setToolPanelTab(tab: string): void
  selectFile(path: string | null): void
  quoteReply(quote: QuotedReply): void
  /** Drop one session's quote; every other session keeps theirs. */
  clearQuote(sessionID: string): void
  setSettingsOpen(open: boolean): void
  setSettingsSection(section: SettingsTab): void
  setNewSessionOpen(open: boolean): void
  setShowOpenCodeAgents(enabled: boolean): Promise<void>
  setAutoPaidFallback(enabled: boolean): Promise<void>
  /** Choose whether a shipped team preset installs on first use or at startup. */
  setPresetTeamMode(presetID: string, mode: PresetInstallMode): Promise<void>
  setTerminalPalette(palette: TerminalPalette): Promise<void>
  setReplyTextSize(target: 'thinking' | 'tools', size: ReplyTextSize): Promise<void>
  setReplyHighlight(highlight: ReplyHighlight): Promise<void>
  setKeepRunningInTray(enabled: boolean): Promise<void>
  /** Save one automatic update preference; returns false when locked or rejected. */
  setUpdates(field: UpdatePreferenceField, patch: UpdateSettingsPatch): Promise<boolean>
  setToolboxShortcut(enabled: boolean): Promise<void>
  setA2uiChooser(enabled: boolean): Promise<void>
  setA2uiChooserThreshold(threshold: A2uiChooserThreshold): Promise<void>
  /** Patch screening switches, disabled checks or thresholds and store the saved result. */
  setScreen(patch: ScreenSettingsPatch): Promise<void>
  /** Retry loading the deterministic check catalog for the screening settings UI. */
  loadScreenChecks(): Promise<void>
  /** Record the in-flight screen preference field and its last save error. */
  setScreenSaveState(pending: string | null, error: string | null): void
  setMcpServerEnabled(name: string, enabled: boolean): Promise<void>
  addMcpServer(input: {
    name: string
    title?: string
    transport: McpTransport
    command?: string
    url?: string
    environment?: Record<string, string>
  }): Promise<void>
  applyMcpPreset(id: string, selection?: Array<{ name: string; scope?: string[] }>): Promise<void>
  setMcpPresetEnabled(id: string, enabled: boolean): Promise<void>
  setMcpClientId(id: string, clientId: string): Promise<void>
  setWorkspaceRoot(root: string | null): Promise<void>
  setImagesRoot(root: string | null): Promise<void>
  /** Read the effective storage location and pending move, deduped while in flight. */
  loadStorage(): Promise<void>
  /** Record a pending storage move using the returned authoritative info. */
  requestStorageMove(input: {
    target: string
    existingChoice?: StorageExistingChoice
  }): Promise<StorageActionResult>
  /** Clear a pending storage move using the returned authoritative info. */
  cancelStorageMove(): Promise<StorageActionResult>
  /** Relaunch the app once so a pending storage move applies. */
  restartApp(): Promise<StorageActionResult>
  /** Read memory embedding provider settings, key source and index/job status. */
  loadMemorySettings(): Promise<void>
  /** Save memory provider settings/key; returns a rebuild consent prompt or saved state. */
  saveMemorySettings(input: MemorySettingsSaveInput): Promise<MemorySettingsActionResult>
  /** Clear the last memory settings save failure after the next interaction. */
  clearMemorySettingsSaveError(): void
  setSessionQuery(query: string): void
  setSessionFacets(facets: SessionFacets): void
  setSessionSort(sort: SessionSort): void
  loadSettings(): Promise<void>
  setModuleEnabled(id: string, enabled: boolean): Promise<void>
  apply(event: AppEvent): void
  clearError(): void
  /** Surface a refusal or failure in the composer's error banner. */
  fail(message: string): void
  /** Show one transient notice; it replaces any current one and restarts its timer. */
  notify(text: string): void
  /** Drop the notice at once, whether it expired or the user dismissed it. */
  clearNotice(): void
}
