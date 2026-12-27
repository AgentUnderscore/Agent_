import type { AgentOption } from '../../../../shared/types'

/** The composer commands that switch the session's OpenCode agent. */
export type AgentSwitchCommand = 'plan' | 'build' | 'agent'

/** Whether a composer command name switches the session's agent. */
export function isAgentSwitchCommand(name: string): name is AgentSwitchCommand {
  return name === 'plan' || name === 'build' || name === 'agent'
}

/** What an agent switch resolves to: a catalogue agent plus any message to send. */
export type AgentCommandResolution =
  | { ok: true; target: AgentOption; text: string }
  | { ok: false; reason: 'missing' | 'unknown'; name: string }

function agentByID(agents: AgentOption[], id: string): AgentOption | undefined {
  const needle = id.toLowerCase()
  return agents.find((agent) => agent.id.toLowerCase() === needle)
}

/** Split a leading agent id off `/agent` arguments. */
function byFirstToken(agents: AgentOption[], args: string): AgentCommandResolution {
  const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(args)
  if (!match) return { ok: false, reason: 'missing', name: '' }
  const target = agentByID(agents, match[1])
  return target
    ? { ok: true, target, text: (match[2] ?? '').trim() }
    : { ok: false, reason: 'unknown', name: match[1] }
}

/** Split arguments that start with an agent's display name, longest name first. */
function byDisplayName(agents: AgentOption[], args: string): AgentCommandResolution | null {
  const lower = args.toLowerCase()
  const ordered = [...agents].sort((left, right) => right.name.length - left.name.length)
  for (const agent of ordered) {
    const name = agent.name.trim().toLowerCase()
    if (!name || !lower.startsWith(name)) continue
    const rest = args.slice(agent.name.trim().length)
    if (rest && !/^\s/.test(rest)) continue
    return { ok: true, target: agent, text: rest.trim() }
  }
  return null
}

/**
 * Resolve `/plan`, `/build` and `/agent <name> [message]` against the session's
 * catalogue. `/plan` and `/build` always target OpenCode's own agents by id;
 * `/agent` takes an agent id or display name, case-insensitively.
 */
export function resolveAgentCommand(
  name: AgentSwitchCommand,
  args: string,
  agents: AgentOption[]
): AgentCommandResolution {
  const trimmed = args.trim()
  if (name === 'plan' || name === 'build') {
    const target = agentByID(agents, name)
    return target
      ? { ok: true, target, text: trimmed }
      : { ok: false, reason: 'unknown', name }
  }
  if (!trimmed) return { ok: false, reason: 'missing', name: '' }
  const byID = byFirstToken(agents, trimmed)
  if (byID.ok) return byID
  return byDisplayName(agents, trimmed) ?? byID
}
