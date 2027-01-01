import { isAbsolute } from 'node:path'
import { DEFAULT_A2UI_CHOOSER_THRESHOLD } from '../shared/a2ui-settings'
import { resolveScreenSettings, screenSettingsSchema } from '../shared/screen-settings'
import { defaultMemorySettings, resolveMemorySettings } from '../shared/memory-settings'
import { settingsSchema } from '../shared/settings'
import type { SetAgentDefaultsInput, Settings } from '../shared/settings'
import type { AcpProfile } from '../shared/harness/acp'
import type { RemoteProfile } from '../shared/harness/remote'
import {
  a2aServerSettingsSchema,
  defaultA2aServerSettings,
  type A2aServerSettings
} from '../shared/a2a-server'
import {
  DEFAULT_UPDATE_SETTINGS,
  resolveUpdateSettings,
  type UpdateChannel,
  type UpdateSettings
} from '../shared/update'
import { JsonStore } from './storage/json-store'
import { SettingsWriteQueue } from './storage/settings-write-queue'

const defaults = (defaultUpdateChannel: UpdateChannel): Settings => ({
  version: 1,
  modules: {},
  showOpenCodeAgents: true,
  disabledAvatarPacks: [],
  defaultAvatarBackground: null,
  defaultSpendMode: 'free',
  autoPaidFallback: false,
  terminalPalette: 'pastel',
  thinkingTextSize: 'small',
  toolTextSize: 'small',
  replyHighlight: 'grey',
  keepRunningInTray: false,
  toolboxShortcut: false,
  a2uiChooser: true,
  a2uiChooserThreshold: DEFAULT_A2UI_CHOOSER_THRESHOLD,
  screen: resolveScreenSettings(),
  memory: defaultMemorySettings(),
  mcpServers: [],
  mcpDisabled: [],
  presetTeamMode: {},
  installedPresets: [],
  remoteProfiles: [],
  a2aServer: defaultA2aServerSettings(),
  updates: { ...DEFAULT_UPDATE_SETTINGS, channel: defaultUpdateChannel }
})

/** Persist per-user settings (module overrides, visibility, avatar packs, models). */
export class SettingsService {
  private readonly store: JsonStore<Settings>
  private readonly defaultUpdateChannel: UpdateChannel
  private readonly updates: SettingsWriteQueue<Settings>
  /** Main uses this to add or remove the tray after the preference changes. */
  onKeepRunningInTray: ((enabled: boolean) => void) | undefined
  /** Main uses this to reschedule automatic update checks after the preference changes. */
  onUpdatesChanged: ((updates: UpdateSettings) => void) | undefined

  constructor(file: string, defaultUpdateChannel: UpdateChannel = 'stable') {
    this.defaultUpdateChannel = defaultUpdateChannel
    this.store = new JsonStore(file, () => defaults(defaultUpdateChannel))
    this.updates = new SettingsWriteQueue(
      () => this.read(),
      (next) => this.store.write(next)
    )
  }

  async read(): Promise<Settings> {
    const raw = await this.store.read()
    let parsed = settingsSchema.safeParse(raw)
    if (!parsed.success && raw && typeof raw === 'object') {
      // A bad A2A, MCP or remote-profile block falls back alone instead of
      // discarding every unrelated preference.
      const record = raw as unknown as Record<string, unknown>
      const isolated: Array<Record<string, unknown>> = [
        { a2aServer: defaultA2aServerSettings() },
        { mcpServers: [] },
        { remoteProfiles: [] }
      ]
      for (let mask = 1; mask < 1 << isolated.length; mask += 1) {
        const candidate: Record<string, unknown> = { ...record }
        isolated.forEach((patch, index) => {
          if (mask & (1 << index)) Object.assign(candidate, patch)
        })
        const retry = settingsSchema.safeParse(candidate)
        if (retry.success) {
          parsed = retry
          break
        }
      }
    }
    if (!parsed.success) return defaults(this.defaultUpdateChannel)
    // Screen settings are validated separately so one bad screen field falls
    // back to screen defaults instead of discarding every unrelated preference.
    const screen = screenSettingsSchema.safeParse(parsed.data.screen)
    return {
      version: 1,
      modules: parsed.data.modules,
      showOpenCodeAgents: parsed.data.showOpenCodeAgents ?? true,
      disabledAvatarPacks: parsed.data.disabledAvatarPacks ?? [],
      defaultAvatarPack: parsed.data.defaultAvatarPack,
      defaultAvatarBackground: parsed.data.defaultAvatarBackground ?? null,
      defaultFreeModel: parsed.data.defaultFreeModel,
      defaultPaidModel: parsed.data.defaultPaidModel,
      defaultSpendMode: parsed.data.defaultSpendMode ?? 'free',
      autoPaidFallback: parsed.data.autoPaidFallback ?? false,
      workspaceRoot: parsed.data.workspaceRoot,
      imagesRoot: parsed.data.imagesRoot,
      claudePath: parsed.data.claudePath,
      ...(parsed.data.acpProfiles !== undefined ? { acpProfiles: parsed.data.acpProfiles } : {}),
      remoteProfiles: parsed.data.remoteProfiles ?? [],
      a2aServer: parsed.data.a2aServer ?? defaultA2aServerSettings(),
      terminalPalette: parsed.data.terminalPalette ?? 'pastel',
      thinkingTextSize: parsed.data.thinkingTextSize ?? 'small',
      toolTextSize: parsed.data.toolTextSize ?? 'small',
      replyHighlight: parsed.data.replyHighlight ?? 'grey',
      keepRunningInTray: parsed.data.keepRunningInTray ?? false,
      toolboxShortcut: parsed.data.toolboxShortcut ?? false,
      a2uiChooser: parsed.data.a2uiChooser ?? true,
      a2uiChooserThreshold: parsed.data.a2uiChooserThreshold ?? DEFAULT_A2UI_CHOOSER_THRESHOLD,
      screen: resolveScreenSettings(screen.success ? screen.data : undefined),
      memory: resolveMemorySettings(parsed.data.memory),
      mcpServers: parsed.data.mcpServers ?? [],
      mcpDisabled: parsed.data.mcpDisabled ?? [],
      presetTeamMode: parsed.data.presetTeamMode ?? {},
      installedPresets: parsed.data.installedPresets ?? [],
      updates: resolveUpdateSettings(parsed.data.updates, this.defaultUpdateChannel)
    }
  }

