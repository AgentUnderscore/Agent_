import type { McpServerStdio } from '@agentclientprotocol/sdk'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ClientMcpTool } from '@opencode/client/mcp'
import { ACP_HOST_BRIDGE_SCRIPT } from './acp-host-bridge-script'
import type { HostToolRegistry } from './host-tools'
import { toMcpToolResult } from './host-tools'
import { asRecord, messageOf } from './records'

const MAX_BODY_BYTES = 2 * 1024 * 1024
const BRIDGE_SCRIPT_NAME = 'acp-host-bridge.cjs'

/** Options for exposing the host tool registry to one ACP session. */
export interface HostMcpBridgeOptions {
  registry: HostToolRegistry
  sessionId: string
  /** Directory where the shared stdio bridge script is written. */
  bridgeDir?: string
  /** Override the Node/Electron executable launched for the bridge. */
  execPath?: string
}

interface BridgeContext {
  token: string
  tools: Map<string, ClientMcpTool>
  sessionId: string
  closed: boolean
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json',
    connection: 'close'
  })
  res.end(JSON.stringify(body))
}

function tokenMatches(actual: string | undefined, expected: string): boolean {
  if (!actual) return false
  const prefix = 'Bearer '
  if (!actual.startsWith(prefix)) return false
  const value = Buffer.from(actual.slice(prefix.length))
  const target = Buffer.from(expected)
  return value.length === target.length && timingSafeEqual(value, target)
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body is too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', (error) => reject(error))
  })
}

function toolDescriptors(tools: Map<string, ClientMcpTool>): unknown[] {
  return [...tools.values()].map((tool) => ({
    name: tool.name,
    description: tool.description ?? tool.name,
    inputSchema: tool.inputSchema ?? { type: 'object', properties: {} }
  }))
}

async function callTool(context: BridgeContext, body: unknown): Promise<unknown> {
  const record = asRecord(body) ?? {}
  const name = typeof record.name === 'string' ? record.name : ''
  const tool = context.tools.get(name)
  if (!tool) {
    return {
      content: [{ type: 'text', text: `Unknown host tool: ${name || 'missing'}` }],
      isError: true
    }
  }
  const args = asRecord(record.arguments) ?? {}
  try {
    const result = await tool.handler(args, { sessionID: context.sessionId })
    return toMcpToolResult(result)
  } catch (error) {
    return { content: [{ type: 'text', text: messageOf(error) }], isError: true }
  }
}

async function handleRequest(
  context: BridgeContext,
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (context.closed) {
    sendJson(res, 503, { error: 'Host MCP bridge is closed' })
    return
  }
  if (!tokenMatches(req.headers.authorization, context.token)) {
    sendJson(res, 401, { error: 'Unauthorized' })
    return
  }
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  if (req.method === 'GET' && url.pathname === '/tools') {
    sendJson(res, 200, { tools: toolDescriptors(context.tools) })
    return
  }
  if (req.method === 'POST' && url.pathname === '/call') {
    try {
      const raw = await readBody(req)
      const body: unknown = raw ? JSON.parse(raw) : {}
      sendJson(res, 200, await callTool(context, body))
    } catch (error) {
      sendJson(res, 400, { error: messageOf(error) })
    }
    return
  }
  sendJson(res, 404, { error: 'Not found' })
}

async function ensureBridgeScript(dir: string): Promise<string> {
  await mkdir(dir, { recursive: true })
  const scriptPath = join(dir, BRIDGE_SCRIPT_NAME)
  try {
    const current = await readFile(scriptPath, 'utf8')
    if (current === ACP_HOST_BRIDGE_SCRIPT) return scriptPath
  } catch {
    // The script has not been written yet.
  }
  await writeFile(scriptPath, ACP_HOST_BRIDGE_SCRIPT, 'utf8')
  return scriptPath
}

function collectTools(registry: HostToolRegistry): Map<string, ClientMcpTool> {
  const tools = new Map<string, ClientMcpTool>()
  for (const source of registry.list()) {
    for (const tool of source.tools) {
      if (!tools.has(tool.name)) tools.set(tool.name, tool)
    }
  }
  return tools
}

/**
 * When to use: an ACP session should see the app's host tools (including
 * `delegate`) through the ACP `mcpServers` stdio entry. Serves the registry
 * over authenticated loopback HTTP and writes a stdio MCP bridge script that
 * forwards JSON-RPC calls; close it with the runtime session.
 */
export class HostMcpBridge {
  private closed = false

  private constructor(
    private readonly context: BridgeContext,
    private readonly server: Server,
    readonly mcpServer: McpServerStdio
  ) {}

  /** Start the bridge for one session, or return null when there are no tools. */
  static async open(options: HostMcpBridgeOptions): Promise<HostMcpBridge | null> {
    const tools = collectTools(options.registry)
    if (tools.size === 0) return null
    const dir = options.bridgeDir ?? join(tmpdir(), 'agent-underscore')
    const scriptPath = await ensureBridgeScript(dir)
    const context: BridgeContext = {
      token: randomBytes(24).toString('hex'),
      tools,
      sessionId: options.sessionId,
      closed: false
    }
    const server = createServer((req, res) => {
      void handleRequest(context, req, res).catch((error) => {
        if (!res.headersSent) sendJson(res, 500, { error: messageOf(error) })
      })
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const address = server.address() as AddressInfo
    const url = `http://127.0.0.1:${address.port}`
    const mcpServer: McpServerStdio = {
      name: 'agent_host',
      command: options.execPath ?? process.execPath,
      args: [scriptPath],
      env: [
        { name: 'AGENT_HOST_MCP_URL', value: url },
        { name: 'AGENT_HOST_MCP_TOKEN', value: context.token },
        { name: 'ELECTRON_RUN_AS_NODE', value: '1' }
      ]
    }
    const bridge = new HostMcpBridge(context, server, mcpServer)
    return bridge
  }

  /** Stop accepting calls and close any keep-alive connections. */
  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.context.closed = true
    this.server.closeAllConnections?.()
    if (!this.server.listening) return
    await new Promise<void>((resolve) => {
      this.server.close(() => resolve())
    })
  }
}
