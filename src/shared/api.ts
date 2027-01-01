import type { ContextUsage } from './context-types'
import type { AppEvent } from './events'
import type { A2uiActionRecord, A2uiActionSubmission, A2uiSurfaceRecord } from './a2ui-channel'
import type {
  BrowserAction,
  BrowserBounds,
  BrowserControl,
  BrowserHumanReplyInput,
  BrowserHumanRequestEvent,
  BrowserState,
  BrowserStateUpdate
} from './browser'
import type { CreatedFork, SessionFork, SessionForkMode } from './fork-types'
import type {
  TerminalAttachInput,
  TerminalCreateInput,
  TerminalActivityEvent,
  TerminalDataEvent,
  TerminalExitEvent,
  TerminalOpened,
  TerminalTabInfo,
  TerminalTarget
} from './terminal'
import type { GitChangesResult, GitDiff, TurnFileDiff } from './git'
import type {
  McpAuthAttempt,
  McpAuthStatus,
  McpOpenCodeServer,
  McpServerInfo,
  McpTransport
} from './mcp'
import type { CredentialProfile, EnvRequirement } from './oauth'
import type {
  ConvertSessionInput,
  CreateChatInput,
  SwitchTeamInput,
  UpdateChatParticipantsInput
} from './chat-contracts'
import type { Chat, CreatedChat } from './chat-types'
import type { CreateRoleInput, UpdateRoleInput } from './role-contracts'
import type { ReplyHighlight, ReplyTextSize } from './reply-text-settings'
import type { PresetInstallMode } from './preset-settings'
import type { Settings, SetAgentDefaultsInput, TerminalPalette } from './settings'
import type { A2uiChooserThreshold } from './a2ui-settings'
import type { ScreenCheckInfo, ScreenSettingsPatch } from './screen-settings'
import type { UpdateSettingsPatch, UpdateState } from './update'
import type { HarnessId, HarnessSnapshot } from './harness'
import type { AcpProfile, SetAcpProfilesInput } from './harness/acp'
import type {
  RemoteProfile,
  RemoteProfileCredentialState,
  RemoteProfilesState,
  SetRemoteProfileCredentialInput,
  SetRemoteProfilesInput
} from './harness/remote'
import type { A2aState, SetA2aServerInput } from './a2a-server'
import type { Task } from './harness/domain'
import type { Receipt, RuntimeResponse } from './harness/runtime'
import type {
  CreateRoomInput,
  PostRoomMessageInput,
  PostRoomMessageResult,
  Room,
  RoomAdapterInfo,
  RoomChangedEvent,
  RoomSnapshot
} from './harness/room'
import type { CreateTeamInput, UpdateTeamInput } from './team-contracts'
import type { Team } from './team-types'
import type {
  CreateProjectInput,
  MoveSessionToProjectInput,
  RemoveProjectInput,
  UpdateProjectInput
} from './project-contracts'
import type { Project } from './project-types'
import type { FileInfo, FileReadResult, WorkspaceFileRef, WorkspaceInfo } from './workspace'
import type {
  StorageExistingChoice,
  StorageInfo,
  StorageTargetInspection
} from './storage-settings'
import type {
  MemorySettingsSaveInput,
  MemorySettingsSaveResult,
  MemorySettingsState
} from './memory-settings'
import type { MemoryCandidateListOptions, MemoryRecord } from './memory'
import type {
  CreateScheduleInput,
  EstimateScheduleInput,
  Schedule,
  ScheduleEstimate,
  ScheduleRun,
  UpdateScheduleInput
} from './schedule-types'
import type {
  DecideScheduleProposalInput,
  RepinScheduleProposalInput,
  ScheduleProposal,
  ScheduleProposalStatus
} from './schedule-proposal-types'
import type {
  AgentIconRef,
  AgentOption,
  AgentRole,
  ApprovalPart,
  Bootstrap,
  Bot,
  ChatTurn,
  FileEntry,
  ModelRef,
  SessionSummary
} from './types'
import type { MessageDelivery, PendingMessage, PromptFile } from './prompt-types'
import type {
  CheckToolInput,
  CreateToolInput,
  DecideToolProposalInput,
  RunToolInput,
  SearchToolsInput,
  ToolCheck,
  ToolDetail,
  ToolManifest,
  ToolMatch,
  ToolProposal,
  ToolProposalStatus,
  ToolProposalSummary,
  ToolRunResult,
  ToolSummary,
  UpdateToolInput
} from './tool-types'

