import { PlusIcon, XIcon } from 'lucide-react'
import { label } from '../../../../shared/labels'
import { resolveModel } from '../../../../shared/agent-config'
import type { CreateChatParticipant } from '../../../../shared/chat-contracts'
import type { Chat, ChatParticipant } from '../../../../shared/chat-types'
import type { Bot, ModelRef } from '../../../../shared/types'
import { HintText, MetaText } from '@/components/common'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { chatCandidates, type ChatCandidate } from '@/components/shell/chat-candidates'
import { RosterParticipantRow, RosterTable } from '@/components/shell/chat-participant-picker'
import { ModelSelect, ReasoningSelect } from '@/components/shell/model-control'
import { useActiveSession } from '@/hooks/use-active-session'
import { useAgentRoster } from '@/hooks/use-agent-roster'
import { useAgentSettingsStore } from '@/stores/agent-settings-store'
import { useAppStore } from '@/stores/app-store'
import { useChatStore } from '@/stores/chat-store'
import { useProjectStore } from '@/stores/project-store'
import { rosterOf, withModel, withSpendMode, withoutParticipant } from './roster-edits'

/** The picker shape for one participant, even when its agent is gone. */
function candidateOf(
  participant: ChatParticipant,
  byKey: Map<string, ChatCandidate>
): ChatCandidate {
  return (
    byKey.get(`${participant.kind}:${participant.id}`) ?? {
      key: `${participant.kind}:${participant.id}`,
      kind: participant.kind,
      id: participant.id,
      name: participant.name,
      color: participant.kind === 'agent' ? '#64748b' : '#6366f1',
      badge: participant.kind === 'opencode' ? 'OC' : undefined
    }
  )
}

/** Save a roster edit, then refresh the session's workspace agents on success. */
function useRosterSave(
  chat: Chat,
  disabled: boolean
): (participants: CreateChatParticipant[]) => Promise<void> {
  const update = useChatStore((state) => state.updateParticipants)
  return async (participants) => {
    if (disabled) return
    const updated = await update({ chatID: chat.id, participants })
    if (updated) void useAppStore.getState().loadSessionAgents(chat.sessionID)
  }
}

/** The participant's derived model from agent defaults and its spend slot. */
function modelFor(
  participant: ChatParticipant,
  bots: Bot[],
  defaults: { freeModel?: ModelRef; paidModel?: ModelRef }
): ModelRef | undefined {
  if (participant.kind !== 'agent') return undefined
  const bot = bots.find((item) => item.id === participant.id)
  return resolveModel(bot?.profile, defaults, participant.spendMode ?? 'free')
}

