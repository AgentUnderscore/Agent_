import { stripAgentContext } from '../../../shared/agent-context'
import type { CompactionInfo, TokenUsage } from '../../../shared/context-types'
import type {
  AgentOption,
  ApprovalPart,
  ChatTurn,
  ModelOption,
  Part,
  SessionSummary,
  ToolPart
} from '../../../shared/types'
import type {
  RawAssistantContent,
  RawAssistantMessage,
  RawCompactionMessage,
  RawMessage,
  RawSessionInfo,
  RawToolState,
  RawUserMessage
} from './types'
import { imagesFromContent, textFromContent } from './content'
import { promptFileNames } from './inbox'
import { toTokenCounts } from './tokens'

/** One price tier as OpenCode lists it for a model. */
interface RawModelCost {
  /** Present only on a context-size tier; the standard entry has none. */
  tier?: { type: string; size: number }
  input: number
  output: number
  cache: { read: number; write: number }
}

/** Project an OpenCode session into the sidebar summary shape. */
export function toSessionSummary(info: RawSessionInfo, botID: string): SessionSummary {
  return {
    id: info.id,
    botID,
    title: info.title?.trim() || 'Untitled session',
    createdAt: info.time.created,
    updatedAt: info.time.updated,
    parentID: info.parentID,
    agent: info.agent,
    model: info.model,
    outcome: info.outcome
  }
}

/** The standard tier's prices, in USD per million tokens. */
function pricingOf(cost: RawModelCost[] | undefined): ModelOption['pricing'] {
  if (!cost?.length) return undefined
  const standard = cost.find((entry) => !entry.tier) ?? cost[0]
  return {
    input: standard.input,
    output: standard.output,
    cacheRead: standard.cache.read,
    cacheWrite: standard.cache.write
  }
}

/** Project an OpenCode model into the picker shape. */
export function toModelOption(model: {
  providerID: string
  id: string
  name: string
  type?: string
  variants?: Array<{ id: string }>
  cost?: RawModelCost[]
}): ModelOption {
  return {
    providerID: model.providerID,
    id: model.id,
    name: model.name,
    type: model.type ?? 'chat',
    variants: model.variants?.length ? model.variants.map((variant) => variant.id) : undefined,
    ...(model.cost?.length ? { pricing: pricingOf(model.cost) } : {})
  }
}

/** Project an OpenCode agent into the picker shape. */
export function toAgentOption(agent: {
  id: string
  name: string
  description?: string
  mode: string
}): AgentOption {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description,
    mode: agent.mode
  }
}

/** Project a pending permission request into the approval card shape. */
export function toApprovalPart(request: {
  id: string
  sessionID: string
  action: string
  resources: string[]
  message?: string
}): ApprovalPart {
  return {
    type: 'approval',
    id: request.id,
    sessionID: request.sessionID,
    action: request.action,
    resources: request.resources,
    message: request.message
  }
}

/** One image a tool returned, as the transcript carries it. */
type ToolImage = NonNullable<ToolPart['images']>[number]

/** The images field a tool part carries, when the tool returned any. */
function imagesField(
  content: RawToolState['content'],
  root?: string | null
): { images?: ToolImage[] } {
  const images = imagesFromContent(content, root)
  return images ? { images } : {}
}

function toToolPart(content: RawAssistantContent, root?: string | null): ToolPart | null {
  if (!content.id || !content.state) return null
  return {
    type: 'tool',
    id: content.id,
    name: content.name ?? 'tool',
    status: content.state.status,
    input: content.state.input,
    output: textFromContent(content.state.content),
    error: content.state.error?.message,
    ...imagesField(content.state.content, root)
  }
}

function toAssistantParts(message: RawAssistantMessage, root?: string | null): Part[] {
  const parts: Part[] = []
  message.content.forEach((content, index) => {
    if (content.type === 'text' && typeof content.text === 'string') {
      parts.push({
        type: 'text',
        id: `${message.id}:text:${index}`,
        text: content.text,
        streaming: false
      })
      return
    }
    if (content.type === 'reasoning' && typeof content.text === 'string') {
      parts.push({
        type: 'reasoning',
        id: `${message.id}:reasoning:${index}`,
        text: content.text,
        streaming: false
      })
      return
    }
    if (content.type === 'tool') {
      const tool = toToolPart(content, root)
      if (tool) parts.push(tool)
    }
  })
  return parts
}

function toUserTurn(user: RawUserMessage): ChatTurn {
  const files = promptFileNames(user.files)
  return {
    id: user.id,
    role: 'user',
    createdAt: user.time.created,
    parts: [
      {
        type: 'text',
        id: `${user.id}:text`,
        text: stripAgentContext(user.text),
        streaming: false
      }
    ],
    ...(files ? { files } : {})
  }
}

/** The provider's cost and token counts for one assistant turn. */
function usageOf(assistant: RawAssistantMessage): TokenUsage | undefined {
  if (assistant.cost == null && !assistant.tokens) return undefined
  const tokens = toTokenCounts(assistant.tokens) ?? {
    input: 0,
    output: 0,
    reasoning: 0,
    cacheRead: 0,
    cacheWrite: 0
  }
  return {
    ...(assistant.cost != null ? { cost: assistant.cost } : {}),
    ...tokens
  }
}

/** Project a persisted compaction message into a transcript entry. */
function toCompactionTurn(message: RawCompactionMessage): ChatTurn {
  const tokens = toTokenCounts(message.tokens)
  const info: CompactionInfo = {
    status: message.status,
    reason: message.reason,
    ...(typeof message.summary === 'string' ? { summary: message.summary } : {}),
    ...(message.model ? { model: message.model } : {}),
    ...(typeof message.cost === 'number' ? { cost: message.cost } : {}),
    ...(tokens ? { tokens } : {}),
    ...(message.error
      ? {
          error: {
            type: message.error.type ?? 'CompactionError',
            message: message.error.message ?? 'Compaction failed'
          }
        }
      : {})
  }
  return {
    id: message.id,
    role: 'compaction',
    createdAt: message.time.created,
    parts: [],
    compaction: info
  }
}

function toAssistantTurn(assistant: RawAssistantMessage, root?: string | null): ChatTurn {
  const usage = usageOf(assistant)
  return {
    id: assistant.id,
    role: 'assistant',
    createdAt: assistant.time.created,
    agent: assistant.agent,
    model: assistant.model,
    parts: toAssistantParts(assistant, root),
    snapshot: assistant.snapshot,
    ...(usage ? { usage } : {})
  }
}

/** Project persisted OpenCode messages into renderable chat turns. */
export function toChatTurns(messages: RawMessage[], root?: string | null): ChatTurn[] {
  const turns: ChatTurn[] = []
  for (const message of messages) {
    if (message.type === 'user') {
      turns.push(toUserTurn(message as RawUserMessage))
      continue
    }
    if (message.type === 'assistant') {
      turns.push(toAssistantTurn(message as RawAssistantMessage, root))
      continue
    }
    if (message.type === 'compaction') {
      turns.push(toCompactionTurn(message as RawCompactionMessage))
    }
  }
  return turns
}
