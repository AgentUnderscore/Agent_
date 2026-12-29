import { Fragment, memo } from 'react'
import { shallow } from 'zustand/shallow'
import type { A2uiActionRecord, A2uiSurfaceRecord } from '../../../../shared/a2ui-channel'
import type { Chat } from '../../../../shared/chat-types'
import { label } from '../../../../shared/labels'
import type { PendingMessage } from '../../../../shared/prompt-types'
import type { AgentOption, Bot, ChatTurn } from '../../../../shared/types'
import type { LiveCompaction } from '../../../../shared/context-types'
import { shadowedCompaction, visibleLiveCompaction } from '@/lib/compaction'
import { SelectionQuote } from '@/components/common'
import { StatusMark } from '@/components/shell/status-mark'
import {
  MessageScroller,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport
} from '@/components/ui/message-scroller'
import { A2uiToolView } from './a2ui'
import { A2uiActionCard } from './a2ui/a2ui-action-card'
import { actionForTurn, isA2uiActionMessage } from './a2ui/a2ui-match'
import { PendingFollowUp } from './pending-follow-up'
import { CompactionEntry } from './compaction-entry'
import { TurnAnchorReveal } from './turn-anchor-reveal'
import {
  awaitingReply,
  groupTurns,
  latestRequest,
  sameTurnViewProps,
  type TurnChanges,
  type TurnGroup
} from './turn-groups'
import { turnSpeaker } from './turn-speaker'
import { TurnView } from './turn-view'
import type { TurnAnchorTarget } from './use-turn-anchor'

/** The user message that opens the window a reply at `index` ran in. */
function lastUserBefore(turns: ChatTurn[], index: number): string | null {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    if (turns[cursor].role === 'user') return turns[cursor].id
  }
  return null
}

/** The user message that closes that window, when one follows. */
function nextUserAfter(turns: ChatTurn[], index: number): string | null {
  for (let cursor = index + 1; cursor < turns.length; cursor += 1) {
    if (turns[cursor].role === 'user') return turns[cursor].id
  }
  return null
}

/** Every file the group's replies touched, in the order the replies named them. */
function groupPaths(group: TurnGroup): string[] {
  const paths = new Set<string>()
  for (const turn of group.turns) {
    for (const path of turn.snapshot?.files ?? []) paths.add(path)
  }
  return [...paths]
}

/** The name of the agent that will answer the pending request. */
function workingSpeaker(
  chat: Chat | undefined,
  bots: Bot[],
  agents: AgentOption[],
  sessionBotID?: string,
  sessionAgent?: string
): string | undefined {
  const needle = sessionAgent?.toLowerCase()
  if (needle) {
    const participant = chat?.participants.find(
      (item) =>
        item.kind === 'agent' &&
        (item.id.toLowerCase() === needle ||
          item.handle.toLowerCase() === needle ||
          item.name.toLowerCase() === needle)
    )
    if (participant) return participant.name
    const agent = agents.find((item) => item.id.toLowerCase() === needle)
    if (agent && agent.id.toLowerCase() !== 'build') return agent.name
  }
  const host = chat?.participants.find((item) => item.kind === 'agent' && item.id === chat.botID)
  if (host) return host.name
  return bots.find((item) => item.id === (chat?.botID ?? sessionBotID))?.name
}

/** What the working row says: who is working and on which request. */
function workingText(turns: ChatTurn[], speaker?: string): string {
  const request = latestRequest(turns)
  if (speaker && request) return label('chat.workingOn', { name: speaker, subject: request })
  if (speaker) return label('chat.workingBy', { name: speaker })
  if (request) return label('chat.workingSubject', { subject: request })
  return label('chat.working')
}

/**
 * The quiet working row shown while a reply is owed: no bubble, avatar or
 * timestamp, and one status for assistive tech.
 */
function WorkingRow({ text }: { text: string }): React.JSX.Element {
  return (
    <div className="flex min-w-0 px-1">
      <StatusMark running text={text} />
    </div>
  )
}

/**
 * A resize strip covers each edge of this column, so the viewport stops short of
 * both: a scrollbar or a line of text under a drag handle is something nobody can
 * grab or click.
 */
const VIEWPORT_INSET = 'ms-2.5 w-[calc(100%-1.25rem)]'
const EMPTY_SURFACES: readonly A2uiSurfaceRecord[] = []
const EMPTY_ACTIONS: readonly A2uiActionRecord[] = []

/** One bridge-recorded surface, drawn with the same card as inline render calls. */
const SurfaceItem = memo(function SurfaceItem({
  surface,
  sessionID
}: {
  surface: A2uiSurfaceRecord
  sessionID: string
}): React.JSX.Element {
  return (
    <MessageScrollerItem
      key={`a2ui:${surface.id}`}
      messageId={`a2ui:${surface.id}`}
      role="listitem"
      data-a2ui-surface-record={surface.id}
    >
      <A2uiToolView
        input={{ title: surface.title, messages: surface.messages }}
        sessionID={sessionID}
      />
    </MessageScrollerItem>
  )
})

