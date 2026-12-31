// Prompt scenarios for the offline ACP fixture agent.
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { methods } from '@agentclientprotocol/sdk'
import { callMcpTool, delay } from './acp-fixture-mcp.mjs'
import { saveState } from './acp-fixture-store.mjs'

/** Build an ACP prompt result carrying usage in the standard `_meta` location. */
export function promptResult(stopReason, usage) {
  return usage ? { stopReason, _meta: { usage } } : { stopReason }
}

function replyText(text) {
  const mid = Math.max(1, Math.ceil(text.length / 2))
  return [
    { messageId: 'msg-' + randomUUID(), content: { type: 'text', text: text.slice(0, mid) } },
    { messageId: 'msg-' + randomUUID(), content: { type: 'text', text: text.slice(mid) } }
  ]
}

async function sendUpdate(ctx, session, update) {
  await ctx.client.notify(methods.client.session.update, {
    sessionId: session.sessionId,
    update
  })
}

async function emitText(ctx, session, text) {
  for (const chunk of replyText(text)) {
    if (!chunk.content.text) continue
    await sendUpdate(ctx, session, {
      sessionUpdate: 'agent_message_chunk',
      messageId: chunk.messageId,
      content: chunk.content
    })
  }
}

async function runPermissionPrompt(ctx, session) {
  const toolCallId = 'perm-' + randomUUID()
  const toolCall = {
    toolCallId,
    title: 'Run command',
    kind: 'execute',
    status: 'pending',
    rawInput: { command: 'echo fixture-permission' }
  }
  await sendUpdate(ctx, session, {
    sessionUpdate: 'tool_call',
    ...toolCall,
    locations: [{ path: join(session.cwd, 'hello.txt') }]
  })
  const response = await ctx.client.request(methods.client.session.requestPermission, {
    sessionId: session.sessionId,
    toolCall,
    options: [
      { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' }
    ]
  })
  const outcome = response?.outcome
  const usage = { inputTokens: 11, outputTokens: 2 }
  if (outcome?.outcome === 'selected' && outcome.optionId === 'allow-once') {
    await sendUpdate(ctx, session, {
      sessionUpdate: 'tool_call_update',
      toolCallId,
      status: 'completed',
      rawOutput: { output: 'fixture-permission' }
    })
    await emitText(ctx, session, 'APPROVED')
    return promptResult('end_turn', usage)
  }
  if (outcome?.outcome === 'selected') {
    await sendUpdate(ctx, session, {
      sessionUpdate: 'tool_call_update',
      toolCallId,
      status: 'failed',
      rawOutput: { error: 'denied' }
    })
    await emitText(ctx, session, 'DENIED')
    return promptResult('end_turn', usage)
  }
  return promptResult('cancelled', { inputTokens: 11, outputTokens: 1 })
}

async function runCancelWait(ctx, session) {
  await sendUpdate(ctx, session, {
    sessionUpdate: 'agent_thought_chunk',
    content: { type: 'text', text: 'waiting for cancel' }
  })
  const deadline = Date.now() + 10_000
  while (!session.cancelled && Date.now() < deadline) await delay(20)
  if (session.cancelled) return promptResult('cancelled')
  await emitText(ctx, session, 'TIMEOUT')
  return promptResult('end_turn')
}

async function runReadFile(ctx, session) {
  try {
    const result = await ctx.client.request(methods.client.fs.readTextFile, {
      sessionId: session.sessionId,
      path: join(session.cwd, 'hello.txt')
    })
    await emitText(ctx, session, 'READ:' + result.content.trim())
  } catch (error) {
    await emitText(ctx, session, 'READ_ERROR:' + (error?.message || String(error)))
  }
  return promptResult('end_turn', { inputTokens: 9, outputTokens: 4 })
}

async function runWriteFile(ctx, session) {
  try {
    await ctx.client.request(methods.client.fs.writeTextFile, {
      sessionId: session.sessionId,
      path: join(session.cwd, 'fixture-write.txt'),
      content: 'WRITTEN_BY_ACP'
    })
    await emitText(ctx, session, 'WROTE')
  } catch (error) {
    await emitText(ctx, session, 'WRITE_ERROR:' + (error?.message || String(error)))
  }
  return promptResult('end_turn')
}

async function runDelegate(ctx, session) {
  try {
    const configured = session.mcpServers?.[0]
    const result = await callMcpTool(configured, 'delegate', {
      to: 'helper',
      instruction: 'Say hi'
    })
    const text = (result?.content || [])
      .map((item) => (item.type === 'text' ? item.text : ''))
      .join('')
    await emitText(ctx, session, 'DELEGATE:' + text)
  } catch (error) {
    await emitText(ctx, session, 'DELEGATE_ERROR:' + (error?.message || String(error)))
  }
  return promptResult('end_turn')
}

async function runEcho(ctx, session, promptText) {
  const toolCallId = 'tool-' + randomUUID()
  await sendUpdate(ctx, session, {
    sessionUpdate: 'agent_thought_chunk',
    content: { type: 'text', text: 'Thinking about the prompt' }
  })
  await sendUpdate(ctx, session, {
    sessionUpdate: 'plan',
    entries: [
      { content: 'Understand prompt', priority: 'high', status: 'completed' },
      { content: 'Respond', priority: 'medium', status: 'in_progress' }
    ]
  })
  await sendUpdate(ctx, session, {
    sessionUpdate: 'tool_call',
    toolCallId,
    title: 'Echo fixture tool',
    kind: 'other',
    status: 'pending',
    rawInput: { text: promptText }
  })
  await sendUpdate(ctx, session, {
    sessionUpdate: 'tool_call_update',
    toolCallId,
    status: 'in_progress',
    title: 'Echo fixture tool running'
  })
  await sendUpdate(ctx, session, {
    sessionUpdate: 'tool_call_update',
    toolCallId,
    status: 'completed',
    rawOutput: { echoed: promptText }
  })
  await sendUpdate(ctx, session, {
    sessionUpdate: 'usage_update',
    used: 120,
    size: 200000,
    cost: { amount: 0.0012, currency: 'USD' }
  })
  await sendUpdate(ctx, session, {
    sessionUpdate: 'notice',
    severity: 'info',
    title: 'Fixture notice',
    description: 'Fixture turn completed'
  })
  const match = promptText.match(/echo[:\s]+(.+)/i)
  await emitText(ctx, session, match ? match[1].trim() : 'ECHO:' + promptText)
  return promptResult('end_turn', {
    inputTokens: 10,
    outputTokens: 5,
    cachedReadTokens: 2,
    cachedWriteTokens: 1
  })
}

function rememberCodeword(session, promptText) {
  const match = promptText.match(/remember[:\s]+([A-Za-z0-9_-]+)/i)
  if (!match) return
  session.codeword = match[1]
  saveState()
}

/** Run the fixture scenario selected by the prompt text. */
export async function runPrompt(ctx, session, promptText) {
  session.cancelled = false
  rememberCodeword(session, promptText)
  if (/ask-permission/i.test(promptText)) return runPermissionPrompt(ctx, session)
  if (/cancel-wait/i.test(promptText)) return runCancelWait(ctx, session)
  if (/read-file/i.test(promptText)) return runReadFile(ctx, session)
  if (/write-file/i.test(promptText)) return runWriteFile(ctx, session)
  if (/delegate/i.test(promptText)) return runDelegate(ctx, session)
  if (/recall/i.test(promptText)) {
    await emitText(ctx, session, String(session.codeword || 'NONE'))
    return promptResult('end_turn')
  }
  return runEcho(ctx, session, promptText)
}

/** Emit an error text update and end the turn. */
export async function reportPromptError(ctx, session, error) {
  await emitText(ctx, session, 'ERROR:' + (error?.message || String(error)))
  return promptResult('end_turn')
}
