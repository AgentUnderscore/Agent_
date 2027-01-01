import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'

const discover = vi.fn()
const ensure = vi.fn()
const stop = vi.fn()
const make = vi.fn()
const sessionCreate = vi.fn()
const sessionPrompt = vi.fn()
const sessionInterrupt = vi.fn()

const rawEvents: unknown[] = []
const rawWaiters: Array<(event: unknown | null) => void> = []
let streamClosed = false

function pushRaw(event: unknown): void {
  const waiter = rawWaiters.shift()
  if (waiter) waiter(event)
  else rawEvents.push(event)
}

function closeRaw(): void {
  streamClosed = true
  for (const waiter of rawWaiters.splice(0)) waiter(null)
}

async function* rawStream(signal?: AbortSignal): AsyncIterable<unknown> {
  const onAbort = (): void => closeRaw()
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    while (!streamClosed && !signal?.aborted) {
      const buffered = rawEvents.shift()
      if (buffered !== undefined) {
        yield buffered
        continue
      }
      const next = await new Promise<unknown | null>((resolve) => rawWaiters.push(resolve))
      if (next === null) return
      yield next
    }
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
}

vi.mock('@opencode/client', () => ({
  OpenCode: {
    make: (options: unknown) => {
      make(options)
      return {
        server: { info: async () => ({ version: '2.7.0' }) },
        session: {
          create: sessionCreate,
          prompt: sessionPrompt,
          interrupt: sessionInterrupt,
          get: async () => ({ id: 'oc-remote-1', location: { directory: '/ws/remote' } })
        },
        event: {
          subscribe: ({ signal }: { signal?: AbortSignal }) => rawStream(signal)
        }
      }
    }
  }
}))

vi.mock('@opencode/client/service', () => ({
  Service: {
    discover,
    ensure,
    stop,
    headers: (service: { auth?: { username: string; password: string } }) =>
      service.auth
        ? {
            authorization:
              'Basic ' +
              Buffer.from(`${service.auth.username}:${service.auth.password}`).toString('base64')
          }
        : undefined
  }
}))

const { ProfileAdapterSync } = await import('./profile-adapters')
const { RuntimeAdapterRegistry } = await import('./registry')
const { createRemoteRuntimeAdapter } = await import('./remote-adapters')

const profile = {
  kind: 'opencode' as const,
  id: 'build',
  name: 'Build Box',
  baseUrl: 'http://build-box:4096',
  auth: 'basic' as const
}

