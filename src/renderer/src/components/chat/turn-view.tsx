import { Fragment, memo, useMemo } from 'react'
import { shallow } from 'zustand/shallow'
import { cn } from 'cn'
import {
  BrainIcon,
  FileTextIcon,
  GlobeIcon,
  PencilIcon,
  SearchIcon,
  TerminalIcon,
  WrenchIcon
} from 'lucide-react'
import { label } from '../../../../shared/labels'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
import { Message, MessageAvatar, MessageContent, MessageHeader } from '@/components/ui/message'
import { AgentAvatar } from '@/components/shell/agent-avatar'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle
} from '@/components/ui/trace'
import {
  a2uiSurfaceFingerprint,
  type A2uiActionRecord,
  type A2uiSurfaceRecord
} from '../../../../shared/a2ui-channel'
import { a2uiRenderCalls } from '../../../../shared/a2ui-execute'
import type { ChatTurn, Part, ToolPart } from '../../../../shared/types'
import { A2uiToolView, useA2uiEnabled } from './a2ui'
import { A2uiActionCard } from './a2ui/a2ui-action-card'
import { actionForTurn, surfaceFingerprintSet } from './a2ui/a2ui-match'
import { toolQuestions } from './question-tool'
import { QuestionToolView } from './question-tool-view'
import { QuoteButton } from './quote-button'
import { ReplyTextView } from './reply-content'
import { groupToolRuns, toolRunSummary, type PartGroup } from './tool-run'
import { ToolImages } from './tool-images'
import { TurnDiff } from './turn-diff'
import { sameTurnViewProps, type TurnChanges } from './turn-groups'
import type { TurnSpeaker } from './turn-speaker'
import { UserMessage } from './user-message'

function toolInputLabel(part: ToolPart): string {
  const input = part.input as Record<string, unknown> | undefined
  const command = typeof input?.command === 'string' ? input.command : undefined
  const path =
    typeof input?.filePath === 'string'
      ? input.filePath
      : typeof input?.path === 'string'
        ? input.path
        : undefined
  return command ?? path ?? part.name
}

function ToolIcon({ name }: { name: string }): React.JSX.Element {
  if (name.includes('shell') || name.includes('bash') || name.includes('terminal')) {
    return <TerminalIcon />
  }
  if (name.includes('read') || name.includes('write') || name.includes('edit')) {
    return <PencilIcon />
  }
  if (name.includes('glob') || name.includes('grep') || name.includes('search')) {
    return <SearchIcon />
  }
  if (name.includes('web') || name.includes('fetch')) {
    return <GlobeIcon />
  }
  if (name.includes('file')) {
    return <FileTextIcon />
  }
  return <WrenchIcon />
}

const TOOL_TRACE_TONE =
  'rounded-md border border-[var(--chat-tool-line)] bg-[var(--chat-tool-bg)] px-2 py-1 font-mono text-[var(--chat-tool)]'
const TOOL_ERROR_TONE =
  'rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 font-mono text-destructive'
const TOOL_STEP_TONE = 'rounded-md px-1.5 py-0.5 font-mono text-[var(--chat-tool)]'
const TOOL_STEP_ERROR_TONE = 'rounded-md px-1.5 py-0.5 font-mono text-destructive'
const TOOL_TEXT_STYLE = { fontSize: 'var(--reply-tool-size)' } as const

function toolTitle(part: ToolPart, target: string): string {
  if (part.status === 'completed') return label('chat.tool.ran', { target })
  if (part.status === 'error') return label('chat.tool.failed', { target })
  return label('chat.tool.running', { target })
}

function toolStatus(part: ToolPart): 'running' | 'error' | undefined {
  if (part.status === 'running' || part.status === 'streaming') return 'running'
  return part.status === 'error' ? 'error' : undefined
}

