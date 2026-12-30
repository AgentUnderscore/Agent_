import { describe, expect, it } from 'vitest'
import { createHarnessFoundation } from './foundation'

describe('createHarnessFoundation', () => {
  it('wires the store, fake adapter registry and delegation graph', () => {
    const foundation = createHarnessFoundation(':memory:')

    expect(foundation.registry.has('fake')).toBe(true)
    expect(foundation.registry.list()).toEqual([foundation.fakeAdapter])
    expect(foundation.store.listSessions()).toEqual([])
    expect(foundation.tasks.listTasks()).toEqual([])

    const task = foundation.tasks.createTask({
      contextId: 'room-1',
      from: 'user',
      to: 'fake',
      instruction: 'smoke'
    })
    expect(foundation.tasks.getTask(task.id)?.status.state).toBe('submitted')
    foundation.store.close()
  })
})
