import { useEffect, useRef, useState } from 'react'
import { label } from '../../../../shared/labels'
import type { Chat } from '../../../../shared/chat-types'
import type { ModelRef } from '../../../../shared/types'
import { HintText, MetaText, Row } from '@/components/common'
import { AgentPicker } from '@/components/shell/agent-picker'
import { chatCandidates } from '@/components/shell/chat-candidates'
import { RosterParticipantRow, RosterTable } from '@/components/shell/chat-participant-picker'
import { ModelSelect, ReasoningSelect } from '@/components/shell/model-control'
import { TeamCreateDialog } from '@/components/teams/team-create-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useActiveSession } from '@/hooks/use-active-session'
import { useAgentRoster } from '@/hooks/use-agent-roster'
import { useMountedAfter } from '@/hooks/use-mounted-after'
import { useAppStore } from '@/stores/app-store'
import { useChatStore } from '@/stores/chat-store'
import { AddParticipantMenu, ChatParticipants } from './chat-participants'
import { SessionTeamPicker, type PatchPickerState, type PickerState } from './session-team-picker'

/** How long the panel takes to reach full height, in ms. */
const DURATION = 200
const MIN_HEIGHT = 210
const MAX_HEIGHT = 360
/** Panel content width below which the header stacks onto two rows. */
const NARROW_PANEL = 480
/** One roster row plus the gap below it. */
const ROW_HEIGHT = 52
/** A host row stacks its Host and spend badges, so it runs taller. */
const HOST_ROW_EXTRA = 12
/** Header, team controls, column headings, and the footer, once. */
const OVERHEAD = 204
/** Extra height for the stacked header below 480px available panel width. */
const NARROW_HEADER_EXTRA = 36

/** The height a session needs: header, its participant rows, and the footer. */
function panelHeight(count: number, hostRows: number, narrow: boolean): number {
  const needed =
    OVERHEAD + count * ROW_HEIGHT + hostRows * HOST_ROW_EXTRA + (narrow ? NARROW_HEADER_EXTRA : 0)
  return Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, needed))
}