  async setModule(id: string, enabled: boolean): Promise<Settings> {
    return this.updates.run((current) => ({
      ...current,
      modules: { ...current.modules, [id]: enabled }
    }))
  }

  async setAvatarPackEnabled(id: string, enabled: boolean): Promise<Settings> {
    return this.updates.run((current) => {
      const disabled = new Set(current.disabledAvatarPacks)
      if (enabled) disabled.delete(id)
      else disabled.add(id)
      return {
        ...current,
        disabledAvatarPacks: [...disabled],
        ...(enabled
          ? {}
          : {
              defaultAvatarPack:
                current.defaultAvatarPack === id ? undefined : current.defaultAvatarPack
            })
      }
    })
  }

  async setDefaultAvatarPack(id: string): Promise<Settings> {
    return this.updates.run((current) => ({ ...current, defaultAvatarPack: id }))
  }

  async setDefaultAvatarBackground(color: string | null): Promise<Settings> {
    return this.updates.run((current) => ({ ...current, defaultAvatarBackground: color }))
  }

  /** Change the global model defaults and the free/paid starting mode. */
  async setAgentDefaults(input: SetAgentDefaultsInput): Promise<Settings> {
    return this.updates.run((current) => {
      const next: Settings = { ...current }
      if (input.freeModel === null) delete next.defaultFreeModel
      else if (input.freeModel) next.defaultFreeModel = input.freeModel
      if (input.paidModel === null) delete next.defaultPaidModel
      else if (input.paidModel) next.defaultPaidModel = input.paidModel
      if (input.spendMode) next.defaultSpendMode = input.spendMode
      return next
    })
  }

  /** Set or clear the parent folder for new workspaces. */
  async setWorkspaceRoot(root: string | null): Promise<Settings> {
    return this.updates.run((current) => {
      const next: Settings = { ...current }
      const trimmed = root?.trim()
      if (trimmed) next.workspaceRoot = trimmed
      else delete next.workspaceRoot
      return next
    })
  }

  /** Set or clear the folder generated images are saved to. */
  async setImagesRoot(root: string | null): Promise<Settings> {
    const trimmed = root?.trim()
    if (trimmed && !isAbsolute(trimmed)) {
      throw new Error('Images folder must be an absolute path')
    }
    return this.updates.run((current) => {
      const next: Settings = { ...current }
      if (trimmed) next.imagesRoot = trimmed
      else delete next.imagesRoot
      return next
    })
  }

  /** Persist one or two small preferences and notify listeners. */
  async setPreference(
    patch: Partial<
      Pick<
        Settings,
        | 'showOpenCodeAgents'
        | 'claudePath'
        | 'acpProfiles'
        | 'remoteProfiles'
        | 'a2aServer'
        | 'autoPaidFallback'
        | 'terminalPalette'
        | 'thinkingTextSize'
        | 'toolTextSize'
        | 'replyHighlight'
        | 'keepRunningInTray'
        | 'toolboxShortcut'
        | 'a2uiChooser'
        | 'a2uiChooserThreshold'
        | 'screen'
        | 'memory'
        | 'mcpServers'
        | 'mcpDisabled'
        | 'presetTeamMode'
        | 'installedPresets'
        | 'updates'
      >
    >
  ): Promise<Settings> {
    const next = await this.updates.run((current) => ({ ...current, ...patch }))
    if (patch.keepRunningInTray !== undefined) {
      this.onKeepRunningInTray?.(patch.keepRunningInTray)
    }
    if (patch.updates !== undefined) {
      this.onUpdatesChanged?.(patch.updates)
    }
    return next
  }
}

/** Set or clear the manual Claude Code executable path, requiring an absolute path. */
export async function setClaudePath(
  settings: SettingsService,
  path: string | null
): Promise<Settings> {
  const trimmed = path?.trim()
  if (trimmed && !isAbsolute(trimmed)) {
    throw new Error('Claude executable path must be absolute')
  }
  return settings.setPreference({ claudePath: trimmed || undefined })
}

/** Replace the persisted ACP launch profiles; an empty list disables auto-detected ones. */
export async function setAcpProfiles(
  settings: SettingsService,
  profiles: AcpProfile[]
): Promise<Settings> {
  return settings.setPreference({ acpProfiles: profiles })
}

/** Replace the persisted remote participant profiles; credentials stay in SecretStore. */
export async function setRemoteProfiles(
  settings: SettingsService,
  profiles: RemoteProfile[]
): Promise<Settings> {
  return settings.setPreference({ remoteProfiles: profiles })
}

/** Persist normalized token-free A2A server settings through the shared preference patch. */
export async function setA2aServer(
  settings: SettingsService,
  config: A2aServerSettings
): Promise<Settings> {
  const parsed = a2aServerSettingsSchema.parse(config)
  return settings.setPreference({ a2aServer: parsed })
}
