import {
  a2uiSurfaceFingerprint,
  type A2uiActionRecord,
  type A2uiSurfaceRecord
} from '../../../../../shared/a2ui-channel'
import type { ChatTurn } from '../../../../../shared/types'

function turnText(turn: ChatTurn): string {
  return turn.parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n')
}

/**
 * When to use: find the structured action record behind a user transcript turn,
 * matching its prompt message id first and its typed wrapper text second.
 */
export function actionForTurn(
  turn: ChatTurn,
  actions: readonly A2uiActionRecord[]
): A2uiActionRecord | undefined {
  if (turn.role !== 'user') return undefined
  const byID = actions.find((action) => action.messageID === turn.id)
  if (byID) return byID
  const text = turnText(turn)
  return actions.find((action) => action.promptText === text)
}

/**
 * When to use: hide the raw queued follow-up row when it is the typed prompt of
 * a structured A2UI action that already has its own transcript card.
 */
export function isA2uiActionMessage(
  id: string,
  text: string,
  actions: readonly A2uiActionRecord[]
): boolean {
  return actions.some((action) => action.messageID === id || action.promptText === text)
}

/** When to use: index the feed's surfaces so inline tool extraction can skip duplicates. */
export function surfaceFingerprintSet(
  surfaces: readonly A2uiSurfaceRecord[] | undefined
): ReadonlySet<string> {
  return new Set((surfaces ?? []).map((surface) => a2uiSurfaceFingerprint(surface.messages)))
}
