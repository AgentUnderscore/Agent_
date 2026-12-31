import { describe, expect, it } from 'vitest'
import { openHarnessDatabase } from './database'
import { DelegationGraph, type DelegationGraphOptions } from './delegation'
import { HarnessStore } from './store'

const NOW = 1_700_000_000_000

function setup(options: DelegationGraphOptions = {}): {
  store: HarnessStore
  graph: DelegationGraph
  close: () => void
} {
  const db = openHarnessDatabase(':memory:')
  const store = new HarnessStore(db)
  let sequence = 0
  const graph = new DelegationGraph(store, {
    now: () => NOW,
    idFactory: () => `generated-${++sequence}`,
    ...options
  })
  return { store, graph, close: () => db.close() }
}

describe('DelegationGraph', () => {
  it('creates a child task, completes it and delivers the result to the parent inbox', () => {
    const { store, graph, close } = setup()
    const root = graph.createTask({
      id: 'root',
      contextId: 'room-1',
      from: 'user',
      to: 'agent-a',
      instruction: 'root instruction'
    })
    expect(root.status.state).toBe('submitted')
    expect(root.history?.[0]?.parts[0]).toEqual({
      kind: 'text',
      text: 'root instruction'
    })

    const child = graph.createTask({
      id: 'child',
      contextId: 'room-1',
      parentTaskId: root.id,
      from: 'agent-a',
      to: 'agent-b',
      instruction: 'do the work',
      inputs: [{ kind: 'file', uri: 'file:///workspace/spec.md' }]
    })
    expect(child.parentTaskId).toBe('root')
    expect(child.history?.[0]?.parts).toHaveLength(2)

    expect(graph.updateState(child.id, 'working').status.state).toBe('working')
    const done = graph.completeTask(child.id, {
      summary: 'Finished the work',
      artifacts: [
        {
          artifactId: 'patch-1',
          name: 'patch',
          parts: [{ kind: 'text', text: 'diff --git a b' }]
        }
      ]
    })

    expect(done.status.state).toBe('completed')
    expect(done.artifacts).toHaveLength(2)
    expect(done.artifacts[0]?.parts[0]).toEqual({ kind: 'text', text: 'Finished the work' })
    expect(done.artifacts[1]?.artifactId).toBe('patch-1')

    const inbox = store.inbox.list('agent-a')
    expect(inbox).toHaveLength(1)
    expect(inbox[0]).toMatchObject({
      recipient: 'agent-a',
      sender: 'agent-b',
      taskId: 'child',
      kind: 'task-result',
      readAt: null
    })
    expect(inbox[0]?.message.parts).toEqual([{ kind: 'text', text: 'Finished the work' }])
    close()
  })

  it('rejects a child task beyond the configured depth limit', () => {
    const { graph, close } = setup({ maxDepth: 2 })
    graph.createTask({
      id: 'root',
      contextId: 'room-1',
      from: 'a',
      to: 'b',
      instruction: 'root'
    })
    graph.createTask({
      id: 'child',
      contextId: 'room-1',
      parentTaskId: 'root',
      from: 'b',
      to: 'c',
      instruction: 'child'
    })
    graph.createTask({
      id: 'grandchild',
      contextId: 'room-1',
      parentTaskId: 'child',
      from: 'c',
      to: 'd',
      instruction: 'grandchild'
    })

    expect(() =>
      graph.createTask({
        id: 'great-grandchild',
        contextId: 'room-1',
        parentTaskId: 'grandchild',
        from: 'd',
        to: 'e',
        instruction: 'too deep'
      })
    ).toThrow(/depth/i)
    close()
  })

  it('rejects self-delegation and delegation back to an ancestor originator', () => {
    const { graph, close } = setup()
    graph.createTask({
      id: 'root',
      contextId: 'room-1',
      from: 'a',
      to: 'b',
      instruction: 'root'
    })
    graph.createTask({
      id: 'child',
      contextId: 'room-1',
      parentTaskId: 'root',
      from: 'b',
      to: 'c',
      instruction: 'child'
    })

    expect(() =>
      graph.createTask({
        id: 'self',
        contextId: 'room-1',
        from: 'a',
        to: 'a',
        instruction: 'self'
      })
    ).toThrow(/cycle/i)
    expect(() =>
      graph.createTask({
        id: 'back',
        contextId: 'room-1',
        parentTaskId: 'child',
        from: 'c',
        to: 'a',
        instruction: 'back to a'
      })
    ).toThrow(/cycle/i)
    close()
  })

  it('cancels a task and every non-terminal descendant', () => {
    const { store, graph, close } = setup()
    graph.createTask({
      id: 'root',
      contextId: 'room-1',
      from: 'user',
      to: 'agent-a',
      instruction: 'root'
    })
    graph.createTask({
      id: 'child',
      contextId: 'room-1',
      parentTaskId: 'root',
      from: 'agent-a',
      to: 'agent-b',
      instruction: 'child'
    })
    graph.createTask({
      id: 'grandchild',
      contextId: 'room-1',
      parentTaskId: 'child',
      from: 'agent-b',
      to: 'agent-c',
      instruction: 'grandchild'
    })
    graph.createTask({
      id: 'sibling',
      contextId: 'room-1',
      parentTaskId: 'root',
      from: 'agent-a',
      to: 'agent-b',
      instruction: 'sibling'
    })
    graph.completeTask('sibling', { summary: 'already done' })

    const canceled = graph.cancelTask('root')
    expect(canceled.map((task) => task.id)).toEqual(['root', 'child', 'grandchild'])
    expect(graph.getTask('root')?.status.state).toBe('canceled')
    expect(graph.getTask('child')?.status.state).toBe('canceled')
    expect(graph.getTask('grandchild')?.status.state).toBe('canceled')
    expect(graph.getTask('sibling')?.status.state).toBe('completed')
    expect(graph.cancelTask('root')).toEqual([])

    expect(store.inbox.list('user').filter((entry) => entry.kind === 'task-canceled')).toHaveLength(
      1
    )
    expect(
      store.inbox.list('agent-a').filter((entry) => entry.kind === 'task-canceled')
    ).toHaveLength(1)
    expect(
      store.inbox.list('agent-b').filter((entry) => entry.kind === 'task-canceled')
    ).toHaveLength(1)
    close()
  })

  it('rejects late transitions after a task is canceled', () => {
    const { store, graph, close } = setup()
    graph.createTask({
      id: 'root',
      contextId: 'room-1',
      from: 'user',
      to: 'agent-a',
      instruction: 'root'
    })
    graph.createTask({
      id: 'child',
      contextId: 'room-1',
      parentTaskId: 'root',
      from: 'agent-a',
      to: 'agent-b',
      instruction: 'child'
    })
    graph.cancelTask('root')

    expect(() => graph.completeTask('child', { summary: 'late result' })).toThrow(/terminal state/)
    expect(() => graph.failTask('child', 'late failure')).toThrow(/terminal state/)
    expect(() => graph.updateState('child', 'working')).toThrow(/terminal state/)
    expect(graph.getTask('child')?.status.state).toBe('canceled')
    expect(graph.getTask('child')?.artifacts).toEqual([])
    expect(store.inbox.list('agent-a').filter((entry) => entry.kind === 'task-result')).toEqual([])
    close()
  })

  it('marks a task failed and delivers the failure to the parent inbox', () => {
    const { store, graph, close } = setup()
    graph.createTask({
      id: 'root',
      contextId: 'room-1',
      from: 'user',
      to: 'agent-a',
      instruction: 'root'
    })
    const failed = graph.failTask('root', 'boom')
    expect(failed.status).toMatchObject({ state: 'failed', message: 'boom' })

    const inbox = store.inbox.list('user')
    expect(inbox).toHaveLength(1)
    expect(inbox[0]).toMatchObject({ kind: 'task-failed', taskId: 'root' })
    expect(inbox[0]?.message.parts).toEqual([{ kind: 'text', text: 'Task failed: boom' }])
    expect(graph.getTask('missing')).toBeNull()
    expect(graph.listTasks('room-1').map((task) => task.id)).toEqual(['root'])
    close()
  })
})
