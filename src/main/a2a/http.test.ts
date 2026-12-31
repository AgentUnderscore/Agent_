import { mkdtempSync, rmSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { A2aServerSettings } from '../../shared/a2a-server'
import type { Bot } from '../../shared/types'
import { FakeRuntimeAdapter } from '../harness/fake-adapter'
import { createHarnessFoundation, type HarnessFoundation } from '../harness/foundation'
import type { ExposureDirectories } from './exposures'
import { createA2aHttpServer } from './http'
import { A2aServerService } from './service'

interface Stack {
  foundation: HarnessFoundation
  service: A2aServerService
  baseUrl: string
}

const stacks: Stack[] = []
const dirs: string[] = []

const bots: Bot[] = [
  {
    id: 'bot-1',
    name: 'Researcher',
    color: '#22d3ee',
    createdAt: 1,
    workspace: join(tmpdir(), 'researcher'),
    profile: { roleID: 'analyst', skillIDs: [] }
  },
  {
    id: 'bot-2',
    name: 'Writer',
    color: '#f97316',
    createdAt: 1,
    workspace: join(tmpdir(), 'writer'),
    profile: { roleID: 'writer', skillIDs: [] }
  }
]

const directories: ExposureDirectories = {
  bots: {
    list: async () => bots,
    get: async (id) => bots.find((item) => item.id === id)
  },
  teams: {
    list: async () => [],
    get: async () => undefined
  }
}

async function startStack(
  settings: A2aServerSettings,
  options: { token?: string | null } = {}
): Promise<Stack> {
  const workspaceRoot = mkdtempSync(join(tmpdir(), 'a2a-http-'))
  dirs.push(workspaceRoot)
  const foundation = createHarnessFoundation(':memory:', {
    workspaceRoot,
    adapters: [new FakeRuntimeAdapter({ id: 'opencode' })]
  })
  const service = new A2aServerService({
    orchestrator: foundation.orchestrator,
    directories,
    readSettings: async () => settings,
    readToken: async () => options.token ?? null,
    tokenPersisted: async () => Boolean(options.token),
    secureStorageAvailable: async () => true
  })
  await service.start()
  const status = await service.getStatus()
  const stack = { foundation, service, baseUrl: status.baseUrl ?? '' }
  stacks.push(stack)
  return stack
}

afterEach(async () => {
  for (const stack of stacks.splice(0)) {
    await stack.service.stop()
    await stack.foundation.orchestrator.close()
    stack.foundation.close()
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function rpcPost(
  baseUrl: string,
  path: string,
  body: string,
  headers: Record<string, string> = {}
): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'A2A-Version': '1.0',
      ...headers
    },
    body
  })
}

function rawRequest(
  baseUrl: string,
  options: { method?: string; path: string; headers?: Record<string, string>; body?: string }
): Promise<{ status: number; body: string }> {
  const url = new URL(baseUrl)
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: url.hostname,
        port: Number(url.port),
        method: options.method ?? 'GET',
        path: options.path,
        headers: options.headers
      },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          body += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
      }
    )
    req.on('error', reject)
    if (options.body) req.write(options.body)
    req.end()
  })
}