/** Track whether the panel's available width is below the narrow threshold. */
function useNarrowPanel(): {
  frameRef: React.RefObject<HTMLDivElement | null>
  narrow: boolean
} {
  const frameRef = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)

  useEffect(() => {
    const element = frameRef.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? element.clientWidth
      setNarrow(width < NARROW_PANEL)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return { frameRef, narrow }
}

function SaveTeamDialog({
  chat,
  open,
  onOpenChange
}: {
  chat: Chat
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  return (
    <TeamCreateDialog
      key={chat.id}
      open={open}
      onOpenChange={onOpenChange}
      seed={{
        name: chat.name.startsWith('Chat with ') ? chat.name.slice('Chat with '.length) : chat.name,
        brief: chat.brief,
        members: chat.participants.map((participant) => ({
          kind: participant.kind,
          id: participant.id,
          name: participant.name
        }))
      }}
      onCreated={() => onOpenChange(false)}
    />
  )
}

/** The agent a single-agent session runs on, shown as its one participant. */
function SessionHostCard({ disabled = false }: { disabled?: boolean }): React.JSX.Element | null {
  const session = useActiveSession()
  const bots = useAppStore((state) => state.bots)
  const setModel = useAppStore((state) => state.setModel)
  const bot = bots.find((item) => item.id === session?.botID)
  if (!bot) return null
  const candidate = chatCandidates([bot], [], false)[0]
  const changeModel = (model: ModelRef): void => {
    if (disabled) return
    void setModel(model)
  }

  return (
    <RosterParticipantRow
      candidate={candidate}
      model={
        <ModelSelect
          value={session?.model}
          disabled={disabled}
          ariaLabel={label('chat.modelFor', { name: bot.name })}
          className="w-full"
          onChange={changeModel}
        />
      }
      reasoning={
        <ReasoningSelect
          value={session?.model}
          disabled={disabled}
          ariaLabel={label('chat.reasoningFor', { name: bot.name })}
          className="w-full"
          onChange={changeModel}
        />
      }
      status={<Badge variant="secondary">{label('chat.host')}</Badge>}
    />
  )
}

/** Turn a one-agent session into one with a roster, on first add. */
function PromoteParticipant({
  busy,
  onBusy
}: {
  busy: boolean
  onBusy: (busy: boolean) => void
}): React.JSX.Element | null {
  const session = useActiveSession()
  const roster = useAgentRoster()
  const convert = useChatStore((state) => state.convert)
  if (!session) return null
  const available = chatCandidates(roster.bots, roster.agents, roster.showOpenCodeAgents).filter(
    (candidate) => !(candidate.kind === 'agent' && candidate.id === session.botID)
  )

  return (
    <AddParticipantMenu
      available={available}
      disabled={busy}
      onAdd={async (candidate) => {
        onBusy(true)
        try {
          const chat = await convert({
            sessionID: session.id,
            botID: session.botID,
            title: session.title,
            participant: { kind: candidate.kind, id: candidate.id, name: candidate.name }
          })
          if (chat) {
            void useAppStore.getState().refreshSessions()
            void useAppStore.getState().loadSessionAgents(session.id)
          }
        } finally {
          onBusy(false)
        }
      }}
    />
  )
}

/** The panel header: participant count, the session agent, and team actions. */
function PanelHeader({
  count,
  agentDisabled,
  action
}: {
  count: number
  agentDisabled?: boolean
  action?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 @max-[480px]/session-config:flex-col @max-[480px]/session-config:items-stretch">
      <Row className="min-w-0">
        <MetaText>{label('chat.participants')}</MetaText>
        <Badge variant="secondary">{count}</Badge>
      </Row>
      <div className="ms-auto flex min-w-0 flex-wrap items-center gap-2 @max-[480px]/session-config:ms-0">
        <MetaText>{label('chat.agent')}</MetaText>
        <AgentPicker disabled={agentDisabled} />
        {action}
      </div>
    </div>
  )
}

/** The controls inside the panel; only rendered once it is fully open. */
function SessionConfigContent({
  teamStates,
  patchTeamState
}: {
  teamStates: Record<string, PickerState | undefined>
  patchTeamState: PatchPickerState
}): React.JSX.Element {
  const activeSessionID = useAppStore((state) => state.activeSessionID)
  const chat = useChatStore((state) =>
    state.chats.find((item) => item.sessionID === activeSessionID)
  )
  const chatError = useChatStore((state) => state.error)
  const [savingTeam, setSavingTeam] = useState(false)
  const [converting, setConverting] = useState(false)
  const switching = Boolean(activeSessionID && teamStates[activeSessionID]?.pending)

  return (
    <div
      role="region"
      aria-label={label('chat.settings')}
      className="flex h-full min-w-0 flex-col gap-2 overflow-hidden border-b border-border/60 ps-6 pe-4 py-2"
    >
      <PanelHeader
        count={chat?.participants.length ?? 1}
        agentDisabled={switching}
        action={
          chat ? (
            <Button
              variant="outline"
              size="xs"
              disabled={switching}
              onClick={() => {
                if (!switching) setSavingTeam(true)
              }}
            >
              {label('chat.saveAsTeam')}
            </Button>
          ) : null
        }
      />
      <SessionTeamPicker disabled={converting} states={teamStates} patch={patchTeamState} />
      {chat ? (
        <ChatParticipants chat={chat} disabled={switching} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <RosterTable rows={<SessionHostCard disabled={switching || converting} />} />
          {chatError ? (
            <div role="alert">
              <HintText tone="danger" className="p-0">
                {chatError}
              </HintText>
            </div>
          ) : null}
          <MetaText as="p">{label('chat.settings.empty')}</MetaText>
          <div className="mt-auto">
            <PromoteParticipant busy={converting || switching} onBusy={setConverting} />
          </div>
        </div>
      )}
      {chat ? <SaveTeamDialog chat={chat} open={savingTeam} onOpenChange={setSavingTeam} /> : null}
    </div>
  )
}

/**
 * When to use: change the active session's agents or models after it has
 * started, in a panel that grows out of the top bar and pushes the chat down.
 * @surface session.configure - Configure the active session's participants and models.
 */
export function SessionConfigPanel({ open }: { open: boolean }): React.JSX.Element {
  const mounted = useMountedAfter(open, DURATION)
  const { frameRef, narrow } = useNarrowPanel()
  const activeSessionID = useAppStore((state) => state.activeSessionID)
  const chat = useChatStore((state) =>
    state.chats.find((item) => item.sessionID === activeSessionID)
  )
  const [teamStates, setTeamStates] = useState<Record<string, PickerState | undefined>>({})
  const patchTeamState: PatchPickerState = (id, next) => {
    setTeamStates((current) => ({ ...current, [id]: { ...current[id], ...next } }))
  }
  const count = chat?.participants.length ?? 1
  const hostRows = chat
    ? chat.participants.filter(
        (participant) => participant.kind === 'agent' && participant.id === chat.botID
      ).length
    : 0

  return (
    <div
      ref={frameRef}
      id="session-config"
      data-slot="session-config"
      className="@container/session-config shrink-0 overflow-hidden transition-[height] duration-200 ease-out motion-reduce:transition-none"
      style={{ height: open ? panelHeight(count, hostRows, narrow) : 0 }}
    >
      {mounted ? (
        <SessionConfigContent teamStates={teamStates} patchTeamState={patchTeamState} />
      ) : null}
    </div>
  )
}
