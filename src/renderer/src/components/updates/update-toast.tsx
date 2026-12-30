import { useRef } from 'react'
import { label } from '../../../../shared/labels'
import { clampUpdatePercent, type UpdateState } from '../../../../shared/update'
import { HintText, WrapText } from '@/components/common'
import { Button } from '@/components/ui/button'
import { NoticeShell } from '@/components/notifications/notification-stack'
import { useAppStore } from '@/stores/app-store'
import { useUpdateStore, type UpdateAction } from '@/stores/update-store'
import { UpdateProgress } from './update-progress'

function ToastError({ detail }: { detail: string }): React.JSX.Element {
  const trimmed = detail.trim()
  return (
    <WrapText as="div" role="alert">
      <span className="text-destructive">{label('updates.toast.actionError')}</span>
      {trimmed ? (
        <HintText tone="danger" className="p-0">
          {trimmed}
        </HintText>
      ) : null}
    </WrapText>
  )
}

function ToastActions({
  ready,
  action,
  preferencePending
}: {
  ready: boolean
  action: UpdateAction | null
  preferencePending: boolean
}): React.JSX.Element {
  const locked = action !== null || preferencePending
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={locked}
        aria-busy={action === 'dismiss' || undefined}
        onClick={() => {
          void useUpdateStore.getState().dismiss()
        }}
      >
        {action === 'dismiss' ? label('updates.toast.dismissing') : label('updates.toast.later')}
      </Button>
      {ready ? (
        <Button
          size="sm"
          disabled={locked}
          aria-busy={action === 'install' || undefined}
          onClick={() => {
            void useUpdateStore.getState().install()
          }}
        >
          {action === 'install'
            ? label('updates.toast.restartPending')
            : label('updates.toast.restartNow')}
        </Button>
      ) : null}
    </div>
  )
}

function ToastBody({
  state,
  action,
  error,
  preferencePending,
  focusRef
}: {
  state: UpdateState
  action: UpdateAction | null
  error: string | null
  preferencePending: boolean
  focusRef: React.RefObject<boolean>
}): React.JSX.Element {
  const downloading = state.status === 'downloading'
  const percent = downloading ? clampUpdatePercent(state.percent) : null
  const title = downloading
    ? percent === null
      ? label('updates.toast.downloading')
      : label('updates.toast.downloadingPercent', { percent })
    : label('updates.toast.ready')

  return (
    <NoticeShell labelText={label('updates.toast.label')} focusRef={focusRef}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <WrapText as="p" className="font-medium">
          {title}
        </WrapText>
        {state.version ? (
          <span className="min-w-0 break-all text-xs text-muted-foreground">
            {label('updates.toast.version', { version: state.version })}
          </span>
        ) : null}
      </div>
      {downloading ? <UpdateProgress percent={percent} className="h-1.5" /> : null}
      {error !== null ? <ToastError detail={error} /> : null}
      <ToastActions
        ready={state.status === 'ready'}
        action={action}
        preferencePending={preferencePending}
      />
    </NoticeShell>
  )
}

/**
 * Persistent bottom-right automatic-update notification: download progress,
 * Later, and Restart now once an update is ready. Non-modal and never
 * auto-dismissed.
 * @primitive Persistent automatic-update notification.
 */
export function UpdateToast(): React.JSX.Element {
  const state = useUpdateStore((store) => store.state)
  const action = useUpdateStore((store) => store.action)
  const error = useUpdateStore((store) => store.error)
  const preferencePending = useAppStore((store) => store.updatePreferencePending)
  const focusRef = useRef(false)
  const visible =
    state !== null &&
    state.supported &&
    state.dismissed !== true &&
    (state.status === 'downloading' || state.status === 'ready')
  const liveText = !visible
    ? ''
    : state?.status === 'downloading'
      ? label('updates.toast.downloading')
      : label('updates.toast.ready')

  return (
    <>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveText}
      </span>
      {visible && state !== null ? (
        <ToastBody
          state={state}
          action={action}
          error={error}
          preferencePending={preferencePending !== null}
          focusRef={focusRef}
        />
      ) : null}
    </>
  )
}
