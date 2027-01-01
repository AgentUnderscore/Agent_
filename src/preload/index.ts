import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopApi } from '../shared/api'
import type { BrowserHumanRequestEvent, BrowserStateUpdate } from '../shared/browser'
import type { UpdateState } from '../shared/update'
import type { HarnessSnapshot } from '../shared/harness'
import type { RoomChangedEvent } from '../shared/harness/room'
import type { AppEvent } from '../shared/events'
import type {
  TerminalAttachInput,
  TerminalActivityEvent,
  TerminalCreateInput,
  TerminalDataEvent,
  TerminalExitEvent
} from '../shared/terminal'

const api: DesktopApi = {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  workspaceInfo: () => ipcRenderer.invoke('workspace:info'),
  chooseWorkspaceFolder: () => ipcRenderer.invoke('workspace:chooseFolder'),
  storageInfo: () => ipcRenderer.invoke('storage:info'),
  inspectStorageTarget: (input) => ipcRenderer.invoke('storage:inspectTarget', input),
  requestStorageMove: (input) => ipcRenderer.invoke('storage:requestMove', input),
  cancelStorageMove: () => ipcRenderer.invoke('storage:cancelMove'),
  restartApp: () => ipcRenderer.invoke('storage:restart'),
  memoryForget: (input) => ipcRenderer.invoke('memory:forget', input),
  memoryListCandidates: (input) => ipcRenderer.invoke('memory:listCandidates', input),
  memoryPromote: (input) => ipcRenderer.invoke('memory:promote', input),
  memoryArchive: (input) => ipcRenderer.invoke('memory:archive', input),
  getMemorySettings: () => ipcRenderer.invoke('memory:getSettings'),
  saveMemorySettings: (input) => ipcRenderer.invoke('memory:saveSettings', input),
  setWorkspaceRoot: (input) => ipcRenderer.invoke('settings:setWorkspaceRoot', input),
  setImagesRoot: (input) => ipcRenderer.invoke('settings:setImagesRoot', input),
  setModule: (input) => ipcRenderer.invoke('settings:setModule', input),
  setShowOpenCodeAgents: (input) => ipcRenderer.invoke('settings:setOpenCodeAgents', input),
  setAvatarPack: (input) => ipcRenderer.invoke('settings:setAvatarPack', input),
  setDefaultAvatarPack: (input) => ipcRenderer.invoke('settings:setDefaultAvatarPack', input),
  setDefaultAvatarBackground: (input) =>
    ipcRenderer.invoke('settings:setDefaultAvatarBackground', input),
  setAgentDefaults: (input) => ipcRenderer.invoke('settings:setAgentDefaults', input),
  setAutoPaidFallback: (input) => ipcRenderer.invoke('settings:setAutoPaidFallback', input),
  setTerminalPalette: (input) => ipcRenderer.invoke('settings:setTerminalPalette', input),
  setReplyTextSize: (input) => ipcRenderer.invoke('settings:setReplyTextSize', input),
  setReplyHighlight: (input) => ipcRenderer.invoke('settings:setReplyHighlight', input),
  setKeepRunningInTray: (input) => ipcRenderer.invoke('settings:setKeepRunningInTray', input),
  setToolboxShortcut: (input) => ipcRenderer.invoke('settings:setToolboxShortcut', input),
  setA2uiChooser: (input) => ipcRenderer.invoke('settings:setA2uiChooser', input),
  setA2uiChooserThreshold: (input) => ipcRenderer.invoke('settings:setA2uiChooserThreshold', input),
  setScreen: (input) => ipcRenderer.invoke('settings:setScreen', input),
  listScreenChecks: () => ipcRenderer.invoke('screen:catalog'),
  setUpdates: (input) => ipcRenderer.invoke('settings:setUpdates', input),
  getUpdateState: () => ipcRenderer.invoke('updates:getState'),
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  dismissUpdate: () => ipcRenderer.invoke('updates:dismiss'),
  onUpdateState: (listener) => {
    const handler = (_event: unknown, state: UpdateState): void => listener(state)
    ipcRenderer.on('updates:stateChanged', handler)
    return () => {
      ipcRenderer.removeListener('updates:stateChanged', handler)
    }
  },
  getHarnessState: () => ipcRenderer.invoke('harness:getState'),
  refreshHarness: (harness) => ipcRenderer.invoke('harness:refresh', harness),
  upgradeHarness: (harness) => ipcRenderer.invoke('harness:upgrade', harness),
  setClaudePath: (input) => ipcRenderer.invoke('harness:setClaudePath', input),
  getAcpProfiles: () => ipcRenderer.invoke('harness:getAcpProfiles'),
  setAcpProfiles: (input) => ipcRenderer.invoke('harness:setAcpProfiles', input),
  getRemoteProfiles: () => ipcRenderer.invoke('harness:getRemoteProfiles'),
  setRemoteProfiles: (input) => ipcRenderer.invoke('harness:setRemoteProfiles', input),
  setRemoteProfileCredential: (input) =>
    ipcRenderer.invoke('harness:setRemoteProfileCredential', input),
  onHarnessState: (listener) => {
    const handler = (_event: unknown, snapshot: HarnessSnapshot): void => listener(snapshot)
    ipcRenderer.on('harness:stateChanged', handler)
    return () => {
      ipcRenderer.removeListener('harness:stateChanged', handler)
    }
  },
  getA2aState: () => ipcRenderer.invoke('a2a:getState'),
  setA2aSettings: (input) => ipcRenderer.invoke('a2a:setSettings', input),
  copyA2aToken: () => ipcRenderer.invoke('a2a:copyToken'),
  listRooms: () => ipcRenderer.invoke('rooms:list'),
  listRoomAdapters: () => ipcRenderer.invoke('rooms:adapters'),
  getRoomSnapshot: (roomId) => ipcRenderer.invoke('rooms:snapshot', { roomId }),
  createRoom: (input) => ipcRenderer.invoke('rooms:create', input),
  postRoomMessage: (input) => ipcRenderer.invoke('rooms:postMessage', input),
  cancelRoomTask: (input) => ipcRenderer.invoke('rooms:cancelTask', input),
  respondRoom: (input) => ipcRenderer.invoke('rooms:respond', input),
  onRoomChanged: (listener) => {
    const handler = (_event: unknown, change: RoomChangedEvent): void => listener(change)
    ipcRenderer.on('rooms:changed', handler)
    return () => {
      ipcRenderer.removeListener('rooms:changed', handler)
    }
  },
  setMcpServerEnabled: (input) => ipcRenderer.invoke('settings:setMcpEnabled', input),
  discoverMcpServers: () => ipcRenderer.invoke('mcp:discover'),
  authorizeMcpBroker: (input) => ipcRenderer.invoke('mcp:brokerAuthorize', input),
  mcpBrokerStatus: (input) => ipcRenderer.invoke('mcp:brokerStatus', input),
  setMcpDiscoveredEnabled: (input) => ipcRenderer.invoke('settings:setMcpDiscovered', input),
  addMcpServer: (input) => ipcRenderer.invoke('settings:addMcpServer', input),
  mcpSecretStorageAvailable: () => ipcRenderer.invoke('mcp:secretStorageAvailable'),
  applyMcpPreset: (input) => ipcRenderer.invoke('settings:applyMcpPreset', input),
  setMcpPresetEnabled: (input) => ipcRenderer.invoke('settings:setMcpPresetEnabled', input),
  setMcpClientId: (input) => ipcRenderer.invoke('settings:setMcpClientId', input),
  listCredentials: () => ipcRenderer.invoke('credentials:list'),
  saveCredential: (input) => ipcRenderer.invoke('credentials:save', input),
  removeCredential: (input) => ipcRenderer.invoke('credentials:remove', input),
  mcpEnvStatus: (input) => ipcRenderer.invoke('mcp:envStatus', input),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', { url }),
  listSchedules: () => ipcRenderer.invoke('schedule:list'),
  createSchedule: (input) => ipcRenderer.invoke('schedule:create', input),
  updateSchedule: (input) => ipcRenderer.invoke('schedule:update', input),
  deleteSchedule: (id, deleteSessions) =>
    ipcRenderer.invoke('schedule:remove', { id, deleteSessions }),
  runScheduleNow: (id) => ipcRenderer.invoke('schedule:run', { id }),
  listScheduleRuns: (id) => ipcRenderer.invoke('schedule:runs', { id }),
  markScheduleNotificationsRead: (id) => ipcRenderer.invoke('schedule:readNotifications', { id }),
  nextScheduleRun: (cron) => ipcRenderer.invoke('schedule:next', { cron }),
  estimateSchedule: (input) => ipcRenderer.invoke('schedule:estimate', input),
  listScheduleProposals: (status) => ipcRenderer.invoke('schedule:proposals', { status }),
  getScheduleProposal: (id) => ipcRenderer.invoke('schedule:proposal', { id }),
  repinScheduleProposal: (input) => ipcRenderer.invoke('schedule:repinProposal', input),
  decideScheduleProposal: (input) => ipcRenderer.invoke('schedule:decideProposal', input),
  listTools: (includeArchived) => ipcRenderer.invoke('tool:list', { includeArchived }),
  searchTools: (input) => ipcRenderer.invoke('tool:search', input),
  checkTool: (input) => ipcRenderer.invoke('tool:check', input),
  getTool: (id) => ipcRenderer.invoke('tool:get', { id }),
  createTool: (input) => ipcRenderer.invoke('tool:create', input),
  updateTool: (input) => ipcRenderer.invoke('tool:update', input),
  archiveTool: (id) => ipcRenderer.invoke('tool:archive', { id }),
  restoreTool: (id) => ipcRenderer.invoke('tool:restore', { id }),
  runTool: (input) => ipcRenderer.invoke('tool:run', input),
  listToolProposals: (status) => ipcRenderer.invoke('tool:proposals', { status }),
  getToolProposal: (id) => ipcRenderer.invoke('tool:proposal', { id }),
  decideToolProposal: (input) => ipcRenderer.invoke('tool:decideProposal', input),
  onSchedulesChanged: (listener) => {
    const handler = (): void => listener()
    ipcRenderer.on('schedules:changed', handler)
    return () => {
      ipcRenderer.removeListener('schedules:changed', handler)
    }
  },
  listRoles: () => ipcRenderer.invoke('role:list'),
  createRole: (input) => ipcRenderer.invoke('role:create', input),
  updateRole: (input) => ipcRenderer.invoke('role:update', input),
  removeRole: (id) => ipcRenderer.invoke('role:remove', { id }),
  listTeams: () => ipcRenderer.invoke('team:list'),
  createTeam: (input) => ipcRenderer.invoke('team:create', input),
  updateTeam: (input) => ipcRenderer.invoke('team:update', input),
  removeTeam: (id) => ipcRenderer.invoke('team:remove', { id }),
  installTeamPreset: (input) => ipcRenderer.invoke('team:installPreset', input),
  setPresetTeamMode: (input) => ipcRenderer.invoke('settings:setPresetTeamMode', input),
  listProjects: () => ipcRenderer.invoke('project:list'),
  writeHandoff: (input) => ipcRenderer.invoke('handoff:write', input),
  createProject: (input) => ipcRenderer.invoke('project:create', input),
  updateProject: (input) => ipcRenderer.invoke('project:update', input),
  removeProject: (input) => ipcRenderer.invoke('project:remove', input),
  listChats: () => ipcRenderer.invoke('chat:list'),
  createChat: (input) => ipcRenderer.invoke('chat:create', input),
  convertSession: (input) => ipcRenderer.invoke('chat:convert', input),
  updateChatParticipants: (input) => ipcRenderer.invoke('chat:updateParticipants', input),
  switchTeam: (input) => ipcRenderer.invoke('chat:switchTeam', input),
  removeChat: (id) => ipcRenderer.invoke('chat:remove', { id }),
  createBot: (input) => ipcRenderer.invoke('bot:create', input),
  updateBot: (input) => ipcRenderer.invoke('bot:update', input),
  listSessions: () => ipcRenderer.invoke('session:list'),
  createSession: (input) => ipcRenderer.invoke('session:create', input),
  messages: (sessionID) => ipcRenderer.invoke('session:messages', { sessionID }),
  sessionContextUsage: (sessionID) => ipcRenderer.invoke('session:contextUsage', { sessionID }),
  compactSession: (sessionID) => ipcRenderer.invoke('session:compact', { sessionID }),
  a2uiSurfaces: (sessionID) => ipcRenderer.invoke('a2ui:surfaces', { sessionID }),
  a2uiActions: (sessionID) => ipcRenderer.invoke('a2ui:actions', { sessionID }),
  a2uiSubmitAction: (input) => ipcRenderer.invoke('a2ui:submitAction', input),
  a2uiRetryAction: (input) => ipcRenderer.invoke('a2ui:retryAction', input),
  browserState: (sessionID) => ipcRenderer.invoke('browser:getState', { sessionID }),
  browserNavigate: (input) => ipcRenderer.invoke('browser:navigate', input),
  browserCommand: (input) => ipcRenderer.invoke('browser:command', input),
  browserSetBounds: (input) => ipcRenderer.invoke('browser:setBounds', input),
  browserSetControl: (input) => ipcRenderer.invoke('browser:setControl', input),
  browserReplyHuman: (input) => ipcRenderer.invoke('browser:replyHuman', input),
  onBrowserState: (listener) => {
    const handler = (_event: unknown, update: BrowserStateUpdate): void => listener(update)
    ipcRenderer.on('browser:stateChanged', handler)
    return () => {
      ipcRenderer.removeListener('browser:stateChanged', handler)
    }
  },
  onBrowserHumanRequested: (listener) => {
    const handler = (_event: unknown, event: BrowserHumanRequestEvent): void => listener(event)
    ipcRenderer.on('browser:humanRequested', handler)
    return () => {
      ipcRenderer.removeListener('browser:humanRequested', handler)
    }
  },
  sessionAgents: (sessionID) => ipcRenderer.invoke('session:agents', { sessionID }),
  sessionDiff: (input) => ipcRenderer.invoke('session:diff', input),
  prompt: (input) => ipcRenderer.invoke('session:prompt', input),
  inbox: (sessionID) => ipcRenderer.invoke('session:inbox', { sessionID }),
  inboxMessages: (sessionID) => ipcRenderer.invoke('session:inboxMessages', { sessionID }),
  setInboxDelivery: (input) => ipcRenderer.invoke('session:setInboxDelivery', input),
  clearInbox: (sessionID) => ipcRenderer.invoke('session:clearInbox', { sessionID }),
  forkSession: (sessionID) => ipcRenderer.invoke('session:fork', { sessionID }),
  createFork: (input) => ipcRenderer.invoke('session:createFork', input),
  listForks: () => ipcRenderer.invoke('session:listForks'),
  forgetFork: (input) => ipcRenderer.invoke('session:forgetFork', input),
  interrupt: (sessionID) => ipcRenderer.invoke('session:interrupt', { sessionID }),
  setModel: (input) => ipcRenderer.invoke('session:setModel', input),
  setAgent: (input) => ipcRenderer.invoke('session:setAgent', input),
  renameSession: (input) => ipcRenderer.invoke('session:rename', input),
  moveSessionToProject: (input) => ipcRenderer.invoke('session:moveToProject', input),
  removeSession: (sessionID) => ipcRenderer.invoke('session:remove', { sessionID }),
  listPermissions: (botID) => ipcRenderer.invoke('permission:list', { botID }),
  replyPermission: (input) => ipcRenderer.invoke('permission:reply', input),
  listFiles: (input) => ipcRenderer.invoke('workspace:list', input),
  readFile: (input) => ipcRenderer.invoke('workspace:read', input),
  workspaceFileInfo: (input) => ipcRenderer.invoke('workspace:fileInfo', input),
  openWorkspaceFile: (input) => ipcRenderer.invoke('workspace:openFile', input),
  revealWorkspaceItem: (input) => ipcRenderer.invoke('workspace:revealItem', input),
  listMcpServers: (input) => ipcRenderer.invoke('mcp:list', input),
  startMcpAuth: (input) => ipcRenderer.invoke('mcp:authStart', input),
  mcpAuthStatus: (input) => ipcRenderer.invoke('mcp:authStatus', input),
  completeMcpAuth: (input) => ipcRenderer.invoke('mcp:authComplete', input),
  cancelMcpAuth: (input) => ipcRenderer.invoke('mcp:authCancel', input),
  listGitChanges: (input) => ipcRenderer.invoke('git:changes', input),
  gitDiff: (input) => ipcRenderer.invoke('git:diff', input),
  listTerminals: (target) => ipcRenderer.invoke('terminal:list', { target }),
  ensureTerminal: (input: TerminalCreateInput) => ipcRenderer.invoke('terminal:ensure', input),
  createTerminal: (input: TerminalCreateInput) => ipcRenderer.invoke('terminal:create', input),
  attachTerminal: (input: TerminalAttachInput) => ipcRenderer.invoke('terminal:attach', input),
  renameTerminal: (input) => ipcRenderer.invoke('terminal:rename', input),
  previewTerminal: (id) => ipcRenderer.invoke('terminal:preview', { id }),
  closeTerminal: (id) => ipcRenderer.send('terminal:close', { id }),
  writeTerminal: (input) => ipcRenderer.send('terminal:input', input),
  resizeTerminal: (input) => ipcRenderer.send('terminal:resize', input),
  detachTerminal: (input: { id: string; attachID: string }) =>
    ipcRenderer.send('terminal:detach', input),
  restartTerminal: (input: { id: string; attachID: string }) =>
    ipcRenderer.invoke('terminal:restart', input),
  onTerminalData: (listener) => {
    const handler = (_event: unknown, event: TerminalDataEvent): void => listener(event)
    ipcRenderer.on('terminal:data', handler)
    return () => {
      ipcRenderer.removeListener('terminal:data', handler)
    }
  },
  onTerminalExit: (listener) => {
    const handler = (_event: unknown, event: TerminalExitEvent): void => listener(event)
    ipcRenderer.on('terminal:exit', handler)
    return () => {
      ipcRenderer.removeListener('terminal:exit', handler)
    }
  },
  onTerminalActivity: (listener) => {
    const handler = (_event: unknown, event: TerminalActivityEvent): void => listener(event)
    ipcRenderer.on('terminal:activity', handler)
    return () => {
      ipcRenderer.removeListener('terminal:activity', handler)
    }
  },
  onEvent: (listener) => {
    const handler = (_event: unknown, event: AppEvent): void => listener(event)
    ipcRenderer.on('app:event', handler)
    return () => {
      ipcRenderer.removeListener('app:event', handler)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
