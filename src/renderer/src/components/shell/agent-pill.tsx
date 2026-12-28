import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { label } from '../../../../shared/labels'
import type { AgentOption } from '../../../../shared/types'
import { MetaText, Title } from '@/components/common'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { switchSessionAgent } from '@/components/chat/agent-switch'
import { useCurrentSessionAgent, useSessionAgents } from '@/hooks/use-active-session'
import { agentDisplayName } from '@/lib/session-agent'

/** One agent in the pill's menu, marked and inert when it is already current. */
function AgentRow({
  agent,
  current,
  onPick
}: {
  agent: AgentOption
  current: boolean
  onPick: () => void
}): React.JSX.Element {
  return (
    <DropdownMenuItem
      aria-current={current ? 'true' : undefined}
      onClick={() => {
        if (!current) onPick()
      }}
      className="flex-col items-start gap-0.5 py-1.5"
    >
      <span className="flex w-full items-center gap-1.5">
        <Title truncate className="min-w-0">
          {agent.name}
        </Title>
        {current ? <CheckIcon aria-hidden className="ms-auto text-primary" /> : null}
      </span>
      {agent.description ? (
        <MetaText className="line-clamp-2 whitespace-normal">{agent.description}</MetaText>
      ) : null}
    </DropdownMenuItem>
  )
}

/**
 * When to use: show and switch the active session's OpenCode agent from the top
 * bar. Renders nothing when no session is open.
 */
export function AgentPill(): React.JSX.Element | null {
  const agents = useSessionAgents()
  const { session, running, current } = useCurrentSessionAgent(agents)
  if (!session) return null

  const name = agentDisplayName(current, agents) || label('chat.default')
  const title = running
    ? label('chat.agent.busy')
    : agents.length === 0
      ? label('chat.agent.empty')
      : label('chat.agent.choose')
  const heading = label('chat.agent.choose')

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={running || agents.length === 0}
        aria-label={label('chat.agent.switch', { name })}
        title={title}
        render={
          <Button
            variant="ghost"
            size="sm"
            className="max-w-40 min-w-0 gap-1 px-2 text-xs font-medium @max-[640px]/chat-header:max-w-24"
          />
        }
      >
        <span className="truncate @max-[400px]/chat-header:hidden">{name}</span>
        <ChevronDownIcon aria-hidden className="size-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        aria-label={heading}
        className="max-h-80 w-64 max-w-[calc(100vw-2rem)] overflow-y-auto"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>{heading}</DropdownMenuLabel>
          {agents.map((agent) => (
            <AgentRow
              key={agent.id}
              agent={agent}
              current={agent.id === current}
              onPick={() => void switchSessionAgent(session.id, agent.id)}
            />
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
