import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Task } from '../../shared/harness/domain'
import type { RuntimeEvent } from '../../shared/harness/events'
import { openHarnessDatabase } from './database'
import type { HarnessSessionRecord, InboxMessage } from './orchestrator-types'
import { HarnessStore } from './store'

const NOW = 1_700_000_000_000
const tempDirs: string[] = []

function tempFile(name = 'harness.db'): string {
  const dir = mkdtempSync(join(tmpdir(), 'harness-store-'))
  tempDirs.push(dir)
  return join(dir, name)
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function sessionRecord(id = 'session-1'): HarnessSessionRecord {
  return {
    id,
    adapterId: 'fake',
    nativeRef: `native-${id}`,
    workspace: { path: '/tmp/workspace', kind: 'shared' },
    state: 'active',
    createdAt: NOW,
    updatedAt: NOW + 1,
    metadata: { model: 'fake-model' }
  }
}

function taskRecord(id = 'task-1', contextId = 'room-1'): Task {
  return {
    id,
    contextId,
    parentTaskId: null,
    from: 'user',
    to: 'agent',
    status: { state: 'working', updatedAt: NOW },
    artifacts: [],
    createdAt: NOW,
    updatedAt: NOW
  }
}

function inboxEntry(id = 'inbox-1'): InboxMessage {
  return {
    id,
    recipient: 'agent',
    sender: 'user',
    taskId: null,
    kind: 'message',
    message: {
      id: `message-${id}`,
      contextId: 'room-1',
      taskId: null,
      from: 'user',
      to: 'agent',
      parts: [{ kind: 'text', text: 'hello' }],
      createdAt: NOW
    },
    createdAt: NOW,
    readAt: null
  }
}

function textEvent(delta: string, at: number): RuntimeEvent {
  return { type: 'text.delta', sessionId: 'session-1', at, delta }
}

describe('HarnessStore', () => {
  it('persists sessions, events, tasks and inbox messages across reopen', () => {
    const file = tempFile()
    const firstDb = openHarnessDatabase(file)
    const first = new HarnessStore(firstDb)
    first.saveSession(sessionRecord())
    first.appendEvent(textEvent('one', NOW))
    first.saveTask(taskRecord())
    first.inbox.deliver(inboxEntry())
    firstDb.close()

    const reopenedDb = openHarnessDatabase(file)
    const reopened = new HarnessStore(reopenedDb)
    expect(reopened.getSession('session-1')).toEqual(sessionRecord())
    expect(reopened.listSessions()).toEqual([sessionRecord()])
    expect(reopened.listEvents('session-1')).toEqual([textEvent('one', NOW)])
    expect(reopened.getTask('task-1')).toEqual(taskRecord())
    expect(reopened.inbox.list('agent')).toEqual([inboxEntry()])
    reopenedDb.close()
  })

  it('keeps event order per session and filters by sequence', () => {
    const db = openHarnessDatabase(':memory:')
    const store = new HarnessStore(db)
    const first = store.appendEvent(textEvent('one', NOW))
    const second = store.appendEvent(textEvent('two', NOW + 1))
    store.appendEvent({ type: 'text.delta', sessionId: 'session-2', at: NOW + 2, delta: 'other' })
    const third = store.appendEvent(textEvent('three', NOW + 3))

    expect(store.listEvents('session-1')).toEqual([
      textEvent('one', NOW),
      textEvent('two', NOW + 1),
      textEvent('three', NOW + 3)
    ])
    expect(store.listEvents('session-1', first)).toEqual([
      textEvent('two', NOW + 1),
      textEvent('three', NOW + 3)
    ])
    expect(second).toBeLessThan(third)
    db.close()
  })

  it('lists tasks by context and marks inbox messages read', () => {
    const db = openHarnessDatabase(':memory:')
    const store = new HarnessStore(db)
    const child = { ...taskRecord('task-3', 'room-1'), parentTaskId: 'task-1' }
    store.saveTask(taskRecord('task-2', 'room-2'))
    store.saveTask(taskRecord('task-1', 'room-1'))
    store.saveTask(child)
    store.inbox.deliver(inboxEntry('inbox-1'))
    store.inbox.deliver(inboxEntry('inbox-2'))

    expect(store.listTasks({ contextId: 'room-1' }).map((task) => task.id)).toEqual([
      'task-1',
      'task-3'
    ])
    expect(store.listTasks({ parentTaskId: 'task-1' }).map((task) => task.id)).toEqual(['task-3'])
    expect(store.listTasks()).toHaveLength(3)
    expect(store.inbox.markRead('agent', NOW + 4, 'inbox-1')).toBe(1)
    expect(store.inbox.list('agent', { unreadOnly: true }).map((entry) => entry.id)).toEqual([
      'inbox-2'
    ])
    expect(store.inbox.markRead('agent', NOW + 5)).toBe(1)
    expect(store.inbox.list('agent', { unreadOnly: true })).toEqual([])
    expect(store.inbox.list('agent').find((entry) => entry.id === 'inbox-1')?.readAt).toBe(NOW + 4)
    expect(store.inbox.list('agent').find((entry) => entry.id === 'inbox-2')?.readAt).toBe(NOW + 5)
    db.close()
  })
})
