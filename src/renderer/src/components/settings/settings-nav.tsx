import { ChevronDownIcon } from 'lucide-react'
import { useState } from 'react'
import { cn } from 'cn'
import { label, type LabelKey } from '../../../../shared/labels'
import type { SettingsTab } from '@/stores/app-state'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import type { AgentSection } from './agent-settings'

export type { SettingsTab } from '@/stores/app-state'

const AGENT_SECTIONS: AgentSection[] = ['roles', 'avatars', 'teams', 'projects']

const SECTION_LABELS = {
  roles: 'settings.agents.roles',
  avatars: 'settings.agents.avatars',
  teams: 'settings.agents.teams',
  projects: 'settings.agents.projects'
} as const

function navClass(active: boolean): string {
  return cn(
    'flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm text-foreground/60 transition-colors outline-none hover:bg-muted/50 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
    active && 'bg-muted text-foreground'
  )
}

function NavItem({
  active,
  onClick,
  children
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      className={navClass(active)}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

const TOP_LEVEL: ReadonlyArray<{ tab: SettingsTab; labelKey: LabelKey }> = [
  { tab: 'general', labelKey: 'settings.tabs.general' },
  { tab: 'storage', labelKey: 'settings.tabs.storage' },
  { tab: 'updates', labelKey: 'settings.tabs.updates' },
  { tab: 'memory', labelKey: 'settings.tabs.memory' },
  { tab: 'appearance', labelKey: 'settings.tabs.appearance' },
  { tab: 'toolbox', labelKey: 'settings.tabs.toolbox' },
  { tab: 'mcp', labelKey: 'settings.tabs.mcp' },
  { tab: 'a2ui', labelKey: 'settings.tabs.a2ui' },
  { tab: 'screen', labelKey: 'settings.tabs.screening' }
]

function SimpleNavItem({
  tab,
  current,
  labelKey,
  onSelect
}: {
  tab: SettingsTab
  current: SettingsTab
  labelKey: LabelKey
  onSelect: (tab: SettingsTab) => void
}): React.JSX.Element {
  return (
    <li>
      <NavItem active={current === tab} onClick={() => onSelect(tab)}>
        {label(labelKey)}
      </NavItem>
    </li>
  )
}

const HARNESS_SECTIONS: ReadonlyArray<{ tab: SettingsTab; labelKey: LabelKey }> = [
  { tab: 'opencode', labelKey: 'settings.tabs.opencode' }
]

function CollapsibleNavGroup({
  labelKey,
  open,
  active,
  onOpenChange,
  children
}: {
  labelKey: LabelKey
  open: boolean
  active: boolean
  onOpenChange: (open: boolean) => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <li>
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <CollapsibleTrigger className={navClass(active)}>
          <span className="flex-1">{label(labelKey)}</span>
          <ChevronDownIcon
            className={cn(
              'size-4 shrink-0 text-muted-foreground transition-transform',
              open && 'rotate-180'
            )}
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className="mt-1 flex flex-col gap-1 border-l border-border/60 ps-3">{children}</ul>
        </CollapsibleContent>
      </Collapsible>
    </li>
  )
}

/** Settings rail: top-level pages with the Harnesses and Agents sections in accordions. */
export function SettingsNav({
  tab,
  onSelect
}: {
  tab: SettingsTab
  onSelect: (tab: SettingsTab) => void
}): React.JSX.Element {
  const [agentsOpen, setAgentsOpen] = useState(true)
  const [harnessesOpen, setHarnessesOpen] = useState(true)
  const agentsActive = AGENT_SECTIONS.includes(tab as AgentSection)
  const harnessesActive = tab === 'opencode'
  const harnessesExpanded = harnessesOpen || harnessesActive

  const changeAgentsOpen = (open: boolean): void => {
    setAgentsOpen(open)
    if (open && !agentsActive) onSelect('roles')
  }
  const changeHarnessesOpen = (open: boolean): void => {
    setHarnessesOpen(open)
    if (open && !harnessesActive) onSelect('opencode')
  }

  return (
    <nav
      aria-label={label('settings.title')}
      className="min-h-0 w-52 shrink-0 overflow-y-auto border-r border-border/60 p-3"
    >
      <ul className="flex flex-col gap-1">
        {TOP_LEVEL.map((item) => (
          <SimpleNavItem
            key={item.tab}
            tab={item.tab}
            current={tab}
            labelKey={item.labelKey}
            onSelect={onSelect}
          />
        ))}
        <CollapsibleNavGroup
          labelKey="settings.tabs.harnesses"
          open={harnessesExpanded}
          active={harnessesActive}
          onOpenChange={changeHarnessesOpen}
        >
          {HARNESS_SECTIONS.map((section) => (
            <li key={section.tab}>
              <NavItem active={tab === section.tab} onClick={() => onSelect(section.tab)}>
                {label(section.labelKey)}
              </NavItem>
            </li>
          ))}
        </CollapsibleNavGroup>
        <CollapsibleNavGroup
          labelKey="settings.tabs.agents"
          open={agentsOpen}
          active={agentsActive}
          onOpenChange={changeAgentsOpen}
        >
          {AGENT_SECTIONS.map((section) => (
            <li key={section}>
              <NavItem active={tab === section} onClick={() => onSelect(section)}>
                {label(SECTION_LABELS[section])}
              </NavItem>
            </li>
          ))}
        </CollapsibleNavGroup>
        <SimpleNavItem
          tab="modules"
          current={tab}
          labelKey="settings.tabs.modules"
          onSelect={onSelect}
        />
      </ul>
    </nav>
  )
}
