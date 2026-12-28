import { CircleStopIcon, FolderIcon, Settings2Icon } from 'lucide-react'
import { label } from '../../../../shared/labels'
import { Title } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useActiveRun } from '@/hooks/use-active-session'
import { useAppStore } from '@/stores/app-store'
import { useChatStore } from '@/stores/chat-store'
import { useProjectStore } from '@/stores/project-store'
import { AgentPill } from './agent-pill'
import { ConnectionBadge } from './connection-badge'
import { ContextIndicator } from './context-indicator'
import type { ContextAdmission } from '@/components/chat/context-format'

/** The session name, run controls, and the settings toggle for this column. */
export function TopBar({
  configOpen,
  onToggleConfig,
  contextOpen,
  onToggleContext,
  contextAdmission
}: {
  configOpen: boolean
  onToggleConfig: () => void
  contextOpen: boolean
  onToggleContext: () => void
  contextAdmission?: ContextAdmission
}): React.JSX.Element {
  const sessions = useAppStore((state) => state.sessions)
  const activeSessionID = useAppStore((state) => state.activeSessionID)
  const interrupt = useAppStore((state) => state.interrupt)
  const running = useActiveRun()
  const chat = useChatStore((state) =>
    state.chats.find((item) => item.sessionID === activeSessionID)
  )
  const project = useProjectStore((state) =>
    state.projects.find((item) => item.id === chat?.projectID)
  )

  const session = sessions.find((item) => item.id === activeSessionID)

  return (
    <header className="@container/chat-header flex h-12 shrink-0 items-center gap-2 border-b border-border/60 px-3">
      <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
        {project ? (
          <span className="flex items-center gap-2 @max-[640px]/chat-header:hidden">
            <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="max-w-40 truncate text-muted-foreground">{project.name}</span>
            <span className="text-muted-foreground">/</span>
          </span>
        ) : null}
        <Title truncate>{session?.title ?? label('chat.noSession')}</Title>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <AgentPill />
        <ConnectionBadge />
        <ContextIndicator
          open={contextOpen}
          onToggle={onToggleContext}
          admission={contextAdmission}
        />
        {running ? (
          <Button
            variant="outline"
            size="sm"
            className="@max-[640px]/chat-header:size-7 @max-[640px]/chat-header:px-0"
            aria-label={label('chat.stop')}
            onClick={() => void interrupt()}
          >
            <CircleStopIcon />
            <span className="@max-[640px]/chat-header:hidden">{label('chat.stop')}</span>
          </Button>
        ) : null}
        {session ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={label('chat.settings')}
                  aria-expanded={configOpen}
                  aria-controls="session-config"
                  onClick={onToggleConfig}
                >
                  <Settings2Icon />
                </Button>
              }
            />
            <TooltipContent side="left" sideOffset={8}>
              {label('chat.settings')}
            </TooltipContent>
          </Tooltip>
        ) : null}
      </div>
    </header>
  )
}
