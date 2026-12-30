import { ipcMain } from 'electron'
import { isAbsolute } from 'node:path'
import { requirePreset } from '../../../shared/mcp-presets'
import {
  addMcpServerSchema,
  applyMcpPresetSchema,
  setMcpClientIdSchema,
  setMcpDiscoveredSchema,
  setMcpPresetEnabledSchema,
  setMcpServerEnabledSchema
} from '../../../shared/mcp-settings'
import {
  setReplyHighlightSchema,
  setReplyTextSizeSchema
} from '../../../shared/reply-text-settings'
import { setPresetTeamModeSchema } from '../../../shared/preset-settings'
import { setA2uiChooserSchema, setA2uiChooserThresholdSchema } from '../../../shared/a2ui-settings'
import { screenSettingsPatchSchema } from '../../../shared/screen-settings'
import {
  DEFAULT_UPDATE_SETTINGS,
  applyUpdateSettingsPatch,
  updateSettingsPatchSchema
} from '../../../shared/update'
import {
  setAgentDefaultsSchema,
  setAvatarPackSchema,
  setDefaultAvatarBackgroundSchema,
  setDefaultAvatarPackSchema,
  setEnabledSchema,
  setImagesRootSchema,
  setModuleSchema,
  setTerminalPaletteSchema,
  setWorkspaceRootSchema
} from '../../../shared/settings'
import { setPresetTeamMode } from '../../teams/preset-settings'
import { saveScreenSettings } from '../../screen/preferences'
import type { Services } from '../../composition'

/** Register the preferences that change how the app looks. */
function registerAppearanceHandlers(services: Services): void {
  ipcMain.handle('settings:setTerminalPalette', async (_event, input: unknown) => {
    const parsed = setTerminalPaletteSchema.parse(input)
    return services.settings.setPreference({ terminalPalette: parsed.palette })
  })
  ipcMain.handle('settings:setReplyTextSize', async (_event, input: unknown) => {
    const parsed = setReplyTextSizeSchema.parse(input)
    return services.settings.setPreference(
      parsed.target === 'thinking'
        ? { thinkingTextSize: parsed.size }
        : { toolTextSize: parsed.size }
    )
  })
  ipcMain.handle('settings:setReplyHighlight', async (_event, input: unknown) => {
    const parsed = setReplyHighlightSchema.parse(input)
    return services.settings.setPreference({ replyHighlight: parsed.highlight })
  })
}

/** Register the A2UI widget-chooser preferences. */
function registerA2uiHandlers(services: Services): void {
  ipcMain.handle('settings:setA2uiChooser', async (_event, input: unknown) => {
    const parsed = setA2uiChooserSchema.parse(input)
    return services.settings.setPreference({ a2uiChooser: parsed.enabled })
  })
  ipcMain.handle('settings:setA2uiChooserThreshold', async (_event, input: unknown) => {
    const parsed = setA2uiChooserThresholdSchema.parse(input)
    return services.settings.setPreference({ a2uiChooserThreshold: parsed.threshold })
  })
}

/** Register prompt-injection screening preferences and its deterministic check catalog. */
function registerScreenHandlers(services: Services): void {
  ipcMain.handle('settings:setScreen', async (_event, input: unknown) => {
    const parsed = screenSettingsPatchSchema.parse(input)
    return saveScreenSettings(services.settings, parsed)
  })
  ipcMain.handle('screen:catalog', () => services.screen.catalog())
}

/** Register app-owned MCP server preferences. */
function registerMcpHandlers(services: Services): void {
  ipcMain.handle('settings:setMcpEnabled', async (_event, input: unknown) => {
    const parsed = setMcpServerEnabledSchema.parse(input)
    return services.mcp.setEnabled(parsed.name, parsed.enabled)
  })
  ipcMain.handle('settings:setMcpDiscovered', async (_event, input: unknown) => {
    const parsed = setMcpDiscoveredSchema.parse(input)
    return services.mcp.setDiscoveredEnabled(parsed.name, parsed.enabled)
  })
  ipcMain.handle('settings:addMcpServer', async (_event, input: unknown) => {
    const parsed = addMcpServerSchema.parse(input)
    return services.mcp.add(parsed)
  })
  ipcMain.handle('settings:applyMcpPreset', async (_event, input: unknown) => {
    const parsed = applyMcpPresetSchema.parse(input)
    return services.mcp.applyPreset(requirePreset(parsed.id), parsed.selection)
  })
  ipcMain.handle('settings:setMcpPresetEnabled', async (_event, input: unknown) => {
    const parsed = setMcpPresetEnabledSchema.parse(input)
    return services.mcp.setPresetEnabled(requirePreset(parsed.id), parsed.enabled)
  })
  ipcMain.handle('settings:setMcpClientId', async (_event, input: unknown) => {
    const parsed = setMcpClientIdSchema.parse(input)
    return services.mcp.setClientId(requirePreset(parsed.id), parsed.clientId)
  })
  ipcMain.handle('settings:setPresetTeamMode', async (_event, input: unknown) => {
    const parsed = setPresetTeamModeSchema.parse(input)
    return setPresetTeamMode(services.settings, parsed.presetID, parsed.mode)
  })
}

