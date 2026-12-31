import { create } from 'zustand'
import type { SessionSummary } from '../../../shared/types'
import { resolveScreenSettings } from '../../../shared/screen-settings'
import { readAgentChoices, writeAgentChoices } from '../lib/session-agent'
import type { AppState } from './app-state'
import { EMPTY_SESSION_FACETS } from './app-state'
import { createAgentActions, forgetSessionAgents } from './agent-actions'
import { useAgentSettingsStore } from './agent-settings-store'
import { createA2uiFeedActions, dropA2uiSession } from './a2ui-feed'
import { createChatActions } from './chat-actions'
import { createContextActions, dropContextSession } from './context-actions'
import { createApply } from './event-apply'
import { messageOf } from './store-utils'
import { relayToSession } from './session-relay'
import { useChatStore } from './chat-store'
import { useProjectStore } from './project-store'
import { useReadStore } from './read-store'
import { useTeamStore } from './team-store'
import { createMemoryActions } from './memory-actions'
import { createSettingsActions } from './settings-actions'
import { createStorageActions } from './storage-actions'
import { createViewActions } from './view-actions'

let started = false
let catalogPending: Promise<void> | null = null

/**
 * Keep the selected session while the list still holds it, otherwise let the
 * column empty. The session list is the only record of what is open.
 */
function survivingActive(sessions: SessionSummary[], previous: string | null): string | null {
  return previous && sessions.some((session) => session.id === previous) ? previous : null
}

