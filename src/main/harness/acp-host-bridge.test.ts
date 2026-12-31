import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClientMcpTool } from '@opencode/client/mcp'
import { ACP_HOST_BRIDGE_SCRIPT } from './acp-host-bridge-script'
import { HostMcpBridge, type HostMcpBridgeOptions } from './acp-host-bridge'
import { HostToolRegistry } from './host-tools'

const dirs: string[] = []
const bridges: HostMcpBridge[] = []
const children: ChildProcessWithoutNullStreams[] = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

function registryWith(...tools: ClientMcpTool[]): HostToolRegistry {
  const registry = new HostToolRegistry()
  registry.register('test', () => tools)
  return registry
}

function tool(overrides: Partial<ClientMcpTool> & { name: string }): ClientMcpTool {
  return { handler: () => ({ content: [] }), ...overrides }
}

function envValue(
  options: { env: Array<{ name: string; value: string }> },
  name: string
): string | undefined {
  return options.env.find((entry) => entry.name === name)?.value
}

async function openBridge(options: HostMcpBridgeOptions): Promise<HostMcpBridge> {
  const bridge = await HostMcpBridge.open(options)
  if (!bridge) throw new Error('Bridge did not open')
  bridges.push(bridge)
  return bridge
}

async function httpJson(
  url: string,
  init?: RequestInit
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(url, init)
  return { status: response.status, body: await response.json() }
}

function authHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}`, 'content-type': 'application/json' }
}

interface RpcClient {
  call(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>
  sendRaw(line: string): void
  close(): Promise<number | null>
}

function rpcClient(child: ChildProcessWithoutNullStreams): RpcClient {
  let buffer = ''
  let nextId = 1
  const pending = new Map<number, (message: Record<string, unknown>) => void>()
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk
    let index = buffer.indexOf('\n')
    while (index >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (line) {
        try {
          const message = JSON.parse(line) as Record<string, unknown>
          const id = typeof message.id === 'number' ? message.id : -1
          const resolve = pending.get(id)
          if (resolve) {
            pending.delete(id)
            resolve(message)
          }
        } catch {
          // Non-JSON lines are ignored like the bridge script does.
        }
      }
      index = buffer.indexOf('\n')
    }
  })
  return {
    call(method, params = {}) {
      const id = nextId++
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error(`RPC timeout for ${method}`))
        }, 5000)
        pending.set(id, (message) => {
          clearTimeout(timer)
          resolve(message)
        })
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
      })
    },
    sendRaw(line) {
      child.stdin.write(line)
    },
    close() {
      return new Promise((resolve) => {
        if (child.exitCode !== null) {
          resolve(child.exitCode)
          return
        }
        const timer = setTimeout(() => {
          child.kill()
          resolve(child.exitCode)
        }, 3000)
        child.once('exit', (code) => {
          clearTimeout(timer)
          resolve(code)
        })
        child.stdin.end()
      })
    }
  }
}

function spawnBridgeScript(bridge: HostMcpBridge): RpcClient {
  const env = { ...process.env }
  for (const entry of bridge.mcpServer.env) env[entry.name] = entry.value
  const child = spawn(bridge.mcpServer.command, bridge.mcpServer.args, {
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  }) as ChildProcessWithoutNullStreams
  children.push(child)
  return rpcClient(child)
}

afterEach(async () => {
  for (const bridge of bridges.splice(0)) await bridge.close().catch(() => undefined)
  for (const child of children.splice(0)) {
    if (child.exitCode === null) child.kill()
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('HostMcpBridge configuration and HTTP surface', () => {
  it('returns null without tools and writes the stdio bridge script with MCP config', async () => {
    const bridgeDir = tempDir('acp-bridge-config-')
    const empty = new HostToolRegistry()
    expect(
      await HostMcpBridge.open({ registry: empty, sessionId: 's', bridgeDir })
    ).toBeNull()
    empty.register('empty', () => [])
    expect(
      await HostMcpBridge.open({ registry: empty, sessionId: 's', bridgeDir })
    ).toBeNull()

    const bridge = await openBridge({
      registry: registryWith(tool({ name: 'delegate' })),
      sessionId: 'sess-config',
      bridgeDir,
      execPath: '/custom/node'
    })

    const scriptPath = join(bridgeDir, 'acp-host-bridge.cjs')
    expect(existsSync(scriptPath)).toBe(true)
    expect(readFileSync(scriptPath, 'utf8')).toBe(ACP_HOST_BRIDGE_SCRIPT)
    expect(bridge.mcpServer.name).toBe('agent_host')
    expect(bridge.mcpServer.command).toBe('/custom/node')
    expect(bridge.mcpServer.args).toEqual([scriptPath])
    expect(envValue(bridge.mcpServer, 'AGENT_HOST_MCP_URL')).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(envValue(bridge.mcpServer, 'AGENT_HOST_MCP_TOKEN')).toMatch(/^[0-9a-f]{48}$/)
    expect(envValue(bridge.mcpServer, 'ELECTRON_RUN_AS_NODE')).toBe('1')
  })

  it('rejects bad tokens and serves tool listing and calls with session context', async () => {
    const handler = vi.fn(async (args: Record<string, unknown>, ctx: { sessionID?: string }) => ({
      content: [{ type: 'text' as const, text: `echo:${String(args.x)}:${ctx.sessionID}` }]
    }))
    const image = tool({
      name: 'image',
      description: 'Image tool',
      handler: () => ({
        content: [{ type: 'image' as const, data: 'abc', mimeType: 'image/png' }],
        isError: true
      })
    })
    const echo = tool({
      name: 'echo',
      description: 'Echo tool',
      inputSchema: { type: 'object', properties: { x: { type: 'string' } } },
      handler: handler as never
    })
    const bridge = await openBridge({
      registry: registryWith(echo, tool({ name: 'bare' }), image),
      sessionId: 'sess-http',
      bridgeDir: tempDir('acp-bridge-http-')
    })
    const url = envValue(bridge.mcpServer, 'AGENT_HOST_MCP_URL')!
    const token = envValue(bridge.mcpServer, 'AGENT_HOST_MCP_TOKEN')!

    for (const authorization of [undefined, 'Bearer wrong', 'Basic ' + token, `Bearer ${token}x`]) {
      const result = await httpJson(`${url}/tools`, {
        headers: authorization ? { authorization } : {}
      })
      expect(result).toEqual({ status: 401, body: { error: 'Unauthorized' } })
    }

    const listed = await httpJson(`${url}/tools`, { headers: authHeaders(token) })
    expect(listed).toEqual({
      status: 200,
      body: {
        tools: [
          {
            name: 'echo',
            description: 'Echo tool',
            inputSchema: { type: 'object', properties: { x: { type: 'string' } } }
          },
          { name: 'bare', description: 'bare', inputSchema: { type: 'object', properties: {} } },
          { name: 'image', description: 'Image tool', inputSchema: { type: 'object', properties: {} } }
        ]
      }
    })

    const call = await httpJson(`${url}/call`, {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({ name: 'echo', arguments: { x: 'hi' } })
    })
    expect(call).toEqual({
      status: 200,
      body: { content: [{ type: 'text', text: 'echo:hi:sess-http' }] }
    })
    expect(handler).toHaveBeenCalledWith({ x: 'hi' }, { sessionID: 'sess-http' })

    const missingArgs = await httpJson(`${url}/call`, {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({ name: 'echo' })
    })
    expect(missingArgs).toEqual({
      status: 200,
      body: { content: [{ type: 'text', text: 'echo:undefined:sess-http' }] }
    })

    const imageCall = await httpJson(`${url}/call`, {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({ name: 'image', arguments: {} })
    })
    expect(imageCall.body).toEqual({
      content: [{ type: 'image', data: 'abc', mimeType: 'image/png' }],
      isError: true
    })

    for (const name of ['ghost', undefined]) {
      const unknown = await httpJson(`${url}/call`, {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ name })
      })
      expect(unknown).toEqual({
        status: 200,
        body: {
          content: [{ type: 'text', text: `Unknown host tool: ${name ?? 'missing'}` }],
          isError: true
        }
      })
    }

    const badJson = await httpJson(`${url}/call`, {
      method: 'POST',
      headers: authHeaders(token),
      body: '{not json'
    })
    expect(badJson.status).toBe(400)
    expect(badJson.body).toMatchObject({ error: expect.any(String) })
    expect(await httpJson(`${url}/missing`, { headers: authHeaders(token) })).toEqual({
      status: 404,
      body: { error: 'Not found' }
    })
    expect(
      await httpJson(`${url}/tools`, { method: 'POST', headers: authHeaders(token) })
    ).toEqual({ status: 404, body: { error: 'Not found' } })

    await bridge.close()
    await bridge.close()
    await expect(fetch(`${url}/tools`, { headers: authHeaders(token) })).rejects.toThrow()
  })

  it('reports tool handler errors as isError results and keeps the first duplicate tool name', async () => {
    const first = vi.fn(async () => {
      throw new Error('exploded')
    })
    const duplicate = vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'second' }] }))
    const registry = new HostToolRegistry()
    registry.register('first', () => [
      tool({ name: 'boom', handler: first as never }),
      tool({ name: 'dup', handler: first as never })
    ])
    registry.register('second', () => [tool({ name: 'dup', handler: duplicate as never })])
    const bridge = await openBridge({
      registry,
      sessionId: 'sess-err',
      bridgeDir: tempDir('acp-bridge-err-')
    })
    const url = envValue(bridge.mcpServer, 'AGENT_HOST_MCP_URL')!
    const token = envValue(bridge.mcpServer, 'AGENT_HOST_MCP_TOKEN')!

    const failed = await httpJson(`${url}/call`, {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({ name: 'boom', arguments: {} })
    })
    expect(failed).toEqual({
      status: 200,
      body: { content: [{ type: 'text', text: 'exploded' }], isError: true }
    })

    const dup = await httpJson(`${url}/tools`, { headers: authHeaders(token) })
    expect((dup.body as { tools: Array<{ name: string }> }).tools.map((item) => item.name)).toEqual([
      'boom',
      'dup'
    ])
    await httpJson(`${url}/call`, {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({ name: 'dup' })
    })
    expect(first).toHaveBeenCalledTimes(2)
    expect(duplicate).not.toHaveBeenCalled()
  })
})

describe('HostMcpBridge stdio script', () => {
  it('speaks newline JSON-RPC initialize, tools/list and tools/call', async () => {
    const handler = vi.fn(async (args: Record<string, unknown>, ctx: { sessionID?: string }) => ({
      content: [{ type: 'text' as const, text: `echo:${String(args.x)}:${ctx.sessionID}` }]
    }))
    const failing = vi.fn(async () => {
      throw new Error('tool failed')
    })
    const bridge = await openBridge({
      registry: registryWith(
        tool({
          name: 'echo',
          description: 'Echo tool',
          inputSchema: { type: 'object', properties: { x: { type: 'string' } } },
          handler: handler as never
        }),
        tool({ name: 'failing', handler: failing as never })
      ),
      sessionId: 'sess-stdio',
      bridgeDir: tempDir('acp-bridge-stdio-')
    })
    const rpc = spawnBridgeScript(bridge)

    const init = await rpc.call('initialize', { protocolVersion: '2025-01-01' })
    expect(init.result).toEqual({
      protocolVersion: '2025-01-01',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'agent_host', version: '1.0.0' }
    })
    expect(init.error).toBeUndefined()
    const defaultInit = await rpc.call('initialize', {})
    expect(defaultInit.result).toMatchObject({ protocolVersion: '2024-11-05' })
    expect((await rpc.call('ping')).result).toEqual({})

    const listed = await rpc.call('tools/list')
    expect(listed.result).toEqual({
      tools: [
        {
          name: 'echo',
          description: 'Echo tool',
          inputSchema: { type: 'object', properties: { x: { type: 'string' } } }
        },
        { name: 'failing', description: 'failing', inputSchema: { type: 'object', properties: {} } }
      ]
    })

    const called = await rpc.call('tools/call', { name: 'echo', arguments: { x: 'hi' } })
    expect(called.result).toEqual({
      content: [{ type: 'text', text: 'echo:hi:sess-stdio' }]
    })
    expect(handler).toHaveBeenCalledWith({ x: 'hi' }, { sessionID: 'sess-stdio' })

    const noArgs = await rpc.call('tools/call', { name: 'echo' })
    expect(noArgs.result).toEqual({
      content: [{ type: 'text', text: 'echo:undefined:sess-stdio' }]
    })

    const failed = await rpc.call('tools/call', { name: 'failing' })
    expect(failed.result).toEqual({
      content: [{ type: 'text', text: 'tool failed' }],
      isError: true
    })

    const unknown = await rpc.call('tools/call', { name: 'ghost' })
    expect(unknown.result).toEqual({
      content: [{ type: 'text', text: 'Unknown host tool: ghost' }],
      isError: true
    })

    const unsupported = await rpc.call('resources/list')
    expect(unsupported.error).toEqual({
      code: -32601,
      message: 'Method not found: resources/list'
    })

    rpc.sendRaw('not json\n')
    expect((await rpc.call('ping')).result).toEqual({})
    await expect(rpc.close()).resolves.toBe(0)
  })

  it('reports missing bridge credentials from the script as a JSON-RPC error', async () => {
    const scriptDir = tempDir('acp-bridge-nocreds-')
    const bridge = await openBridge({
      registry: registryWith(tool({ name: 'delegate' })),
      sessionId: 'sess-nocreds',
      bridgeDir: scriptDir
    })
    const env: NodeJS.ProcessEnv = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    delete env.AGENT_HOST_MCP_URL
    delete env.AGENT_HOST_MCP_TOKEN
    const child = spawn(process.execPath, [bridge.mcpServer.args[0]!], {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    }) as ChildProcessWithoutNullStreams
    children.push(child)
    const rpc = rpcClient(child)

    expect((await rpc.call('initialize', {})).result).toMatchObject({ serverInfo: { name: 'agent_host' } })
    const listed = await rpc.call('tools/list')
    expect(listed.error).toEqual({
      code: -32603,
      message: 'Host MCP bridge is not configured'
    })
    await expect(rpc.close()).resolves.toBe(0)
  })
})
