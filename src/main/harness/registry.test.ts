import { describe, expect, it } from 'vitest'
import { FakeRuntimeAdapter } from './fake-adapter'
import { RuntimeAdapterRegistry } from './registry'

describe('RuntimeAdapterRegistry', () => {
  it('registers, looks up and removes adapters by id', () => {
    const registry = new RuntimeAdapterRegistry()
    const adapter = new FakeRuntimeAdapter({ id: 'fake' })

    registry.register(adapter)
    expect(registry.has('fake')).toBe(true)
    expect(registry.get('fake')).toBe(adapter)
    expect(registry.require('fake')).toBe(adapter)
    expect(registry.list()).toEqual([adapter])
    expect(registry.unregister('fake')).toBe(true)
    expect(registry.has('fake')).toBe(false)
    expect(registry.unregister('fake')).toBe(false)
  })

  it('refuses duplicate and blank adapter ids', () => {
    const registry = new RuntimeAdapterRegistry()
    registry.register(new FakeRuntimeAdapter({ id: 'fake' }))

    expect(() => registry.register(new FakeRuntimeAdapter({ id: 'fake' }))).toThrow(
      /already registered/
    )
    expect(() => registry.register(new FakeRuntimeAdapter({ id: '   ' }))).toThrow(/empty/)
    expect(() => registry.require('missing')).toThrow(/not registered/)
  })
})
