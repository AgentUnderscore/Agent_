import { asRecord, asString, type Rec } from './records'

/** Extract a short text description from a tool call content record. */
export function toolContentText(content: unknown): string | undefined {
  if (!Array.isArray(content)) return undefined
  const parts: string[] = []
  for (const raw of content) {
    const item = asRecord(raw)
    if (!item) continue
    if (item.type === 'content') {
      const block = asRecord(item.content)
      if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    } else if (item.type === 'diff') {
      const path = asString(item.path)
      if (path) parts.push(`diff ${path}`)
    } else if (item.type === 'terminal') {
      const terminalId = asString(item.terminalId)
      if (terminalId) parts.push(`terminal ${terminalId}`)
    } else if (item.type === 'session') {
      const sessionId = asString(item.sessionId)
      if (sessionId) parts.push(`session ${sessionId}`)
    }
  }
  const joined = parts.join('\n').trim()
  return joined ? joined.slice(0, 4000) : undefined
}

/** Read a raw input object from an ACP tool call without requiring its shape. */
export function toolRawInput(record: Rec): unknown {
  return record.rawInput
}
