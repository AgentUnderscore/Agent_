// Minimal stdio MCP client used by the offline ACP fixture to call host tools.
import { spawn } from 'node:child_process'

/** Resolve after the given number of milliseconds. */
export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function withTimeout(promise, ms, label) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Fixture MCP timeout: ' + label)), ms)
      })
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function pendingEntry(pending, message) {
  if (message.id === undefined || !pending.has(message.id)) return
  const entry = pending.get(message.id)
  pending.delete(message.id)
  if (message.error) entry.reject(new Error(message.error.message || 'MCP error'))
  else entry.resolve(message.result)
}

function attachReader(child, pending) {
  let buffer = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let index = buffer.indexOf('\n')
    while (index >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (line) {
        try {
          pendingEntry(pending, JSON.parse(line))
        } catch {
          // Ignore non-JSON diagnostic lines from the child.
        }
      }
      index = buffer.indexOf('\n')
    }
  })
}

function mcpRequest(child, pending, nextId, method, params) {
  const id = nextId.value++
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  return withTimeout(
    new Promise((resolve, reject) => pending.set(id, { resolve, reject })),
    8000,
    method
  )
}

/** Launch one MCP server over stdio, initialize it and call one named tool. */
export async function callMcpTool(server, toolName, args) {
  if (!server) throw new Error('No MCP server configured')
  const env = { ...process.env }
  for (const entry of server.env || []) env[entry.name] = entry.value
  const child = spawn(server.command, server.args || [], {
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  })
  const nextId = { value: 1 }
  const pending = new Map()
  attachReader(child, pending)
  try {
    await mcpRequest(child, pending, nextId, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'acp-fixture', version: '1.0.0' }
    })
    child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n'
    )
    return await mcpRequest(child, pending, nextId, 'tools/call', {
      name: toolName,
      arguments: args
    })
  } finally {
    try {
      child.kill()
    } catch {
      // The MCP child may already have exited.
    }
  }
}
