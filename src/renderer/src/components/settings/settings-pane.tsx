import { XIcon } from 'lucide-react'
import { label } from '../../../../shared/labels'
import { Button } from '@/components/ui/button'
import { PageColumn, Title } from '@/components/common'
import { ToolboxSettings } from '@/components/toolbox'
import { useAppStore } from '@/stores/app-store'
import { AgentSettings } from './agent-settings'
import { A2uiSettings } from './a2ui-settings'
import { AppearanceSettings } from './appearance-settings'
import { GeneralSettings } from './general-settings'
import { HarnessSettings } from './harness-settings'
import { McpSettings } from './mcp-settings'
import { MemorySettings } from './memory-settings'
import { ModulesSettings } from './modules-settings'
import { ScreenSettings } from './screen-settings'
import { SettingsNav } from './settings-nav'
import { StorageSettings } from './storage-settings'
import { UpdatesSettings } from './updates-settings'

/**
 * Full-width settings surface, opened from the far-left cog.
 * @surface view.settings - Settings surface with General, Storage, Updates, Memory, Look and feel, Toolbox, MCP, A2UI, Screening, Harnesses, Agents, and Modules.
 */
export function SettingsPane(): React.JSX.Element {
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen)
  const tab = useAppStore((state) => state.settingsSection)
  const setTab = useAppStore((state) => state.setSettingsSection)

  return (
    <PageColumn>
      <header className="flex h-12 shrink-0 items-center border-b border-border/60 px-4">
        <Title as="h1">{label('settings.title')}</Title>
        <Button
          variant="ghost"
          size="sm"
          className="ms-auto"
          onClick={() => setSettingsOpen(false)}
        >
          <XIcon />
          {label('settings.close')}
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        <SettingsNav tab={tab} onSelect={setTab} />
        {tab === 'toolbox' ? (
          // The Toolbox section owns its own scrolling and its own split, so it
          // fills the content area without the reading-width wrapper.
          <ToolboxSettings />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="@container mx-auto w-full max-w-4xl px-6 py-6">
              {tab === 'general' ? (
                <GeneralSettings />
              ) : tab === 'storage' ? (
                <StorageSettings />
              ) : tab === 'updates' ? (
                <UpdatesSettings />
              ) : tab === 'memory' ? (
                <MemorySettings />
              ) : tab === 'appearance' ? (
                <AppearanceSettings />
              ) : tab === 'modules' ? (
                <ModulesSettings />
              ) : tab === 'mcp' ? (
                <McpSettings />
              ) : tab === 'a2ui' ? (
                <A2uiSettings />
              ) : tab === 'screen' ? (
                <ScreenSettings />
              ) : tab === 'opencode' ? (
                <HarnessSettings />
              ) : (
                <AgentSettings section={tab} />
              )}
            </div>
          </div>
        )}
      </div>
    </PageColumn>
  )
}
