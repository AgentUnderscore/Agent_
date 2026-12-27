import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { A2UI_CATALOG_ID } from '../../shared/a2ui'
import type { A2uiActionSubmission } from '../../shared/a2ui-channel'
import type { AppEvent } from '../../shared/events'
import type { PromptOptions } from '../../shared/prompt-types'
import { A2uiService, type A2uiPromptSender } from './service'

const dirs: string[] = []

async function tempFile(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'a2ui-service-'))
  dirs.push(dir)
  return join(dir, 'a2ui.json')
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

function renderInput(text = 'Hello'): {
  title: string
  messages: Record<string, unknown>[]
} {
  return {
    title: 'Demo',
    messages: [
      { version: '1.0', createSurface: { surfaceId: 'demo', catalogId: A2UI_CATALOG_ID } },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'demo',
          components: [
            { id: 'root', component: 'Column', children: ['hello'] },
            { id: 'hello', component: 'Text', text }
          ]
        }
      }
    ]
  }
}

function submission(patch: Partial<A2uiActionSubmission> = {}): A2uiActionSubmission {
  return {
    sessionID: 'ses_1',
    surfaceId: 'demo',
    action: 'answer',
    context: { choice: 'focused' },
    ...patch
  }
}

function deferred(): {
  promise: Promise<void>
  resolve: () => void
  reject: (error: Error) => void
} {
  let resolve: () => void = () => {}
  let reject: (error: Error) => void = () => {}
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

async function waitFor(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100 && !check(); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('A2uiService surfaces', () => {
  it('records, broadcasts and reloads surfaces per session', async () => {
    const file = await tempFile()
    const events: AppEvent[] = []
    const service = new A2uiService(file, async () => {})
    service.setNotifier((event) => events.push(event))

    const record = await service.recordSurface('ses_1', renderInput())
    expect(record).toMatchObject({
      sessionID: 'ses_1',
      title: 'Demo',
      surfaceIds: ['demo'],
      componentCount: 2
    })
    expect(events).toEqual([{ type: 'a2ui.surface', sessionID: 'ses_1', surface: record }])
    expect(await service.listSurfaces('ses_2')).toEqual([])

    const reloaded = new A2uiService(file, async () => {})
    expect(await reloaded.listSurfaces('ses_1')).toEqual([record])
  })

  it('drops a removed session from the feed', async () => {
    const service = new A2uiService(await tempFile(), async () => {})
    await service.recordSurface('ses_1', renderInput())
    await service.submitAction(submission())
    await service.forgetSession('ses_1')
    expect(await service.listSurfaces('ses_1')).toEqual([])
    expect(await service.listActions('ses_1')).toEqual([])
  })
})

describe('A2uiService actions', () => {
  it('delivers an action as a typed wrapper and records pending then sent', async () => {
    const file = await tempFile()
    const events: AppEvent[] = []
    const sent: Array<{ sessionID: string; text: string; options?: PromptOptions }> = []
    const makeID = (() => {
      let next = 0
      return () => `id${++next}`
    })()
    const service = new A2uiService(
      file,
      async (sessionID, text, options) => {
        sent.push({ sessionID, text, options })
      },
      () => 1000,
      makeID
    )
    service.setNotifier((event) => events.push(event))

    const record = await service.submitAction(submission({ id: 'a2a_fixed' }))

    expect(record).toMatchObject({
      id: 'a2a_fixed',
      sessionID: 'ses_1',
      status: 'sent',
      action: 'answer',
      messageID: 'msg_id1'
    })
    expect(sent).toEqual([
      {
        sessionID: 'ses_1',
        text: '[A2UI action] {"surfaceId":"demo","action":"answer","context":{"choice":"focused"}}',
        options: { id: 'msg_id1' }
      }
    ])
    const statuses = events
      .filter((event) => event.type === 'a2ui.action')
      .map((event) => (event.type === 'a2ui.action' ? event.action.status : ''))
    expect(statuses).toEqual(['pending', 'sent'])

    const reloaded = new A2uiService(file, async () => {})
    expect(await reloaded.listActions('ses_1')).toEqual([record])
  })

  it('serializes actions per session and queues behind a running turn', async () => {
    const gates: Record<string, ReturnType<typeof deferred>> = {
      first: deferred(),
      second: deferred(),
      other: deferred()
    }
    const calls: Array<{ sessionID: string; text: string; options?: PromptOptions }> = []
    const send: A2uiPromptSender = async (sessionID, text, options) => {
      calls.push({ sessionID, text, options })
      const key = text.includes('"action":"first"')
        ? 'first'
        : text.includes('"action":"second"')
          ? 'second'
          : 'other'
      await gates[key].promise
    }
    const service = new A2uiService(await tempFile(), send)
    service.observe({ type: 'run.status', sessionID: 'ses_1', status: 'running' })

    const first = service.submitAction(submission({ id: 'a2a_first', action: 'first' }))
    const second = service.submitAction(
      submission({ id: 'a2a_second', action: 'second', sessionID: 'ses_1' })
    )
    const other = service.submitAction(
      submission({ id: 'a2a_other', action: 'other', sessionID: 'ses_2' })
    )
    await waitFor(() => calls.length >= 2)
    await flush()

    expect(calls.map((call) => [call.sessionID, call.text.includes('"action":"first"')])).toEqual([
      ['ses_1', true],
      ['ses_2', false]
    ])
    expect(calls[0].options).toEqual({ id: expect.stringMatching(/^msg_/), delivery: 'queue' })
    expect(calls[1].options).toEqual({ id: expect.stringMatching(/^msg_/) })

    gates.first.resolve()
    await expect(first).resolves.toMatchObject({ status: 'sent' })
    await waitFor(() => calls.length >= 3)
    expect(calls.map((call) => call.text.includes('"action":"second"'))).toEqual([
      false,
      false,
      true
    ])
    gates.second.resolve()
    gates.other.resolve()
    await expect(second).resolves.toMatchObject({ status: 'sent' })
    await expect(other).resolves.toMatchObject({ status: 'sent' })
  })

  it('records a failed send and retries with the same message id', async () => {
    const events: AppEvent[] = []
    let attempts = 0
    const service = new A2uiService(await tempFile(), async () => {
      attempts += 1
      if (attempts === 1) throw new Error('session offline')
    })
    service.setNotifier((event) => events.push(event))

    await expect(service.submitAction(submission({ id: 'a2a_retry' }))).rejects.toThrow(
      'session offline'
    )
    const failed = (await service.listActions('ses_1'))[0]
    expect(failed).toMatchObject({ status: 'failed', error: 'session offline' })

    const retried = await service.retryAction('ses_1', 'a2a_retry')
    expect(retried).toMatchObject({ status: 'sent', messageID: failed.messageID })
    expect(retried.error).toBeUndefined()
    const statuses = events
      .filter((event) => event.type === 'a2ui.action')
      .map((event) => (event.type === 'a2ui.action' ? event.action.status : ''))
    expect(statuses).toEqual(['pending', 'failed', 'pending', 'sent'])
  })

  it('keeps later queued actions moving after an earlier failure', async () => {
    const sent: string[] = []
    const service = new A2uiService(await tempFile(), async (_sessionID, text) => {
      sent.push(text)
      if (text.includes('"action":"first"')) throw new Error('offline')
    })

    const first = service.submitAction(submission({ id: 'a2a_one', action: 'first' }))
    const second = service.submitAction(submission({ id: 'a2a_two', action: 'second' }))
    await expect(first).rejects.toThrow('offline')
    await expect(second).resolves.toMatchObject({ status: 'sent' })
    expect(sent).toHaveLength(2)
  })
})