describe('A2A HTTP boundary', () => {
  it('serves cards per exposure and only serves the root card for one exposure', async () => {
    const single = await startStack({
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    })
    expect((await fetch(`${single.baseUrl}/.well-known/agent-card.json`)).status).toBe(200)
    expect((await fetch(`${single.baseUrl}/a2a/researcher/.well-known/agent-card.json`)).status).toBe(200)

    const multiple = await startStack({
      enabled: true,
      mode: 'loopback',
      exposures: [
        { id: 'researcher', kind: 'agent', targetId: 'bot-1' },
        { id: 'writer', kind: 'agent', targetId: 'bot-2' }
      ]
    })
    expect((await fetch(`${multiple.baseUrl}/.well-known/agent-card.json`)).status).toBe(404)
    expect((await fetch(`${multiple.baseUrl}/a2a/researcher/.well-known/agent-card.json`)).status).toBe(200)
    expect((await fetch(`${multiple.baseUrl}/a2a/writer/.well-known/agent-card.json`)).status).toBe(200)
    expect((await fetch(`${multiple.baseUrl}/a2a/unknown/.well-known/agent-card.json`)).status).toBe(404)
  })

  it('returns JSON-RPC envelopes for content type, JSON and protocol version errors', async () => {
    const { baseUrl } = await startStack({
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    })
    const validBody = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'GetTask',
      params: { id: 'missing' }
    })

    const badType = await rpcPost(baseUrl, '/a2a/researcher', validBody, {
      'Content-Type': 'text/plain'
    })
    expect(badType.status).toBe(200)
    const badTypeBody = (await badType.json()) as { error: { code: number } }
    expect(badTypeBody.error.code).toBe(-32005)

    const badJson = await rpcPost(baseUrl, '/a2a/researcher', '{nope')
    expect(badJson.status).toBe(200)
    expect(await badJson.json()).toMatchObject({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Invalid JSON payload.' }
    })

    const missingVersion = await fetch(`${baseUrl}/a2a/researcher`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: validBody
    })
    expect(missingVersion.status).toBe(200)
    const missingVersionBody = (await missingVersion.json()) as {
      id: number
      error: { code: number }
    }
    expect(missingVersionBody.id).toBe(1)
    expect(missingVersionBody.error.code).toBe(-32009)

    const malformed = await rpcPost(
      baseUrl,
      '/a2a/researcher',
      JSON.stringify({ jsonrpc: '1.0', id: 2, method: 'GetTask' })
    )
    expect(await malformed.json()).toMatchObject({
      jsonrpc: '2.0',
      id: 2,
      error: { code: -32602 }
    })

    const unknownMethod = await rpcPost(
      baseUrl,
      '/a2a/researcher',
      JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'NotAMethod', params: {} })
    )
    expect(await unknownMethod.json()).toMatchObject({
      jsonrpc: '2.0',
      id: 7,
      error: { code: -32601, message: 'Invalid method.' }
    })
  })

  it('handles trailing slash, method mismatches and unknown routes', async () => {
    const { baseUrl } = await startStack({
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    })
    const trailing = await rpcPost(
      baseUrl,
      '/a2a/researcher/',
      JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'NotAMethod', params: {} })
    )
    expect(trailing.status).toBe(200)
    expect(await trailing.json()).toMatchObject({ id: 3, error: { code: -32601 } })

    const cardPost = await fetch(`${baseUrl}/a2a/researcher/.well-known/agent-card.json`, {
      method: 'POST'
    })
    expect(cardPost.status).toBe(405)
    const rpcGet = await fetch(`${baseUrl}/a2a/researcher`)
    expect(rpcGet.status).toBe(405)
    const unknown = await fetch(`${baseUrl}/a2a/unknown`)
    expect(unknown.status).toBe(404)
    const rootUnknown = await fetch(`${baseUrl}/nope`)
    expect(rootUnknown.status).toBe(404)
  })

  it('rejects non-loopback Host and cross-origin Origin in tokenless loopback mode', async () => {
    const { baseUrl } = await startStack({
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    })
    const port = new URL(baseUrl).port
    const cardPath = '/a2a/researcher/.well-known/agent-card.json'
    const evilHost = await rawRequest(baseUrl, { path: cardPath, headers: { Host: 'evil.example' } })
    expect(evilHost.status).toBe(403)
    const localHost = await rawRequest(baseUrl, {
      path: cardPath,
      headers: { Host: `localhost:${port}` }
    })
    expect(localHost.status).toBe(200)
    const rpcBody = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'GetTask',
      params: { id: 'missing' }
    })
    const evilRpc = await rawRequest(baseUrl, {
      method: 'POST',
      path: '/a2a/researcher',
      headers: {
        Host: 'evil.example',
        'Content-Type': 'application/json',
        'A2A-Version': '1.0'
      },
      body: rpcBody
    })
    expect(evilRpc.status).toBe(403)
    const evilOrigin = await fetch(`${baseUrl}${cardPath}`, {
      headers: { Origin: 'http://evil.example' }
    })
    expect(evilOrigin.status).toBe(403)
    const localOrigin = await fetch(`${baseUrl}${cardPath}`, {
      headers: { Origin: 'http://localhost:3000' }
    })
    expect(localOrigin.status).toBe(200)
    const ipOrigin = await fetch(`${baseUrl}${cardPath}`, {
      headers: { Origin: `http://127.0.0.1:${port}` }
    })
    expect(ipOrigin.status).toBe(200)
  })

  it('returns 503 once the HTTP state is disposed during stop', async () => {
    const server = createA2aHttpServer({
      runtimes: new Map(),
      exposureCount: 1,
      loopbackOnly: true,
      disposed: true
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const address = server.address()
    if (!address || typeof address !== 'object') throw new Error('No port')
    try {
      const response = await fetch(
        `http://127.0.0.1:${address.port}/.well-known/agent-card.json`
      )
      expect(response.status).toBe(503)
      expect(await response.json()).toEqual({ error: 'Server stopping' })
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('stops SSE consumption without crashing when the client disconnects early', async () => {
    const { baseUrl } = await startStack({
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    })
    const controller = new AbortController()
    const params = {
      tenant: '',
      message: {
        messageId: 'm-early',
        role: 'ROLE_USER',
        parts: [{ text: 'stream something' }]
      },
      configuration: { returnImmediately: false }
    }
    const response = await fetch(`${baseUrl}/a2a/researcher`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'A2A-Version': '1.0',
        Accept: 'text/event-stream'
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'SendStreamingMessage', params }),
      signal: controller.signal
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/event-stream')
    const reader = response.body!.getReader()
    await reader.read()
    controller.abort()
    await reader.cancel().catch(() => undefined)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect((await fetch(`${baseUrl}/a2a/researcher/.well-known/agent-card.json`)).status).toBe(200)
  })

  it('enforces bearer auth on loopback-token mode for card and RPC routes', async () => {
    const token = 'loopback-secret-token'
    const { baseUrl } = await startStack(
      {
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
      },
      { token }
    )
    const cardUrl = `${baseUrl}/a2a/researcher/.well-known/agent-card.json`
    const unauth = await fetch(cardUrl)
    expect(unauth.status).toBe(401)
    expect(unauth.headers.get('www-authenticate')).toBe('Bearer')
    expect(await unauth.json()).toEqual({ error: 'Unauthorized' })

    const wrong = await fetch(cardUrl, { headers: { Authorization: 'Bearer wrong-token' } })
    expect(wrong.status).toBe(401)
    const rootUnauth = await fetch(`${baseUrl}/.well-known/agent-card.json`)
    expect(rootUnauth.status).toBe(401)

    const auth = { Authorization: `Bearer ${token}` }
    const card = await fetch(cardUrl, { headers: auth })
    expect(card.status).toBe(200)
    const rpcUnauth = await rpcPost(
      baseUrl,
      '/a2a/researcher',
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'GetTask', params: { id: 'x' } })
    )
    expect(rpcUnauth.status).toBe(401)
    const rpcAuth = await rpcPost(
      baseUrl,
      '/a2a/researcher',
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'NotAMethod', params: {} }),
      auth
    )
    expect(rpcAuth.status).toBe(200)
    expect(await rpcAuth.json()).toMatchObject({ id: 1, error: { code: -32601 } })
  })
})
