import { label } from '../../../../shared/labels'
import { switchSessionAgent } from '@/components/chat/agent-switch'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useCurrentSessionAgent, useSessionAgents } from '@/hooks/use-active-session'
import { useAppStore } from '@/stores/app-store'

/** Change the active session's OpenCode agent. */
export function AgentPicker({
  disabled = false
}: {
  /** Blocks changes while another configuration action is pending. */
  disabled?: boolean
}): React.JSX.Element {
  const catalogue = useAppStore((state) => state.agents)
  const agents = useSessionAgents(catalogue)
  const { session, running, current: currentID } = useCurrentSessionAgent(agents)
  const current = currentID ?? ''
  const blocked = disabled || running

  return (
    <Select
      value={current || null}
      disabled={!session || agents.length === 0 || blocked}
      onValueChange={(next) => {
        if (next && session && !blocked) void switchSessionAgent(session.id, next)
      }}
    >
      <SelectTrigger
        size="sm"
        aria-label={label('chat.agent')}
        title={running ? label('chat.agent.busy') : undefined}
        className="w-36 text-xs"
      >
        <SelectValue placeholder={label('chat.default')}>
          {(key: string | null) =>
            agents.find((agent) => agent.id === key)?.name ?? label('chat.default')
          }
        </SelectValue>
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false}>
        <SelectGroup>
          {agents.map((agent) => (
            <SelectItem key={agent.id} value={agent.id}>
              {agent.name}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
