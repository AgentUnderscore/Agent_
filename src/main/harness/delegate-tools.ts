import type { ClientMcpTool, ClientMcpToolResult } from '@opencode/client/mcp'
import type { MessagePart } from '../../shared/harness/domain'
import type { DelegateRequest, DelegateResult } from '../../shared/harness/room'
import {
  type BridgeArgs,
  readOptionalBoolean,
  readOptionalInteger,
  readString
} from '../tools/bridge-args'
import { fail, messageOf, text } from '../tools/bridge-format'

/** Port the delegate tool calls: resolves the calling session to its room participant. */
export interface DelegateSessionPort {
  delegateFromSession(
    sessionID: string | undefined,
    input: DelegateRequest
  ): Promise<DelegateResult>
}

const MAX_INPUTS = 20
const DELEGATE_DESCRIPTION =
  'Delegate a task to another participant in this peer room. Returns a task id; completion arrives in your inbox. Set wait for short tasks.'

/** JSON schema of the `delegate` host tool shared by OpenCode and Codex. */
export const DELEGATE_INPUT = {
  type: 'object',
  properties: {
    to: {
      type: 'string',
      minLength: 1,
      maxLength: 80,
      description: 'Participant handle in this room, without the @.'
    },
    instruction: {
      type: 'string',
      minLength: 1,
      maxLength: 20_000,
      description: 'What the participant should do, including inputs and expected artifact.'
    },
    wait: {
      type: 'boolean',
      description: 'Wait for completion before returning; useful only for short tasks.'
    },
    timeoutMs: {
      type: 'integer',
      minimum: 1,
      maximum: 600_000,
      description: 'Maximum wait time in milliseconds when wait is true.'
    },
    inputs: {
      type: 'array',
      maxItems: MAX_INPUTS,
      description: 'Optional input parts: text, file refs, or JSON data.',
      items: { type: 'object' }
    }
  },
  required: ['to', 'instruction']
}

function readPart(value: unknown): MessagePart {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw fail('invalid_input', 'Each input part must be an object.')
  }
  const part = value as Record<string, unknown>
  if (part.kind === 'text') {
    if (typeof part.text !== 'string' || !part.text.trim() || part.text.length > 20_000) {
      throw fail('invalid_input', 'A text input part needs non-empty text within 20000 chars.')
    }
    return { kind: 'text', text: part.text }
  }
  if (part.kind === 'file') {
    if (typeof part.uri !== 'string' || !part.uri.trim() || part.uri.length > 2_000) {
      throw fail('invalid_input', 'A file input part needs a uri within 2000 chars.')
    }
    return {
      kind: 'file',
      uri: part.uri,
      ...(typeof part.name === 'string' && part.name ? { name: part.name.slice(0, 200) } : {}),
      ...(typeof part.mimeType === 'string' && part.mimeType
        ? { mimeType: part.mimeType.slice(0, 200) }
        : {})
    }
  }
  if (part.kind === 'data') {
    return { kind: 'data', data: part.data }
  }
  throw fail('invalid_input', 'Input parts need kind text, file, or data.')
}

function readInputs(args: BridgeArgs): MessagePart[] | undefined {
  const value = args.inputs
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value) || value.length > MAX_INPUTS) {
    throw fail('invalid_input', `"inputs" must be an array of at most ${MAX_INPUTS} parts.`)
  }
  return value.map(readPart)
}

/** Validate raw `delegate` tool arguments into a typed request. */
export function parseDelegateRequest(args: BridgeArgs): DelegateRequest {
  const to = readString(args, 'to', 80).replace(/^@/, '').toLowerCase()
  const instruction = readString(args, 'instruction', 20_000)
  const wait = readOptionalBoolean(args, 'wait')
  const timeoutMs = readOptionalInteger(args, 'timeoutMs', 1, 600_000)
  const inputs = readInputs(args)
  return {
    to,
    instruction,
    ...(inputs ? { inputs } : {}),
    ...(wait !== undefined ? { wait } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {})
  }
}

async function delegateCall(
  port: DelegateSessionPort,
  args: BridgeArgs,
  ctx: { sessionID?: string }
): Promise<ClientMcpToolResult> {
  const request = parseDelegateRequest(args)
  if (!ctx.sessionID) throw fail('invalid_input', 'delegate must be called from a room session.')
  try {
    return text(await port.delegateFromSession(ctx.sessionID, request))
  } catch (error) {
    throw fail('failed', messageOf(error))
  }
}

/** Build the one `delegate` host tool exposed to peer-room runtime sessions. */
export function buildDelegateTools(port: DelegateSessionPort): ClientMcpTool[] {
  return [
    {
      name: 'delegate',
      description: DELEGATE_DESCRIPTION,
      inputSchema: DELEGATE_INPUT,
      handler: (args, ctx) => delegateCall(port, args, ctx)
    }
  ]
}

/** Build the Codex dynamic tool spec for the `delegate` host tool. */
export function buildDelegateDynamicTool(): {
  type: 'function'
  name: string
  description: string
  inputSchema: unknown
} {
  return {
    type: 'function',
    name: 'delegate',
    description: DELEGATE_DESCRIPTION,
    inputSchema: DELEGATE_INPUT
  }
}