/** The narrow IPC surface exposed to the renderer as window.api. */
export interface DesktopApi {
  bootstrap(): Promise<Bootstrap>
  getSettings(): Promise<Settings>
  workspaceInfo(): Promise<WorkspaceInfo>
  chooseWorkspaceFolder(): Promise<string | null>
  /** Effective app storage location and any pending move waiting for a restart. */
  storageInfo(): Promise<StorageInfo>
  /** Inspect a candidate storage folder for existing Agent_ data before moving. */
  inspectStorageTarget(input: { target: string }): Promise<StorageTargetInspection>
  /** Record a pending storage move for the next launch; data is untouched until restart. */
  requestStorageMove(input: {
    target: string
    existingChoice?: StorageExistingChoice
  }): Promise<StorageInfo>
  /** Clear a pending storage move without touching the current location. */
  cancelStorageMove(): Promise<StorageInfo>
  /** Relaunch the app so a pending storage move is applied. */
  restartApp(): Promise<void>
  /** Forget one curated memory record (user-only); agents cannot forget records. */
  memoryForget(input: { id: string }): Promise<boolean>
  /** List proposed memory candidates awaiting user review (user-only). */
  memoryListCandidates(input?: MemoryCandidateListOptions): Promise<MemoryRecord[]>
  /** Promote one memory candidate to active (user-only). */
  memoryPromote(input: { id: string }): Promise<MemoryRecord>
  /** Archive one memory record or candidate out of default recall (user-only). */
  memoryArchive(input: { id: string }): Promise<MemoryRecord>
  /** Current memory embedding provider settings, credential source and index/job status. */
  getMemorySettings(): Promise<MemorySettingsState>
  /** Save memory provider settings and/or a write-only API key; may return a rebuild consent prompt. */
  saveMemorySettings(input: MemorySettingsSaveInput): Promise<MemorySettingsSaveResult>
  setWorkspaceRoot(input: { root: string | null }): Promise<Settings>
  /** The folder generated images belong in; null restores the default. */
  setImagesRoot(input: { root: string | null }): Promise<Settings>
  setModule(input: { id: string; enabled: boolean }): Promise<Settings>
  setShowOpenCodeAgents(input: { enabled: boolean }): Promise<Settings>
  setAvatarPack(input: { id: string; enabled: boolean }): Promise<Settings>
  setDefaultAvatarPack(input: { id: string }): Promise<Settings>
  setDefaultAvatarBackground(input: { color: string | null }): Promise<Settings>
  setAgentDefaults(input: SetAgentDefaultsInput): Promise<Settings>
  /** Opt in to switching free agents using an exhausted model to paid and retrying. */
  setAutoPaidFallback(input: { enabled: boolean }): Promise<Settings>
  setTerminalPalette(input: { palette: TerminalPalette }): Promise<Settings>
  setReplyTextSize(input: { target: 'thinking' | 'tools'; size: ReplyTextSize }): Promise<Settings>
  setReplyHighlight(input: { highlight: ReplyHighlight }): Promise<Settings>
  setKeepRunningInTray(input: { enabled: boolean }): Promise<Settings>
  setToolboxShortcut(input: { enabled: boolean }): Promise<Settings>
  /** Let Jev suggest whether and which A2UI widget to use. */
  setA2uiChooser(input: { enabled: boolean }): Promise<Settings>
  /** Minimum Jev confidence for accepting an A2UI widget suggestion. */
  setA2uiChooserThreshold(input: { threshold: A2uiChooserThreshold }): Promise<Settings>
  /** Update the prompt-injection screen master switch, detectors, checks or thresholds. */
  setScreen(input: ScreenSettingsPatch): Promise<Settings>
  /** Deterministic checks available to toggle in screening settings. */
  listScreenChecks(): Promise<ScreenCheckInfo[]>
  /** Change automatic update preferences. */
  setUpdates(input: UpdateSettingsPatch): Promise<Settings>
  /** Current automatic-update state for the toast and settings page. */
  getUpdateState(): Promise<UpdateState>
  /** Check for updates now. */
  checkForUpdates(): Promise<UpdateState>
  /** Quit and install a downloaded update. */
  installUpdate(): Promise<void>
  /** Hide the update toast for the current version this session. */
  dismissUpdate(): Promise<UpdateState>
  /** Pushes whenever the update state changes; returns an unsubscribe callback. */
  onUpdateState(listener: (state: UpdateState) => void): () => void
  /** Current harness versions and update status. */
  getHarnessState(): Promise<HarnessSnapshot>
  /** Re-probe harnesses and refresh latest published versions; one harness when given. */
  refreshHarness(harness?: HarnessId): Promise<HarnessSnapshot>
  /** Run the explicit harness upgrade action and return the new status. */
  upgradeHarness(harness?: HarnessId): Promise<HarnessSnapshot>
  /** Save or clear the manual Claude Code executable path and re-probe Claude. */
  setClaudePath(input: { path: string | null }): Promise<HarnessSnapshot>
  /** Effective ACP launch profiles, including discovered defaults when unsaved. */
  getAcpProfiles(): Promise<AcpProfile[]>
  /** Replace the saved ACP launch profile list and refresh room adapters. */
  setAcpProfiles(input: SetAcpProfilesInput): Promise<AcpProfile[]>
  /** Saved remote OpenCode/A2A profiles with per-profile credential presence. */
  getRemoteProfiles(): Promise<RemoteProfilesState>
  /** Replace saved remote profiles, sync room adapters and drop orphaned secrets. */
  setRemoteProfiles(input: SetRemoteProfilesInput): Promise<RemoteProfile[]>
  /** Store or clear the write-only credential for one saved remote profile. */
  setRemoteProfileCredential(
    input: SetRemoteProfileCredentialInput
  ): Promise<RemoteProfileCredentialState>
  /** Pushes whenever harness status changes; returns an unsubscribe callback. */
  onHarnessState(listener: (snapshot: HarnessSnapshot) => void): () => void
  /** Read the A2A v1.0 server settings and live exposure status. */
  getA2aState(): Promise<A2aState>
  /** Persist A2A server settings and apply them live; refuses when the orchestrator is off. */
  setA2aSettings(input: SetA2aServerInput): Promise<A2aState>
  /** Copy the stored A2A bearer token to the OS clipboard without returning it. */
  copyA2aToken(): Promise<void>
  /** Experimental peer rooms; all refuse when the orchestrator flag is off. */
  listRooms(): Promise<Room[]>
  /** Registered runtime adapters with capabilities and optional models for room creation. */
  listRoomAdapters(): Promise<RoomAdapterInfo[]>
  getRoomSnapshot(roomId: string): Promise<RoomSnapshot | null>
  createRoom(input: CreateRoomInput): Promise<Room>
  postRoomMessage(input: PostRoomMessageInput): Promise<PostRoomMessageResult>
  cancelRoomTask(input: { roomId: string; taskId: string }): Promise<Task[]>
  /** Answer a pending approval or question on a room participant runtime. */
  respondRoom(input: {
    roomId: string
    handle: string
    response: RuntimeResponse
  }): Promise<Receipt | null>
  onRoomChanged(listener: (change: RoomChangedEvent) => void): () => void
  setMcpServerEnabled(input: { name: string; enabled: boolean }): Promise<Settings>
  /** Servers installed in OpenCode's own config, with the app's disable choice. */
  discoverMcpServers(): Promise<McpOpenCodeServer[]>
  setMcpDiscoveredEnabled(input: { name: string; enabled: boolean }): Promise<Settings>
  addMcpServer(input: {
    name: string
    title?: string
    transport: McpTransport
    command?: string
    url?: string
    environment?: Record<string, string>
    headers?: Record<string, string>
  }): Promise<Settings>
  /** Whether the OS keychain can persist MCP secrets in this run. */
  mcpSecretStorageAvailable(): Promise<boolean>
  applyMcpPreset(input: {
    id: string
    selection?: Array<{ name: string; scope?: string[] }>
  }): Promise<Settings>
  setMcpPresetEnabled(input: { id: string; enabled: boolean }): Promise<Settings>
  /** Store the public client ID a preset's servers sign in with; not a secret. */
  setMcpClientId(input: { id: string; clientId: string }): Promise<Settings>
  /** OAuth client credentials for remote MCP servers; secrets are write-only. */
  listCredentials(): Promise<CredentialProfile[]>
  saveCredential(input: {
    id?: string
    provider: 'google'
    label: string
    clientId: string
    secret: string
  }): Promise<CredentialProfile>
  removeCredential(input: { id: string }): Promise<void>
  /** Which env vars each static server needs, and whether they resolve. */
  mcpEnvStatus(input?: { presetID?: string }): Promise<EnvRequirement[]>
  openExternal(url: string): Promise<void>
  listSchedules(): Promise<Schedule[]>
  createSchedule(input: CreateScheduleInput): Promise<Schedule>
  updateSchedule(input: UpdateScheduleInput): Promise<Schedule>
  deleteSchedule(id: string, deleteSessions?: boolean): Promise<void>
  runScheduleNow(id: string): Promise<Schedule>
  listScheduleRuns(id: string): Promise<ScheduleRun[]>
  markScheduleNotificationsRead(id: string): Promise<Schedule>
  nextScheduleRun(cron: string): Promise<number | null>
  /** Project a schedule's per-run and monthly cost before it is saved. */
  estimateSchedule(input: EstimateScheduleInput): Promise<ScheduleEstimate>
  /** Agent schedule proposals waiting for review, newest first. */
  listScheduleProposals(status?: ScheduleProposalStatus): Promise<ScheduleProposal[]>
  /** One proposal, for the review dialog. */
  getScheduleProposal(id: string): Promise<ScheduleProposal | null>
  /** Move a pending tool proposal onto the tool's current version. */
  repinScheduleProposal(input: RepinScheduleProposalInput): Promise<ScheduleProposal>
  /** Approve through the scheduler's create path, or reject without scheduling. */
  decideScheduleProposal(input: DecideScheduleProposalInput): Promise<Schedule | null>
  listTools(includeArchived?: boolean): Promise<ToolSummary[]>
  /** Weighted lexical discovery over tool metadata; no model call. */
  searchTools(input: SearchToolsInput): Promise<ToolMatch[]>
  /** Reuse/ambiguous/new verdict plus suggested category and tags, before creating. */
  checkTool(input: CheckToolInput): Promise<ToolCheck>
  getTool(id: string): Promise<ToolDetail | null>
  createTool(input: CreateToolInput): Promise<ToolManifest>
  updateTool(input: UpdateToolInput): Promise<ToolManifest>
  archiveTool(id: string): Promise<ToolManifest>
  restoreTool(id: string): Promise<ToolManifest>
  runTool(input: RunToolInput): Promise<ToolRunResult>
  /** Agent proposals waiting for review; code-free rows, newest first. */
  listToolProposals(status?: ToolProposalStatus): Promise<ToolProposalSummary[]>
  /** One proposal with its code, for the review dialog. */
  getToolProposal(id: string): Promise<ToolProposal | null>
  /** Approve through the create/update path, or reject without writing a tool. */
  decideToolProposal(input: DecideToolProposalInput): Promise<ToolManifest | null>
  onSchedulesChanged(listener: () => void): () => void
  listRoles(): Promise<AgentRole[]>
  createRole(input: CreateRoleInput): Promise<AgentRole>
  updateRole(input: UpdateRoleInput): Promise<AgentRole>
  removeRole(id: string): Promise<AgentRole[]>
  listTeams(): Promise<Team[]>
  createTeam(input: CreateTeamInput): Promise<Team>
  updateTeam(input: UpdateTeamInput): Promise<Team>
  removeTeam(id: string): Promise<Team[]>
  /** Install a shipped team preset once; returns the team it made or already had. */
  installTeamPreset(input: { presetID: string }): Promise<Team>
  /** Choose whether a shipped team preset installs on first use or at startup. */
  setPresetTeamMode(input: { presetID: string; mode: PresetInstallMode }): Promise<Settings>
  listProjects(): Promise<Project[]>
  writeHandoff(input: { directory: string; content: string }): Promise<void>
  createProject(input: CreateProjectInput): Promise<Project>
  updateProject(input: UpdateProjectInput): Promise<Project>
  removeProject(input: RemoveProjectInput): Promise<Project[]>
  listChats(): Promise<Chat[]>
  createChat(input: CreateChatInput): Promise<CreatedChat>
  convertSession(input: ConvertSessionInput): Promise<Chat>
  updateChatParticipants(input: UpdateChatParticipantsInput): Promise<Chat>
  /** Switch a session to a team, replacing its roster and brief in place. */
  switchTeam(input: SwitchTeamInput): Promise<Chat>
  removeChat(id: string): Promise<Chat[]>
  createBot(input: { name: string; instructions?: string }): Promise<Bot>
  updateBot(input: {
    botID: string
    color?: string
    avatar?: AgentIconRef | null
    avatarBackground?: string | null
  }): Promise<Bot>
  listSessions(): Promise<SessionSummary[]>
  createSession(input: {
    botID: string
    title?: string
    agent?: string
    spendMode?: 'free' | 'paid'
  }): Promise<SessionSummary>
  messages(sessionID: string): Promise<ChatTurn[]>
  /** The active epoch's context-window occupancy and breakdown, or null when unavailable. */
  sessionContextUsage(sessionID: string): Promise<ContextUsage | null>
  /** Queue a manual compaction; resolves once admitted, before the summary finishes. */
  compactSession(sessionID: string): Promise<{ id: string }>
  /** Surfaces the A2UI feed recorded from the session's validated render calls. */
  a2uiSurfaces(sessionID: string): Promise<A2uiSurfaceRecord[]>
  /** Structured A2UI actions submitted for a session, oldest first. */
  a2uiActions(sessionID: string): Promise<A2uiActionRecord[]>
  /** Submit one surface action through the serialized main-process channel. */
  a2uiSubmitAction(input: A2uiActionSubmission): Promise<A2uiActionRecord>
  /** Retry one failed A2UI action with its original message id. */
  a2uiRetryAction(input: { sessionID: string; actionID: string }): Promise<A2uiActionRecord>
  /** One session's embedded browser URL, title, loading flag, history buttons and control. */
  browserState(sessionID: string): Promise<BrowserState>
  /** Load an address or search phrase in one session's embedded browser. */
  browserNavigate(input: { sessionID: string; url: string }): Promise<BrowserState>
  /** Run one toolbar history command in one session's embedded browser. */
  browserCommand(input: { sessionID: string; action: BrowserAction }): Promise<BrowserState>
  /** Place that session's native browser view over the panel viewport, or hide it with null. */
  browserSetBounds(input: { sessionID: string; bounds: BrowserBounds | null }): Promise<void>
  /** Explicitly take over a session's browser from the agent, or hand it back. */
  browserSetControl(input: { sessionID: string; control: BrowserControl }): Promise<BrowserState>
  /** Answer one session's active human-in-the-loop request as done or cancelled. */
  browserReplyHuman(input: BrowserHumanReplyInput & { sessionID: string }): Promise<boolean>
  /** Subscribe to per-session browser state pushes from the main process. */
  onBrowserState(listener: (update: BrowserStateUpdate) => void): () => void
  /** Subscribe to a new human-in-the-loop request so the Browser panel can reveal its session. */
  onBrowserHumanRequested(listener: (event: BrowserHumanRequestEvent) => void): () => void
  /** Agents available in the session's own workspace, for switching. */
  sessionAgents(sessionID: string): Promise<AgentOption[]>
  sessionDiff(input: { sessionID: string; from?: string; to?: string }): Promise<TurnFileDiff[]>
  prompt(input: {
    sessionID: string
    id?: string
    text: string
    delivery?: MessageDelivery
    files?: PromptFile[]
  }): Promise<void>
  /** Count every item waiting in a session's inbox, including non-message work. */
  inbox(sessionID: string): Promise<number>
  /** User messages waiting in a session's inbox, oldest first. */
  inboxMessages(sessionID: string): Promise<PendingMessage[]>
  /** Change a pending message's delivery; steering delivers it at the next step. */
  setInboxDelivery(input: {
    sessionID: string
    inboxID: string
    delivery: MessageDelivery
  }): Promise<void>
  /** Drop queued messages a session has not taken yet; returns how many went. */
  clearInbox(sessionID: string): Promise<number>
  forkSession(sessionID: string): Promise<{ id: string; title: string }>
  /** Copy a session, remember where it came from, and report the mode that applies. */
  createFork(input: { sessionID: string; mode: SessionForkMode }): Promise<CreatedFork>
  /** Every fork this app recorded a source for. */
  listForks(): Promise<SessionFork[]>
  /** Drop one fork's source link without touching the fork itself. */
  forgetFork(input: { forkID: string }): Promise<void>
  interrupt(sessionID: string): Promise<void>
  setModel(input: { sessionID: string; model: ModelRef }): Promise<void>
  setAgent(input: { sessionID: string; agent: string }): Promise<void>
  renameSession(input: { sessionID: string; title: string }): Promise<void>
  moveSessionToProject(input: MoveSessionToProjectInput): Promise<Chat>
  removeSession(sessionID: string): Promise<void>
  listPermissions(botID: string): Promise<ApprovalPart[]>
  replyPermission(input: {
    sessionID: string
    requestID: string
    decision: 'once' | 'always' | 'reject'
  }): Promise<void>
  listFiles(
    input: { botID: string; path?: string } | { chatID: string; path?: string }
  ): Promise<FileEntry[]>
  readFile(
    input: { botID: string; path: string } | { chatID: string; path: string }
  ): Promise<FileReadResult>
  /** Size and type only, so the header can show a size without decoding. */
  workspaceFileInfo(input: WorkspaceFileRef): Promise<FileInfo>
  /** Opens one workspace file with the OS handler; folders are refused. */
  openWorkspaceFile(input: WorkspaceFileRef): Promise<void>
  /** Shows one workspace file or folder selected in its parent folder. */
  revealWorkspaceItem(input: WorkspaceFileRef): Promise<void>
  listMcpServers(input: { botID: string } | { chatID: string }): Promise<McpServerInfo[]>
  /**
   * Signs in to one brokered server. The app owns this flow, so the token never
   * leaves the keychain and no plaintext is written.
   */
  authorizeMcpBroker(input: { name: string; presetID?: string }): Promise<void>
  /** Whether a brokered server holds a refresh token, and when access expires. */
  mcpBrokerStatus(input: {
    name: string
    presetID?: string
  }): Promise<{ authorised: boolean; expiresAt: number | null }>
  /** Begins OAuth sign-in for one server and returns where the user must go. */
  startMcpAuth(
    input: { botID: string; server: string } | { chatID: string; server: string }
  ): Promise<McpAuthAttempt>
  /** Polls one sign-in attempt until it completes, fails or expires. */
  mcpAuthStatus(
    input:
      | { botID: string; integrationID: string; attemptID: string }
      | { chatID: string; integrationID: string; attemptID: string }
  ): Promise<McpAuthStatus>
  /** Submits the code a provider showed, finishing the attempt. */
  completeMcpAuth(
    input:
      | { botID: string; integrationID: string; attemptID: string; code: string }
      | { chatID: string; integrationID: string; attemptID: string; code: string }
  ): Promise<void>
  /** Abandons an attempt the user walked away from. */
  cancelMcpAuth(
    input:
      | { botID: string; integrationID: string; attemptID: string }
      | { chatID: string; integrationID: string; attemptID: string }
  ): Promise<void>
  listGitChanges(input: { botID: string } | { chatID: string }): Promise<GitChangesResult>
  gitDiff(
    input: { botID: string; path: string } | { chatID: string; path: string }
  ): Promise<GitDiff>
  listTerminals(target: TerminalTarget): Promise<TerminalTabInfo[]>
  ensureTerminal(input: TerminalCreateInput): Promise<TerminalOpened>
  createTerminal(input: TerminalCreateInput): Promise<TerminalOpened>
  attachTerminal(input: TerminalAttachInput): Promise<TerminalOpened>
  renameTerminal(input: { id: string; title: string }): Promise<void>
  previewTerminal(id: string): Promise<string>
  closeTerminal(id: string): void
  writeTerminal(input: { id: string; data: string }): void
  resizeTerminal(input: { id: string; cols: number; rows: number }): void
  detachTerminal(input: { id: string; attachID: string }): void
  restartTerminal(input: { id: string; attachID: string }): Promise<TerminalOpened | null>
  onTerminalData(listener: (event: TerminalDataEvent) => void): () => void
  onTerminalExit(listener: (event: TerminalExitEvent) => void): () => void
  onTerminalActivity(listener: (event: TerminalActivityEvent) => void): () => void
  onEvent(listener: (event: AppEvent) => void): () => void
}