const FeedSurfaceItems = memo(
  function FeedSurfaceItems({
    surfaces,
    sessionID
  }: {
    surfaces: readonly A2uiSurfaceRecord[]
    sessionID: string
  }): React.JSX.Element {
    return (
      <>
        {surfaces.map((surface) => (
          <SurfaceItem key={`a2ui:${surface.id}`} surface={surface} sessionID={sessionID} />
        ))}
      </>
    )
  },
  (previous, next) =>
    previous.sessionID === next.sessionID && shallow(previous.surfaces, next.surfaces)
)

const TrailingActionItems = memo(
  function TrailingActionItems({
    actions,
    sessionID
  }: {
    actions: readonly A2uiActionRecord[]
    sessionID: string
  }): React.JSX.Element {
    return (
      <>
        {actions.map((action) => (
          <MessageScrollerItem
            key={`a2ui-action:${action.id}`}
            messageId={`a2ui-action:${action.id}`}
            role="listitem"
          >
            <A2uiActionCard action={action} sessionID={sessionID} />
          </MessageScrollerItem>
        ))}
      </>
    )
  },
  (previous, next) =>
    previous.sessionID === next.sessionID && shallow(previous.actions, next.actions)
)

const TranscriptGroup = memo(
  function TranscriptGroup({
    group,
    changes,
    leading,
    sessionID,
    a2uiSurfaces,
    a2uiActions,
    scrollAnchor
  }: {
    group: TurnGroup
    changes?: TurnChanges
    leading: readonly A2uiSurfaceRecord[]
    sessionID: string
    a2uiSurfaces: readonly A2uiSurfaceRecord[]
    a2uiActions: readonly A2uiActionRecord[]
    scrollAnchor: boolean
  }): React.JSX.Element {
    const first = group.turns[0]
    return (
      <Fragment>
        <FeedSurfaceItems surfaces={leading} sessionID={sessionID} />
        <MessageScrollerItem
          messageId={first.id}
          data-turn-id={first.id}
          role="listitem"
          scrollAnchor={scrollAnchor}
        >
          {first.role === 'compaction' && first.compaction ? (
            <CompactionEntry info={first.compaction} createdAt={first.createdAt} />
          ) : (
            <TurnView
              turns={group.turns}
              speaker={group.speaker}
              changes={changes}
              sessionID={sessionID}
              a2uiSurfaces={a2uiSurfaces}
              a2uiActions={a2uiActions}
            />
          )}
        </MessageScrollerItem>
      </Fragment>
    )
  },
  (previous, next) =>
    previous.group.start === next.group.start &&
    shallow(previous.group.turns, next.group.turns) &&
    shallow(previous.leading, next.leading) &&
    previous.scrollAnchor === next.scrollAnchor &&
    sameTurnViewProps(
      {
        speaker: previous.group.speaker,
        changes: previous.changes,
        sessionID: previous.sessionID,
        a2uiSurfaces: previous.a2uiSurfaces,
        a2uiActions: previous.a2uiActions
      },
      {
        speaker: next.group.speaker,
        changes: next.changes,
        sessionID: next.sessionID,
        a2uiSurfaces: next.a2uiSurfaces,
        a2uiActions: next.a2uiActions
      }
    )
)

function LiveCompactionItem({
  live,
  anchor
}: {
  live: LiveCompaction
  anchor: boolean
}): React.JSX.Element {
  return (
    <MessageScrollerItem
      messageId={live.id ?? `compaction:${live.startedAt}`}
      data-turn-id={live.id}
      role="listitem"
      scrollAnchor={anchor}
    >
      <CompactionEntry info={{ ...live, summary: live.text }} createdAt={live.startedAt} />
    </MessageScrollerItem>
  )
}

