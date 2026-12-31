/**
 * When to use: an ACP session advertises host MCP tools by launching this tiny
 * stdio MCP server script. It forwards `tools/list` and `tools/call` over a
 * loopback HTTP endpoint guarded by a per-session bearer token.
 */
export const ACP_HOST_BRIDGE_SCRIPT = `'use strict'
const url = process.env.AGENT_HOST_MCP_URL
const token = process.env.AGENT_HOST_MCP_TOKEN
let buffer = ""
function send(message) {
  process.stdout.write(JSON.stringify(message) + "\\n")
}
function ok(id, result) {
  send({ jsonrpc: "2.0", id, result })
}
function fail(id, code, message) {
  send({ jsonrpc: "2.0", id, error: { code, message } })
}
async function call(path, options) {
  if (!url || !token) throw new Error("Host MCP bridge is not configured")
  const response = await fetch(url + path, {
    ...options,
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + token
    }
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || "Host MCP bridge failed")
  return data
}
async function handle(message) {
  if (!message || typeof message !== "object") return
  if (message.id === undefined || message.id === null) return
  const id = message.id
  const params = message.params || {}
  try {
    if (message.method === "initialize") {
      ok(id, {
        protocolVersion: params.protocolVersion || "2024-11-05",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "agent_host", version: "1.0.0" }
      })
      return
    }
    if (message.method === "ping") {
      ok(id, {})
      return
    }
    if (message.method === "tools/list") {
      const data = await call("/tools", { method: "GET" })
      ok(id, { tools: Array.isArray(data.tools) ? data.tools : [] })
      return
    }
    if (message.method === "tools/call") {
      const data = await call("/call", {
        method: "POST",
        body: JSON.stringify({ name: params.name, arguments: params.arguments || {} })
      })
      ok(id, data)
      return
    }
    fail(id, -32601, "Method not found: " + String(message.method))
  } catch (error) {
    fail(id, -32603, error && error.message ? error.message : String(error))
  }
}
process.stdin.setEncoding("utf8")
process.stdin.on("data", (chunk) => {
  buffer += chunk
  let index = buffer.indexOf("\\n")
  while (index >= 0) {
    const line = buffer.slice(0, index).trim()
    buffer = buffer.slice(index + 1)
    if (line) {
      let parsed
      try {
        parsed = JSON.parse(line)
      } catch {
        parsed = null
      }
      if (parsed) void handle(parsed)
    }
    index = buffer.indexOf("\\n")
  }
})
process.stdin.on("end", () => process.exit(0))
process.stdin.resume()
`