/**
 * Register settings reads, module toggles, visibility, avatars, models,
 * workspace folders, and app-owned MCP servers.
 */
export function registerSettingsHandlers(services: Services): void {
  ipcMain.handle('settings:get', () => services.settings.read())
  ipcMain.handle('settings:setWorkspaceRoot', async (_event, input: unknown) => {
    const parsed = setWorkspaceRootSchema.parse(input)
    if (parsed.root && !isAbsolute(parsed.root)) {
      throw new Error('Workspace folder must be an absolute path')
    }
    return services.settings.setWorkspaceRoot(parsed.root)
  })
  ipcMain.handle('settings:setImagesRoot', async (_event, input: unknown) => {
    // The service rejects a relative path; the schema only shapes the input.
    const parsed = setImagesRootSchema.parse(input)
    return services.settings.setImagesRoot(parsed.root)
  })
  ipcMain.handle('settings:setModule', async (_event, input: unknown) => {
    const parsed = setModuleSchema.parse(input)
    return services.settings.setModule(parsed.id, parsed.enabled)
  })
  ipcMain.handle('settings:setOpenCodeAgents', async (_event, input: unknown) => {
    const parsed = setEnabledSchema.parse(input)
    return services.settings.setPreference({ showOpenCodeAgents: parsed.enabled })
  })
  ipcMain.handle('settings:setAvatarPack', async (_event, input: unknown) => {
    const parsed = setAvatarPackSchema.parse(input)
    return services.settings.setAvatarPackEnabled(parsed.id, parsed.enabled)
  })
  ipcMain.handle('settings:setDefaultAvatarPack', async (_event, input: unknown) => {
    const parsed = setDefaultAvatarPackSchema.parse(input)
    return services.settings.setDefaultAvatarPack(parsed.id)
  })
  ipcMain.handle('settings:setDefaultAvatarBackground', async (_event, input: unknown) => {
    const parsed = setDefaultAvatarBackgroundSchema.parse(input)
    return services.settings.setDefaultAvatarBackground(parsed.color)
  })
  ipcMain.handle('settings:setAgentDefaults', async (_event, input: unknown) => {
    const parsed = setAgentDefaultsSchema.parse(input)
    return services.settings.setAgentDefaults(parsed)
  })
  registerAppearanceHandlers(services)
  ipcMain.handle('settings:setAutoPaidFallback', async (_event, input: unknown) => {
    const parsed = setEnabledSchema.parse(input)
    return services.settings.setPreference({ autoPaidFallback: parsed.enabled })
  })
  ipcMain.handle('settings:setKeepRunningInTray', async (_event, input: unknown) => {
    const parsed = setEnabledSchema.parse(input)
    return services.settings.setPreference({ keepRunningInTray: parsed.enabled })
  })
  ipcMain.handle('settings:setToolboxShortcut', async (_event, input: unknown) => {
    const parsed = setEnabledSchema.parse(input)
    return services.settings.setPreference({ toolboxShortcut: parsed.enabled })
  })
  registerA2uiHandlers(services)
  registerScreenHandlers(services)
  registerMcpHandlers(services)
  ipcMain.handle('settings:setUpdates', async (_event, input: unknown) => {
    const parsed = updateSettingsPatchSchema.parse(input)
    const current = (await services.settings.read()).updates ?? DEFAULT_UPDATE_SETTINGS
    const next = applyUpdateSettingsPatch(current, parsed)
    if (next.channel !== current.channel && !services.updates.canChangeChannel()) {
      throw new Error(
        'Wait for the current update check or download to finish before changing channels.'
      )
    }
    return services.settings.setPreference({ updates: next })
  })
}
