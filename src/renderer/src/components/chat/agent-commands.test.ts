import { describe, expect, it } from 'vitest'
import type { AgentOption } from '../../../../shared/types'
import { isAgentSwitchCommand, resolveAgentCommand } from './agent-commands'

const agent = (id: string, name: string, mode = 'primary'): AgentOption => ({
  id,
  name,
  mode,
  description: `${name} description`
})

const AGENTS: AgentOption[] = [
  agent('build', 'Build'),
  agent('plan', 'Plan'),
  agent('assistant', 'Assistant'),
  agent('ui-designer', 'UI Designer', 'all'),
  agent('architect', 'Architect', 'all')
]

describe('agent switch commands', () => {
  it('knows only plan, build and agent', () => {
    expect(isAgentSwitchCommand('plan')).toBe(true)
    expect(isAgentSwitchCommand('build')).toBe(true)
    expect(isAgentSwitchCommand('agent')).toBe(true)
    expect(isAgentSwitchCommand('team')).toBe(false)
    expect(isAgentSwitchCommand('stop')).toBe(false)
  })

  it('switches /plan and /build to OpenCode raw agents and keeps the message', () => {
    const plan = resolveAgentCommand('plan', '  design the parser ', AGENTS)
    expect(plan).toMatchObject({ ok: true, target: { id: 'plan' }, text: 'design the parser' })
    const build = resolveAgentCommand('build', '', AGENTS)
    expect(build).toMatchObject({ ok: true, target: { id: 'build' }, text: '' })
  })

  it('reports a missing raw agent as unknown', () => {
    expect(resolveAgentCommand('plan', 'x', [agent('build', 'Build')])).toEqual({
      ok: false,
      reason: 'unknown',
      name: 'plan'
    })
  })

  it('switches /agent by id, case-insensitively, with an optional message', () => {
    expect(resolveAgentCommand('agent', 'ARCHITECT review the auth flow', AGENTS)).toMatchObject({
      ok: true,
      target: { id: 'architect' },
      text: 'review the auth flow'
    })
    expect(resolveAgentCommand('agent', 'plan', AGENTS)).toMatchObject({
      ok: true,
      target: { id: 'plan' },
      text: ''
    })
  })

  it('switches /agent by display name, including multi-word names', () => {
    expect(resolveAgentCommand('agent', 'UI Designer polish the panel', AGENTS)).toMatchObject({
      ok: true,
      target: { id: 'ui-designer' },
      text: 'polish the panel'
    })
    expect(resolveAgentCommand('agent', 'UI Designer', AGENTS)).toMatchObject({
      ok: true,
      target: { id: 'ui-designer' },
      text: ''
    })
    // A display name needs a word boundary after it.
    expect(resolveAgentCommand('agent', 'Planner do it', AGENTS)).toEqual({
      ok: false,
      reason: 'unknown',
      name: 'Planner'
    })
  })

  it('reports an empty name and an unknown name', () => {
    expect(resolveAgentCommand('agent', '   ', AGENTS)).toEqual({
      ok: false,
      reason: 'missing',
      name: ''
    })
    expect(resolveAgentCommand('agent', 'ghost do it', AGENTS)).toEqual({
      ok: false,
      reason: 'unknown',
      name: 'ghost'
    })
  })
})
