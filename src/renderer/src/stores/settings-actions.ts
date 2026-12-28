import { DEFAULT_A2UI_CHOOSER_THRESHOLD } from '../../../shared/a2ui-settings'
import type { AppState } from './app-state'
import { messageOf } from './store-utils'

type SetState = (partial: Partial<AppState> | ((state: AppState) => Partial<AppState>)) => void

/** Settings reads and writes shared by the app store. */
export function createSettingsActions(
  set: SetState
): Pick<
  AppState,
  | 'loadSettings'
  | 'setShowOpenCodeAgents'
  | 'setAutoPaidFallback'
  | 'setPresetTeamMode'
  | 'setTerminalPalette'
  | 'setReplyTextSize'
  | 'setReplyHighlight'
  | 'setKeepRunningInTray'
  | 'setToolboxShortcut'
  | 'setA2uiChooser'
  | 'setA2uiChooserThreshold'
  | 'setMcpServerEnabled'
  | 'addMcpServer'
  | 'applyMcpPreset'
  | 'setMcpPresetEnabled'
  | 'setMcpClientId'
  | 'setModuleEnabled'
  | 'setWorkspaceRoot'
  | 'setImagesRoot'
> {
  return {
    async loadSettings() {
      try {
        const [settings, workspaceInfo] = await Promise.all([
          window.api.getSettings(),
          window.api.workspaceInfo()
        ])
        set({
          moduleOverrides: settings.modules,
          showOpenCodeAgents: settings.showOpenCodeAgents,
          autoPaidFallback: settings.autoPaidFallback ?? false,
          terminalPalette: settings.terminalPalette ?? 'pastel',
          thinkingTextSize: settings.thinkingTextSize ?? 'small',
          toolTextSize: settings.toolTextSize ?? 'small',
          replyHighlight: settings.replyHighlight ?? 'grey',
          keepRunningInTray: settings.keepRunningInTray ?? false,
          toolboxShortcut: settings.toolboxShortcut ?? false,
          a2uiChooser: settings.a2uiChooser ?? true,
          a2uiChooserThreshold:
            settings.a2uiChooserThreshold ?? DEFAULT_A2UI_CHOOSER_THRESHOLD,
          mcpServers: settings.mcpServers,
          presetTeamMode: settings.presetTeamMode ?? {},
          workspaceInfo
        })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async setShowOpenCodeAgents(enabled) {
      try {
        const settings = await window.api.setShowOpenCodeAgents({ enabled })
        set({ showOpenCodeAgents: settings.showOpenCodeAgents })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async setAutoPaidFallback(enabled) {
      try {
        const settings = await window.api.setAutoPaidFallback({ enabled })
        set({ autoPaidFallback: settings.autoPaidFallback ?? false })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async setPresetTeamMode(presetID, mode) {
      try {
        const settings = await window.api.setPresetTeamMode({ presetID, mode })
        set({ presetTeamMode: settings.presetTeamMode ?? {} })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async setTerminalPalette(palette) {
      try {
        const settings = await window.api.setTerminalPalette({ palette })
        set({ terminalPalette: settings.terminalPalette ?? 'pastel' })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async setReplyTextSize(target, size) {
      try {
        const settings = await window.api.setReplyTextSize({ target, size })
        set({
          thinkingTextSize: settings.thinkingTextSize ?? 'small',
          toolTextSize: settings.toolTextSize ?? 'small'
        })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async setReplyHighlight(highlight) {
      try {
        const settings = await window.api.setReplyHighlight({ highlight })
        set({ replyHighlight: settings.replyHighlight ?? 'grey' })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async setKeepRunningInTray(enabled) {
      try {
        const settings = await window.api.setKeepRunningInTray({ enabled })
        set({ keepRunningInTray: settings.keepRunningInTray ?? false })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async setToolboxShortcut(enabled) {
      try {
        const settings = await window.api.setToolboxShortcut({ enabled })
        set({ toolboxShortcut: settings.toolboxShortcut ?? false })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async setA2uiChooser(enabled) {
      try {
        const settings = await window.api.setA2uiChooser({ enabled })
        set({ a2uiChooser: settings.a2uiChooser ?? true })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async setA2uiChooserThreshold(threshold) {
      try {
        const settings = await window.api.setA2uiChooserThreshold({ threshold })
        set({
          a2uiChooserThreshold: settings.a2uiChooserThreshold ?? DEFAULT_A2UI_CHOOSER_THRESHOLD
        })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async setWorkspaceRoot(root) {
      try {
        await window.api.setWorkspaceRoot({ root })
        set({ workspaceInfo: await window.api.workspaceInfo() })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async setImagesRoot(root) {
      try {
        await window.api.setImagesRoot({ root })
        set({ workspaceInfo: await window.api.workspaceInfo() })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async setMcpServerEnabled(name, enabled) {
      try {
        const settings = await window.api.setMcpServerEnabled({ name, enabled })
        set({ mcpServers: settings.mcpServers })
      } catch (error) {
        set({ error: messageOf(error) })
        throw error
      }
    },

    async addMcpServer(input) {
      try {
        const settings = await window.api.addMcpServer(input)
        set({ mcpServers: settings.mcpServers })
      } catch (error) {
        set({ error: messageOf(error) })
        throw error
      }
    },

    async applyMcpPreset(id, selection) {
      try {
        const settings = await window.api.applyMcpPreset({ id, selection })
        set({ mcpServers: settings.mcpServers })
      } catch (error) {
        set({ error: messageOf(error) })
        throw error
      }
    },

    async setMcpPresetEnabled(id, enabled) {
      try {
        const settings = await window.api.setMcpPresetEnabled({ id, enabled })
        set({ mcpServers: settings.mcpServers })
      } catch (error) {
        set({ error: messageOf(error) })
        throw error
      }
    },

    async setMcpClientId(id, clientId) {
      try {
        const settings = await window.api.setMcpClientId({ id, clientId })
        set({ mcpServers: settings.mcpServers })
      } catch (error) {
        set({ error: messageOf(error) })
        throw error
      }
    },

    async setModuleEnabled(id, enabled) {
      try {
        const settings = await window.api.setModule({ id, enabled })
        set({ moduleOverrides: settings.modules })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    }
  }
}
