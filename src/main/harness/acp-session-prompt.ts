import { isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ContentBlock } from '@agentclientprotocol/sdk'
import type { RuntimeTurnOutcome } from '../../shared/harness/events'
import type { RuntimeInput } from '../../shared/harness/runtime'

/** Convert one runtime input and its parts into ACP prompt content blocks. */
export function promptBlocks(input: RuntimeInput): ContentBlock[] {
  const blocks: ContentBlock[] = []
  if (input.text) blocks.push({ type: 'text', text: input.text })
  for (const part of input.parts ?? []) {
    if (part.kind === 'text') {
      if (part.text) blocks.push({ type: 'text', text: part.text })
    } else if (part.kind === 'file') {
      const uri = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(part.uri)
        ? part.uri
        : isAbsolute(part.uri)
          ? pathToFileURL(part.uri).href
          : part.uri
      blocks.push({
        type: 'resource_link',
        uri,
        name: part.name ?? part.uri,
        ...(part.mimeType ? { mimeType: part.mimeType } : {})
      })
    } else if (part.kind === 'data') {
      try {
        blocks.push({ type: 'text', text: JSON.stringify(part.data) })
      } catch {
        blocks.push({ type: 'text', text: String(part.data) })
      }
    }
  }
  if (blocks.length === 0) blocks.push({ type: 'text', text: input.text })
  return blocks
}

/** Classify how a settled ACP prompt turn maps to a normalized outcome. */
export function promptOutcome(
  interruptMode: 'interrupt' | 'cancel' | null,
  stopReason: string
): RuntimeTurnOutcome {
  if (interruptMode === 'cancel') return 'canceled'
  if (interruptMode === 'interrupt') return 'interrupted'
  return stopReason === 'cancelled' ? 'canceled' : 'completed'
}
