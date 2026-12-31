import type { ClientMcpTool } from '@opencode/client/mcp'
import { describe, expect, it, vi } from 'vitest'
import { HostToolRegistry } from './host-tools'

function tool(name: string): ClientMcpTool {
  return {
    name,
    handler: () => ({ content: [] })
  }
}

describe('HostToolRegistry', () => {
  it('reports missing and registered sources through has()', () => {
    const registry = new HostToolRegistry()
    expect(registry.has('room')).toBe(false)
    registry.register('room', () => [tool('delegate')])
    expect(registry.has('room')).toBe(true)
    expect(registry.has('other')).toBe(false)
  })

  it('lists registered sources in insertion order and skips empty builders', () => {
    const registry = new HostToolRegistry()
    const delegate = tool('delegate')
    const observe = tool('observe')
    const click = tool('click')
    registry.register('room', () => [delegate])
    registry.register('empty', () => [])
    registry.register('app_browser', () => [observe, click])

    expect(registry.list()).toEqual([
      { name: 'room', tools: [delegate] },
      { name: 'app_browser', tools: [observe, click] }
    ])
  })

  it('builds tools lazily on every list() call', () => {
    const registry = new HostToolRegistry()
    const toolboxTool = tool('toolbox_search')
    let enabled = false
    const build = vi.fn(() => (enabled ? [toolboxTool] : []))
    registry.register('toolbox', build)

    expect(registry.list()).toEqual([])
    expect(build).toHaveBeenCalledTimes(1)

    enabled = true
    const first = registry.list()
    expect(first).toEqual([{ name: 'toolbox', tools: [toolboxTool] }])
    expect(build).toHaveBeenCalledTimes(2)

    enabled = false
    expect(registry.list()).toEqual([])
  })

  it('replaces a source in place without moving its insertion order', () => {
    const registry = new HostToolRegistry()
    const replacement = tool('replacement')
    const second = tool('two')
    registry.register('first', () => [tool('one')])
    registry.register('second', () => [second])
    registry.register('first', () => [replacement])

    expect(registry.list()).toEqual([
      { name: 'first', tools: [replacement] },
      { name: 'second', tools: [second] }
    ])
    expect(registry.has('first')).toBe(true)
  })
})
