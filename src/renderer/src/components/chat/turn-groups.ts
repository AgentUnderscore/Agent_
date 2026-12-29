import { shallow } from 'zustand/shallow'
import type { A2uiActionRecord, A2uiSurfaceRecord } from '../../../../shared/a2ui-channel'
import type { ChatTurn } from '../../../../shared/types'
import type { TurnSpeaker } from './turn-speaker'

/** The turns one chat bubble shows. */
export interface TurnGroup {
  /** The group's first turn, as an index into the transcript it came from. */
  start: number
  /** The turns the bubble shows, in transcript order; never empty. */
  turns: ChatTurn[]
  /** Who speaks the bubble, resolved once from its first turn. */
  speaker?: TurnSpeaker
}

/** The snapshot range and file paths changed by one reply bubble. */
export interface TurnChanges {
  from: string
  to?: string
  paths: string[]
}

type TurnViewChromeProps = {
  speaker?: TurnSpeaker
  changes?: TurnChanges
  sessionID?: string
  a2uiSurfaces?: readonly A2uiSurfaceRecord[]
  a2uiActions?: readonly A2uiActionRecord[]
}

/** Compare resolved speaker fields so newly grouped replies can reuse their bubble. */
export function sameTurnSpeaker(previous?: TurnSpeaker, next?: TurnSpeaker): boolean {
  return shallow(previous, next)
}

/** Compare reply diff ranges and ordered paths without requiring the same wrapper object. */
export function sameTurnChanges(previous?: TurnChanges, next?: TurnChanges): boolean {
  return (
    previous?.from === next?.from &&
    previous?.to === next?.to &&
    shallow(previous?.paths, next?.paths)
  )
}

/** Compare shared bubble chrome while preserving session and A2UI reference checks. */
export function sameTurnViewProps(
  previous: TurnViewChromeProps,
  next: TurnViewChromeProps
): boolean {
  return (
    sameTurnSpeaker(previous.speaker, next.speaker) &&
    sameTurnChanges(previous.changes, next.changes) &&
    previous.sessionID === next.sessionID &&
    previous.a2uiSurfaces === next.a2uiSurfaces &&
    previous.a2uiActions === next.a2uiActions
  )
}

/** Whether the transcript ends on the user's message, so a reply is still owed. */
export function awaitingReply(turns: ChatTurn[]): boolean {
  const last = [...turns].reverse().find((turn) => turn.role !== 'compaction')
  return last === undefined || last.role === 'user'
}

/** The text parts of one turn, joined into one line. */
function turnText(turn: ChatTurn): string {
  return turn.parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The latest human request as one trimmed line, capped for a status row. */
export function latestRequest(turns: ChatTurn[], limit = 90): string | undefined {
  for (const turn of [...turns].reverse()) {
    if (turn.role !== 'user') continue
    const text = turnText(turn)
    if (text) return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
  }
  return undefined
}

/** The identity two consecutive assistant turns must share to keep one bubble. */
function speakerKey(speaker: TurnSpeaker | undefined): string | undefined {
  return speaker?.key
}

/**
 * When to use: render a transcript as bubbles instead of one bubble per turn.
 * OpenCode emits one assistant turn per message, but the reader wants one reply
 * from the agent between two human messages, so consecutive assistant turns
 * from the same speaker collapse into a single group. A user turn always stands
 * alone, and a different agent speaking starts a new group so the header under
 * that bubble still names who wrote it.
 *
 * Grouping is render-time only: schedules, usage and delegation keep reading the
 * individual turns. Two assistant turns whose speaker cannot be resolved share
 * the "unknown" key, so an unidentified transcript still collapses rather than
 * scattering one bubble per message.
 *
 * @param turns - the session's turns, in order
 * @param speakerOf - who speaks a turn; only assistant turns are asked
 * @returns one group per bubble, in transcript order
 */
export function groupTurns(
  turns: ChatTurn[],
  speakerOf: (turn: ChatTurn) => TurnSpeaker | undefined
): TurnGroup[] {
  const groups: TurnGroup[] = []
  let open: TurnGroup | null = null

  for (const [index, turn] of turns.entries()) {
    const speaker = turn.role === 'assistant' ? speakerOf(turn) : undefined
    const merges =
      turn.role === 'assistant' &&
      open !== null &&
      open.turns[0].role === 'assistant' &&
      speakerKey(open.speaker) === speakerKey(speaker)
    if (open !== null && merges) {
      open.turns.push(turn)
      continue
    }
    open = {
      start: index,
      turns: [turn],
      ...(speaker ? { speaker } : {})
    }
    groups.push(open)
  }

  return groups
}
