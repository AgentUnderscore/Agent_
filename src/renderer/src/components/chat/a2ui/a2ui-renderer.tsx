import { useEffect, useRef, useState } from 'react'
import { A2uiSurface } from '@a2ui/react'
import { MessageProcessor, STRICT_VALIDATION, type ActionPayload } from '@a2ui/web_core'
import { AlertTriangle, CheckCircle2, Loader2, RotateCcw, Sparkles } from 'lucide-react'
import { cn } from 'cn'
import { label } from '../../../../../shared/labels'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/stores/app-store'
import { appCatalog } from './catalog'
import { STACK_CLASS } from './catalog-styles'
import type { A2uiActionRequest, A2uiActionSender } from './a2ui-action-queue'
import {
  createQueueSubmitter,
  createSurfaceSubmitter,
  newA2uiActionID,
  type A2uiActionSubmitter
} from './a2ui-action-transport'

type Phase =
  | { state: 'idle' }
  | { state: 'pending'; action: string }
  | { state: 'sent'; action: string }
  | { state: 'error'; action: string; message?: string }

const surfaceSubmitter = createSurfaceSubmitter((sessionID, text) =>
  useAppStore.getState().sendInSession(sessionID, text)
)

function errorText(error: { code: string; message: string }): string {
  return `${error.code}: ${error.message}`
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const STATUS_ICON_CLASS = 'size-3.5 shrink-0'

function StatusIcon({ phase }: { phase: Phase['state'] }): React.JSX.Element {
  if (phase === 'pending') {
    return (
      <Loader2
        aria-hidden="true"
        className={cn(STATUS_ICON_CLASS, 'animate-spin motion-reduce:animate-none')}
      />
    )
  }
  if (phase === 'sent') {
    return <CheckCircle2 aria-hidden="true" className={cn(STATUS_ICON_CLASS, 'text-primary')} />
  }
  if (phase === 'error') {
    return (
      <AlertTriangle aria-hidden="true" className={cn(STATUS_ICON_CLASS, 'text-destructive')} />
    )
  }
  return <Sparkles aria-hidden="true" className={cn(STATUS_ICON_CLASS, 'text-muted-foreground')} />
}

function statusText(phase: Phase): string {
  if (phase.state === 'pending') return label('chat.a2ui.sending', { action: phase.action })
  if (phase.state === 'sent') return label('chat.a2ui.sent', { action: phase.action })
  if (phase.state === 'error') return label('chat.a2ui.sendFailed', { action: phase.action })
  return label('chat.a2ui.hint')
}

interface ProcessorState {
  processor: MessageProcessor | null
  surfaces: unknown[]
  errors: string[]
}

/**
 * Own the A2UI processor for one mounted batch. The processor stays alive for
 * the mount's lifetime; the latest action callback is kept in a ref, and the
 * batch is only processed once.
 */
function useA2uiProcessor(
  messages: readonly Record<string, unknown>[],
  onAction: (action: ActionPayload) => Promise<void>
): ProcessorState {
  const [processor, setProcessor] = useState<MessageProcessor | null>(null)
  const [surfaces, setSurfaces] = useState<unknown[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const actionRef = useRef(onAction)

  useEffect(() => {
    actionRef.current = onAction
  })

  useEffect(() => {
    const next = new MessageProcessor([appCatalog], (action) => actionRef.current(action), {
      version: '1.0',
      validationConfig: STRICT_VALIDATION
    })
    const sync = (): void => setSurfaces(Array.from(next.model.surfacesMap.values()))
    const created = next.onSurfaceCreated(sync)
    const deleted = next.onSurfaceDeleted(sync)
    const runtime = next.model.onError.subscribe((error) => {
      setErrors((previous) => [...previous.slice(-2), errorText(error)])
    })
    const feedback = next.processMessagesWithErrors(messages)
    setProcessor(next)
    setSurfaces(Array.from(next.model.surfacesMap.values()))
    setErrors(feedback.map((item) => errorText(item.error)))
    return () => {
      created.unsubscribe()
      deleted.unsubscribe()
      runtime.unsubscribe()
      next.dispose()
    }
  }, [messages])

  return { processor, surfaces, errors }
}

interface ActionState {
  phase: Phase
  failures: A2uiActionRequest[]
  dispatch: (action: ActionPayload) => Promise<void>
  retry: (request: A2uiActionRequest) => void
}

interface QueuedAction {
  request: A2uiActionRequest
  signature: string
  resolve: () => void
}

/** Identity of one action's payload, ignoring per-click ids and timestamps. */
function actionSignature(request: A2uiActionRequest): string {
  let context: string
  try {
    context = JSON.stringify(request.context)
  } catch {
    context = String(request.context)
  }
  return [request.surfaceId, request.action, request.sourceComponentId ?? '', context].join(
    '\u0000'
  )
}

/**
 * Track sending, sent and failed actions for one surface, with retry for each
 * failure. Deliveries run one at a time in click order; a repeat of an in-flight
 * action is dropped, while distinct actions queue behind it.
 */
function useA2uiActions(
  sessionID: string | undefined,
  submitter: A2uiActionSubmitter
): ActionState {
  const [phase, setPhase] = useState<Phase>({ state: 'idle' })
  const [failures, setFailures] = useState<A2uiActionRequest[]>([])
  const queueRef = useRef<QueuedAction[]>([])
  const inflightRef = useRef(new Set<string>())
  const drainingRef = useRef(false)

  const drain = async (): Promise<void> => {
    if (drainingRef.current) return
    drainingRef.current = true
    try {
      for (let next = queueRef.current.shift(); next; next = queueRef.current.shift()) {
        const { request, signature, resolve } = next
        setPhase({ state: 'pending', action: request.action })
        try {
          await submitter(request)
          setPhase({ state: 'sent', action: request.action })
        } catch (error) {
          setPhase({ state: 'error', action: request.action, message: messageOf(error) })
          setFailures((previous) =>
            previous.includes(request) ? previous : [...previous, request]
          )
        } finally {
          inflightRef.current.delete(signature)
          resolve()
        }
      }
    } finally {
      drainingRef.current = false
    }
  }

  const sendRequest = (request: A2uiActionRequest): Promise<void> => {
    if (!request.sessionID) {
      setPhase({
        state: 'error',
        action: request.action,
        message: label('chat.a2ui.error.noSession')
      })
      setFailures((previous) => (previous.includes(request) ? previous : [...previous, request]))
      return Promise.resolve()
    }
    return new Promise<void>((resolve) => {
      const signature = actionSignature(request)
      // A second click on the same pending action must not create another
      // request; distinct actions (for example a variant while a note sends)
      // keep their order in the queue instead of being discarded.
      if (inflightRef.current.has(signature)) {
        resolve()
        return
      }
      inflightRef.current.add(signature)
      queueRef.current.push({ request, signature, resolve })
      void drain()
    })
  }

  const dispatch = async (action: ActionPayload): Promise<void> => {
    const request: A2uiActionRequest = {
      id: newA2uiActionID(),
      sessionID: sessionID ?? '',
      surfaceId: action.surfaceId,
      action: action.name,
      context: action.context,
      ...(action.sourceComponentId ? { sourceComponentId: action.sourceComponentId } : {}),
      ...(action.timestamp ? { timestamp: action.timestamp } : {}),
      ...(action.userMessage ? { userMessage: action.userMessage } : {})
    }
    await sendRequest(request)
  }

  const retry = (request: A2uiActionRequest): void => {
    setFailures((previous) => previous.filter((item) => item !== request))
    void sendRequest(request)
  }

  return { phase, failures, dispatch, retry }
}

/** Render the errors reported while validating or running a surface. */
function SurfaceErrors({ errors }: { errors: string[] }): React.JSX.Element | null {
  if (errors.length === 0) return null
  return (
    <Alert variant="destructive">
      <AlertTriangle aria-hidden="true" />
      <AlertTitle>{label('chat.a2ui.error.invalid')}</AlertTitle>
      <AlertDescription>
        <ul className="flex list-none flex-col gap-0.5">
          {errors.map((error, index) => (
            <li key={`${index}:${error}`} className="break-words">
              {error}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  )
}

/** Footer row with the latest action status and one retry button per failure. */
function ActionStatus({
  phase,
  failures,
  onRetry
}: {
  phase: Phase
  failures: A2uiActionRequest[]
  onRetry: (request: A2uiActionRequest) => void
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
      <p
        role={phase.state === 'error' ? 'alert' : 'status'}
        aria-live={phase.state === 'error' ? 'assertive' : 'polite'}
        className={cn(
          'flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground',
          phase.state === 'error' && 'text-destructive'
        )}
      >
        <StatusIcon phase={phase.state} />
        <span className={cn('min-w-0 truncate')}>
          {statusText(phase)}
          {phase.state === 'error' && phase.message ? ` — ${phase.message}` : ''}
        </span>
      </p>
      {failures.map((request, index) => (
        <Button
          key={`${request.action}:${request.timestamp ?? index}`}
          type="button"
          size="xs"
          variant="outline"
          disabled={phase.state === 'pending'}
          onClick={() => onRetry(request)}
        >
          <RotateCcw aria-hidden="true" />
          {label('chat.a2ui.retry', { action: request.action })}
        </Button>
      ))}
    </div>
  )
}

/** Props of the A2UI surface renderer. */
export interface A2uiRendererProps {
  /** Validated v1.0 agent-to-renderer messages, applied once per mounted batch. */
  messages: readonly Record<string, unknown>[]
  /** Session that receives actions. Without one, actions show an error instead of being lost. */
  sessionID?: string
  /** Optional sender override for tests; defaults to the active app store queue. */
  sendAction?: A2uiActionSender
}

/**
 * When to use: render A2UI v1.0 messages an agent sent through the render tool,
 * using only the app's allowlisted catalog and routing every user action back to
 * the owning session with pending, sent and retry states.
 * @primitive Agent-authored A2UI surface renderer inside the chat transcript.
 */
export function A2uiRenderer({
  messages,
  sessionID,
  sendAction
}: A2uiRendererProps): React.JSX.Element | null {
  // A mounted renderer owns the batch it was created with. Transcript updates
  // re-render the parent with fresh array identities; resetting the processor
  // on those renders would wipe selections and typed values mid-interaction.
  const [batch] = useState(() => messages)
  const [submitter] = useState<A2uiActionSubmitter>(() =>
    sendAction ? createQueueSubmitter(sendAction) : surfaceSubmitter
  )
  const { phase, failures, dispatch, retry } = useA2uiActions(sessionID, submitter)
  const { processor, surfaces, errors } = useA2uiProcessor(batch, dispatch)

  if (!processor) return null

  return (
    <div className={STACK_CLASS.xl} data-a2ui-renderer="" aria-busy={phase.state === 'pending'}>
      <SurfaceErrors errors={errors} />
      {surfaces.map((surface, index) => {
        const model = surface as { id?: string }
        const id = typeof model.id === 'string' ? model.id : `surface-${index}`
        return (
          <div key={id} className="min-w-0" data-a2ui-surface={id}>
            <A2uiSurface surface={surface as never} />
          </div>
        )
      })}
      <ActionStatus phase={phase} failures={failures} onRetry={retry} />
    </div>
  )
}