/** The renderer app store; select narrow slices from it. */
export const useAppStore = create<AppState>()((set, get) => ({
  status: { status: 'starting' },
  bots: [],
  models: [],
  agents: [],
  sessionAgents: {},
  agentChoice: readAgentChoices(),
  activeBotID: null,
  selectedAgentID: null,
  sessions: [],
  activeSessionID: null,
  turns: {},
  run: {},
  approvals: {},
  inbox: {},
  a2uiSurfaces: {},
  a2uiActions: {},
  contextUsage: {},
  compaction: {},
  sidebarView: 'sessions',
  toolPanelTab: 'explorer',
  selectedFile: null,
  quotes: {},
  moduleOverrides: {},
  settingsOpen: false,
  settingsSection: 'general',
  newSessionOpen: false,
  showOpenCodeAgents: true,
  autoPaidFallback: false,
  terminalPalette: 'pastel',
  thinkingTextSize: 'small',
  toolTextSize: 'small',
  replyHighlight: 'grey',
  keepRunningInTray: false,
  autoUpdateCheck: true,
  updateCheckMinutes: 30,
  updateChannel: 'stable',
  updatePreferencePending: null,
  updatePreferenceError: null,
  toolboxShortcut: false,
  a2uiChooser: true,
  a2uiChooserThreshold: 0.55,
  screenLoaded: false,
  screen: resolveScreenSettings(),
  screenChecks: [],
  screenChecksLoaded: false,
  screenChecksError: null,
  screenSavePending: null,
  screenSaveError: null,
  mcpServers: [],
  presetTeamMode: {},
  workspaceInfo: null,
  storageInfo: null,
  storageLoading: false,
  storageLoadError: null,
  storageOperation: null,
  memorySettings: null,
  memorySettingsLoading: false,
  memorySettingsLoadError: null,
  memorySettingsSaving: false,
  memorySettingsSaveError: null,
  memorySettingsRevision: 0,
  sessionQuery: '',
  sessionFacets: EMPTY_SESSION_FACETS,
  sessionSort: 'recent',
  appVersion: '',
  appChannel: 'stable',
  harnessOrchestrator: false,
  error: null,
  notice: null,
  initialised: false,

  async init() {
    if (started) return
    started = true
    try {
      const data = await window.api.bootstrap()
      set({
        status: data.status,
        appVersion: data.version,
        appChannel: data.channel,
        harnessOrchestrator: Boolean(data.harnessOrchestrator),
        bots: data.bots,
        models: data.models,
        agents: data.agents,
        activeBotID: data.bots[0]?.id ?? null,
        selectedAgentID: data.bots[0]?.id ?? null,
        initialised: true
      })
      useReadStore.getState().load()
      window.api.onEvent((event) => get().apply(event))
      await Promise.allSettled([
        data.bots[0] ? get().refreshSessions() : Promise.resolve(),
        get().loadSettings(),
        useAgentSettingsStore.getState().load(),
        useChatStore.getState().load(),
        useTeamStore.getState().load(),
        useProjectStore.getState().load()
      ])
      await get().loadApprovals()
    } catch (error) {
      set({ error: messageOf(error), initialised: true })
    }
  },

  async refresh() {
    try {
      const data = await window.api.bootstrap()
      set((state) => ({
        status: data.status,
        appVersion: data.version,
        appChannel: data.channel,
        harnessOrchestrator: Boolean(data.harnessOrchestrator),
        bots: data.bots,
        models: data.models,
        agents: data.agents,
        activeBotID: state.activeBotID ?? data.bots[0]?.id ?? null,
        selectedAgentID:
          state.selectedAgentID && data.bots.some((bot) => bot.id === state.selectedAgentID)
            ? state.selectedAgentID
            : (data.bots[0]?.id ?? null)
      }))
      await get().refreshSessions()
      await useAgentSettingsStore.getState().load()
      await useChatStore.getState().load()
      await useTeamStore.getState().load()
      await useProjectStore.getState().load()
      await get().loadApprovals()
      const active = get().activeSessionID
      if (active) {
        await get().loadInbox(active)
        await get().loadSessionAgents(active)
      }
    } catch (error) {
      set({ error: messageOf(error) })
    }
  },

  async refreshCatalog() {
    if (catalogPending) return catalogPending
    catalogPending = (async () => {
      try {
        const data = await window.api.bootstrap()
        set({ status: data.status, models: data.models, agents: data.agents })
      } catch (error) {
        set({ error: messageOf(error) })
      } finally {
        catalogPending = null
      }
    })()
    return catalogPending
  },

  async refreshSessions() {
    try {
      const sessions = await window.api.listSessions()
      const previous = get().activeSessionID
      const activeSessionID = survivingActive(sessions, previous)
      set({ sessions, activeSessionID })
    } catch (error) {
      set({ error: messageOf(error) })
    }
  },

  async selectBot(botID) {
    set({
      activeBotID: botID,
      activeSessionID: null,
      approvals: {},
      selectedFile: null,
      sidebarView: 'sessions',
      settingsOpen: false,
      sessionQuery: '',
      sessionFacets: EMPTY_SESSION_FACETS
    })
    await get().loadApprovals()
  },

  setSelectedAgentID(botID) {
    set({ selectedAgentID: botID })
  },

  async createBot(name, instructions) {
    const trimmed = name.trim()
    if (!trimmed) return
    try {
      const bot = await window.api.createBot({ name: trimmed, instructions })
      set((state) => ({
        bots: [...state.bots, bot],
        activeBotID: bot.id,
        selectedAgentID: bot.id,
        activeSessionID: null,
        approvals: {},
        selectedFile: null,
        sessionQuery: '',
        sessionFacets: EMPTY_SESSION_FACETS,
        error: null
      }))
      await get().loadApprovals()
    } catch (error) {
      set({ error: messageOf(error) })
    }
  },

  async updateBot(botID, patch) {
    try {
      const bot = await window.api.updateBot({ botID, ...patch })
      set((state) => ({
        bots: state.bots.map((item) => (item.id === botID ? bot : item))
      }))
    } catch (error) {
      set({ error: messageOf(error) })
    }
  },

  async selectSession(sessionID) {
    useReadStore.getState().markRead(sessionID)
    const session = get().sessions.find((item) => item.id === sessionID)
    const botID = session?.botID ?? get().activeBotID
    const botChanged = botID !== get().activeBotID
    set({
      activeSessionID: sessionID,
      activeBotID: botID,
      settingsOpen: false,
      ...(botChanged ? { approvals: {}, selectedFile: null } : {})
    })
    await get().reloadTurns(sessionID)
    void get().loadInbox(sessionID)
    void get().loadApprovals()
    void get().loadSessionAgents(sessionID)
    void get().loadContextUsage(sessionID)
  },

  async openSession(session) {
    useReadStore.getState().markRead(session.id)
    const botChanged = session.botID !== get().activeBotID
    set((state) => ({
      sessions: state.sessions.some((item) => item.id === session.id)
        ? state.sessions.map((item) => (item.id === session.id ? session : item))
        : [session, ...state.sessions],
      activeSessionID: session.id,
      activeBotID: session.botID,
      sidebarView: 'sessions',
      settingsOpen: false,
      newSessionOpen: false,
      sessionQuery: '',
      sessionFacets: EMPTY_SESSION_FACETS,
      ...(botChanged ? { approvals: {}, selectedFile: null } : {})
    }))
    await get().reloadTurns(session.id)
    void get().loadInbox(session.id)
    void get().loadApprovals()
    void get().loadSessionAgents(session.id)
    void get().loadContextUsage(session.id)
  },

  async createSession(botID, agent, options) {
    const target = botID ?? get().activeBotID
    if (!target) return
    try {
      const session = await window.api.createSession({
        botID: target,
        agent,
        spendMode: options?.spendMode
      })
      set((state) => ({
        sessions: [session, ...state.sessions],
        activeBotID: target,
        activeSessionID: session.id,
        turns: { ...state.turns, [session.id]: [] },
        inbox: { ...state.inbox, [session.id]: [] },
        approvals: {},
        selectedFile: null,
        settingsOpen: false,
        newSessionOpen: false,
        sessionQuery: '',
        sessionFacets: EMPTY_SESSION_FACETS
      }))
      void get().loadApprovals()
      void get().loadSessionAgents(session.id)
      void get().loadContextUsage(session.id)
    } catch (error) {
      set({ error: messageOf(error) })
    }
  },

  async removeSession(sessionID) {
    try {
      await window.api.removeSession(sessionID)
      const sessions = get().sessions.filter((session) => session.id !== sessionID)
      const activeSessionID = survivingActive(sessions, get().activeSessionID)
      set((state) => {
        const turns = { ...state.turns }
        delete turns[sessionID]
        const inbox = { ...state.inbox }
        delete inbox[sessionID]
        forgetSessionAgents(sessionID)
        const sessionAgents = { ...state.sessionAgents }
        delete sessionAgents[sessionID]
        const agentChoice = { ...state.agentChoice }
        delete agentChoice[sessionID]
        writeAgentChoices(agentChoice)
        return {
          sessions,
          turns,
          inbox,
          ...dropA2uiSession(state, sessionID),
          ...dropContextSession(state, sessionID),
          sessionAgents,
          agentChoice,
          activeSessionID
        }
      })
      await useChatStore.getState().load()
      useReadStore.getState().forget(sessionID)
    } catch (error) {
      set({ error: messageOf(error) })
    }
  },

  async sendToSession(sessionID, text, delivery = 'queue') {
    const origin = get().sessions.find((session) => session.id === get().activeSessionID)
    await relayToSession(
      set,
      sessionID,
      text,
      origin ? { id: origin.id, title: origin.title } : undefined,
      delivery
    )
  },

  async interrupt() {
    const sessionID = get().activeSessionID
    if (!sessionID) return
    const pending = Object.values(get().approvals).filter(
      (approval) => approval.sessionID === sessionID
    )
    if (pending.length > 0) {
      await Promise.allSettled(
        pending.map((approval) =>
          window.api.replyPermission({
            sessionID,
            requestID: approval.id,
            decision: 'reject'
          })
        )
      )
      set((state) => {
        const approvals = { ...state.approvals }
        for (const approval of pending) delete approvals[approval.id]
        return { approvals }
      })
    }
    try {
      await window.api.interrupt(sessionID)
    } catch (error) {
      set({ error: messageOf(error) })
    }
  },

  async setModel(model) {
    const sessionID = get().activeSessionID
    if (!sessionID) return
    try {
      await window.api.setModel({
        sessionID,
        model: { providerID: model.providerID, id: model.id, variant: model.variant }
      })
      set((state) => ({
        sessions: state.sessions.map((session) =>
          session.id === sessionID ? { ...session, model: { ...model } } : session
        )
      }))
    } catch (error) {
      set({ error: messageOf(error) })
    }
  },

  async renameSession(sessionID, title) {
    const trimmed = title.trim()
    if (!trimmed) return
    try {
      await window.api.renameSession({ sessionID, title: trimmed })
      set((state) => ({
        sessions: state.sessions.map((session) =>
          session.id === sessionID ? { ...session, title: trimmed } : session
        )
      }))
      await useChatStore.getState().load()
    } catch (error) {
      set({ error: messageOf(error) })
    }
  },

  async loadApprovals() {
    const botID = get().activeBotID
    if (!botID || get().status.status !== 'connected') return
    try {
      const pending = await window.api.listPermissions(botID)
      set((state) => {
        const approvals = { ...state.approvals }
        for (const approval of pending) approvals[approval.id] = approval
        return { approvals }
      })
    } catch (error) {
      set({ error: messageOf(error) })
    }
  },

  async resolveApproval(id, decision) {
    const approval = get().approvals[id]
    if (!approval) return
    try {
      await window.api.replyPermission({
        sessionID: approval.sessionID,
        requestID: id,
        decision
      })
      set((state) => {
        const approvals = { ...state.approvals }
        delete approvals[id]
        return { approvals }
      })
    } catch (error) {
      set({ error: messageOf(error) })
    }
  },

  apply: createApply(set, get),

  clearError() {
    set({ error: null })
  },

  fail(message) {
    set({ error: message })
  },

  ...createViewActions(set),
  ...createSettingsActions(set, get),
  ...createStorageActions(set, get),
  ...createMemoryActions(set, get),
  ...createChatActions(set, get),
  ...createAgentActions(set, get),
  ...createA2uiFeedActions(set),
  ...createContextActions(set, get)
}))
