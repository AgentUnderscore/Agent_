import { beforeEach, describe, expect, it, vi } from 'vitest'

const discover = vi.fn()
const ensure = vi.fn()
const stop = vi.fn()
const make = vi.fn(() => ({ server: { info: async () => ({ version: '2.3.0' }) } }))

vi.mock('@opencode/client', () => ({ OpenCode: { make } }))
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

const { OpenCodeConnection } = await import('./connection')

const shared = { url: 'http://127.0.0.1:28894', auth: undefined }
const ours = { url: 'http://127.0.0.1:19001', auth: undefined }

beforeEach(() => {
  discover.mockReset()
  ensure.mockReset()
  stop.mockReset()
  make.mockClear()
})

describe('OpenCodeConnection', () => {
  it('reuses a service it did not start and never stops it', async () => {
    discover.mockResolvedValue(shared)
    const connection = new OpenCodeConnection(async () => ({ GOOGLE_CLIENT_ID: 'id' }))

    await connection.connect()
    await connection.restart()

    expect(ensure).not.toHaveBeenCalled()
    // The registration belongs to another process; stopping it would end its sessions.
    expect(stop).not.toHaveBeenCalled()
  })

  it('starts a service with credentials only when none is registered', async () => {
    discover.mockResolvedValue(undefined)
    ensure.mockResolvedValue(ours)
    const connection = new OpenCodeConnection(async () => ({ GOOGLE_CLIENT_ID: 'id' }))

    await connection.connect()

    expect(ensure).toHaveBeenCalledWith({ env: { GOOGLE_CLIENT_ID: 'id' } })
  })

  it('replaces the service it started, because that one is its own to replace', async () => {
    discover.mockResolvedValue(undefined)
    ensure.mockResolvedValue(ours)
    const connection = new OpenCodeConnection(async () => ({ GOOGLE_CLIENT_ID: 'id' }))

    await connection.connect()
    await connection.restart()

    expect(stop).toHaveBeenCalledTimes(1)
    expect(ensure).toHaveBeenCalledTimes(2)
  })

  it('reports a connection failure without throwing', async () => {
    discover.mockRejectedValue(new Error('service unavailable'))
    const connection = new OpenCodeConnection()

    const status = await connection.status()

    expect(status.status).toBe('disconnected')
    expect(status.error).toContain('service unavailable')
  })

  it('connects to a remote endpoint with Basic auth from the password provider', async () => {
    let password = 'remote-secret'
    const connection = new OpenCodeConnection(undefined, {
      baseUrl: 'http://build-box:4096',
      password: async () => password
    })

    const status = await connection.status()
    expect(status).toMatchObject({ status: 'connected', url: 'http://build-box:4096' })
    expect(discover).not.toHaveBeenCalled()
    expect(ensure).not.toHaveBeenCalled()
    expect(stop).not.toHaveBeenCalled()
    expect(make).toHaveBeenCalledWith({
      baseUrl: 'http://build-box:4096',
      headers: {
        authorization: `Basic ${Buffer.from('opencode:remote-secret').toString('base64')}`
      }
    })

    password = 'rotated-secret'
    await connection.restart()
    expect(stop).not.toHaveBeenCalled()
    expect(discover).not.toHaveBeenCalled()
    expect(ensure).not.toHaveBeenCalled()
    expect(make).toHaveBeenLastCalledWith({
      baseUrl: 'http://build-box:4096',
      headers: {
        authorization: `Basic ${Buffer.from('opencode:rotated-secret').toString('base64')}`
      }
    })
  })

  it('connects to an unauthenticated remote endpoint without an auth header', async () => {
    const connection = new OpenCodeConnection(undefined, {
      baseUrl: 'http://127.0.0.1:4096'
    })

    await connection.connect()

    expect(make).toHaveBeenCalledWith({ baseUrl: 'http://127.0.0.1:4096', headers: {} })
  })

  it('reports a missing remote password without falling back to a local service', async () => {
    const connection = new OpenCodeConnection(undefined, {
      baseUrl: 'http://build-box:4096',
      password: async () => {
        throw new Error('Remote OpenCode password is not configured')
      }
    })

    const status = await connection.status()

    expect(status).toMatchObject({
      status: 'disconnected',
      error: 'Remote OpenCode password is not configured'
    })
    expect(discover).not.toHaveBeenCalled()
    expect(ensure).not.toHaveBeenCalled()
  })
})