async function waitFor(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

beforeEach(() => {
  discover.mockReset()
  ensure.mockReset()
  stop.mockReset()
  make.mockClear()
  sessionCreate.mockReset()
  sessionPrompt.mockReset()
  sessionInterrupt.mockReset()
  rawEvents.length = 0
  rawWaiters.length = 0
  streamClosed = false
  sessionCreate.mockImplementation(
    async (input: { location: { directory: string }; title?: string }) => ({
      id: 'oc-remote-1',
      title: input.title ?? 'Remote session',
      time: { created: 1, updated: 2 }
    })
  )
  sessionPrompt.mockImplementation(async ({ sessionID }: { sessionID: string }) => {
    pushRaw({
      type: 'session.execution.started',
      data: { sessionID }
    })
    pushRaw({
      type: 'session.text.delta',
      data: {
        sessionID,
        assistantMessageID: 'm-1',
        ordinal: 0,
        delta: 'Remote output'
      }
    })
    pushRaw({ type: 'session.execution.succeeded', data: { sessionID } })
  })
  sessionInterrupt.mockResolvedValue(undefined)
})

describe('remote OpenCode runtime adapter', () => {
  it('uses the remote base URL with a SecretStore password and never touches local Service', async () => {
    const readSecret = vi.fn(async () => 'remote-secret')
    const adapter = createRemoteRuntimeAdapter(profile, {
      readSecret,
      now: () => 100,
      idFactory: () => 'generated'
    })
    expect(adapter.id).toBe('remote-opencode:build')
    expect(adapter.name).toBe('Build Box')
    expect(await adapter.probe()).toEqual({ available: true, version: '2.7.0' })
    expect(make).toHaveBeenCalledWith({
      baseUrl: 'http://build-box:4096',
      headers: {
        authorization: `Basic ${Buffer.from('opencode:remote-secret').toString('base64')}`
      }
    })
    expect(discover).not.toHaveBeenCalled()
    expect(ensure).not.toHaveBeenCalled()
    expect(stop).not.toHaveBeenCalled()

    const session = await adapter.openSession({
      sessionId: 'session-1',
      workspace: { path: '/ws/remote' },
      metadata: { title: 'Room · Build', agent: 'build' }
    })
    expect(session.id).toBe('session-1')
    expect(session.nativeRef).toBe('oc-remote-1')
    expect(sessionCreate).toHaveBeenCalledWith({
      location: { directory: '/ws/remote' },
      title: 'Room · Build',
      agent: 'build',
      model: undefined
    })

    const seen: RuntimeEvent[] = []
    const consuming = (async () => {
      for await (const event of session.events()) seen.push(event)
    })()
    const receipt = await session.send({ text: 'hello remote' }, 'queue')
    expect(receipt).toMatchObject({ status: 'accepted', mode: 'queue' })
    await waitFor(() => seen.some((event) => event.type === 'turn.ended'))
    expect(sessionPrompt).toHaveBeenCalledWith({
      sessionID: 'oc-remote-1',
      text: 'hello remote',
      id: receipt.commandId,
      delivery: 'queue',
      files: undefined
    })
    expect(seen.map((event) => event.type)).toEqual(['turn.started', 'text.delta', 'turn.ended'])
    expect(seen[1]).toMatchObject({ delta: 'Remote output' })
    expect(seen[2]).toMatchObject({ outcome: 'completed' })
    expect(readSecret).toHaveBeenCalledTimes(1)

    await session.cancel()
    expect(sessionInterrupt).toHaveBeenCalledWith({ sessionID: 'oc-remote-1' })
    await session.close()
    await consuming
  })

  it('fails clearly when Basic auth is configured without a stored password', async () => {
    const adapter = createRemoteRuntimeAdapter(profile, {
      readSecret: async () => null,
      idFactory: () => 'generated'
    })
    expect(await adapter.probe()).toEqual({
      available: false,
      reason: 'Remote OpenCode password is not configured for profile "Build Box"'
    })
    await expect(adapter.openSession({ workspace: { path: '/ws' } })).rejects.toThrow(
      'Remote OpenCode password is not configured for profile "Build Box"'
    )
    expect(discover).not.toHaveBeenCalled()
    expect(ensure).not.toHaveBeenCalled()
  })

  it('connects without auth headers when the profile auth mode is none', async () => {
    const adapter = createRemoteRuntimeAdapter(
      { ...profile, auth: 'none' },
      { readSecret: async () => 'ignored', idFactory: () => 'generated' }
    )
    expect(await adapter.probe()).toMatchObject({ available: true })
    expect(make).toHaveBeenCalledWith({ baseUrl: 'http://build-box:4096', headers: {} })
  })

  it('recreates the adapter after a credential change so the next connection uses it', async () => {
    let secret = 'first-password'
    const registry = new RuntimeAdapterRegistry()
    const adapters = new ProfileAdapterSync(
      registry,
      () => [profile],
      (item) =>
        createRemoteRuntimeAdapter(item, {
          readSecret: async () => secret,
          idFactory: () => 'generated'
        })
    )
    adapters.sync([profile])
    const first = registry.require('remote-opencode:build')
    expect(await first.probe()).toMatchObject({ available: true })
    expect(make).toHaveBeenLastCalledWith({
      baseUrl: 'http://build-box:4096',
      headers: {
        authorization: `Basic ${Buffer.from('opencode:first-password').toString('base64')}`
      }
    })

    secret = 'second-password'
    await adapters.recreate()
    const next = registry.require('remote-opencode:build')
    expect(next).not.toBe(first)
    expect(await next.probe()).toMatchObject({ available: true })
    expect(make).toHaveBeenLastCalledWith({
      baseUrl: 'http://build-box:4096',
      headers: {
        authorization: `Basic ${Buffer.from('opencode:second-password').toString('base64')}`
      }
    })
  })
})