/** One tool's title row, tinted with the given tone or the default trace pill. */
function ToolLine({ part, tone }: { part: ToolPart; tone?: string }): React.JSX.Element {
  const title = toolTitle(part, toolInputLabel(part))
  const fallback = part.status === 'error' ? TOOL_ERROR_TONE : TOOL_TRACE_TONE
  return (
    <TraceLine status={toolStatus(part)} className={cn(tone ?? fallback)} style={TOOL_TEXT_STYLE}>
      <TraceIcon>
        <ToolIcon name={part.name} />
      </TraceIcon>
      <TraceTitle title={title}>{title}</TraceTitle>
    </TraceLine>
  )
}

/** A tool's text output in the technical tint, collapsed under its row. */
function ToolOutput({ part, output }: { part: ToolPart; output: string }): React.JSX.Element {
  return (
    <CodeBlock
      size="sm"
      variant={part.status === 'error' ? 'destructive' : 'default'}
      className={part.status === 'error' ? undefined : 'border-[var(--chat-tool-line)]'}
      style={TOOL_TEXT_STYLE}
    >
      <CodeBlockContent wrap className="max-h-64">
        {output}
      </CodeBlockContent>
    </CodeBlock>
  )
}

function ToolView({
  part,
  speakerName,
  sessionID,
  surfaceFingerprints
}: {
  part: ToolPart
  speakerName?: string
  sessionID?: string
  surfaceFingerprints?: ReadonlySet<string>
}): React.JSX.Element | null {
  const a2uiEnabled = useA2uiEnabled()
  const extracted = a2uiEnabled && part.status !== 'error' ? a2uiRenderCalls(part) : []
  if (extracted.length > 0) {
    // The main-process surface feed already shows a recorded surface; inline
    // extraction is the fallback for calls without a feed record (old sessions,
    // disabled bridge or a feed failure).
    const inline = extracted.filter(
      (input) => !surfaceFingerprints?.has(a2uiSurfaceFingerprint(input.messages))
    )
    if (inline.length === 0) return null
    return (
      <>
        {inline.map((input, index) => (
          <A2uiToolView key={`${part.id}:a2ui:${index}`} input={input} sessionID={sessionID} />
        ))}
      </>
    )
  }
  if (part.name === 'question') {
    const questions = toolQuestions(part.input)
    if (questions.length > 0) {
      return <QuestionToolView questions={questions} speakerName={speakerName} />
    }
  }

  const output = part.error ?? part.output
  if (!output) {
    return (
      <Trace>
        <ToolLine part={part} />
        <ToolImages images={part.images} />
      </Trace>
    )
  }

  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <ToolLine part={part} />
        </TraceCollapsibleTrigger>
        {/* Outside the disclosure, so a generated image shows while the tool's
            text output stays collapsed. */}
        <ToolImages images={part.images} />
        <TraceCollapsibleContent className="border-[var(--chat-tool-line)]">
          <ToolOutput part={part} output={output} />
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

/** One tool inside an aggregated run: a quiet mono row whose output opens on demand. */
function ToolStep({ part }: { part: ToolPart }): React.JSX.Element {
  const output = part.error ?? part.output
  const tone = part.status === 'error' ? TOOL_STEP_ERROR_TONE : TOOL_STEP_TONE
  if (!output) return <ToolLine part={part} tone={tone} />
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <ToolLine part={part} tone={tone} />
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="border-[var(--chat-tool-line)]">
          <ToolOutput part={part} output={output} />
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

/**
 * A run of tool calls between two thinking or text blocks, folded into one
 * drawer. The header names the count, kinds and failures; opening it lists each
 * call, and each call opens its own output.
 */
function ToolRunDrawer({ parts }: { parts: ToolPart[] }): React.JSX.Element {
  const running = parts.some((part) => toolStatus(part) === 'running')
  const failed = parts.filter((part) => part.status === 'error').length
  const status = running ? 'running' : failed > 0 ? 'error' : undefined
  const count = parts.length
  const title = running
    ? label(count === 1 ? 'chat.tools.runningOne' : 'chat.tools.running', { count })
    : label(count === 1 ? 'chat.tools.ranOne' : 'chat.tools.ran', { count })
  const failedNote = failed > 0 ? ` · ${label('chat.tools.failed', { count: failed })}` : ''
  const summary = `${title} · ${toolRunSummary(parts)}${failedNote}`
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine
            status={status}
            className={status === 'error' ? TOOL_ERROR_TONE : TOOL_TRACE_TONE}
            style={TOOL_TEXT_STYLE}
          >
            <TraceIcon>
              <WrenchIcon />
            </TraceIcon>
            <TraceTitle title={summary}>{summary}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="border-[var(--chat-tool-line)]">
          <div className="grid gap-1.5">
            {parts.map((part) => (
              <ToolStep key={part.id} part={part} />
            ))}
          </div>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

function PartView({
  part,
  speakerName,
  sessionID,
  surfaceFingerprints
}: {
  part: Part
  speakerName?: string
  sessionID?: string
  surfaceFingerprints?: ReadonlySet<string>
}): React.JSX.Element | null {
  if (part.type === 'text') {
    return <ReplyTextView text={part.text} id={part.id} quoteName={speakerName} />
  }
  if (part.type === 'reasoning') {
    return (
      <Trace>
        <TraceCollapsible key={part.streaming ? 'live' : 'done'} defaultOpen={part.streaming}>
          <TraceCollapsibleTrigger>
            <TraceLine
              status={part.streaming ? 'running' : undefined}
              className="text-[var(--chat-thinking)]"
              style={{ fontSize: 'var(--reply-thinking-title)' }}
            >
              <TraceIcon>
                <BrainIcon />
              </TraceIcon>
              <TraceTitle>{label('chat.reasoning.thinking')}</TraceTitle>
            </TraceLine>
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent className="border-[var(--chat-thinking-line)]">
            <div
              className="whitespace-pre-wrap leading-relaxed"
              style={{ fontSize: 'var(--reply-thinking-body)' }}
            >
              {part.text}
            </div>
          </TraceCollapsibleContent>
        </TraceCollapsible>
      </Trace>
    )
  }
  if (part.type === 'tool') {
    return (
      <ToolView
        part={part}
        speakerName={speakerName}
        sessionID={sessionID}
        surfaceFingerprints={surfaceFingerprints}
      />
    )
  }
  return null
}

const PartGroupView = memo(
  function PartGroupView({
    group,
    speakerName,
    sessionID,
    surfaceFingerprints
  }: {
    group: PartGroup
    speakerName?: string
    sessionID?: string
    surfaceFingerprints?: ReadonlySet<string>
  }): React.JSX.Element | null {
    if (group.kind === 'part') {
      return (
        <PartView
          part={group.part}
          speakerName={speakerName}
          sessionID={sessionID}
          surfaceFingerprints={surfaceFingerprints}
        />
      )
    }
    if (group.parts.length === 1) {
      return (
        <ToolView
          part={group.parts[0]}
          speakerName={speakerName}
          sessionID={sessionID}
          surfaceFingerprints={surfaceFingerprints}
        />
      )
    }
    return <ToolRunDrawer parts={group.parts} />
  },
  (previous, next) =>
    previous.speakerName === next.speakerName &&
    previous.sessionID === next.sessionID &&
    previous.surfaceFingerprints === next.surfaceFingerprints &&
    (previous.group.kind === 'part' && next.group.kind === 'part'
      ? previous.group.part === next.group.part
      : previous.group.kind === 'tools' &&
        next.group.kind === 'tools' &&
        shallow(previous.group.parts, next.group.parts))
)

/** One speaker's reply: every grouped turn's parts, then the diff and quote row. */
function AgentBubble({
  turns,
  speaker,
  quoted,
  changes,
  sessionID,
  surfaceFingerprints
}: {
  turns: ChatTurn[]
  speaker?: TurnSpeaker
  quoted: ChatTurn
  changes?: TurnChanges
  sessionID?: string
  surfaceFingerprints?: ReadonlySet<string>
}): React.JSX.Element {
  return (
    <Bubble variant="agent" className="w-full max-w-full">
      <BubbleContent className="flex w-full min-w-0 flex-col gap-3">
        {turns.map((segment, index) => (
          <Fragment key={segment.id}>
            {/* A group shares one bubble, but a thread can anchor to any of its
                turns: this zero-height marker sits where that turn's words
                begin, so the reveal lands inside the bubble. */}
            {index > 0 ? (
              <span data-turn-id={segment.id} aria-hidden className="block h-0 -mt-3" />
            ) : null}
            {groupToolRuns(segment.parts).map((group) => (
              <PartGroupView
                key={group.kind === 'tools' ? `run:${group.parts[0].id}` : group.part.id}
                group={group}
                speakerName={speaker?.name}
                sessionID={sessionID}
                surfaceFingerprints={surfaceFingerprints}
              />
            ))}
          </Fragment>
        ))}
        {changes && changes.paths.length > 0 ? (
          <TurnDiff from={changes.from} to={changes.to} paths={changes.paths} />
        ) : null}
        {speaker ? (
          <div className="flex">
            <QuoteButton turn={quoted} name={speaker.name} showLabel alwaysVisible />
          </div>
        ) : null}
      </BubbleContent>
    </Bubble>
  )
}

/**
 * Render the chat bubble made of the turns one speaker wrote.
 *
 * @primitive Renders one chat turn group.
 */
export const TurnView = memo(
  function TurnView({
    turns,
    speaker,
    changes,
    sessionID,
    a2uiSurfaces,
    a2uiActions
  }: {
    /** The turns this bubble shows; the first names the speaker and the time. */
    turns: ChatTurn[]
    speaker?: TurnSpeaker
    changes?: TurnChanges
    /** The session that owns these turns; A2UI actions return to it. */
    sessionID?: string
    /** Feed surfaces already rendered for this session; inline duplicates are skipped. */
    a2uiSurfaces?: readonly A2uiSurfaceRecord[]
    /** Structured actions that replace their typed user turns with action cards. */
    a2uiActions?: readonly A2uiActionRecord[]
  }): React.JSX.Element {
    const surfaceFingerprints = useMemo(() => surfaceFingerprintSet(a2uiSurfaces), [a2uiSurfaces])
    const turn = turns[0]
    if (turn.role === 'user') {
      const action = a2uiActions ? actionForTurn(turn, a2uiActions) : undefined
      if (action) return <A2uiActionCard action={action} sessionID={sessionID} />
      const text = turn.parts
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('\n')
      return <UserMessage text={text} files={turn.files} />
    }

    // A grouped reply is one bubble, so the quote action carries every turn in it.
    const quoted: ChatTurn =
      turns.length > 1 ? { ...turn, parts: turns.flatMap((item) => item.parts) } : turn

    return (
      <Message>
        {speaker ? (
          <MessageAvatar className="self-start" aria-hidden>
            <AgentAvatar
              name={speaker.name}
              color={speaker.color}
              src={speaker.src}
              background={speaker.background}
              badge={speaker.badge}
              size="default"
            />
          </MessageAvatar>
        ) : null}
        <MessageContent className="gap-3">
          {speaker ? (
            <MessageHeader className="gap-1.5 px-0">
              <span className="font-medium text-foreground">{speaker.name}</span>
              {speaker.detail ? <span className="truncate">{speaker.detail}</span> : null}
              <time
                className="ms-auto shrink-0 text-[10px] font-normal"
                dateTime={new Date(turn.createdAt).toISOString()}
              >
                {new Date(turn.createdAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit'
                })}
              </time>
              <QuoteButton turn={quoted} name={speaker.name} />
            </MessageHeader>
          ) : null}
          <AgentBubble
            turns={turns}
            speaker={speaker}
            quoted={quoted}
            changes={changes}
            sessionID={sessionID}
            surfaceFingerprints={surfaceFingerprints}
          />
        </MessageContent>
      </Message>
    )
  },
  (previous, next) => shallow(previous.turns, next.turns) && sameTurnViewProps(previous, next)
)