/** The dashed row that opens a menu of candidates to add. */
export function AddParticipantMenu({
  available,
  disabled,
  onAdd
}: {
  available: ChatCandidate[]
  disabled?: boolean
  onAdd: (candidate: ChatCandidate) => void
}): React.JSX.Element {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label('chat.addParticipant')}
        disabled={disabled || available.length === 0}
        className="flex w-full shrink-0 items-center justify-center gap-1.5 rounded-md border border-dashed border-border px-3 py-1.5 text-xs text-muted-foreground outline-none hover:border-foreground/30 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
      >
        <PlusIcon className="size-3.5" />
        {label('chat.addParticipant')}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {available.map((candidate) => (
          <DropdownMenuItem key={candidate.key} onClick={() => onAdd(candidate)}>
            {candidate.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Add one candidate the chat does not already have. */
function AddParticipant({
  chat,
  disabled = false
}: {
  chat: Chat
  disabled?: boolean
}): React.JSX.Element {
  const roster = useAgentRoster()
  const save = useRosterSave(chat, disabled)
  const available = chatCandidates(roster.bots, roster.agents, roster.showOpenCodeAgents).filter(
    (candidate) => !chat.participants.some((item) => `${item.kind}:${item.id}` === candidate.key)
  )

  return (
    <AddParticipantMenu
      available={available}
      disabled={disabled}
      onAdd={(candidate) =>
        void save([
          ...rosterOf(chat),
          { kind: candidate.kind, id: candidate.id, name: candidate.name }
        ])
      }
    />
  )
}

/** Host and free/paid badges for one participant row. */
function ParticipantStatus({
  participant,
  host,
  disabled,
  onTogglePaid
}: {
  participant: ChatParticipant
  host: boolean
  disabled: boolean
  onTogglePaid: () => void
}): React.JSX.Element {
  const paid = participant.spendMode === 'paid'
  return (
    <>
      {host ? <Badge variant="secondary">{label('chat.host')}</Badge> : null}
      {participant.kind === 'agent' ? (
        <Badge
          variant={paid ? 'secondary' : 'outline'}
          className="cursor-pointer"
          render={
            <button
              type="button"
              disabled={disabled}
              aria-pressed={paid}
              aria-label={label('chat.participantPaid', { name: participant.name })}
              onClick={onTogglePaid}
            />
          }
        >
          {paid ? label('chat.spend.paid') : label('chat.spend.free')}
        </Badge>
      ) : null}
    </>
  )
}

/** One roster line for a participant: identity, model cell, status badges, and remove. */
function ParticipantCard({
  chat,
  participant,
  candidate,
  host,
  model,
  disabled = false,
  onModelChange
}: {
  chat: Chat
  participant: ChatParticipant
  candidate: ChatCandidate
  host: boolean
  model?: ModelRef
  disabled?: boolean
  onModelChange: (model: ModelRef) => void
}): React.JSX.Element {
  const save = useRosterSave(chat, disabled)
  const paid = participant.spendMode === 'paid'

  return (
    <RosterParticipantRow
      candidate={candidate}
      detail={`@${participant.handle}`}
      model={
        participant.kind === 'agent' ? (
          <ModelSelect
            value={model}
            disabled={disabled}
            ariaLabel={label('chat.modelFor', { name: participant.name })}
            className="w-full"
            onChange={onModelChange}
          />
        ) : (
          <MetaText className="truncate">{label('chat.opencodeAgent')}</MetaText>
        )
      }
      reasoning={
        participant.kind === 'agent' ? (
          <ReasoningSelect
            value={model}
            disabled={disabled}
            ariaLabel={label('chat.reasoningFor', { name: participant.name })}
            className="w-full"
            onChange={onModelChange}
          />
        ) : undefined
      }
      status={
        <ParticipantStatus
          participant={participant}
          host={host}
          disabled={disabled}
          onTogglePaid={() => void save(withSpendMode(chat, participant, !paid))}
        />
      }
      action={
        host ? undefined : (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={disabled}
            aria-label={label('chat.removeParticipant', { name: participant.name })}
            onClick={() => void save(withoutParticipant(chat, participant))}
          >
            <XIcon />
          </Button>
        )
      }
    />
  )
}

/** The add-participant footer, roster error line, and team provenance subtitle. */
function ChatRosterFooter({
  chat,
  disabled,
  error
}: {
  chat: Chat
  disabled: boolean
  error: string | null
}): React.JSX.Element {
  const project = useProjectStore((state) =>
    state.projects.find((item) => item.id === chat.projectID)
  )
  return (
    <div className="flex shrink-0 flex-col gap-1">
      <AddParticipant chat={chat} disabled={disabled} />
      {error ? (
        <div role="alert">
          <HintText tone="danger" className="p-0">
            {error}
          </HintText>
        </div>
      ) : null}
      {chat.projectID || chat.teams?.length ? (
        <MetaText as="div" className="truncate">
          {chat.projectID
            ? project
              ? chat.projectTeamName
                ? label('chat.projectTeam', { project: project.name, team: chat.projectTeamName })
                : label('chat.project', { name: project.name })
              : label('sessions.project.roster')
            : label('chat.fromTeams', {
                names: (chat.teams ?? []).map((team) => team.name).join(', ')
              })}
        </MetaText>
      ) : null}
    </div>
  )
}

/** One row per participant, with its model, host badge and model slot. */
export function ChatParticipants({
  chat,
  disabled = false
}: {
  chat: Chat
  /** Blocks roster edits while another configuration action is pending. */
  disabled?: boolean
}): React.JSX.Element {
  const bots = useAppStore((state) => state.bots)
  const agents = useAppStore((state) => state.agents)
  const setModel = useAppStore((state) => state.setModel)
  const session = useActiveSession()
  const error = useChatStore((state) => state.error)
  const defaultFreeModel = useAgentSettingsStore((state) => state.defaultFreeModel)
  const defaultPaidModel = useAgentSettingsStore((state) => state.defaultPaidModel)
  const save = useRosterSave(chat, disabled)
  const byKey = new Map(chatCandidates(bots, agents, true).map((item) => [item.key, item]))
  const defaults = { freeModel: defaultFreeModel, paidModel: defaultPaidModel }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <RosterTable
        rows={chat.participants.map((participant) => {
          const host = participant.kind === 'agent' && participant.id === chat.botID
          const derived = modelFor(participant, bots, defaults)
          return (
            <ParticipantCard
              key={participant.handle}
              chat={chat}
              participant={participant}
              candidate={candidateOf(participant, byKey)}
              host={host}
              disabled={disabled}
              model={host ? (session?.model ?? derived) : (participant.model ?? derived)}
              onModelChange={(model) => {
                if (host) void setModel(model)
                else void save(withModel(chat, participant, model))
              }}
            />
          )
        })}
      />
      <ChatRosterFooter chat={chat} disabled={disabled} error={error} />
    </div>
  )
}
