import { label } from '../../../../shared/labels'
import { switchSessionAgent } from '@/components/chat/agent-switch'
import { SelectField } from '@/components/common/select-field'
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
    <SelectField
      ariaLabel={label('chat.agent')}
      title={running ? label('chat.agent.busy') : undefined}
      placeholder={label('chat.default')}
      value={current}
      options={agents.map((agent) => ({ value: agent.id, label: agent.name }))}
      disabled={!session || agents.length === 0 || blocked}
      align="end"
      className="w-36 text-xs"
      onChange={(next) => {
        if (next && session && !blocked) void switchSessionAgent(session.id, next)
      }}
    />
  )
}