/** Delivered bubbles, then the working row, then the undelivered follow-ups. */
function TranscriptItems({
  turns,
  groups,
  followUps,
  working,
  workingLabel,
  onSteer,
  sessionID,
  a2uiSurfaces,
  a2uiActions,
  liveCompaction
}: {
  turns: ChatTurn[]
  groups: TurnGroup[]
  followUps: PendingMessage[]
  working: boolean
  workingLabel: string
  onSteer: (id: string) => void | Promise<void>
  sessionID: string
  a2uiSurfaces: readonly A2uiSurfaceRecord[]
  a2uiActions: readonly A2uiActionRecord[]
  liveCompaction?: LiveCompaction
}): React.JSX.Element {
  const placed = new Set<string>()
  const matched = new Set<string>()
  for (const turn of turns) {
    const action = actionForTurn(turn, a2uiActions)
    if (action) matched.add(action.id)
  }
  const trailingActions = a2uiActions.filter((action) => !matched.has(action.id))
  return (
    <>
      {groups.map((group, index) => {
        const leading = a2uiSurfaces.filter(
          (surface) => !placed.has(surface.id) && surface.createdAt <= group.turns[0].createdAt
        )
        for (const surface of leading) placed.add(surface.id)
        const paths = groupPaths(group)
        const from = paths.length > 0 ? lastUserBefore(turns, group.start) : null
        const last = group.start + group.turns.length - 1
        const to = paths.length > 0 ? nextUserAfter(turns, last) : null
        const changes = from ? { from, ...(to ? { to } : {}), paths } : undefined
        return (
          <TranscriptGroup
            key={group.turns[0].id}
            group={group}
            changes={changes}
            leading={leading}
            sessionID={sessionID}
            a2uiSurfaces={a2uiSurfaces}
            a2uiActions={a2uiActions}
            scrollAnchor={
              index === groups.length - 1 && !working && !liveCompaction && followUps.length === 0
            }
          />
        )
      })}
      <FeedSurfaceItems
        surfaces={a2uiSurfaces.filter((surface) => !placed.has(surface.id))}
        sessionID={sessionID}
      />
      <TrailingActionItems actions={trailingActions} sessionID={sessionID} />
      {working ? (
        <MessageScrollerItem
          key="working"
          messageId="working"
          role="listitem"
          scrollAnchor={followUps.length === 0 && !liveCompaction}
        >
          <WorkingRow text={workingLabel} />
        </MessageScrollerItem>
      ) : null}
      {liveCompaction ? (
        <LiveCompactionItem
          key={`live:${liveCompaction.startedAt}`}
          live={liveCompaction}
          anchor={followUps.length === 0}
        />
      ) : null}
      {followUps.map((item, index) => (
        <MessageScrollerItem
          key={item.id}
          messageId={item.id}
          role="listitem"
          aria-label={label('chat.followUp.pending')}
          scrollAnchor={index === followUps.length - 1}
        >
          <PendingFollowUp pending={item} onSteer={onSteer} />
        </MessageScrollerItem>
      ))}
    </>
  )
}

/**
 * When to use: render one session's transcript, with the speaker headers, reply
 * diffs and the reveal that a Back-to-parent request scrolls through. Replies
 * from one speaker share a bubble; every turn still carries `data-turn-id` so
 * the reveal can address it in the DOM. Undelivered follow-ups follow the
 * delivered turns below the working row, oldest first, and only the last row
 * anchors the scroll.
 */
export function Transcript({
  sessionID,
  turns,
  chat,
  bots,
  agents,
  sessionBotID,
  sessionAgent,
  anchor,
  pending,
  running,
  onSteer,
  a2uiSurfaces = EMPTY_SURFACES,
  a2uiActions = EMPTY_ACTIONS,
  liveCompaction
}: {
  /** The session that owns these turns; A2UI actions return to it. */
  sessionID: string
  turns: ChatTurn[]
  chat?: Chat
  bots: Bot[]
  agents: AgentOption[]
  sessionBotID?: string
  sessionAgent?: string
  anchor: TurnAnchorTarget | null
  /** Undelivered follow-ups for this session, oldest first. */
  pending: PendingMessage[]
  /** Whether the session is running, which shows the working row while a reply is owed. */
  running: boolean
  /** Redirect one queued follow-up into the running turn. */
  onSteer: (id: string) => void | Promise<void>
  /** Surfaces recorded by the main-process A2UI bridge for this session. */
  a2uiSurfaces?: readonly A2uiSurfaceRecord[]
  /** Structured A2UI actions submitted for this session, oldest first. */
  a2uiActions?: readonly A2uiActionRecord[]
  liveCompaction?: LiveCompaction
}): React.JSX.Element {
  const live = visibleLiveCompaction(turns, liveCompaction)
  const shadowed = shadowedCompaction(turns, liveCompaction)
  const groups = groupTurns(turns, (turn) =>
    turnSpeaker(turn, { chat, bots, agents, sessionBotID })
  ).filter((group) => group.turns[0].id !== shadowed?.id)
  // A follow-up already delivered into the transcript is the turn, not a pending row.
  const delivered = new Set(turns.map((turn) => turn.id))
  const followUps = pending.filter(
    (item) => !delivered.has(item.id) && !isA2uiActionMessage(item.id, item.text, a2uiActions)
  )
  const working = running && live?.status !== 'running' && awaitingReply(turns)
  const workingLabel = working
    ? workingText(turns, workingSpeaker(chat, bots, agents, sessionBotID, sessionAgent))
    : ''
  return (
    <div className="pane-fill">
      <SelectionQuote
        name={chat?.name ?? bots.find((bot) => bot.id === sessionBotID)?.name ?? 'this session'}
      >
        <MessageScrollerProvider autoScroll defaultScrollPosition="end">
          <TurnAnchorReveal anchor={anchor} />
          <MessageScroller>
            <MessageScrollerViewport className={VIEWPORT_INSET}>
              <MessageScrollerContent role="list" className="mx-auto w-full max-w-3xl px-4 py-6">
                <TranscriptItems
                  turns={turns}
                  groups={groups}
                  followUps={followUps}
                  working={working}
                  workingLabel={workingLabel}
                  onSteer={onSteer}
                  sessionID={sessionID}
                  a2uiSurfaces={a2uiSurfaces}
                  a2uiActions={a2uiActions}
                  liveCompaction={live}
                />
              </MessageScrollerContent>
            </MessageScrollerViewport>
          </MessageScroller>
        </MessageScrollerProvider>
      </SelectionQuote>
    </div>
  )
}
